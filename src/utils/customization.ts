import type { GlassAccentId, MiniPlayerThemeId, ThemeMode } from '../types/music';
import {
  getAppThemeOption,
  getGlassAccentOption,
  normalizeGlassAccent,
  normalizeMiniPlayerTheme,
  normalizeThemeMode,
} from './theme';

export const UI_CUSTOMIZATION_STORAGE_KEY = 'vesper_ui_customization_v1';
export const SAVED_USER_PRESETS_STORAGE_KEY = 'vesper_saved_presets_v1';

export type AccentMode = 'theme' | 'custom' | 'artwork';
export type FontPreset = 'modern' | 'editorial' | 'clean' | 'mono';
export type CornerRadiusPreset = 'sharp' | 'rounded' | 'soft' | 'pill';
export type SurfaceDepthPreset = 'flat' | 'layered' | 'elevated';
export type ArtworkStylePreset = 'square' | 'rounded' | 'soft';
export type SidebarSide = 'left' | 'right';
export type SidebarStyle = 'full' | 'compact';
export type TopBarPosition = 'above' | 'below' | 'hidden';
export type TopBarSearchAlign = 'left' | 'center' | 'right';
export type TopBarStyle = 'comfortable' | 'compact';
export type PlayerBarPosition = 'bottom' | 'floating' | 'top';
export type PlayerBarStyle = 'full' | 'compact';
export type PlayerBarLayout = 'standard' | 'track-center' | 'controls-right';
export type PlayerBarProgressPlacement = 'inline' | 'edge';
export type DensityPreset = 'compact' | 'comfortable' | 'spacious';
export type ContentWidthPreset = 'narrow' | 'standard' | 'wide' | 'full';
export type RightPanelSide = 'opposite' | 'right' | 'left';
export type MiniPlayerLyricAlign = 'left' | 'center';
export type HomeShelfColumnsPreset = 'auto' | '3' | '4' | '5' | '6';

export type HomeShelfId =
  | 'spotlight'
  | 'recent'
  | 'madeFor'
  | 'community'
  | 'topMixes'
  | 'stations'
  | 'moreLike'
  | 'trending'
  | 'moods'
  | 'artists';

export interface HomeShelfConfig {
  id: HomeShelfId;
  visible: boolean;
}

export interface HomeShelfMeta {
  id: HomeShelfId;
  label: string;
  description: string;
}

export const HOME_SHELF_META: readonly HomeShelfMeta[] = [
  { id: 'spotlight', label: 'Featured Spotlight', description: 'Top playlist hero or welcome banner' },
  { id: 'recent', label: 'Recent Shortcuts', description: 'Quick-access grid of recent playlists & mixes' },
  { id: 'madeFor', label: 'Made For You', description: 'Personalized daily and weekly mixes' },
  { id: 'community', label: 'Community Playlists', description: 'Public playlists shared by listeners' },
  { id: 'topMixes', label: 'Your Top Mixes', description: 'Genre and mood mixes tailored to your taste' },
  { id: 'stations', label: 'Recommended Stations', description: 'Non-stop artist radio stations' },
  { id: 'moreLike', label: 'More Like Your Artists', description: 'Deep-cut rows inspired by favorite artists' },
  { id: 'trending', label: 'Trending Now', description: 'Compact numbered list of top playable tracks' },
  { id: 'moods', label: 'Browse by Mood', description: 'Filterable tracks across listening moods' },
  { id: 'artists', label: 'Your Artists', description: 'Circular portraits of favorite and popular artists' },
] as const;

export const DEFAULT_HOME_SHELVES: readonly HomeShelfConfig[] = HOME_SHELF_META.map((m) => ({
  id: m.id,
  visible: true,
}));

export const CUSTOM_ACCENT_SWATCHES: readonly { label: string; hex: string }[] = [
  { label: 'Crimson', hex: '#F06078' },
  { label: 'Coral', hex: '#FF785A' },
  { label: 'Amber', hex: '#F7BE59' },
  { label: 'Emerald', hex: '#34D399' },
  { label: 'Cyan', hex: '#38BDF8' },
  { label: 'Indigo', hex: '#818CF8' },
  { label: 'Violet', hex: '#C084FC' },
  { label: 'Silver', hex: '#E4E4E7' },
] as const;

export interface MiniPlayerStyleConfig {
  opacity: number; // 30..100
  blurPx: number; // 0..28
  lyricScale: number; // 85..130
  lyricAlign: MiniPlayerLyricAlign;
  showAmbientGlow: boolean;
  showBorderGlow: boolean;
}

