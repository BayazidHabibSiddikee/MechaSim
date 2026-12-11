import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CIRCUIT_PRESETS } from '../presets/circuits';
import {
  createDefaultMonteCarloConfig,
  createDefaultSpiceSweepConfig,
  extractAnalogParametersFromCircuit,
  generateSpiceNetlist,
  getSweptParameterMetadata,
  runMonteCarloAnalysis,
  runSpiceParameterSweep,
} from '../engine/spiceSweepAndMonteCarlo';
import {
  buildPcbLayoutFromCircuit,
  createDefaultPcbBoardConfig,
  exportGerberBundle,
  PcbLayoutResult,
  runPcbDrc,
} from '../engine/ultiboardPcbEngine';
import { SpicePcbWorkbenchModal } from '../components/SpicePcbWorkbenchModal';
import { CircuitComponent, CircuitConnection } from '../types/circuit';
import { runKiCadErc } from '../core/ecad/kicadBridge';

const SAMPLE_ANALOG_COMPONENTS: CircuitComponent[] = [
  {
    id: 'v1',
    type: 'dc_supply',
    name: 'V1',
    x: 80,
    y: 120,
    width: 56,
    height: 56,
    rotation: 0,
    properties: { voltage: 12 },
  },
  {
    id: 'q1',
    type: 'npn_transistor',
    name: 'Q1',
    x: 240,
    y: 160,
    width: 64,
    height: 64,
    rotation: 0,
    properties: { beta: 180 },
  },
  {
    id: 'r1',
    type: 'resistor',
    name: 'R1',
    x: 240,
    y: 80,
    width: 64,
    height: 32,
    rotation: 0,
    properties: { resistance: 2200 },
  },
  {
    id: 'c1',
    type: 'capacitor',
    name: 'C1',
    x: 340,
    y: 160,
    width: 56,
    height: 44,
    rotation: 0,
    properties: { capacitance: 0.47 },
  },
  {
    id: 'l1',
    type: 'inductor',
    name: 'L1',
    x: 160,
    y: 160,
    width: 64,
    height: 36,
    rotation: 0,
    properties: { inductance: 4.7 },
  },
];

const SAMPLE_ANALOG_CONNECTIONS: CircuitConnection[] = [
  {
    id: 'w1',
    from_component: 'v1',
    from_port: 'pos',
    to_component: 'r1',
    to_port: 'p1',
    points: [],
  },
  {
    id: 'w2',
    from_component: 'r1',
    from_port: 'p2',
    to_component: 'q1',
    to_port: 'C',
    points: [],
  },
  {
    id: 'w3',
    from_component: 'l1',
    from_port: 'p2',
    to_component: 'q1',
    to_port: 'B',
    points: [],
  },
  {
    id: 'w4',
    from_component: 'q1',
    from_port: 'C',
    to_component: 'c1',
    to_port: 'p1',
    points: [],
  },
];

