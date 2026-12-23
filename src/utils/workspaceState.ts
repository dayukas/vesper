import type { LibrarySourceFilter, NavRoute, Playlist, RightPanelTab } from '../types/music';

export const WORKSPACE_STATE_KEY = 'vesper_workspace_state_v1';

export type PersistedWorkspaceRoute =
  | { view: 'home' }
  | { view: 'explore' }
  | { view: 'library'; sourceFilter?: LibrarySourceFilter }
  | { view: 'playlist'; playlistId: string }
  | { view: 'labs' }
  | { view: 'settings' };

export interface WorkspaceState {
  rightPanelOpen: boolean;
  rightPanelTab: RightPanelTab;
  lastRoute: PersistedWorkspaceRoute | null;
}

export interface WindowBoundsState {
  width: number;
  height: number;
  x?: number;
  y?: number;
  maximized: boolean;
  fullscreen: boolean;
}

export const DEFAULT_WORKSPACE_STATE: WorkspaceState = {
  rightPanelOpen: false,
  rightPanelTab: 'now_playing',
  lastRoute: null,
};

const VALID_RIGHT_PANEL_TABS = new Set<RightPanelTab>(['now_playing', 'lyrics', 'queue']);

const VALID_LIBRARY_FILTERS = new Set<LibrarySourceFilter>([
  'all',
  'recent',
  'youtube',
  'audius',
  'hearthis',
  'jamendo',
  'openverse',
  'ccmixter',
  'archive',
  'fma',
  'deezer',
  'preview',
  'local',
  'imported',
  'unmatched',
  'liked',
  'offline',
]);

export function sanitizeRightPanelTab(raw: unknown): RightPanelTab {
  if (typeof raw === 'string' && VALID_RIGHT_PANEL_TABS.has(raw as RightPanelTab)) {
    return raw as RightPanelTab;
  }
  return 'now_playing';
}

export function sanitizeWorkspaceRoute(
  raw: unknown,
  validPlaylistIds?: ReadonlySet<string>
): PersistedWorkspaceRoute | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const candidate = raw as { view?: unknown; sourceFilter?: unknown; playlistId?: unknown };
  switch (candidate.view) {
    case 'home':
      return { view: 'home' };
    case 'explore':
      return { view: 'explore' };
    case 'labs':
      return { view: 'labs' };
    case 'settings':
      return { view: 'settings' };
    case 'library': {
      const filter =
        typeof candidate.sourceFilter === 'string' &&
        VALID_LIBRARY_FILTERS.has(candidate.sourceFilter as LibrarySourceFilter)
          ? (candidate.sourceFilter as LibrarySourceFilter)
          : undefined;
      return filter ? { view: 'library', sourceFilter: filter } : { view: 'library' };
    }
    case 'playlist': {
      if (typeof candidate.playlistId !== 'string') return null;
      const id = candidate.playlistId.trim();
      if (!id) return null;
      if (validPlaylistIds && !validPlaylistIds.has(id)) return null;
      return { view: 'playlist', playlistId: id };
    }
    default:
      return null;
  }
}

export function toPersistableRoute(route: NavRoute): PersistedWorkspaceRoute | null {
  return sanitizeWorkspaceRoute(route);
}

export function parseWorkspaceState(
  rawJson: string | null | undefined,
  validPlaylistIds?: ReadonlySet<string>
): WorkspaceState {
  if (!rawJson) return { ...DEFAULT_WORKSPACE_STATE };
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ...DEFAULT_WORKSPACE_STATE };
    }
    return {
      rightPanelOpen: parsed.rightPanelOpen === true,
      rightPanelTab: sanitizeRightPanelTab(parsed.rightPanelTab),
      lastRoute: sanitizeWorkspaceRoute(parsed.lastRoute, validPlaylistIds),
    };
  } catch {
    return { ...DEFAULT_WORKSPACE_STATE };
  }
}

export function loadWorkspaceState(
  validPlaylistIds?: ReadonlySet<string>
): WorkspaceState {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_WORKSPACE_STATE };
    return parseWorkspaceState(localStorage.getItem(WORKSPACE_STATE_KEY), validPlaylistIds);
  } catch {
    return { ...DEFAULT_WORKSPACE_STATE };
  }
}

export function saveWorkspaceState(state: WorkspaceState): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const payload: WorkspaceState = {
      rightPanelOpen: state.rightPanelOpen === true,
      rightPanelTab: sanitizeRightPanelTab(state.rightPanelTab),
      lastRoute: sanitizeWorkspaceRoute(state.lastRoute),
    };
    localStorage.setItem(WORKSPACE_STATE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function resolveRestoredPlaylistRoute(
  route: NavRoute,
  playlists: ReadonlyArray<Pick<Playlist, 'id'>>
): NavRoute | null {
  if (route.view !== 'playlist') return route;
  const exists = playlists.some((p) => p.id === route.playlistId);
  return exists ? route : null;
}

export const MIN_WINDOW_WIDTH = 720;
export const MIN_WINDOW_HEIGHT = 480;
export const MAX_WINDOW_WIDTH = 7680;
export const MAX_WINDOW_HEIGHT = 4320;
export const MAX_WINDOW_COORD = 16000;

export function clampWindowBoundsState(raw: Partial<WindowBoundsState> | null | undefined): WindowBoundsState {
  const width =
    typeof raw?.width === 'number' && Number.isFinite(raw.width)
      ? Math.round(Math.min(MAX_WINDOW_WIDTH, Math.max(MIN_WINDOW_WIDTH, raw.width)))
      : 1280;
  const height =
    typeof raw?.height === 'number' && Number.isFinite(raw.height)
      ? Math.round(Math.min(MAX_WINDOW_HEIGHT, Math.max(MIN_WINDOW_HEIGHT, raw.height)))
      : 800;

  const hasValidCoords =
    typeof raw?.x === 'number' &&
    Number.isFinite(raw.x) &&
    Math.abs(raw.x) <= MAX_WINDOW_COORD &&
    typeof raw?.y === 'number' &&
    Number.isFinite(raw.y) &&
    Math.abs(raw.y) <= MAX_WINDOW_COORD;

  return {
    width,
    height,
    ...(hasValidCoords ? { x: Math.round(raw!.x!), y: Math.round(raw!.y!) } : {}),
    maximized: raw?.maximized === true,
    fullscreen: raw?.fullscreen === true,
  };
}