export interface UiCustomization {
  // Appearance
  accentMode: AccentMode;
  customAccentHex: string;
  fontPreset: FontPreset;
  fontScale: number; // 90..115
  cornerRadius: CornerRadiusPreset;
  surfaceDepth: SurfaceDepthPreset;
  artworkStyle: ArtworkStylePreset;
  ambientGlowIntensity: number; // 0..100
  glassBlurIntensity: number; // 0..100
  reduceMotion: boolean;
  showAmbientEdgeLine: boolean;
  // Mini player appearance
  miniPlayer: MiniPlayerStyleConfig;
  // Advanced layout & placement
  sidebarSide: SidebarSide;
  sidebarStyle: SidebarStyle;
  sidebarWidth: number; // 224..380
  showSidebar: boolean;
  showSidebarPlaylists: boolean;
  showSidebarNavLabels: boolean;
  topBarPosition: TopBarPosition;
  topBarSearchAlign: TopBarSearchAlign;
  topBarStyle: TopBarStyle;
  playerBarPosition: PlayerBarPosition;
  playerBarStyle: PlayerBarStyle;
  playerBarLayout: PlayerBarLayout;
  playerBarProgressPlacement: PlayerBarProgressPlacement;
  rightPanelSide: RightPanelSide;
  rightPanelWidth: number; // 280..440
  density: DensityPreset;
  maxContentWidth: ContentWidthPreset;
  // Chrome element visibility
  showHistoryArrows: boolean;
  showPartyButton: boolean;
  showOfflineControl: boolean;
  showAlbumArtInPlayerBar: boolean;
  showLikeInPlayerBar: boolean;
  showShareInPlayerBar: boolean;
  showShuffleRepeatInPlayerBar: boolean;
  showLyricsInPlayerBar: boolean;
  showQueueInPlayerBar: boolean;
  showMiniPlayerInPlayerBar: boolean;
  showToolsInPlayerBar: boolean;
  showEqInPlayerBar: boolean;
  showVolumeInPlayerBar: boolean;
  // Home page shelves & canvas
  homeShelfColumns: HomeShelfColumnsPreset;
  homeShelves: HomeShelfConfig[];
}

export const DEFAULT_CUSTOMIZATION: UiCustomization = {
  accentMode: 'theme',
  customAccentHex: '#F06078',
  fontPreset: 'modern',
  fontScale: 100,
  cornerRadius: 'rounded',
  surfaceDepth: 'layered',
  artworkStyle: 'rounded',
  ambientGlowIntensity: 70,
  glassBlurIntensity: 100,
  reduceMotion: false,
  showAmbientEdgeLine: true,
  miniPlayer: {
    opacity: 82,
    blurPx: 14,
    lyricScale: 100,
    lyricAlign: 'center',
    showAmbientGlow: true,
    showBorderGlow: true,
  },
  sidebarSide: 'left',
  sidebarStyle: 'full',
  sidebarWidth: 264,
  showSidebar: true,
  showSidebarPlaylists: true,
  showSidebarNavLabels: true,
  topBarPosition: 'above',
  topBarSearchAlign: 'center',
  topBarStyle: 'comfortable',
  playerBarPosition: 'bottom',
  playerBarStyle: 'full',
  playerBarLayout: 'standard',
  playerBarProgressPlacement: 'inline',
  rightPanelSide: 'opposite',
  rightPanelWidth: 304,
  density: 'comfortable',
  maxContentWidth: 'standard',
  showHistoryArrows: true,
  showPartyButton: true,
  showOfflineControl: true,
  showAlbumArtInPlayerBar: true,
  showLikeInPlayerBar: true,
  showShareInPlayerBar: true,
  showShuffleRepeatInPlayerBar: true,
  showLyricsInPlayerBar: true,
  showQueueInPlayerBar: true,
  showMiniPlayerInPlayerBar: true,
  showToolsInPlayerBar: true,
  showEqInPlayerBar: true,
  showVolumeInPlayerBar: true,
  homeShelfColumns: 'auto',
  homeShelves: DEFAULT_HOME_SHELVES.map((s) => ({ ...s })),
};

export interface WorkspacePreset {
  id: string;
  label: string;
  description: string;
  theme?: ThemeMode;
  glassAccent?: GlassAccentId;
  miniPlayerTheme?: MiniPlayerThemeId;
  patch: Partial<UiCustomization>;
}

export interface SavedUserPreset {
  id: string;
  name: string;
  savedAt: string;
  theme: ThemeMode;
  glassAccent: GlassAccentId;
  miniPlayerTheme: MiniPlayerThemeId;
  customization: UiCustomization;
}

