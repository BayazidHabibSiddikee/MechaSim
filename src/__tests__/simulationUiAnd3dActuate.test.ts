import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CircuitCanvas } from '../components/CircuitCanvas';
import { resolveDigitalTwinClickAction } from '../components/DigitalTwinView';
import { PropertiesPanel } from '../components/PropertiesPanel';
import { SymbolLibraryPanel } from '../components/SymbolLibraryPanel';
import { SYMBOL_MAP } from '../symbols/catalog';
import { CircuitComponent, CircuitConnection } from '../types/circuit';
import { CIRCUIT_PRESETS } from '../presets/circuits';

const noop = () => {};

function makeComp(
  id: string,
  type: string,
  overrides: Partial<CircuitComponent> = {}
): CircuitComponent {
  const def = SYMBOL_MAP[type];
  return {
    id,
    type,
    name: overrides.name ?? id,
    x: 100,
    y: 120,
    width: def?.defaultSize?.[0] ?? 80,
    height: def?.defaultSize?.[1] ?? 60,
    rotation: 0,
    properties: { ...(def?.defaults ?? {}), ...(overrides.properties ?? {}) },
    ...overrides,
  };
}

describe('3D Digital Twin Actuate Mode Behavior', () => {
  it('treats a toggle-tool click as the complete actuation gesture', () => {
    const valve = makeComp('v1', 'valve_4_2');
    const outcome = resolveDigitalTwinClickAction({
      activeTool: 'toggle',
      picked: { compId: valve.id, cadId: null },
      components: [valve],
    });

    expect(outcome.actuateCompId).toBe('v1');
    expect(outcome.selectCompId).toBeUndefined();
  });

  it('actuates valves and switches without selecting components or CAD models when activeTool is toggle', () => {
    const valve = makeComp('v1', 'valve_4_2');
    const sw = makeComp('sw1', 'switch_toggle');
    const cyl = makeComp('c1', 'cylinder_double');
    const comps = [valve, sw, cyl];

    // Clicking actuatable valve or switch actuates directly without triggering selection
    expect(
      resolveDigitalTwinClickAction({
        activeTool: 'toggle',
        picked: { compId: 'v1', cadId: null },
        components: comps,
      })
    ).toEqual({
      actuateCompId: 'v1',
      selectCompId: undefined,
      selectCadId: undefined,
    });

    expect(
      resolveDigitalTwinClickAction({
        activeTool: 'toggle',
        picked: { compId: 'sw1', cadId: null },
        components: comps,
      })
    ).toEqual({
      actuateCompId: 'sw1',
      selectCompId: undefined,
      selectCadId: undefined,
    });

    // Clicking non-actuatable cylinder, CAD model, or empty bench never selects in toggle mode
    expect(
      resolveDigitalTwinClickAction({
        activeTool: 'toggle',
        picked: { compId: 'c1', cadId: null },
        components: comps,
      })
    ).toEqual({
      actuateCompId: null,
      selectCompId: undefined,
      selectCadId: undefined,
    });

    expect(
      resolveDigitalTwinClickAction({
        activeTool: 'toggle',
        picked: { compId: null, cadId: 'cad_1' },
        components: comps,
      })
    ).toEqual({
      actuateCompId: null,
      selectCompId: undefined,
      selectCadId: undefined,
    });

    expect(
      resolveDigitalTwinClickAction({
        activeTool: 'toggle',
        picked: { compId: null, cadId: null },
        components: comps,
      })
    ).toEqual({
      actuateCompId: null,
      selectCompId: undefined,
      selectCadId: undefined,
    });

    // Normal select tool still selects components and CAD models
    expect(
      resolveDigitalTwinClickAction({
        activeTool: 'select',
        picked: { compId: 'c1', cadId: null },
        components: comps,
      })
    ).toEqual({
      actuateCompId: null,
      selectCompId: 'c1',
      selectCadId: null,
    });

    expect(
      resolveDigitalTwinClickAction({
        activeTool: 'select',
        picked: { compId: null, cadId: 'cad_1' },
        components: comps,
      })
    ).toEqual({
      actuateCompId: null,
      selectCompId: null,
      selectCadId: 'cad_1',
    });
  });
});

