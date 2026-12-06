import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  autoLayoutSelectedComponents,
  evaluateLayoutMetrics,
} from '../utils/autoLayout';
import {
  commitHistoryState,
  createHistoryState,
  redoHistoryState,
  undoHistoryState,
} from '../hooks/useHistory';
import { rebuildConnections } from '../hooks/useHistoryManager';
import { CircuitCanvas } from '../components/CircuitCanvas';
import { CircuitComponent, CircuitConnection } from '../types/circuit';

function makeComp(
  id: string,
  type: string,
  name: string,
  x: number,
  y: number,
  width = 80,
  height = 60,
  rotation = 0
): CircuitComponent {
  return {
    id,
    type,
    name,
    x,
    y,
    width,
    height,
    rotation,
    properties: {},
  };
}

describe('CircuitCanvas Heuristic Auto-Layout', () => {
  it('rearranges tangled crossed components to eliminate wire crossovers and overlaps', () => {
    // a1 (top-left) wired to b2 (bottom-right) and a2 (bottom-left) wired to b1 (top-right) -> X crossover
    const a1 = makeComp('a1', 'resistor', 'R_A1', 80, 80, 84, 44);
    const a2 = makeComp('a2', 'resistor', 'R_A2', 120, 220, 84, 44);
    const b1 = makeComp('b1', 'resistor', 'R_B1', 360, 120, 84, 44);
    const b2 = makeComp('b2', 'resistor', 'R_B2', 320, 260, 84, 44);

    const rawConns: CircuitConnection[] = [
      {
        id: 'w1',
        from_component: 'a1',
        from_port: '2',
        to_component: 'b2',
        to_port: '1',
        points: [],
      },
      {
        id: 'w2',
        from_component: 'a2',
        from_port: '2',
        to_component: 'b1',
        to_port: '1',
        points: [],
      },
    ];

    const comps = [a1, a2, b1, b2];
    const routedBefore = rebuildConnections(comps, rawConns, 20);
    const beforeMetrics = evaluateLayoutMetrics(comps, routedBefore);
    expect(beforeMetrics.wireCrossings).toBeGreaterThan(0);

    const res = autoLayoutSelectedComponents(
      comps,
      routedBefore,
      ['a1', 'a2', 'b1', 'b2'],
      { gridSize: 20, snapToGrid: true }
    );

    expect(res.movedCount).toBeGreaterThan(0);
    expect(res.crossingsAfter).toBe(0);
    expect(res.componentOverlapsAfter).toBe(0);
    expect(res.overlappingWirePairsAfter).toBe(0);
    expect(res.historyLabel).toBe('Auto-layout 4 components');
  });

  it('orders multi-pin MCU peripheral targets in pin order and separates overlapping wire tracks', () => {
    const mcu = makeComp('mcu1', 'mcu_arduino', 'Arduino', 100, 220, 304, 152);
    // D8 sits to the left of D2 on Arduino Uno's top header, but place LEDs swapped (D8 LED on right, D2 LED on left)
    const ledD8 = makeComp('ledD8', 'led_indicator', 'LED D8', 360, 80, 60, 40);
    const ledD2 = makeComp('ledD2', 'led_indicator', 'LED D2', 120, 80, 60, 40);

    const rawConns: CircuitConnection[] = [
      {
        id: 'w_d8',
        from_component: 'mcu1',
        from_port: 'D8',
        to_component: 'ledD8',
        to_port: 'A',
        points: [],
      },
      {
        id: 'w_d2',
        from_component: 'mcu1',
        from_port: 'D2',
        to_component: 'ledD2',
        to_port: 'A',
        points: [],
      },
    ];

    const comps = [mcu, ledD8, ledD2];
    const routed = rebuildConnections(comps, rawConns, 20);
    const beforeMetrics = evaluateLayoutMetrics(comps, routed);
    expect(beforeMetrics.wireCrossings + beforeMetrics.overlappingWirePairs).toBeGreaterThan(0);

    const res = autoLayoutSelectedComponents(comps, routed, ['mcu1', 'ledD8', 'ledD2'], {
      gridSize: 20,
      snapToGrid: true,
    });

    expect(res.crossingsAfter).toBe(0);
    expect(res.overlappingWirePairsAfter).toBe(0);
    expect(res.componentOverlapsAfter).toBe(0);
    // D8 is physically left of D2 on Arduino top edge -> ledD8 should end up left of ledD2
    const finalLedD8 = res.components.find((c) => c.id === 'ledD8')!;
    const finalLedD2 = res.components.find((c) => c.id === 'ledD2')!;
    expect(finalLedD8.x).toBeLessThan(finalLedD2.x);
  });

  it('eliminates component overlaps among selected parts while keeping unselected anchor parts fixed', () => {
    // 3 components stacked directly on top of each other + 1 fixed anchor nearby
    const c1 = makeComp('c1', 'resistor', 'R1', 200, 200, 80, 40);
    const c2 = makeComp('c2', 'resistor', 'R2', 200, 200, 80, 40);
    const c3 = makeComp('c3', 'capacitor', 'C1', 200, 200, 80, 40);
    const fixedAnchor = makeComp('anchor', 'dc_supply', 'Fixed DC', 200, 300, 80, 60);

    const conns: CircuitConnection[] = [
      {
        id: 'w1',
        from_component: 'c1',
        from_port: '2',
        to_component: 'c2',
        to_port: '1',
        points: [],
      },
      {
        id: 'w2',
        from_component: 'c2',
        from_port: '2',
        to_component: 'c3',
        to_port: '1',
        points: [],
      },
    ];

    const all = [c1, c2, c3, fixedAnchor];
    const res = autoLayoutSelectedComponents(all, conns, ['c1', 'c2', 'c3'], {
      gridSize: 20,
      snapToGrid: true,
    });

    expect(res.movedCount).toBeGreaterThanOrEqual(2);
    expect(res.componentOverlapsAfter).toBe(0);
    // Unselected anchor must remain strictly untouched by reference and position
    const afterAnchor = res.components.find((c) => c.id === 'anchor')!;
    expect(afterAnchor).toBe(fixedAnchor);
    expect(afterAnchor.x).toBe(200);
    expect(afterAnchor.y).toBe(300);
  });

  it('returns an immediate no-op when fewer than 2 components are selected', () => {
    const c1 = makeComp('c1', 'resistor', 'R1', 100, 100);
    const c2 = makeComp('c2', 'resistor', 'R2', 240, 100);
    const res = autoLayoutSelectedComponents([c1, c2], [], ['c1']);
    expect(res.movedCount).toBe(0);
    expect(res.positions).toEqual({});
  });

  it('clears stale internal waypoints and supports full undo/redo continuity', () => {
    const c1 = makeComp('c1', 'resistor', 'R1', 320, 260, 80, 40);
    const c2 = makeComp('c2', 'resistor', 'R2', 120, 120, 80, 40);
    const w1: CircuitConnection = {
      id: 'w1',
      from_component: 'c1',
      from_port: '2',
      to_component: 'c2',
      to_port: '1',
      waypoints: [{ x: 460, y: 80 }],
      points: [
        { x: 400, y: 280 },
        { x: 460, y: 80 },
        { x: 120, y: 140 },
      ],
    };

    let hist = createHistoryState({ components: [c1, c2], connections: [w1] });
    const res = autoLayoutSelectedComponents(
      hist.present.components,
      hist.present.connections,
      ['c1', 'c2'],
      { gridSize: 20, snapToGrid: true }
    );
    expect(res.movedCount).toBeGreaterThan(0);
    expect(res.connections[0].waypoints).toBeUndefined();

    hist = commitHistoryState(
      hist,
      { components: res.components, connections: res.connections },
      undefined,
      res.historyLabel
    );
    expect(hist.presentMeta?.label).toBe('Auto-layout 2 components');

    // Undo restores exact pre-layout positions and waypoints
    hist = undoHistoryState(hist);
    expect(hist.present.components[0].x).toBe(320);
    expect(hist.present.components[1].x).toBe(120);
    expect(hist.present.connections[0].waypoints).toEqual([{ x: 460, y: 80 }]);

    // Redo reapplies auto-layout
    hist = redoHistoryState(hist);
    expect(hist.present.connections[0].waypoints).toBeUndefined();
  });

  it('renders Auto-Layout controls in CircuitCanvas header and bulk selection bar', () => {
    const c1 = makeComp('c1', 'resistor', 'R1', 100, 100);
    const c2 = makeComp('c2', 'resistor', 'R2', 260, 220);
    const noop = () => {};

    const baseProps = {
      components: [c1, c2],
      connections: [],
      selectedConnId: null,
      activeTool: 'select' as const,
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
      onAutoLayoutComps: noop,
    };

    const multiHtml = renderToStaticMarkup(
      React.createElement(CircuitCanvas, {
        ...baseProps,
        selectedCompId: 'c1',
        selectedCompIds: ['c1', 'c2'],
      })
    );
    expect(multiHtml).toContain('data-testid="canvas-auto-layout-btn"');
    expect(multiHtml).toContain('data-testid="bulk-auto-layout-btn"');
    expect(multiHtml).toContain('Auto-Layout');

    const singleHtml = renderToStaticMarkup(
      React.createElement(CircuitCanvas, {
        ...baseProps,
        selectedCompId: 'c1',
        selectedCompIds: ['c1'],
      })
    );
    expect(singleHtml).toContain('data-testid="canvas-auto-layout-btn"');
    expect(singleHtml).toMatch(/data-testid="canvas-auto-layout-btn"[^>]*disabled=""/);
    expect(singleHtml).not.toContain('data-testid="bulk-auto-layout-btn"');
  });
});
