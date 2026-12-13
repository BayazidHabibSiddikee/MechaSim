import { describe, expect, it } from 'vitest';
import {
  buildPcbLayoutFromCircuit,
  createDefaultPcbBoardConfig,
  runPcbDrc,
  type PcbFootprint,
  type PcbLayoutResult,
  type PcbCopperLayer,
  type PcbTraceSegment,
} from '../engine/ultiboardPcbEngine';
import { CIRCUIT_PRESETS } from '../presets/circuits';

const makeFootprint = (compId: string, xMm: number, yMm: number, netName: string): PcbFootprint => ({
  compId,
  designator: compId.toUpperCase(),
  compName: compId,
  compType: 'test',
  packageStyle: 'TERM-2',
  xMm,
  yMm,
  widthMm: 4,
  heightMm: 4,
  rotationDeg: 0,
  pads: [{
    id: `${compId}:1`,
    pinNumber: 1,
    portLabel: '1',
    netName,
    xMm,
    yMm,
    shape: 'circle',
    widthMm: 0.8,
    heightMm: 0.8,
    drillMm: 0,
  }],
});

const makeLayout = (footprints: PcbFootprint[], traces: PcbTraceSegment[]) => {
  const nets = [...new Set(traces.map((trace) => trace.netName))].map((netName) => ({
    netName,
    isPowerOrGround: false,
    padIds: footprints.flatMap((footprint) =>
      footprint.pads.filter((pad) => pad.netName === netName).map((pad) => pad.id)
    ),
  }));
  return {
    config: createDefaultPcbBoardConfig('DRC_Test'),
    footprints,
    nets,
    traces,
    vias: [],
    mountingHoles: [],
  } satisfies Omit<PcbLayoutResult, 'drc'>;
};