describe('Transistor-Level Analog/RF SPICE Parameter Sweeps', () => {
  it('extracts analog parameters and generates a valid Berkeley SPICE3f5 .cir netlist', () => {
    const extracted = extractAnalogParametersFromCircuit(SAMPLE_ANALOG_COMPONENTS);
    expect(extracted.baseResistanceOhm).toBe(2200);
    expect(extracted.baseCapacitanceUf).toBe(0.47);
    expect(extracted.baseInductanceMh).toBe(4.7);
    expect(extracted.bjtBeta).toBe(180);
    expect(extracted.supplyVoltageV).toBe(12);
    expect(extracted.transistorCount).toBe(1);
    expect(extracted.passiveCount).toBe(3);

    const cfg = createDefaultSpiceSweepConfig();
    const netlist = generateSpiceNetlist(
      SAMPLE_ANALOG_COMPONENTS,
      SAMPLE_ANALOG_CONNECTIONS,
      cfg
    );
    expect(netlist).toContain('* MechaSim SPICE3f5 / RF Analog Deck');
    expect(netlist).toContain('.MODEL QMOD_NPN NPN(');
    expect(netlist).toContain('BF=180');
    expect(netlist).toContain('.AC DEC 20');
    expect(netlist).toContain('.END');
  });

  it('computes multi-trace AC / RF Bode magnitude, phase, S11, S21, and VSWR sweeps', () => {
    const cfg = {
      ...createDefaultSpiceSweepConfig(),
      mode: 'ac_rf' as const,
      sweptParameter: 'bjt_beta' as const,
      sweepStepCount: 4,
      pointsPerTrace: 40,
    };
    const meta = getSweptParameterMetadata(cfg.sweptParameter);
    expect(meta.unit).toBe('hFE');

    const result = runSpiceParameterSweep(
      SAMPLE_ANALOG_COMPONENTS,
      SAMPLE_ANALOG_CONNECTIONS,
      cfg
    );
    expect(result.traces.length).toBe(4);
    expect(result.traces[0].points.length).toBe(40);
    expect(result.traces[0].metrics.resonantFreqHz).toBeGreaterThan(100);
    expect(result.traces[0].metrics.bandwidth3dBHz).toBeGreaterThan(100);
    expect(Number.isFinite(result.traces[0].metrics.peakGainDb)).toBe(true);
    expect(result.traces[0].metrics.minS11Db).toBeLessThan(0);

    // Sweeping parameter generates distinct trace parameter values
    expect(result.traces[0].paramValue).toBeLessThan(result.traces[3].paramValue);
  });

  it('computes non-linear Ebers-Moll DC transfer and stepped Transistor I-V curve tracer sweeps', () => {
    const dcCfg = {
      ...createDefaultSpiceSweepConfig(),
      mode: 'dc_transfer' as const,
      sweptParameter: 'temp_c' as const,
      sweepStepCount: 3,
      pointsPerTrace: 25,
    };
    const dcResult = runSpiceParameterSweep(
      SAMPLE_ANALOG_COMPONENTS,
      SAMPLE_ANALOG_CONNECTIONS,
      dcCfg
    );
    expect(dcResult.traces.length).toBe(3);
    // At Vin = 0V, transistor is near cutoff so Vout > Vout(Vin=12V)
    const nominalPts = dcResult.traces[1].points;
    expect(nominalPts[0].yPrimary).toBeGreaterThan(nominalPts[nominalPts.length - 1].yPrimary);

    const ivCfg = {
      ...createDefaultSpiceSweepConfig(),
      mode: 'transistor_iv' as const,
      sweepStepCount: 4,
      pointsPerTrace: 30,
    };
    const ivResult = runSpiceParameterSweep(
      SAMPLE_ANALOG_COMPONENTS,
      SAMPLE_ANALOG_CONNECTIONS,
      ivCfg
    );
    expect(ivResult.traces.length).toBe(4);
    // Higher base drive trace has higher collector current in active region
    const lowDriveIc = ivResult.traces[0].points[25].yPrimary;
    const highDriveIc = ivResult.traces[3].points[25].yPrimary;
    expect(highDriveIc).toBeGreaterThan(lowDriveIc);
  });
});

describe('Monte Carlo Statistical Tolerance & Yield Analysis', () => {
  it('runs deterministic seeded Monte Carlo trials with histogram, envelope, Cpk, and sensitivity ranking', () => {
    const mcCfg = {
      ...createDefaultMonteCarloConfig(),
      runs: 60,
      seed: 1337,
      distribution: 'gaussian' as const,
      analysisMode: 'dc_transfer' as const,
    };
    const runA = runMonteCarloAnalysis(
      SAMPLE_ANALOG_COMPONENTS,
      SAMPLE_ANALOG_CONNECTIONS,
      mcCfg
    );
    const runB = runMonteCarloAnalysis(
      SAMPLE_ANALOG_COMPONENTS,
      SAMPLE_ANALOG_CONNECTIONS,
      mcCfg
    );

    // Deterministic reproducibility with identical seed
    expect(runA.meanMetric).toBeCloseTo(runB.meanMetric, 8);
    expect(runA.stdDevMetric).toBeCloseTo(runB.stdDevMetric, 8);
    expect(runA.yieldPct).toBeCloseTo(runB.yieldPct, 8);

    expect(runA.runMetrics.length).toBe(60);
    expect(runA.histogram.length).toBe(10);
    expect(runA.envelope.length).toBe(48);
    expect(runA.stdDevMetric).toBeGreaterThan(0);
    expect(runA.cpk).toBeGreaterThanOrEqual(0);
    expect(runA.sensitivities.length).toBe(4);

    // Envelope min <= mean <= max at every x-axis point
    for (const pt of runA.envelope) {
      expect(pt.minY).toBeLessThanOrEqual(pt.meanY + 1e-6);
      expect(pt.maxY).toBeGreaterThanOrEqual(pt.meanY - 1e-6);
    }
  });
});

