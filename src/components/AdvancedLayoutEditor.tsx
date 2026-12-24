import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookmarkPlus,
  Check,
  ChevronDown,
  Copy,
  Download,
  Eye,
  EyeOff,
  GripVertical,
  LayoutTemplate,
  Maximize2,
  PanelBottom,
  PanelTop,
  Pencil,
  Redo2,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import type { GlassAccentId, MiniPlayerThemeId, ThemeMode } from '../types/music';
import { APP_THEME_OPTIONS, getGlassAccentOption } from '../utils/theme';
import {
  createSavedPreset,
  deleteSavedPreset,
  doesPresetMatchState,
  duplicateSavedPreset,
  exportCustomizationJson,
  getHomeShelfMeta,
  getLayoutAdaptationSuggestion,
  importCustomizationJson,
  loadSavedPresets,
  moveHomeShelf,
  renameSavedPreset,
  reorderHomeShelf,
  resetHomeShelves,
  resolveEffectiveRightPanelSide,
  saveUserPresets,
  setAllHomeShelvesVisibility,
  toggleHomeShelf,
  updateSavedPreset,
  WORKSPACE_PRESETS,
  type ContentWidthPreset,
  type DensityPreset,
  type HomeShelfColumnsPreset,
  type HomeShelfId,
  type PlayerBarLayout,
  type PlayerBarPosition,
  type PlayerBarProgressPlacement,
  type PlayerBarStyle,
  type RightPanelSide,
  type SavedUserPreset,
  type SidebarSide,
  type SidebarStyle,
  type TopBarPosition,
  type TopBarSearchAlign,
  type TopBarStyle,
  type UiCustomization,
  type WorkspacePreset,
} from '../utils/customization';
import { HomeCanvasPreview } from './HomeCanvasPreview';

interface AdvancedLayoutEditorProps {
  activeTheme: ThemeMode;
  activeGlassAccent: GlassAccentId;
  activeMiniPlayerTheme: MiniPlayerThemeId;
  customization: UiCustomization;
  showLayoutCard: boolean;
  showHomeBuilderCard: boolean;
  showElementsCard: boolean;
  showPresetsCard: boolean;
  forceExpandSections?: boolean;
  onUpdateCustomization: (patch: Partial<UiCustomization>) => void;
  onApplyPreset: (preset: WorkspacePreset) => void;
  onImportPreset: (payload: {
    theme?: ThemeMode;
    glassAccent?: GlassAccentId;
    miniPlayerTheme?: MiniPlayerThemeId;
    customization: UiCustomization;
  }) => void;
  onResetAll: () => void;
  savedPresets?: SavedUserPreset[];
  activePresetId?: string | null;
  onSaveNewVersion?: (name: string) => void;
  onUpdateActiveVersion?: (id: string) => void;
  onApplyVersion?: (preset: SavedUserPreset) => void;
  onRenameVersion?: (id: string, nextName: string) => void;
  onDuplicateVersion?: (id: string) => void;
  onDeleteVersion?: (id: string) => void;
}

interface QuickLayoutMode {
  id: 'classic' | 'floating' | 'top-deck' | 'focus';
  label: string;
  description: string;
  icon: typeof LayoutTemplate;
  patch: Partial<UiCustomization>;
  matches: (c: UiCustomization) => boolean;
}

const QUICK_LAYOUT_MODES: ReadonlyArray<QuickLayoutMode> = [
  {
    id: 'classic',
    label: 'Classic',
    description: 'Left sidebar, bottom bar, balanced Obsidian deck.',
    icon: LayoutTemplate,
    patch: {
      showSidebar: true,
      sidebarSide: 'left',
      sidebarStyle: 'full',
      topBarPosition: 'above',
      playerBarPosition: 'bottom',
      playerBarStyle: 'full',
      playerBarLayout: 'standard',
      playerBarProgressPlacement: 'inline',
      density: 'comfortable',
      maxContentWidth: 'standard',
    },
    matches: (c) =>
      c.showSidebar &&
      c.sidebarStyle === 'full' &&
      c.topBarPosition === 'above' &&
      c.playerBarPosition === 'bottom' &&
      c.playerBarLayout === 'standard' &&
      c.density === 'comfortable',
  },
  {
    id: 'floating',
    label: 'Floating Dock',
    description: 'Rounded floating player bar with clean breathing room.',
    icon: PanelBottom,
    patch: {
      showSidebar: true,
      sidebarSide: 'left',
      topBarPosition: 'above',
      playerBarPosition: 'floating',
      playerBarStyle: 'full',
      playerBarProgressPlacement: 'edge',
      density: 'spacious',
    },
    matches: (c) => c.showSidebar && c.playerBarPosition === 'floating',
  },
  {
    id: 'top-deck',
    label: 'Top Deck',
    description: 'Track-centered top bar with full-edge scrub slider.',
    icon: PanelTop,
    patch: {
      showSidebar: true,
      topBarPosition: 'above',
      playerBarPosition: 'top',
      playerBarStyle: 'full',
      playerBarLayout: 'track-center',
      playerBarProgressPlacement: 'edge',
      density: 'comfortable',
    },
    matches: (c) => c.showSidebar && c.playerBarPosition === 'top',
  },
  {
    id: 'focus',
    label: 'Focus Mode',
    description: 'Sidebar tucked away for wide, distraction-free listening.',
    icon: Maximize2,
    patch: {
      showSidebar: false,
      playerBarPosition: 'floating',
      playerBarStyle: 'compact',
      playerBarProgressPlacement: 'edge',
      maxContentWidth: 'wide',
    },
    matches: (c) => !c.showSidebar,
  },
];

type DragRegion = 'sidebar' | 'player' | 'topbar' | 'queue' | null;
type SelectedRegion = 'canvas' | 'player' | 'topbar' | 'sidebar' | 'queue';

const MAX_HISTORY = 25;

