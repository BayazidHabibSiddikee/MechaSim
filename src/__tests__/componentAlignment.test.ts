import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  alignComponentGroup,
  getComponentWorldBounds,
} from '../utils/marqueeSelection';
import {
  applyComponentTransforms,
  commitHistoryState,
  createHistoryState,
  rebuildConnections,
  redoHistoryState,
  undoHistoryState,
} from '../hooks/useHistoryManager';
import { CircuitCanvas } from '../components/CircuitCanvas';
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
  fromPort: string,
  toComp: string,
  toPort: string
): CircuitConnection => ({
  id,
  from_component: fromComp,
  from_port: fromPort,
  to_component: toComp,
  to_port: toPort,
  points: [],
});

describe('Multi-Component Schematic Alignment (Left, Center, Right, Top, Bottom)', () => {
  it('aligns multiple unrotated and rotated components across all 5 alignment axes', () => {
    // c1: world [100..180] x [120..160]
    // c2: width=100, height=40, rotation=90 -> center (300, 100) -> world [280..320] x [50..150]
    // c3: world [160..220] x [220..260]
    // groupBounds: minX=100, maxX=320 (centerX=210), minY=50, maxY=260
    const comps = [
      makeComp('c1', 'gear_pump', 100, 120, 80, 40, 0),
      makeComp('c2', 'valve_4_2', 250, 80, 100, 40, 90),
      makeComp('c3', 'reservoir', 160, 220, 60, 40, 0),
    ];

    // Left: every component world minX === 100
    const leftRes = alignComponentGroup(comps, 'left');
    expect(leftRes.movedCount).toBe(2); // c2 and c3 move; c1 already at minX=100
    const leftComps = applyComponentTransforms(comps, leftRes.nextTransforms);
    for (const c of leftComps) {
      expect(getComponentWorldBounds(c).minX).toBe(100);
    }

    // Right: every component world maxX === 320
    const rightRes = alignComponentGroup(comps, 'right');
    expect(rightRes.movedCount).toBe(2);
    const rightComps = applyComponentTransforms(comps, rightRes.nextTransforms);
    for (const c of rightComps) {
      expect(getComponentWorldBounds(c).maxX).toBe(320);
    }

    // Center: every component world horizontal center === 210
    const centerRes = alignComponentGroup(comps, 'center');
    expect(centerRes.movedCount).toBe(3);
    const centerComps = applyComponentTransforms(comps, centerRes.nextTransforms);
    for (const c of centerComps) {
      const b = getComponentWorldBounds(c);
      expect((b.minX + b.maxX) / 2).toBe(210);
    }

    // Top: every component world minY === 50
    const topRes = alignComponentGroup(comps, 'top');
    expect(topRes.movedCount).toBe(2);
    const topComps = applyComponentTransforms(comps, topRes.nextTransforms);
    for (const c of topComps) {
      expect(getComponentWorldBounds(c).minY).toBe(50);
    }

    // Bottom: every component world maxY === 260
    const bottomRes = alignComponentGroup(comps, 'bottom');
    expect(bottomRes.movedCount).toBe(2);
    const bottomComps = applyComponentTransforms(comps, bottomRes.nextTransforms);
    for (const c of bottomComps) {
      expect(getComponentWorldBounds(c).maxY).toBe(260);
    }
  });

  it('returns movedCount = 0 for single-component selections or already-aligned groups', () => {
    const single = [makeComp('c1', 'gear_pump', 100, 100)];
    expect(alignComponentGroup(single, 'left').movedCount).toBe(0);
    expect(alignComponentGroup([], 'top').movedCount).toBe(0);

    const alreadyAligned = [
      makeComp('c1', 'gear_pump', 100, 100, 80, 40),
      makeComp('c2', 'reservoir', 100, 220, 120, 40),
    ];
    expect(alignComponentGroup(alreadyAligned, 'left').movedCount).toBe(0);
  });

  it('rebuilds orthogonal wire routes and supports atomic undo/redo across alignments', () => {
    const comps = [
      makeComp('c1', 'gear_pump', 100, 100, 80, 40),
      makeComp('c2', 'tank', 260, 220, 80, 40),
    ];
    const conns = [makeConn('w1', 'c1', 'P', 'c2', 'T')];
    const initial = {
      components: comps,
      connections: rebuildConnections(comps, conns),
    };

    const alignRes = alignComponentGroup(initial.components, 'top');
    expect(alignRes.movedCount).toBe(1);
    const alignedComps = applyComponentTransforms(initial.components, alignRes.nextTransforms);
    const alignedConns = rebuildConnections(alignedComps, initial.connections);
    expect(alignedComps[1].y).toBe(100);
    expect(alignedConns[0].points.length).toBeGreaterThanOrEqual(2);

    let hist = createHistoryState(initial);
    hist = commitHistoryState(hist, { components: alignedComps, connections: alignedConns });
    expect(hist.present.components[1].y).toBe(100);

    hist = undoHistoryState(hist);
    expect(hist.present.components[1].y).toBe(220);

    hist = redoHistoryState(hist);
    expect(hist.present.components[1].y).toBe(100);
  });

  it('renders left, center, right, top, and bottom align buttons in CircuitCanvas only when 2+ components are selected', () => {
    const noop = () => {};
    const comps = [
      makeComp('c1', 'gear_pump', 100, 100),
      makeComp('c2', 'valve_4_2', 260, 180),
    ];
    const conns = [makeConn('w1', 'c1', 'P', 'c2', 'P')];

    const baseProps = {
      components: comps,
      connections: conns,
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
    };

    const twoCompsHtml = renderToStaticMarkup(
      React.createElement(CircuitCanvas, {
        ...baseProps,
        selectedCompId: 'c2',
        selectedCompIds: ['c1', 'c2'],
        selectedConnId: null,
        selectedConnIds: [],
      })
    );
    expect(twoCompsHtml).toContain('data-testid="bulk-selection-bar"');
    expect(twoCompsHtml).toContain('data-testid="bulk-align-toolbar"');
    expect(twoCompsHtml).toContain('data-testid="align-left-btn"');
    expect(twoCompsHtml).toContain('data-testid="align-center-btn"');
    expect(twoCompsHtml).toContain('data-testid="align-right-btn"');
    expect(twoCompsHtml).toContain('data-testid="align-top-btn"');
    expect(twoCompsHtml).toContain('data-testid="align-bottom-btn"');

    // 1 component + 1 wire shows bulk-selection-bar, but must NOT show component alignment toolbar
    const oneCompOneWireHtml = renderToStaticMarkup(
      React.createElement(CircuitCanvas, {
        ...baseProps,
        selectedCompId: 'c1',
        selectedCompIds: ['c1'],
        selectedConnId: 'w1',
        selectedConnIds: ['w1'],
      })
    );
    expect(oneCompOneWireHtml).toContain('data-testid="bulk-selection-bar"');
    expect(oneCompOneWireHtml).not.toContain('data-testid="bulk-align-toolbar"');
  });
});
