import type { GlassAccentId, MiniPlayerThemeId, ThemeMode } from '../types/music';

export interface MiniPlayerThemeOption {
  id: MiniPlayerThemeId;
  label: string;
  shortLabel: string;
  description: string;
}

export const MINI_PLAYER_THEME_OPTIONS: readonly MiniPlayerThemeOption[] = [
  {
    id: 'clear',
    label: 'Crystal Clear',
    shortLabel: 'Clear',
    description: '100% transparent — see everything behind with floating lyrics',
  },
  {
    id: 'glass',
    label: 'Clear Glass',
    shortLabel: 'Glass',
    description: 'Light translucent tint with crisp edge sheen',
  },
  {
    id: 'ambient',
    label: 'Ambient Glow',
    shortLabel: 'Ambient',
    description: 'See-through tint matched to the song artwork',
  },
  {
    id: 'obsidian',
    label: 'Matte Obsidian',
    shortLabel: 'Obsidian',
    description: 'Solid dark background for maximum contrast',
  },
] as const;

export const DEFAULT_MINI_PLAYER_THEME: MiniPlayerThemeId = 'obsidian';

export function normalizeMiniPlayerTheme(value: unknown): MiniPlayerThemeId {
  if (value === 'clear' || value === 'glass' || value === 'ambient' || value === 'obsidian') {
    return value;
  }
  return DEFAULT_MINI_PLAYER_THEME;
}

export function getMiniPlayerThemeOption(id: MiniPlayerThemeId): MiniPlayerThemeOption {
  return MINI_PLAYER_THEME_OPTIONS.find((opt) => opt.id === id) ?? MINI_PLAYER_THEME_OPTIONS[3];
}

export interface GlassAccentOption {
  id: GlassAccentId;
  label: string;
  accent: string;
  soft: string;
  deep: string;
  rgb: string;
  secondaryRgb: string;
}

export const GLASS_ACCENT_OPTIONS: readonly GlassAccentOption[] = [
  {
    id: 'ice',
    label: 'Arctic Ice',
    accent: '#5CC8FF',
    soft: '#A5E4FF',
    deep: '#0E78B8',
    rgb: '92, 200, 255',
    secondaryRgb: '129, 140, 248',
  },
  {
    id: 'rose',
    label: 'Velvet Rose',
    accent: '#F06078',
    soft: '#FDA4AF',
    deep: '#C81840',
    rgb: '240, 96, 120',
    secondaryRgb: '244, 114, 182',
  },
  {
    id: 'violet',
    label: 'Amethyst',
    accent: '#B18CFF',
    soft: '#D4C2FF',
    deep: '#6D3CE0',
    rgb: '177, 140, 255',
    secondaryRgb: '96, 165, 250',
  },
  {
    id: 'emerald',
    label: 'Jade Mist',
    accent: '#3AD69F',
    soft: '#86EFAC',
    deep: '#0B8F63',
    rgb: '58, 214, 159',
    secondaryRgb: '45, 212, 191',
  },
  {
    id: 'amber',
    label: 'Champagne',
    accent: '#F7BE59',
    soft: '#FDE68A',
    deep: '#B87212',
    rgb: '247, 190, 89',
    secondaryRgb: '251, 146, 60',
  },
] as const;

export const DEFAULT_THEME_MODE: ThemeMode = 'obsidian';
export const DEFAULT_GLASS_ACCENT: GlassAccentId = 'ice';

export function normalizeThemeMode(value: unknown): ThemeMode {
  if (value === 'glassy') return 'glassy';
  if (value === 'black') return 'black';
  return 'obsidian';
}

export function normalizeGlassAccent(value: unknown): GlassAccentId {
  if (
    value === 'ice' ||
    value === 'rose' ||
    value === 'violet' ||
    value === 'emerald' ||
    value === 'amber'
  ) {
    return value;
  }
  return DEFAULT_GLASS_ACCENT;
}

export function getGlassAccentOption(id: GlassAccentId): GlassAccentOption {
  return GLASS_ACCENT_OPTIONS.find((opt) => opt.id === id) ?? GLASS_ACCENT_OPTIONS[0];
}

export function applyThemeToDocument(
  theme: ThemeMode,
  glassAccent: GlassAccentId,
  doc: Document | null = typeof document !== 'undefined' ? document : null
): void {
  if (!doc?.documentElement) return;
  const root = doc.documentElement;
  const safeTheme = normalizeThemeMode(theme);
  const safeAccent = normalizeGlassAccent(glassAccent);
  const opt = getGlassAccentOption(safeAccent);

  root.dataset.theme = safeTheme;
  root.dataset.glassAccent = safeAccent;

  if (safeTheme === 'glassy') {
    root.style.setProperty('--vesper-glass-accent', opt.accent);
    root.style.setProperty('--vesper-glass-accent-soft', opt.soft);
    root.style.setProperty('--vesper-glass-accent-deep', opt.deep);
    root.style.setProperty('--vesper-glass-rgb', opt.rgb);
    root.style.setProperty('--vesper-glass-secondary-rgb', opt.secondaryRgb);
  } else {
    root.style.removeProperty('--vesper-glass-accent');
    root.style.removeProperty('--vesper-glass-accent-soft');
    root.style.removeProperty('--vesper-glass-accent-deep');
    root.style.removeProperty('--vesper-glass-rgb');
    root.style.removeProperty('--vesper-glass-secondary-rgb');
  }
}
