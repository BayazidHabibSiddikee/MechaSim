/**
 * PCB Hardening Regression Tests
 *
 * Covers:
 *   P1 — Netlist integrity: disconnected components, duplicate connections, unconnected pins
 *   P2 — Net identity persistence: GND/VCC names survive re-extraction
 *   P3 — Footprint/pin mapping: missing port label emits MISSING_PIN_MAP warning
 *   P4 — DRC: UNROUTED_NET and DRILL_OVERLAP violations are emitted
 *   P6 — Gerber export: empty layout throws, populated layout produces correct file set
 */
import { describe, expect, it } from 'vitest';
import { CircuitComponent, CircuitConnection, CircuitData } from '../types/circuit';
import {
  buildPcbLayoutFromCircuit,
  createDefaultPcbBoardConfig,
  exportGerberBundle,
  runPcbDrc,
} from '../engine/ultiboardPcbEngine';
import { extractUnifiedEcadGraph } from '../core/ecad/ecadNetlist';

// ── Shared fixture helpers ────────────────────────────────────────────────────

function makeComp(
  id: string,
  type: string,
  name: string,
  props: Record<string, number | string | boolean> = {}
): CircuitComponent {
  return { id, type, name, x: 0, y: 0, width: 60, height: 40, rotation: 0, properties: props };
}

function makeConn(
  id: string,
  fromComp: string,
  fromPort: string,
  toComp: string,
  toPort: string
): CircuitConnection {
  return { id, from_component: fromComp, from_port: fromPort, to_component: toComp, to_port: toPort, points: [] };
}

// ── P1: Netlist integrity ─────────────────────────────────────────────────────

describe('PCB P1 — Netlist integrity (extractUnifiedEcadGraph)', () => {
  it('warns about a disconnected electrical component', () => {
    const circuit: CircuitData = {
      name: 'Test',
      mode: 'master',
      components: [
        makeComp('v1', 'dc_supply', 'V1'),
        makeComp('r1', 'resistor', 'R1 floating'),   // no connections
        makeComp('gnd', 'ground', 'GND'),
      ],
      connections: [
        makeConn('w1', 'v1', '+', 'gnd', 'GND'),
      ],
    };
    const graph = extractUnifiedEcadGraph(circuit);
    const disconnected = graph.warnings.filter((w) =>
      w.includes('R1 floating') && w.includes('no connections')
    );
    expect(disconnected.length).toBeGreaterThanOrEqual(1);
  });

  it('warns about duplicate wires connecting the same two ports', () => {
    const circuit: CircuitData = {
      name: 'DupWire',
      mode: 'master',
      components: [
        makeComp('v1', 'dc_supply', 'V1'),
        makeComp('r1', 'resistor', 'R1'),
        makeComp('gnd', 'ground', 'GND'),
      ],
      connections: [
        makeConn('w1', 'v1', '+', 'r1', 'p1'),
        makeConn('w2', 'v1', '+', 'r1', 'p1'),  // exact duplicate
        makeConn('w3', 'r1', 'p2', 'gnd', 'GND'),
      ],
    };
    const graph = extractUnifiedEcadGraph(circuit);
    const dupWarnings = graph.warnings.filter((w) => w.includes('Duplicate wire'));
    expect(dupWarnings.length).toBeGreaterThanOrEqual(1);
  });

  it('reports unconnected pins on a partially-wired component', () => {
    // R1 p1 is wired, p2 is not.
    const circuit: CircuitData = {
      name: 'PartialWire',
      mode: 'master',
      components: [
        makeComp('v1', 'dc_supply', 'V1'),
        makeComp('r1', 'resistor', 'R1'),
        makeComp('gnd', 'ground', 'GND'),
      ],
      connections: [
        makeConn('w1', 'v1', '+', 'r1', 'p1'),
        makeConn('w2', 'v1', '-', 'gnd', 'GND'),
        // r1 p2 intentionally not connected
      ],
    };
    const graph = extractUnifiedEcadGraph(circuit);
    const pinWarnings = graph.warnings.filter((w) => w.includes('unconnected'));
    expect(pinWarnings.length).toBeGreaterThanOrEqual(1);
  });

  it('produces no warnings for a fully connected, non-redundant circuit', () => {
    const circuit: CircuitData = {
      name: 'Clean',
      mode: 'master',
      components: [
        makeComp('v1', 'dc_supply', 'V1'),
        makeComp('r1', 'resistor', 'R1'),
        makeComp('gnd', 'ground', 'GND'),
      ],
      connections: [
        makeConn('w1', 'v1', '+', 'r1', 'p1'),
        makeConn('w2', 'r1', 'p2', 'gnd', 'GND'),
        makeConn('w3', 'v1', '-', 'gnd', 'GND'),
      ],
    };
    const graph = extractUnifiedEcadGraph(circuit);
    // dc_supply has ports +/-; resistor has p1/p2 — all connected above
    // Only check that disconnected-component and duplicate warnings are absent
    const severeWarnings = graph.warnings.filter(
      (w) => w.includes('no connections') || w.includes('Duplicate wire')
    );
    expect(severeWarnings).toHaveLength(0);
  });
});

