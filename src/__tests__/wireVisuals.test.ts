import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CircuitCanvas } from '../components/CircuitCanvas';
import { CircuitComponent, CircuitConnection, SimulationSnapshot } from '../types/circuit';
import {
  SIGNAL_TRACE_PATH_COLOR,
  SIGNAL_TRACE_SEED_COLOR,
  computeConnectedPortSignalNodes,
  computeConnectionVisualProfile,
  computeContinuousSignalTrace,
  computePolylineFlowMarkers,
  getPolylineMidpoint,
  interpolateHexColor,
} from '../utils/wireVisuals';

describe('wireVisuals', () => {
  it('interpolates #RRGGBB hex colors cleanly and clamps out-of-range ratios', () => {
    expect(interpolateHexColor('#000000', '#ffffff', 0)).toBe('#000000');
    expect(interpolateHexColor('#000000', '#ffffff', 1)).toBe('#ffffff');
    expect(interpolateHexColor('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(interpolateHexColor('#102030', '#405060', -0.5)).toBe('#102030');
    expect(interpolateHexColor('#102030', '#405060', 1.8)).toBe('#405060');
  });

  it('computes exact geometric midpoints along orthogonal polylines', () => {
    expect(getPolylineMidpoint([])).toBeNull();
    expect(getPolylineMidpoint([{ x: 10, y: 20 }])).toEqual({ x: 10, y: 20 });
    expect(
      getPolylineMidpoint([
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
      ])
    ).toEqual({ x: 100, y: 0 });
    expect(
      getPolylineMidpoint([
        { x: 0, y: 0 },
        { x: 40, y: 0 },
        { x: 40, y: 120 },
      ])
    ).toEqual({ x: 40, y: 40 });
  });

  it('returns calm idle styling when connection state is absent', () => {
    const idle = computeConnectionVisualProfile(undefined);
    expect(idle.category).toBe('idle');
    expect(idle.stateKey).toBe('idle');
    expect(idle.baseStroke).toBe('#334155');
    expect(idle.shouldAnimateFlow).toBe(false);
    expect(idle.shouldPulseAura).toBe(false);
    expect(idle.telemetryText).toBeNull();
    expect(idle.currentBadgeText).toBeNull();

    const selectedIdle = computeConnectionVisualProfile(undefined, { selected: true });
    expect(selectedIdle.baseStroke).toBe('#0284C7');
    expect(selectedIdle.strokeWidth).toBeGreaterThan(idle.strokeWidth);
  });

  it('scales hydraulic wire color, pulse speed, and flow speed with pressure and L/min', () => {
    const lowP = computeConnectionVisualProfile(
      { domain: 'fluid', energized: true, flowing: true, pressureBar: 16, flowLpm: 5 },
      { simMode: 'hydraulic' }
    );
    const highP = computeConnectionVisualProfile(
      { domain: 'fluid', energized: true, flowing: true, pressureBar: 145, flowLpm: 36 },
      { simMode: 'hydraulic' }
    );

    expect(lowP.category).toBe('fluid_pressurized');
    expect(highP.category).toBe('fluid_pressurized');
    expect(lowP.baseStroke).not.toBe(highP.baseStroke);
    expect(highP.intensity).toBeGreaterThan(lowP.intensity);
    expect(highP.strokeWidth).toBeGreaterThan(lowP.strokeWidth);
    expect(highP.pulseDurationSec).toBeLessThan(lowP.pulseDurationSec);
    expect(highP.flowDurationSec).toBeLessThan(lowP.flowDurationSec);
    expect(highP.stateKey).toBe('fluid_high');
    expect(lowP.stateKey).toBe('fluid_pressurized');
    expect(highP.telemetryText).toBe('145.0 bar · 36.0 L/min');
    expect(highP.currentBadgeText).toBe('36.0 L/m');
    expect(highP.electronPacketColor).toBe('#F0F9FF');
    expect(highP.electronPacketDashArray).toBe('4 20');
  });

  it('scales pneumatic pressures against 8 bar and flags overpressure alerts', () => {
    const pneumaticNominal = computeConnectionVisualProfile(
      { domain: 'fluid', energized: true, flowing: true, pressureBar: 6.2, flowLpm: 180 },
      { simMode: 'pneumatic' }
    );
    const hydraulicSamePressure = computeConnectionVisualProfile(
      { domain: 'fluid', energized: true, flowing: true, pressureBar: 6.2, flowLpm: 180 },
      { simMode: 'hydraulic' }
    );
    expect(pneumaticNominal.intensity).toBeGreaterThan(hydraulicSamePressure.intensity);
    expect(pneumaticNominal.stateKey).toBe('fluid_high');

    const overpressure = computeConnectionVisualProfile(
      { domain: 'fluid', energized: true, flowing: false, pressureBar: 195, flowLpm: 0 },
      { simMode: 'hydraulic' }
    );
    expect(overpressure.stateKey).toBe('fluid_overpressure');
    expect(overpressure.baseStroke).toBe('#DC2626');
    expect(overpressure.shouldAnimateFlow).toBe(false);
    expect(overpressure.shouldPulseAura).toBe(true);
  });

  it('renders unpressurized return/tank drain flow in teal with animated dashes', () => {
    const drain = computeConnectionVisualProfile(
      { domain: 'fluid', energized: false, flowing: true, pressureBar: 0.2, flowLpm: 18 },
      { simMode: 'hydraulic' }
    );
    expect(drain.category).toBe('fluid_drain_flow');
    expect(drain.stateKey).toBe('fluid_drain_flow');
    expect(drain.baseStroke).toBe('#0D9488');
    expect(drain.shouldAnimateFlow).toBe(true);
    expect(drain.shouldPulseAura).toBe(false);
    expect(drain.currentBadgeText).toBe('18.0 L/m');
  });

  it('scales electrical wire color, thickness, pulse, electron packet stream, and current badge across load levels', () => {
    const standby = computeConnectionVisualProfile({
      domain: 'electrical',
      pressureBar: 0,
      energized: true,
      flowing: false,
      currentA: 0,
    });
    const smallLoad = computeConnectionVisualProfile({
      domain: 'electrical',
      pressureBar: 0,
      energized: true,
      flowing: true,
      currentA: 0.042,
    });
    const normalLoad = computeConnectionVisualProfile({
      domain: 'electrical',
      pressureBar: 0,
      energized: true,
      flowing: true,
      currentA: 0.45,
    });
    const heavyLoad = computeConnectionVisualProfile({
      domain: 'electrical',
      pressureBar: 0,
      energized: true,
      flowing: true,
      currentA: 1.9,
    });
    const surge = computeConnectionVisualProfile({
      domain: 'electrical',
      pressureBar: 0,
      energized: true,
      flowing: true,
      currentA: 4.2,
    });

    expect(standby.stateKey).toBe('electrical_energized');
    expect(standby.shouldAnimateFlow).toBe(false);
    expect(standby.shouldPulseAura).toBe(true);

    expect(smallLoad.currentBadgeText).toBe('42 mA');
    expect(normalLoad.stateKey).toBe('electrical_flowing');
    expect(normalLoad.shouldAnimateFlow).toBe(true);
    expect(normalLoad.currentBadgeText).toBe('0.45 A');
    expect(normalLoad.electronPacketColor).toBe('#FFFFFF');

    expect(heavyLoad.category).toBe('electrical_heavy');
    expect(heavyLoad.stateKey).toBe('electrical_heavy');
    expect(heavyLoad.intensity).toBeGreaterThan(normalLoad.intensity);
    expect(heavyLoad.flowDurationSec).toBeLessThan(normalLoad.flowDurationSec);
    expect(heavyLoad.pulseDurationSec).toBeLessThan(normalLoad.pulseDurationSec);
    expect(heavyLoad.baseStroke).not.toBe(normalLoad.baseStroke);

    expect(surge.category).toBe('electrical_surge');
    expect(surge.stateKey).toBe('electrical_surge');
    expect(surge.baseStroke).toBe('#DC2626');
    expect(surge.telemetryText).toBe('24V · 4.20 A');
    expect(surge.currentBadgeText).toBe('4.20 A');
  });

  it('supports digital HIGH/LOW logic wire state transitions', () => {
    const low = computeConnectionVisualProfile({
      domain: 'digital',
      pressureBar: 0,
      energized: false,
      flowing: false,
    });
    const high = computeConnectionVisualProfile({
      domain: 'digital',
      pressureBar: 0,
      energized: true,
      flowing: true,
    });

    expect(low.category).toBe('idle');
    expect(low.stateKey).toBe('idle');
    expect(low.telemetryText).toBe('LOGIC LOW (0V)');

    expect(high.category).toBe('digital_high');
    expect(high.stateKey).toBe('digital_high');
    expect(high.baseStroke).toBe('#059669');
    expect(high.shouldAnimateFlow).toBe(true);
    expect(high.shouldPulseAura).toBe(true);
    expect(high.telemetryText).toBe('LOGIC HIGH (24V)');
    expect(high.currentBadgeText).toBe('HIGH');
  });

  it('computes evenly spaced directional flow chevron markers along polylines', () => {
    expect(computePolylineFlowMarkers([{ x: 0, y: 0 }, { x: 20, y: 0 }])).toEqual([]);
    const markers = computePolylineFlowMarkers([
      { x: 0, y: 0 },
      { x: 200, y: 0 },
      { x: 200, y: 200 },
    ], 4);
    expect(markers.length).toBeGreaterThanOrEqual(2);
    expect(markers[0].angle).toBeCloseTo(0, 2);
    expect(markers[markers.length - 1].angle).toBeCloseTo(90, 2);
  });

  it('traces the full continuous signal path across series components & T-junctions while stopping at supply/ground boundaries', () => {
    const mkComp = (id: string, type: string, x: number, y: number): CircuitComponent => ({
      id,
      type,
      name: id,
      x,
      y,
      width: 60,
      height: 60,
      rotation: 0,
      properties: {},
    });

    const comps: CircuitComponent[] = [
      mkComp('dc1', 'dc_supply', 0, 0),
      mkComp('sw1', 'switch_no', 100, 0),
      mkComp('r1', 'resistor', 200, 0),
      mkComp('l1', 'lamp', 300, 0),
      mkComp('gnd1', 'ground', 400, 0),
      // Second independent parallel branch on same dc1/gnd1
      mkComp('r_other', 'resistor', 200, 120),
    ];

    const conns: CircuitConnection[] = [
      {
        id: 'w1',
        from_component: 'dc1',
        from_port: '+',
        to_component: 'sw1',
        to_port: '1',
        points: [{ x: 60, y: 30 }, { x: 100, y: 30 }],
      },
      {
        id: 'w2',
        from_component: 'sw1',
        from_port: '2',
        to_component: 'r1',
        to_port: '1',
        points: [{ x: 160, y: 30 }, { x: 200, y: 30 }],
      },
      {
        id: 'w3',
        from_component: 'r1',
        from_port: '2',
        to_component: 'l1',
        to_port: 'A',
        points: [{ x: 260, y: 30 }, { x: 300, y: 30 }],
      },
      {
        id: 'w4',
        from_component: 'l1',
        from_port: 'K',
        to_component: 'gnd1',
        to_port: 'G',
        points: [{ x: 360, y: 30 }, { x: 400, y: 30 }],
      },
      // T-junction tap off w2
      {
        id: 'w_tap',
        from_component: 'sw1',
        from_port: '2',
        to_component: 'r1',
        to_port: '1',
        from_junction: { x: 180, y: 30 },
        points: [{ x: 180, y: 30 }, { x: 180, y: 70 }],
      },
      // Unrelated parallel branch sharing dc1(+) and gnd1(G)
      {
        id: 'w_other1',
        from_component: 'dc1',
        from_port: '+',
        to_component: 'r_other',
        to_port: '1',
        points: [{ x: 60, y: 30 }, { x: 60, y: 150 }, { x: 200, y: 150 }],
      },
      {
        id: 'w_other2',
        from_component: 'r_other',
        from_port: '2',
        to_component: 'gnd1',
        to_port: 'G',
        points: [{ x: 260, y: 150 }, { x: 400, y: 150 }, { x: 400, y: 30 }],
      },
    ];

    const trace = computeContinuousSignalTrace(['w2'], conns, comps);
    expect(trace.active).toBe(true);
    expect(trace.seedConnIds.has('w2')).toBe(true);
    // Full continuous branch w1 -> w2 (+ w_tap) -> w3 -> w4 is highlighted
    expect(Array.from(trace.tracedConnIds).sort()).toEqual(['w1', 'w2', 'w3', 'w4', 'w_tap']);
    // Unrelated parallel branch is NOT flooded across dc1/gnd1 boundaries
    expect(trace.tracedConnIds.has('w_other1')).toBe(false);
    expect(trace.tracedConnIds.has('w_other2')).toBe(false);
    // Connected ports along the traced branch are marked
    expect(trace.tracedPortKeys.has('dc1::+')).toBe(true);
    expect(trace.tracedPortKeys.has('sw1::1')).toBe(true);
    expect(trace.tracedPortKeys.has('sw1::2')).toBe(true);
    expect(trace.tracedPortKeys.has('r1::1')).toBe(true);
    expect(trace.tracedPortKeys.has('r1::2')).toBe(true);
    expect(trace.tracedPortKeys.has('l1::A')).toBe(true);
    expect(trace.tracedPortKeys.has('l1::K')).toBe(true);
    expect(trace.tracedPortKeys.has('gnd1::G')).toBe(true);
  });

  it('computes real-time signal flow indicator nodes for every connected component port and renders them in CircuitCanvas', () => {
    const comps: CircuitComponent[] = [
      {
        id: 'dc1',
        type: 'dc_supply',
        name: '24V Supply',
        x: 80,
        y: 120,
        width: 60,
        height: 60,
        rotation: 0,
        properties: { voltage: 24, running: true },
      },
      {
        id: 'r1',
        type: 'resistor',
        name: 'R1',
        x: 220,
        y: 120,
        width: 80,
        height: 40,
        rotation: 0,
        properties: { resistance: 100 },
      },
      {
        id: 'lamp1',
        type: 'lamp',
        name: 'L1',
        x: 360,
        y: 120,
        width: 60,
        height: 60,
        rotation: 0,
        properties: { resistance: 100 },
      },
    ];

    const conns: CircuitConnection[] = [
      {
        id: 'w1',
        from_component: 'dc1',
        from_port: '+',
        to_component: 'r1',
        to_port: '1',
        points: [{ x: 140, y: 140 }, { x: 220, y: 140 }],
      },
      {
        id: 'w2',
        from_component: 'r1',
        from_port: '2',
        to_component: 'lamp1',
        to_port: 'A',
        points: [{ x: 300, y: 140 }, { x: 360, y: 140 }],
      },
    ];

    const snapshot: SimulationSnapshot = {
      time: 0.1,
      componentStates: {
        dc1: { portPressures: {}, voltage: 24, currentA: 0.12, energized: true },
        r1: { portPressures: {}, voltage: 12, currentA: 0.12, energized: true },
        lamp1: { portPressures: {}, voltage: 12, currentA: 0.12, energized: true },
      },
      connectionStates: {
        w1: { domain: 'electrical', pressureBar: 0, energized: true, flowing: true, currentA: 0.12 },
        w2: { domain: 'electrical', pressureBar: 0, energized: true, flowing: true, currentA: 0.12 },
      },
    };

    const trace = computeContinuousSignalTrace(['w1'], conns, comps);
    const portNodes = computeConnectedPortSignalNodes(comps, conns, snapshot, trace, 'electrical');

    // Connected ports have real-time signal nodes; unconnected ports (dc1:-, lamp1:K) do not
    expect(Object.keys(portNodes).sort()).toEqual(['dc1::+', 'lamp1::A', 'r1::1', 'r1::2']);
    expect(portNodes['r1::1'].flowing).toBe(true);
    expect(portNodes['r1::1'].energized).toBe(true);
    expect(portNodes['r1::1'].traced).toBe(true);
    expect(portNodes['r1::1'].nodeFill).toBe(SIGNAL_TRACE_PATH_COLOR);
    expect(portNodes['r1::1'].signalLabel).toBe('12V · 0.12 A');

    const noop = () => {};
    const html = renderToStaticMarkup(
      React.createElement(CircuitCanvas, {
        components: comps,
        connections: conns,
        selectedCompId: null,
        selectedConnId: 'w1',
        activeTool: 'select',
        activeSymbolId: null,
        simSnapshot: snapshot,
        simRunning: true,
        simMode: 'electrical',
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
      })
    );

    // Both w1 (seed) and w2 (continuation) are highlighted in Signal Trace mode
    expect(html).toContain('data-testid="wire-signal-trace-w1"');
    expect(html).toContain('data-testid="wire-signal-trace-w2"');
    expect(html).toContain(`stroke="${SIGNAL_TRACE_SEED_COLOR}"`);
    expect(html).toContain(`stroke="${SIGNAL_TRACE_PATH_COLOR}"`);
    expect(html).toContain('data-testid="signal-trace-hud-badge"');

    // Every connected component port renders a small real-time signal flow indicator node
    expect(html).toContain('data-testid="port-signal-node-dc1-+"');
    expect(html).toContain('data-testid="port-signal-node-r1-1"');
    expect(html).toContain('data-testid="port-signal-node-r1-2"');
    expect(html).toContain('data-testid="port-signal-node-lamp1-A"');
    // Unconnected ports do NOT render a connected port indicator node
    expect(html).not.toContain('data-testid="port-signal-node-dc1--"');
    expect(html).not.toContain('data-testid="port-signal-node-lamp1-K"');
  });
});


