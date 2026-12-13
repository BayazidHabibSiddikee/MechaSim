import { describe, expect, it } from 'vitest';
import { buildPcbLayoutFromCircuit, reroutePcbLayoutAfterPlacement } from '../engine/ultiboardPcbEngine';
import type { CircuitComponent, CircuitConnection } from '../types/circuit';

describe('PCB placement edits', () => {
  it('rebuilds copper endpoints and validation after a footprint moves', () => {
    const components: CircuitComponent[] = [
      { id: 'r1', type: 'resistor', name: 'R1', x: 80, y: 80, width: 60, height: 30, rotation: 0, properties: { resistance: 1000 } },
      { id: 'r2', type: 'resistor', name: 'R2', x: 240, y: 80, width: 60, height: 30, rotation: 0, properties: { resistance: 2200 } },
    ];
    const connections: CircuitConnection[] = [
      { id: 'w1', from_component: 'r1', from_port: '2', to_component: 'r2', to_port: '1', points: [] },
    ];
    const original = buildPcbLayoutFromCircuit(components, connections);
    const moved = original.footprints.map((fp) => fp.compId === 'r2'
      ? { ...fp, xMm: fp.xMm + 8, pads: fp.pads.map((pad) => ({ ...pad, xMm: pad.xMm + 8 })) }
      : fp
    );

    const edited = reroutePcbLayoutAfterPlacement(original, moved);
    const [startId, endId] = edited.nets[0].padIds;
    const start = edited.footprints.flatMap((fp) => fp.pads).find((pad) => pad.id === startId)!;
    const end = edited.footprints.flatMap((fp) => fp.pads).find((pad) => pad.id === endId)!;
    const matchingRoute = edited.traces.find((trace) => trace.netName === edited.nets[0].netName)!;

    expect({ xMm: matchingRoute.points[0].xMm, yMm: matchingRoute.points[0].yMm }).toEqual({ xMm: start.xMm, yMm: start.yMm });
    expect({ xMm: matchingRoute.points.at(-1)?.xMm, yMm: matchingRoute.points.at(-1)?.yMm }).toEqual({ xMm: end.xMm, yMm: end.yMm });
    expect(edited.drc.totalTraceLengthMm).not.toBe(original.drc.totalTraceLengthMm);
    expect(edited.drc.routedCompletionPct).toBe(100);
  });
});