export const WORKSPACE_PRESETS: readonly WorkspacePreset[] = [
  {
    id: 'default',
    label: 'Vesper Default',
    description: 'Left sidebar, bottom bar, balanced Obsidian look.',
    theme: 'obsidian',
    miniPlayerTheme: 'obsidian',
    patch: {
      accentMode: 'theme',
      fontPreset: 'modern',
      fontScale: 100,
      cornerRadius: 'rounded',
      surfaceDepth: 'layered',
      artworkStyle: 'rounded',
      ambientGlowIntensity: 70,
      glassBlurIntensity: 100,
      reduceMotion: false,
      showAmbientEdgeLine: true,
      sidebarSide: 'left',
      sidebarStyle: 'full',
      sidebarWidth: 264,
      showSidebar: true,
      showSidebarPlaylists: true,
      showSidebarNavLabels: true,
      topBarPosition: 'above',
      topBarSearchAlign: 'center',
      topBarStyle: 'comfortable',
      playerBarPosition: 'bottom',
      playerBarStyle: 'full',
      playerBarLayout: 'standard',
      playerBarProgressPlacement: 'inline',
      rightPanelSide: 'opposite',
      rightPanelWidth: 304,
      density: 'comfortable',
      maxContentWidth: 'standard',
      showHistoryArrows: true,
      showPartyButton: true,
      showOfflineControl: true,
      showAlbumArtInPlayerBar: true,
      showLikeInPlayerBar: true,
      showShareInPlayerBar: true,
      showShuffleRepeatInPlayerBar: true,
      showLyricsInPlayerBar: true,
      showQueueInPlayerBar: true,
      showMiniPlayerInPlayerBar: true,
      showToolsInPlayerBar: true,
      showEqInPlayerBar: true,
      showVolumeInPlayerBar: true,
      homeShelfColumns: 'auto',
    },
  },
  {
    id: 'minimal-focus',
    label: 'Minimal Focus',
    description: 'Floating edge-scrub dock, icon rail, reduced chrome.',
    theme: 'glassy',
    glassAccent: 'ice',
    miniPlayerTheme: 'frosted',
    patch: {
      accentMode: 'theme',
      cornerRadius: 'soft',
      surfaceDepth: 'elevated',
      ambientGlowIntensity: 55,
      sidebarSide: 'left',
      sidebarStyle: 'compact',
      showSidebar: true,
      showSidebarPlaylists: false,
      showSidebarNavLabels: true,
      topBarPosition: 'above',
      topBarSearchAlign: 'center',
      topBarStyle: 'compact',
      playerBarPosition: 'floating',
      playerBarStyle: 'compact',
      playerBarLayout: 'standard',
      playerBarProgressPlacement: 'edge',
      density: 'spacious',
      maxContentWidth: 'standard',
      showHistoryArrows: false,
      showPartyButton: false,
      showOfflineControl: false,
      showShareInPlayerBar: false,
      showShuffleRepeatInPlayerBar: true,
      showVolumeInPlayerBar: true,
    },
  },
  {
    id: 'studio-console',
    label: 'Studio Console',
    description: 'Top track-center deck, right sidebar, tight spacing.',
    theme: 'graphite',
    miniPlayerTheme: 'obsidian',
    patch: {
      accentMode: 'theme',
      fontPreset: 'mono',
      fontScale: 95,
      cornerRadius: 'sharp',
      surfaceDepth: 'flat',
      artworkStyle: 'square',
      ambientGlowIntensity: 20,
      sidebarSide: 'right',
      sidebarStyle: 'full',
      sidebarWidth: 256,
      showSidebar: true,
      showSidebarPlaylists: true,
      showSidebarNavLabels: true,
      topBarPosition: 'above',
      topBarSearchAlign: 'left',
      topBarStyle: 'compact',
      playerBarPosition: 'top',
      playerBarStyle: 'compact',
      playerBarLayout: 'track-center',
      playerBarProgressPlacement: 'edge',
      density: 'compact',
      maxContentWidth: 'wide',
    },
  },
  {
    id: 'wide-cinema',
    label: 'Wide Cinema',
    description: 'Hidden sidebar, floating bar, artwork-matched glow.',
    theme: 'midnight',
    miniPlayerTheme: 'ambient',
    patch: {
      accentMode: 'artwork',
      cornerRadius: 'soft',
      surfaceDepth: 'elevated',
      ambientGlowIntensity: 95,
      showSidebar: false,
      topBarPosition: 'above',
      topBarSearchAlign: 'center',
      topBarStyle: 'compact',
      playerBarPosition: 'floating',
      playerBarStyle: 'full',
      playerBarLayout: 'track-center',
      playerBarProgressPlacement: 'edge',
      density: 'spacious',
      maxContentWidth: 'full',
    },
  },
  {
    id: 'oled-stealth',
    label: 'OLED Stealth',
    description: 'Pure black canvas, zero glow, crisp minimal motion.',
    theme: 'black',
    miniPlayerTheme: 'minimal',
    patch: {
      accentMode: 'theme',
      surfaceDepth: 'flat',
      ambientGlowIntensity: 0,
      glassBlurIntensity: 0,
      reduceMotion: true,
      showAmbientEdgeLine: false,
      cornerRadius: 'rounded',
      density: 'comfortable',
      playerBarPosition: 'bottom',
      playerBarLayout: 'standard',
      playerBarProgressPlacement: 'inline',
      topBarPosition: 'above',
      sidebarStyle: 'full',
      showSidebar: true,
    },
  },
] as const;

export function isValidHexColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value.trim());
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

export function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.trim().replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return [240, 96, 120];
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

export function rgbTupleToHex(r: number, g: number, b: number): string {
  const toHex = (v: number) => clampByte(v).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function rgbStringToHex(rgbStr: string): string | null {
  const parts = rgbStr.split(',').map((p) => Number(p.trim()));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  return rgbTupleToHex(parts[0], parts[1], parts[2]);
}

function mixRgb(
  a: [number, number, number],
  b: [number, number, number],
  ratio: number
): [number, number, number] {
  const t = Math.max(0, Math.min(1, ratio));
  return [
    clampByte(a[0] + (b[0] - a[0]) * t),
    clampByte(a[1] + (b[1] - a[1]) * t),
    clampByte(a[2] + (b[2] - a[2]) * t),
  ];
}

export interface AccentTokens {
  accent: string;
  soft: string;
  deep: string;
  rgb: string;
  deepRgb: string;
  onAccent: string;
}

export function getReadableTextOnHex(hex: string): '#070709' | '#FCFCFC' {
  const [r, g, b] = hexToRgbTuple(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.42 ? '#070709' : '#FCFCFC';
}

export function deriveAccentTokens(hex: string): AccentTokens {
  const safeHex = isValidHexColor(hex) ? hex.trim().toUpperCase() : DEFAULT_CUSTOMIZATION.customAccentHex;
  const base = hexToRgbTuple(safeHex);
  const softRgb = mixRgb(base, [255, 255, 255], 0.42);
  const deepRgb = mixRgb(base, [10, 10, 14], 0.34);
  return {
    accent: safeHex,
    soft: rgbTupleToHex(softRgb[0], softRgb[1], softRgb[2]).toUpperCase(),
    deep: rgbTupleToHex(deepRgb[0], deepRgb[1], deepRgb[2]).toUpperCase(),
    rgb: `${base[0]}, ${base[1]}, ${base[2]}`,
    deepRgb: `${deepRgb[0]}, ${deepRgb[1]}, ${deepRgb[2]}`,
    onAccent: getReadableTextOnHex(safeHex),
  };
}

const VALID_HOME_SHELF_IDS = new Set<HomeShelfId>(HOME_SHELF_META.map((m) => m.id));

export function normalizeHomeShelves(raw: unknown): HomeShelfConfig[] {
  if (!Array.isArray(raw)) return DEFAULT_HOME_SHELVES.map((s) => ({ ...s }));
  const seen = new Set<HomeShelfId>();
  const out: HomeShelfConfig[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as { id?: unknown; visible?: unknown };
    if (typeof candidate.id !== 'string' || !VALID_HOME_SHELF_IDS.has(candidate.id as HomeShelfId)) {
      continue;
    }
    const id = candidate.id as HomeShelfId;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ id, visible: candidate.visible !== false });
  }
  for (const meta of HOME_SHELF_META) {
    if (!seen.has(meta.id)) {
      out.push({ id: meta.id, visible: true });
    }
  }
  return out;
}