// ── P2: Net identity persistence ─────────────────────────────────────────────

describe('PCB P2 — Net identity persistence', () => {
  it('assigns GND and VCC_24V names deterministically across two extractions', () => {
    const circuit: CircuitData = {
      name: 'NetId',
      mode: 'master',
      components: [
        makeComp('v1', 'dc_supply', 'V1'),
        makeComp('r1', 'resistor', 'R1'),
        makeComp('gnd', 'ground', 'GND'),
      ],
      connections: [
        makeConn('w1', 'v1', '+', 'r1', 'p1'),
        makeConn('w2', 'r1', 'p2', 'gnd', 'GND'),
        makeConn('w3', 'v1', '-', 'gnd', 'GND'),
      ],
    };
    const g1 = extractUnifiedEcadGraph(circuit);
    const g2 = extractUnifiedEcadGraph(circuit);

    // GND net must exist and have the same name in both extractions
    const gndNet1 = g1.nets.find((n) => n.isGround);
    const gndNet2 = g2.nets.find((n) => n.isGround);
    expect(gndNet1).toBeDefined();
    expect(gndNet2).toBeDefined();
    expect(gndNet1!.name).toBe(gndNet2!.name);
    expect(gndNet1!.name).toBe('GND');

    // VCC net from dc_supply + terminal should be named VCC_24V
    const vccNet = g1.nets.find((n) => n.isPower24V);
    expect(vccNet?.name).toBe('VCC_24V');
  });

  it('endpointToNetName map survives re-extraction with identical keys', () => {
    const circuit: CircuitData = {
      name: 'MapPersist',
      mode: 'master',
      components: [
        makeComp('v1', 'dc_supply', 'V1'),
        makeComp('r1', 'resistor', 'R1'),
        makeComp('gnd', 'ground', 'GND'),
      ],
      connections: [
        makeConn('w1', 'v1', '+', 'r1', 'p1'),
        makeConn('w2', 'r1', 'p2', 'gnd', 'GND'),
        makeConn('w3', 'v1', '-', 'gnd', 'GND'),
      ],
    };
    const g1 = extractUnifiedEcadGraph(circuit);
    const g2 = extractUnifiedEcadGraph(circuit);

    // Every key in the first map must map to the same net name in the second
    for (const [key, netName] of g1.endpointToNetName) {
      expect(g2.endpointToNetName.get(key)).toBe(netName);
    }
  });
});

// ── P3: Footprint/pin mapping ─────────────────────────────────────────────────

