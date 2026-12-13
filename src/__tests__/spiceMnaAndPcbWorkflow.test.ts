import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { solveSpiceDeck } from '../engine/spiceMnaSolver';
import {
  buildUnifiedSpiceNetlist,
  computeTraceMeasurements,
  createDefaultSpiceAnalysisConfig,
  runSpiceSimulationAsync,
} from '../engine/spiceAdapter';
import { CircuitComponent, CircuitConnection } from '../types/circuit';
import { SpiceAnalysisToolbar } from '../components/SpiceAnalysisToolbar';
import { WaveformProbeWindow } from '../components/WaveformProbeWindow';
import { PcbWorkbenchModal } from '../components/PcbWorkbenchModal';
import { getEstimatedFootprintGerberBlockReason } from '../core/ecad/fabricationExportPolicy';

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

describe('Genuine SPICE MNA + Newton-Raphson Solver Benchmarks', () => {
  it('solves .OP linear resistive voltage divider against analytical exact values', () => {
    const deck = `
* Resistive Voltage Divider Benchmark
V1 IN 0 DC 12
R1 IN OUT 1k
R2 OUT 0 2k
.OP
.END
`;
    const res = solveSpiceDeck(deck);
    expect(res.converged).toBe(true);
    expect(res.errors).toHaveLength(0);
    // V(OUT) = 12 * 2k / (1k + 2k) = 8.000 V
    expect(res.dcOp.nodeVoltages['IN']).toBeCloseTo(12.0, 5);
    expect(res.dcOp.nodeVoltages['OUT']).toBeCloseTo(8.0, 5);
    // Current through R1 & R2 = 12 / 3k = 4 mA
    expect(res.dcOp.branchCurrents['R1']).toBeCloseTo(0.004, 6);
    expect(res.dcOp.branchCurrents['R2']).toBeCloseTo(0.004, 6);
    // Source delivers 4 mA (+ enters V1+, exits V1- => negative branch current -4mA)
    expect(res.dcOp.branchCurrents['V1']).toBeCloseTo(-0.004, 6);
  });

  it('converges nonlinear Shockley diode forward drop in .OP via Newton-Raphson', () => {
    const deck = `
* Nonlinear Silicon Diode Forward Bias
V1 VCC 0 DC 5
R1 VCC ANODE 1k
D1 ANODE 0 D1N4148
.MODEL D1N4148 D (IS=2.52E-9 RS=0.568 N=1.752 BV=100 IBV=100U)
.OP
.END
`;
    const res = solveSpiceDeck(deck);
    expect(res.converged).toBe(true);
    const vf = res.dcOp.nodeVoltages['ANODE'];
    expect(vf).toBeGreaterThan(0.55);
    expect(vf).toBeLessThan(0.8);
    // Verify KCL consistency: I(R1) == I(D1)
    expect(res.dcOp.branchCurrents['R1']).toBeCloseTo(res.dcOp.branchCurrents['D1'], 5);
  });

  it('converges Ebers-Moll NPN BJT active-mode voltage divider bias in .OP', () => {
    const deck = `
* Common-Emitter BJT Bias Point
VCC VDD 0 DC 12
R1 VDD B 47k
R2 B 0 10k
RC VDD C 2.2k
RE E 0 470
Q1 C B E Q2N2222
.MODEL Q2N2222 NPN (IS=14.34F BF=255.9 VAF=74.03)
.OP
.END
`;
    const res = solveSpiceDeck(deck);
    expect(res.converged).toBe(true);
    const vb = res.dcOp.nodeVoltages['B'];
    const ve = res.dcOp.nodeVoltages['E'];
    const vc = res.dcOp.nodeVoltages['C'];
    expect(vb - ve).toBeGreaterThan(0.55);
    expect(vb - ve).toBeLessThan(0.8);
    expect(vc).toBeGreaterThan(ve);
    expect(vc).toBeLessThan(12);
    expect(res.dcOp.branchCurrents['RC']).toBeGreaterThan(0.001);
  });

  it('solves Level-1 NMOS MOSFET cutoff vs conducting states in .DC sweep', () => {
    const deck = `
* Level-1 NMOS Transfer Curve
VDD D_SUP 0 DC 10
RD D_SUP D 100
VGS G 0 DC 0
M1 D G 0 0 IRF540N
.MODEL IRF540N NMOS (VTO=3.0 KP=10 RD=0.05 RS=0.02)
.DC VGS 0 6 0.5
.END
`;
    const res = solveSpiceDeck(deck);
    expect(res.converged).toBe(true);
    expect(res.kind).toBe('dc');
    const vDrain = res.traces.find((t) => t.id === 'node:D');
    expect(vDrain).toBeDefined();
    // At Vgs = 0V (cutoff), Vd ≈ 10V; at Vgs = 6V (conducting), Vd drops near 0V
    expect(vDrain!.values[0]).toBeCloseTo(10, 2);
    expect(vDrain!.values[vDrain!.values.length - 1]).toBeLessThan(2.0);
  });

  it('matches analytical RC step response time constant tau = R*C in .TRAN', () => {
    // R = 1k, C = 1uF -> tau = 1 ms; V(t) = 10 * (1 - exp(-t / 1ms))
    const deck = `
* RC Step Charging Benchmark
V1 IN 0 PULSE(0 10 0 1u 1u 50m 100m)
R1 IN OUT 1k
C1 OUT 0 1u
.TRAN 0.05m 5m
.END
`;
    const res = solveSpiceDeck(deck);
    expect(res.converged).toBe(true);
    expect(res.kind).toBe('tran');
    const vOut = res.traces.find((t) => t.id === 'node:OUT');
    expect(vOut).toBeDefined();
    // Find sample closest to t = 1.0 ms (tau)
    const idxTau = res.xValues.reduce(
      (best, t, i) => (Math.abs(t - 1.0) < Math.abs(res.xValues[best] - 1.0) ? i : best),
      0
    );
    const expectedAtTau = 10 * (1 - Math.exp(-res.xValues[idxTau] / 1.0));
    expect(Math.abs(vOut!.values[idxTau] - expectedAtTau)).toBeLessThan(0.2);
    // By t = 5 ms (5*tau), capacitor reaches > 99% of 10V
    expect(vOut!.values[vOut!.values.length - 1]).toBeGreaterThan(9.9);
  });

  it('matches analytical RC low-pass -3 dB cutoff frequency and -45 deg phase lag in .AC', () => {
    // R = 1k, C = 1uF -> fc = 1 / (2*pi*1000*1e-6) = 159.155 Hz
    const deck = `
* RC Low-Pass AC Frequency Response
V1 IN 0 DC 0 AC 1
R1 IN OUT 1k
C1 OUT 0 1u
.AC DEC 40 10 10000
.END
`;
    const res = solveSpiceDeck(deck);
    expect(res.converged).toBe(true);
    expect(res.kind).toBe('ac');
    const vOut = res.traces.find((t) => t.id === 'node:OUT');
    expect(vOut).toBeDefined();
    expect(vOut!.magDb).toBeDefined();
    expect(vOut!.phaseDeg).toBeDefined();

    const meas = computeTraceMeasurements(res.xValues, vOut!.magDb!, true);
    expect(meas.bandwidth3dBHz).not.toBeNull();
    // Exact analytical cutoff is 159.155 Hz
    expect(meas.bandwidth3dBHz!).toBeGreaterThan(150);
    expect(meas.bandwidth3dBHz!).toBeLessThan(168);

    // Phase near fc should be ~ -45 deg
    const idxFc = res.xValues.reduce(
      (best, f, i) => (Math.abs(f - 159.155) < Math.abs(res.xValues[best] - 159.155) ? i : best),
      0
    );
    expect(vOut!.phaseDeg![idxFc]).toBeGreaterThan(-49);
    expect(vOut!.phaseDeg![idxFc]).toBeLessThan(-41);
  });

  it('reports explicit diagnostic error when circuit lacks ground node 0', () => {
    const deck = `
* Missing Ground Netlist
V1 A B DC 10
R1 A B 1k
.OP
.END
`;
    const res = solveSpiceDeck(deck);
    expect(res.converged).toBe(false);
    expect(res.errors[0]).toContain("No ground reference node ('0' / GND)");
  });
});

