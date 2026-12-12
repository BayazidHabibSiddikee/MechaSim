import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { CircuitCanvas } from '../components/CircuitCanvas';
import { SettingsModal } from '../components/SettingsModal';
import { HelpModal } from '../components/HelpModal';
import { createDefaultFluidSimProject } from '../core/filesystem/projectStore';
import {
  createDefaultWorkspaceSettings,
  loadWorkspaceSettings,
  sanitizeWorkspaceSettings,
  saveWorkspaceSettings,
} from '../core/workspace/workspaceSettings';
import { CircuitComponent } from '../types/circuit';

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

describe('Component Pin Labels Toggle (P, T, 1, 2)', () => {
  afterEach(() => {
    delete (globalThis as unknown as { window?: unknown }).window;
  });

  const components: CircuitComponent[] = [
    {
      id: 'c_pump',
      type: 'gear_pump',
      name: 'Pump 1',
      x: 100,
      y: 120,
      width: 80,
      height: 60,
      rotation: 0,
      properties: {},
    },
    {
      id: 'c_sw',
      type: 'switch_toggle',
      name: 'Switch 1',
      x: 260,
      y: 120,
      width: 72,
      height: 44,
      rotation: 90,
      properties: {},
    },
  ];

  const noop = () => {};

  const renderCanvas = (showPinLabels: boolean) =>
    renderToStaticMarkup(
      React.createElement(CircuitCanvas, {
        components,
        connections: [],
        selectedCompId: null,
        selectedConnId: null,
        activeTool: 'select',
        activeSymbolId: null,
        simSnapshot: null,
        simRunning: false,
        zoom: 1,
        pan: { x: 0, y: 0 },
        showPinLabels,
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
        onTogglePinLabels: noop,
      })
    );

  it('dynamically renders pin labels P, T, 1, 2 and component names when showPinLabels is true', () => {
    const html = renderCanvas(true);

    expect(html).toContain('data-testid="toggle-pin-labels-btn"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('data-testid="pin-label"');
    expect(html).toContain('data-pin-label="P"');
    expect(html).toContain('data-pin-label="T"');
    expect(html).toContain('data-pin-label="1"');
    expect(html).toContain('data-pin-label="2"');
    expect(html).toContain('data-testid="component-name-label"');
    expect(html).toContain('Pump 1');
    expect(html).toContain('Switch 1');
  });

  it('hides static component pin labels and component names when showPinLabels is false', () => {
    const html = renderCanvas(false);

    expect(html).toContain('data-testid="toggle-pin-labels-btn"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).not.toContain('data-testid="pin-label"');
    expect(html).not.toContain('data-pin-label="P"');
    expect(html).not.toContain('data-pin-label="1"');
    expect(html).not.toContain('data-testid="component-name-label"');
    expect(html).not.toContain('Pump 1');
    expect(html).not.toContain('Switch 1');
  });

  it('defaults, sanitizes, and persists showPinLabels in WorkspaceSettings', () => {
    installMockWindowStorage();

    const defaults = createDefaultWorkspaceSettings();
    expect(defaults.showPinLabels).toBe(true);

    const fallback = sanitizeWorkspaceSettings({
      showPinLabels: 'yes' as unknown as boolean,
    });
    expect(fallback.showPinLabels).toBe(true);

    saveWorkspaceSettings({ ...defaults, showPinLabels: false });
    const loaded = loadWorkspaceSettings();
    expect(loaded.showPinLabels).toBe(false);
  });

  it('renders Component Pin Labels toggle in SettingsModal and L shortcut in HelpModal', () => {
    const settingsHtml = renderToStaticMarkup(
      React.createElement(SettingsModal, {
        open: true,
        initialTab: 'ui',
        settings: createDefaultWorkspaceSettings(),
        gridSize: 20,
        snapToGrid: true,
        showPinLabels: false,
        graphOpen: true,
        soundEnabled: true,
        project: createDefaultFluidSimProject(),
        onClose: noop,
        onChangeUiTheme: noop,
        onUpdateSettings: noop,
        onGridSizeChange: noop,
        onToggleSnapToGrid: noop,
        onTogglePinLabels: noop,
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
    expect(settingsHtml).toContain('Component Pin Labels (L)');
    expect(settingsHtml).toContain('OFF');

    const helpHtml = renderToStaticMarkup(
      React.createElement(HelpModal, { open: true, onClose: noop })
    );
    expect(helpHtml).toContain('Toggle component pin labels (P, T, 1, 2)');
  });

  it('renders +Vdc/-Vdc/EN pins for spwm_full_bridge and omits redundant bottom labels on text_label/sticky_note', () => {
    const spwmAndLabels: CircuitComponent[] = [
      {
        id: 'vsi_test',
        type: 'vfd_drive',
        name: '1-Φ Full-Bridge SPWM VSI',
        x: 200,
        y: 120,
        width: 160,
        height: 112,
        rotation: 0,
        properties: { inverter_mode: 'spwm_full_bridge' },
      },
      {
        id: 'lbl_stage1',
        type: 'text_label',
        name: 'Stage 1 Label',
        x: 24,
        y: 12,
        width: 216,
        height: 28,
        rotation: 0,
        properties: { text: '1. PV & 400V DC Link', font_size: 13, text_color: '#FBBF24' },
      },
      {
        id: 'pv_note',
        type: 'sticky_note',
        name: 'MTE 3201 Design Equations',
        x: 24,
        y: 320,
        width: 300,
        height: 90,
        rotation: 0,
        properties: { title: 'PV Targets', text: 'C=12.67µF' },
      },
    ];

    const html = renderToStaticMarkup(
      React.createElement(CircuitCanvas, {
        components: spwmAndLabels,
        connections: [],
        selectedCompId: null,
        selectedConnId: null,
        activeTool: 'select',
        activeSymbolId: null,
        simSnapshot: null,
        simRunning: false,
        zoom: 1,
        pan: { x: 0, y: 0 },
        showPinLabels: true,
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
        onTogglePinLabels: noop,
      })
    );

    expect(html).toContain('data-pin-label="+Vdc"');
    expect(html).toContain('data-pin-label="-Vdc"');
    expect(html).toContain('data-pin-label="EN"');
    expect(html).not.toContain('data-pin-label="L1"');
    expect(html).toContain('1-Φ Full-Bridge SPWM VSI');
    expect(html).not.toContain('Stage 1 Label');
    expect(html).not.toContain('MTE 3201 Design Equations');
  });
});

