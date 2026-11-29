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
  });
});