export function moveHomeShelf(
  shelves: readonly HomeShelfConfig[],
  id: HomeShelfId,
  direction: 'up' | 'down'
): HomeShelfConfig[] {
  const copy = normalizeHomeShelves(shelves);
  const idx = copy.findIndex((s) => s.id === id);
  if (idx < 0) return copy;
  const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (targetIdx < 0 || targetIdx >= copy.length) return copy;
  const temp = copy[idx];
  copy[idx] = copy[targetIdx];
  copy[targetIdx] = temp;
  return copy;
}

export function reorderHomeShelf(
  shelves: readonly HomeShelfConfig[],
  fromId: HomeShelfId,
  toId: HomeShelfId
): HomeShelfConfig[] {
  const copy = normalizeHomeShelves(shelves);
  if (fromId === toId) return copy;
  const fromIdx = copy.findIndex((s) => s.id === fromId);
  const toIdx = copy.findIndex((s) => s.id === toId);
  if (fromIdx < 0 || toIdx < 0) return copy;
  const [moved] = copy.splice(fromIdx, 1);
  copy.splice(toIdx, 0, moved);
  return copy;
}

export function toggleHomeShelf(
  shelves: readonly HomeShelfConfig[],
  id: HomeShelfId
): HomeShelfConfig[] {
  return normalizeHomeShelves(shelves).map((s) =>
    s.id === id ? { ...s, visible: !s.visible } : s
  );
}

export function resetHomeShelves(): HomeShelfConfig[] {
  return DEFAULT_HOME_SHELVES.map((s) => ({ ...s }));
}

export function setAllHomeShelvesVisibility(
  shelves: readonly HomeShelfConfig[],
  visible: boolean
): HomeShelfConfig[] {
  return normalizeHomeShelves(shelves).map((s) => ({ ...s, visible }));
}

function pickOne<T extends string>(val: unknown, allowed: readonly T[], fallback: T): T {
  return typeof val === 'string' && (allowed as readonly string[]).includes(val)
    ? (val as T)
    : fallback;
}

function pickBool(val: unknown, fallback: boolean): boolean {
  return typeof val === 'boolean' ? val : fallback;
}

