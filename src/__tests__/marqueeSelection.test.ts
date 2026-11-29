import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  boxesOverlap,
  computeMarqueeSelection,
  getComponentWorldBounds,
  mergeMarqueeSelection,
  normalizeMarqueeBox,
  segmentIntersectsBox,
} from '../utils/marqueeSelection';
import {
  applyDeleteSelection,
  applyDuplicateSelection,
  commitHistoryState,
  createHistoryState,
  redoHistoryState,
  undoHistoryState,
} from '../hooks/useHistoryManager';
import { CircuitCanvas } from '../components/CircuitCanvas';
import { PropertiesPanel } from '../components/PropertiesPanel';
import { HelpModal } from '../components/HelpModal';
import { CircuitComponent, CircuitConnection } from '../types/circuit';

const makeComp = (
  id: string,
  type: string,
  x: number,
  y: number,
  width = 80,
  height = 40,
  rotation = 0
): CircuitComponent => ({
  id,
  type,
  name: id.toUpperCase(),
  x,
  y,
  width,
  height,
  rotation,
  properties: {},
});

const makeConn = (
  id: string,
  fromComp: string,
  toComp: string,
  points: Array<{ x: number; y: number }>
): CircuitConnection => ({
  id,
  from_component: fromComp,
  from_port: 'P',
  to_component: toComp,
  to_port: 'A',
  points,
});

