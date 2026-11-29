import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  WIRE_COLOR_PRESETS,
  computeConnectionVisualProfile,
  normalizeHexColor,
} from '../utils/wireVisuals';
import {
  applyConnectionColor,
  applyDuplicateSelection,
  cloneCircuit,
  commitHistoryState,
  createHistoryState,
  rebuildConnections,
  redoHistoryState,
  undoHistoryState,
} from '../hooks/useHistoryManager';
import { validateCircuitData } from '../core/validation/circuitSchema';
import { parseCtFile, serializeCtFile } from '../core/filesystem/ctFormat';
import { PropertiesPanel } from '../components/PropertiesPanel';
import { CircuitCanvas } from '../components/CircuitCanvas';
import { CircuitComponent, CircuitConnection } from '../types/circuit';

const makeComp = (
  id: string,
  type: string,
  x: number,
  y: number
): CircuitComponent => ({
  id,
  type,
  name: id.toUpperCase(),
  x,
  y,
  width: 80,
  height: 40,
  rotation: 0,
  properties: {},
});

describe('Manual Wire Color Picker & Circuit Persistence', () => {
  it('normalizes valid hex color strings and rejects malformed values', () => {
    expect(normalizeHexColor('#EF4444')).toBe('#ef4444');
    expect(normalizeHexColor(' #0ea5e9 ')).toBe('#0ea5e9');
    expect(normalizeHexColor('#f0a')).toBe('#ff00aa');
    expect(normalizeHexColor('red')).toBeNull();
    expect(normalizeHexColor('#12345')).toBeNull();
    expect(normalizeHexColor('')).toBeNull();
    expect(WIRE_COLOR_PRESETS.length).toBeGreaterThanOrEqual(8);
  });

  it('applies customColor across idle, selected, and simulated wire visual profiles while preserving fault alerts', () => {
    const idleCustom = computeConnectionVisualProfile(undefined, {
      selected: true,
      customColor: '#ef4444',
    });
    expect(idleCustom.baseStroke).toBe('#ef4444');
    expect(idleCustom.haloStroke).toBe('#0284C7');

    const energizedCustom = computeConnectionVisualProfile(
      { domain: 'electrical', energized: true, flowing: true, pressureBar: 0, currentA: 1.2 },
      { simMode: 'electrical', customColor: '#10b981' }
    );
    expect(energizedCustom.baseStroke).toBe('#10b981');
    expect(energizedCustom.shouldAnimateFlow).toBe(true);
    expect(energizedCustom.shouldPulseAura).toBe(true);

    const faultCustom = computeConnectionVisualProfile(
      { domain: 'fluid', energized: false, flowing: false, pressureBar: 0, fault: 'Mismatch' },
      { customColor: '#10b981' }
    );
    expect(faultCustom.baseStroke).toBe('#EF4444');
  });

  it('persists wire colors through circuit schema validation, .ct serialization, rebuildConnections, duplication, and Undo/Redo', () => {
    const comps: CircuitComponent[] = [
      makeComp('sw1', 'switch_toggle', 100, 100),
      makeComp('lamp1', 'lamp', 300, 90),
    ];
    const baseConns: CircuitConnection[] = rebuildConnections(
      comps,
      [
        {
          id: 'w1',
          from_component: 'sw1',
          from_port: '2',
          to_component: 'lamp1',
          to_port: 'A',
          points: [],
        },
      ],
      20
    );

    const coloredConns = applyConnectionColor(baseConns, ['w1'], '#EF4444');
    expect(coloredConns[0].color).toBe('#ef4444');

    // Preserved across rebuildConnections & cloneCircuit & duplicateSelection
    const rebuilt = rebuildConnections(comps, coloredConns, 20);
    expect(rebuilt[0].color).toBe('#ef4444');

    const cloned = cloneCircuit(comps, rebuilt);
    expect(cloned.connections[0].color).toBe('#ef4444');

    const dup = applyDuplicateSelection(cloned, ['sw1', 'lamp1']);
    expect(dup.next.connections.every((c) => c.color === '#ef4444')).toBe(true);

    // Schema & .ct round-trip persistence
    const schemaValid = validateCircuitData({
      name: 'Colored Wire Test',
      mode: 'electrical',
      components: comps,
      connections: [{ ...rebuilt[0], color: '#F59E0B' }],
    });
    expect(schemaValid.valid).toBe(true);
    expect(schemaValid.data?.connections[0].color).toBe('#f59e0b');

    const ctText = serializeCtFile(schemaValid.data!);
    const parsedCt = parseCtFile(ctText, 'colored.ct');
    expect(parsedCt.ok).toBe(true);
    if (parsedCt.ok) {
      expect(parsedCt.data.connections[0].color).toBe('#f59e0b');
    }

    const schemaInvalid = validateCircuitData({
      name: 'Bad Color Test',
      mode: 'electrical',
      components: comps,
      connections: [{ ...rebuilt[0], color: 'not-a-hex' }],
    });
    expect(schemaInvalid.valid).toBe(false);
    expect(schemaInvalid.errors.some((e) => e.includes('.color'))).toBe(true);

    // Undo / Redo + Reset to Auto
    let hist = createHistoryState({ components: comps, connections: baseConns });
    hist = commitHistoryState(hist, { components: comps, connections: coloredConns });
    expect(hist.present.connections[0].color).toBe('#ef4444');

    hist = undoHistoryState(hist);
    expect(hist.present.connections[0].color).toBeUndefined();

    hist = redoHistoryState(hist);
    expect(hist.present.connections[0].color).toBe('#ef4444');

    const resetConns = applyConnectionColor(hist.present.connections, ['w1'], undefined);
    expect(resetConns[0].color).toBeUndefined();
    expect('color' in resetConns[0]).toBe(false);
  });

  it('renders wire color controls in PropertiesPanel and colored wire stroke in CircuitCanvas', () => {
    const comps = [
      makeComp('sw1', 'switch_toggle', 100, 100),
      makeComp('lamp1', 'lamp', 300, 90),
    ];
    const conn: CircuitConnection = {
      id: 'w1',
      from_component: 'sw1',
      from_port: '2',
      to_component: 'lamp1',
      to_port: 'A',
      color: '#ef4444',
      points: [
        { x: 180, y: 120 },
        { x: 300, y: 120 },
      ],
    };

    const noop = () => {};
    const panelHtml = renderToStaticMarkup(
      React.createElement(PropertiesPanel, {
        component: null,
        connection: conn,
        allComponents: comps,
        simRunning: false,
        onUpdateField: noop,
        onUpdateProperty: noop,
        onUpdateProperties: noop,
        onToggleActuation: noop,
        onRotate: noop,
        onDelete: noop,
        onUpdateConnectionColor: noop,
      })
    );
    expect(panelHtml).toContain('data-testid="wire-color-section"');
    expect(panelHtml).toContain('data-testid="wire-color-swatch-ef4444"');
    expect(panelHtml).toContain('data-testid="wire-color-picker"');
    expect(panelHtml).toContain('data-testid="wire-color-hex-input"');
    expect(panelHtml).toContain('data-testid="wire-color-reset-btn"');
    expect(panelHtml).toContain('#EF4444');

    const bulkPanelHtml = renderToStaticMarkup(
      React.createElement(PropertiesPanel, {
        component: null,
        connection: conn,
        selectedCompIds: [],
        selectedConnIds: ['w1', 'w2'],
        allComponents: comps,
        simRunning: false,
        onUpdateField: noop,
        onUpdateProperty: noop,
        onUpdateProperties: noop,
        onToggleActuation: noop,
        onRotate: noop,
        onDelete: noop,
        onUpdateConnectionsColor: noop,
      })
    );
    expect(bulkPanelHtml).toContain('Wire Color (2 selected)');

    const canvasHtml = renderToStaticMarkup(
      React.createElement(CircuitCanvas, {
        components: comps,
        connections: [conn],
        selectedCompId: null,
        selectedConnId: 'w1',
        activeTool: 'select',
        activeSymbolId: null,
        simSnapshot: null,
        simRunning: false,
        zoom: 1,
        pan: { x: 0, y: 0 },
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
    expect(canvasHtml).toContain('data-testid="wire-path-w1"');
    expect(canvasHtml).toContain('data-wire-color="#ef4444"');
    expect(canvasHtml).toContain('stroke="#ef4444"');
  });
});