describe('Unified 2D/3D Netlist Adapter, Async Execution & Probe Mapping', () => {
  const comps: CircuitComponent[] = [
    makeComp('v1', 'dc_supply', 'Supply 12V', { voltage: 12 }),
    makeComp('r1', 'resistor', 'R_series', { resistance: 1000 }),
    makeComp('c1', 'capacitor', 'C_load', { capacitance_uf: 1 }),
    makeComp('gnd', 'ground', 'GND'),
  ];
  const conns: CircuitConnection[] = [
    makeConn('w_in', 'v1', '+', 'r1', '1'),
    makeConn('w_out', 'r1', '2', 'c1', '+'),
    makeConn('w_gnd1', 'c1', '-', 'gnd', 'GND'),
    makeConn('w_gnd2', 'v1', '-', 'gnd', 'GND'),
  ];

  it('maps wires and components deterministically and solves via runSpiceSimulationAsync', async () => {
    const cfg = {
      ...createDefaultSpiceAnalysisConfig(),
      kind: 'tran' as const,
      tranStepMs: 0.05,
      tranStopMs: 5,
      tranSourceMode: 'step' as const,
    };
    const build = buildUnifiedSpiceNetlist('RC Shared 2D/3D', comps, conns, cfg);
    expect(build.elementCount).toBe(3);
    expect(build.connIdToSpiceNet['w_out']).toBeTruthy();
    expect(build.compMap['r1'].primaryRef).toBe('R1');
    expect(build.compMap['r1'].directionNote).toBe('Pin 1 -> Pin 2');

    const run = await runSpiceSimulationAsync('RC Shared 2D/3D', comps, conns, cfg);
    expect(run.result.converged).toBe(true);
    const outNet = run.build.connIdToSpiceNet['w_out'];
    const vOutTrace = run.result.traces.find((t) => t.id === `node:${outNet}`);
    const iR1Trace = run.result.traces.find((t) => t.id === 'branch:R1');
    expect(vOutTrace).toBeDefined();
    expect(iR1Trace).toBeDefined();
    expect(iR1Trace!.directionNote).toContain('Pin 1 -> Pin 2');
    expect(vOutTrace!.values[vOutTrace!.values.length - 1]).toBeGreaterThan(11.5);
  });

  it('supports cooperative cancellation via AbortSignal', async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    const cfg = createDefaultSpiceAnalysisConfig();
    const run = await runSpiceSimulationAsync('Aborted Run', comps, conns, cfg, {
      signal: ctrl.signal,
    });
    expect(run.result.cancelled).toBe(true);
    expect(run.result.converged).toBe(false);
  });
});