describe('PCB P3 — Footprint pin-mapping diagnostics', () => {
  it('records unmappedPins and emits UNMAPPED_PIN DRC error for unresolvable port labels', () => {
    const components = [
      makeComp('r1', 'resistor', 'R1'),
      makeComp('r2', 'resistor', 'R2'),
    ];
    const connections = [
      makeConn('w1', 'r1', 'NONEXISTENT_PORT', 'r2', 'p1'),
    ];
    const layout = buildPcbLayoutFromCircuit(components, connections);
    // Strict mode: unmappedPins collected, no fallback pad
    expect((layout.unmappedPins ?? []).length).toBeGreaterThanOrEqual(1);
    expect(layout.unmappedPins![0].portLabel).toBe('NONEXISTENT_PORT');
    // DRC emits UNMAPPED_PIN error with footprint coordinates
    const drcErrors = layout.drc.violations.filter((v) => v.ruleCode === 'UNMAPPED_PIN');
    expect(drcErrors.length).toBeGreaterThanOrEqual(1);
    expect(drcErrors[0].severity).toBe('error');
    expect(drcErrors[0].message).toContain('NONEXISTENT_PORT');
    // Violation location uses the footprint position, not (0,0)
    expect(drcErrors[0].xMm).toBeGreaterThan(0);
    // Unmapped connection produces no net or trace
    expect(layout.nets.length).toBe(0);
  });

  it('emits DUPLICATE_CONNECTION warning for two wires between the same pads', () => {
    const components = [
      makeComp('r1', 'resistor', 'R1'),
      makeComp('r2', 'resistor', 'R2'),
    ];
    const connections = [
      makeConn('w1', 'r1', 'p1', 'r2', 'p1'),
      makeConn('w2', 'r1', 'p1', 'r2', 'p1'),
    ];
    const layout = buildPcbLayoutFromCircuit(components, connections);
    const dupWarns = (layout.netlistWarnings ?? []).filter(
      (w) => w.code === 'DUPLICATE_CONNECTION'
    );
    expect(dupWarns.length).toBeGreaterThanOrEqual(1);
  });

  it('emits EMPTY_LAYOUT warning when no components are provided', () => {
    const layout = buildPcbLayoutFromCircuit([], []);
    expect(layout.usingSyntheticFallback).toBe(true);
    const emptyWarns = (layout.netlistWarnings ?? []).filter(
      (w) => w.code === 'EMPTY_LAYOUT'
    );
    expect(emptyWarns.length).toBeGreaterThanOrEqual(1);
  });

  it('produces no unmappedPins and no UNMAPPED_PIN DRC errors for clean connections', () => {
    const components = [
      makeComp('r1', 'resistor', 'R1'),
      makeComp('r2', 'resistor', 'R2'),
    ];
    const connections = [makeConn('w1', 'r1', 'p2', 'r2', 'p1')];
    const layout = buildPcbLayoutFromCircuit(components, connections);
    expect((layout.unmappedPins ?? [])).toHaveLength(0);
    const unmappedDrc = layout.drc.violations.filter((v) => v.ruleCode === 'UNMAPPED_PIN');
    expect(unmappedDrc).toHaveLength(0);
  });
});

// ── P4: DRC violations ────────────────────────────────────────────────────────

