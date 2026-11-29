import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  buildManualOrthogonalPath,
  insertWireBendPoint,
  removeWireBendPoint,
  segmentIntersectsBox,
} from '../utils/wireRouter';
import {
  applyConnectionWaypoints,
  commitHistoryState,
  createHistoryState,
  rebuildConnections,
  redoHistoryState,
  undoHistoryState,
} from '../hooks/useHistoryManager';
import { validateCircuitData } from '../core/validation/circuitSchema';
import { SHORTCUT_CHEATSHEET_ENTRIES } from '../core/workspace/keyboardShortcuts';
import { CircuitCanvas } from '../components/CircuitCanvas';
import { CircuitComponent, CircuitConnection } from '../types/circuit';

const makeComp = (
  id: string,
  type: string,
  x: number,
  y: number,
  width = 80,
  height = 40
): CircuitComponent => ({
  id,
  type,
  name: id.toUpperCase(),
  x,
  y,
  width,
  height,
  rotation: 0,
  properties: {},
});

describe('Double-Click Wire Bend Points & Manual Obstacle Detours', () => {
  it('inserts a snapped bend point on a straight wire and nudges away from terminal ports', () => {
    const conn: CircuitConnection = {
      id: 'w1',
      from_component: 'a',
      from_port: 'P',
      to_component: 'b',
      to_port: 'A',
      points: [
        { x: 100, y: 120 },
        { x: 300, y: 120 },
      ],
    };

    const res = insertWireBendPoint(conn, { x: 193, y: 124 }, 20, true);
    expect(res).not.toBeNull();
    expect(res!.segmentIndex).toBe(0);
    expect(res!.bendPoint).toEqual({ x: 200, y: 120 });
    expect(res!.waypoints).toEqual([{ x: 200, y: 120 }]);

    // Clicking very close to the start port on a long segment nudges inside segment bounds
    const nearPort = insertWireBendPoint(conn, { x: 101, y: 120 }, 20, true);
    expect(nearPort).not.toBeNull();
    expect(nearPort!.bendPoint.x).toBeGreaterThan(100);
    expect(nearPort!.bendPoint.x).toBeLessThan(300);
    expect(nearPort!.bendPoint.y).toBe(120);
  });

  it('preserves collinear waypoints when inserting multiple bends on the same straight segment and existing corners on Z-wires', () => {
    const straightConn: CircuitConnection = {
      id: 'w_straight',
      from_component: 'a',
      from_port: 'P',
      to_component: 'b',
      to_port: 'A',
      points: [
        { x: 100, y: 120 },
        { x: 340, y: 120 },
      ],
      waypoints: [{ x: 260, y: 120 }],
    };

    // Double-click upstream of existing collinear waypoint (260,120) -> sorted [160, 260]
    const second = insertWireBendPoint(straightConn, { x: 158, y: 122 }, 20, true);
    expect(second).not.toBeNull();
    expect(second!.waypoints).toEqual([
      { x: 160, y: 120 },
      { x: 260, y: 120 },
    ]);

    // Existing Z-wire: preserves non-selected corners and places new bend strictly in segment order
    const zConn: CircuitConnection = {
      id: 'w_z',
      from_component: 'a',
      from_port: 'P',
      to_component: 'b',
      to_port: 'A',
      points: [
        { x: 100, y: 100 },
        { x: 200, y: 100 },
        { x: 200, y: 240 },
        { x: 360, y: 240 },
      ],
    };
    const onLastSeg = insertWireBendPoint(zConn, { x: 283, y: 238 }, 20, true);
    expect(onLastSeg).not.toBeNull();
    expect(onLastSeg!.segmentIndex).toBe(2);
    expect(onLastSeg!.waypoints).toEqual([
      { x: 200, y: 100 },
      { x: 200, y: 240 },
      { x: 280, y: 240 },
    ]);
  });

  it('routes dragged bend points orthogonally around an obstacle without 180-degree foldbacks', () => {
    // Obstacle downstream of bend x=200: prevents foldback onto (200,120)->(300,120)
    const downstreamObstacle = { id: 'obs1', x: 210, y: 90, w: 60, h: 60 };
    const path = buildManualOrthogonalPath(
      { x: 100, y: 120 },
      [{ x: 200, y: 40 }],
      { x: 300, y: 120 },
      'right',
      'left'
    );

    expect(path[0]).toEqual({ x: 100, y: 120 });
    expect(path[path.length - 1]).toEqual({ x: 300, y: 120 });
    expect(path.some((p) => p.x === 200 && p.y === 40)).toBe(true);

    // Strictly orthogonal, zero foldbacks, clears downstream obstacle completely
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i];
      const b = path[i + 1];
      expect(Math.abs(a.x - b.x) < 0.5 || Math.abs(a.y - b.y) < 0.5).toBe(true);
      expect(segmentIntersectsBox(a, b, downstreamObstacle, 0)).toBe(false);
    }

    // Two dragged bends forming a clean U-detour around a centered obstacle
    const centeredObstacle = { id: 'obs2', x: 170, y: 90, w: 60, h: 60 };
    const detourPath = buildManualOrthogonalPath(
      { x: 100, y: 120 },
      [
        { x: 140, y: 40 },
        { x: 260, y: 40 },
      ],
      { x: 300, y: 120 },
      'right',
      'left'
    );
    for (let i = 0; i < detourPath.length - 1; i++) {
      expect(segmentIntersectsBox(detourPath[i], detourPath[i + 1], centeredObstacle, 0)).toBe(false);
    }
  });

  it('removes individual bend points, restores automatic routing on reset, and supports Undo/Redo', () => {
    expect(
      removeWireBendPoint(
        [
          { x: 160, y: 60 },
          { x: 240, y: 60 },
        ],
        0
      )
    ).toEqual([{ x: 240, y: 60 }]);
    expect(removeWireBendPoint([{ x: 240, y: 60 }], 0)).toBeUndefined();

    const comps = [
      makeComp('sw1', 'switch_toggle', 100, 100, 80, 40),
      makeComp('lamp1', 'lamp', 340, 90, 60, 60),
    ];
    const baseConns = rebuildConnections(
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

    const added = insertWireBendPoint(baseConns[0], { x: 260, y: 120 }, 20, true)!;
    const draggedWaypoints = [{ x: added.bendPoint.x, y: 40 }];
    const withBendConns = rebuildConnections(
      comps,
      applyConnectionWaypoints(baseConns, 'w1', draggedWaypoints),
      20
    );
    expect(withBendConns[0].waypoints).toEqual(draggedWaypoints);
    expect(withBendConns[0].points.some((p) => p.y === 40)).toBe(true);

    const resetConns = rebuildConnections(
      comps,
      applyConnectionWaypoints(withBendConns, 'w1', undefined),
      20
    );
    expect(resetConns[0].waypoints).toBeUndefined();

    let hist = createHistoryState({ components: comps, connections: baseConns });
    hist = commitHistoryState(hist, { components: comps, connections: withBendConns });
    expect(hist.present.connections[0].waypoints).toEqual(draggedWaypoints);

    hist = undoHistoryState(hist);
    expect(hist.present.connections[0].waypoints).toBeUndefined();

    hist = redoHistoryState(hist);
    expect(hist.present.connections[0].waypoints).toEqual(draggedWaypoints);

    const schema = validateCircuitData({
      name: 'Bend Point Circuit',
      mode: 'electrical',
      components: comps,
      connections: hist.present.connections,
    });
    expect(schema.valid).toBe(true);
  });

  it('renders draggable bend handles & reset button when selected wire has manual waypoints and documents gesture shortcut', () => {
    const comps = [
      makeComp('sw1', 'switch_toggle', 100, 100, 80, 40),
      makeComp('lamp1', 'lamp', 340, 90, 60, 60),
    ];
    const connWithBends: CircuitConnection = {
      id: 'w_bent',
      from_component: 'sw1',
      from_port: '2',
      to_component: 'lamp1',
      to_port: 'A',
      waypoints: [
        { x: 220, y: 60 },
        { x: 300, y: 60 },
      ],
      points: [
        { x: 180, y: 120 },
        { x: 220, y: 120 },
        { x: 220, y: 60 },
        { x: 300, y: 60 },
        { x: 300, y: 120 },
        { x: 340, y: 120 },
      ],
    };

    const noop = () => {};
    const htmlWithBends = renderToStaticMarkup(
      React.createElement(CircuitCanvas, {
        components: comps,
        connections: [connWithBends],
        selectedCompId: null,
        selectedConnId: 'w_bent',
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
    expect(htmlWithBends).toContain('data-testid="wire-bend-handles"');
    expect(htmlWithBends).toContain('data-testid="wire-bend-handle-0"');
    expect(htmlWithBends).toContain('data-testid="wire-bend-handle-1"');
    expect(htmlWithBends).toContain('data-testid="reset-wire-bends-btn"');
    expect(htmlWithBends).toContain('2 bends');

    const connAuto: CircuitConnection = {
      ...connWithBends,
      id: 'w_auto',
      waypoints: undefined,
    };
    const htmlAuto = renderToStaticMarkup(
      React.createElement(CircuitCanvas, {
        components: comps,
        connections: [connAuto],
        selectedCompId: null,
        selectedConnId: 'w_auto',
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
    expect(htmlAuto).not.toContain('data-testid="wire-bend-handles"');
    expect(htmlAuto).not.toContain('data-testid="reset-wire-bends-btn"');

    expect(
      SHORTCUT_CHEATSHEET_ENTRIES.some((entry) => entry.fixedKey === 'Double-Click Wire Segment')
    ).toBe(true);
  });
});
