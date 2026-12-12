import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  componentIntersectsPolygon,
  computeLassoSelection,
  computePolygonBounds,
  getComponentWorldCorners,
  isPointInComponent,
  isPointInPolygon,
  mergeMarqueeSelection,
  normalizeMixedSelection,
  segmentIntersectsPolygon,
  segmentsIntersect,
  simplifyLassoPath,
} from '../utils/marqueeSelection';
import { CircuitCanvas } from '../components/CircuitCanvas';
import { App } from '../App';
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

describe('Freehand Lasso Selection Geometry, Mixed Selection & Canvas Controls', () => {
  it('accurately tests point-in-polygon for convex, concave, boundary, and degenerate polygons', () => {
    // Concave U-shaped polygon: [0..200] x [0..200] with cutout [60..140] x [0..140]
    const uPoly = [
      { x: 0, y: 0 },
      { x: 60, y: 0 },
      { x: 60, y: 140 },
      { x: 140, y: 140 },
      { x: 140, y: 0 },
      { x: 200, y: 0 },
      { x: 200, y: 200 },
      { x: 0, y: 200 },
    ];

    expect(isPointInPolygon({ x: 30, y: 50 }, uPoly)).toBe(true);
    expect(isPointInPolygon({ x: 170, y: 50 }, uPoly)).toBe(true);
    expect(isPointInPolygon({ x: 100, y: 170 }, uPoly)).toBe(true);
    // Inside the concave bay -> NOT inside polygon
    expect(isPointInPolygon({ x: 100, y: 70 }, uPoly)).toBe(false);
    // Boundary vertex/edge -> inclusive
    expect(isPointInPolygon({ x: 0, y: 100 }, uPoly)).toBe(true);
    // Degenerate < 3 vertices
    expect(isPointInPolygon({ x: 50, y: 50 }, [{ x: 0, y: 0 }, { x: 100, y: 100 }])).toBe(false);
  });

  it('handles 2D segment-segment and segment-polygon intersection edge cases', () => {
    // Proper crossing
    expect(
      segmentsIntersect({ x: 0, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }, { x: 100, y: 0 })
    ).toBe(true);
    // Collinear overlap
    expect(
      segmentsIntersect({ x: 0, y: 10 }, { x: 60, y: 10 }, { x: 40, y: 10 }, { x: 100, y: 10 })
    ).toBe(true);
    // Collinear disjoint
    expect(
      segmentsIntersect({ x: 0, y: 10 }, { x: 30, y: 10 }, { x: 40, y: 10 }, { x: 100, y: 10 })
    ).toBe(false);

    const diamond = [
      { x: 150, y: 50 },
      { x: 250, y: 150 },
      { x: 150, y: 250 },
      { x: 50, y: 150 },
    ];
    // Horizontal wire crossing diamond without endpoints inside
    expect(segmentIntersectsPolygon({ x: 10, y: 150 }, { x: 290, y: 150 }, diamond)).toBe(true);
    // Wire missing diamond diagonally outside top-left edge
    expect(segmentIntersectsPolygon({ x: 20, y: 80 }, { x: 80, y: 20 }, diamond)).toBe(false);
  });

  it('evaluates rotated component-vs-polygon overlap across containment and cross-edge cases', () => {
    const rotComp = makeComp('r1', 'resistor', 100, 100, 120, 40, 45);
    const corners = getComponentWorldCorners(rotComp);
    expect(corners).toHaveLength(4);
    expect(isPointInComponent({ x: 160, y: 120 }, rotComp)).toBe(true);
    expect(isPointInComponent({ x: 0, y: 0 }, rotComp)).toBe(false);

    // Small triangle completely inside the rotated component (no component corner inside triangle!)
    const innerTri = [
      { x: 155, y: 115 },
      { x: 165, y: 115 },
      { x: 160, y: 125 },
    ];
    expect(componentIntersectsPolygon(rotComp, innerTri)).toBe(true);

    // Thin strip crossing rotated component edges with no vertices inside either shape
    const stripPoly = [
      { x: 155, y: 20 },
      { x: 165, y: 20 },
      { x: 165, y: 220 },
      { x: 155, y: 220 },
    ];
    expect(componentIntersectsPolygon(rotComp, stripPoly)).toBe(true);

    // Polygon far away
    expect(
      componentIntersectsPolygon(rotComp, [
        { x: 400, y: 400 },
        { x: 450, y: 400 },
        { x: 450, y: 450 },
      ])
    ).toBe(false);
  });

  it('selects multiple components and wire segments with a concave lasso while excluding bay items', () => {
    const comps = [
      makeComp('c1', 'gear_pump', 40, 40, 60, 40),
      makeComp('c2', 'valve_4_2', 200, 180, 80, 40),
      // Situated inside the concave cutout of our L-shaped/U-shaped lasso
      makeComp('c_cutout', 'reservoir', 160, 20, 60, 40),
      makeComp('c_far', 'cylinder_double', 500, 500, 80, 40),
    ];

    const conns = [
      makeConn('w1', 'c1', 'c2', [
        { x: 100, y: 60 },  // seg 0: (100,60) -> (100,120)
        { x: 100, y: 120 }, // seg 1: (100,120) -> (100,200)
        { x: 100, y: 200 }, // seg 2: (100,200) -> (200,200)
        { x: 200, y: 200 },
      ]),
      makeConn('w_cutout', 'c_cutout', 'c_far', [
        { x: 220, y: 40 },
        { x: 500, y: 40 },
      ]),
    ];

    // L-shaped lasso wrapping c1 (top-left) -> down -> across to c2 (bottom-right), avoiding c_cutout at (160..220, 20..60)
    const lLasso = [
      { x: 20, y: 20 },
      { x: 120, y: 20 },
      { x: 120, y: 150 },
      { x: 300, y: 150 },
      { x: 300, y: 240 },
      { x: 20, y: 240 },
    ];

    expect(computePolygonBounds(lLasso)).toEqual({
      minX: 20,
      minY: 20,
      maxX: 300,
      maxY: 240,
    });

    const hit = computeLassoSelection(lLasso, comps, conns);
    expect(hit.compIds).toEqual(['c1', 'c2']);
    expect(hit.connIds).toEqual(['w1']);
    expect(hit.wireSegments).toEqual([
      { connId: 'w1', segmentIndex: 0 },
      { connId: 'w1', segmentIndex: 1 },
      { connId: 'w1', segmentIndex: 2 },
    ]);

    // Shift-additive merge preserves existing selection and merges lasso hits cleanly
    const merged = mergeMarqueeSelection(['c_far'], [], [], hit);
    expect(merged.compIds).toEqual(['c_far', 'c1', 'c2']);
    expect(merged.connIds).toEqual(['w1']);
  });

  it('simplifies dense lasso pointer trails and normalizes selectMixedItems payloads', () => {
    const simplified = simplifyLassoPath(
      [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
        { x: 2, y: 1 },
        { x: 10, y: 0 },
        { x: 11, y: 1 },
        { x: 20, y: 10 },
      ],
      4
    );
    expect(simplified).toEqual([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 20, y: 10 },
    ]);

    const normalized = normalizeMixedSelection({
      compIds: ['c1', 'c2', 'c1'],
      connIds: ['w1'],
      wireSegments: [
        { connId: 'w1', segmentIndex: 0 },
        { connId: 'w1', segmentIndex: 0 },
        { connId: 'w2', segmentIndex: 2 },
      ],
    });
    expect(normalized).toEqual({
      compIds: ['c1', 'c2'],
      primaryCompId: 'c2',
      connIds: ['w1', 'w2'],
      primaryConnId: 'w2',
      wireSegments: [
        { connId: 'w1', segmentIndex: 0 },
        { connId: 'w2', segmentIndex: 2 },
      ],
    });

    expect(normalizeMixedSelection({ compIds: [], connIds: [], wireSegments: [] })).toEqual({
      compIds: [],
      primaryCompId: null,
      connIds: [],
      primaryConnId: null,
      wireSegments: [],
    });
  });

  it('renders Box/Lasso mode toggle on CircuitCanvas and reflects active lasso mode cleanly in SSR', () => {
    const noop = () => {};
    const commonProps = {
      components: [
        makeComp('c1', 'gear_pump', 100, 100),
        makeComp('c2', 'valve_4_2', 260, 100),
      ],
      connections: [
        makeConn('w1', 'c1', 'c2', [
          { x: 180, y: 120 },
          { x: 260, y: 120 },
        ]),
      ],
      selectedCompId: null,
      selectedCompIds: [],
      selectedConnId: null,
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
    };

    const boxHtml = renderToStaticMarkup(
      React.createElement(CircuitCanvas, {
        ...commonProps,
        activeTool: 'select',
        selectionMode: 'box',
      })
    );
    expect(boxHtml).toContain('data-testid="selection-mode-toggle"');
    expect(boxHtml).toContain('data-testid="canvas-select-box-btn"');
    expect(boxHtml).toContain('data-testid="canvas-select-lasso-btn"');
    expect(boxHtml).toMatch(/data-testid="canvas-select-box-btn"[^>]*aria-pressed="true"/);
    expect(boxHtml).toMatch(/data-testid="canvas-select-lasso-btn"[^>]*aria-pressed="false"/);

    const lassoHtml = renderToStaticMarkup(
      React.createElement(CircuitCanvas, {
        ...commonProps,
        activeTool: 'select',
        selectionMode: 'lasso',
      })
    );
    expect(lassoHtml).toMatch(/data-testid="canvas-select-box-btn"[^>]*aria-pressed="false"/);
    expect(lassoHtml).toMatch(/data-testid="canvas-select-lasso-btn"[^>]*aria-pressed="true"/);
    expect(lassoHtml).toContain('cursor-crosshair');

    const lassoToolHtml = renderToStaticMarkup(
      React.createElement(CircuitCanvas, {
        ...commonProps,
        activeTool: 'lasso',
      })
    );
    expect(lassoToolHtml).toMatch(/data-testid="canvas-select-lasso-btn"[^>]*aria-pressed="true"/);
    expect(lassoToolHtml).toContain('Click and drag a freehand loop around parts and wires');

    const appHtml = renderToStaticMarkup(React.createElement(App));
    expect(appHtml).toContain('data-testid="selection-mode-toggle"');
    expect(appHtml).toContain('data-testid="canvas-select-box-btn"');
    expect(appHtml).toContain('data-testid="canvas-select-lasso-btn"');
  });
});