describe('Simulation Running Explanation Suppression', () => {
  it('hides Quick Start Guide and component explanations in PropertiesPanel while simRunning is true', () => {
    // Empty inspector state
    const emptyStopped = renderToStaticMarkup(
      React.createElement(PropertiesPanel, {
        component: null,
        connection: null,
        simRunning: false,
        onUpdateField: noop,
        onUpdateProperty: noop,
        onUpdateProperties: noop,
        onToggleActuation: noop,
        onRotate: noop,
        onDelete: noop,
      })
    );
    const emptyRunning = renderToStaticMarkup(
      React.createElement(PropertiesPanel, {
        component: null,
        connection: null,
        simRunning: true,
        onUpdateField: noop,
        onUpdateProperty: noop,
        onUpdateProperties: noop,
        onToggleActuation: noop,
        onRotate: noop,
        onDelete: noop,
      })
    );
    expect(emptyStopped).toContain('Quick Start Guide');
    expect(emptyRunning).not.toContain('Quick Start Guide');
    expect(emptyRunning).toContain('Simulation running');

    // Interactive switch + diagnostics fault explanation
    const sw = makeComp('sw1', 'switch_toggle', { properties: { actuated: false } });
    const swStopped = renderToStaticMarkup(
      React.createElement(PropertiesPanel, {
        component: sw,
        connection: null,
        simRunning: false,
        defaultExpandedSections: { diagnostics: true },
        onUpdateField: noop,
        onUpdateProperty: noop,
        onUpdateProperties: noop,
        onToggleActuation: noop,
        onRotate: noop,
        onDelete: noop,
      })
    );
    const swRunning = renderToStaticMarkup(
      React.createElement(PropertiesPanel, {
        component: sw,
        connection: null,
        simRunning: true,
        defaultExpandedSections: { diagnostics: true },
        onUpdateField: noop,
        onUpdateProperty: noop,
        onUpdateProperties: noop,
        onToggleActuation: noop,
        onRotate: noop,
        onDelete: noop,
      })
    );
    expect(swStopped).toContain('Manual electrical contact.');
    expect(swRunning).not.toContain('Manual electrical contact.');
    expect(swRunning).toContain('Open — Click to Close');
    expect(swRunning).toContain('Diagnostic Fault Simulation');

    // PLC wiring guide + wire color guide
    const plc = makeComp('plc1', 'plc_8i8o');
    const plcRunning = renderToStaticMarkup(
      React.createElement(PropertiesPanel, {
        component: plc,
        connection: null,
        simRunning: true,
        defaultExpandedSections: { plc_tags: true },
        onUpdateField: noop,
        onUpdateProperty: noop,
        onUpdateProperties: noop,
        onToggleActuation: noop,
        onRotate: noop,
        onDelete: noop,
      })
    );
    expect(plcRunning).not.toContain('to +24V/0V rails, reed sensors, and solenoids.');

    const conn: CircuitConnection = {
      id: 'w1',
      from_component: 'sw1',
      from_port: '2',
      to_component: 'plc1',
      to_port: 'I0.0',
      points: [],
    };
    const wireStopped = renderToStaticMarkup(
      React.createElement(PropertiesPanel, {
        component: null,
        connection: conn,
        simRunning: false,
        onUpdateField: noop,
        onUpdateProperty: noop,
        onUpdateProperties: noop,
        onToggleActuation: noop,
        onRotate: noop,
        onDelete: noop,
      })
    );
    const wireRunning = renderToStaticMarkup(
      React.createElement(PropertiesPanel, {
        component: null,
        connection: conn,
        simRunning: true,
        onUpdateField: noop,
        onUpdateProperty: noop,
        onUpdateProperties: noop,
        onToggleActuation: noop,
        onRotate: noop,
        onDelete: noop,
      })
    );
    expect(wireStopped).toContain('Overrides default hydraulic/electrical coloring');
    expect(wireRunning).not.toContain('Overrides default hydraulic/electrical coloring');
    expect(wireRunning).toContain('data-testid="wire-color-section"');
  });

  it('suppresses component metadata cards and hover explanation tooltips in SymbolLibraryPanel when simRunning is true', () => {
    const stoppedHtml = renderToStaticMarkup(
      React.createElement(SymbolLibraryPanel, {
        activeTool: 'select',
        onSelectTool: noop,
        activeSymbolId: 'dc_supply',
        onSelectSymbol: noop,
        activeDomain: 'electrical',
        simRunning: false,
      })
    );
    const runningHtml = renderToStaticMarkup(
      React.createElement(SymbolLibraryPanel, {
        activeTool: 'select',
        onSelectTool: noop,
        activeSymbolId: 'dc_supply',
        onSelectSymbol: noop,
        activeDomain: 'electrical',
        simRunning: true,
      })
    );

    expect(stoppedHtml).toContain('Drag onto canvas to place');
    expect(runningHtml).not.toContain('Drag onto canvas to place');
  }, 15000);

  it('renders one moving conventional-current dot per active electrical wire while simulation is running', () => {
    const preset = CIRCUIT_PRESETS.find((item) => item.id === 'ac_rectifier_scope_lab');
    expect(preset).toBeTruthy();
    const svgRef = React.createRef<SVGSVGElement>();
    const html = renderToStaticMarkup(
      React.createElement(CircuitCanvas, {
        components: preset!.data.components,
        connections: preset!.data.connections,
        selectedCompId: null,
        selectedConnId: null,
        activeTool: 'select',
        activeSymbolId: null,
        simSnapshot: {
          time: 0.1,
          componentStates: {},
          connectionStates: Object.fromEntries(
            preset!.data.connections.map((connection) => [
              connection.id,
              {
                pressureBar: 0,
                currentA: 0.25,
                currentDirection: 1,
                voltage: 24,
                energized: true,
                flowing: true,
                domain: 'electrical',
              },
            ])
          ),
        } as any,
        simRunning: true,
        simMode: 'electrical',
        zoom: 1,
        pan: { x: 0, y: 0 },
        svgRef,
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
        onRotateComp: noop,
        onToggleActuation: noop,
      })
    );

    const electricalConnections = preset!.data.connections;
    expect(electricalConnections.length).toBeGreaterThan(0);
    for (const connection of electricalConnections) {
      expect(html).toContain(`data-testid="wire-current-dot-${connection.id}"`);
    }
    expect(html).toContain('<animateMotion');
    expect(html).toContain('keyPoints="0;1"');
  });

  it('hides idle canvas tool explanation banner in CircuitCanvas while simRunning is true', () => {
    const svgRef = React.createRef<SVGSVGElement>();
    const commonProps = {
      components: [makeComp('v1', 'valve_4_2')],
      connections: [],
      selectedCompId: null,
      selectedConnId: null,
      activeTool: 'toggle' as const,
      activeSymbolId: null,
      simSnapshot: null,
      zoom: 1,
      pan: { x: 0, y: 0 },
      svgRef,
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
      onRotateComp: noop,
      onToggleActuation: noop,
    };

    const stoppedCanvas = renderToStaticMarkup(
      React.createElement(CircuitCanvas, { ...commonProps, simRunning: false })
    );
    const runningCanvas = renderToStaticMarkup(
      React.createElement(CircuitCanvas, { ...commonProps, simRunning: true })
    );

    expect(stoppedCanvas).toContain('ACTUATE MODE');
    expect(runningCanvas).toContain('ACTUATE MODE');
    expect(stoppedCanvas).not.toContain('Click any directional valve or electrical switch to toggle it');
  });
});
