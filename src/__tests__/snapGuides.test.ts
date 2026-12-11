import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  AlignmentGuideLine,
  computeBoxAlignmentSnap,
  computeComponentDragSnap,
  computeGhostPlacementSnap,
  formatSnapGuideLabel,
} from '../utils/snapGuides';
import { CircuitCanvas } from '../components/CircuitCanvas';
import { CircuitComponent } from '../types/circuit';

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

describe('CircuitCanvas Smart Alignment Snap-Guide Lines', () => {
  it('snaps dragged component center-y and left edge to nearby existing components within threshold', () => {
    // Peer at (100, 200) 80x60 -> bounds x:[100..180], y:[200..260], cy = 230
    const peer = makeComp('peer', 'resistor', 'R1', 100, 200, 80, 60);
    // Dragged component 60x40 originally at (300, 100), dragged near (104, 215) -> left=104 (within 10px of 100), cy=235 (within 10px of 230)
    const dragged = makeComp('drag', 'resistor', 'R2', 300, 100, 60, 40);

    const res = computeComponentDragSnap(
      [peer, dragged],
      ['drag'],
      { drag: { x: 300, y: 100 } },
      104 - 300,
      215 - 100,
      { gridSize: 20, snapToGrid: true, threshold: 10 }
    );

    expect(res.snappedX).toBe(true);
    expect(res.snappedY).toBe(true);
    expect(300 + res.dx).toBe(100); // left edge aligned to peer.minX = 100
    expect(100 + res.dy + 20).toBe(230); // center-y aligned to peer.cy = 230

    expect(res.guides).toHaveLength(2);
    const vGuide = res.guides.find((g) => g.axis === 'vertical')!;
    const hGuide = res.guides.find((g) => g.axis === 'horizontal')!;
    expect(vGuide.coord).toBe(100);
    expect(vGuide.kind).toBe('left');
    expect(vGuide.matchedCompIds).toEqual(['peer']);
    expect(hGuide.coord).toBe(230);
    expect(hGuide.kind).toBe('center-y');
    expect(hGuide.matchedCompIds).toEqual(['peer']);
  });

  it('prefers center alignment over edge alignment on ties and spans all matched peers', () => {
    const peerA = makeComp('a', 'resistor', 'R1', 100, 100, 80, 40); // cy = 120
    const peerB = makeComp('b', 'resistor', 'R2', 420, 100, 80, 40); // cy = 120
    const dragged = makeComp('c', 'resistor', 'R3', 260, 200, 80, 40); // dragged near y=103

    const res = computeComponentDragSnap(
      [peerA, peerB, dragged],
      ['c'],
      { c: { x: 260, y: 200 } },
      0,
      103 - 200,
      { gridSize: 20, snapToGrid: true, threshold: 10 }
    );

    expect(res.snappedY).toBe(true);
    expect(200 + res.dy).toBe(100);
    const hGuide = res.guides.find((g) => g.axis === 'horizontal')!;
    expect(hGuide.kind).toBe('center-y');
    expect(hGuide.coord).toBe(120);
    expect(hGuide.matchedCompIds).toEqual(['a', 'b']);
    expect(hGuide.spanStart).toBeLessThanOrEqual(100);
    expect(hGuide.spanEnd).toBeGreaterThanOrEqual(500);
  });

  it('handles 90-degree rotated components accurately and ignores self during multi-component drags', () => {
    // 90° rotated peer: 100x40 at (200, 200) -> center (250, 220), world bounds x:[230..270], y:[170..270]
    const rotatedPeer = makeComp('p1', 'resistor', 'R1', 200, 200, 100, 40, 90);
    const d1 = makeComp('d1', 'resistor', 'R2', 100, 100, 60, 40);
    const d2 = makeComp('d2', 'resistor', 'R3', 100, 160, 60, 40); // union: x:[100..160], y:[100..200], cx=130

    // Drag union center-x (130 + rawDx) close to rotatedPeer center-x (250) -> rawDx = 124
    const res = computeComponentDragSnap(
      [rotatedPeer, d1, d2],
      ['d1', 'd2'],
      { d1: { x: 100, y: 100 }, d2: { x: 100, y: 160 } },
      124,
      0,
      { gridSize: 20, snapToGrid: true, threshold: 10 }
    );

    expect(res.snappedX).toBe(true);
    expect(130 + res.dx).toBe(250);
    const vGuide = res.guides.find((g) => g.axis === 'vertical')!;
    expect(vGuide.kind).toBe('center-x');
    expect(vGuide.coord).toBe(250);
    expect(vGuide.matchedCompIds).toEqual(['p1']);
  });

  it('respects disableSnap (Alt override) and falls back to grid snap when no peer is nearby', () => {
    const peer = makeComp('p1', 'resistor', 'R1', 100, 100, 80, 40);
    const dragged = makeComp('d1', 'resistor', 'R2', 500, 500, 80, 40);

    const gridFallback = computeComponentDragSnap(
      [peer, dragged],
      ['d1'],
      { d1: { x: 500, y: 500 } },
      13,
      27,
      { gridSize: 20, snapToGrid: true, threshold: 10 }
    );
    expect(gridFallback.snappedX).toBe(false);
    expect(gridFallback.snappedY).toBe(false);
    expect(gridFallback.guides).toEqual([]);
    expect(500 + gridFallback.dx).toBe(520);
    expect(500 + gridFallback.dy).toBe(520);

    const altFree = computeComponentDragSnap(
      [peer, dragged],
      ['d1'],
      { d1: { x: 500, y: 500 } },
      103 - 500,
      104 - 500,
      { gridSize: 20, snapToGrid: true, threshold: 10, disableSnap: true }
    );
    expect(altFree.snappedX).toBe(false);
    expect(altFree.snappedY).toBe(false);
    expect(altFree.guides).toEqual([]);
    expect(500 + altFree.dx).toBe(103);
    expect(500 + altFree.dy).toBe(104);
  });

  it('computes ghost placement snaps and readable guide labels', () => {
    const existing = makeComp('p1', 'resistor', 'R1', 120, 200, 80, 40); // cy=220, cx=160
    const ghost = computeGhostPlacementSnap(
      { x: 340, y: 224 },
      80,
      40,
      [existing],
      { gridSize: 20, snapToGrid: true, threshold: 10 }
    );

    expect(ghost.snappedY).toBe(true);
    expect(ghost.center.y).toBe(220);
    expect(ghost.guides).toHaveLength(1);
    expect(ghost.guides[0].axis).toBe('horizontal');
    expect(ghost.guides[0].kind).toBe('center-y');
    expect(formatSnapGuideLabel('center-x')).toBe('Center X');
    expect(formatSnapGuideLabel('center-y')).toBe('Center Y');
    expect(formatSnapGuideLabel('left')).toBe('Left');

    const empty = computeBoxAlignmentSnap(
      { minX: 0, minY: 0, maxX: 80, maxY: 40 },
      [],
      { threshold: 10 }
    );
    expect(empty.guides).toEqual([]);
  });

  it('renders SVG snap-guide lines and badges in CircuitCanvas during drag or ghost alignment', () => {
    const c1 = makeComp('c1', 'resistor', 'R1', 100, 200, 80, 40);
    const c2 = makeComp('c2', 'resistor', 'R2', 300, 200, 80, 40);
    const noop = () => {};

    const sampleGuides: AlignmentGuideLine[] = [
      {
        axis: 'horizontal',
        coord: 220,
        spanStart: 86,
        spanEnd: 394,
        kind: 'center-y',
        matchedCompIds: ['c1'],
      },
      {
        axis: 'vertical',
        coord: 300,
        spanStart: 100,
        spanEnd: 254,
        kind: 'left',
        matchedCompIds: ['c1'],
      },
    ];

    const dragHtml = renderToStaticMarkup(
      React.createElement(CircuitCanvas, {
        components: [c1, c2],
        connections: [],
        selectedCompId: 'c2',
        selectedConnId: null,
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
        initialAlignmentGuides: sampleGuides,
      })
    );

    expect(dragHtml).toContain('data-testid="canvas-snap-guides"');
    expect(dragHtml).toContain('data-testid="canvas-snap-guide-line"');
    expect(dragHtml).toContain('data-guide-axis="horizontal"');
    expect(dragHtml).toContain('data-guide-kind="center-y"');
    expect(dragHtml).toContain('Center Y');
    expect(dragHtml).toContain('data-guide-axis="vertical"');
    expect(dragHtml).toContain('data-guide-kind="left"');
    expect(dragHtml).toContain('Left');

    // Also verify ghost placement renders snap-guide lines automatically when aligned with existing parts
    const ghostHtml = renderToStaticMarkup(
      React.createElement(CircuitCanvas, {
        components: [c1],
        connections: [],
        selectedCompId: null,
        selectedConnId: null,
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
        externalDragSymbol: {
          symbolId: 'resistor',
          clientX: 300,
          clientY: 220,
          scenePoint: { x: 300, y: 220 },
        },
      })
    );

    expect(ghostHtml).toContain('data-testid="canvas-drag-ghost"');
    expect(ghostHtml).toContain('data-testid="canvas-snap-guides"');
    expect(ghostHtml).toContain('Center Y');
  });
});
