import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CircuitCanvas } from '../components/CircuitCanvas';
import {
  CircuitComponent,
  CircuitConnection,
  SimulationSnapshot,
} from '../types/circuit';
import {
  collectPinTelemetryBadges,
  formatPinPressure,
  formatPinVoltage,
  getPortWorldSide,
} from '../utils/pinTelemetryOverlay';

function makeComp(
  id: string,
  type: string,
  x: number,
  y: number,
  width = 80,
  height = 60,
  rotation = 0
): CircuitComponent {
  return {
    id,
    type,
    name: id.toUpperCase(),
    x,
    y,
    width,
    height,
    rotation,
    properties: {},
  };
}

describe('Real-Time Pin Voltage & Pressure Telemetry Overlay', () => {
  it('formats electrical voltage and fluid pressure values concisely and rotates port sides cleanly', () => {
    expect(formatPinVoltage(0)).toBe('0.0V');
    expect(formatPinVoltage(0.02)).toBe('0.0V');
    expect(formatPinVoltage(3.3)).toBe('3.30V');
    expect(formatPinVoltage(24)).toBe('24.0V');
    expect(formatPinVoltage(230)).toBe('230V');
    expect(formatPinVoltage(-5)).toBe('-5.00V');

    expect(formatPinPressure(0)).toBe('0.0 bar');
    expect(formatPinPressure(6.4)).toBe('6.4 bar');
    expect(formatPinPressure(150)).toBe('150 bar');

    expect(getPortWorldSide('top', 0)).toBe('top');
    expect(getPortWorldSide('top', 90)).toBe('right');
    expect(getPortWorldSide('right', 180)).toBe('left');
    expect(getPortWorldSide('left', 270)).toBe('bottom');
  });

  it('collects pin voltage and pressure badges from simSnapshot including wire fallback and dense-board filtering', () => {
    const comps: CircuitComponent[] = [
      makeComp('psu', 'dc_supply', 100, 100, 80, 60),
      makeComp('pump', 'gear_pump', 300, 100, 80, 60),
      makeComp('mcu', 'mcu_arduino', 520, 100, 130, 170),
    ];
    const conns: CircuitConnection[] = [
      {
        id: 'w_mcu_d2',
        from_component: 'psu',
        from_port: '+',
        to_component: 'mcu',
        to_port: 'D2',
        points: [
          { x: 180, y: 120 },
          { x: 520, y: 120 },
        ],
      },
    ];
    const snapshot: SimulationSnapshot = {
      time: 1.2,
      componentStates: {
        psu: {
          portPressures: {},
          portVoltages: { '+': 24, '-': 0 },
        },
        pump: {
          portPressures: { P: 62.5, T: 0 },
        },
        mcu: {
          portPressures: {},
          portVoltages: { '5V': 5.0, D2: 0, D3: 0, D4: 0, D13: 5.0 },
        },
      },
      connectionStates: {
        w_mcu_d2: {
          domain: 'electrical',
          pressureBar: 0,
          flowing: false,
          voltage: 24,
          currentA: 0.01,
          energized: true,
        },
      },
    };

    const badges = collectPinTelemetryBadges(comps, conns, snapshot);

    const psuPlus = badges.find((b) => b.compId === 'psu' && b.portLabel === '+')!;
    expect(psuPlus).toBeDefined();
    expect(psuPlus.kind).toBe('voltage');
    expect(psuPlus.text).toBe('24.0V');
    expect(psuPlus.active).toBe(true);

    const psuMinus = badges.find((b) => b.compId === 'psu' && b.portLabel === '-')!;
    expect(psuMinus.text).toBe('0.0V');
    expect(psuMinus.active).toBe(false);

    const pumpP = badges.find((b) => b.compId === 'pump' && b.portLabel === 'P')!;
    expect(pumpP).toBeDefined();
    expect(pumpP.kind).toBe('pressure');
    expect(pumpP.text).toBe('62.5 bar');
    expect(pumpP.active).toBe(true);

    // High-density MCU shows active pins (5V, D13) and wired pins (D2), skipping unwired 0V pins (D3, D4)
    const mcuLabels = badges.filter((b) => b.compId === 'mcu').map((b) => b.portLabel);
    expect(mcuLabels).toContain('5V');
    expect(mcuLabels).toContain('D13');
    expect(mcuLabels).toContain('D2');
    expect(mcuLabels).not.toContain('D3');
    expect(mcuLabels).not.toContain('D4');
  });

  it('renders live pin telemetry overlay in CircuitCanvas only while simulation is running and telemetry is enabled', () => {
    const comps = [
      makeComp('psu', 'dc_supply', 100, 100, 80, 60),
      makeComp('pump', 'gear_pump', 300, 100, 80, 60),
    ];
    const snapshot: SimulationSnapshot = {
      time: 0.5,
      componentStates: {
        psu: { portPressures: {}, portVoltages: { '+': 12.0, '-': 0 } },
        pump: { portPressures: { P: 60.0, T: 0 } },
      },
      connectionStates: {},
    };
    const noop = () => {};

    const renderWith = (simRunning: boolean, showPinTelemetry: boolean) =>
      renderToStaticMarkup(
        React.createElement(CircuitCanvas, {
          components: comps,
          connections: [],
          selectedCompId: null,
          selectedConnId: null,
          activeTool: 'select',
          activeSymbolId: null,
          simSnapshot: snapshot,
          simRunning,
          showPinTelemetry,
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
          onTogglePinTelemetry: noop,
        })
      );

    // Stopped -> overlay hidden, toggle button present
    const stoppedHtml = renderWith(false, true);
    expect(stoppedHtml).toContain('data-testid="toggle-pin-telemetry-btn"');
    expect(stoppedHtml).not.toContain('data-testid="pin-telemetry-overlay"');

    // Running & enabled -> voltage and pressure badges rendered beside pins
    const runningHtml = renderWith(true, true);
    expect(runningHtml).toContain('data-testid="pin-telemetry-overlay"');
    expect(runningHtml).toContain('data-testid="pin-telemetry-psu-+"');
    expect(runningHtml).toContain('12.0V');
    expect(runningHtml).toContain('data-testid="pin-telemetry-pump-P"');
    expect(runningHtml).toContain('60.0 bar');

    // Running but toggled off -> overlay suppressed
    const disabledHtml = renderWith(true, false);
    expect(disabledHtml).not.toContain('data-testid="pin-telemetry-overlay"');
  });
});