describe('Ultiboard 2-Layer PCB Layout, Auto-Router & RS-274X Gerber Export', () => {
  it('places IPC footprints, auto-routes 2-layer copper traces with vias, passes DRC, and exports RS-274X Gerbers', () => {
    const preset =
      CIRCUIT_PRESETS.find((p) => p.id === 'mcu_hydraulic_lcd_press') ?? CIRCUIT_PRESETS[0];
    const boardCfg = createDefaultPcbBoardConfig('MCU_Hydraulic_Press_PCB');

    const layout = buildPcbLayoutFromCircuit(
      preset.data.components,
      preset.data.connections,
      { ...boardCfg, excludeFluidComponents: true }
    );
    expect(layout.filteredFluidCount).toBeGreaterThan(0);
    expect(layout.footprints.length).toBe(preset.data.components.length - (layout.filteredFluidCount ?? 0));
    expect(layout.traces.length).toBeGreaterThan(0);
    expect(layout.mountingHoles.length).toBe(4);

    const layersUsed = new Set(layout.traces.map((t) => t.layer));
    expect(layersUsed.has('F.Cu') || layersUsed.has('B.Cu')).toBe(true);

    const drc = runPcbDrc(layout);
    expect(drc.routedNetCount).toBe(drc.totalNetCount);
    expect(drc.totalTraceLengthMm).toBeGreaterThan(0);
    expect(drc.passed, JSON.stringify(drc)).toBe(true);

    const gerbers = exportGerberBundle(layout);
    expect(gerbers.length).toBe(9);

    const gtl = gerbers.find((g) => g.filename.endsWith('.GTL'));
    const gbl = gerbers.find((g) => g.filename.endsWith('.GBL'));
    const pth = gerbers.find((g) => g.filename.endsWith('_PTH.DRL'));
    const npth = gerbers.find((g) => g.filename.endsWith('_NPTH.DRL'));
    const cpl = gerbers.find((g) => g.filename.endsWith('.csv'));

    expect(gtl?.content).toContain('%FSLAX24Y24*%');
    expect(gtl?.content).toContain('M02*');
    expect(gbl?.content).toContain('Bottom Copper (B.Cu)');
    expect(pth?.content).toContain('M48');
    expect(pth?.content).toContain('T02C0.900');
    expect(pth?.content).toContain('M30');
    expect(npth?.content).toContain('M48');
    expect(npth?.content).toContain('M30');
    expect(cpl?.content).toContain('Designator,Component,Package,Mid X (mm),Mid Y (mm),Layer,Rotation');
  });
});

