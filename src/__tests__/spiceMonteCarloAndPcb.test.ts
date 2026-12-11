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
  runPcbDrc,
  PcbLayoutResult,
} from '../engine/ultiboardPcbEngine';
import { SpicePcbWorkbenchModal } from '../components/SpicePcbWorkbenchModal';
import { CircuitComponent, CircuitConnection } from '../types/circuit';
import { runKiCadErc } from '../core/ecad/kicadBridge';
import { findObstacleAwarePcbRoute } from '../core/ecad/pcbObstacleRouter';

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

function pcbFailedRouteDiagnostics(
  layout: ReturnType<typeof buildPcbLayoutFromCircuit>,
  violations: Array<{ ruleCode: string; message: string }>
) {
  const failedNames = layout.nets
    .filter((net) => violations.some((violation) =>
      violation.ruleCode === 'UNROUTED_NET' && violation.message.includes(`Net ${net.netName} `)
    ))
    .map((net) => net.netName);
  const padById = new Map(layout.footprints.flatMap((fp) => fp.pads).map((pad) => [pad.id, {
    id: pad.id, xMm: pad.xMm, yMm: pad.yMm, drillMm: pad.drillMm,
    widthMm: pad.widthMm, heightMm: pad.heightMm, shape: pad.shape, netName: pad.netName,
    designator: layout.footprints.find((fp) => fp.pads.some((item) => item.id === pad.id))?.designator,
  }]));
  return failedNames.map((netName) => {
    const net = layout.nets.find((item) => item.netName === netName)!;
    const adjacentPads = net.padIds.map((id) => padById.get(id)).filter(Boolean);
    const traceWidth = net.isPowerOrGround ? layout.config.powerTraceWidthMm : layout.config.signalTraceWidthMm;
    const routeAttempts = adjacentPads.slice(0, -1).map((start, index) => {
      const end = adjacentPads[index + 1]!;
      const layers = start!.drillMm > 0 && end.drillMm > 0 ? ['F.Cu', 'B.Cu'] as const : ['F.Cu'] as const;
      return {
        from: start!.id, to: end.id,
        layers: layers.map((layer) => {
          const allPads = layout.footprints.flatMap((fp) => fp.pads);
          const keepouts = layout.mountingHoles.map((hole) => ({
            xMm: hole.xMm, yMm: hole.yMm, radiusMm: hole.annularDiaMm / 2,
          }));
          const attempt = (pads: typeof allPads, traces: typeof layout.traces, routeKeepouts: typeof keepouts) =>
            findObstacleAwarePcbRoute({
              widthMm: layout.config.widthMm,
              heightMm: layout.config.heightMm,
              gridPitchMm: layout.config.gridPitchMm,
              clearanceMm: layout.config.clearanceMinMm,
              traceWidthMm: traceWidth,
              routingAngleMode: layout.config.routingAngleMode,
              layer,
              netName,
              start: start!,
              end,
              pads,
              traces,
              vias: layout.vias,
              keepouts: routeKeepouts,
            }) !== null;
          return {
            layer,
            routeExists: attempt(allPads, layout.traces, keepouts),
            withoutTracks: attempt(allPads, [], keepouts),
            withoutForeignPads: attempt(allPads.filter((pad) => pad.netName === netName), layout.traces, keepouts),
            withoutKeepouts: attempt(allPads, layout.traces, []),
            withoutAllObstacles: attempt(allPads.filter((pad) => pad.netName === netName), [], []),
          };
        }),
      };
    });
    const nearbyPads = layout.footprints.flatMap((fp) => fp.pads)
      .filter((pad) => pad.netName !== netName)
      .map((pad) => ({
        ...pad,
        designator: layout.footprints.find((fp) => fp.pads.some((item) => item.id === pad.id))?.designator,
        nearestEndpointDistanceMm: Math.min(...adjacentPads.map((endpoint) =>
          Math.hypot(endpoint!.xMm - pad.xMm, endpoint!.yMm - pad.yMm)
        )),
      }))
      .filter((pad) => pad.nearestEndpointDistanceMm <= 8)
      .sort((a, b) => a.nearestEndpointDistanceMm - b.nearestEndpointDistanceMm)
      .slice(0, 24)
      .map(({ id, designator, netName: padNet, xMm, yMm, widthMm, heightMm, drillMm, nearestEndpointDistanceMm }) => ({
        id, designator, netName: padNet, xMm, yMm, widthMm, heightMm, drillMm, nearestEndpointDistanceMm,
      }));
    return {
      netName,
      pads: adjacentPads,
      nearbyPads,
      routeAttempts,
      traces: layout.traces.filter((trace) => trace.netName === netName).map((trace) => ({
        layer: trace.layer, widthMm: trace.widthMm, points: trace.points,
      })),
    };
  });
}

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
    expect(drc.routedNetCount, JSON.stringify({ violations: drc.violations, failedRoutes: pcbFailedRouteDiagnostics(layout, drc.violations) })).toBe(drc.totalNetCount);
    expect(drc.totalTraceLengthMm).toBeGreaterThan(0);
    expect(drc.passed, JSON.stringify({ ...drc, failedRoutes: pcbFailedRouteDiagnostics(layout, drc.violations) })).toBe(true);

    const gerbers = exportGerberBundle(layout);
    expect(gerbers.length).toBe(9);

    const gtl = gerbers.find((g) => g.filename.endsWith('.GTL'));
    const gbl = gerbers.find((g) => g.filename.endsWith('.GBL'));
    const pth = gerbers.find((g) => g.filename.endsWith('_PTH.DRL'));
    const npth = gerbers.find((g) => g.filename.endsWith('_NPTH.DRL'));
    const topMask = gerbers.find((g) => g.filename.endsWith('.GTS'));
    const bottomMask = gerbers.find((g) => g.filename.endsWith('.GBS'));
    const cpl = gerbers.find((g) => g.filename.endsWith('.csv'));

    expect(gtl?.content).toContain('%FSLAX24Y24*%');
    expect(gtl?.content).toContain('M02*');
    expect(gbl?.content).toContain('Bottom Copper (B.Cu)');
    expect(pth?.content).toContain('PTH Excellon');
    expect(pth?.content).toContain('M48');
    expect(pth?.content).toContain('M30');
    expect(npth?.content).toContain('NPTH Excellon');
    expect(npth?.content).toContain('C3.200');
    expect(npth?.content).toContain('M30');
    expect(topMask?.content).toContain('%ADD');
    expect(topMask?.content).toContain('Top Solder Mask');
    expect(bottomMask?.content).toContain('%ADD');
    expect(bottomMask?.content).toContain('Bottom Solder Mask');
    expect(cpl?.content).toContain('Designator,Component,Package,Mid X (mm),Mid Y (mm),Layer,Rotation');
  });
});

