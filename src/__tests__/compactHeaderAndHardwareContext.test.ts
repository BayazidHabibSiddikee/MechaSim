import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { TelemetryGraph } from '../components/TelemetryGraph';
import {
  WorkspaceContextState,
  captureWorkspaceContext,
  enterHardwareWorkspaceContext,
  restoreWorkspaceContextFromHardware,
} from '../core/workspace/workspaceContext';

function installMockWindow() {
  const store = new Map<string, string>();
  (globalThis as unknown as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => store.clear(),
    },
    addEventListener: () => {},
    removeEventListener: () => {},
  };
}

describe('Compact Header Toolbar & Hardware Mode Workspace Context Restoration', () => {
  afterEach(() => {
    delete (globalThis as unknown as { window?: unknown }).window;
  });

  it('groups related header controls into a single compact toolbar in App', () => {
    installMockWindow();
    const html = renderToStaticMarkup(React.createElement(App));

    expect(html).toContain('data-testid="header-compact-toolbar"');
    expect(html).toContain('role="toolbar"');
    expect(html).toContain('aria-label="Primary Workspace Controls"');

    // Inside the single compact toolbar: File, Examples, 2D/3D/PLC/Hardware, Run, and '...'
    const toolbarMatch = html.match(/data-testid="header-compact-toolbar"[\s\S]*?<\/header>/);
    expect(toolbarMatch).not.toBeNull();
    const toolbarHtml = toolbarMatch?.[0] ?? '';
    expect(toolbarHtml).toContain('File');
    expect(toolbarHtml).toContain('Examples');
    expect(toolbarHtml).toContain('aria-label="Workspace Views"');
    expect(toolbarHtml).not.toContain('<span>Split</span>');
    expect(toolbarHtml).not.toContain('data-testid="header-fit-view-btn"');
    expect(toolbarHtml).toContain('aria-label="Simulation mode"');
    expect(toolbarHtml).toContain('data-testid="header-more-menu-btn"');
  });

  it('captures pre-Hardware workspace panel visibility and restores hidden/open panels on return', () => {
    // Case 1: User intentionally hid the left panel, kept right panel & scope open in 3D mode
    const initial3d: WorkspaceContextState = {
      viewMode: '3d',
      leftPanelOpen: false,
      rightPanelOpen: true,
      leftTab: 'files',
      graphOpen: true,
      logsOpen: false,
      scopeOpen: true,
    };

    const { snapshot, nextState: inHardware } = enterHardwareWorkspaceContext(initial3d, null);

    expect(snapshot).toEqual({
      viewMode: '3d',
      leftPanelOpen: false,
      rightPanelOpen: true,
      leftTab: 'files',
      graphOpen: true,
      logsOpen: false,
      scopeOpen: true,
    });
    expect(inHardware.viewMode).toBe('hardware');
    expect(inHardware.leftPanelOpen).toBe(false);
    expect(inHardware.rightPanelOpen).toBe(false);
    expect(inHardware.graphOpen).toBe(false);
    expect(inHardware.logsOpen).toBe(false);
    expect(inHardware.scopeOpen).toBe(false);

    // Re-entering Hardware mode while already in Hardware does NOT overwrite the saved snapshot
    const reEntered = enterHardwareWorkspaceContext(inHardware, snapshot);
    expect(reEntered.snapshot).toEqual(snapshot);

    // Returning without specifying targetMode restores prior 3D view and exact panel states
    const restoredAuto = restoreWorkspaceContextFromHardware(inHardware, snapshot);
    expect(restoredAuto).toEqual(initial3d);

    // Switching explicitly from Hardware back to 2D still restores exact hidden/open panel states
    const restoredTo2d = restoreWorkspaceContextFromHardware(inHardware, snapshot, '2d');
    expect(restoredTo2d).toEqual({
      viewMode: '2d',
      leftPanelOpen: false,
      rightPanelOpen: true,
      leftTab: 'files',
      graphOpen: true,
      logsOpen: false,
      scopeOpen: true,
    });
  });

  it('restores both panels when user had both hidden or both visible before Hardware mode', () => {
    const bothHidden: WorkspaceContextState = {
      viewMode: '2d',
      leftPanelOpen: false,
      rightPanelOpen: false,
      leftTab: 'symbols',
      graphOpen: false,
      logsOpen: false,
      scopeOpen: false,
    };
    const snapHidden = captureWorkspaceContext(bothHidden);
    const { nextState: hwState } = enterHardwareWorkspaceContext(bothHidden, null);
    const restoredHidden = restoreWorkspaceContextFromHardware(hwState, snapHidden, 'split');
    expect(restoredHidden.viewMode).toBe('split');
    expect(restoredHidden.leftPanelOpen).toBe(false);
    expect(restoredHidden.rightPanelOpen).toBe(false);

    const bothOpen: WorkspaceContextState = {
      viewMode: 'split',
      leftPanelOpen: true,
      rightPanelOpen: true,
      leftTab: 'symbols',
      graphOpen: false,
      logsOpen: true,
      scopeOpen: false,
    };
    const { snapshot: snapOpen, nextState: hwFromOpen } = enterHardwareWorkspaceContext(bothOpen, null);
    expect(hwFromOpen.leftPanelOpen).toBe(false);
    expect(hwFromOpen.rightPanelOpen).toBe(false);
    expect(hwFromOpen.logsOpen).toBe(false);

    const restoredOpen = restoreWorkspaceContextFromHardware(hwFromOpen, snapOpen, '3d');
    expect(restoredOpen).toEqual({
      viewMode: '3d',
      leftPanelOpen: true,
      rightPanelOpen: true,
      leftTab: 'symbols',
      graphOpen: false,
      logsOpen: true,
      scopeOpen: false,
    });
  });

  it('shows Pressure & Flow tab only in hydraulic, pneumatic, or master modes and hides it in electronics mode', () => {
    const baseProps = {
      open: false,
      onToggleOpen: () => {},
      selectedComponent: null,
      components: [],
      onSelectComponent: () => {},
      series: [],
      simRunning: false,
      onClearSeries: () => {},
    };

    for (const mode of ['hydraulic', 'pneumatic', 'master'] as const) {
      const html = renderToStaticMarkup(
        React.createElement(TelemetryGraph, { ...baseProps, simMode: mode })
      );
      expect(html).toContain('data-testid="telemetry-tab-pressure"');
      expect(html).toContain('Pressure &amp; Flow');
    }

    const electronicsHtml = renderToStaticMarkup(
      React.createElement(TelemetryGraph, { ...baseProps, simMode: 'electrical' })
    );
    expect(electronicsHtml).not.toContain('data-testid="telemetry-tab-pressure"');
    expect(electronicsHtml).not.toContain('Pressure &amp; Flow');
    expect(electronicsHtml).toContain('Displacement-Step');
    expect(electronicsHtml).toContain('Domain Comparison');
  });
});