describe('SpicePcbWorkbenchModal UI Rendering', () => {
  it('renders SPICE Sweeps, Monte Carlo Yield, and Ultiboard PCB & Gerber tabs cleanly', () => {
    const spiceHtml = renderToStaticMarkup(
      React.createElement(SpicePcbWorkbenchModal, {
        open: true,
        initialTab: 'spice',
        circuitName: 'RF Test Bench',
        components: SAMPLE_ANALOG_COMPONENTS,
        connections: SAMPLE_ANALOG_CONNECTIONS,
        onClose: () => {},
      })
    );
    expect(spiceHtml).toContain('spice-pcb-workbench-modal');
    expect(spiceHtml).toContain('spice-sweep-svg-graph');
    expect(spiceHtml).toContain('AC Small-Signal');

    const mcHtml = renderToStaticMarkup(
      React.createElement(SpicePcbWorkbenchModal, {
        open: true,
        initialTab: 'montecarlo',
        circuitName: 'RF Test Bench',
        components: SAMPLE_ANALOG_COMPONENTS,
        connections: SAMPLE_ANALOG_CONNECTIONS,
        onClose: () => {},
      })
    );
    expect(mcHtml).toContain('monte-carlo-envelope-svg');
    expect(mcHtml).toContain('monte-carlo-histogram-svg');
    expect(mcHtml).toContain('Manufacturing Yield');

    const pcbHtml = renderToStaticMarkup(
      React.createElement(SpicePcbWorkbenchModal, {
        open: true,
        initialTab: 'pcb',
        circuitName: 'RF Test Bench',
        components: SAMPLE_ANALOG_COMPONENTS,
        connections: SAMPLE_ANALOG_CONNECTIONS,
        onClose: () => {},
      })
    );
    expect(pcbHtml).toContain('ultiboard-pcb-svg-canvas');
    expect(pcbHtml).toContain('pcb-drc-status-card');
    expect(pcbHtml).toContain('pcb-erc-status-card');
    expect(pcbHtml).toContain('Electrical Rule Check (KiCad ERC)');
    expect(pcbHtml).toContain('pcb-export-svg-btn');
    expect(pcbHtml).toContain('pcb-export-png-btn');
    expect(pcbHtml).toContain('pcb-exclude-fluid-toggle');
    expect(pcbHtml).toContain('pcb-import-kicad-btn');
    expect(pcbHtml).toContain('pcb-export-kicad-pcb-btn');
    expect(pcbHtml).toContain('Export Complete Gerber CAM Bundle');

    // Unified header & SPICE tab KiCad import/export controls
    expect(spiceHtml).toContain('workbench-import-kicad-btn');
    expect(spiceHtml).toContain('spice-import-kicad-btn');
    expect(spiceHtml).toContain('spice-export-kicad-sch-btn');

    // Bode phase dashed traces render when AC/RF mode is active with default phase view
    expect(spiceHtml).toContain('spice-phase-trace-');
    expect(spiceHtml).toContain('Phase (°)');
  });

  it('extracts real catalog properties, merges multi-hop ground nets to node 0, and filters fluid parts on PCB', () => {
    const realCatalogComps: CircuitComponent[] = [
      { id: 'v1', type: 'dc_supply', name: '24V PSU', x: 0, y: 0, width: 60, height: 60, rotation: 0, properties: { voltage: 24 } },
      { id: 'r1', type: 'resistor', name: 'R1', x: 100, y: 0, width: 60, height: 30, rotation: 0, properties: { resistance_ohm: 4700 } },
      { id: 'c1', type: 'cap_electrolytic', name: 'C1', x: 200, y: 0, width: 50, height: 40, rotation: 0, properties: { capacitance_uf: 22 } },
      { id: 'm1', type: 'nmos_fet', name: 'M1', x: 300, y: 0, width: 60, height: 60, rotation: 0, properties: { vgs_th: 2.5 } },
      { id: 'mcu1', type: 'mcu_arduino', name: 'Uno', x: 400, y: 0, width: 120, height: 90, rotation: 0, properties: {} },
      { id: 'gnd1', type: 'ground', name: 'GND', x: 0, y: 120, width: 32, height: 32, rotation: 0, properties: {} },
      { id: 'cyl1', type: 'double_acting_cylinder', name: 'Cyl A', x: 500, y: 0, width: 120, height: 50, rotation: 0, properties: {} },
    ];
    const realConns: CircuitConnection[] = [
      { id: 'w1', from_component: 'v1', from_port: '+', to_component: 'r1', to_port: '1', points: [] },
      { id: 'w2', from_component: 'r1', from_port: '2', to_component: 'c1', to_port: '+', points: [] },
      { id: 'w3', from_component: 'c1', from_port: '-', to_component: 'm1', to_port: 'S', points: [] },
      { id: 'w4', from_component: 'm1', from_port: 'S', to_component: 'gnd1', to_port: 'G', points: [] },
    ];

    const netlist = generateSpiceNetlist(realCatalogComps, realConns);
    expect(netlist).toContain('DC 24');
    expect(netlist).toContain('4700');
    expect(netlist).toContain('22u');
    expect(netlist).toContain('MMOD_NMOS');
    expect(netlist).toContain('VTO=2.5');
    // Multi-hop ground net (c1:- -> m1:S -> gnd1:G) must resolve to SPICE reference node 0
    expect(netlist).toMatch(/C3 N\d+ 0 22u/);

    // PCB engine maps the real MCU module and MOSFET footprints while filtering the hydraulic actuator
    const pcbFiltered = buildPcbLayoutFromCircuit(realCatalogComps, realConns, {
      excludeFluidComponents: true,
    });
    expect(pcbFiltered.filteredFluidCount).toBe(1);
    expect(pcbFiltered.usingSyntheticFallback).toBe(false);
    expect(pcbFiltered.footprints.length).toBe(realCatalogComps.length - 1);
    expect(pcbFiltered.footprints.find((f) => f.compId === 'mcu1')?.packageStyle).toBe('MCU-MODULE');
    expect(pcbFiltered.footprints.find((f) => f.compId === 'm1')?.packageStyle).toBe('TO-220');
    expect(pcbFiltered.drc.passed).toBe(true);
  });

  it('synthesizes routed 2-layer copper traces and quick-load preset bar when active canvas has only fluid components', () => {
    const fluidOnlyComps: CircuitComponent[] = [
      { id: 'c1', type: 'compressor', name: 'Comp', x: 0, y: 0, width: 60, height: 60, rotation: 0, properties: {} },
      { id: 'c2', type: 'double_acting_cylinder', name: 'Cyl', x: 120, y: 0, width: 100, height: 50, rotation: 0, properties: {} },
    ];
    const fluidOnlyConns: CircuitConnection[] = [
      { id: 'f1', from_component: 'c1', from_port: 'OUT', to_component: 'c2', to_port: 'A', points: [] },
    ];

    const pcbFallback = buildPcbLayoutFromCircuit(fluidOnlyComps, fluidOnlyConns, {
      excludeFluidComponents: true,
    });
    expect(pcbFallback.usingSyntheticFallback).toBe(true);
    expect(pcbFallback.filteredFluidCount).toBe(2);
    expect(pcbFallback.footprints.length).toBeGreaterThan(0);
    expect(pcbFallback.nets.length).toBeGreaterThan(0);
    expect(pcbFallback.traces.length).toBeGreaterThan(0);
    expect(pcbFallback.usingSyntheticFallback).toBe(true);

    const fluidHtml = renderToStaticMarkup(
      React.createElement(SpicePcbWorkbenchModal, {
        open: true,
        initialTab: 'pcb',
        circuitName: 'Pneumatic Only Circuit',
        components: fluidOnlyComps,
        connections: fluidOnlyConns,
        onClose: () => {},
      })
    );
    expect(fluidHtml).toContain('workbench-fluid-fallback-notice');
    expect(fluidHtml).toContain('quick-load-esp32-circuit-btn');
    expect(fluidHtml).toContain('quick-load-kicad-pcb-btn');
    expect(fluidHtml).toContain('workbench-quick-load-toggle-btn');
  });
});