describe('PCB geometric DRC', () => {
  it('routes a representative board around keepouts while keeping unknown source pins blocking', () => {
    const preset = CIRCUIT_PRESETS.find((item) => item.id === 'mcu_hydraulic_lcd_press');
    expect(preset).toBeDefined();
    const layout = buildPcbLayoutFromCircuit(preset!.data.components, preset!.data.connections);

    expect(layout.unroutedRoutes).toEqual([]);
    expect(layout.traces.some((trace) => trace.points.length > 2)).toBe(true);
    expect(layout.drc.violations.filter((violation) => violation.ruleCode === 'COPPER_CLEARANCE')).toHaveLength(0);
    expect(layout.unmappedConnections?.length).toBeGreaterThan(0);
    expect(layout.drc.passed).toBe(false);
    expect(layout.drc.routedCompletionPct).toBe(0);
  });

  it('spaces generated footprints by their courtyard and pad envelopes', () => {
    const components = Array.from({ length: 4 }, (_, index) => ({
      id: `mcu_${index + 1}`,
      type: 'esp32_devkit',
      name: `ESP32 ${index + 1}`,
      x: index * 100,
      y: 0,
      width: 50,
      height: 30,
      rotation: 0,
      properties: {},
    }));
    const layout = buildPcbLayoutFromCircuit(components, []);

    expect(layout.drc.violations.filter((violation) =>
      ['CLEARANCE', 'DRILL_OVERLAP', 'EDGE_DIST'].includes(violation.ruleCode)
    )).toEqual([]);
    expect(new Set(layout.footprints.map((footprint) => `${footprint.xMm}:${footprint.yMm}`)).size).toBe(4);
  });

  it('detects unlike-net track crossings on the same copper layer', () => {
    const footprints = [
      makeFootprint('a1', 20, 20, 'A'),
      makeFootprint('a2', 80, 80, 'A'),
      makeFootprint('b1', 20, 80, 'B'),
      makeFootprint('b2', 80, 20, 'B'),
    ];
    const traces: PcbTraceSegment[] = [
      { id: 'route_a', netName: 'A', layer: 'F.Cu', widthMm: 0.35, points: [{ xMm: 20, yMm: 20 }, { xMm: 80, yMm: 80 }] },
      { id: 'route_b', netName: 'B', layer: 'F.Cu', widthMm: 0.35, points: [{ xMm: 20, yMm: 80 }, { xMm: 80, yMm: 20 }] },
    ];

    const drc = runPcbDrc(makeLayout(footprints, traces));

    expect(drc.passed).toBe(false);
    expect(drc.violations.some((violation) =>
      violation.ruleCode === 'COPPER_CLEARANCE' && violation.id.includes('route_a') && violation.id.includes('route_b')
    )).toBe(true);
  });

  it('detects overlapping rotated courtyards instead of relying on footprint center distance', () => {
    const tall = { ...makeFootprint('tall', 40, 35, 'A'), widthMm: 10, heightMm: 42 };
    const nearby = { ...makeFootprint('nearby', 40, 53, 'B'), widthMm: 8, heightMm: 5 };
    const drc = runPcbDrc(makeLayout([tall, nearby], []));

    expect(drc.passed).toBe(false);
    expect(drc.violations.some((violation) =>
      violation.ruleCode === 'CLEARANCE' && violation.id === 'drc_courtyard_overlap_tall_nearby'
    )).toBe(true);
  });

  it('uses rotated courtyard bounds so a tall footprint can clear a neighboring part', () => {
    const rotated = { ...makeFootprint('rotated', 35, 35, 'A'), widthMm: 40, heightMm: 4, rotationDeg: 90 };
    const neighbor = { ...makeFootprint('neighbor', 45, 35, 'B'), widthMm: 4, heightMm: 4 };
    const drc = runPcbDrc(makeLayout([rotated, neighbor], []));

    expect(drc.violations.some((violation) => violation.ruleCode === 'CLEARANCE')).toBe(false);
  });

  it('flags a through-hole pad that enters another footprint courtyard', () => {
    const drilled = makeFootprint('drilled', 20, 20, 'A');
    drilled.pads[0] = { ...drilled.pads[0], xMm: 42, drillMm: 0.8 };
    const neighboring = { ...makeFootprint('neighbor', 42, 20, 'B'), widthMm: 12, heightMm: 12 };
    const drc = runPcbDrc(makeLayout([drilled, neighboring], []));

    expect(drc.passed).toBe(false);
    expect(drc.violations.some((violation) =>
      violation.ruleCode === 'DRILL_OVERLAP' && violation.id === 'drc_drill_courtyard_drilled:1_neighbor'
    )).toBe(true);
  });

  it('allows intersecting copper segments on the same electrical net', () => {
    const footprints = [
      makeFootprint('a1', 20, 20, 'A'),
      makeFootprint('a2', 80, 80, 'A'),
      makeFootprint('a3', 20, 80, 'A'),
      makeFootprint('a4', 80, 20, 'A'),
    ];
    const traces: PcbTraceSegment[] = [
      { id: 'route_a1', netName: 'A', layer: 'F.Cu', widthMm: 0.35, points: [{ xMm: 20, yMm: 20 }, { xMm: 80, yMm: 80 }] },
      { id: 'route_a2', netName: 'A', layer: 'F.Cu', widthMm: 0.35, points: [{ xMm: 20, yMm: 80 }, { xMm: 80, yMm: 20 }] },
    ];

    const drc = runPcbDrc(makeLayout(footprints, traces));

    expect(drc.violations.some((violation) => violation.ruleCode === 'COPPER_CLEARANCE')).toBe(false);
    expect(drc.routedNetCount).toBe(1);
    expect(drc.routedCompletionPct).toBe(100);
  });

  it('rejects a net with a trace that leaves one pad physically disconnected', () => {
    const footprints = [makeFootprint('a1', 20, 20, 'A'), makeFootprint('a2', 80, 80, 'A')];
    const drc = runPcbDrc(makeLayout(footprints, [
      { id: 'partial_route', netName: 'A', layer: 'F.Cu', widthMm: 0.35,
        points: [{ xMm: 20, yMm: 20 }, { xMm: 60, yMm: 20 }] },
    ]));

    expect(drc.passed).toBe(false);
    expect(drc.routedNetCount).toBe(0);
    expect(drc.routedCompletionPct).toBe(0);
    expect(drc.violations.some((violation) => violation.id === 'drc_connectivity_A' && /2 separate copper groups/.test(violation.message))).toBe(true);
  });

  it('counts through-hole pads and a via as a continuous cross-layer connection', () => {
    const footprints = [makeFootprint('a1', 20, 50, 'A'), makeFootprint('a2', 50, 80, 'A')].map((footprint) => ({
      ...footprint,
      pads: footprint.pads.map((pad) => ({ ...pad, drillMm: 0.8, copperLayers: ['F.Cu', 'B.Cu'] as PcbCopperLayer[] })),
    }));
    const layout = makeLayout(footprints, [
      { id: 'front', netName: 'A', layer: 'F.Cu', widthMm: 0.35, points: [{ xMm: 20, yMm: 50 }, { xMm: 50, yMm: 50 }] },
      { id: 'back', netName: 'A', layer: 'B.Cu', widthMm: 0.35, points: [{ xMm: 50, yMm: 50 }, { xMm: 50, yMm: 80 }] },
    ]);
    const missingVia = runPcbDrc({ ...layout, vias: [] });
    expect(missingVia.routedNetCount).toBe(0);
    expect(missingVia.violations.some((violation) => violation.id === 'drc_connectivity_A')).toBe(true);
    const drc = runPcbDrc({
      ...layout,
      vias: [{ id: 'via_1', netName: 'A', xMm: 50, yMm: 50, outerDiaMm: 0.9, drillDiaMm: 0.45 }],
    });

    expect(drc.routedNetCount).toBe(1);
    expect(drc.routedCompletionPct).toBe(100);
    expect(drc.violations.some((violation) => violation.id === 'drc_connectivity_A')).toBe(false);
  });

  it('detects a routed track passing through a foreign pad', () => {
    const foreignPad = makeFootprint('b1', 50, 50, 'B');
    const footprints = [
      makeFootprint('a1', 20, 50, 'A'),
      makeFootprint('a2', 80, 50, 'A'),
      foreignPad,
    ];
    const traces: PcbTraceSegment[] = [
      { id: 'route_a', netName: 'A', layer: 'F.Cu', widthMm: 0.35, points: [{ xMm: 20, yMm: 50 }, { xMm: 80, yMm: 50 }] },
    ];

    const drc = runPcbDrc(makeLayout(footprints, traces));

    expect(drc.violations.some((violation) =>
      violation.ruleCode === 'COPPER_CLEARANCE' && violation.id.includes(foreignPad.pads[0].id)
    )).toBe(true);
  });

  it('detects foreign-net vias colliding with copper and mounting-hole keepouts', () => {
    const footprints = [makeFootprint('a1', 20, 50, 'A'), makeFootprint('a2', 80, 50, 'A')];
    const base = makeLayout(footprints, [
      { id: 'route_a', netName: 'A', layer: 'F.Cu', widthMm: 0.35, points: [{ xMm: 20, yMm: 50 }, { xMm: 80, yMm: 50 }] },
    ]);
    const drc = runPcbDrc({
      ...base,
      vias: [
        { id: 'via_crossing', netName: 'B', xMm: 50, yMm: 50, outerDiaMm: 0.9, drillDiaMm: 0.45 },
        { id: 'via_hole', netName: 'C', xMm: 5, yMm: 5, outerDiaMm: 0.9, drillDiaMm: 0.45 },
      ],
      mountingHoles: [{ id: 'mounting_hole', xMm: 5, yMm: 5, drillDiaMm: 3.2, annularDiaMm: 6 }],
    });

    expect(drc.violations.some((violation) => violation.id.startsWith('drc_via_track_clearance_via_crossing'))).toBe(true);
    expect(drc.violations.some((violation) => violation.id === 'drc_via_hole_clearance_via_hole_mounting_hole')).toBe(true);
  });

  it('blocks undersized boards when the router cannot find a legal path', () => {
    const components = [
      { id: 'r1', type: 'resistor', name: 'R1', x: 0, y: 0, width: 50, height: 30, rotation: 0, properties: {} },
      { id: 'r2', type: 'resistor', name: 'R2', x: 100, y: 0, width: 50, height: 30, rotation: 0, properties: {} },
    ];
    const layout = buildPcbLayoutFromCircuit(components, [{
      id: 'w1', from_component: 'r1', from_port: '1', to_component: 'r2', to_port: '2', points: [],
    }], {
      widthMm: 16,
      heightMm: 12,
      clearanceMinMm: 2,
      signalTraceWidthMm: 1.4,
      powerTraceWidthMm: 1.4,
    });

    expect(layout.unroutedRoutes).toHaveLength(1);
    expect(layout.drc.passed).toBe(false);
    expect(layout.drc.routedCompletionPct).toBe(0);
    expect(layout.drc.violations.some((violation) => violation.ruleCode === 'UNROUTED_NET')).toBe(true);
  });
});