describe('Marquee Selection Geometry & Mixed Bulk Operations', () => {
  it('normalizes marquee drag rectangles in any drag direction', () => {
    expect(normalizeMarqueeBox({ x: 300, y: 240 }, { x: 100, y: 80 })).toEqual({
      minX: 100,
      minY: 80,
      maxX: 300,
      maxY: 240,
    });
  });

  it('computes exact world bounds for 0, 90, 180, 270, and 45 degree rotations', () => {
    const c0 = makeComp('c1', 'gear_pump', 100, 100, 100, 40, 0);
    expect(getComponentWorldBounds(c0)).toEqual({
      minX: 100,
      minY: 100,
      maxX: 200,
      maxY: 140,
    });

    // Center is (150, 120); rotated 90 deg -> half-width 20, half-height 50
    const c90 = { ...c0, rotation: 90 };
    expect(getComponentWorldBounds(c90)).toEqual({
      minX: 130,
      minY: 70,
      maxX: 170,
      maxY: 170,
    });

    const c270 = { ...c0, rotation: 270 };
    expect(getComponentWorldBounds(c270)).toEqual({
      minX: 130,
      minY: 70,
      maxX: 170,
      maxY: 170,
    });

    const c45 = makeComp('c2', 'gear_pump', 0, 0, 100, 100, 45);
    const bounds45 = getComponentWorldBounds(c45);
    expect(bounds45.minX).toBeCloseTo(50 - 50 * Math.SQRT2, 6);
    expect(bounds45.maxX).toBeCloseTo(50 + 50 * Math.SQRT2, 6);
  });

  it('performs exact Liang-Barsky segment-vs-box intersection tests', () => {
    const box = { minX: 100, minY: 100, maxX: 200, maxY: 200 };

    // Crossing horizontally right through box without endpoints inside
    expect(segmentIntersectsBox({ x: 50, y: 150 }, { x: 250, y: 150 }, box)).toBe(true);
    // Crossing diagonally through corner
    expect(segmentIntersectsBox({ x: 80, y: 140 }, { x: 160, y: 60 }, box)).toBe(true);
    // Fully inside
    expect(segmentIntersectsBox({ x: 120, y: 120 }, { x: 180, y: 180 }, box)).toBe(true);
    // Touching top edge
    expect(segmentIntersectsBox({ x: 90, y: 100 }, { x: 210, y: 100 }, box)).toBe(true);
    // Misses completely
    expect(segmentIntersectsBox({ x: 50, y: 50 }, { x: 250, y: 50 }, box)).toBe(false);
    // Diagonal miss outside top-left corner
    expect(segmentIntersectsBox({ x: 50, y: 120 }, { x: 120, y: 50 }, box)).toBe(false);
    // AABB overlap sanity check
    expect(boxesOverlap(box, { minX: 199, minY: 199, maxX: 240, maxY: 240 })).toBe(true);
    expect(boxesOverlap(box, { minX: 201, minY: 100, maxX: 250, maxY: 200 })).toBe(false);
  });

  it('simultaneously selects multiple components and multiple wire segments in one marquee sweep', () => {
    const comps = [
      makeComp('c1', 'gear_pump', 100, 100, 80, 40, 0),
      makeComp('c2', 'valve_4_2', 240, 120, 80, 40, 90), // bounds: x=[260..300], y=[100..180]
      makeComp('c3', 'reservoir', 500, 400, 80, 40, 0),
    ];
    const conns = [
      makeConn('w1', 'c1', 'c2', [
        { x: 180, y: 120 }, // seg 0: (180,120) -> (220,120) hits
        { x: 220, y: 120 }, // seg 1: (220,120) -> (220,140) hits
        { x: 220, y: 140 }, // seg 2: (220,140) -> (260,140) hits
        { x: 260, y: 140 },
      ]),
      makeConn('w2', 'c2', 'c3', [
        { x: 280, y: 180 }, // seg 0: (280,180) -> (280,420) crosses box bottom
        { x: 280, y: 420 }, // seg 1: (280,420) -> (500,420) outside box
        { x: 500, y: 420 },
      ]),
      makeConn('w3', 'c3', 'c1', [
        { x: 600, y: 600 },
        { x: 700, y: 600 },
      ]),
    ];

    const hit = computeMarqueeSelection(
      { minX: 150, minY: 110, maxX: 290, maxY: 200 },
      comps,
      conns
    );

    expect(hit.compIds).toEqual(['c1', 'c2']);
    expect(hit.connIds).toEqual(['w1', 'w2']);
    expect(hit.wireSegments).toEqual([
      { connId: 'w1', segmentIndex: 0 },
      { connId: 'w1', segmentIndex: 1 },
      { connId: 'w1', segmentIndex: 2 },
      { connId: 'w2', segmentIndex: 0 },
    ]);

    // Additive Shift+Drag merge avoids duplicate IDs and segment entries
    const merged = mergeMarqueeSelection(['c1'], ['w1'], [{ connId: 'w1', segmentIndex: 1 }], hit);
    expect(merged.compIds).toEqual(['c1', 'c2']);
    expect(merged.connIds).toEqual(['w1', 'w2']);
    expect(merged.wireSegments).toEqual([
      { connId: 'w1', segmentIndex: 1 },
      { connId: 'w1', segmentIndex: 0 },
      { connId: 'w1', segmentIndex: 2 },
      { connId: 'w2', segmentIndex: 0 },
    ]);
  });

  it('atomically deletes mixed components and standalone wires with undo/redo round-trip', () => {
    const initial = {
      components: [
        makeComp('c1', 'gear_pump', 100, 100),
        makeComp('c2', 'valve_4_2', 260, 100),
        makeComp('c3', 'reservoir', 420, 100),
      ],
      connections: [
        makeConn('w1', 'c1', 'c2', [{ x: 180, y: 120 }, { x: 260, y: 120 }]),
        makeConn('w2', 'c2', 'c3', [{ x: 340, y: 120 }, { x: 420, y: 120 }]),
      ],
    };

    // Delete component c1 (pulls attached w1) + standalone wire w2
    const deleted = applyDeleteSelection(initial, ['c1'], ['w2']);
    expect(deleted.deletedComps).toBe(1);
    expect(deleted.deletedConns).toBe(2);
    expect(deleted.next.components.map((c) => c.id)).toEqual(['c2', 'c3']);
    expect(deleted.next.connections).toHaveLength(0);

    let hist = createHistoryState(initial);
    hist = commitHistoryState(hist, deleted.next);
    expect(hist.present.components).toHaveLength(2);

    hist = undoHistoryState(hist);
    expect(hist.present.components.map((c) => c.id)).toEqual(['c1', 'c2', 'c3']);
    expect(hist.present.connections.map((c) => c.id)).toEqual(['w1', 'w2']);

    hist = redoHistoryState(hist);
    expect(hist.present.components.map((c) => c.id)).toEqual(['c2', 'c3']);
    expect(hist.present.connections).toHaveLength(0);
  });

  it('duplicates a multi-component selection with internal wires remapped and external wires excluded', () => {
    const initial = {
      components: [
        makeComp('c1', 'gear_pump', 100, 100),
        makeComp('c2', 'valve_4_2', 260, 100),
        makeComp('c3', 'reservoir', 420, 100),
      ],
      connections: [
        makeConn('w_int', 'c1', 'c2', [{ x: 180, y: 120 }, { x: 260, y: 120 }]),
        makeConn('w_ext', 'c2', 'c3', [{ x: 340, y: 120 }, { x: 420, y: 120 }]),
      ],
    };

    const dup = applyDuplicateSelection(initial, ['c1', 'c2'], 40, 60);
    expect(dup.newCompIds).toHaveLength(2);
    expect(dup.newConnIds).toHaveLength(1);
    expect(dup.next.components).toHaveLength(5);
    expect(dup.next.connections).toHaveLength(3);

    const newConn = dup.next.connections.find((c) => c.id === dup.newConnIds[0])!;
    expect(dup.newCompIds).toContain(newConn.from_component);
    expect(dup.newCompIds).toContain(newConn.to_component);
    expect(newConn.points).toEqual([
      { x: 220, y: 180 },
      { x: 300, y: 180 },
    ]);
  });

  it('renders bulk selection bar in CircuitCanvas, Bulk Selection inspector in PropertiesPanel, and HelpModal shortcuts', () => {
    const comps = [
      makeComp('c1', 'gear_pump', 100, 100),
      makeComp('c2', 'valve_4_2', 260, 100),
    ];
    const conns = [
      makeConn('w1', 'c1', 'c2', [{ x: 180, y: 120 }, { x: 260, y: 120 }]),
    ];

    const noop = () => {};
    const canvasHtml = renderToStaticMarkup(
      React.createElement(CircuitCanvas, {
        components: comps,
        connections: conns,
        selectedCompId: 'c2',
        selectedCompIds: ['c1', 'c2'],
        selectedConnId: 'w1',
        selectedConnIds: ['w1'],
        selectedWireSegments: [{ connId: 'w1', segmentIndex: 0 }],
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
    expect(canvasHtml).toContain('data-testid="bulk-selection-bar"');
    expect(canvasHtml).toContain('2 parts');
    expect(canvasHtml).toContain('1 wire');
    expect(canvasHtml).toContain('1 seg');

    const panelHtml = renderToStaticMarkup(
      React.createElement(PropertiesPanel, {
        component: comps[1],
        connection: conns[0],
        selectedCompIds: ['c1', 'c2'],
        selectedConnIds: ['w1'],
        selectedWireSegments: [{ connId: 'w1', segmentIndex: 0 }],
        allComponents: comps,
        simRunning: false,
        onUpdateField: noop,
        onUpdateProperty: noop,
        onUpdateProperties: noop,
        onToggleActuation: noop,
        onRotate: noop,
        onDuplicate: noop,
        onDelete: noop,
      })
    );
    expect(panelHtml).toContain('Bulk Selection');
    expect(panelHtml).toContain('Rotate 90° CW');
    expect(panelHtml).toContain('Duplicate Subcircuit');
    expect(panelHtml).toContain('Delete Selected');

    const helpHtml = renderToStaticMarkup(
      React.createElement(HelpModal, { open: true, onClose: noop })
    );
    expect(helpHtml).toContain('Drag Empty Canvas');
    expect(helpHtml).toContain('Ctrl + A');
  });
});