describe('SpicePcbWorkbenchModal UI Rendering', () => {
  it('keeps the PCB Gerber panel stable and explains blocked fabrication export', () => {
    const html = renderToStaticMarkup(
      React.createElement(SpicePcbWorkbenchModal, {
        open: true,
        initialTab: 'pcb',
        circuitName: 'Empty Board',
        components: [],
        connections: [],
        onClose: () => {},
      })
    );
    expect(html).toContain('pcb-gerber-export-blocked');
    expect(html).toContain('Fabrication export blocked');
    expect(html).toContain('pcb-export-all-gerbers-btn');
  });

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

describe('Obstacle-aware autorouting integration', () => {
  it('keeps two deliberately crossing nets electrically separate on a crowded two-footprint layout', () => {
    const components: CircuitComponent[] = [
      { id: 'ra', type: 'resistor', name: 'R-A', x: 0, y: 0, width: 48, height: 32, rotation: 0, properties: {} },
      { id: 'rb', type: 'resistor', name: 'R-B', x: 100, y: 0, width: 48, height: 32, rotation: 0, properties: {} },
    ];
    const connections: CircuitConnection[] = [
      { id: 'cross-a', from_component: 'ra', from_port: 'p1', to_component: 'rb', to_port: 'p2', points: [] },
      { id: 'cross-b', from_component: 'ra', from_port: 'p2', to_component: 'rb', to_port: 'p1', points: [] },
    ];
    const layout = buildPcbLayoutFromCircuit(components, connections, {
      ...createDefaultPcbBoardConfig('Crossing_Nets_Autorouter'),
      widthMm: 120,
      heightMm: 85,
      clearanceMinMm: 0.25,
      signalTraceWidthMm: 0.35,
      routingAngleMode: '45deg',
    });

    expect(layout.nets).toHaveLength(2);
    expect(layout.traces).toHaveLength(2);
    expect(new Set(layout.traces.map((trace) => trace.netName)).size).toBe(2);

    // The geometric DRC below is the authoritative check that the crossing
    // requests were separated; route length and layer choice are optimizer details.

    for (const trace of layout.traces) {
      expect(trace.points.length).toBeGreaterThanOrEqual(2);
      expect(trace.points.every((point) =>
        point.xMm >= 0 && point.yMm >= 0 &&
        point.xMm <= layout.config.widthMm && point.yMm <= layout.config.heightMm
      )).toBe(true);
    }
    const report = runPcbDrc(layout);
    expect(report.routedNetCount).toBe(2);
    expect(report.violations.filter((violation) => violation.ruleCode === 'COPPER_CLEARANCE')).toHaveLength(0);
  });
});

describe('PCB Gerber dynamic trace apertures', () => {
  it('exports circle, rectangle and oval apertures from a router-independent board fixture', () => {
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
        rotationDeg: 0,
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
      fabricationBlockers: [],
    };
    const files = exportGerberBundle(layout);
    const topCopper = files.find((file) => file.filename.endsWith('.GTL'))!;
    const bottomCopper = files.find((file) => file.filename.endsWith('.GBL'))!;
    const topMask = files.find((file) => file.filename.endsWith('.GTS'))!;
    expect(topCopper.content).toContain('%ADD');
    expect(topCopper.content).toContain('C,1.250*%');
    expect(topCopper.content).toContain('R,1.400X1.800*%');
    expect(topCopper.content).toContain('O,2.200X1.100*%');
    expect(topCopper.content).toContain('D03*');
    expect(bottomCopper.content).toContain('C,1.250*%');
    // Shared aperture definitions may be declared even when a particular
    // layer does not flash those SMD pads; verify layer use, not declarations.
    expect(bottomCopper.content).not.toContain('X200000Y150000D03*');
    expect(bottomCopper.content).not.toContain('X250000Y150000D03*');
    expect(topMask.content).toContain('C,1.450*%');
    expect(topMask.content).toContain('R,1.600X2.000*%');
    expect(topMask.content).toContain('O,2.400X1.300*%');
  });

  it('exports actual pad apertures and every physical drill diameter', () => {
    const preset = CIRCUIT_PRESETS.find((p) => p.id === 'mcu_hydraulic_lcd_press') ?? CIRCUIT_PRESETS[0];
    const layout = buildPcbLayoutFromCircuit(preset.data.components, preset.data.connections, {
      ...createDefaultPcbBoardConfig('Pad_Aperture_Drill_Test'),
      excludeFluidComponents: true,
    });
    const report = runPcbDrc(layout);
    expect(report.passed, JSON.stringify({ violations: report.violations, failedRoutes: pcbFailedRouteDiagnostics(layout, report.violations) })).toBe(true);
    const rotatedFootprint = layout.footprints[0];
    rotatedFootprint.rotationDeg = 90;
    const expectedSilkX = Math.round((rotatedFootprint.xMm - rotatedFootprint.heightMm / 2) * 10000);
    const expectedSilkY = Math.round((rotatedFootprint.yMm + rotatedFootprint.widthMm / 2) * 10000);
    const files = exportGerberBundle(layout);
    const silk = files.find((file) => file.filename.endsWith('.GTO'))!;
    expect(silk.content).toContain(`X${expectedSilkX}Y${expectedSilkY}D02*`);
    const topCopper = files.find((file) => file.filename.endsWith('.GTL'))!;
    const topMask = files.find((file) => file.filename.endsWith('.GTS'))!;
    const bottomMask = files.find((file) => file.filename.endsWith('.GBS'))!;
    const pthDrill = files.find((file) => file.filename.endsWith('_PTH.DRL'))!;
    const npthDrill = files.find((file) => file.filename.endsWith('_NPTH.DRL'))!;
    const pads = layout.footprints.flatMap((footprint) => footprint.pads);
    const rectangularPad = pads.find((pad) => pad.shape === 'rect');
    const ovalPad = pads.find((pad) => pad.shape === 'oval');
    if (rectangularPad) {
      expect(topCopper.content).toContain(`R,${rectangularPad.widthMm.toFixed(3)}X${rectangularPad.heightMm.toFixed(3)}*%`);
    }
    if (ovalPad) {
      expect(topCopper.content).toContain(`O,${ovalPad.widthMm.toFixed(3)}X${ovalPad.heightMm.toFixed(3)}*%`);
    }
    if (rectangularPad) {
      expect(topMask.content).toContain(`R,${(rectangularPad.widthMm + 0.2).toFixed(3)}X${(rectangularPad.heightMm + 0.2).toFixed(3)}*%`);
    }
    expect((topMask.content.match(/D03\*/g) ?? []).length).toBe(pads.length);
    expect((bottomMask.content.match(/D03\*/g) ?? []).length).toBe(pads.filter((pad) => pad.drillMm > 0).length);
    const actualPthTools = [...pthDrill.content.matchAll(/^T\d+C([0-9.]+)/gm)].map((match) => Number(match[1]).toFixed(3));
    const actualNpthTools = [...npthDrill.content.matchAll(/^T\d+C([0-9.]+)/gm)].map((match) => Number(match[1]).toFixed(3));
    const expectedPthTools = [...new Set([
      ...pads.filter((pad) => pad.drillMm > 0).map((pad) => pad.drillMm),
      ...layout.vias.map((via) => via.drillDiaMm),
    ].map((diameter) => Number(diameter.toFixed(3)).toFixed(3)))].sort((a, b) => Number(a) - Number(b));
    const expectedNpthTools = [...new Set(
      layout.mountingHoles.map((hole) => Number(hole.drillDiaMm.toFixed(3)).toFixed(3))
    )].sort((a, b) => Number(a) - Number(b));
    expect(actualPthTools).toEqual(expectedPthTools);
    expect(actualNpthTools).toEqual(expectedNpthTools);
  });

  it('declares and selects an aperture for every unique trace width in the layout', () => {
    // This is an exporter contract test: use a small deterministic board so
    // A* routing performance cannot make a Gerber aperture test time out.
    const layout: PcbLayoutResult = {
      config: {
        ...createDefaultPcbBoardConfig('Dynamic_Aperture_Test'),
        widthMm: 40,
        heightMm: 30,
      },
      footprints: [{
        compId: 'fixture',
        designator: 'J1',
        compName: 'Aperture Fixture',
        compType: 'connector',
        packageStyle: 'TERM-2',
        xMm: 5,
        yMm: 5,
        widthMm: 4,
        heightMm: 4,
        rotationDeg: 0,
        pads: [{
          id: 'fixture:pad',
          pinNumber: 1,
          portLabel: '1',
          netName: 'N1',
          xMm: 5,
          yMm: 5,
          shape: 'circle',
          widthMm: 1.25,
          heightMm: 1.25,
          drillMm: 0.7,
        }],
      }],
      nets: [{ netName: 'N1', isPowerOrGround: false, padIds: ['fixture:pad'] }],
      traces: [
        {
          id: 'signal-width',
          netName: 'N1',
          layer: 'F.Cu',
          widthMm: 0.47,
          points: [{ xMm: 5, yMm: 5 }, { xMm: 10, yMm: 5 }],
        },
        {
          id: 'power-width',
          netName: 'N1',
          layer: 'F.Cu',
          widthMm: 0.93,
          points: [{ xMm: 5, yMm: 5 }, { xMm: 5, yMm: 10 }],
        },
      ],
      vias: [],
      mountingHoles: [],
      drc: {
        passed: true,
        errorCount: 0,
        warningCount: 0,
        routedNetCount: 1,
        totalNetCount: 1,
        routedCompletionPct: 100,
        totalTraceLengthMm: 10,
        viaCount: 0,
        violations: [],
      },
      usingSyntheticFallback: false,
      unmappedPins: [],
    };
    const gerber = exportGerberBundle(layout).find((file) => file.filename.endsWith('.GTL'))!;
    const definitions = [...gerber.content.matchAll(/%ADD(\\d+)C,([0-9.]+)\\*%/g)];
    const apertureByWidth = new Map(definitions.map((match) => [match[2], match[1]]));
    const widths = [...new Set(layout.traces.map((trace) => Number(trace.widthMm.toFixed(3)).toFixed(3)))];

    expect(widths).toEqual(['0.470', '0.930']);
    for (const width of widths) {
      const dCode = apertureByWidth.get(width);
      expect(dCode, `missing aperture definition for ${width} mm`).toBeDefined();
      const selection = `D${dCode}*\\n`;
      expect(gerber.content).toContain(selection);
    }
    expect(gerber.content).toContain('D10*\\nX50000Y50000D02*');
    expect(gerber.content).toContain('D11*\\nX50000Y50000D02*');
  });
});
