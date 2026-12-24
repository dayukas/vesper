import type { GlassAccentId, MiniPlayerThemeId, ThemeMode } from '../types/music';

export interface AppThemeOption {
  id: ThemeMode;
  label: string;
  tagline: string;
  description: string;
  canvasBg: string;
  sidebarBg: string;
  cardBg: string;
  accent: string;
  accentDeep: string;
  accentSoft: string;
  accentRgb: string;
  borderColor: string;
  previewSecondaryRgb?: string;
  isGlass?: boolean;
}

export const APP_THEME_OPTIONS: readonly AppThemeOption[] = [
  {
    id: 'obsidian',
    label: 'Obsidian',
    tagline: 'Matte dark · Default',
    description: 'Deep studio charcoal paired with warm crimson accents.',
    canvasBg: '#070709',
    sidebarBg: '#09090e',
    cardBg: '#141419',
    accent: '#F06078',
    accentDeep: '#D01840',
    accentSoft: '#FDA4AF',
    accentRgb: '240, 96, 120',
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  {
    id: 'black',
    label: 'Pure Black',
    tagline: '100% true black · OLED',
    description: 'Zero-glow pitch black surfaces designed for OLED displays.',
    canvasBg: '#000000',
    sidebarBg: '#000000',
    cardBg: '#08080a',
    accent: '#F06078',
    accentDeep: '#D01840',
    accentSoft: '#FDA4AF',
    accentRgb: '240, 96, 120',
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  {
    id: 'glassy',
    label: 'Glassy',
    tagline: 'Frosted liquid glass',
    description: 'Translucent panes floating over luminous aurora depth.',
    canvasBg: '#080c17',
    sidebarBg: 'rgba(28, 38, 62, 0.42)',
    cardBg: 'rgba(255, 255, 255, 0.1)',
    accent: '#5CC8FF',
    accentDeep: '#0E78B8',
    accentSoft: '#A5E4FF',
    accentRgb: '92, 200, 255',
    previewSecondaryRgb: '129, 140, 248',
    borderColor: 'rgba(255, 255, 255, 0.2)',
    isGlass: true,
  },
  {
    id: 'midnight',
    label: 'Midnight',
    tagline: 'Deep indigo · Sapphire',
    description: 'Rich navy surfaces with crisp sapphire highlights.',
    canvasBg: '#060a14',
    sidebarBg: '#080d1a',
    cardBg: '#101728',
    accent: '#60A5FA',
    accentDeep: '#2563EB',
    accentSoft: '#BFDBFE',
    accentRgb: '96, 165, 250',
    borderColor: 'rgba(148, 184, 255, 0.14)',
  },
  {
    id: 'forest',
    label: 'Velvet Pine',
    tagline: 'Nocturnal green · Jade',
    description: 'Calm botanical night surfaces accented with jade mist.',
    canvasBg: '#050c09',
    sidebarBg: '#07110d',
    cardBg: '#0f1c17',
    accent: '#34D399',
    accentDeep: '#059669',
    accentSoft: '#A7F3D0',
    accentRgb: '52, 211, 153',
    borderColor: 'rgba(110, 231, 183, 0.13)',
  },
  {
    id: 'sunset',
    label: 'Ember Dusk',
    tagline: 'Warm plum · Amber',
    description: 'Dusk-toned charcoal warmed by golden-coral highlights.',
    canvasBg: '#10080b',
    sidebarBg: '#140b0f',
    cardBg: '#1e1217',
    accent: '#FB923C',
    accentDeep: '#EA580C',
    accentSoft: '#FED7AA',
    accentRgb: '251, 146, 60',
    borderColor: 'rgba(251, 176, 120, 0.14)',
  },
  {
    id: 'graphite',
    label: 'Graphite',
    tagline: 'Neutral studio · Silver',
    description: 'Distraction-free monochrome gray with silver accents.',
    canvasBg: '#0d0d10',
    sidebarBg: '#101013',
    cardBg: '#18181c',
    accent: '#E4E4E7',
    accentDeep: '#52525B',
    accentSoft: '#FAFAFA',
    accentRgb: '228, 228, 231',
    borderColor: 'rgba(255, 255, 255, 0.11)',
  },
] as const;

export function getAppThemeOption(id: ThemeMode): AppThemeOption {
  return APP_THEME_OPTIONS.find((opt) => opt.id === id) ?? APP_THEME_OPTIONS[0];
}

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
    id: 'frosted',
    label: 'Frosted Smoke',
    shortLabel: 'Frosted',
    description: 'Dense blurred smoke glass for calm readability anywhere',
  },
  {
    id: 'tinted',
    label: 'Accent Tinted',
    shortLabel: 'Tinted',
    description: 'Frosted surface gently infused with your active accent color',
  },
  {
    id: 'ambient',
    label: 'Ambient Glow',
    shortLabel: 'Ambient',
    description: 'See-through tint matched to the song artwork',
  },
  {
    id: 'minimal',
    label: 'Edge Minimal',
    shortLabel: 'Minimal',
    description: 'Borderless soft vignette built for clean desktop lyrics',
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
  if (
    value === 'clear' ||
    value === 'glass' ||
    value === 'frosted' ||
    value === 'tinted' ||
    value === 'ambient' ||
    value === 'minimal' ||
    value === 'obsidian'
  ) {
    return value;
  }
  return DEFAULT_MINI_PLAYER_THEME;
}

export function getMiniPlayerThemeOption(id: MiniPlayerThemeId): MiniPlayerThemeOption {
  return (
    MINI_PLAYER_THEME_OPTIONS.find((opt) => opt.id === id) ??
    MINI_PLAYER_THEME_OPTIONS[MINI_PLAYER_THEME_OPTIONS.length - 1]
  );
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
  if (
    value === 'glassy' ||
    value === 'black' ||
    value === 'midnight' ||
    value === 'forest' ||
    value === 'sunset' ||
    value === 'graphite'
  ) {
    return value;
  }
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
