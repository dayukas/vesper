export interface ResponsiveWorkspaceInput {
  windowWidth: number;
  showSidebar: boolean;
  preferredSidebarCompact: boolean;
  preferredSidebarWidth: number;
  rightPanelOpen: boolean;
  preferredRightPanelWidth: number;
}

export type ResponsiveRightPanelMode = 'closed' | 'edge' | 'docked' | 'overlay';

export interface ResponsiveWorkspaceLayout {
  isMobile: boolean;
  effectiveSidebarCompact: boolean;
  effectiveSidebarWidth: number;
  sidebarFlowWidth: number;
  rightPanelMode: ResponsiveRightPanelMode;
  effectiveRightPanelWidth: number;
  rightPanelFlowWidth: number;
  estimatedMainWidth: number;
}

export const WORKSPACE_MOBILE_BREAKPOINT = 768;
export const WORKSPACE_MIN_MAIN_WIDTH = 440;
export const WORKSPACE_COMPACT_RAIL_WIDTH = 72;
export const WORKSPACE_EDGE_HANDLE_WIDTH = 40;
export const WORKSPACE_MIN_SIDEBAR_WIDTH = 224;
export const WORKSPACE_MAX_SIDEBAR_WIDTH = 380;
export const WORKSPACE_MIN_RIGHT_PANEL_WIDTH = 280;
export const WORKSPACE_MAX_RIGHT_PANEL_WIDTH = 440;

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.round(n)));
}

/**
 * Resolves effective Sidebar & RightPanel modes/widths so `<main>` and `<TopBar>`
 * never get crushed or clipped horizontally when the app window is resized small.
 */