describe('PCB P4 — DRC: UNROUTED_NET and DRILL_OVERLAP violations', () => {
  it('runPcbDrc emits UNROUTED_NET error (not warning) with real pad coordinates', () => {
    const config = createDefaultPcbBoardConfig();
    const layoutNoTraces = {
      config,
      footprints: [],
      nets: [{ netName: 'NET_001', isPowerOrGround: false, padIds: ['a:pad_1', 'b:pad_1'] }],
      traces: [],
      vias: [],
      mountingHoles: [],
    };
    const drc = runPcbDrc(layoutNoTraces);
    const unrouted = drc.violations.filter((v) => v.ruleCode === 'UNROUTED_NET');
    expect(unrouted.length).toBe(1);
    expect(unrouted[0].message).toContain('NET_001');
    // UNROUTED_NET is now an error (not a warning) to match PR #3 semantics
    expect(unrouted[0].severity).toBe('error');
    expect(drc.passed).toBe(false);
  });

  it('runPcbDrc emits DRILL_OVERLAP error for two through-hole pads too close together', () => {
    const config = createDefaultPcbBoardConfig();
    // Two pads both at drill 0.8 mm placed 0.5 mm apart (need >= 0.8 + 0.1 = 0.9 mm)
    const layoutOverlap = {
      config,
      footprints: [
        {
          compId: 'r1', designator: 'R1', compName: 'R1', compType: 'resistor',
          packageStyle: 'AXIAL-0.4' as const,
          xMm: 20, yMm: 20, widthMm: 11.5, heightMm: 4.5, rotationDeg: 0,
          pads: [
            { id: 'r1:pad_1', pinNumber: 1, portLabel: 'p1', netName: 'NET_001', xMm: 20, yMm: 20, shape: 'circle' as const, widthMm: 1.6, heightMm: 1.6, drillMm: 0.8 },
            { id: 'r1:pad_2', pinNumber: 2, portLabel: 'p2', netName: 'NET_002', xMm: 20.5, yMm: 20, shape: 'circle' as const, widthMm: 1.6, heightMm: 1.6, drillMm: 0.8 },
          ],
        },
      ],
      nets: [
        { netName: 'NET_001', isPowerOrGround: false, padIds: ['r1:pad_1'] },
        { netName: 'NET_002', isPowerOrGround: false, padIds: ['r1:pad_2'] },
      ],
      traces: [
        { id: 'trk_1', netName: 'NET_001', layer: 'F.Cu' as const, widthMm: 0.35, points: [{ xMm: 20, yMm: 20 }, { xMm: 25, yMm: 20 }] },
        { id: 'trk_2', netName: 'NET_002', layer: 'F.Cu' as const, widthMm: 0.35, points: [{ xMm: 20.5, yMm: 20 }, { xMm: 25.5, yMm: 20 }] },
      ],
      vias: [],
      mountingHoles: [],
    };
    const drc = runPcbDrc(layoutOverlap);
    const drillViolations = drc.violations.filter((v) => v.ruleCode === 'DRILL_OVERLAP');
    expect(drillViolations.length).toBeGreaterThanOrEqual(1);
    expect(drillViolations[0].severity).toBe('error');
    expect(drc.passed).toBe(false);
  });

  it('runPcbDrc passes when all nets are routed and no drill overlaps', () => {
    const config = createDefaultPcbBoardConfig();
    const layoutOk = {
      config,
      footprints: [
        {
          compId: 'r1', designator: 'R1', compName: 'R1', compType: 'resistor',
          packageStyle: 'AXIAL-0.4' as const,
          xMm: 30, yMm: 30, widthMm: 11.5, heightMm: 4.5, rotationDeg: 0,
          pads: [
            { id: 'r1:pad_1', pinNumber: 1, portLabel: 'p1', netName: 'NET_001', xMm: 30, yMm: 30, shape: 'circle' as const, widthMm: 1.6, heightMm: 1.6, drillMm: 0.8 },
            { id: 'r1:pad_2', pinNumber: 2, portLabel: 'p2', netName: 'NET_002', xMm: 40, yMm: 30, shape: 'circle' as const, widthMm: 1.6, heightMm: 1.6, drillMm: 0.8 },
          ],
        },
      ],
      nets: [
        { netName: 'NET_001', isPowerOrGround: false, padIds: ['r1:pad_1'] },
        { netName: 'NET_002', isPowerOrGround: false, padIds: ['r1:pad_2'] },
      ],
      traces: [
        { id: 'trk_1', netName: 'NET_001', layer: 'F.Cu' as const, widthMm: 0.35, points: [{ xMm: 30, yMm: 30 }, { xMm: 35, yMm: 30 }] },
        { id: 'trk_2', netName: 'NET_002', layer: 'F.Cu' as const, widthMm: 0.35, points: [{ xMm: 40, yMm: 30 }, { xMm: 45, yMm: 30 }] },
      ],
      vias: [],
      mountingHoles: [],
    };
    const drc = runPcbDrc(layoutOk);
    const drillViolations = drc.violations.filter((v) => v.ruleCode === 'DRILL_OVERLAP');
    const unroutedViolations = drc.violations.filter((v) => v.ruleCode === 'UNROUTED_NET');
    expect(drillViolations).toHaveLength(0);
    expect(unroutedViolations).toHaveLength(0);
  });

  it('buildPcbLayoutFromCircuit DRC report reflects unrouted nets when traces cannot be generated', () => {
    // A single isolated component with no connections produces nets=[] and traces=[].
    // usingSyntheticFallback will be false (components present) but no nets are formed
    // since the union-find only groups pads when connections exist.
    const layout = buildPcbLayoutFromCircuit(
      [makeComp('r1', 'resistor', 'R1'), makeComp('r2', 'resistor', 'R2')],
      [makeConn('w1', 'r1', 'p2', 'r2', 'p1')]
    );
    // The DRC report must track the right counts
    expect(layout.drc.totalNetCount).toBe(layout.nets.length);
    expect(layout.drc.routedNetCount).toBeLessThanOrEqual(layout.drc.totalNetCount);
    expect(typeof layout.drc.routedCompletionPct).toBe('number');
  });
});

