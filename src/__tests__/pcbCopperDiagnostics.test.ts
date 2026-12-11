import { describe, expect, it } from 'vitest';
import { createDefaultPcbBoardConfig, runPcbDrc, type PcbLayoutResult } from '../engine/ultiboardPcbEngine';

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
    // These diagnostics are explicitly advisory until obstacle-aware routing exists.
    expect(report.passed).toBe(true);
    expect(report.errorCount).toBe(0);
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