describe('SPICE Toolbar, Floating Waveform Probe & Standalone PCB Studio UI', () => {
  it('renders SpiceAnalysisToolbar and WaveformProbeWindow with legend toggles and measurements', async () => {
    const comps: CircuitComponent[] = [
      makeComp('v1', 'dc_supply', 'V1', { voltage: 10 }),
      makeComp('r1', 'resistor', 'R1', { resistance: 1000 }),
      makeComp('r2', 'resistor', 'R2', { resistance: 1000 }),
      makeComp('gnd', 'ground', 'GND'),
    ];
    const conns: CircuitConnection[] = [
      makeConn('w1', 'v1', '+', 'r1', '1'),
      makeConn('w2', 'r1', '2', 'r2', '1'),
      makeConn('w3', 'r2', '2', 'gnd', 'GND'),
      makeConn('w4', 'v1', '-', 'gnd', 'GND'),
    ];
    const cfg = { ...createDefaultSpiceAnalysisConfig(), kind: 'tran' as const };
    const run = await runSpiceSimulationAsync('Divider UI Test', comps, conns, cfg);
    const outNet = run.build.connIdToSpiceNet['w2'];

    const toolbarHtml = renderToStaticMarkup(
      React.createElement(SpiceAnalysisToolbar, {
        config: cfg,
        onChangeConfig: () => {},
        isRunning: false,
        progressPercent: 100,
        probeMode: true,
        onToggleProbeMode: () => {},
        probedTraceCount: 2,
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
    expect(toolbarHtml).toContain('data-testid="spice-analysis-toolbar"');
    expect(toolbarHtml).toContain('Results (2)');
    expect(toolbarHtml).toContain('CONVERGED');

    const probeHtml = renderToStaticMarkup(
      React.createElement(WaveformProbeWindow, {
        open: true,
        circuitName: 'Divider UI Test',
        currentCircuitHash: 'modified_hash',
        lastRun: run,
        isRunning: false,
        probeMode: true,
        probedTraceIds: [`node:${outNet}`, 'branch:R1'],
        hiddenTraceIds: [],
        onToggleProbeMode: () => {},
        onAddTraceId: () => {},
        onRemoveTraceId: () => {},
        onToggleHideTraceId: () => {},
        onClearProbes: () => {},
        onRunSpice: () => {},
        onClose: () => {},
      })
    );
    expect(probeHtml).toContain('data-testid="waveform-probe-window"');
    expect(probeHtml).toContain('data-testid="waveform-stale-banner"');
    expect(probeHtml).toContain('data-testid="waveform-trace-legend"');
    expect(probeHtml).toContain(`legend-toggle-node:${outNet}`);
    expect(probeHtml).toContain('data-testid="waveform-measurements-table"');
  });

  it('renders standalone PcbWorkbenchModal with dual Create/Inspect flows and honest unlinked schematic warning', () => {
    const comps: CircuitComponent[] = [
      makeComp('r1', 'resistor', 'R1', { resistance: 220 }),
      makeComp('d1', 'led_indicator', 'LED1'),
    ];
    const conns: CircuitConnection[] = [makeConn('w1', 'r1', '2', 'd1', 'A')];

    const createHtml = renderToStaticMarkup(
      React.createElement(PcbWorkbenchModal, {
        open: true,
        embedded: true,
        circuitName: 'LED Driver Board',
        components: comps,
        connections: conns,
        onClose: () => {},
      })
    );
    expect(createHtml).toContain('data-testid="pcb-workbench-modal"');
    expect(createHtml).toContain('Create New PCB');
    expect(createHtml).toContain('Inspect Existing PCB');
    expect(createHtml).toContain('1. Load Schematic');
    expect(createHtml).toContain('7. Export Options');
    expect(createHtml).toContain('2. Suggested Footprints');
    expect(createHtml).toContain('Prefer estimated SMD 0805 passives');
    expect(createHtml).toContain('data-testid="pcb-board-svg"');
    expect(createHtml).toContain('data-testid="pcb-gerber-estimates-blocked-notice"');
    expect(createHtml).toContain('Fabrication export needs verified footprints');
    expect(createHtml).toMatch(/Download Active Gerber[^]*?disabled/);
    expect(createHtml).toMatch(/\.kicad_pcb[^]*?disabled=\"\"/);

    // Simulate Inspect mode via externalKiCadPcb with an edge violation footprint
    const inspectHtml = renderToStaticMarkup(
      React.createElement(PcbWorkbenchModal, {
        open: true,
        embedded: true,
        circuitName: 'External Board',
        components: [],
        connections: [],
        externalKiCadPcb: {
          name: 'ImportedTest',
          seq: 1,
          layout: {
            config: {
              boardName: 'ImportedTest',
              widthMm: 80,
              heightMm: 50,
              gridPitchMm: 2.54,
              signalTraceWidthMm: 0.35,
              powerTraceWidthMm: 0.65,
              clearanceMinMm: 0.2,
              viaOuterMm: 0.9,
              viaDrillMm: 0.45,
              preferSmdPassives: false,
              routingAngleMode: '45deg',
            },
            footprints: [],
            nets: [],
            traces: [],
            vias: [],
            mountingHoles: [],
            drc: {
              passed: false,
              errorCount: 1,
              warningCount: 0,
              routedNetCount: 0,
              totalNetCount: 1,
              routedCompletionPct: 0,
              totalTraceLengthMm: 0,
              viaCount: 0,
              violations: [
                {
                  id: 'v_edge_1',
                  severity: 'error',
                  ruleCode: 'EDGE_DIST',
                  message: 'Pad R1:1 is closer than 1.5 mm to board edge.',
                  xMm: 0.8,
                  yMm: 10.0,
                },
              ],
            },
          },
        },
        onClose: () => {},
      })
    );

    expect(inspectHtml).toContain('data-testid="pcb-geometric-only-warning"');
    expect(inspectHtml).toContain(
      'Geometric DRC only — no associated schematic or netlist loaded; full electrical connectivity cannot be verified.'
    );
    expect(inspectHtml).toContain('data-testid="pcb-board-marker-v_edge_1"');
    expect(inspectHtml).toContain('data-testid="pcb-export-validation-report-btn"');
  });

  it('blocks Gerber fabrication only for generated estimated layouts', () => {
    const layout = {
      footprints: [{ designator: 'U1' }],
    } as unknown as import('../engine/ultiboardPcbEngine').PcbLayoutResult;

    expect(getEstimatedFootprintGerberBlockReason('create', layout)).toMatch(/estimates/);
    expect(getEstimatedFootprintGerberBlockReason('inspect', layout)).toBeNull();
    expect(getEstimatedFootprintGerberBlockReason('create', { footprints: [] } as unknown as import('../engine/ultiboardPcbEngine').PcbLayoutResult)).toBeNull();
  });
});
