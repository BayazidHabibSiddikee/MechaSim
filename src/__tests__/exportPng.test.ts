import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { CircuitCanvas } from '../components/CircuitCanvas';
import { App } from '../App';
import {
  buildStandaloneSvgForExport,
  computeHighResScale,
  sanitizeExportFilename,
} from '../utils/exportPng';
import { CircuitComponent } from '../types/circuit';

function installMockWindow() {
  const store = new Map<string, string>();
  (globalThis as unknown as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => store.clear(),
    },
    addEventListener: () => {},
    removeEventListener: () => {},
  };
}

describe('CircuitCanvas Export to PNG & Header Integration', () => {
  afterEach(() => {
    delete (globalThis as unknown as { window?: unknown }).window;
  });

  it('sanitizes circuit names into safe PNG and SVG export filenames', () => {
    expect(sanitizeExportFilename('Electro-Hydraulic Bench #1')).toBe(
      'electro-hydraulic-bench-1.png'
    );
    expect(sanitizeExportFilename('   ', 'png')).toBe('circuit.png');
    expect(sanitizeExportFilename('Valve Manifold', 'svg')).toBe('valve-manifold.svg');
  });

  it('computes high-resolution PNG export scale clamped to maxDimension', () => {
    expect(computeHighResScale(1200, 800, 3, 4096)).toBe(3);
    expect(computeHighResScale(2048, 1024, 3, 4096)).toBe(2);
    expect(computeHighResScale(5000, 3000, 3, 4096)).toBe(1);
  });

  it('builds standalone SVG markup with explicit dimensions, viewBox, xmlns, and opaque background', () => {
    const raw = '<svg class="w-full h-full" width="100%" height="100%"><g><rect x="10" y="10" width="20" height="20"/></g></svg>';
    const standalone = buildStandaloneSvgForExport(raw, 1280, 720, '#F8FAFC');

    expect(standalone).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(standalone).toContain('width="1280" height="720" viewBox="0 0 1280 720"');
    expect(standalone).not.toContain('width="100%"');
    expect(standalone).toContain(
      '<rect data-export-bg="true" x="0" y="0" width="1280" height="720" fill="#F8FAFC"/>'
    );
  });

  it('renders the Export to PNG button in CircuitCanvas header with non-overlapping bulk action bar', () => {
    const components: CircuitComponent[] = [
      {
        id: 'c1',
        type: 'gear_pump',
        name: 'Pump 1',
        x: 100,
        y: 120,
        width: 80,
        height: 60,
        rotation: 0,
        properties: {},
      },
      {
        id: 'c2',
        type: 'reservoir',
        name: 'Tank 1',
        x: 240,
        y: 120,
        width: 72,
        height: 44,
        rotation: 0,
        properties: {},
      },
    ];
    const noop = () => {};

    const html = renderToStaticMarkup(
      React.createElement(CircuitCanvas, {
        components,
        connections: [],
        selectedCompId: 'c1',
        selectedCompIds: ['c1', 'c2'],
        selectedConnId: null,
        activeTool: 'select',
        activeSymbolId: null,
        simSnapshot: null,
        simRunning: false,
        zoom: 1,
        pan: { x: 0, y: 0 },
        circuitName: 'Starter Hydraulic',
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

    expect(html).toContain('data-testid="circuit-canvas-header"');
    expect(html).toContain('data-testid="export-png-btn"');
    expect(html).toContain('Export to PNG');
    expect(html).toContain('data-testid="bulk-selection-bar"');
    expect(html).toContain('top-14 lg:top-3');
  });

  it('renders App with MechaSim branding, motto, Electronics mode label, and CircuitCanvas Export to PNG button cleanly', () => {
    installMockWindow();
    const html = renderToStaticMarkup(React.createElement(App));

    expect(html).toContain('MechaSim');
    expect(html).toContain('From Simulation To Creation');
    expect(html).toContain('>Electronics</option>');
    expect(html).not.toContain('Electronics / Multisim');
    expect(html).not.toContain('Electronics &amp; Multisim');
    expect(html).toContain('Examples');
    expect(html).toContain('data-testid="circuit-canvas"');
    expect(html).toContain('data-testid="circuit-canvas-header"');
    expect(html).toContain('data-testid="export-png-btn"');
    expect(html).toContain('Export to PNG');
    expect(html).toContain('max-w-[160px] xl:max-w-[230px]');
  });
});
