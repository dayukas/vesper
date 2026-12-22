import type { NavRoute } from '../types/music';

export type MobileNavDestinationId = 'home' | 'search' | 'explore' | 'library' | 'labs';

export interface MobileNavDestination {
  id: MobileNavDestinationId;
  label: string;
}

export const MOBILE_NAV_DESTINATIONS: readonly MobileNavDestination[] = [
  { id: 'home', label: 'Home' },
  { id: 'search', label: 'Search' },
  { id: 'explore', label: 'Explore' },
  { id: 'library', label: 'Library' },
  { id: 'labs', label: 'Labs' },
] as const;

export function isMobileNavItemActive(
  itemId: MobileNavDestinationId,
  route: NavRoute
): boolean {
  if (route.view === itemId) return true;
  // Treat playlist / curated mix / artist / settings sub-routes cleanly without false-lighting wrong tab
  return false;
}

export function getRouteForMobileNavItem(itemId: MobileNavDestinationId): NavRoute {
  switch (itemId) {
    case 'home':
      return { view: 'home' };
    case 'search':
      return { view: 'search', query: '' };
    case 'explore':
      return { view: 'explore' };
    case 'library':
      return { view: 'library', sourceFilter: 'recent' };
    case 'labs':
      return { view: 'labs' };
  }
}

export interface SwipeDismissComputation {
  offsetPx: number;
  shouldDismiss: boolean;
  opacity: number;
}

export function computeSwipeDismissState(
  deltaY: number,
  containerHeightPx: number
): SwipeDismissComputation {
  const safeHeight = Math.max(320, Number.isFinite(containerHeightPx) ? containerHeightPx : 844);
  if (!Number.isFinite(deltaY) || deltaY <= 0) {
    return { offsetPx: 0, shouldDismiss: false, opacity: 1 };
  }
  const thresholdPx = Math.max(92, Math.round(safeHeight * 0.16));
  const clampedOffset = Math.min(safeHeight, Math.round(deltaY));
  const opacity = Math.max(0.55, Number((1 - clampedOffset / (safeHeight * 1.4)).toFixed(3)));
  return {
    offsetPx: clampedOffset,
    shouldDismiss: clampedOffset >= thresholdPx,
    opacity,
  };
}

export function detectHorizontalSkipSwipe(
  deltaX: number,
  deltaY: number,
  minDistancePx = 56
): 'next' | 'prev' | null {
  if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY)) return null;
  if (Math.abs(deltaX) < minDistancePx) return null;
  // Require strongly horizontal intent so scrolling/dismissing never misfires a skip
  if (Math.abs(deltaX) < Math.abs(deltaY) * 1.75) return null;
  return deltaX < 0 ? 'next' : 'prev';
}

export function clampSeekDeltaSec(
  currentTimeSec: number,
  durationSec: number,
  deltaSec: number
): number {
  const safeDuration = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0;
  const safeCurrent = Number.isFinite(currentTimeSec) ? Math.max(0, currentTimeSec) : 0;
  const safeDelta = Number.isFinite(deltaSec) ? deltaSec : 0;
  const target = safeCurrent + safeDelta;
  if (safeDuration <= 0) return Math.max(0, target);
  return Math.max(0, Math.min(safeDuration, target));
}
