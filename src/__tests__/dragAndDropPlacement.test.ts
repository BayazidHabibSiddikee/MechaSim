import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SymbolLibraryPanel } from '../components/SymbolLibraryPanel';
import { CircuitCanvas } from '../components/CircuitCanvas';
import { App } from '../App';

import { HelpModal } from '../components/HelpModal';
import { computeViewportCenterScene } from '../hooks/useViewport';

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
    expect(appHtml).toContain('data-testid="header-fit-view-btn"');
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

  it('computes viewport center scene coordinates accurately across pan/zoom and exposes double-click quick-add hints', () => {
    expect(computeViewportCenterScene({ width: 1000, height: 600 }, { x: 40, y: 20 }, 1)).toEqual({
      x: 460,
      y: 280,
    });
    expect(computeViewportCenterScene({ width: 1000, height: 600 }, { x: 100, y: 100 }, 2)).toEqual({
      x: 200,
      y: 100,
    });
    expect(computeViewportCenterScene(null, { x: 0, y: 0 }, 0)).toEqual({
      x: 400,
      y: 300,
    });

    const quickAddHtml = renderToStaticMarkup(
      React.createElement(SymbolLibraryPanel, {
        activeTool: 'select',
        onSelectTool: () => {},
        activeSymbolId: 'gear_pump',
        onSelectSymbol: () => {},
        onQuickAddSymbol: () => {},
        onStartSymbolDrag: () => {},
        activeDomain: 'hydraulic',
      })
    );
    expect(quickAddHtml).toContain('Drag to canvas or double-click');
    expect(quickAddHtml).toContain('double-click to quick-add');

    const helpHtml = renderToStaticMarkup(
      React.createElement(HelpModal, { open: true, onClose: () => {} })
    );
    expect(helpHtml).toContain('Double-Click Library Part');
  });
});