export function normalizeCustomization(raw: unknown): UiCustomization {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_CUSTOMIZATION,
      miniPlayer: { ...DEFAULT_CUSTOMIZATION.miniPlayer },
      homeShelves: DEFAULT_HOME_SHELVES.map((s) => ({ ...s })),
    };
  }
  const src = raw as Record<string, unknown>;
  const miniSrc = (src.miniPlayer && typeof src.miniPlayer === 'object'
    ? src.miniPlayer
    : {}) as Record<string, unknown>;
  const d = DEFAULT_CUSTOMIZATION;

  return {
    accentMode: pickOne(src.accentMode, ['theme', 'custom', 'artwork'], d.accentMode),
    customAccentHex: isValidHexColor(src.customAccentHex)
      ? src.customAccentHex.trim().toUpperCase()
      : d.customAccentHex,
    fontPreset: pickOne(src.fontPreset, ['modern', 'editorial', 'clean', 'mono'], d.fontPreset),
    fontScale: clampInt(src.fontScale, 90, 115, d.fontScale),
    cornerRadius: pickOne(src.cornerRadius, ['sharp', 'rounded', 'soft', 'pill'], d.cornerRadius),
    surfaceDepth: pickOne(src.surfaceDepth, ['flat', 'layered', 'elevated'], d.surfaceDepth),
    artworkStyle: pickOne(src.artworkStyle, ['square', 'rounded', 'soft'], d.artworkStyle),
    ambientGlowIntensity: clampInt(src.ambientGlowIntensity, 0, 100, d.ambientGlowIntensity),
    glassBlurIntensity: clampInt(src.glassBlurIntensity, 0, 100, d.glassBlurIntensity),
    reduceMotion: pickBool(src.reduceMotion, d.reduceMotion),
    showAmbientEdgeLine: pickBool(src.showAmbientEdgeLine, d.showAmbientEdgeLine),
    miniPlayer: {
      opacity: clampInt(miniSrc.opacity, 30, 100, d.miniPlayer.opacity),
      blurPx: clampInt(miniSrc.blurPx, 0, 28, d.miniPlayer.blurPx),
      lyricScale: clampInt(miniSrc.lyricScale, 85, 130, d.miniPlayer.lyricScale),
      lyricAlign: pickOne(miniSrc.lyricAlign, ['left', 'center'], d.miniPlayer.lyricAlign),
      showAmbientGlow: pickBool(miniSrc.showAmbientGlow, d.miniPlayer.showAmbientGlow),
      showBorderGlow: pickBool(miniSrc.showBorderGlow, d.miniPlayer.showBorderGlow),
    },
    sidebarSide: pickOne(src.sidebarSide, ['left', 'right'], d.sidebarSide),
    sidebarStyle: pickOne(src.sidebarStyle, ['full', 'compact'], d.sidebarStyle),
    sidebarWidth: clampInt(src.sidebarWidth, 224, 380, d.sidebarWidth),
    showSidebar: pickBool(src.showSidebar, d.showSidebar),
    showSidebarPlaylists: pickBool(src.showSidebarPlaylists, d.showSidebarPlaylists),
    showSidebarNavLabels: pickBool(src.showSidebarNavLabels, d.showSidebarNavLabels),
    topBarPosition: pickOne(src.topBarPosition, ['above', 'below', 'hidden'], d.topBarPosition),
    topBarSearchAlign: pickOne(src.topBarSearchAlign, ['left', 'center', 'right'], d.topBarSearchAlign),
    topBarStyle: pickOne(src.topBarStyle, ['comfortable', 'compact'], d.topBarStyle),
    playerBarPosition: pickOne(src.playerBarPosition, ['bottom', 'floating', 'top'], d.playerBarPosition),
    playerBarStyle: pickOne(src.playerBarStyle, ['full', 'compact'], d.playerBarStyle),
    playerBarLayout: pickOne(
      src.playerBarLayout,
      ['standard', 'track-center', 'controls-right'],
      d.playerBarLayout
    ),
    playerBarProgressPlacement: pickOne(
      src.playerBarProgressPlacement,
      ['inline', 'edge'],
      d.playerBarProgressPlacement
    ),
    rightPanelSide: pickOne(src.rightPanelSide, ['opposite', 'right', 'left'], d.rightPanelSide),
    rightPanelWidth: clampInt(src.rightPanelWidth, 280, 440, d.rightPanelWidth),
    density: pickOne(src.density, ['compact', 'comfortable', 'spacious'], d.density),
    maxContentWidth: pickOne(
      src.maxContentWidth,
      ['narrow', 'standard', 'wide', 'full'],
      d.maxContentWidth
    ),
    showHistoryArrows: pickBool(src.showHistoryArrows, d.showHistoryArrows),
    showPartyButton: pickBool(src.showPartyButton, d.showPartyButton),
    showOfflineControl: pickBool(src.showOfflineControl, d.showOfflineControl),
    showAlbumArtInPlayerBar: pickBool(src.showAlbumArtInPlayerBar, d.showAlbumArtInPlayerBar),
    showLikeInPlayerBar: pickBool(src.showLikeInPlayerBar, d.showLikeInPlayerBar),
    showShareInPlayerBar: pickBool(src.showShareInPlayerBar, d.showShareInPlayerBar),
    showShuffleRepeatInPlayerBar: pickBool(
      src.showShuffleRepeatInPlayerBar,
      d.showShuffleRepeatInPlayerBar
    ),
    showLyricsInPlayerBar: pickBool(src.showLyricsInPlayerBar, d.showLyricsInPlayerBar),
    showQueueInPlayerBar: pickBool(src.showQueueInPlayerBar, d.showQueueInPlayerBar),
    showMiniPlayerInPlayerBar: pickBool(src.showMiniPlayerInPlayerBar, d.showMiniPlayerInPlayerBar),
    showToolsInPlayerBar: pickBool(src.showToolsInPlayerBar, d.showToolsInPlayerBar),
    showEqInPlayerBar: pickBool(src.showEqInPlayerBar, d.showEqInPlayerBar),
    showVolumeInPlayerBar: pickBool(src.showVolumeInPlayerBar, d.showVolumeInPlayerBar),
    homeShelfColumns: pickOne(
      src.homeShelfColumns,
      ['auto', '3', '4', '5', '6'],
      d.homeShelfColumns
    ),
    homeShelves: normalizeHomeShelves(src.homeShelves),
  };
}

export function loadCustomization(): UiCustomization {
  try {
    if (typeof localStorage === 'undefined') return normalizeCustomization(null);
    const raw = localStorage.getItem(UI_CUSTOMIZATION_STORAGE_KEY);
    if (!raw) return normalizeCustomization(null);
    return normalizeCustomization(JSON.parse(raw));
  } catch {
    return normalizeCustomization(null);
  }
}

export function saveCustomization(customization: UiCustomization): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(UI_CUSTOMIZATION_STORAGE_KEY, JSON.stringify(customization));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function normalizeSavedPresets(raw: unknown): SavedUserPreset[] {
  if (!Array.isArray(raw)) return [];
  const out: SavedUserPreset[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<SavedUserPreset>;
    const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 36) : '';
    const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : '';
    if (!name || !id) continue;
    out.push({
      id,
      name,
      savedAt: typeof obj.savedAt === 'string' ? obj.savedAt : new Date().toISOString(),
      theme: normalizeThemeMode(obj.theme),
      glassAccent: normalizeGlassAccent(obj.glassAccent),
      miniPlayerTheme: normalizeMiniPlayerTheme(obj.miniPlayerTheme),
      customization: normalizeCustomization(obj.customization),
    });
    if (out.length >= 12) break;
  }
  return out;
}

