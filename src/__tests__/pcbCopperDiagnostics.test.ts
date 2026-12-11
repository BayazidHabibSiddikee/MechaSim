import { describe, expect, it } from 'vitest';
import { createDefaultPcbBoardConfig, exportGerberBundle, runPcbDrc, type PcbLayoutResult } from '../engine/ultiboardPcbEngine';

function makeLayout(overrides: Partial<PcbLayoutResult> = {}): PcbLayoutResult {
  const config = { ...createDefaultPcbBoardConfig('Copper_Clearance_Test'), clearanceMinMm: 0.2 };
  const base: PcbLayoutResult = {
    config,
    footprints: [],
    nets: [],
    traces: [],
    vias: [],
    mountingHoles: [],
    drc: {
      passed: true,
      errorCount: 0,
      warningCount: 0,
      routedNetCount: 0,
      totalNetCount: 0,
      routedCompletionPct: 100,
      totalTraceLengthMm: 0,
      viaCount: 0,
      violations: [],
    },
    unmappedPins: [],
    usingSyntheticFallback: false,
  };
  return { ...base, ...overrides };
}

describe('PCB copper-clearance diagnostics', () => {
  it('reports same-layer crossings between different-net tracks', () => {
    const layout = makeLayout({
      traces: [
        { id: 'top-a', netName: 'NET_A', layer: 'F.Cu', widthMm: 0.35, points: [{ xMm: 5, yMm: 10 }, { xMm: 15, yMm: 10 }] },
        { id: 'top-b', netName: 'NET_B', layer: 'F.Cu', widthMm: 0.35, points: [{ xMm: 10, yMm: 5 }, { xMm: 10, yMm: 15 }] },
      ],
    });
    const report = runPcbDrc(layout);
    expect(report.violations.some((item) => item.ruleCode === 'COPPER_CLEARANCE')).toBe(true);
    expect(report.warningCount).toBeGreaterThan(0);
    // Keep diagnostics visible in the report; fabrication export has a stricter gate for unresolved clearance warnings.
    expect(report.passed).toBe(true);
    expect(report.errorCount).toBe(0);
  });

  it('blocks fabrication export when copper-clearance diagnostics remain unresolved', () => {
    const layout = makeLayout({
      traces: [
        { id: 'export-a', netName: 'NET_A', layer: 'F.Cu', widthMm: 0.35, points: [{ xMm: 5, yMm: 10 }, { xMm: 15, yMm: 10 }] },
        { id: 'export-b', netName: 'NET_B', layer: 'F.Cu', widthMm: 0.35, points: [{ xMm: 10, yMm: 5 }, { xMm: 10, yMm: 15 }] },
      ],
    });
    const report = runPcbDrc(layout);
    expect(report.passed).toBe(true);
    expect(report.violations.some((item) => item.ruleCode === 'COPPER_CLEARANCE')).toBe(true);
    expect(() => exportGerberBundle({ ...layout, drc: report })).toThrow(/copper-clearance violation/);
  });

  it('does not report same-net crossings or tracks on different copper layers', () => {
    const sameNet = makeLayout({
      traces: [
        { id: 'a', netName: 'NET_A', layer: 'F.Cu', widthMm: 0.35, points: [{ xMm: 5, yMm: 10 }, { xMm: 15, yMm: 10 }] },
        { id: 'b', netName: 'NET_A', layer: 'F.Cu', widthMm: 0.35, points: [{ xMm: 10, yMm: 5 }, { xMm: 10, yMm: 15 }] },
      ],
    });
    const differentLayers = makeLayout({
      traces: [
        { id: 'a', netName: 'NET_A', layer: 'F.Cu', widthMm: 0.35, points: [{ xMm: 5, yMm: 10 }, { xMm: 15, yMm: 10 }] },
        { id: 'b', netName: 'NET_B', layer: 'B.Cu', widthMm: 0.35, points: [{ xMm: 10, yMm: 5 }, { xMm: 10, yMm: 15 }] },
      ],
    });
    expect(runPcbDrc(sameNet).violations.filter((item) => item.ruleCode === 'COPPER_CLEARANCE')).toHaveLength(0);
    expect(runPcbDrc(differentLayers).violations.filter((item) => item.ruleCode === 'COPPER_CLEARANCE')).toHaveLength(0);
  });

  it('reports a track too close to a differently-netted SMD pad', () => {
    const layout = makeLayout({
      footprints: [{
        compId: 'u1', designator: 'U1', compName: 'IC', compType: 'ic', packageStyle: 'SOIC-8',
        xMm: 10, yMm: 10, widthMm: 4, heightMm: 4, rotationDeg: 0,
        pads: [{
          id: 'u1-pad-1', pinNumber: 1, portLabel: '1', netName: 'NET_PAD',
          xMm: 10, yMm: 10, shape: 'rect', widthMm: 1, heightMm: 1, drillMm: 0,
        }],
      }],
      traces: [{
        id: 'near-pad', netName: 'NET_TRACK', layer: 'F.Cu', widthMm: 0.35,
        points: [{ xMm: 8, yMm: 10 }, { xMm: 12, yMm: 10 }],
      }],
    });
    expect(runPcbDrc(layout).violations.some((item) =>
      item.ruleCode === 'COPPER_CLEARANCE' && item.message.includes('U1:1')
    )).toBe(true);
  });

  it('blocks copper routed through a mounting-hole keepout', () => {
    const layout = makeLayout({
      mountingHoles: [{ id: 'mh-test', xMm: 10, yMm: 10, drillDiaMm: 3.2, annularDiaMm: 6 }],
      traces: [{
        id: 'through-hole-track', netName: 'NET_A', layer: 'F.Cu', widthMm: 0.35,
        points: [{ xMm: 5, yMm: 10 }, { xMm: 15, yMm: 10 }],
      }],
    });
    const report = runPcbDrc(layout);
    expect(report.violations.some((item) =>
      item.ruleCode === 'COPPER_CLEARANCE' && item.message.includes('mounting-hole keepout')
    )).toBe(true);
    expect(report.errorCount).toBeGreaterThan(0);
    expect(report.passed).toBe(false);
  });

  it('detects plated drill overlap with a mounting hole', () => {
    const layout = makeLayout({
      mountingHoles: [{ id: 'mh-test', xMm: 10, yMm: 10, drillDiaMm: 3.2, annularDiaMm: 6 }],
      footprints: [{
        compId: 'j1', designator: 'J1', compName: 'Header', compType: 'connector', packageStyle: 'HDR-4',
        xMm: 10, yMm: 10, widthMm: 4, heightMm: 4, rotationDeg: 0,
        pads: [{
          id: 'j1-pad', pinNumber: 1, portLabel: '1', netName: 'NET_A',
          xMm: 10, yMm: 10, shape: 'circle', widthMm: 1.6, heightMm: 1.6, drillMm: 0.9,
        }],
      }],
    });
    expect(runPcbDrc(layout).violations.some((item) => item.ruleCode === 'DRILL_OVERLAP')).toBe(true);
  });

  it('rejects via and plated-pad annular rings below the fabrication minimum', () => {
    const layout = makeLayout({
      vias: [
        { id: 'thin-ring-via', netName: 'NET_A', xMm: 10, yMm: 10, outerDiaMm: 0.7, drillDiaMm: 0.5 },
        { id: 'good-ring-via', netName: 'NET_B', xMm: 20, yMm: 20, outerDiaMm: 0.9, drillDiaMm: 0.45 },
      ],
      footprints: [{
        compId: 'j1', designator: 'J1', compName: 'Header', compType: 'connector', packageStyle: 'HDR-4',
        xMm: 30, yMm: 30, widthMm: 4, heightMm: 4, rotationDeg: 0,
        pads: [
          { id: 'thin-ring-pad', pinNumber: 1, portLabel: '1', netName: 'NET_C', xMm: 30, yMm: 30, shape: 'circle', widthMm: 0.9, heightMm: 0.9, drillMm: 0.7 },
          { id: 'good-ring-pad', pinNumber: 2, portLabel: '2', netName: 'NET_D', xMm: 34, yMm: 30, shape: 'circle', widthMm: 1.6, heightMm: 1.6, drillMm: 0.8 },
        ],
      }],
    });
    const issues = runPcbDrc(layout).violations.filter((item) => item.ruleCode === 'ANNULAR_RING');
    expect(issues).toHaveLength(2);
    expect(issues.some((item) => item.message.includes('thin-ring-via'))).toBe(true);
    expect(issues.some((item) => item.message.includes('J1:1'))).toBe(true);
  });

  it('uses the board fabrication profile annular-ring threshold', () => {
    const layout = makeLayout({
      config: { ...createDefaultPcbBoardConfig('Annular_Profile_Test'), minAnnularRingMm: 0.25 },
      vias: [
        { id: 'profile-too-thin', netName: 'NET_A', xMm: 10, yMm: 10, outerDiaMm: 0.9, drillDiaMm: 0.5 },
        { id: 'profile-compliant', netName: 'NET_B', xMm: 20, yMm: 20, outerDiaMm: 1.0, drillDiaMm: 0.5 },
      ],
    });
    const issues = runPcbDrc(layout).violations.filter((item) => item.ruleCode === 'ANNULAR_RING');
    expect(issues).toHaveLength(1);
    expect(issues[0].message).toContain('profile-too-thin');
    expect(issues[0].message).toContain('0.25 mm');
  });

  it('checks mounting-hole drill edge clearance and plated drill-to-drill overlaps', () => {
    const edgeLayout = makeLayout({
      mountingHoles: [{ id: 'edge-hole', xMm: 1, yMm: 10, drillDiaMm: 3.2, annularDiaMm: 6 }],
    });
    expect(runPcbDrc(edgeLayout).violations.some((item) =>
      item.ruleCode === 'EDGE_DIST' && item.message.includes('Mounting hole edge-hole')
    )).toBe(true);

    const holeOverlapLayout = makeLayout({
      mountingHoles: [
        { id: 'mh-a', xMm: 10, yMm: 10, drillDiaMm: 3.2, annularDiaMm: 6 },
        { id: 'mh-b', xMm: 12, yMm: 10, drillDiaMm: 3.2, annularDiaMm: 6 },
      ],
    });
    expect(runPcbDrc(holeOverlapLayout).violations.some((item) =>
      item.ruleCode === 'DRILL_OVERLAP' && item.message.includes('Mounting-hole drills')
    )).toBe(true);

    const drillLayout = makeLayout({
      footprints: [{
        compId: 'j1', designator: 'J1', compName: 'Header', compType: 'connector', packageStyle: 'HDR-4',
        xMm: 10, yMm: 10, widthMm: 4, heightMm: 4, rotationDeg: 0,
        pads: [
          { id: 'j1-pad-a', pinNumber: 1, portLabel: '1', netName: 'NET_A', xMm: 10, yMm: 10, shape: 'circle', widthMm: 1.6, heightMm: 1.6, drillMm: 0.9 },
          { id: 'j1-pad-b', pinNumber: 2, portLabel: '2', netName: 'NET_B', xMm: 10.5, yMm: 10, shape: 'circle', widthMm: 1.6, heightMm: 1.6, drillMm: 0.9 },
        ],
      }],
      vias: [
        { id: 'v1', netName: 'NET_A', xMm: 10, yMm: 10, outerDiaMm: 0.9, drillDiaMm: 0.45 },
        { id: 'v2', netName: 'NET_B', xMm: 10.1, yMm: 10, outerDiaMm: 0.9, drillDiaMm: 0.45 },
      ],
    });
    const report = runPcbDrc(drillLayout);
    expect(report.violations.some((item) =>
      item.ruleCode === 'DRILL_OVERLAP' && item.message.includes('Drilled pads')
    )).toBe(true);
    expect(report.violations.some((item) =>
      item.ruleCode === 'DRILL_OVERLAP' && item.message.includes('overlaps pad')
    )).toBe(true);
    expect(report.violations.some((item) =>
      item.ruleCode === 'DRILL_OVERLAP' && item.message.includes('Drills for vias')
    )).toBe(true);
  });

  it('checks copper against imported polygonal board outlines instead of only the bounding box', () => {
    const outline = [
      { xMm: 0, yMm: 0 },
      { xMm: 120, yMm: 0 },
      { xMm: 0, yMm: 85 },
      { xMm: 0, yMm: 0 },
    ];
    const layout = makeLayout({
      boardOutlineLoops: [{ id: 'triangle', points: outline }],
      traces: [{
        id: 'outside-triangle',
        netName: 'NET_A',
        layer: 'F.Cu',
        widthMm: 0.35,
        points: [{ xMm: 88, yMm: 70 }, { xMm: 92, yMm: 70 }],
      }],
    });
    const report = runPcbDrc(layout);
    expect(report.violations.some((item) =>
      item.ruleCode === 'EDGE_DIST' && item.message.includes('custom Edge.Cuts')
    )).toBe(true);
    expect(report.passed).toBe(false);
  });

  it('blocks imported copper segments that violate board-edge keep-in', () => {
    const layout = makeLayout({
      traces: [{
        id: 'edge-track', netName: 'NET_A', layer: 'F.Cu', widthMm: 0.35,
        points: [{ xMm: 0.1, yMm: 8 }, { xMm: 5, yMm: 8 }],
      }],
    });
    expect(runPcbDrc(layout).violations.some((item) => item.ruleCode === 'EDGE_DIST')).toBe(true);
  });

  it('reports via-to-pad proximity across different nets on both copper layers', () => {
    const layout = makeLayout({
      footprints: [{
        compId: 'u1', designator: 'U1', compName: 'IC', compType: 'ic', packageStyle: 'SOIC-8',
        xMm: 10, yMm: 10, widthMm: 4, heightMm: 4, rotationDeg: 0,
        pads: [{
          id: 'u1-smd-pad', pinNumber: 1, portLabel: '1', netName: 'NET_PAD',
          xMm: 10, yMm: 10, shape: 'rect', widthMm: 1, heightMm: 1, drillMm: 0,
        }],
      }],
      vias: [{
        id: 'via-near-smd', netName: 'NET_VIA', xMm: 11, yMm: 10,
        outerDiaMm: 0.9, drillDiaMm: 0.45,
      }],
    });
    expect(runPcbDrc(layout).violations.some((item) =>
      item.ruleCode === 'COPPER_CLEARANCE' && item.message.includes('via-near-smd') && item.message.includes('U1:1')
    )).toBe(true);
  });

  it('reports via-to-track proximity across different nets', () => {
    const layout = makeLayout({
      traces: [{
        id: 'track', netName: 'NET_TRACK', layer: 'B.Cu', widthMm: 0.35,
        points: [{ xMm: 5, yMm: 10 }, { xMm: 15, yMm: 10 }],
      }],
      vias: [{ id: 'via-near-track', netName: 'NET_VIA', xMm: 10, yMm: 10, outerDiaMm: 0.9, drillDiaMm: 0.45 }],
    });
    expect(runPcbDrc(layout).violations.some((item) =>
      item.ruleCode === 'COPPER_CLEARANCE' && item.message.includes('via-near-track')
    )).toBe(true);
  });
});