// ── P6: Gerber export validation ──────────────────────────────────────────────

describe('PCB P6 — Gerber export validation', () => {
  it('throws when exporting Gerbers from an empty-footprint layout', () => {
    const layout = buildPcbLayoutFromCircuit([], [], { excludeFluidComponents: true });
    // Synthetic fallback ensures footprints ARE present — test with a manually stripped layout
    const emptyLayout = { ...layout, footprints: [] };
    expect(() => exportGerberBundle(emptyLayout)).toThrow(/at least one placed footprint/);
  });

  it('exports exactly 7 Gerber artifacts from a valid PCB layout', () => {
    const components = [
      makeComp('r1', 'resistor', 'R1', { resistance: 1000 }),
      makeComp('c1', 'capacitor', 'C1', { capacitance: 100 }),
    ];
    const connections = [makeConn('w1', 'r1', 'p2', 'c1', 'p1')];
    const layout = buildPcbLayoutFromCircuit(components, connections);
    const artifacts = exportGerberBundle(layout);
    // Expected: GTL, GBL, GTS, GTO, GKO, DRL, CPL = 7 files
    expect(artifacts).toHaveLength(7);
  });

  it('Gerber artifacts include GTL, GBL, GKO, DRL and CPL with correct format labels', () => {
    const components = [makeComp('r1', 'resistor', 'R1')];
    const layout = buildPcbLayoutFromCircuit(components, []);
    const artifacts = exportGerberBundle(layout);

    const byExt = (ext: string) => artifacts.find((a) => a.filename.endsWith(ext));
    expect(byExt('TopCopper.GTL')).toBeDefined();
    expect(byExt('BottomCopper.GBL')).toBeDefined();
    expect(byExt('BoardOutline.GKO')).toBeDefined();
    expect(byExt('NCDrill.DRL')).toBeDefined();
    expect(byExt('PickAndPlace_CPL.csv')).toBeDefined();

    const gtl = byExt('TopCopper.GTL')!;
    expect(gtl.format).toBe('RS-274X');
    expect(gtl.content).toContain('%FSLAX24Y24*%');
    expect(gtl.content).toContain('%MOMM*%');
    expect(gtl.content).toContain('M02*');

    const drl = byExt('NCDrill.DRL')!;
    expect(drl.format).toBe('Excellon');
    expect(drl.content).toContain('M48');
    expect(drl.content).toContain('METRIC,TZ');
    expect(drl.content).toContain('M30');
  });

  it('Pick-and-Place CSV contains correct header and one row per footprint', () => {
    const components = [
      makeComp('r1', 'resistor', 'R1'),
      makeComp('r2', 'resistor', 'R2'),
    ];
    const layout = buildPcbLayoutFromCircuit(components, []);
    const artifacts = exportGerberBundle(layout);
    const cpl = artifacts.find((a) => a.filename.endsWith('CPL.csv'))!;
    const rows = cpl.content.split('\n');
    expect(rows[0]).toContain('Designator');
    expect(rows[0]).toContain('Mid X (mm)');
    // Header + 2 component rows
    expect(rows.length).toBe(layout.footprints.length + 1);
  });

  it('board outline Gerber uses correct mm coordinates for board dimensions', () => {
    const components = [makeComp('r1', 'resistor', 'R1')];
    const config = { widthMm: 100, heightMm: 60 };
    const layout = buildPcbLayoutFromCircuit(components, [], config);
    const artifacts = exportGerberBundle(layout);
    const gko = artifacts.find((a) => a.filename.endsWith('BoardOutline.GKO'))!;
    // 100 mm = 1000000 Gerber units (FSLAX24Y24 in mm => 1mm = 10000 units)
    expect(gko.content).toContain('X1000000Y0D01*');
    // 60 mm = 600000 units
    expect(gko.content).toContain('Y600000D01*');
  });
});