export function loadSavedPresets(): SavedUserPreset[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(SAVED_USER_PRESETS_STORAGE_KEY);
    if (!raw) return [];
    return normalizeSavedPresets(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function saveUserPresets(presets: readonly SavedUserPreset[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(SAVED_USER_PRESETS_STORAGE_KEY, JSON.stringify(presets.slice(0, 12)));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function createSavedPreset(
  name: string,
  input: {
    theme: ThemeMode;
    glassAccent: GlassAccentId;
    miniPlayerTheme: MiniPlayerThemeId;
    customization: UiCustomization;
  }
): SavedUserPreset {
  const cleanName = name.trim().slice(0, 36) || 'Custom Layout';
  return {
    id: `preset_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    savedAt: new Date().toISOString(),
    theme: normalizeThemeMode(input.theme),
    glassAccent: normalizeGlassAccent(input.glassAccent),
    miniPlayerTheme: normalizeMiniPlayerTheme(input.miniPlayerTheme),
    customization: normalizeCustomization(input.customization),
  };
}

export const ACTIVE_PRESET_ID_STORAGE_KEY = 'vesper_active_preset_id_v1';

export function deleteSavedPreset(
  presets: readonly SavedUserPreset[],
  id: string
): SavedUserPreset[] {
  return presets.filter((p) => p.id !== id);
}

export function updateSavedPreset(
  presets: readonly SavedUserPreset[],
  id: string,
  input: {
    theme: ThemeMode;
    glassAccent: GlassAccentId;
    miniPlayerTheme: MiniPlayerThemeId;
    customization: UiCustomization;
  }
): SavedUserPreset[] {
  const nowIso = new Date().toISOString();
  return presets.map((p) =>
    p.id === id
      ? {
          ...p,
          savedAt: nowIso,
          theme: normalizeThemeMode(input.theme),
          glassAccent: normalizeGlassAccent(input.glassAccent),
          miniPlayerTheme: normalizeMiniPlayerTheme(input.miniPlayerTheme),
          customization: normalizeCustomization(input.customization),
        }
      : p
  );
}

export function renameSavedPreset(
  presets: readonly SavedUserPreset[],
  id: string,
  nextName: string
): SavedUserPreset[] {
  const cleanName = nextName.trim().slice(0, 36);
  if (!cleanName) return [...presets];
  return presets.map((p) => (p.id === id ? { ...p, name: cleanName } : p));
}

export function duplicateSavedPreset(
  presets: readonly SavedUserPreset[],
  id: string
): { presets: SavedUserPreset[]; created: SavedUserPreset | null } {
  const source = presets.find((p) => p.id === id);
  if (!source) return { presets: [...presets], created: null };
  const suffix = ' Copy';
  const baseName = source.name.slice(0, Math.max(1, 36 - suffix.length)).trim();
  const created = createSavedPreset(`${baseName}${suffix}`, {
    theme: source.theme,
    glassAccent: source.glassAccent,
    miniPlayerTheme: source.miniPlayerTheme,
    customization: source.customization,
  });
  const next = [created, ...presets].slice(0, 12);
  return { presets: next, created };
}

export function doesPresetMatchState(
  preset: SavedUserPreset,
  state: {
    theme: ThemeMode;
    glassAccent: GlassAccentId;
    miniPlayerTheme: MiniPlayerThemeId;
    customization: UiCustomization;
  }
): boolean {
  if (
    preset.theme !== normalizeThemeMode(state.theme) ||
    preset.glassAccent !== normalizeGlassAccent(state.glassAccent) ||
    preset.miniPlayerTheme !== normalizeMiniPlayerTheme(state.miniPlayerTheme)
  ) {
    return false;
  }
  return (
    JSON.stringify(normalizeCustomization(preset.customization)) ===
    JSON.stringify(normalizeCustomization(state.customization))
  );
}

export function loadActivePresetId(): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(ACTIVE_PRESET_ID_STORAGE_KEY);
    return raw && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

export function saveActivePresetId(id: string | null): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (!id) localStorage.removeItem(ACTIVE_PRESET_ID_STORAGE_KEY);
    else localStorage.setItem(ACTIVE_PRESET_ID_STORAGE_KEY, id);
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export interface LayoutAdaptationSuggestion {
  id: string;
  message: string;
  actionLabel: string;
  patch: Partial<UiCustomization>;
}

export function getLayoutAdaptationSuggestion(
  c: UiCustomization
): LayoutAdaptationSuggestion | null {
  if (
    c.playerBarPosition === 'top' &&
    (c.playerBarLayout === 'standard' || c.playerBarProgressPlacement === 'inline')
  ) {
    return {
      id: 'top-apple-style',
      message: 'Top bars feel cleaner and give controls extra room with Track Center & a full-edge scrub bar.',
      actionLabel: 'Optimize top bar',
      patch: {
        playerBarLayout: 'track-center',
        playerBarProgressPlacement: 'edge',
      },
    };
  }
  if (c.playerBarStyle === 'compact' && c.playerBarProgressPlacement === 'inline') {
    return {
      id: 'compact-edge-bar',
      message: 'Compact player bars look sharper when the progress bar runs along the edge.',
      actionLabel: 'Use edge bar',
      patch: {
        playerBarProgressPlacement: 'edge',
      },
    };
  }
  if (c.topBarPosition === 'below' && c.playerBarPosition === 'top') {
    return {
      id: 'bottom-controls-pairing',
      message: 'Navigation is at the bottom while playback is on top. Move search above for a classic split?',
      actionLabel: 'Move top bar up',
      patch: {
        topBarPosition: 'above',
      },
    };
  }
  return null;
}

export interface CustomizationExportEnvelope {
  app: 'vesper';
  schemaVersion: 1;
  exportedAt: string;
  theme: ThemeMode;
  glassAccent: GlassAccentId;
  miniPlayerTheme: MiniPlayerThemeId;
  customization: UiCustomization;
}

export function exportCustomizationJson(input: {
  theme: ThemeMode;
  glassAccent: GlassAccentId;
  miniPlayerTheme: MiniPlayerThemeId;
  customization: UiCustomization;
}): string {
  const payload: CustomizationExportEnvelope = {
    app: 'vesper',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    theme: normalizeThemeMode(input.theme),
    glassAccent: normalizeGlassAccent(input.glassAccent),
    miniPlayerTheme: normalizeMiniPlayerTheme(input.miniPlayerTheme),
    customization: normalizeCustomization(input.customization),
  };
  return JSON.stringify(payload, null, 2);
}

export type ImportCustomizationResult =
  | {
      ok: true;
      theme?: ThemeMode;
      glassAccent?: GlassAccentId;
      miniPlayerTheme?: MiniPlayerThemeId;
      customization: UiCustomization;
    }
  | {
      ok: false;
      error: string;
    };

export function importCustomizationJson(rawText: string): ImportCustomizationResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { ok: false, error: 'Paste a Vesper appearance preset JSON first.' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false, error: 'That text is not valid JSON.' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Preset must be a JSON object.' };
  }
  const obj = parsed as Record<string, unknown>;
  if ('app' in obj && obj.app !== 'vesper') {
    return { ok: false, error: 'This JSON file is not a Vesper preset.' };
  }
  const rawCustomization =
    obj.customization && typeof obj.customization === 'object' ? obj.customization : obj;
  if (
    !obj.customization &&
    !('accentMode' in obj) &&
    !('sidebarSide' in obj) &&
    !('playerBarPosition' in obj) &&
    !('playerBarLayout' in obj) &&
    !('topBarPosition' in obj) &&
    !('homeShelves' in obj) &&
    !('theme' in obj)
  ) {
    return { ok: false, error: 'No Vesper appearance or layout keys were found.' };
  }

  return {
    ok: true,
    theme: typeof obj.theme === 'string' ? normalizeThemeMode(obj.theme) : undefined,
    glassAccent:
      typeof obj.glassAccent === 'string' ? normalizeGlassAccent(obj.glassAccent) : undefined,
    miniPlayerTheme:
      typeof obj.miniPlayerTheme === 'string'
        ? normalizeMiniPlayerTheme(obj.miniPlayerTheme)
        : undefined,
    customization: normalizeCustomization(rawCustomization),
  };
}

export function getResolvedAccentHex(
  customization: UiCustomization,
  theme: ThemeMode,
  glassAccent: GlassAccentId,
  ambientRgb?: string
): string {
  if (customization.accentMode === 'custom' && isValidHexColor(customization.customAccentHex)) {
    return customization.customAccentHex;
  }
  if (customization.accentMode === 'artwork' && ambientRgb) {
    const derived = rgbStringToHex(ambientRgb);
    if (derived) return derived;
  }
  if (theme === 'glassy') {
    return getGlassAccentOption(glassAccent).accent;
  }
  return getAppThemeOption(theme).accent;
}

const RADIUS_SCALE_MAP: Record<CornerRadiusPreset, { card: string; control: string; artwork: string }> = {
  sharp: { card: '4px', control: '3px', artwork: '2px' },
  rounded: { card: '12px', control: '8px', artwork: '8px' },
  soft: { card: '20px', control: '12px', artwork: '14px' },
  pill: { card: '24px', control: '999px', artwork: '16px' },
};

const MAX_WIDTH_MAP: Record<ContentWidthPreset, string> = {
  narrow: '960px',
  standard: '1220px',
  wide: '1480px',
  full: '100%',
};

const FONT_PRESET_MAP: Record<FontPreset, { display: string; body: string }> = {
  modern: {
    display: '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif',
    body: '"Manrope", ui-sans-serif, system-ui, sans-serif',
  },
  editorial: {
    display: 'Georgia, "Times New Roman", serif',
    body: '"Manrope", ui-sans-serif, system-ui, sans-serif',
  },
  clean: {
    display: 'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, sans-serif',
    body: 'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, sans-serif',
  },
  mono: {
    display: '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace',
    body: '"Manrope", ui-sans-serif, system-ui, sans-serif',
  },
};

export const CUSTOMIZATION_CSS_VARS = [
  '--vesper-accent',
  '--vesper-accent-soft',
  '--vesper-accent-deep',
  '--vesper-accent-rgb',
  '--vesper-accent-deep-rgb',
  '--vesper-glass-accent',
  '--vesper-glass-accent-soft',
  '--vesper-glass-accent-deep',
  '--vesper-glass-rgb',
  '--vesper-glass-secondary-rgb',
  '--vesper-radius-card',
  '--vesper-radius-control',
  '--vesper-radius-artwork',
  '--vesper-content-max-w',
  '--vesper-font-scale',
  '--vesper-font-display',
  '--vesper-font-body',
  '--vesper-glow-intensity',
  '--vesper-blur-scale',
] as const;

export function applyCustomizationToDocument(
  customization: UiCustomization,
  theme: ThemeMode,
  glassAccent: GlassAccentId,
  ambientRgb?: string,
  doc: Document | null = typeof document !== 'undefined' ? document : null
): void {
  if (!doc?.documentElement) return;
  const root = doc.documentElement;
  const safe = normalizeCustomization(customization);
  const safeTheme = normalizeThemeMode(theme);
  const safeGlassAccent = normalizeGlassAccent(glassAccent);

  root.dataset.fontPreset = safe.fontPreset;
  root.dataset.cornerRadius = safe.cornerRadius;
  root.dataset.surfaceDepth = safe.surfaceDepth;
  root.dataset.artworkStyle = safe.artworkStyle;
  root.dataset.density = safe.density;
  root.dataset.reduceMotion = safe.reduceMotion ? 'true' : 'false';
  root.dataset.sidebarSide = safe.sidebarSide;
  root.dataset.sidebarStyle = safe.sidebarStyle;
  root.dataset.topBarPosition = safe.topBarPosition;
  root.dataset.playerBarPosition = safe.playerBarPosition;
  root.dataset.playerBarLayout = safe.playerBarLayout;
  root.dataset.progressPlacement = safe.playerBarProgressPlacement;
  root.dataset.homeColumns = safe.homeShelfColumns;

  const radii = RADIUS_SCALE_MAP[safe.cornerRadius];
  const fonts = FONT_PRESET_MAP[safe.fontPreset];
  root.style.setProperty('--vesper-radius-card', radii.card);
  root.style.setProperty('--vesper-radius-control', radii.control);
  root.style.setProperty('--vesper-radius-artwork', radii.artwork);
  root.style.setProperty('--vesper-content-max-w', MAX_WIDTH_MAP[safe.maxContentWidth]);
  root.style.setProperty('--vesper-font-scale', `${safe.fontScale / 100}`);
  root.style.setProperty('--vesper-font-display', fonts.display);
  root.style.setProperty('--vesper-font-body', fonts.body);
  root.style.setProperty('--vesper-glow-intensity', `${safe.ambientGlowIntensity / 100}`);
  root.style.setProperty('--vesper-blur-scale', `${safe.glassBlurIntensity / 100}`);

  const useCustomOrArtworkAccent =
    safe.accentMode === 'custom' || (safe.accentMode === 'artwork' && Boolean(ambientRgb));

  if (useCustomOrArtworkAccent) {
    const resolvedHex = getResolvedAccentHex(safe, safeTheme, safeGlassAccent, ambientRgb);
    const tokens = deriveAccentTokens(resolvedHex);
    root.dataset.accentOverride = 'true';
    root.style.setProperty('--vesper-accent', tokens.accent);
    root.style.setProperty('--vesper-accent-soft', tokens.soft);
    root.style.setProperty('--vesper-accent-deep', tokens.deep);
    root.style.setProperty('--vesper-accent-rgb', tokens.rgb);
    root.style.setProperty('--vesper-accent-deep-rgb', tokens.deepRgb);
    if (safeTheme === 'glassy') {
      root.style.setProperty('--vesper-glass-accent', tokens.accent);
      root.style.setProperty('--vesper-glass-accent-soft', tokens.soft);
      root.style.setProperty('--vesper-glass-accent-deep', tokens.deep);
      root.style.setProperty('--vesper-glass-rgb', tokens.rgb);
    }
  } else if (safeTheme === 'glassy') {
    const glassOpt = getGlassAccentOption(safeGlassAccent);
    delete root.dataset.accentOverride;
    root.style.removeProperty('--vesper-accent');
    root.style.removeProperty('--vesper-accent-soft');
    root.style.removeProperty('--vesper-accent-deep');
    root.style.removeProperty('--vesper-accent-rgb');
    root.style.removeProperty('--vesper-accent-deep-rgb');
    root.style.setProperty('--vesper-glass-accent', glassOpt.accent);
    root.style.setProperty('--vesper-glass-accent-soft', glassOpt.soft);
    root.style.setProperty('--vesper-glass-accent-deep', glassOpt.deep);
    root.style.setProperty('--vesper-glass-rgb', glassOpt.rgb);
    root.style.setProperty('--vesper-glass-secondary-rgb', glassOpt.secondaryRgb);
  } else if (safeTheme !== 'obsidian' && safeTheme !== 'black') {
    const themeOpt = getAppThemeOption(safeTheme);
    const tokens = deriveAccentTokens(themeOpt.accent);
    root.dataset.accentOverride = 'true';
    root.style.setProperty('--vesper-accent', themeOpt.accent);
    root.style.setProperty('--vesper-accent-soft', themeOpt.accentSoft);
    root.style.setProperty('--vesper-accent-deep', themeOpt.accentDeep);
    root.style.setProperty('--vesper-accent-rgb', themeOpt.accentRgb);
    root.style.setProperty('--vesper-accent-deep-rgb', tokens.deepRgb);
  } else {
    delete root.dataset.accentOverride;
    root.style.removeProperty('--vesper-accent');
    root.style.removeProperty('--vesper-accent-soft');
    root.style.removeProperty('--vesper-accent-deep');
    root.style.removeProperty('--vesper-accent-rgb');
    root.style.removeProperty('--vesper-accent-deep-rgb');
  }
}

export function resolveEffectiveRightPanelSide(
  sidebarSide: SidebarSide,
  rightPanelSide: RightPanelSide
): 'left' | 'right' {
  if (rightPanelSide === 'left') return 'left';
  if (rightPanelSide === 'right') return 'right';
  return sidebarSide === 'left' ? 'right' : 'left';
}

export function getHomeShelfMeta(id: HomeShelfId): HomeShelfMeta {
  return HOME_SHELF_META.find((m) => m.id === id) ?? HOME_SHELF_META[0];
}
