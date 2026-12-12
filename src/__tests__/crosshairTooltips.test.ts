import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  RechartsCrosshairCursor,
  renderRechartsCoordinateTooltip,
} from '../components/RechartsCrosshair';
import { findNearestWaveformSampleIndex } from '../components/WaveformProbeWindow';

describe('Interactive Crosshair Cursors & Coordinate Tooltips', () => {
  it('snaps to nearest sample index accurately in both linear and log10 frequency scales', () => {
    const linX = [0, 1, 2, 3, 4];
    expect(findNearestWaveformSampleIndex(linX, 64, 64, 582, false)).toBe(0);
    expect(findNearestWaveformSampleIndex(linX, 64 + 582 * 0.5, 64, 582, false)).toBe(2);
    expect(findNearestWaveformSampleIndex(linX, 64 + 582, 64, 582, false)).toBe(4);

    // Log decade sweep: 10, 100, 1000, 10000 Hz -> mid-plot (50%) maps to 10^2.5 = 316.2 Hz -> idx 1 or 2,
    // while 33.3% maps directly to 100 Hz (index 1)
    const logX = [10, 100, 1000, 10000];
    expect(findNearestWaveformSampleIndex(logX, 64 + 582 * (1 / 3), 64, 582, true)).toBe(1);
    expect(findNearestWaveformSampleIndex(logX, 64 + 582 * (2 / 3), 64, 582, true)).toBe(2);
  });

  it('renders RechartsCrosshairCursor with vertical+horizontal lines, reticle, and axis readout badge', () => {
    const svgHtml = renderToStaticMarkup(
      React.createElement(
        'svg',
        null,
        React.createElement(RechartsCrosshairCursor, {
          points: [
            { x: 180, y: 40 },
            { x: 180, y: 200 },
          ],
          left: 48,
          top: 10,
          width: 400,
          height: 180,
          pointer: { y: 100, width: 460 },
          yDomain: [0, 100],
          yUnit: '%',
          accentColor: '#38bdf8',
        })
      )
    );
    expect(svgHtml).toContain('data-testid="recharts-crosshair-cursor"');
    expect(svgHtml).toContain('<line');
    expect(svgHtml).toContain('<circle');
    // At y=100 in [10, 190], fraction = 1 - 90/180 = 0.5 => 50.0%
    expect(svgHtml).toContain('50.0%');
  });

  it('renders RechartsCrosshairCursor cleanly for BarChart mode', () => {
    const barCursorHtml = renderToStaticMarkup(
      React.createElement(
        'svg',
        null,
        React.createElement(RechartsCrosshairCursor, {
          x: 120,
          y: 10,
          left: 40,
          top: 10,
          width: 24,
          height: 160,
          pointer: { y: 90, width: 420 },
          accentColor: '#fbbf24',
          isBarChart: true,
        })
      )
    );
    expect(barCursorHtml).toContain('data-testid="recharts-crosshair-cursor"');
    expect(barCursorHtml).toContain('x1="132"');
    expect(barCursorHtml).toContain('y1="90"');
  });

  it('renders custom Recharts coordinate tooltip card with exact X and Y values when active', () => {
    const Content = renderRechartsCoordinateTooltip({
      formatLabel: (v) => `t = ${Number(v).toFixed(3)} s`,
      formatEntry: (val, name) => ({
        labelText: String(name) === 'pressure' ? 'Port A Pressure' : 'Flow Rate',
        valueText: `${Number(val).toFixed(2)} ${String(name) === 'pressure' ? 'bar' : 'L/min'}`,
      }),
    });

    // Inactive -> null
    const inactiveHtml = renderToStaticMarkup(
      Content({
        active: false,
        payload: [],
        label: 0,
        coordinate: undefined,
        accessibilityLayer: false,
        activeIndex: undefined,
      } as never) as React.ReactElement
    );
    expect(inactiveHtml).toBe('');

    const activeHtml = renderToStaticMarkup(
      Content({
        active: true,
        label: 1.25,
        coordinate: { x: 100, y: 50 },
        accessibilityLayer: false,
        activeIndex: 5,
        payload: [
          {
            dataKey: 'pressure',
            name: 'pressure',
            value: 42.187,
            color: '#0EA5E9',
            graphicalItemId: 'g1',
          },
          {
            dataKey: 'flow',
            name: 'flow',
            value: 12.405,
            color: '#10B981',
            graphicalItemId: 'g2',
          },
        ],
      } as never) as React.ReactElement
    );

    expect(activeHtml).toContain('data-testid="recharts-crosshair-tooltip"');
    expect(activeHtml).toContain('t = 1.250 s');
    expect(activeHtml).toContain('Port A Pressure');
    expect(activeHtml).toContain('42.19 bar');
    expect(activeHtml).toContain('Flow Rate');
    expect(activeHtml).toContain('12.40 L/min');
  });
});