export function computeResponsiveWorkspaceLayout(
  input: ResponsiveWorkspaceInput
): ResponsiveWorkspaceLayout {
  const safeWindowW =
    Number.isFinite(input.windowWidth) && input.windowWidth > 0 ? Math.round(input.windowWidth) : 1280;

  if (safeWindowW < WORKSPACE_MOBILE_BREAKPOINT) {
    return {
      isMobile: true,
      effectiveSidebarCompact: false,
      effectiveSidebarWidth: clamp(input.preferredSidebarWidth, WORKSPACE_MIN_SIDEBAR_WIDTH, 280),
      sidebarFlowWidth: 0,
      rightPanelMode: input.rightPanelOpen ? 'overlay' : 'closed',
      effectiveRightPanelWidth: safeWindowW,
      rightPanelFlowWidth: 0,
      estimatedMainWidth: safeWindowW,
    };
  }

  const baseSidebarW = clamp(
    input.preferredSidebarWidth,
    WORKSPACE_MIN_SIDEBAR_WIDTH,
    WORKSPACE_MAX_SIDEBAR_WIDTH
  );
  const baseRightW = clamp(
    input.preferredRightPanelWidth,
    WORKSPACE_MIN_RIGHT_PANEL_WIDTH,
    WORKSPACE_MAX_RIGHT_PANEL_WIDTH
  );

  // Start with the user's preferred sidebar style, then progressively adapt to protect main content width.
  let effectiveSidebarCompact = input.preferredSidebarCompact;
  let effectiveSidebarWidth = baseSidebarW;

  if (!input.rightPanelOpen) {
    const rightChrome = WORKSPACE_EDGE_HANDLE_WIDTH;
    const sidebarW = !input.showSidebar
      ? 0
      : effectiveSidebarCompact
      ? WORKSPACE_COMPACT_RAIL_WIDTH
      : baseSidebarW;

    if (input.showSidebar && !effectiveSidebarCompact) {
      const remaining = safeWindowW - sidebarW - rightChrome;
      if (remaining < WORKSPACE_MIN_MAIN_WIDTH) {
        // First try shrinking expanded sidebar slightly within [224, preferredWidth] before collapsing to 72px rail
        const maxAllowedExpanded = safeWindowW - rightChrome - WORKSPACE_MIN_MAIN_WIDTH;
        if (maxAllowedExpanded >= WORKSPACE_MIN_SIDEBAR_WIDTH) {
          effectiveSidebarWidth = Math.min(baseSidebarW, maxAllowedExpanded);
        } else {
          effectiveSidebarCompact = true;
        }
      }
    }

    const finalSidebarFlow = !input.showSidebar
      ? 0
      : effectiveSidebarCompact
      ? WORKSPACE_COMPACT_RAIL_WIDTH
      : effectiveSidebarWidth;

    return {
      isMobile: false,
      effectiveSidebarCompact,
      effectiveSidebarWidth,
      sidebarFlowWidth: finalSidebarFlow,
      rightPanelMode: 'edge',
      effectiveRightPanelWidth: baseRightW,
      rightPanelFlowWidth: rightChrome,
      estimatedMainWidth: Math.max(0, safeWindowW - finalSidebarFlow - rightChrome),
    };
  }

  // RightPanel IS open on desktop/tablet (>= 768px)
  const expandedSidebarFlow = !input.showSidebar
    ? 0
    : effectiveSidebarCompact
    ? WORKSPACE_COMPACT_RAIL_WIDTH
    : baseSidebarW;

  // Case 1: Both expanded Sidebar + preferred RightPanel fit with plenty of room for Main
  if (safeWindowW - expandedSidebarFlow - baseRightW >= WORKSPACE_MIN_MAIN_WIDTH) {
    return {
      isMobile: false,
      effectiveSidebarCompact,
      effectiveSidebarWidth,
      sidebarFlowWidth: expandedSidebarFlow,
      rightPanelMode: 'docked',
      effectiveRightPanelWidth: baseRightW,
      rightPanelFlowWidth: baseRightW,
      estimatedMainWidth: safeWindowW - expandedSidebarFlow - baseRightW,
    };
  }

  // Case 2: Shrink RightPanel and/or Sidebar mildly if still keeps Main >= 440px
  if (input.showSidebar && !effectiveSidebarCompact) {
    const budgetForChrome = safeWindowW - WORKSPACE_MIN_MAIN_WIDTH;
    // Try fitting compact 72px rail + docked RightPanel (280..preferred)
    if (budgetForChrome >= WORKSPACE_COMPACT_RAIL_WIDTH + WORKSPACE_MIN_RIGHT_PANEL_WIDTH) {
      // Wait: if expanded 224 + 280 fits cleanly (>= 944px), keep expanded sidebar at 224 + docked 280..baseRightW
      if (budgetForChrome >= WORKSPACE_MIN_SIDEBAR_WIDTH + WORKSPACE_MIN_RIGHT_PANEL_WIDTH && safeWindowW >= 1040) {
        const shrinkSide = Math.min(baseSidebarW, budgetForChrome - WORKSPACE_MIN_RIGHT_PANEL_WIDTH);
        const dockRight = clamp(
          budgetForChrome - shrinkSide,
          WORKSPACE_MIN_RIGHT_PANEL_WIDTH,
          baseRightW
        );
        const finalSide = clamp(
          budgetForChrome - dockRight,
          WORKSPACE_MIN_SIDEBAR_WIDTH,
          baseSidebarW
        );
        return {
          isMobile: false,
          effectiveSidebarCompact: false,
          effectiveSidebarWidth: finalSide,
          sidebarFlowWidth: finalSide,
          rightPanelMode: 'docked',
          effectiveRightPanelWidth: dockRight,
          rightPanelFlowWidth: dockRight,
          estimatedMainWidth: safeWindowW - finalSide - dockRight,
        };
      }

      // Below 1040px with RightPanel open: auto-compact Sidebar to 72px rail so both RightPanel & Main fit cleanly!
      const dockedRight = clamp(
        safeWindowW - WORKSPACE_COMPACT_RAIL_WIDTH - WORKSPACE_MIN_MAIN_WIDTH,
        WORKSPACE_MIN_RIGHT_PANEL_WIDTH,
        baseRightW
      );
      return {
        isMobile: false,
        effectiveSidebarCompact: true,
        effectiveSidebarWidth: baseSidebarW,
        sidebarFlowWidth: WORKSPACE_COMPACT_RAIL_WIDTH,
        rightPanelMode: 'docked',
        effectiveRightPanelWidth: dockedRight,
        rightPanelFlowWidth: dockedRight,
        estimatedMainWidth: safeWindowW - WORKSPACE_COMPACT_RAIL_WIDTH - dockedRight,
      };
    }
  } else {
    // Sidebar hidden or already compact rail
    const railW = input.showSidebar ? WORKSPACE_COMPACT_RAIL_WIDTH : 0;
    const availForRight = safeWindowW - railW - WORKSPACE_MIN_MAIN_WIDTH;
    if (availForRight >= WORKSPACE_MIN_RIGHT_PANEL_WIDTH) {
      const dockedRight = clamp(availForRight, WORKSPACE_MIN_RIGHT_PANEL_WIDTH, baseRightW);
      return {
        isMobile: false,
        effectiveSidebarCompact,
        effectiveSidebarWidth: baseSidebarW,
        sidebarFlowWidth: railW,
        rightPanelMode: 'docked',
        effectiveRightPanelWidth: dockedRight,
        rightPanelFlowWidth: dockedRight,
        estimatedMainWidth: safeWindowW - railW - dockedRight,
      };
    }
  }

  // Case 3: Tight tablet / small desktop window (e.g. 768px - 791px with sidebar):
  // Render RightPanel as an overlay drawer (with edge handle closed) so `<main>` keeps full usable space!
  const overlayMainChrome = !input.showSidebar
    ? 0
    : safeWindowW < 860
    ? WORKSPACE_COMPACT_RAIL_WIDTH
    : Math.min(baseSidebarW, Math.max(WORKSPACE_MIN_SIDEBAR_WIDTH, safeWindowW - WORKSPACE_MIN_MAIN_WIDTH));
  const overlayCompact = input.showSidebar && (effectiveSidebarCompact || safeWindowW < 860);
  const finalOverlaySidebarFlow = !input.showSidebar
    ? 0
    : overlayCompact
    ? WORKSPACE_COMPACT_RAIL_WIDTH
    : overlayMainChrome;

  return {
    isMobile: false,
    effectiveSidebarCompact: overlayCompact,
    effectiveSidebarWidth: overlayCompact ? baseSidebarW : overlayMainChrome,
    sidebarFlowWidth: finalOverlaySidebarFlow,
    rightPanelMode: 'overlay',
    effectiveRightPanelWidth: clamp(baseRightW, WORKSPACE_MIN_RIGHT_PANEL_WIDTH, Math.max(WORKSPACE_MIN_RIGHT_PANEL_WIDTH, safeWindowW - 32)),
    rightPanelFlowWidth: 0,
    estimatedMainWidth: Math.max(0, safeWindowW - finalOverlaySidebarFlow),
  };
}
