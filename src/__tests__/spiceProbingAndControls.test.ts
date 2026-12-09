import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { solveSpiceDeck } from '../engine/spiceMnaSolver';
import {
  buildUnifiedSpiceNetlist,
  computeExtendedTraceMeasurements,
  createDefaultSpiceAnalysisConfig,
  inspectSpiceDeckDirectives,
  runSpiceSimulationAsync,
} from '../engine/spiceAdapter';
import { CircuitComponent, CircuitConnection } from '../types/circuit';
import { SpiceAnalysisToolbar } from '../components/SpiceAnalysisToolbar';
import { WaveformProbeWindow } from '../components/WaveformProbeWindow';

function makeComp(
  id: string,
  type: string,
  name: string,
  properties: Record<string, number | string | boolean> = {}
): CircuitComponent {
  return {
    id,
    type,
    name,
    x: 100,
    y: 100,
    width: 80,
    height: 60,
    rotation: 0,
    properties,
  };
}

function makeConn(
  id: string,
  fromComp: string,
  fromPort: string,
  toComp: string,
  toPort: string
): CircuitConnection {
  return {
    id,
    from_component: fromComp,
    from_port: fromPort,
    to_component: toComp,
    to_port: toPort,
    points: [],
  };
}

describe('SPICE Solver Methods, Timestep Sub-Stepping, Probing & 3-Tab Waveform Viewer', () => {
  it('solves RC step response accurately across Gear-2, Trapezoidal, and Backward Euler methods + UIC IC=', () => {
    // R = 1k, C = 1uF => tau = 1 ms, V = 10V step from t=0 with C1 IC=2V using UIC
    const deck = `
* RC Step with IC=2V and UIC
V1 IN 0 DC 10
R1 IN OUT 1k
C1 OUT 0 1u IC=2
.TRAN 50u 5m 0 25u UIC
.END
`;
    const tauMs = 1.0;
    const vInit = 2.0;
    const vFinal = 10.0;
    const analyticalAt = (tMs: number) =>
      vFinal - (vFinal - vInit) * Math.exp(-tMs / tauMs);

    for (const method of ['gear2', 'trapezoidal', 'backward_euler'] as const) {
      const res = solveSpiceDeck(deck, { integrationMethod: method });
      expect(res.converged).toBe(true);
      const vOut = res.traces.find((t) => t.id === 'node:OUT')!;
      expect(vOut).toBeDefined();
      expect(vOut.values[0]).toBeCloseTo(2.0, 2);
      // Compare at t = 1 ms (index ~20% of 5 ms)
      const idx1ms = res.xValues.findIndex((t) => Math.abs(t - 1.0) < 0.06);
      expect(idx1ms).toBeGreaterThan(0);
      const tActual = res.xValues[idx1ms];
      expect(Math.abs(vOut.values[idx1ms] - analyticalAt(tActual))).toBeLessThan(0.15);
    }
  });

  it('automatically sub-steps internal solver and reports sampling advisory for 10 kHz PWM over 20 ms', () => {
    // 10 kHz PWM => period = 100 us, while 20 ms / 100 pts => 200 us output step
    const deck = `
* 10 kHz PWM RC Low-Pass Filter
V1 PWM 0 DC 0 PULSE(0 5 0 1u 1u 50u 100u)
R1 PWM FILT 1k
C1 FILT 0 1u
.TRAN 200u 20m
.END
`;
    const res = solveSpiceDeck(deck);
    expect(res.converged).toBe(true);
    expect(res.internalStepS).toBeDefined();
    expect(res.outputStepS).toBeDefined();
    // Internal step must be substantially finer than 100 us period
    expect(res.internalStepS!).toBeLessThan(20e-6);
    expect(res.samplingAdvisory).toBeTruthy();
    expect(res.samplingAdvisory!).toContain('under-samples');
    // Filtered node FILT converges close to 50% duty cycle average = 2.5V even under coarse output sampling!
    const filt = res.traces.find((t) => t.id === 'node:FILT')!;
    const tailAvg =
      filt.values.slice(-20).reduce((a, b) => a + b, 0) / 20;
    expect(Math.abs(tailAvg - 2.5)).toBeLessThan(0.3);
  });

  it('models ESP32 MCU explicitly with power rail + Hi-Z GPIO stubs and firmware disclaimer (no 100k dummy bridge)', () => {
    const components: CircuitComponent[] = [
      makeComp('v1', 'dc_supply', 'USB_5V', { voltage: 5 }),
      makeComp('gnd', 'ground', 'GND'),
      makeComp('r1', 'resistor', 'R_PU', { resistance_ohm: 1000 }),
      makeComp('esp', 'esp32_devkit', 'ESP32_Main'),
    ];
    const connections: CircuitConnection[] = [
      makeConn('c1', 'v1', '+', 'esp', '5V'),
      makeConn('c2', 'v1', '-', 'gnd', 'GND'),
      makeConn('c3', 'esp', 'GND', 'gnd', 'GND'),
      makeConn('c4', 'v1', '+', 'r1', '1'),
      makeConn('c5', 'r1', '2', 'esp', 'GPIO4'),
    ];

    const cfg = createDefaultSpiceAnalysisConfig();
    cfg.kind = 'op';
    const build = buildUnifiedSpiceNetlist('ESP32 Probe Check', components, connections, cfg);

    expect(build.warnings.some((w) => w.includes('firmware/digital logic execution is not simulated'))).toBe(true);
    expect(build.deckText).toContain('R_MCU_PWR');
    expect(build.deckText).toContain('10Meg');
    expect(build.compMap['esp']?.pinToNode['GPIO4']).toBeDefined();
    expect(build.compMap['esp']?.pinToNode['5V']).toBeDefined();
    expect(build.compMap['esp']?.pinToNode['GND']).toBe('0');
  });

  it('computes rise time, fall time, frequency, power, and energy accurately via computeExtendedTraceMeasurements', async () => {
    const components: CircuitComponent[] = [
      makeComp('fg', 'function_generator', 'FG1', {
        amplitude_v: 5,
        offset_v: 5,
        freq_hz: 200,
        waveform: 'sine',
      }),
      makeComp('r1', 'resistor', 'R_LOAD', { resistance_ohm: 100 }),
      makeComp('gnd', 'ground', 'GND'),
    ];
    const connections: CircuitConnection[] = [
      makeConn('c1', 'fg', '+', 'r1', '1'),
      makeConn('c2', 'r1', '2', 'gnd', 'GND'),
      makeConn('c3', 'fg', 'COM', 'gnd', 'GND'),
    ];
    const cfg = createDefaultSpiceAnalysisConfig();
    cfg.kind = 'tran';
    cfg.tranStopMs = 20; // 4 full cycles at 200 Hz
    cfg.tranStepMs = 0.05;

    const run = await runSpiceSimulationAsync('Sine Power Benchmark', components, connections, cfg);
    expect(run.result.converged).toBe(true);
    const vTrace = run.result.traces.find((t) => t.id === 'devv:R1')!;
    const iTrace = run.result.traces.find((t) => t.id === 'branch:R1')!;
    expect(vTrace).toBeDefined();
    expect(iTrace).toBeDefined();

    const extV = computeExtendedTraceMeasurements(run.result.xValues, 'ms', vTrace);
    expect(extV.frequencyHz).not.toBeNull();
    expect(Math.abs(extV.frequencyHz! - 200)).toBeLessThan(12);
    expect(extV.riseTimeMs).not.toBeNull();
    expect(extV.fallTimeMs).not.toBeNull();

    // Analytical average power in R=100 ohm for V = 5 + 5*sin(wt):
    // V_rms^2 = 5^2 + (5/sqrt(2))^2 = 25 + 12.5 = 37.5 => P_avg = 37.5 / 100 = 0.375 W
    // Energy over 20 ms = 0.375 * 0.020 = 0.0075 J (7.5 mJ)
    const extI = computeExtendedTraceMeasurements(run.result.xValues, 'ms', iTrace, vTrace);
    expect(extI.avgPowerW).not.toBeNull();
    expect(Math.abs(extI.avgPowerW! - 0.375)).toBeLessThan(0.02);
    expect(Math.abs(extI.energyJ! - 0.0075)).toBeLessThan(0.0005);
  });

  it('inspects directives and .MODEL cards cleanly from SPICE decks', () => {
    const summary = inspectSpiceDeckDirectives(`
* Test
D1 A K D1N4148
.MODEL D1N4148 D (IS=2.52E-9 N=1.75)
.TRAN 100u 20m 0 10u UIC
.OPTIONS METHOD=GEAR TEMP=45
.END
`);
    expect(summary.models).toHaveLength(1);
    expect(summary.models[0].name).toBe('D1N4148');
    expect(summary.models[0].type).toBe('D');
    expect(summary.directives).toHaveLength(2);
    expect(summary.directives[0]).toContain('.TRAN');
    expect(summary.directives[1]).toContain('METHOD=GEAR');
  });

  it('renders SpiceAnalysisToolbar settings toggle and 3-tab WaveformProbeWindow (Waveforms, Netlist, Measurements)', async () => {
    const components: CircuitComponent[] = [
      makeComp('v1', 'dc_supply', 'V1', { voltage: 12 }),
      makeComp('r1', 'resistor', 'R1', { resistance_ohm: 1000 }),
      makeComp('c1', 'capacitor', 'C1', { capacitance_uf: 10 }),
      makeComp('gnd', 'ground', 'GND'),
    ];
    const connections: CircuitConnection[] = [
      makeConn('w1', 'v1', '+', 'r1', '1'),
      makeConn('w2', 'r1', '2', 'c1', '+'),
      makeConn('w3', 'c1', '-', 'gnd', 'GND'),
      makeConn('w4', 'v1', '-', 'gnd', 'GND'),
    ];
    const cfg = createDefaultSpiceAnalysisConfig();
    const run = await runSpiceSimulationAsync('RC 3-Tab UI Check', components, connections, cfg);

    const toolbarHtml = renderToStaticMarkup(
      React.createElement(SpiceAnalysisToolbar, {
        config: cfg,
        onChangeConfig: () => {},
        isRunning: false,
        progressPercent: 100,
        probeMode: false,
        onToggleProbeMode: () => {},
        probedTraceCount: 1,
        lastRun: run,
        currentCircuitHash: run.circuitHash,
        availableSourceRefs: ['V1'],
        onRunSpice: () => {},
        onCancelSpice: () => {},
        onOpenWaveformWindow: () => {},
        onOpenMonteCarlo: () => {},
        onOpenValidationLab: () => {},
        onOpenPcbWorkspace: () => {},
      })
    );
    expect(toolbarHtml).toContain('data-testid="spice-settings-toggle-btn"');

    const baseProps = {
      open: true,
      circuitName: 'RC 3-Tab UI Check',
      currentCircuitHash: run.circuitHash,
      lastRun: run,
      isRunning: false,
      probeMode: true,
      probedTraceIds: ['node:N_1', 'branch:R1'],
      hiddenTraceIds: [],
      onToggleProbeMode: () => {},
      onAddTraceId: () => {},
      onRemoveTraceId: () => {},
      onToggleHideTraceId: () => {},
      onClearProbes: () => {},
      onRunSpice: () => {},
      onClose: () => {},
    };

    const waveformsTabHtml = renderToStaticMarkup(
      React.createElement(WaveformProbeWindow, { ...baseProps, initialTab: 'waveforms' })
    );
    expect(waveformsTabHtml).toContain('data-testid="waveform-tab-waveforms"');
    expect(waveformsTabHtml).toContain('data-testid="waveform-tab-netlist"');
    expect(waveformsTabHtml).toContain('data-testid="waveform-tab-measurements"');
    expect(waveformsTabHtml).toContain('data-testid="waveform-dock-float-btn"');
    expect(waveformsTabHtml).toContain('data-testid="waveform-dock-right-btn"');
    expect(waveformsTabHtml).toContain('data-testid="waveform-dock-bottom-btn"');
    expect(waveformsTabHtml).toContain('data-testid="waveform-resize-handle"');
    expect(waveformsTabHtml).toContain('data-testid="waveform-zoom-in-btn"');
    expect(waveformsTabHtml).toContain('data-testid="waveform-cursors-toggle-btn"');
    expect(waveformsTabHtml).toContain('data-testid="waveform-measurements-table"');

    const netlistTabHtml = renderToStaticMarkup(
      React.createElement(WaveformProbeWindow, { ...baseProps, initialTab: 'netlist' })
    );
    expect(netlistTabHtml).toContain('data-testid="waveform-netlist-tab"');
    expect(netlistTabHtml).toContain('data-testid="netlist-copy-btn"');
    expect(netlistTabHtml).toContain('data-testid="netlist-download-btn"');
    expect(netlistTabHtml).toContain('data-testid="netlist-syntax-code"');

    const measurementsTabHtml = renderToStaticMarkup(
      React.createElement(WaveformProbeWindow, { ...baseProps, initialTab: 'measurements' })
    );
    expect(measurementsTabHtml).toContain('data-testid="waveform-measurements-tab"');
    expect(measurementsTabHtml).toContain('data-testid="waveform-power-energy-table"');
  });
});