describe('KiCad Electrical Rule Check', () => {
  it('reports output contention separately from geometric PCB DRC', () => {
    const outputComponents: CircuitComponent[] = [
      { id: 'plc1', type: 'plc_8i8o', name: 'PLC-A', x: 0, y: 0, width: 60, height: 40, rotation: 0, properties: {} },
      { id: 'plc2', type: 'plc_8i8o', name: 'PLC-B', x: 100, y: 0, width: 60, height: 40, rotation: 0, properties: {} },
    ];
    const outputConnections: CircuitConnection[] = [
      { id: 'w1', from_component: 'plc1', from_port: 'Q0.0', to_component: 'plc2', to_port: 'Q0.0', points: [] },
    ];
    const report = runKiCadErc({
      name: 'ERC output conflict',
      components: outputComponents,
      connections: outputConnections,
    });

    expect(report.violations.some((violation) => violation.code === 'OUTPUT_OUTPUT_CONFLICT')).toBe(true);
    expect(report.errorCount).toBeGreaterThan(0);
    expect(report.passed).toBe(false);
  });
});

describe('PCB Gerber dynamic trace apertures', () => {
  it('exports actual circle, rectangle and oval pad apertures and expanded mask openings', () => {
    const layout: PcbLayoutResult = {
      config: {
        ...createDefaultPcbBoardConfig('Gerber_Pad_Aperture_Unit'),
        widthMm: 40,
        heightMm: 30,
      },
      footprints: [{
        compId: 'fixture',
        designator: 'J1',
        compName: 'Pad Aperture Fixture',
        compType: 'connector',
        packageStyle: 'TERM-2',
        xMm: 20,
        yMm: 15,
        widthMm: 12,
        heightMm: 5,
        rotationDeg: 90,
        pads: [
          {
            id: 'fixture:circle', pinNumber: 1, portLabel: '1', netName: 'N1',
            xMm: 15, yMm: 15, shape: 'circle', widthMm: 1.25, heightMm: 1.25, drillMm: 0.7,
          },
          {
            id: 'fixture:rect', pinNumber: 2, portLabel: '2', netName: 'N2',
            xMm: 20, yMm: 15, shape: 'rect', widthMm: 1.4, heightMm: 1.8, drillMm: 0,
          },
          {
            id: 'fixture:oval', pinNumber: 3, portLabel: '3', netName: 'N3',
            xMm: 25, yMm: 15, shape: 'oval', widthMm: 2.2, heightMm: 1.1, drillMm: 0,
          },
          {
            id: 'fixture:npth', pinNumber: 4, portLabel: '4', netName: null,
            xMm: 10, yMm: 10, shape: 'circle', widthMm: 1.4, heightMm: 1.4, drillMm: 0.7,
            drillType: 'non-plated',
          },
        ],
      }],
      nets: [
        { netName: 'N1', isPowerOrGround: false, padIds: ['fixture:circle'] },
        { netName: 'N2', isPowerOrGround: false, padIds: ['fixture:rect'] },
        { netName: 'N3', isPowerOrGround: false, padIds: ['fixture:oval'] },
      ],
      traces: [{
        id: 'fixture-trace',
        netName: 'N1',
        layer: 'F.Cu',
        widthMm: 0.42,
        points: [{ xMm: 15, yMm: 15 }, { xMm: 17, yMm: 15 }],
      }],
      vias: [],
      mountingHoles: [],
      drc: {
        passed: true,
        errorCount: 0,
        warningCount: 0,
        routedNetCount: 0,
        totalNetCount: 0,
        routedCompletionPct: 100,
        totalTraceLengthMm: 2,
        viaCount: 0,
        violations: [],
      },
      usingSyntheticFallback: false,
      unmappedPins: [],
    };
    const files = exportGerberBundle(layout);
    const topCopper = files.find((file) => file.filename.endsWith('.GTL'))!;
    const bottomCopper = files.find((file) => file.filename.endsWith('.GBL'))!;
    const topMask = files.find((file) => file.filename.endsWith('.GTS'))!;
    const bottomMask = files.find((file) => file.filename.endsWith('.GBS'))!;
    expect(topCopper.content).toContain('C,1.250*%');
    expect(topCopper.content).toContain('R,1.400X1.800*%');
    expect(topCopper.content).toContain('O,2.200X1.100*%');
    expect(topCopper.content).toContain('D03*');
    expect(topCopper.content).toContain('%LR90*%');
    expect(topCopper.content).toContain('X150000Y-200000D03*');
    expect(bottomCopper.content).toContain('C,1.250*%');
    expect(bottomCopper.content).toContain('X150000Y150000D03*');
    expect(bottomCopper.content).not.toContain('X200000Y150000D03*');
    expect(bottomCopper.content).not.toContain('X250000Y150000D03*');
    expect(topMask.content).toContain('C,1.450*%');
    expect(topMask.content).toContain('R,1.600X2.000*%');
    expect(topMask.content).toContain('O,2.400X1.300*%');
    expect(topMask.content).toContain('%LR90*%');
    expect(topMask.content).toContain('X150000Y-200000D03*');
    expect(bottomMask.content).toContain('C,1.450*%');
    expect(bottomMask.content).not.toContain('R,1.600X2.000*%');
    expect(bottomMask.content).not.toContain('O,2.400X1.300*%');
    expect((bottomMask.content.match(/D03\*/g) ?? []).length).toBe(1);
    expect(bottomMask.content).toContain('X150000Y150000D03*');
    const pth = files.find((file) => file.filename.endsWith('_PTH.DRL'))!;
    const npth = files.find((file) => file.filename.endsWith('_NPTH.DRL'))!;
    expect(pth.content).toContain('T01C0.700');
    expect(pth.content).toContain('X15.000Y15.000');
    const parsedTools = new Map([...pth.content.matchAll(/^T([0-9]+)C([0-9.]+)$/gm)].map((match) => [match[1], Number(match[2])]));
    let activeTool = '';
    const parsedHits: Array<{ tool: string; x: number; y: number }> = [];
    for (const line of pth.content.split('\n')) {
      const selection = line.match(/^T([0-9]+)$/);
      const hit = line.match(/^X(-?[0-9.]+)Y(-?[0-9.]+)$/);
      if (selection) activeTool = selection[1];
      else if (hit) parsedHits.push({ tool: activeTool, x: Number(hit[1]), y: Number(hit[2]) });
    }
    expect(parsedTools.get('01')).toBe(0.7);
    expect(parsedHits).toContainEqual({ tool: '01', x: 15, y: 15 });
    expect(npth.content).toContain('T01C0.700');
    expect(npth.content).toContain('X10.000Y10.000');
    expect(npth.content).not.toContain('X15.000Y15.000');
    expect(topCopper.content).not.toContain('X100000Y100000D03*');
    expect(topMask.content).not.toContain('X100000Y100000D03*');
    const dCodeDefinitions = [...topCopper.content.matchAll(/%ADD([0-9]+)/g)];
    expect(new Set(dCodeDefinitions.map((match) => match[1])).size).toBe(dCodeDefinitions.length);
    layout.vias = [{ id: 'duplicate-via', netName: 'N1', xMm: 15, yMm: 15, outerDiaMm: 0.9, drillDiaMm: 0.45 }];
    expect(() => exportGerberBundle(layout)).toThrow('duplicate drill hit');
    layout.vias = [];
    layout.fabricationBlockers = undefined;
    layout.footprints[0].pads[0].widthMm = 1.5;
    expect(() => exportGerberBundle(layout)).toThrow('unequal width and height');
    layout.footprints[0].pads[0].widthMm = 1.25;
    layout.fabricationBlockers = ['unsupported outline'];
    expect(() => exportGerberBundle(layout)).toThrow('unsupported outline');
  });

  it('declares and selects an aperture for every unique generated trace width', () => {
    const preset = CIRCUIT_PRESETS.find((p) => p.id === 'mcu_hydraulic_lcd_press') ?? CIRCUIT_PRESETS[0];
    const layout = buildPcbLayoutFromCircuit(preset.data.components, preset.data.connections, {
      ...createDefaultPcbBoardConfig('Dynamic_Aperture_Test'),
      excludeFluidComponents: true,
      signalTraceWidthMm: 0.47,
      powerTraceWidthMm: 0.93,
    });
    const gerber = exportGerberBundle(layout).find((file) => file.filename.endsWith('.GTL'))!;
    const definitions = [...gerber.content.matchAll(/%ADD(\d+)C,([0-9.]+)\*%/g)];
    const apertureByWidth = new Map(definitions.map((match) => [match[2], match[1]]));
    const widths = [...new Set(layout.traces.map((trace) => Number(trace.widthMm.toFixed(3)).toFixed(3)))];

    expect(widths.length).toBeGreaterThan(0);
    for (const width of widths) {
      const dCode = apertureByWidth.get(width);
      expect(dCode, `missing aperture definition for ${width} mm`).toBeDefined();
      expect(gerber.content).toContain(`D${dCode}*`);
    }
  });
});
