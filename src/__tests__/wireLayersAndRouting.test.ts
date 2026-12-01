import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { CircuitCanvas } from '../components/CircuitCanvas';
import { SettingsModal } from '../components/SettingsModal';
import { createDefaultFluidSimProject } from '../core/filesystem/projectStore';
import {
  createDefaultWorkspaceSettings,
  loadWorkspaceSettings,
  sanitizeWorkspaceSettings,
  saveWorkspaceSettings,
} from '../core/workspace/workspaceSettings';
import { CircuitComponent, CircuitConnection, SimulationSnapshot } from '../types/circuit';
import { getWorldPortSide } from '../symbols/catalog';
import { applyConnectionZIndex } from '../hooks/useHistoryManager';
import { routeOrthogonalWireAvoidObstacles, routeSimpleOrthogonal } from '../utils/wireRouter';

function installMockWindowStorage() {
  const store = new Map<string, string>();
  const mockLocalStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
  };
  (globalThis as unknown as { window?: unknown }).window = {
    localStorage: mockLocalStorage,
  };
  return store;
}

describe('Show Wire Layers Setting & Canvas Depth Visualization', () => {
  afterEach(() => {
    delete (globalThis as unknown as { window?: unknown }).window;
  });

  const noop = () => {};

  const components: CircuitComponent[] = [
    {
      id: 'dc_src',
      type: 'dc_supply',
      name: 'DC Supply',
      x: 40,
      y: 100,
      width: 68,
      height: 60,
      rotation: 0,
      properties: { running: true, voltage: 24 },
    },
    {
      id: 'load_r1',
      type: 'resistor',
      name: 'R1',
      x: 240,
      y: 100,
      width: 84,
      height: 44,
      rotation: 0,
      properties: { resistance: 100 },
    },
    {
      id: 'load_r2',
      type: 'resistor',
      name: 'R2',
      x: 240,
      y: 200,
      width: 84,
      height: 44,
      rotation: 0,
      properties: { resistance: 200 },
    },
  ];

  const connections: CircuitConnection[] = [
    {
      id: 'conn_front',
      from_component: 'dc_src',
      from_port: '+',
      to_component: 'load_r1',
      to_port: '1',
      zIndex: 2,
      points: [
        { x: 74, y: 100 },
        { x: 74, y: 80 },
        { x: 240, y: 80 },
        { x: 240, y: 122 },
      ],
    },
    {
      id: 'conn_base',
      from_component: 'dc_src',
      from_port: '-',
      to_component: 'load_r1',
      to_port: '2',
      points: [
        { x: 74, y: 160 },
        { x: 74, y: 180 },
        { x: 324, y: 122 },
      ],
    },
    {
      id: 'conn_back',
      from_component: 'dc_src',
      from_port: '-',
      to_component: 'load_r2',
      to_port: '1',
      zIndex: -1,
      points: [
        { x: 74, y: 160 },
        { x: 74, y: 222 },
        { x: 240, y: 222 },
      ],
    },
  ];

  const renderCanvas = (showWireLayers: boolean, simSnapshot: SimulationSnapshot | null = null, simRunning = false) =>
    renderToStaticMarkup(
      React.createElement(CircuitCanvas, {
        components,
        connections,
        selectedCompId: null,
        selectedConnId: null,
        activeTool: 'select',
        activeSymbolId: null,
        simSnapshot,
        simRunning,
        zoom: 1,
        pan: { x: 0, y: 0 },
        showWireLayers,
        svgRef: { current: null },
        onZoomChange: noop,
        onPanChange: noop,
        onCursorMove: noop,
        onSelectComp: noop,
        onSelectConn: noop,
        onPlaceSymbol: noop,
        onMoveCompLive: noop,
        onCommitMove: noop,
        onResizeCompLive: noop,
        onCommitResize: noop,
        onCreateWire: noop,
        onDeleteComp: noop,
        onDeleteConn: noop,
        onToggleActuation: noop,
      })
    );

  it('defaults showWireLayers to false, sanitizes invalid values, and persists settings', () => {
    installMockWindowStorage();

    const defaults = createDefaultWorkspaceSettings();
    expect(defaults.showWireLayers).toBe(false);

    const invalid = sanitizeWorkspaceSettings({
      showWireLayers: 'on' as unknown as boolean,
    });
    expect(invalid.showWireLayers).toBe(false);

    saveWorkspaceSettings({ ...defaults, showWireLayers: true });
    const loaded = loadWorkspaceSettings();
    expect(loaded.showWireLayers).toBe(true);
  });

  it('renders Show Wire Layers toggle in SettingsModal reflecting true/false state', () => {
    const project = createDefaultFluidSimProject();
    const defaults = createDefaultWorkspaceSettings();

    const offHtml = renderToStaticMarkup(
      React.createElement(SettingsModal, {
        open: true,
        initialTab: 'ui',
        settings: defaults,
        gridSize: 20,
        snapToGrid: true,
        showPinLabels: true,
        showWireLayers: false,
        graphOpen: false,
        soundEnabled: true,
        project,
        onClose: noop,
        onChangeUiTheme: noop,
        onUpdateSettings: noop,
        onGridSizeChange: noop,
        onToggleSnapToGrid: noop,
        onTogglePinLabels: noop,
        onToggleWireLayers: noop,
        onToggleGraph: noop,
        onToggleSound: noop,
        onSaveCircuitFile: noop,
        onSaveToDiskHandle: noop,
        onExportProjectPrj: noop,
        onOpenAddonsManager: noop,
        onCreateSnapshot: noop,
        onResetAllSettings: noop,
      })
    );

    expect(offHtml).toContain('data-testid="toggle-wire-layers-btn"');
    expect(offHtml).toContain('Show Wire Layers');
    expect(offHtml).toContain('aria-pressed="false"');

    const onHtml = renderToStaticMarkup(
      React.createElement(SettingsModal, {
        open: true,
        initialTab: 'ui',
        settings: { ...defaults, showWireLayers: true },
        gridSize: 20,
        snapToGrid: true,
        showPinLabels: true,
        showWireLayers: true,
        graphOpen: false,
        soundEnabled: true,
        project,
        onClose: noop,
        onChangeUiTheme: noop,
        onUpdateSettings: noop,
        onGridSizeChange: noop,
        onToggleSnapToGrid: noop,
        onTogglePinLabels: noop,
        onToggleWireLayers: noop,
        onToggleGraph: noop,
        onToggleSound: noop,
        onSaveCircuitFile: noop,
        onSaveToDiskHandle: noop,
        onExportProjectPrj: noop,
        onOpenAddonsManager: noop,
        onCreateSnapshot: noop,
        onResetAllSettings: noop,
      })
    );

    expect(onHtml).toContain('data-testid="toggle-wire-layers-btn"');
    expect(onHtml).toContain('aria-pressed="true"');
  });

  it('hides elevation shadows and Z-badges when showWireLayers is false and displays them when true', () => {
    const hiddenHtml = renderCanvas(false);
    expect(hiddenHtml).not.toContain('data-testid="wire-layer-shadow-conn_front"');
    expect(hiddenHtml).not.toContain('data-testid="wire-layer-badge-conn_front"');
    expect(hiddenHtml).not.toContain('url(#wire-layer-elevation-high)');

    const shownHtml = renderCanvas(true);
    expect(shownHtml).toContain('data-testid="wire-layer-shadow-conn_front"');
    expect(shownHtml).toContain('data-testid="wire-layer-shadow-conn_base"');
    expect(shownHtml).toContain('data-testid="wire-layer-shadow-conn_back"');
    expect(shownHtml).toContain('data-testid="wire-layer-badge-conn_front"');
    expect(shownHtml).toContain('data-z-index="2"');
    expect(shownHtml).toContain('>Z+2<');
    expect(shownHtml).toContain('data-testid="wire-layer-badge-conn_base"');
    expect(shownHtml).toContain('data-z-index="0"');
    expect(shownHtml).toContain('>Z0<');
    expect(shownHtml).toContain('data-testid="wire-layer-badge-conn_back"');
    expect(shownHtml).toContain('data-z-index="-1"');
    expect(shownHtml).toContain('>Z-1<');
    expect(shownHtml).toContain('url(#wire-layer-elevation-high)');
    expect(shownHtml).toContain('url(#wire-layer-elevation-base)');

    // Z badges sort in layer order: conn_back (-1) before conn_base (0) before conn_front (+2)
    expect(shownHtml.indexOf('data-conn-id="conn_back"')).toBeLessThan(
      shownHtml.indexOf('data-conn-id="conn_base"')
    );
    expect(shownHtml.indexOf('data-conn-id="conn_base"')).toBeLessThan(
      shownHtml.indexOf('data-conn-id="conn_front"')
    );
  });

  it('offsets Z-badge cleanly below midpoint when a live current flow badge is present', () => {
    const snapshot: SimulationSnapshot = {
      time: 0.1,
      componentStates: {},
      connectionStates: {
        conn_front: {
          domain: 'electrical',
          energized: true,
          flowing: true,
          pressureBar: 0,
          currentA: 1.5,
        },
      },
    };
    const html = renderCanvas(true, snapshot, true);
    expect(html).toContain('data-testid="wire-current-flow-badge-conn_front"');
    expect(html).toContain('data-testid="wire-layer-badge-conn_front"');
    // Orthogonal midpoint is (168, 80): flow badge sits above (-11 => 69), Z-badge sits below (+11 => 91)
    expect(html).toContain('translate(168, 69)');
    expect(html).toContain('translate(168, 91)');
  });

  it('rotates port exit sides via getWorldPortSide and avoids sub-2px diagonal wire slants', () => {
    expect(getWorldPortSide('right', 0)).toBe('right');
    expect(getWorldPortSide('right', 90)).toBe('bottom');
    expect(getWorldPortSide('right', 180)).toBe('left');
    expect(getWorldPortSide('right', 270)).toBe('top');
    expect(getWorldPortSide('left', -90)).toBe('bottom');

    const pts = routeSimpleOrthogonal({ x: 100, y: 100 }, { x: 101.2, y: 200 }, 'bottom', 'top', 20);
    for (let i = 0; i < pts.length - 1; i++) {
      const dx = Math.abs(pts[i].x - pts[i + 1].x);
      const dy = Math.abs(pts[i].y - pts[i + 1].y);
      expect(dx < 0.75 || dy < 0.75).toBe(true);
    }

    const rotatedBox: CircuitComponent = {
      id: 'rot_res',
      type: 'resistor',
      name: 'Rotated R',
      x: 160,
      y: 180,
      width: 120,
      height: 40,
      rotation: 90, // occupies x=[200..240], y=[140..260]
      properties: { resistance: 100 },
    };
    const detour = routeOrthogonalWireAvoidObstacles(
      { x: 140, y: 150 },
      { x: 280, y: 150 },
      'right',
      'left',
      [rotatedBox],
      20
    );
    // Must detour around the top-rotated box (y=140..260) rather than cutting across y=150
    expect(detour.some((p) => p.y < 140 || p.y > 260)).toBe(true);
  });

  it('updates and resets zIndex cleanly via applyConnectionZIndex', () => {
    const promoted = applyConnectionZIndex(connections, 'conn_base', 3);
    expect(promoted.find((c) => c.id === 'conn_base')?.zIndex).toBe(3);

    const reset = applyConnectionZIndex(promoted, 'conn_base', 0);
    expect(reset.find((c) => c.id === 'conn_base')?.zIndex).toBeUndefined();
  });
});
