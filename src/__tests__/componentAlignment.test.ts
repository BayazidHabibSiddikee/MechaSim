import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  alignSelectedComponents,
  normalizeAlignmentAxis,
} from '../utils/componentAlignment';
import { getComponentWorldBounds } from '../utils/marqueeSelection';
import {
  commitHistoryState,
  createHistoryState,
  rebuildConnections,
  redoHistoryState,
  undoHistoryState,
} from '../hooks/useHistory';
import { CircuitCanvas } from '../components/CircuitCanvas';
import { CircuitComponent, CircuitConnection } from '../types/circuit';

function makeComp(
  id: string,
  name: string,
  x: number,
  y: number,
  width = 80,
  height = 60,
  rotation = 0
): CircuitComponent {
  return {
    id,
    type: 'resistor',
    name,
    x,
    y,
    width,
    height,
    rotation,
    properties: {},
  };
}

describe('Component Alignment Helper & CircuitCanvas Controls', () => {
  it('aligns selected components along a common horizontal axis (top, center/horizontal, bottom) without moving unselected parts', () => {
    const c1 = makeComp('c1', 'R1', 100, 100, 80, 40); // bounds y: [100, 140], cy=120
    const c2 = makeComp('c2', 'R2', 260, 220, 80, 60); // bounds y: [220, 280], cy=250
    const c3 = makeComp('c3', 'R3', 420, 160, 80, 80); // bounds y: [160, 240], cy=200
    const untouched = makeComp('c4', 'R4', 600, 400, 80, 60);
    const all = [c1, c2, c3, untouched];

    // Common horizontal axis (center-y): union minY=100, maxY=280 -> midY=190
    expect(normalizeAlignmentAxis('horizontal')).toBe('center-y');
    const hCenter = alignSelectedComponents(all, ['c1', 'c2', 'c3'], 'horizontal');
    expect(hCenter.targetAxisValue).toBe(190);
    expect(hCenter.movedCount).toBe(3);
    expect(hCenter.historyLabel).toBe('Align 3 components horizontally');
    for (const id of ['c1', 'c2', 'c3']) {
      const comp = hCenter.components.find((c) => c.id === id)!;
      const b = getComponentWorldBounds(comp);
      expect((b.minY + b.maxY) / 2).toBe(190);
    }
    // X positions preserved and unselected untouched by reference
    expect(hCenter.components[0].x).toBe(100);
    expect(hCenter.components[1].x).toBe(260);
    expect(hCenter.components[2].x).toBe(420);
    expect(hCenter.components[3]).toBe(untouched);

    // Top edge alignment -> minY = 100
    const hTop = alignSelectedComponents(all, ['c1', 'c2', 'c3'], 'top');
    expect(hTop.targetAxisValue).toBe(100);
    expect(hTop.movedCount).toBe(2);
    for (const id of ['c1', 'c2', 'c3']) {
      const b = getComponentWorldBounds(hTop.components.find((c) => c.id === id)!);
      expect(b.minY).toBe(100);
    }

    // Bottom edge alignment -> maxY = 280
    const hBottom = alignSelectedComponents(all, ['c1', 'c2', 'c3'], 'bottom');
    expect(hBottom.targetAxisValue).toBe(280);
    expect(hBottom.movedCount).toBe(2);
    for (const id of ['c1', 'c2', 'c3']) {
      const b = getComponentWorldBounds(hBottom.components.find((c) => c.id === id)!);
      expect(b.maxY).toBe(280);
    }
  });

  it('aligns selected components along a common vertical axis (left, center/vertical, right)', () => {
    const c1 = makeComp('c1', 'V1', 80, 100, 60, 40);  // bounds x: [80, 140]
    const c2 = makeComp('c2', 'V2', 200, 220, 100, 40); // bounds x: [200, 300]
    const c3 = makeComp('c3', 'V3', 140, 340, 80, 40);  // bounds x: [140, 220]
    const all = [c1, c2, c3];

    // Common vertical axis (center-x): union minX=80, maxX=300 -> midX=190
    expect(normalizeAlignmentAxis('vertical')).toBe('center-x');
    const vCenter = alignSelectedComponents(all, ['c1', 'c2', 'c3'], 'vertical');
    expect(vCenter.targetAxisValue).toBe(190);
    expect(vCenter.movedCount).toBe(3);
    expect(vCenter.historyLabel).toBe('Align 3 components vertically');
    for (const comp of vCenter.components) {
      const b = getComponentWorldBounds(comp);
      expect((b.minX + b.maxX) / 2).toBe(190);
    }
    // Y positions preserved
    expect(vCenter.components.map((c) => c.y)).toEqual([100, 220, 340]);

    // Left edge alignment -> minX = 80
    const vLeft = alignSelectedComponents(all, ['c1', 'c2', 'c3'], 'left');
    expect(vLeft.targetAxisValue).toBe(80);
    for (const comp of vLeft.components) {
      expect(getComponentWorldBounds(comp).minX).toBe(80);
    }

    // Right edge alignment -> maxX = 300
    const vRight = alignSelectedComponents(all, ['c1', 'c2', 'c3'], 'right');
    expect(vRight.targetAxisValue).toBe(300);
    for (const comp of vRight.components) {
      expect(getComponentWorldBounds(comp).maxX).toBe(300);
    }
  });

  it('accurately aligns 90-degree rotated components by their world bounding box edges', () => {
    // Unrotated 100x40 at (100, 100) -> world bounds x:[100, 200], y:[100, 140]
    const flat = makeComp('c1', 'Flat', 100, 100, 100, 40, 0);
    // 90° rotated 100x40 at (240, 200) -> center (290, 220), world bounds x:[270, 310], y:[170, 270]
    const rotated = makeComp('c2', 'Rotated', 240, 200, 100, 40, 90);

    const alignedTop = alignSelectedComponents([flat, rotated], ['c1', 'c2'], 'top');
    const bFlat = getComponentWorldBounds(alignedTop.components[0]);
    const bRot = getComponentWorldBounds(alignedTop.components[1]);
    expect(bFlat.minY).toBe(100);
    expect(bRot.minY).toBe(100);

    const alignedLeft = alignSelectedComponents([flat, rotated], ['c1', 'c2'], 'left');
    expect(getComponentWorldBounds(alignedLeft.components[0]).minX).toBe(100);
    expect(getComponentWorldBounds(alignedLeft.components[1]).minX).toBe(100);
  });

  it('supports optional grid snapping and safe no-ops for <2 components or already-aligned sets', () => {
    const c1 = makeComp('c1', 'A', 105, 105, 40, 40); // bounds y:[105, 145]
    const c2 = makeComp('c2', 'B', 225, 165, 40, 40); // bounds y:[165, 205] -> raw midY=155

    // With 20px grid snap, raw midY 155 snaps to 160
    const snapped = alignSelectedComponents([c1, c2], ['c1', 'c2'], 'horizontal', {
      gridSize: 20,
      snapToGrid: true,
    });
    expect(snapped.targetAxisValue).toBe(160);
    expect((getComponentWorldBounds(snapped.components[0]).minY + getComponentWorldBounds(snapped.components[0]).maxY) / 2).toBe(160);
    expect((getComponentWorldBounds(snapped.components[1]).minY + getComponentWorldBounds(snapped.components[1]).maxY) / 2).toBe(160);

    // Single selection is a no-op returning the original array reference
    const single = alignSelectedComponents([c1, c2], ['c1'], 'left');
    expect(single.movedCount).toBe(0);
    expect(single.components).toEqual([c1, c2]);
    expect(single.targetAxisValue).toBeNull();

    // Already aligned selection is a no-op
    const alreadyAligned = alignSelectedComponents(snapped.components, ['c1', 'c2'], 'horizontal', {
      gridSize: 20,
      snapToGrid: true,
    });
    expect(alreadyAligned.movedCount).toBe(0);
    expect(alreadyAligned.components).toBe(snapped.components);
  });

  it('preserves undo/redo continuity and reroutes connected wires after alignment', () => {
    const c1: CircuitComponent = {
      id: 'c1',
      type: 'dc_supply',
      name: 'DC 1',
      x: 100,
      y: 100,
      width: 80,
      height: 60,
      rotation: 0,
      properties: {},
    };
    const c2: CircuitComponent = {
      id: 'c2',
      type: 'resistor',
      name: 'R 1',
      x: 300,
      y: 260,
      width: 80,
      height: 40,
      rotation: 0,
      properties: {},
    };
    const w1: CircuitConnection = {
      id: 'w1',
      from_component: 'c1',
      from_port: '+',
      to_component: 'c2',
      to_port: '1',
      points: [
        { x: 180, y: 120 },
        { x: 300, y: 280 },
      ],
    };

    let hist = createHistoryState({ components: [c1, c2], connections: [w1] });
    const res = alignSelectedComponents(hist.present.components, ['c1', 'c2'], 'horizontal');
    const rerouted = rebuildConnections(res.components, hist.present.connections, 20);
    hist = commitHistoryState(
      hist,
      { components: res.components, connections: rerouted },
      undefined,
      res.historyLabel
    );

    expect(hist.presentMeta?.label).toBe('Align 2 components horizontally');
    const b1 = getComponentWorldBounds(hist.present.components[0]);
    const b2 = getComponentWorldBounds(hist.present.components[1]);
    expect((b1.minY + b1.maxY) / 2).toBe((b2.minY + b2.maxY) / 2);

    // Undo restores original positions cleanly
    hist = undoHistoryState(hist);
    expect(hist.present.components[0].y).toBe(100);
    expect(hist.present.components[1].y).toBe(260);

    // Redo reapplies alignment cleanly
    hist = redoHistoryState(hist);
    expect(hist.present.components[0].y).not.toBe(100);
  });

  it('renders alignment controls in CircuitCanvas bulk selection bar only when 2+ components are selected', () => {
    const c1 = makeComp('c1', 'R1', 100, 100);
    const c2 = makeComp('c2', 'R2', 260, 220);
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
      onAlignComps: noop,
    };

    const multiHtml = renderToStaticMarkup(
      React.createElement(CircuitCanvas, {
        ...baseProps,
        selectedCompId: 'c1',
        selectedCompIds: ['c1', 'c2'],
      })
    );
    expect(multiHtml).toContain('data-testid="bulk-align-controls"');
    expect(multiHtml).toContain('data-testid="bulk-align-left"');
    expect(multiHtml).toContain('data-testid="bulk-align-vertical"');
    expect(multiHtml).toContain('data-testid="bulk-align-right"');
    expect(multiHtml).toContain('data-testid="bulk-align-top"');
    expect(multiHtml).toContain('data-testid="bulk-align-horizontal"');
    expect(multiHtml).toContain('data-testid="bulk-align-bottom"');

    const singleHtml = renderToStaticMarkup(
      React.createElement(CircuitCanvas, {
        ...baseProps,
        selectedCompId: 'c1',
        selectedCompIds: ['c1'],
      })
    );
    expect(singleHtml).not.toContain('data-testid="bulk-align-controls"');
  });
});