function VersionMiniBlueprint({ preset }: { preset: SavedUserPreset }) {
  const themeOpt = APP_THEME_OPTIONS.find((t) => t.id === preset.theme) ?? APP_THEME_OPTIONS[0];
  const accent =
    preset.customization.accentMode === 'custom'
      ? preset.customization.customAccentHex
      : preset.theme === 'glassy'
      ? getGlassAccentOption(preset.glassAccent).accent
      : themeOpt.accent;
  const c = preset.customization;
  return (
    <div
      className="flex h-10 w-14 shrink-0 flex-col gap-0.5 overflow-hidden rounded-md border border-white/[0.1] p-1"
      style={{ backgroundColor: themeOpt.canvasBg }}
      aria-hidden="true"
    >
      {c.playerBarPosition === 'top' && (
        <span className="h-1.5 w-full rounded-[2px]" style={{ backgroundColor: `${accent}88` }} />
      )}
      <div className="flex flex-1 gap-0.5">
        {c.showSidebar && c.sidebarSide === 'left' && (
          <span
            className={`${c.sidebarStyle === 'compact' ? 'w-1.5' : 'w-3'} rounded-[2px] border border-white/[0.08]`}
            style={{ backgroundColor: themeOpt.sidebarBg }}
          />
        )}
        <span
          className="flex-1 rounded-[2px]"
          style={{
            background: `linear-gradient(180deg, ${accent}38 0%, rgba(255,255,255,0.06) 45%, rgba(255,255,255,0.04) 100%)`,
          }}
        />
        {c.showSidebar && c.sidebarSide === 'right' && (
          <span
            className={`${c.sidebarStyle === 'compact' ? 'w-1.5' : 'w-3'} rounded-[2px] border border-white/[0.08]`}
            style={{ backgroundColor: themeOpt.sidebarBg }}
          />
        )}
      </div>
      {(c.playerBarPosition === 'bottom' || c.playerBarPosition === 'floating') && (
        <span
          className={`h-1.5 rounded-[2px] ${c.playerBarPosition === 'floating' ? 'mx-1' : 'w-full'}`}
          style={{ backgroundColor: `${accent}88` }}
        />
      )}
    </div>
  );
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

function ToggleRow({
  title,
  description,
  checked,
  disabled = false,
  onToggle,
  testId,
}: {
  title: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  onToggle: () => void;
  testId?: string;
}) {
  return (
    <div
      className={`flex items-center justify-between gap-4 px-4 py-3 ${
        disabled ? 'opacity-45' : ''
      }`}
    >
      <div className="min-w-0">
        <p className="text-[13px] font-medium text-[#FCFCFC]">{title}</p>
        {description && (
          <p className="mt-0.5 text-[11.5px] leading-relaxed text-[#9696a4]">{description}</p>
        )}
      </div>
      <button
        type="button"
        role="switch"
        disabled={disabled}
        data-testid={testId}
        aria-checked={checked}
        aria-label={title}
        onClick={onToggle}
        className={`relative inline-flex h-5.5 w-10 shrink-0 items-center rounded-full transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F06078]/60 ${
          disabled ? 'cursor-not-allowed' : 'cursor-pointer'
        } ${checked ? 'bg-[#D01840]' : 'bg-white/[0.14]'}`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full bg-[#FCFCFC] transition-transform duration-150 ${
            checked ? 'translate-x-[21px]' : 'translate-x-[3px]'
          }`}
        />
      </button>
    </div>
  );
}

function WidthSliderRow({
  id,
  label,
  value,
  min,
  max,
  step = 4,
  note,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  note?: string;
  onChange: (next: number) => void;
}) {
  const pct = max > min ? ((value - min) / (max - min)) * 100 : 0;
  return (
    <div className="px-4 py-3.5">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <label htmlFor={id} className="text-[13px] font-medium text-[#FCFCFC]">
            {label}
          </label>
          {note && <p className="mt-0.5 text-[11.5px] text-[#9696a4]">{note}</p>}
        </div>
        <span className="shrink-0 font-mono text-[12px] text-[#B8B8C0] tabular-nums">
          {value}px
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
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="vesper-range absolute inset-0 h-full w-full"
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
    <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
      <h2 id={id} className="text-[13.5px] font-semibold tracking-tight text-[#FCFCFC]">
        {title}
      </h2>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

function MicroGroupHeading({ children }: { children: React.ReactNode }) {
  return (
    <p className="bg-white/[0.015] px-4 py-2 text-[11.5px] font-medium text-[#8a8a9a]">
      {children}
    </p>
  );
}

export function AdvancedLayoutEditor({
  activeTheme,
  activeGlassAccent,
  activeMiniPlayerTheme,
  customization,
  showLayoutCard,
  showHomeBuilderCard,
  showElementsCard,
  showPresetsCard,
  forceExpandSections = false,
  onUpdateCustomization,
  onApplyPreset,
  onImportPreset,
  onResetAll,
  savedPresets: controlledPresets,
  activePresetId: controlledActivePresetId,
  onSaveNewVersion,
  onUpdateActiveVersion,
  onApplyVersion,
  onRenameVersion,
  onDuplicateVersion,
  onDeleteVersion,
}: AdvancedLayoutEditorProps) {
  const [importText, setImportText] = useState('');
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [homeExpanded, setHomeExpanded] = useState(false);
  const [importFeedback, setImportFeedback] = useState<{ kind: 'ok' | 'err'; msg: string } | null>(
    null
  );
  const [copied, setCopied] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Undo / Redo Memento stack
  const [pastStack, setPastStack] = useState<UiCustomization[]>([]);
  const [futureStack, setFutureStack] = useState<UiCustomization[]>([]);

  // Blueprint selection & drag-and-drop state
  const [selectedRegion, setSelectedRegion] = useState<SelectedRegion>('canvas');
  const [draggingRegion, setDraggingRegion] = useState<DragRegion>(null);
  const [dragHoverTarget, setDragHoverTarget] = useState<string | null>(null);

  // Home shelf drag-and-drop state (shared between blueprint & full shelf list)
  const [draggingShelfId, setDraggingShelfId] = useState<HomeShelfId | null>(null);
  const [hoverShelfId, setHoverShelfId] = useState<HomeShelfId | null>(null);

  // User-saved versions (uses lifted state from SettingsView when provided)
  const [localPresets, setLocalPresets] = useState<SavedUserPreset[]>(() => loadSavedPresets());
  const [localActivePresetId, setLocalActivePresetId] = useState<string | null>(null);
  const [presetNameDraft, setPresetNameDraft] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [presetFeedback, setPresetFeedback] = useState<string | null>(null);
  const presetFeedbackTimerRef = useRef<number | null>(null);

  const savedPresets = controlledPresets ?? localPresets;
  const activePresetId =
    controlledActivePresetId !== undefined ? controlledActivePresetId : localActivePresetId;

  useEffect(() => {
    const clearDrag = () => {
      setDraggingRegion(null);
      setDragHoverTarget(null);
      setDraggingShelfId(null);
      setHoverShelfId(null);
    };
    window.addEventListener('dragend', clearDrag);
    return () => {
      window.removeEventListener('dragend', clearDrag);
      if (presetFeedbackTimerRef.current !== null) {
        window.clearTimeout(presetFeedbackTimerRef.current);
      }
    };
  }, []);

  const flashPresetFeedback = (msg: string) => {
    if (presetFeedbackTimerRef.current !== null) {
      window.clearTimeout(presetFeedbackTimerRef.current);
    }
    setPresetFeedback(msg);
    presetFeedbackTimerRef.current = window.setTimeout(() => {
      presetFeedbackTimerRef.current = null;
      setPresetFeedback(null);
    }, 2400);
  };

  const commitPatch = (patch: Partial<UiCustomization>) => {
    setPastStack((prev) => [...prev.slice(-(MAX_HISTORY - 1)), customization]);
    setFutureStack([]);
    onUpdateCustomization(patch);
  };

  const handleUndo = () => {
    if (pastStack.length === 0) return;
    const prevSnapshot = pastStack[pastStack.length - 1];
    setPastStack((prev) => prev.slice(0, -1));
    setFutureStack((prev) => [...prev.slice(-(MAX_HISTORY - 1)), customization]);
    onUpdateCustomization(prevSnapshot);
  };

  const handleRedo = () => {
    if (futureStack.length === 0) return;
    const nextSnapshot = futureStack[futureStack.length - 1];
    setFutureStack((prev) => prev.slice(0, -1));
    setPastStack((prev) => [...prev.slice(-(MAX_HISTORY - 1)), customization]);
    onUpdateCustomization(nextSnapshot);
  };

  const handleResetAllWithHistory = () => {
    setPastStack((prev) => [...prev.slice(-(MAX_HISTORY - 1)), customization]);
    setFutureStack([]);
    onResetAll();
  };

  const handleApplyBuiltInPreset = (preset: WorkspacePreset) => {
    setPastStack((prev) => [...prev.slice(-(MAX_HISTORY - 1)), customization]);
    setFutureStack([]);
    onApplyPreset(preset);
  };

  const handleSaveCurrentLayout = (e: React.FormEvent) => {
    e.preventDefault();
    const name = presetNameDraft.trim();
    if (!name) return;
    if (onSaveNewVersion) {
      onSaveNewVersion(name);
    } else {
      const created = createSavedPreset(name, {
        theme: activeTheme,
        glassAccent: activeGlassAccent,
        miniPlayerTheme: activeMiniPlayerTheme,
        customization,
      });
      const nextList = [created, ...localPresets].slice(0, 12);
      setLocalPresets(nextList);
      setLocalActivePresetId(created.id);
      saveUserPresets(nextList);
    }
    setPresetNameDraft('');
    flashPresetFeedback(`Saved “${name}”.`);
  };

  const handleApplySavedPreset = (preset: SavedUserPreset) => {
    setPastStack((prev) => [...prev.slice(-(MAX_HISTORY - 1)), customization]);
    setFutureStack([]);
    if (onApplyVersion) {
      onApplyVersion(preset);
    } else {
      setLocalActivePresetId(preset.id);
      onImportPreset({
        theme: preset.theme,
        glassAccent: preset.glassAccent,
        miniPlayerTheme: preset.miniPlayerTheme,
        customization: preset.customization,
      });
    }
    flashPresetFeedback(`Applied “${preset.name}”.`);
  };

  const handleUpdateSavedPreset = (preset: SavedUserPreset) => {
    if (onUpdateActiveVersion) {
      onUpdateActiveVersion(preset.id);
    } else {
      const nextList = updateSavedPreset(localPresets, preset.id, {
        theme: activeTheme,
        glassAccent: activeGlassAccent,
        miniPlayerTheme: activeMiniPlayerTheme,
        customization,
      });
      setLocalPresets(nextList);
      saveUserPresets(nextList);
    }
    flashPresetFeedback(`Updated “${preset.name}”.`);
  };

  const handleDuplicateSavedPreset = (preset: SavedUserPreset) => {
    if (onDuplicateVersion) {
      onDuplicateVersion(preset.id);
    } else {
      const { presets: nextList, created } = duplicateSavedPreset(localPresets, preset.id);
      setLocalPresets(nextList);
      if (created) setLocalActivePresetId(created.id);
      saveUserPresets(nextList);
    }
    flashPresetFeedback(`Duplicated “${preset.name}”.`);
  };

  const handleCommitRename = (id: string) => {
    const clean = renameDraft.trim();
    if (!clean) {
      setRenamingId(null);
      return;
    }
    if (onRenameVersion) {
      onRenameVersion(id, clean);
    } else {
      const nextList = renameSavedPreset(localPresets, id, clean);
      setLocalPresets(nextList);
      saveUserPresets(nextList);
    }
    setRenamingId(null);
    setRenameDraft('');
    flashPresetFeedback(`Renamed to “${clean}”.`);
  };

  const handleDeleteSavedPreset = (id: string) => {
    if (onDeleteVersion) {
      onDeleteVersion(id);
    } else {
      const nextList = deleteSavedPreset(localPresets, id);
      setLocalPresets(nextList);
      if (localActivePresetId === id) setLocalActivePresetId(null);
      saveUserPresets(nextList);
    }
  };

  const effectiveRightSide = resolveEffectiveRightPanelSide(
    customization.sidebarSide,
    customization.rightPanelSide
  );

  const themeMeta = APP_THEME_OPTIONS.find((t) => t.id === activeTheme) ?? APP_THEME_OPTIONS[0];
  const glassMeta = getGlassAccentOption(activeGlassAccent);
  const accentHex =
    customization.accentMode === 'custom'
      ? customization.customAccentHex
      : activeTheme === 'glassy'
      ? glassMeta.accent
      : themeMeta.accent;

  const blueprintRadius =
    customization.cornerRadius === 'sharp'
      ? 'rounded-sm'
      : customization.cornerRadius === 'soft'
      ? 'rounded-xl'
      : customization.cornerRadius === 'pill'
      ? 'rounded-2xl'
      : 'rounded-lg';

  const suggestion = getLayoutAdaptationSuggestion(customization);

  const cyclePlayerPosition = () => {
    const order: PlayerBarPosition[] = ['bottom', 'floating', 'top'];
    const next = order[(order.indexOf(customization.playerBarPosition) + 1) % order.length];
    commitPatch({ playerBarPosition: next });
  };

  const toggleTopBarPosition = () => {
    const next: TopBarPosition = customization.topBarPosition === 'above' ? 'below' : 'above';
    commitPatch({ topBarPosition: next });
  };

  const handleBlueprintDrop = (target: string) => {
    setDragHoverTarget(null);
    if (!draggingRegion) return;
    if (draggingRegion === 'sidebar') {
      if (target === 'edge-left') commitPatch({ sidebarSide: 'left', showSidebar: true });
      else if (target === 'edge-right') commitPatch({ sidebarSide: 'right', showSidebar: true });
    } else if (draggingRegion === 'queue') {
      if (target === 'edge-left') commitPatch({ rightPanelSide: 'left' });
      else if (target === 'edge-right') commitPatch({ rightPanelSide: 'right' });
    } else if (draggingRegion === 'player') {
      if (target === 'slot-top') commitPatch({ playerBarPosition: 'top' });
      else if (target === 'slot-bottom') commitPatch({ playerBarPosition: 'bottom' });
      else if (target === 'slot-floating') commitPatch({ playerBarPosition: 'floating' });
    } else if (draggingRegion === 'topbar') {
      if (target === 'topbar-above') commitPatch({ topBarPosition: 'above' });
      else if (target === 'topbar-below') commitPatch({ topBarPosition: 'below' });
    }
    setDraggingRegion(null);
  };

  const handleExportDownload = () => {
    const json = exportCustomizationJson({
      theme: activeTheme,
      glassAccent: activeGlassAccent,
      miniPlayerTheme: activeMiniPlayerTheme,
      customization,
    });
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'vesper-layout-preset.json';
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setImportFeedback({ kind: 'ok', msg: 'Exported vesper-layout-preset.json.' });
  };

  const handleCopyJson = async () => {
    const json = exportCustomizationJson({
      theme: activeTheme,
      glassAccent: activeGlassAccent,
      miniPlayerTheme: activeMiniPlayerTheme,
      customization,
    });
    try {
      await navigator.clipboard.writeText(json);
      setCopied(true);
      setImportFeedback({ kind: 'ok', msg: 'Copied preset to clipboard.' });
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setShowPasteBox(true);
      setImportText(json);
      setImportFeedback({ kind: 'ok', msg: 'Preset placed below — copy it anytime.' });
    }
  };

  const handleApplyImportText = (text: string) => {
    const result = importCustomizationJson(text);
    if (!result.ok) {
      setImportFeedback({ kind: 'err', msg: result.error });
      return;
    }
    setPastStack((prev) => [...prev.slice(-(MAX_HISTORY - 1)), customization]);
    setFutureStack([]);
    onImportPreset({
      theme: result.theme,
      glassAccent: result.glassAccent,
      miniPlayerTheme: result.miniPlayerTheme,
      customization: result.customization,
    });
    setImportText('');
    setShowPasteBox(false);
    setImportFeedback({ kind: 'ok', msg: 'Preset applied across Vesper.' });
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    handleApplyImportText(text);
  };

  const visibleShelfCount = customization.homeShelves.filter((s) => s.visible).length;
  const totalShelfCount = customization.homeShelves.length;
  const isHomeOpen = forceExpandSections || homeExpanded;

  const playerBarHelper =
    customization.playerBarPosition === 'top'
      ? 'Docked across the top edge — popovers and scrub tips open downward.'
      : customization.playerBarPosition === 'floating'
      ? 'Floats above the canvas as a rounded control deck.'
      : 'Classic full-width transport bar docked along the bottom.';

  const rightPanelHelper =
    customization.rightPanelSide === 'opposite'
      ? `Adapts opposite your sidebar automatically (currently ${effectiveRightSide}).`
      : `Pinned to the ${customization.rightPanelSide} edge of the workspace.`;

  const activePlayerBarLabel =
    customization.playerBarPosition === 'floating'
      ? 'Floating Player Bar'
      : customization.playerBarPosition === 'top'
      ? 'Top Player Bar'
      : 'Bottom Player Bar';

  const topBarPreviewNode =
    customization.topBarPosition !== 'hidden' ? (
      <div
        role="button"
        tabIndex={0}
        draggable
        data-testid="blueprint-region-topbar"
        onClick={() => setSelectedRegion('topbar')}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setSelectedRegion('topbar');
          }
        }}
        onDragStart={(e) => {
          setDraggingRegion('topbar');
          setSelectedRegion('topbar');
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', 'vesper-topbar');
        }}
        onDragEnd={() => {
          setDraggingRegion(null);
          setDragHoverTarget(null);
        }}
        className={`flex h-7 cursor-grab items-center justify-between gap-2 border px-2 text-[10.5px] transition-colors active:cursor-grabbing ${blueprintRadius} ${
          selectedRegion === 'topbar'
            ? 'border-[#F06078]/65 bg-[#D01840]/14 text-[#FCFCFC]'
            : 'border-white/[0.08] bg-white/[0.035] text-[#a4a4b4] hover:border-white/[0.2]'
        } ${draggingRegion === 'topbar' ? 'opacity-50 ring-1 ring-[#F06078]/60' : ''}`}
        title="Click to edit or drag above/below Home Canvas"
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <GripVertical className="h-3 w-3 shrink-0 text-[#707080]" aria-hidden="true" />
          <span className="truncate font-medium">Top Bar</span>
        </div>
        <div
          className={`flex flex-1 items-center ${
            customization.topBarSearchAlign === 'left'
              ? 'justify-start'
              : customization.topBarSearchAlign === 'right'
              ? 'justify-end'
              : 'justify-center'
          }`}
          aria-hidden="true"
        >
          <span className="h-2.5 w-16 rounded-full bg-white/[0.12]" />
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setSelectedRegion('topbar');
            toggleTopBarPosition();
          }}
          title="Move search bar above or below content"
          className="cursor-pointer rounded px-1.5 py-0.5 text-[10px] font-medium text-[#9696a4] hover:bg-white/[0.08] hover:text-[#FCFCFC]"
        >
          {customization.topBarPosition === 'above' ? '↓' : '↑'}
        </button>
      </div>
    ) : null;

  const zoneOrder: Array<{ id: string; label: string; highlight?: boolean }> =
    customization.playerBarLayout === 'track-center'
      ? [
          { id: 'transport', label: 'Controls' },
          { id: 'track', label: 'Track Info', highlight: true },
          { id: 'tools', label: 'Tools & Vol' },
        ]
      : customization.playerBarLayout === 'controls-right'
      ? [
          { id: 'track', label: 'Track Info' },
          { id: 'tools', label: 'Tools & Vol' },
          { id: 'transport', label: 'Controls', highlight: true },
        ]
      : [
          { id: 'track', label: 'Track Info' },
          { id: 'transport', label: 'Controls', highlight: true },
          { id: 'tools', label: 'Tools & Vol' },
        ];

  return (
    <div className="space-y-7">
      {/* ───────────── Quick Layout Modes + Drag-and-Drop Blueprint ───────────── */}
      {showLayoutCard && (
        <section aria-labelledby="advanced-layout-heading">
          <SectionHeader
            id="advanced-layout-heading"
            title="Workspace Layout"
            action={
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={pastStack.length === 0}
                  aria-label="Undo layout change"
                  title="Undo last layout change"
                  data-testid="layout-undo-btn"
                  className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-white/[0.1] bg-white/[0.02] text-[#B8B8C0] transition-colors hover:border-white/[0.2] hover:text-[#FCFCFC] disabled:cursor-not-allowed disabled:opacity-30"
                >
                  <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={handleRedo}
                  disabled={futureStack.length === 0}
                  aria-label="Redo layout change"
                  title="Redo layout change"
                  data-testid="layout-redo-btn"
                  className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-white/[0.1] bg-white/[0.02] text-[#B8B8C0] transition-colors hover:border-white/[0.2] hover:text-[#FCFCFC] disabled:cursor-not-allowed disabled:opacity-30"
                >
                  <Redo2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={handleResetAllWithHistory}
                  className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.02] px-2.5 text-[12px] font-medium whitespace-nowrap text-[#B8B8C0] transition-colors hover:border-white/[0.2] hover:text-[#FCFCFC]"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  <span>Reset all</span>
                </button>
              </div>
            }
          />

          {/* 4-Card Quick Layout Selector */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {QUICK_LAYOUT_MODES.map((mode) => {
              const Icon = mode.icon;
              const selected = mode.matches(customization);
              return (
                <button
                  key={mode.id}
                  type="button"
                  data-testid={`quick-layout-${mode.id}`}
                  aria-pressed={selected}
                  onClick={() => commitPatch(mode.patch)}
                  className={`flex cursor-pointer flex-col items-start gap-2 rounded-xl border p-3.5 text-left transition-colors ${
                    selected
                      ? 'border-[#F06078]/60 bg-[#D01840]/12'
                      : 'border-white/[0.08] bg-[#0d0d11]/90 hover:border-white/[0.18]'
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <Icon
                      className={`h-4 w-4 ${selected ? 'text-[#F06078]' : 'text-[#9696a4]'}`}
                      aria-hidden="true"
                    />
                    {selected && (
                      <span className="text-[11px] font-medium text-[#F06078]">Active</span>
                    )}
                  </div>
                  <div>
                    <p className="text-[13.5px] font-semibold text-[#FCFCFC]">{mode.label}</p>
                    <p className="mt-0.5 text-[12px] leading-snug text-[#9696a4]">
                      {mode.description}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Smart Adaptive Suggestion Banner */}
          {suggestion && (
            <div
              data-testid="layout-suggestion-banner"
              className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#F06078]/35 bg-[#D01840]/12 px-4 py-2.5"
            >
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#F06078]" aria-hidden="true" />
                <p className="text-[12px] leading-snug text-[#ececf4]">{suggestion.message}</p>
              </div>
              <button
                type="button"
                onClick={() => commitPatch(suggestion.patch)}
                className="shrink-0 cursor-pointer rounded-full bg-white/[0.14] px-3 py-1 text-[11.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-white/[0.22]"
              >
                {suggestion.actionLabel}
              </button>
            </div>
          )}

          {/* Drag-and-Drop Live Blueprint + Zone Arranger */}
          <div className="mt-4 overflow-hidden rounded-xl border border-white/[0.08] bg-[#0d0d11]/90 divide-y divide-white/[0.06]">
            <div className="p-4">
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <p className="text-[12px] font-medium text-[#B8B8C0]">Interactive blueprint</p>
                <p className="text-[11.5px] text-[#9696a4]">Drag or click any region to move it</p>
              </div>

              <div
                className={`border border-white/[0.08] p-2.5 transition-colors ${blueprintRadius}`}
                style={{ backgroundColor: themeMeta.canvasBg }}
              >
                <div className="flex min-h-[164px] flex-col gap-2">
                  {/* Top Player Bar Drop Slot */}
                  {customization.playerBarPosition === 'top' ? (
                    <button
                      type="button"
                      draggable
                      onDragStart={(e) => {
                        setDraggingRegion('player');
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', 'vesper-player');
                      }}
                      onDragEnd={() => {
                        setDraggingRegion(null);
                        setDragHoverTarget(null);
                      }}
                      onClick={() => {
                        setSelectedRegion('player');
                        cyclePlayerPosition();
                      }}
                      data-testid="blueprint-region-player-top"
                      className={`flex h-8 w-full cursor-grab items-center justify-between border px-3 text-[11.5px] font-medium transition-colors active:cursor-grabbing ${blueprintRadius} ${
                        selectedRegion === 'player'
                          ? 'border-[#F06078]/70 bg-[#D01840]/22 text-[#FCFCFC] hover:bg-[#D01840]/30'
                          : 'border-white/[0.14] bg-white/[0.05] text-[#d8d8e4] hover:border-white/[0.26] hover:bg-white/[0.08]'
                      }`}
                    >
                      <span className="flex items-center gap-1.5">
                        <GripVertical
                          className={`h-3.5 w-3.5 ${selectedRegion === 'player' ? 'text-[#F06078]' : 'text-[#8a8a9a]'}`}
                          aria-hidden="true"
                        />
                        <span>{activePlayerBarLabel}</span>
                      </span>
                      <span
                        className={`text-[11px] ${selectedRegion === 'player' ? 'text-[#F06078]' : 'text-[#9696a4]'}`}
                      >
                        Drag or click
                      </span>
                    </button>
                  ) : draggingRegion === 'player' ? (
                    <div
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragHoverTarget('slot-top');
                      }}
                      onDragLeave={() => setDragHoverTarget(null)}
                      onDrop={(e) => {
                        e.preventDefault();
                        handleBlueprintDrop('slot-top');
                      }}
                      className={`flex h-7 items-center justify-center border border-dashed text-[10.5px] font-medium transition-colors ${blueprintRadius} ${
                        dragHoverTarget === 'slot-top'
                          ? 'border-[#F06078] bg-[#D01840]/18 text-[#FCFCFC]'
                          : 'border-white/[0.18] bg-white/[0.03] text-[#9696a4]'
                      }`}
                    >
                      Drop Player Bar at Top
                    </div>
                  ) : null}

                  {/* Center Row: Left Edge Slot + Content + Right Edge Slot */}
                  <div className="flex flex-1 gap-2">
                    {/* Left Edge Drop Overlay when dragging sidebar/queue */}
                    {(draggingRegion === 'sidebar' && customization.sidebarSide !== 'left') ||
                    (draggingRegion === 'queue' && effectiveRightSide !== 'left') ? (
                      <div
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDragHoverTarget('edge-left');
                        }}
                        onDragLeave={() => setDragHoverTarget(null)}
                        onDrop={(e) => {
                          e.preventDefault();
                          handleBlueprintDrop('edge-left');
                        }}
                        className={`flex w-16 shrink-0 items-center justify-center border border-dashed p-1 text-center text-[10px] font-medium transition-colors ${blueprintRadius} ${
                          dragHoverTarget === 'edge-left'
                            ? 'border-[#F06078] bg-[#D01840]/18 text-[#FCFCFC]'
                            : 'border-white/[0.2] bg-white/[0.03] text-[#9696a4]'
                        }`}
                      >
                        Drop Left
                      </div>
                    ) : null}

                    {customization.showSidebar && customization.sidebarSide === 'left' && (
                      <button
                        type="button"
                        draggable
                        onDragStart={(e) => {
                          setDraggingRegion('sidebar');
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', 'vesper-sidebar');
                        }}
                        onDragEnd={() => {
                          setDraggingRegion(null);
                          setDragHoverTarget(null);
                        }}
                        onClick={() => {
                          setSelectedRegion('sidebar');
                          commitPatch({ sidebarSide: 'right' });
                        }}
                        data-testid="blueprint-region-sidebar-left"
                        className={`flex shrink-0 cursor-grab flex-col items-start justify-between border p-2 text-left text-[11px] text-[#e4e4ec] transition-colors active:cursor-grabbing ${
                          selectedRegion === 'sidebar'
                            ? 'border-[#F06078]/65 ring-1 ring-[#F06078]/25'
                            : 'border-white/[0.12] hover:border-[#F06078]/50'
                        } ${customization.sidebarStyle === 'compact' ? 'w-11' : 'w-22'} ${blueprintRadius}`}
                        style={{ backgroundColor: themeMeta.sidebarBg }}
                        title="Drag or click to move sidebar to the right"
                      >
                        <span className="flex items-center gap-1 font-medium">
                          {customization.sidebarStyle === 'compact' ? 'Rail' : 'Sidebar'}
                        </span>
                        <span className="text-[10.5px] text-[#9696a4]">
                          {customization.sidebarStyle === 'compact' ? '→' : 'Flip →'}
                        </span>
                      </button>
                    )}

                    {effectiveRightSide === 'left' && (
                      <button
                        type="button"
                        draggable
                        onDragStart={(e) => {
                          setDraggingRegion('queue');
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', 'vesper-queue');
                        }}
                        onDragEnd={() => {
                          setDraggingRegion(null);
                          setDragHoverTarget(null);
                        }}
                        onClick={() => {
                          setSelectedRegion('queue');
                          commitPatch({ rightPanelSide: 'right' });
                        }}
                        data-testid="blueprint-region-queue-left"
                        className={`hidden w-16 shrink-0 cursor-grab flex-col justify-between border border-dashed bg-white/[0.02] p-2 text-left text-[10.5px] transition-colors active:cursor-grabbing sm:flex ${
                          selectedRegion === 'queue'
                            ? 'border-[#F06078]/65 text-[#FCFCFC]'
                            : 'border-white/[0.14] text-[#9696a4] hover:border-[#F06078]/50 hover:text-[#FCFCFC]'
                        } ${blueprintRadius}`}
                        title="Drag or click to move Queue panel to the right"
                      >
                        <span>Queue</span>
                        <span className="text-[10px]">Flip →</span>
                      </button>
                    )}

                    <div className="flex min-w-0 flex-1 flex-col gap-2">
                      {/* Top Bar Above Slot */}
                      {customization.topBarPosition === 'above' ? (
                        topBarPreviewNode
                      ) : draggingRegion === 'topbar' ? (
                        <div
                          onDragOver={(e) => {
                            e.preventDefault();
                            setDragHoverTarget('topbar-above');
                          }}
                          onDragLeave={() => setDragHoverTarget(null)}
                          onDrop={(e) => {
                            e.preventDefault();
                            handleBlueprintDrop('topbar-above');
                          }}
                          className={`flex h-6 items-center justify-center border border-dashed text-[10px] font-medium ${blueprintRadius} ${
                            dragHoverTarget === 'topbar-above'
                              ? 'border-[#F06078] bg-[#D01840]/18 text-[#FCFCFC]'
                              : 'border-white/[0.18] bg-white/[0.02] text-[#9696a4]'
                          }`}
                        >
                          Drop Top Bar Above
                        </div>
                      ) : null}

                      {/* Editable Miniature Home Screen Canvas */}
                      <HomeCanvasPreview
                        shelves={customization.homeShelves}
                        maxContentWidth={customization.maxContentWidth}
                        homeShelfColumns={customization.homeShelfColumns}
                        cornerRadius={customization.cornerRadius}
                        artworkStyle={customization.artworkStyle}
                        accentHex={accentHex}
                        selected={selectedRegion === 'canvas'}
                        showSidebar={customization.showSidebar}
                        topBarPosition={customization.topBarPosition}
                        draggingShelfId={draggingShelfId}
                        hoverShelfId={hoverShelfId}
                        onSelectCanvas={() => setSelectedRegion('canvas')}
                        onRestoreSidebar={() => commitPatch({ showSidebar: true })}
                        onRestoreTopBar={() => commitPatch({ topBarPosition: 'above' })}
                        onDraggingShelfChange={setDraggingShelfId}
                        onHoverShelfChange={setHoverShelfId}
                        onUpdateShelves={(homeShelves) => commitPatch({ homeShelves })}
                      />

                      {/* Top Bar Below Slot */}
                      {customization.topBarPosition === 'below' ? (
                        topBarPreviewNode
                      ) : draggingRegion === 'topbar' ? (
                        <div
                          onDragOver={(e) => {
                            e.preventDefault();
                            setDragHoverTarget('topbar-below');
                          }}
                          onDragLeave={() => setDragHoverTarget(null)}
                          onDrop={(e) => {
                            e.preventDefault();
                            handleBlueprintDrop('topbar-below');
                          }}
                          className={`flex h-6 items-center justify-center border border-dashed text-[10px] font-medium ${blueprintRadius} ${
                            dragHoverTarget === 'topbar-below'
                              ? 'border-[#F06078] bg-[#D01840]/18 text-[#FCFCFC]'
                              : 'border-white/[0.18] bg-white/[0.02] text-[#9696a4]'
                          }`}
                        >
                          Drop Top Bar Below
                        </div>
                      ) : null}
                    </div>

                    {effectiveRightSide === 'right' && (
                      <button
                        type="button"
                        draggable
                        onDragStart={(e) => {
                          setDraggingRegion('queue');
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', 'vesper-queue');
                        }}
                        onDragEnd={() => {
                          setDraggingRegion(null);
                          setDragHoverTarget(null);
                        }}
                        onClick={() => {
                          setSelectedRegion('queue');
                          commitPatch({ rightPanelSide: 'left' });
                        }}
                        data-testid="blueprint-region-queue-right"
                        className={`hidden w-16 shrink-0 cursor-grab flex-col justify-between border border-dashed bg-white/[0.02] p-2 text-left text-[10.5px] transition-colors active:cursor-grabbing sm:flex ${
                          selectedRegion === 'queue'
                            ? 'border-[#F06078]/65 text-[#FCFCFC]'
                            : 'border-white/[0.14] text-[#9696a4] hover:border-[#F06078]/50 hover:text-[#FCFCFC]'
                        } ${blueprintRadius}`}
                        title="Drag or click to move Queue panel to the left"
                      >
                        <span>Queue</span>
                        <span className="text-[10px]">← Flip</span>
                      </button>
                    )}

                    {customization.showSidebar && customization.sidebarSide === 'right' && (
                      <button
                        type="button"
                        draggable
                        onDragStart={(e) => {
                          setDraggingRegion('sidebar');
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', 'vesper-sidebar');
                        }}
                        onDragEnd={() => {
                          setDraggingRegion(null);
                          setDragHoverTarget(null);
                        }}
                        onClick={() => {
                          setSelectedRegion('sidebar');
                          commitPatch({ sidebarSide: 'left' });
                        }}
                        data-testid="blueprint-region-sidebar-right"
                        className={`flex shrink-0 cursor-grab flex-col items-start justify-between border p-2 text-left text-[11px] text-[#e4e4ec] transition-colors active:cursor-grabbing ${
                          selectedRegion === 'sidebar'
                            ? 'border-[#F06078]/65 ring-1 ring-[#F06078]/25'
                            : 'border-white/[0.12] hover:border-[#F06078]/50'
                        } ${customization.sidebarStyle === 'compact' ? 'w-11' : 'w-22'} ${blueprintRadius}`}
                        style={{ backgroundColor: themeMeta.sidebarBg }}
                        title="Drag or click to move sidebar to the left"
                      >
                        <span className="font-medium">
                          {customization.sidebarStyle === 'compact' ? 'Rail' : 'Sidebar'}
                        </span>
                        <span className="text-[10.5px] text-[#9696a4]">
                          {customization.sidebarStyle === 'compact' ? '←' : '← Flip'}
                        </span>
                      </button>
                    )}

                    {/* Right Edge Drop Overlay when dragging sidebar/queue */}
                    {(draggingRegion === 'sidebar' && customization.sidebarSide !== 'right') ||
                    (draggingRegion === 'queue' && effectiveRightSide !== 'right') ? (
                      <div
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDragHoverTarget('edge-right');
                        }}
                        onDragLeave={() => setDragHoverTarget(null)}
                        onDrop={(e) => {
                          e.preventDefault();
                          handleBlueprintDrop('edge-right');
                        }}
                        className={`flex w-16 shrink-0 items-center justify-center border border-dashed p-1 text-center text-[10px] font-medium transition-colors ${blueprintRadius} ${
                          dragHoverTarget === 'edge-right'
                            ? 'border-[#F06078] bg-[#D01840]/18 text-[#FCFCFC]'
                            : 'border-white/[0.2] bg-white/[0.03] text-[#9696a4]'
                        }`}
                      >
                        Drop Right
                      </div>
                    ) : null}
                  </div>

                  {/* Bottom / Floating Player Bar Drop Slot */}
                  {customization.playerBarPosition === 'bottom' ||
                  customization.playerBarPosition === 'floating' ? (
                    <button
                      type="button"
                      draggable
                      onDragStart={(e) => {
                        setDraggingRegion('player');
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', 'vesper-player');
                      }}
                      onDragEnd={() => {
                        setDraggingRegion(null);
                        setDragHoverTarget(null);
                      }}
                      onClick={() => {
                        setSelectedRegion('player');
                        cyclePlayerPosition();
                      }}
                      data-testid="blueprint-region-player-bottom"
                      className={`flex cursor-grab items-center justify-between border px-3 text-[11.5px] font-medium transition-colors active:cursor-grabbing ${
                        selectedRegion === 'player'
                          ? 'border-[#F06078]/70 bg-[#D01840]/22 text-[#FCFCFC] hover:bg-[#D01840]/30'
                          : 'border-white/[0.14] bg-white/[0.05] text-[#d8d8e4] hover:border-white/[0.26] hover:bg-white/[0.08]'
                      } ${
                        customization.playerBarStyle === 'compact' ? 'h-6.5' : 'h-8'
                      } ${
                        customization.playerBarPosition === 'floating'
                          ? `mx-3 ${blueprintRadius} shadow-lg`
                          : `w-full ${blueprintRadius}`
                      }`}
                    >
                      <span className="flex items-center gap-1.5">
                        <GripVertical
                          className={`h-3.5 w-3.5 ${selectedRegion === 'player' ? 'text-[#F06078]' : 'text-[#8a8a9a]'}`}
                          aria-hidden="true"
                        />
                        <span>{activePlayerBarLabel}</span>
                      </span>
                      <span
                        className={`text-[11px] ${selectedRegion === 'player' ? 'text-[#F06078]' : 'text-[#9696a4]'}`}
                      >
                        Drag or click
                      </span>
                    </button>
                  ) : draggingRegion === 'player' ? (
                    <div className="grid grid-cols-2 gap-2">
                      <div
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDragHoverTarget('slot-bottom');
                        }}
                        onDragLeave={() => setDragHoverTarget(null)}
                        onDrop={(e) => {
                          e.preventDefault();
                          handleBlueprintDrop('slot-bottom');
                        }}
                        className={`flex h-7 items-center justify-center border border-dashed text-[10.5px] font-medium ${blueprintRadius} ${
                          dragHoverTarget === 'slot-bottom'
                            ? 'border-[#F06078] bg-[#D01840]/18 text-[#FCFCFC]'
                            : 'border-white/[0.18] bg-white/[0.03] text-[#9696a4]'
                        }`}
                      >
                        Drop Bottom
                      </div>
                      <div
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDragHoverTarget('slot-floating');
                        }}
                        onDragLeave={() => setDragHoverTarget(null)}
                        onDrop={(e) => {
                          e.preventDefault();
                          handleBlueprintDrop('slot-floating');
                        }}
                        className={`flex h-7 items-center justify-center border border-dashed text-[10.5px] font-medium ${blueprintRadius} ${
                          dragHoverTarget === 'slot-floating'
                            ? 'border-[#F06078] bg-[#D01840]/18 text-[#FCFCFC]'
                            : 'border-white/[0.18] bg-white/[0.03] text-[#9696a4]'
                        }`}
                      >
                        Drop Floating
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>

              {/* Contextual Live Inspector for Clicked Blueprint Region */}
              <div
                data-testid="blueprint-inspector"
                className="mt-3.5 rounded-lg border border-white/[0.07] bg-white/[0.02] p-3"
              >
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div
                    role="tablist"
                    aria-label="Inspect layout region"
                    className="inline-flex flex-wrap items-center gap-0.5 rounded-full border border-white/[0.08] bg-white/[0.03] p-0.5"
                  >
                    {(
                      [
                        { id: 'canvas', label: 'Canvas' },
                        { id: 'player', label: 'Player Bar' },
                        { id: 'topbar', label: 'Top Bar' },
                        { id: 'sidebar', label: 'Sidebar' },
                        { id: 'queue', label: 'Queue' },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={selectedRegion === tab.id}
                        data-testid={`inspector-tab-${tab.id}`}
                        onClick={() => setSelectedRegion(tab.id)}
                        className={`cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                          selectedRegion === tab.id
                            ? 'bg-white/[0.14] text-[#FCFCFC]'
                            : 'text-[#9696a4] hover:text-[#FCFCFC]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                  <span className="text-[11px] text-[#9696a4]">
                    {selectedRegion === 'canvas'
                      ? 'Drag rows to reorder, hover to hide or move'
                      : selectedRegion === 'player'
                      ? customization.playerBarProgressPlacement === 'edge'
                        ? 'Edge scrub bar'
                        : 'Inline scrub bar'
                      : 'Updates live'}
                  </span>
                </div>

                {selectedRegion === 'canvas' && (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] text-[#8a8a9a]">Width</span>
                        <NeutralSegmented<ContentWidthPreset>
                          value={customization.maxContentWidth}
                          ariaLabel="Canvas page width"
                          options={[
                            { value: 'narrow', label: 'Narrow' },
                            { value: 'standard', label: 'Standard' },
                            { value: 'wide', label: 'Wide' },
                            { value: 'full', label: 'Full' },
                          ]}
                          onChange={(maxContentWidth) => commitPatch({ maxContentWidth })}
                        />
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] text-[#8a8a9a]">Columns</span>
                        <NeutralSegmented<HomeShelfColumnsPreset>
                          value={customization.homeShelfColumns}
                          ariaLabel="Home cards per row"
                          options={[
                            { value: 'auto', label: 'Auto' },
                            { value: '3', label: '3' },
                            { value: '4', label: '4' },
                            { value: '5', label: '5' },
                            { value: '6', label: '6' },
                          ]}
                          onChange={(homeShelfColumns) => commitPatch({ homeShelfColumns })}
                        />
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {visibleShelfCount < totalShelfCount && (
                        <button
                          type="button"
                          onClick={() =>
                            commitPatch({
                              homeShelves: setAllHomeShelvesVisibility(
                                customization.homeShelves,
                                true
                              ),
                            })
                          }
                          className="cursor-pointer rounded-md bg-white/[0.08] px-2.5 py-1 text-[11px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.15]"
                        >
                          Show all
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => commitPatch({ homeShelves: resetHomeShelves() })}
                        className="cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium text-[#9696a4] transition-colors hover:bg-white/[0.07] hover:text-[#FCFCFC]"
                      >
                        Reset order
                      </button>
                    </div>
                  </div>
                )}

                {selectedRegion === 'player' && (
                  <div className="space-y-2.5">
                    <div className="relative grid grid-cols-3 gap-1.5 overflow-hidden rounded-md bg-black/35 p-1.5">
                      {customization.playerBarProgressPlacement === 'edge' && (
                        <span
                          aria-hidden="true"
                          className={`pointer-events-none absolute inset-x-0 ${
                            customization.playerBarPosition === 'top' ? 'bottom-0' : 'top-0'
                          } h-[2px]`}
                          style={{ backgroundColor: accentHex }}
                        />
                      )}
                      {zoneOrder.map((z) => (
                        <div
                          key={z.id}
                          className={`rounded px-2 py-1.5 text-center text-[11px] font-medium ${
                            z.highlight
                              ? 'bg-white/[0.11] text-[#FCFCFC]'
                              : 'bg-white/[0.04] text-[#9696a4]'
                          }`}
                        >
                          {z.label}
                        </div>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <NeutralSegmented<PlayerBarLayout>
                        value={customization.playerBarLayout}
                        ariaLabel="Quick player bar order"
                        options={[
                          { value: 'standard', label: 'Classic' },
                          { value: 'track-center', label: 'Track Center' },
                          { value: 'controls-right', label: 'Deck Right' },
                        ]}
                        onChange={(playerBarLayout) => commitPatch({ playerBarLayout })}
                      />
                      <NeutralSegmented<PlayerBarProgressPlacement>
                        value={customization.playerBarProgressPlacement}
                        ariaLabel="Quick scrub bar placement"
                        options={[
                          { value: 'inline', label: 'Inline' },
                          { value: 'edge', label: 'Full Edge' },
                        ]}
                        onChange={(playerBarProgressPlacement) =>
                          commitPatch({ playerBarProgressPlacement })
                        }
                      />
                    </div>
                  </div>
                )}

                {selectedRegion === 'topbar' && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <NeutralSegmented<TopBarPosition>
                      value={customization.topBarPosition}
                      ariaLabel="Quick top bar placement"
                      options={[
                        { value: 'above', label: 'Above' },
                        { value: 'below', label: 'Below' },
                        { value: 'hidden', label: 'Hidden' },
                      ]}
                      onChange={(topBarPosition) => commitPatch({ topBarPosition })}
                    />
                    {customization.topBarPosition !== 'hidden' && (
                      <NeutralSegmented<TopBarSearchAlign>
                        value={customization.topBarSearchAlign}
                        ariaLabel="Quick search alignment"
                        options={[
                          { value: 'left', label: 'Left' },
                          { value: 'center', label: 'Center' },
                          { value: 'right', label: 'Right' },
                        ]}
                        onChange={(topBarSearchAlign) => commitPatch({ topBarSearchAlign })}
                      />
                    )}
                  </div>
                )}

                {selectedRegion === 'sidebar' && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <NeutralSegmented<SidebarSide>
                        value={customization.sidebarSide}
                        ariaLabel="Quick sidebar side"
                        options={[
                          { value: 'left', label: 'Left' },
                          { value: 'right', label: 'Right' },
                        ]}
                        onChange={(sidebarSide) => commitPatch({ sidebarSide, showSidebar: true })}
                      />
                      <NeutralSegmented<SidebarStyle>
                        value={customization.sidebarStyle}
                        ariaLabel="Quick sidebar style"
                        options={[
                          { value: 'full', label: 'Full' },
                          { value: 'compact', label: 'Icon Rail' },
                        ]}
                        onChange={(sidebarStyle) =>
                          commitPatch({ sidebarStyle, showSidebar: true })
                        }
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => commitPatch({ showSidebar: !customization.showSidebar })}
                      className="cursor-pointer rounded-md bg-white/[0.08] px-2.5 py-1 text-[11px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.15]"
                    >
                      {customization.showSidebar ? 'Hide sidebar' : 'Show sidebar'}
                    </button>
                  </div>
                )}

                {selectedRegion === 'queue' && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <NeutralSegmented<RightPanelSide>
                      value={customization.rightPanelSide}
                      ariaLabel="Quick queue side"
                      options={[
                        { value: 'opposite', label: 'Auto' },
                        { value: 'right', label: 'Right' },
                        { value: 'left', label: 'Left' },
                      ]}
                      onChange={(rightPanelSide) => commitPatch({ rightPanelSide })}
                    />
                    <span className="font-mono text-[11px] text-[#9696a4] tabular-nums">
                      Width {customization.rightPanelWidth}px
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* ── Group: Player Bar Controls ── */}
            <MicroGroupHeading>Player Bar</MicroGroupHeading>

            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
              <div className="min-w-0 flex-1">
                <p className="text-[13.5px] font-medium text-[#FCFCFC]">Dock position</p>
                <p className="mt-0.5 text-[12px] text-[#9696a4]">{playerBarHelper}</p>
              </div>
              <NeutralSegmented<PlayerBarPosition>
                value={customization.playerBarPosition}
                ariaLabel="Player bar position"
                options={[
                  { value: 'bottom', label: 'Bottom' },
                  { value: 'floating', label: 'Floating' },
                  { value: 'top', label: 'Top' },
                ]}
                onChange={(playerBarPosition) => commitPatch({ playerBarPosition })}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
              <div className="min-w-0 flex-1">
                <p className="text-[13.5px] font-medium text-[#FCFCFC]">Internal arrangement</p>
                <p className="mt-0.5 text-[12px] text-[#9696a4]">
                  Move track details, playback controls, and tools across the deck.
                </p>
              </div>
              <NeutralSegmented<PlayerBarLayout>
                value={customization.playerBarLayout}
                ariaLabel="Player bar arrangement"
                options={[
                  { value: 'standard', label: 'Classic' },
                  { value: 'track-center', label: 'Track Center' },
                  { value: 'controls-right', label: 'Deck Right' },
                ]}
                onChange={(playerBarLayout) => commitPatch({ playerBarLayout })}
              />
            </div>

            <div className="grid grid-cols-1 divide-y divide-white/[0.06] sm:grid-cols-2 sm:divide-x sm:divide-y-0">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5">
                <p className="text-[13px] font-medium text-[#FCFCFC]">Progress bar</p>
                <NeutralSegmented<PlayerBarProgressPlacement>
                  value={customization.playerBarProgressPlacement}
                  ariaLabel="Progress bar placement"
                  options={[
                    { value: 'inline', label: 'Inline' },
                    { value: 'edge', label: 'Full Edge' },
                  ]}
                  onChange={(playerBarProgressPlacement) =>
                    commitPatch({ playerBarProgressPlacement })
                  }
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5">
                <p className="text-[13px] font-medium text-[#FCFCFC]">Height</p>
                <NeutralSegmented<PlayerBarStyle>
                  value={customization.playerBarStyle}
                  ariaLabel="Player bar height"
                  options={[
                    { value: 'full', label: 'Full' },
                    { value: 'compact', label: 'Compact' },
                  ]}
                  onChange={(playerBarStyle) => commitPatch({ playerBarStyle })}
                />
              </div>
            </div>

            {/* ── Group: Top Bar & Search ── */}
            <MicroGroupHeading>Top Bar &amp; Search</MicroGroupHeading>

            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
              <div className="min-w-0 flex-1">
                <p className="text-[13.5px] font-medium text-[#FCFCFC]">Search bar placement</p>
                <p className="mt-0.5 text-[12px] text-[#9696a4]">
                  Keep navigation above content, move it below, or tuck it away completely.
                </p>
              </div>
              <NeutralSegmented<TopBarPosition>
                value={customization.topBarPosition}
                ariaLabel="Top bar placement"
                options={[
                  { value: 'above', label: 'Above' },
                  { value: 'below', label: 'Below' },
                  { value: 'hidden', label: 'Hidden' },
                ]}
                onChange={(topBarPosition) => commitPatch({ topBarPosition })}
              />
            </div>

            {customization.topBarPosition !== 'hidden' && (
              <div className="grid grid-cols-1 divide-y divide-white/[0.06] sm:grid-cols-2 sm:divide-x sm:divide-y-0">
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5">
                  <p className="text-[13px] font-medium text-[#FCFCFC]">Search align</p>
                  <NeutralSegmented<TopBarSearchAlign>
                    value={customization.topBarSearchAlign}
                    ariaLabel="Search bar alignment"
                    options={[
                      { value: 'left', label: 'Left' },
                      { value: 'center', label: 'Center' },
                      { value: 'right', label: 'Right' },
                    ]}
                    onChange={(topBarSearchAlign) => commitPatch({ topBarSearchAlign })}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5">
                  <p className="text-[13px] font-medium text-[#FCFCFC]">Height</p>
                  <NeutralSegmented<TopBarStyle>
                    value={customization.topBarStyle}
                    ariaLabel="Top bar height"
                    options={[
                      { value: 'comfortable', label: 'Standard' },
                      { value: 'compact', label: 'Compact' },
                    ]}
                    onChange={(topBarStyle) => commitPatch({ topBarStyle })}
                  />
                </div>
              </div>
            )}

            {/* ── Group: Sidebar, Panels & Grid ── */}
            <MicroGroupHeading>Sidebar &amp; Panels</MicroGroupHeading>

            {!customization.showSidebar ? (
              <div className="flex flex-wrap items-center justify-between gap-3 bg-white/[0.02] px-4 py-3.5">
                <div>
                  <p className="text-[13px] font-medium text-[#FCFCFC]">Sidebar is hidden</p>
                  <p className="text-[12px] text-[#9696a4]">
                    Restore it anytime to choose Left/Right, Icon Rail, or adjust width.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => commitPatch({ showSidebar: true })}
                  className="inline-flex h-8 cursor-pointer items-center rounded-lg bg-white/[0.1] px-3 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.18]"
                >
                  Show sidebar
                </button>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 divide-y divide-white/[0.06] sm:grid-cols-2 sm:divide-x sm:divide-y-0">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5">
                    <p className="text-[13px] font-medium text-[#FCFCFC]">Sidebar side</p>
                    <NeutralSegmented<SidebarSide>
                      value={customization.sidebarSide}
                      ariaLabel="Sidebar placement"
                      options={[
                        { value: 'left', label: 'Left' },
                        { value: 'right', label: 'Right' },
                      ]}
                      onChange={(sidebarSide) => commitPatch({ sidebarSide })}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5">
                    <p className="text-[13px] font-medium text-[#FCFCFC]">Sidebar style</p>
                    <NeutralSegmented<SidebarStyle>
                      value={customization.sidebarStyle}
                      ariaLabel="Sidebar style"
                      options={[
                        { value: 'full', label: 'Full' },
                        { value: 'compact', label: 'Icon Rail' },
                      ]}
                      onChange={(sidebarStyle) => commitPatch({ sidebarStyle })}
                    />
                  </div>
                </div>
                {customization.sidebarStyle === 'full' && (
                  <WidthSliderRow
                    id="sidebar-width-slider"
                    label="Sidebar width"
                    value={customization.sidebarWidth}
                    min={224}
                    max={380}
                    onChange={(sidebarWidth) => onUpdateCustomization({ sidebarWidth })}
                  />
                )}
              </>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
              <div className="min-w-0 flex-1">
                <p className="text-[13.5px] font-medium text-[#FCFCFC]">Queue &amp; Lyrics panel</p>
                <p className="mt-0.5 text-[12px] text-[#9696a4]">{rightPanelHelper}</p>
              </div>
              <NeutralSegmented<RightPanelSide>
                value={customization.rightPanelSide}
                ariaLabel="Now Playing panel side"
                options={[
                  { value: 'opposite', label: 'Auto' },
                  { value: 'right', label: 'Right' },
                  { value: 'left', label: 'Left' },
                ]}
                onChange={(rightPanelSide) => commitPatch({ rightPanelSide })}
              />
            </div>

            <WidthSliderRow
              id="right-panel-width-slider"
              label="Queue &amp; Lyrics panel width"
              value={customization.rightPanelWidth}
              min={280}
              max={440}
              onChange={(rightPanelWidth) => onUpdateCustomization({ rightPanelWidth })}
            />

            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
              <div>
                <p className="text-[13.5px] font-medium text-[#FCFCFC]">Spacing</p>
                <p className="mt-0.5 text-[12px] text-[#9696a4]">
                  Tighten to show more music or add extra room to breathe.
                </p>
              </div>
              <NeutralSegmented<DensityPreset>
                value={customization.density}
                ariaLabel="Interface density"
                options={[
                  { value: 'compact', label: 'Compact' },
                  { value: 'comfortable', label: 'Comfortable' },
                  { value: 'spacious', label: 'Spacious' },
                ]}
                onChange={(density) => commitPatch({ density })}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
              <div>
                <p className="text-[13.5px] font-medium text-[#FCFCFC]">Page width</p>
                <p className="mt-0.5 text-[12px] text-[#9696a4]">
                  Choose how wide shelves stretch on larger screens.
                </p>
              </div>
              <NeutralSegmented<ContentWidthPreset>
                value={customization.maxContentWidth}
                ariaLabel="Content width"
                options={[
                  { value: 'narrow', label: 'Narrow' },
                  { value: 'standard', label: 'Standard' },
                  { value: 'wide', label: 'Wide' },
                  { value: 'full', label: 'Full' },
                ]}
                onChange={(maxContentWidth) => commitPatch({ maxContentWidth })}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
              <div>
                <p className="text-[13.5px] font-medium text-[#FCFCFC]">Cards per row on Home</p>
                <p className="mt-0.5 text-[12px] text-[#9696a4]">
                  Adjust how many cards sit side by side on desktop shelves.
                </p>
              </div>
              <NeutralSegmented<HomeShelfColumnsPreset>
                value={customization.homeShelfColumns}
                ariaLabel="Home cards per row"
                options={[
                  { value: 'auto', label: 'Auto' },
                  { value: '3', label: '3' },
                  { value: '4', label: '4' },
                  { value: '5', label: '5' },
                  { value: '6', label: '6' },
                ]}
                onChange={(homeShelfColumns) => commitPatch({ homeShelfColumns })}
              />
            </div>
          </div>
        </section>
      )}

      {/* ───────────── Interface Elements (Grouped) ───────────── */}
      {showElementsCard && (
        <section aria-labelledby="advanced-elements-heading">
          <SectionHeader id="advanced-elements-heading" title="Interface Elements" />

          <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0d0d11]/90 divide-y divide-white/[0.06]">
            <MicroGroupHeading>Workspace</MicroGroupHeading>
            <ToggleRow
              title="Desktop sidebar"
              description="Show navigation and library rail on larger screens."
              checked={customization.showSidebar}
              testId="toggle-show-sidebar"
              onToggle={() => commitPatch({ showSidebar: !customization.showSidebar })}
            />
            {customization.showSidebar && (
              <ToggleRow
                title="Playlists in sidebar"
                description="Display your saved playlists inside the navigation rail."
                checked={customization.showSidebarPlaylists}
                onToggle={() =>
                  commitPatch({
                    showSidebarPlaylists: !customization.showSidebarPlaylists,
                  })
                }
              />
            )}

            <MicroGroupHeading>Top Bar</MicroGroupHeading>
            <ToggleRow
              title="History arrows"
              checked={customization.showHistoryArrows}
              onToggle={() =>
                commitPatch({ showHistoryArrows: !customization.showHistoryArrows })
              }
            />
            <ToggleRow
              title="Listening Party button"
              checked={customization.showPartyButton}
              onToggle={() => commitPatch({ showPartyButton: !customization.showPartyButton })}
            />
            <ToggleRow
              title="Offline button"
              checked={customization.showOfflineControl}
              onToggle={() =>
                commitPatch({ showOfflineControl: !customization.showOfflineControl })
              }
            />

            <MicroGroupHeading>Player Bar</MicroGroupHeading>
            <div className="grid grid-cols-1 divide-y divide-white/[0.06] sm:grid-cols-2 sm:divide-x sm:divide-y-0">
              <div className="divide-y divide-white/[0.06]">
                <ToggleRow
                  title="Album cover"
                  checked={customization.showAlbumArtInPlayerBar}
                  onToggle={() =>
                    commitPatch({
                      showAlbumArtInPlayerBar: !customization.showAlbumArtInPlayerBar,
                    })
                  }
                />
                <ToggleRow
                  title="Like button"
                  checked={customization.showLikeInPlayerBar}
                  onToggle={() =>
                    commitPatch({ showLikeInPlayerBar: !customization.showLikeInPlayerBar })
                  }
                />
                <ToggleRow
                  title="Share button"
                  checked={customization.showShareInPlayerBar}
                  onToggle={() =>
                    commitPatch({ showShareInPlayerBar: !customization.showShareInPlayerBar })
                  }
                />
                <ToggleRow
                  title="Shuffle & repeat"
                  checked={customization.showShuffleRepeatInPlayerBar}
                  onToggle={() =>
                    commitPatch({
                      showShuffleRepeatInPlayerBar: !customization.showShuffleRepeatInPlayerBar,
                    })
                  }
                />
                <ToggleRow
                  title="Volume slider"
                  checked={customization.showVolumeInPlayerBar}
                  onToggle={() =>
                    commitPatch({ showVolumeInPlayerBar: !customization.showVolumeInPlayerBar })
                  }
                />
              </div>
              <div className="divide-y divide-white/[0.06]">
                <ToggleRow
                  title="Lyrics panel button"
                  checked={customization.showLyricsInPlayerBar}
                  onToggle={() =>
                    commitPatch({ showLyricsInPlayerBar: !customization.showLyricsInPlayerBar })
                  }
                />
                <ToggleRow
                  title="Queue panel button"
                  checked={customization.showQueueInPlayerBar}
                  onToggle={() =>
                    commitPatch({ showQueueInPlayerBar: !customization.showQueueInPlayerBar })
                  }
                />
                <ToggleRow
                  title="Mini player button"
                  checked={customization.showMiniPlayerInPlayerBar}
                  onToggle={() =>
                    commitPatch({
                      showMiniPlayerInPlayerBar: !customization.showMiniPlayerInPlayerBar,
                    })
                  }
                />
                <ToggleRow
                  title="Playback tools button"
                  checked={customization.showToolsInPlayerBar}
                  onToggle={() =>
                    commitPatch({ showToolsInPlayerBar: !customization.showToolsInPlayerBar })
                  }
                />
                <ToggleRow
                  title="Equalizer button"
                  checked={customization.showEqInPlayerBar}
                  onToggle={() =>
                    commitPatch({ showEqInPlayerBar: !customization.showEqInPlayerBar })
                  }
                />
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ───────────── Home Page Sections (Drag-and-Drop Reorderable) ───────────── */}
      {showHomeBuilderCard && (
        <section aria-labelledby="advanced-home-heading">
          <SectionHeader
            id="advanced-home-heading"
            title="Home Page Sections"
            action={
              isHomeOpen ? (
                <button
                  type="button"
                  onClick={() => commitPatch({ homeShelves: resetHomeShelves() })}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.02] px-2.5 py-1 text-[12px] font-medium whitespace-nowrap text-[#B8B8C0] transition-colors hover:border-white/[0.2] hover:text-[#FCFCFC]"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  <span>Reset order</span>
                </button>
              ) : undefined
            }
          />

          <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0d0d11]/90 divide-y divide-white/[0.06]">
            {!forceExpandSections && (
              <button
                type="button"
                data-testid="toggle-home-builder"
                onClick={() => setHomeExpanded((prev) => !prev)}
                aria-expanded={isHomeOpen}
                className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-white/[0.02]"
              >
                <div className="min-w-0">
                  <p className="text-[13.5px] font-medium text-[#FCFCFC]">
                    Drag to reorder or hide Home shelves
                  </p>
                  <p className="mt-0.5 text-[12px] text-[#9696a4] tabular-nums">
                    {visibleShelfCount} of {totalShelfCount} shown
                  </p>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1.5 text-[12px] font-medium text-[#B8B8C0]">
                  <span>{isHomeOpen ? 'Hide list' : 'Customize'}</span>
                  <ChevronDown
                    className={`h-4 w-4 transition-transform ${isHomeOpen ? 'rotate-180' : ''}`}
                    aria-hidden="true"
                  />
                </span>
              </button>
            )}

            {isHomeOpen &&
              customization.homeShelves.map((shelf, idx) => {
                const meta = getHomeShelfMeta(shelf.id);
                const isDragging = draggingShelfId === shelf.id;
                const isDropTarget = hoverShelfId === shelf.id && draggingShelfId !== shelf.id;
                return (
                  <div
                    key={shelf.id}
                    draggable
                    data-testid={`shelf-row-${shelf.id}`}
                    onDragStart={(e) => {
                      setDraggingShelfId(shelf.id);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', shelf.id);
                    }}
                    onDragOver={(e) => {
                      if (!draggingShelfId) return;
                      e.preventDefault();
                      setHoverShelfId(shelf.id);
                    }}
                    onDragLeave={() => {
                      if (hoverShelfId === shelf.id) setHoverShelfId(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (draggingShelfId && draggingShelfId !== shelf.id) {
                        commitPatch({
                          homeShelves: reorderHomeShelf(
                            customization.homeShelves,
                            draggingShelfId,
                            shelf.id
                          ),
                        });
                      }
                      setDraggingShelfId(null);
                      setHoverShelfId(null);
                    }}
                    onDragEnd={() => {
                      setDraggingShelfId(null);
                      setHoverShelfId(null);
                    }}
                    className={`flex items-center justify-between gap-3 px-4 py-3 transition-colors ${
                      isDragging
                        ? 'opacity-45 bg-white/[0.04]'
                        : isDropTarget
                        ? 'bg-[#D01840]/12 ring-1 ring-inset ring-[#F06078]/60'
                        : ''
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className="cursor-grab text-[#707080] hover:text-[#FCFCFC] active:cursor-grabbing"
                        aria-hidden="true"
                      >
                        <GripVertical className="h-4 w-4" />
                      </span>
                      <span className="w-4 shrink-0 font-mono text-[11px] text-[#9696a4] tabular-nums">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <p
                          className={`truncate text-[13px] font-medium ${
                            shelf.visible ? 'text-[#FCFCFC]' : 'text-[#9696a4] line-through'
                          }`}
                        >
                          {meta.label}
                        </p>
                        <p className="truncate text-[11.5px] text-[#9696a4]">{meta.description}</p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() =>
                          commitPatch({
                            homeShelves: moveHomeShelf(customization.homeShelves, shelf.id, 'up'),
                          })
                        }
                        aria-label={`Move ${meta.label} up`}
                        className="flex h-7.5 w-7.5 cursor-pointer items-center justify-center rounded-lg bg-white/[0.04] text-[#B8B8C0] transition-colors hover:bg-white/[0.1] hover:text-[#FCFCFC] disabled:cursor-not-allowed disabled:opacity-30"
                      >
                        <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === customization.homeShelves.length - 1}
                        onClick={() =>
                          commitPatch({
                            homeShelves: moveHomeShelf(customization.homeShelves, shelf.id, 'down'),
                          })
                        }
                        aria-label={`Move ${meta.label} down`}
                        className="flex h-7.5 w-7.5 cursor-pointer items-center justify-center rounded-lg bg-white/[0.04] text-[#B8B8C0] transition-colors hover:bg-white/[0.1] hover:text-[#FCFCFC] disabled:cursor-not-allowed disabled:opacity-30"
                      >
                        <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        data-testid={`shelf-toggle-${shelf.id}`}
                        aria-pressed={shelf.visible}
                        aria-label={`${shelf.visible ? 'Hide' : 'Show'} ${meta.label}`}
                        onClick={() =>
                          commitPatch({
                            homeShelves: toggleHomeShelf(customization.homeShelves, shelf.id),
                          })
                        }
                        className={`ml-1 inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11.5px] font-medium transition-colors ${
                          shelf.visible
                            ? 'bg-white/[0.09] text-[#FCFCFC] hover:bg-white/[0.16]'
                            : 'bg-white/[0.03] text-[#9696a4] hover:text-[#FCFCFC]'
                        }`}
                      >
                        {shelf.visible ? (
                          <Eye className="h-3 w-3 text-[#70d69c]" aria-hidden="true" />
                        ) : (
                          <EyeOff className="h-3 w-3" aria-hidden="true" />
                        )}
                        <span>{shelf.visible ? 'Shown' : 'Hidden'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
          </div>
        </section>
      )}

      {/* ───────────── My Saved Layouts + Built-in Presets & Backup ───────────── */}
      {showPresetsCard && (
        <section aria-labelledby="advanced-presets-heading">
          <SectionHeader id="advanced-presets-heading" title="Presets & Saved Layouts" />

          <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0d0d11]/90 divide-y divide-white/[0.06]">
            {/* User-saved custom versions */}
            <div className="space-y-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[13px] font-medium text-[#FCFCFC]">My Versions</p>
                  <p className="text-[11.5px] text-[#8d8d9d]">
                    Save your theme, accent, mini player, and layout as reusable versions (up to 12).
                  </p>
                </div>
                {presetFeedback && (
                  <span role="status" className="text-[11.5px] text-[#70d69c]">
                    {presetFeedback}
                  </span>
                )}
              </div>

              <form onSubmit={handleSaveCurrentLayout} className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={presetNameDraft}
                  onChange={(e) => setPresetNameDraft(e.target.value)}
                  maxLength={36}
                  placeholder="Name current theme & layout…"
                  aria-label="Layout preset name"
                  data-testid="save-layout-name-input"
                  className="h-8.5 min-w-[180px] flex-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 text-[12.5px] text-[#FCFCFC] placeholder-[#80808f] focus:border-[#F06078]/60 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!presetNameDraft.trim()}
                  data-testid="save-layout-btn"
                  className="inline-flex h-8.5 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-[#D01840] px-3 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:bg-[#e1244d] disabled:cursor-not-allowed disabled:bg-white/[0.08] disabled:opacity-45"
                >
                  <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Save version</span>
                </button>
              </form>

              {savedPresets.length === 0 ? (
                <p className="rounded-lg border border-dashed border-white/[0.08] px-3.5 py-3 text-[12px] text-[#8a8a9a]">
                  No saved versions yet. Customize your colors, shelves, and bars, then save it here.
                </p>
              ) : (
                <div className="space-y-2">
                  {savedPresets.map((sp) => {
                    const isActive = sp.id === activePresetId;
                    const isModified =
                      isActive &&
                      !doesPresetMatchState(sp, {
                        theme: activeTheme,
                        glassAccent: activeGlassAccent,
                        miniPlayerTheme: activeMiniPlayerTheme,
                        customization,
                      });
                    const isRenaming = renamingId === sp.id;
                    const shownShelves = sp.customization.homeShelves.filter((s) => s.visible).length;
                    return (
                      <div
                        key={sp.id}
                        data-testid={`saved-preset-${sp.id}`}
                        className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-2.5 transition-colors ${
                          isActive
                            ? 'border-[#F06078]/50 bg-[#D01840]/10'
                            : 'border-white/[0.07] bg-white/[0.02] hover:border-white/[0.15]'
                        }`}
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          <VersionMiniBlueprint preset={sp} />
                          {isRenaming ? (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                handleCommitRename(sp.id);
                              }}
                              className="flex min-w-0 flex-1 items-center gap-1.5"
                            >
                              <input
                                type="text"
                                value={renameDraft}
                                onChange={(e) => setRenameDraft(e.target.value)}
                                maxLength={36}
                                autoFocus
                                aria-label={`Rename ${sp.name}`}
                                data-testid={`rename-input-${sp.id}`}
                                className="h-7.5 min-w-0 flex-1 rounded-md border border-white/[0.16] bg-white/[0.06] px-2.5 text-[12.5px] text-[#FCFCFC] focus:border-[#F06078]/65 focus:outline-none"
                              />
                              <button
                                type="submit"
                                aria-label="Save new name"
                                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md bg-[#D01840] text-[#FCFCFC] hover:bg-[#e1244d]"
                              >
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                aria-label="Cancel rename"
                                onClick={() => {
                                  setRenamingId(null);
                                  setRenameDraft('');
                                }}
                                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[#9696a4] hover:bg-white/[0.08] hover:text-[#FCFCFC]"
                              >
                                <X className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </form>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleApplySavedPreset(sp)}
                              className="min-w-0 flex-1 cursor-pointer text-left"
                            >
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="truncate text-[13px] font-medium text-[#FCFCFC] hover:text-[#F06078]">
                                  {sp.name}
                                </p>
                                {isActive && (
                                  <span
                                    className={`text-[11px] font-medium ${
                                      isModified ? 'text-[#F7BE59]' : 'text-[#F06078]'
                                    }`}
                                  >
                                    {isModified ? 'Modified' : 'Active'}
                                  </span>
                                )}
                              </div>
                              <p className="mt-0.5 truncate text-[11px] capitalize text-[#8d8d9d] tabular-nums">
                                {sp.theme} · {sp.customization.playerBarPosition} bar ·{' '}
                                {sp.customization.playerBarLayout.replace('-', ' ')} ·{' '}
                                {shownShelves}/{sp.customization.homeShelves.length} shelves
                              </p>
                            </button>
                          )}
                        </div>

                        {!isRenaming && (
                          <div className="flex shrink-0 items-center gap-1">
                            {isActive && isModified && (
                              <button
                                type="button"
                                onClick={() => handleUpdateSavedPreset(sp)}
                                title="Overwrite this version with your current changes"
                                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md bg-white/[0.1] px-2 text-[11px] font-medium text-[#FCFCFC] transition-colors hover:bg-[#D01840]"
                              >
                                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                                <span>Update</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setRenamingId(sp.id);
                                setRenameDraft(sp.name);
                              }}
                              title="Rename version"
                              aria-label={`Rename saved layout ${sp.name}`}
                              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[#9696a4] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDuplicateSavedPreset(sp)}
                              title="Duplicate version"
                              aria-label={`Duplicate saved layout ${sp.name}`}
                              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[#9696a4] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
                            >
                              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteSavedPreset(sp.id)}
                              title="Delete version"
                              aria-label={`Delete saved layout ${sp.name}`}
                              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[#9696a4] transition-colors hover:bg-white/[0.08] hover:text-[#F85038]"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Built-in Presets */}
            <div className="grid grid-cols-1 gap-2 p-4 sm:grid-cols-2 lg:grid-cols-3">
              {WORKSPACE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  data-testid={`preset-btn-${preset.id}`}
                  onClick={() => handleApplyBuiltInPreset(preset)}
                  className="flex cursor-pointer flex-col items-start gap-0.5 rounded-lg border border-white/[0.08] bg-white/[0.02] p-3 text-left transition-colors hover:border-[#F06078]/50 hover:bg-white/[0.05]"
                >
                  <span className="text-[13px] font-medium text-[#FCFCFC]">{preset.label}</span>
                  <span className="text-[11.5px] leading-snug text-[#9696a4]">
                    {preset.description}
                  </span>
                </button>
              ))}
            </div>

            {/* JSON Backup */}
            <div className="space-y-3 px-4 py-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[12.5px] text-[#9696a4]">
                  Export or import your full theme and layout setup.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExportDownload}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-white/[0.07] px-3 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.12]"
                  >
                    <Download className="h-3.5 w-3.5 text-[#9696a4]" aria-hidden="true" />
                    <span>Export</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyJson()}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-white/[0.07] px-3 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.12]"
                  >
                    {copied ? (
                      <Check className="h-3.5 w-3.5 text-[#70d69c]" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3.5 w-3.5 text-[#9696a4]" aria-hidden="true" />
                    )}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                  </button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="application/json,.json"
                    className="hidden"
                    onChange={(e) => void handleFileChange(e)}
                  />
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.03] px-3 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.1]"
                  >
                    <Upload className="h-3.5 w-3.5 text-[#9696a4]" aria-hidden="true" />
                    <span>Import file</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowPasteBox((prev) => !prev)}
                    className="inline-flex h-8 cursor-pointer items-center rounded-lg px-2.5 text-[12px] font-medium text-[#9696a4] transition-colors hover:bg-white/[0.06] hover:text-[#FCFCFC]"
                  >
                    {showPasteBox ? 'Hide JSON' : 'Paste JSON'}
                  </button>
                </div>
              </div>

              {showPasteBox && (
                <div className="flex flex-col gap-2 sm:flex-row">
                  <textarea
                    value={importText}
                    onChange={(e) => {
                      setImportText(e.target.value);
                      if (importFeedback) setImportFeedback(null);
                    }}
                    placeholder="Paste a Vesper preset JSON here…"
                    rows={2}
                    aria-label="Paste Vesper preset JSON"
                    className="min-w-0 flex-1 resize-none rounded-lg border border-white/[0.08] bg-white/[0.04] px-3 py-2 font-mono text-[12px] text-[#FCFCFC] placeholder-[#9696a4] focus:border-[#F06078]/60 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={!importText.trim()}
                    onClick={() => handleApplyImportText(importText)}
                    className="inline-flex h-9 shrink-0 cursor-pointer items-center justify-center rounded-lg bg-white/[0.1] px-4 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:bg-[#D01840] disabled:cursor-not-allowed disabled:opacity-40 sm:self-end"
                  >
                    Apply
                  </button>
                </div>
              )}

              {importFeedback && (
                <p
                  role="status"
                  className={`text-[12px] ${
                    importFeedback.kind === 'ok' ? 'text-[#70d69c]' : 'text-[#F85038]'
                  }`}
                >
                  {importFeedback.msg}
                </p>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