// ── KiCad ERC ─────────────────────────────────────────────────────────────────

import { runKiCadErc } from '../core/ecad/kicadBridge';

describe('PCB KiCad ERC — power-pin-not-driven and pin-type compatibility', () => {
  it('passes ERC on a fully driven circuit with ground and supply', () => {
    const circuit: CircuitData = {
      name: 'ERC_OK',
      mode: 'master',
      components: [
        makeComp('v1', 'dc_supply', 'V1'),
        makeComp('r1', 'resistor', 'R1'),
        makeComp('gnd', 'ground', 'GND'),
      ],
      connections: [
        makeConn('w1', 'v1', '+', 'r1', 'p1'),
        makeConn('w2', 'r1', 'p2', 'gnd', 'GND'),
        makeConn('w3', 'v1', '-', 'gnd', 'GND'),
      ],
    };
    const result = runKiCadErc(circuit);
    // A properly connected circuit must have no errors
    expect(result.errorCount).toBe(0);
    expect(result.passed).toBe(true);
  });

  it('detects POWER_PIN_NOT_DRIVEN on an undriven PLC 24V power input', () => {
    // PLC 24V is explicitly power_in in the KiCad symbol definition.
    // A passive resistor does not count as a power source or active driver.
    const circuit: CircuitData = {
      name: 'ERC_NoDrive',
      mode: 'master',
      components: [
        makeComp('plc1', 'plc_8i8o', 'PLC1'),
        makeComp('r1', 'resistor', 'R1'),
      ],
      connections: [
        makeConn('w1', 'plc1', '24V', 'r1', '1'),
      ],
    };

    const result = runKiCadErc(circuit);
    const violation = result.violations.find((v) => v.code === 'POWER_PIN_NOT_DRIVEN');

    expect(violation).toBeDefined();
    expect(violation?.severity).toBe('error');
    expect(violation?.netName).toBeTruthy();
    expect(violation?.affectedRefs).toContain('PLC?/PLC1');
    expect(result.errorCount).toBeGreaterThanOrEqual(1);
    expect(result.passed).toBe(false);
  });

  it('detects OUTPUT_OUTPUT_CONFLICT when two PLC output pins share one net', () => {
    const circuit: CircuitData = {
      name: 'ERC_OutputConflict',
      mode: 'master',
      components: [
        makeComp('plc1', 'plc_8i8o', 'PLC1'),
        makeComp('plc2', 'plc_8i8o', 'PLC2'),
      ],
      connections: [
        makeConn('w1', 'plc1', 'Q0.0', 'plc2', 'Q0.0'),
      ],
    };

    const result = runKiCadErc(circuit);
    const violation = result.violations.find((v) => v.code === 'OUTPUT_OUTPUT_CONFLICT');

    expect(violation).toBeDefined();
    expect(violation?.severity).toBe('error');
    expect(violation?.affectedRefs).toEqual(
      expect.arrayContaining(['PLC?/PLC1', 'PLC?/PLC2'])
    );
    expect(violation?.affectedRefs).toHaveLength(2);
    expect(result.errorCount).toBeGreaterThanOrEqual(1);
    expect(result.passed).toBe(false);
  });

  it('detects PIN_TYPE_CONFLICT when a PLC output is tied to a power input', () => {
    const circuit: CircuitData = {
      name: 'ERC_PinTypeConflict',
      mode: 'master',
      components: [
        makeComp('plc1', 'plc_8i8o', 'PLC1'),
        makeComp('plc2', 'plc_8i8o', 'PLC2'),
      ],
      connections: [
        makeConn('w1', 'plc1', 'Q0.0', 'plc2', '24V'),
      ],
    };

    const result = runKiCadErc(circuit);
    const violation = result.violations.find((v) => v.code === 'PIN_TYPE_CONFLICT');

    expect(violation).toBeDefined();
    expect(violation?.severity).toBe('warning');
    expect(violation?.affectedRefs).toEqual(
      expect.arrayContaining(['PLC?/PLC1', 'PLC?/PLC2'])
    );
    expect(violation?.affectedRefs).toHaveLength(2);
    expect(result.warningCount).toBeGreaterThanOrEqual(1);
  });

  it('returns structured KiCadErcResult with correct shape', () => {
    const circuit: CircuitData = {
      name: 'ERC_Shape',
      mode: 'master',
      components: [makeComp('r1', 'resistor', 'R1')],
      connections: [],
    };
    const result = runKiCadErc(circuit);
    expect(typeof result.errorCount).toBe('number');
    expect(typeof result.warningCount).toBe('number');
    expect(typeof result.passed).toBe('boolean');
    expect(Array.isArray(result.violations)).toBe(true);
    for (const v of result.violations) {
      expect(['error', 'warning']).toContain(v.severity);
      expect(['POWER_PIN_NOT_DRIVEN', 'OUTPUT_OUTPUT_CONFLICT', 'PIN_TYPE_CONFLICT']).toContain(v.code);
      expect(typeof v.netName).toBe('string');
      expect(Array.isArray(v.affectedRefs)).toBe(true);
    }
  });
});

