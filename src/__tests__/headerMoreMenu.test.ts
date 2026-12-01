import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { HeaderMoreMenu, MoreSubmenuId } from '../components/HeaderMoreMenu';
import { createDefaultWorkspaceSettings } from '../core/workspace/workspaceSettings';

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

function renderMoreMenu(open: boolean, activeSubmenu: MoreSubmenuId): string {
  const noop = () => {};
  return renderToStaticMarkup(
    React.createElement(HeaderMoreMenu, {
      menuRef: { current: null },
      open,
      activeSubmenu,
      onToggleOpen: noop,
      onCloseMenu: noop,
      onToggleSubmenu: noop,
      simSpeed: 1,
      onChangeSimSpeed: noop,
      onStepSim: noop,
      settings: createDefaultWorkspaceSettings(),
      onSelectRealismPreset: noop,
      scopeOpen: false,
      onToggleScope: noop,
      graphOpen: false,
      onToggleGraph: noop,
      heatMapEnabled: false,
      onToggleHeatMap: noop,
      logsOpen: false,
      onToggleLogs: noop,
      onOpenPartsList: noop,
      onOpenCadModal: noop,
      onExportLogs: noop,
      onExportSvg: noop,
      onExportPng: noop,
      onExportPrj: noop,
      onChangeTheme: noop,
      onOpenSettings: noop,
      onOpenAddons: noop,
      enabledAddonsCount: 7,
      soundEnabled: true,
      onToggleSound: noop,
      onOpenLearn: noop,
      onOpenHelp: noop,
    })
  );
}

describe('Simplified Header & Categorized "..." Sub-Menus', () => {
  afterEach(() => {
    delete (globalThis as unknown as { window?: unknown }).window;
  });

  it('keeps infrequent actions out of the primary App header bar', () => {
    installMockWindow();
    const html = renderToStaticMarkup(React.createElement(App));

    expect(html).toContain('data-testid="header-more-menu-btn"');
    expect(html).toContain('data-testid="header-fit-view-btn"');
    expect(html).not.toContain('Import 3D CAD Model');
    expect(html).not.toContain('Export Simulation Logs');
  });

  it('renders categorized sub-menu headers cleanly when "..." menu opens', () => {
    const html = renderMoreMenu(true, null);

    expect(html).toContain('data-testid="header-more-menu"');
    expect(html).toContain('Simulation');
    expect(html).toContain('data-testid="more-submenu-instruments-btn"');
    expect(html).toContain('Instruments &amp; Overlays');
    expect(html).toContain('data-testid="more-submenu-import-export-btn"');
    expect(html).toContain('Import &amp; Export');
    expect(html).toContain('data-testid="more-submenu-workspace-btn"');
    expect(html).toContain('Workspace &amp; Add-ons');
    expect(html).toContain('data-testid="more-action-share-link"');
    expect(html).toContain('Share Circuit Link');
    expect(html).toContain('Settings');
    expect(html).toContain('Learn Handbook');
    expect(html).toContain('Help &amp; Shortcuts');

    // Collapsed sub-menus should not clutter the initial dropdown
    expect(html).not.toContain('data-testid="more-submenu-import-export"');
    expect(html).not.toContain('data-testid="more-submenu-instruments"');
    expect(html).not.toContain('data-testid="more-submenu-workspace"');
  });

  it('shows Import CAD, Export Logs, SVG, PNG, and Project inside Import & Export sub-menu', () => {
    const html = renderMoreMenu(true, 'import_export');

    expect(html).toContain('data-testid="more-submenu-import-export"');
    expect(html).toContain('data-testid="more-action-import-cad"');
    expect(html).toContain('Import CAD');
    expect(html).toContain('data-testid="more-action-export-logs"');
    expect(html).toContain('Export Logs');
    expect(html).toContain('data-testid="more-action-export-svg"');
    expect(html).toContain('Export Vector SVG');
    expect(html).toContain('data-testid="more-action-export-png"');
    expect(html).toContain('Export High-Res PNG');
    expect(html).toContain('data-testid="more-action-export-prj"');
    expect(html).toContain('Export Project');
  });

  it('shows Instruments & Overlays and Workspace & Add-ons when expanded', () => {
    const instHtml = renderMoreMenu(true, 'instruments');
    expect(instHtml).toContain('data-testid="more-submenu-instruments"');
    expect(instHtml).toContain('Oscilloscope Overlay');
    expect(instHtml).toContain('Telemetry Graph');
    expect(instHtml).toContain('Heat Map Overlay');
    expect(instHtml).toContain('Simulation Logs');
    expect(instHtml).toContain('Parts List / BOM');

    const wsHtml = renderMoreMenu(true, 'workspace');
    expect(wsHtml).toContain('data-testid="more-submenu-workspace"');
    expect(wsHtml).toContain('Theme');
    expect(wsHtml).toContain('File &amp; Auto-Save Settings');
    expect(wsHtml).toContain('Add-ons Manager');
    expect(wsHtml).toContain('Sound Effects');
  });

  it('encodes, builds, extracts, decodes, and schema-validates shareable circuit links', async () => {
    const { CIRCUIT_PRESETS } = await import('../presets/circuits');
    const {
      buildShareableCircuitUrl,
      decodeCircuitFromShareParam,
      extractShareParamFromUrl,
    } = await import('../utils/circuitShareLink');

    const sample = CIRCUIT_PRESETS[0].data;
    const url = buildShareableCircuitUrl(sample, 'https://fluidsim.example/app');
    expect(url.startsWith('https://fluidsim.example/app#circuit=z1.')).toBe(true);

    const token = extractShareParamFromUrl(url);
    expect(token).toBeTruthy();

    const decoded = decodeCircuitFromShareParam(token!);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.data.name).toBe(sample.name);
      expect(decoded.data.mode).toBe(sample.mode);
      expect(decoded.data.components.length).toBe(sample.components.length);
      expect(decoded.data.connections.length).toBe(sample.connections.length);
    }

    // Rejects invalid / corrupted tokens cleanly
    const bad = decodeCircuitFromShareParam('z1.not_valid_compressed_data');
    expect(bad.ok).toBe(false);
  });
});
