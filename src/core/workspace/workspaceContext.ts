export type WorkspaceViewMode = '2d' | 'split' | '3d' | 'plc' | 'hardware' | 'pcb' | 'spice_pcb';

export interface WorkspacePanelSnapshot {
  viewMode: Exclude<WorkspaceViewMode, 'hardware'>;
  leftPanelOpen: boolean;
  rightPanelOpen: boolean;
  leftTab: 'symbols' | 'files' | 'notes';
  graphOpen: boolean;
  logsOpen: boolean;
  scopeOpen: boolean;
}

export interface WorkspaceContextState {
  viewMode: WorkspaceViewMode;
  leftPanelOpen: boolean;
  rightPanelOpen: boolean;
  leftTab: 'symbols' | 'files' | 'notes';
  graphOpen: boolean;
  logsOpen: boolean;
  scopeOpen: boolean;
}

/**
 * Captures the user's current standard-mode workspace panel layout and overlays
 * before entering full-screen Hardware IDE mode.
 */
export function captureWorkspaceContext(
  current: WorkspaceContextState
): WorkspacePanelSnapshot {
  return {
    viewMode: current.viewMode === 'hardware' ? '2d' : current.viewMode,
    leftPanelOpen: current.leftPanelOpen,
    rightPanelOpen: current.rightPanelOpen,
    leftTab: current.leftTab,
    graphOpen: current.graphOpen,
    logsOpen: current.logsOpen,
    scopeOpen: current.scopeOpen,
  };
}

/**
 * Transitions into Hardware mode while preserving the prior standard-mode workspace context
 * (panel visibility, active left rail tab, telemetry drawers) and hiding panels for distraction-free coding.
 */
export function enterHardwareWorkspaceContext(
  current: WorkspaceContextState,
  existingSnapshot: WorkspacePanelSnapshot | null
): {
  snapshot: WorkspacePanelSnapshot;
  nextState: WorkspaceContextState;
} {
  const snapshot =
    current.viewMode === 'hardware' && existingSnapshot
      ? existingSnapshot
      : captureWorkspaceContext(current);

  return {
    snapshot,
    nextState: {
      viewMode: 'hardware',
      leftPanelOpen: false,
      rightPanelOpen: false,
      leftTab: current.leftTab,
      graphOpen: false,
      logsOpen: false,
      scopeOpen: false,
    },
  };
}

/**
 * Restores the saved workspace panel visibility and overlays when switching back from Hardware mode
 * to a standard design mode (`2d`, `split`, `3d`, or `plc`).
 */
export function restoreWorkspaceContextFromHardware(
  current: WorkspaceContextState,
  snapshot: WorkspacePanelSnapshot | null,
  targetMode?: Exclude<WorkspaceViewMode, 'hardware'>
): WorkspaceContextState {
  if (!snapshot) {
    return {
      ...current,
      viewMode: targetMode ?? (current.viewMode === 'hardware' ? '2d' : current.viewMode),
    };
  }

  return {
    viewMode: targetMode ?? snapshot.viewMode,
    leftPanelOpen: snapshot.leftPanelOpen,
    rightPanelOpen: snapshot.rightPanelOpen,
    leftTab: snapshot.leftTab,
    graphOpen: snapshot.graphOpen,
    logsOpen: snapshot.logsOpen,
    scopeOpen: snapshot.scopeOpen,
  };
}