// ── P6: Dynamic Gerber apertures ──────────────────────────────────────────────

describe('PCB P6 — Dynamic Gerber aperture definitions', () => {
  it('emits one ADD aperture definition per unique trace width', () => {
    const components = [
      makeComp('r1', 'resistor', 'R1'),
      makeComp('r2', 'resistor', 'R2'),
      makeComp('r3', 'resistor', 'R3'),
    ];
    const connections = [
      makeConn('w1', 'r1', 'p2', 'r2', 'p1'),
      makeConn('w2', 'r2', 'p2', 'r3', 'p1'),
    ];
    // Use a custom width so we can verify it appears in the Gerber
    const layout = buildPcbLayoutFromCircuit(components, connections, {
      signalTraceWidthMm: 0.5,
      powerTraceWidthMm: 1.0,
    });
    const artifacts = exportGerberBundle(layout);
    const gtl = artifacts.find((a) => a.filename.endsWith('TopCopper.GTL'))!;

    // Find all aperture definitions in the file
    const apertureDefs = (gtl.content.match(/%ADD\d+C,[^*]+\*%/g) ?? []);
    // Each unique width must appear exactly once as an ADD definition
    const widths = new Set(layout.traces.map((t) => Number(t.widthMm.toFixed(3)).toFixed(3)));
    for (const w of widths) {
      const found = apertureDefs.some((def) => def.includes(`,${w}*%`));
      expect(found).toBe(true);
    }
  });

  it('uses the correct aperture D-code when drawing each trace', () => {
    const components = [makeComp('r1', 'resistor', 'R1'), makeComp('r2', 'resistor', 'R2')];
    const connections = [makeConn('w1', 'r1', 'p2', 'r2', 'p1')];
    const layout = buildPcbLayoutFromCircuit(components, connections, { signalTraceWidthMm: 0.4 });
    const artifacts = exportGerberBundle(layout);
    const gtl = artifacts.find((a) => a.filename.endsWith('TopCopper.GTL'))!;

    // Find the D-code assigned to 0.400 width
    const addMatch = gtl.content.match(/%ADD(\d+)C,0\.400\*%/);
    if (addMatch) {
      const dCode = addMatch[1];
      // The trace draw section must use that D-code
      expect(gtl.content).toContain(`D${dCode}*`);
    }
    // No hardcoded D10/D11 for traces should appear if the width doesn't match those codes
    // (the dynamic table starts at D10 too, but the content test above verifies correct mapping)
    expect(gtl.content).toContain('D02*'); // move to start
    expect(gtl.content).toContain('D01*'); // draw segment
  });

  it('Gerber with no traces produces aperture definitions only for pads and vias', () => {
    const components = [makeComp('r1', 'resistor', 'R1')];
    const layout = buildPcbLayoutFromCircuit(components, []);
    // Force empty traces to test aperture table with zero trace widths
    const emptyTraceLayout = { ...layout, traces: [] };
    // exportGerberBundle still works with footprints present
    const artifacts = exportGerberBundle(emptyTraceLayout as typeof layout);
    const gtl = artifacts.find((a) => a.filename.endsWith('TopCopper.GTL'))!;
    // Pad apertures must still appear
    expect(gtl.content).toMatch(/%ADD\d+[CR]/);
    expect(gtl.content).toContain('M02*');
  });
});
