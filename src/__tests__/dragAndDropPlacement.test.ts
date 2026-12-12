import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SymbolLibraryPanel } from '../components/SymbolLibraryPanel';
import { CircuitCanvas } from '../components/CircuitCanvas';
import { App } from '../App';

import { HelpModal } from '../components/HelpModal';

describe('Drag-and-Drop Symbol Placement & Canvas Rotation', () => {
  it('renders SymbolLibraryPanel cards with pointer drag affordances and without click-to-place hint', () => {
    const html = renderToStaticMarkup(
      React.createElement(SymbolLibraryPanel, {
        activeTool: 'select',
        onSelectTool: () => {},
        activeSymbolId: 'gear_pump',
        onSelectSymbol: () => {},
        onStartSymbolDrag: () => {},
        draggingSymbolId: 'gear_pump',
        activeDomain: 'hydraulic',
      })
    );

    expect(html).toContain('data-symbol-id="gear_pump"');
    expect(html).toContain('Drag to canvas');
    expect(html).toContain('Drag onto canvas to place');
    expect(html).not.toContain('draggable="true"');
  });

  it('renders CircuitCanvas drop target, multi-select rotate bar, and App shell cleanly via SSR', () => {
    const svgRef = React.createRef<SVGSVGElement>();
    const sampleComps = [
      {
        id: 'c1',
        type: 'gear_pump',
        name: 'Pump 1',
        x: 100,
        y: 100,
        width: 80,
        height: 60,
        rotation: 0,
        properties: {},
      },
      {
        id: 'c2',
        type: 'tank',
        name: 'Tank 1',
        x: 240,
        y: 100,
        width: 80,
        height: 60,
        rotation: 90,
        properties: {},
      },
    ];
    const canvasHtml = renderToStaticMarkup(
      React.createElement(CircuitCanvas, {
        components: sampleComps,
        connections: [],
        selectedCompId: 'c2',
        selectedCompIds: ['c1', 'c2'],
        selectedConnId: null,
        activeTool: 'select',
        activeSymbolId: 'gear_pump',
        simSnapshot: null,
        simRunning: false,
        zoom: 1,
        pan: { x: 0, y: 0 },
        svgRef,
        onZoomChange: () => {},
        onPanChange: () => {},
        onCursorMove: () => {},
        onSelectComp: () => {},
        onSelectConn: () => {},
        onPlaceSymbol: () => {},
        onMoveCompLive: () => {},
        onCommitMove: () => {},
        onResizeCompLive: () => {},
        onCommitResize: () => {},
        onCreateWire: () => {},
        onDeleteComp: () => {},
        onDeleteConn: () => {},
        onRotateComp: () => {},
        onRotateComps: () => {},
        onToggleActuation: () => {},
      })
    );

    expect(canvasHtml).toContain('data-testid="circuit-canvas"');
    expect(canvasHtml).toContain('2 parts');
    expect(canvasHtml).toContain('Rotate 90°');

    const helpHtml = renderToStaticMarkup(
      React.createElement(HelpModal, { open: true, onClose: () => {} })
    );
    expect(helpHtml).toContain('Right-Click Part');
    expect(helpHtml).toContain('R / Shift + R');

    const appHtml = renderToStaticMarkup(React.createElement(App));
    expect(appHtml).toContain('data-testid="circuit-canvas"');
    expect(appHtml).toContain('Drag to canvas');
    expect(appHtml).toContain('data-testid="symbol-library-search"');
    expect(appHtml).toContain('Search by name or type...');
    expect(appHtml).not.toContain('data-testid="header-fit-view-btn"');
    expect(appHtml).toContain('data-testid="canvas-fit-view-btn"');
    expect(appHtml).toContain('data-testid="header-more-menu-btn"');
    expect(appHtml).toContain('data-testid="status-bar-clock"');
    expect(appHtml).toMatch(/data-testid="status-bar-clock"[^>]*>\d{2}:\d{2}:\d{2}<\/time>/);
  });

  it('renders unified search bar, starred favorites filter, and concise tool hint in SymbolLibraryPanel', () => {
    const html = renderToStaticMarkup(
      React.createElement(SymbolLibraryPanel, {
        activeTool: 'wire',
        onSelectTool: () => {},
        activeSymbolId: 'gear_pump',
        onSelectSymbol: () => {},
        onStartSymbolDrag: () => {},
        draggingSymbolId: null,
        activeDomain: 'hydraulic',
        favoriteSymbolIds: ['gear_pump'],
      })
    );

    expect(html).toContain('data-testid="symbol-library-search"');
    expect(html).toContain('Search by name or type...');
    expect(html).toContain('data-testid="favorites-filter-btn"');
    expect(html).toContain('data-favorite-btn="gear_pump"');
    expect(html).toContain('Click two ports to route a wire');
  });

  it('snaps ghost placement to the nearest grid intersection without double-snapping drift and computes alignment guides', async () => {
    const { computePlacementSnap, normalizePlacementRotation } = await import(
      '../utils/placementSnap'
    );
    const { snapCoord } = await import('../utils/wireRouter');

    // Half-grid width (w=60, h=40 -> half=30, 20) at gridSize=20 previously drifted under double snapping.
    const snapRes = computePlacementSnap({
      cursor: { x: 133, y: 121 },
      symbolType: 'resistor',
      width: 60,
      height: 40,
      gridSize: 20,
      snapToGrid: true,
      rotation: 0,
    });
    // Raw top-left is (103, 101) -> snaps cleanly to (100, 100)
    expect(snapRes.x).toBe(100);
    expect(snapRes.y).toBe(100);
    expect(snapRes.anchorGridPoint).toEqual({ x: 100, y: 100 });
    expect(snapRes.isGridSnapped).toBe(true);
    // Exact 1:1 parity with placeSymbol's snapCoord(pt.x - w/2, gridSize, true)
    expect(snapCoord(snapRes.dropCenter.x - 60 / 2, 20, true)).toBe(snapRes.x);
    expect(snapCoord(snapRes.dropCenter.y - 40 / 2, 20, true)).toBe(snapRes.y);

    // Rotation swaps visual bounding box dimensions (90° -> 40x60)
    expect(normalizePlacementRotation(-90)).toBe(270);
    const rotRes = computePlacementSnap({
      cursor: { x: 130, y: 120 },
      symbolType: 'resistor',
      width: 60,
      height: 40,
      gridSize: 20,
      snapToGrid: true,
      rotation: 90,
    });
    expect(rotRes.rotation).toBe(90);
    expect(rotRes.bounds.visualW).toBe(40);
    expect(rotRes.bounds.visualH).toBe(60);

    // Alignment guides & overlap detection against an existing resistor at (100, 100)
    const neighbor = {
      id: 'r1',
      type: 'resistor',
      name: 'R1',
      x: 100,
      y: 100,
      width: 60,
      height: 40,
      rotation: 0,
      properties: {},
    };
    // Place another resistor horizontally aligned to the right at (240, 100) -> cursor (270, 120)
    const alignedRes = computePlacementSnap({
      cursor: { x: 270, y: 120 },
      symbolType: 'resistor',
      width: 60,
      height: 40,
      gridSize: 20,
      snapToGrid: true,
      components: [neighbor],
    });
    expect(alignedRes.overlapsExisting).toBe(false);
    expect(
      alignedRes.alignmentGuides.some(
        (g) => g.orientation === 'horizontal' && g.kind === 'port'
      )
    ).toBe(true);

    // Placing directly over r1 flags overlapsExisting
    const overlapRes = computePlacementSnap({
      cursor: { x: 132, y: 122 },
      symbolType: 'resistor',
      width: 60,
      height: 40,
      gridSize: 20,
      snapToGrid: true,
      components: [neighbor],
    });
    expect(overlapRes.overlapsExisting).toBe(true);
    expect(overlapRes.overlappingCompIds).toContain('r1');
  });

  it('renders faint ghost icon, grid-intersection snap reticle, alignment guides, and coordinate HUD during drag', () => {
    const svgRef = React.createRef<SVGSVGElement>();
    const existing = [
      {
        id: 'r1',
        type: 'resistor',
        name: 'R1',
        x: 100,
        y: 100,
        width: 60,
        height: 40,
        rotation: 0,
        properties: {},
      },
    ];
    const html = renderToStaticMarkup(
      React.createElement(CircuitCanvas, {
        components: existing,
        connections: [],
        selectedCompId: null,
        selectedConnId: null,
        activeTool: 'select',
        activeSymbolId: 'resistor',
        simSnapshot: null,
        simRunning: false,
        zoom: 1,
        pan: { x: 0, y: 0 },
        gridSize: 20,
        snapToGrid: true,
        svgRef,
        onZoomChange: () => {},
        onPanChange: () => {},
        onCursorMove: () => {},
        onSelectComp: () => {},
        onSelectConn: () => {},
        onPlaceSymbol: () => {},
        onMoveCompLive: () => {},
        onCommitMove: () => {},
        onResizeCompLive: () => {},
        onCommitResize: () => {},
        onCreateWire: () => {},
        onDeleteComp: () => {},
        onDeleteConn: () => {},
        onToggleActuation: () => {},
        externalDragSymbol: {
          symbolId: 'resistor',
          clientX: 274,
          clientY: 123,
          sceneX: 274,
          sceneY: 123,
          rotation: 0,
        },
      })
    );

    expect(html).toContain('data-testid="ghost-placement-preview"');
    expect(html).toContain('data-snap-x="240"');
    expect(html).toContain('data-snap-y="100"');
    expect(html).toContain('data-testid="ghost-grid-snap-reticle"');
    expect(html).toContain('data-testid="ghost-alignment-guides"');
    expect(html).toContain('data-testid="ghost-snap-hud"');
    expect(html).toContain('240, 100');
    expect(html).toContain('R to rotate');
  });
});


