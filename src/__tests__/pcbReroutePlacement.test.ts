import { describe, expect, it } from 'vitest';
import { applyManualPcbRoutes, buildPcbLayoutFromCircuit, reroutePcbLayoutAfterPlacement } from '../engine/ultiboardPcbEngine';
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

  it('routes an explicitly selected same-net connection on the chosen copper layer', () => {
    const components: CircuitComponent[] = [
      { id: 'r1', type: 'resistor', name: 'R1', x: 80, y: 80, width: 60, height: 30, rotation: 0, properties: { resistance: 1000 } },
      { id: 'r2', type: 'resistor', name: 'R2', x: 240, y: 80, width: 60, height: 30, rotation: 0, properties: { resistance: 2200 } },
    ];
    const connections: CircuitConnection[] = [
      { id: 'w1', from_component: 'r1', from_port: '2', to_component: 'r2', to_port: '1', points: [] },
    ];
    const layout = buildPcbLayoutFromCircuit(components, connections);
    const [fromPadId, toPadId] = layout.nets[0].padIds;
    const waypoint = { xMm: 60.96, yMm: 71.12 };
    const edited = applyManualPcbRoutes(layout, [{ id: 'route-test', fromPadId, toPadId, layer: 'B.Cu', waypoints: [waypoint] }]);
    const manual = edited.traces.find((trace) => trace.id === 'manual_route-test');

    expect(manual?.layer).toBe('B.Cu');
    expect(manual?.points.length).toBeGreaterThanOrEqual(2);
    expect(manual?.points).toContainEqual(waypoint);
    expect(edited.drc.totalTraceLengthMm).toBeGreaterThan(0);
  });

  it('routes between non-adjacent pads on a shared schematic net', () => {
    const components: CircuitComponent[] = [
      { id: 'r1', type: 'resistor', name: 'R1', x: 80, y: 80, width: 60, height: 30, rotation: 0, properties: { resistance: 1000 } },
      { id: 'r2', type: 'resistor', name: 'R2', x: 240, y: 80, width: 60, height: 30, rotation: 0, properties: { resistance: 2200 } },
      { id: 'r3', type: 'resistor', name: 'R3', x: 160, y: 180, width: 60, height: 30, rotation: 0, properties: { resistance: 3300 } },
    ];
    const connections: CircuitConnection[] = [
      { id: 'w1', from_component: 'r1', from_port: '2', to_component: 'r2', to_port: '1', points: [] },
      { id: 'w2', from_component: 'r1', from_port: '2', to_component: 'r3', to_port: '1', points: [] },
    ];
    const layout = buildPcbLayoutFromCircuit(components, connections);
    const sharedNet = layout.nets.find((net) => net.padIds.length >= 3);
    expect(sharedNet).toBeDefined();
    const [fromPadId, , toPadId] = sharedNet!.padIds;
    const edited = applyManualPcbRoutes(layout, [{ id: 'branch-route', fromPadId, toPadId, layer: 'F.Cu' }]);

    expect(edited.traces.some((trace) => trace.id === 'manual_branch-route')).toBe(true);
  });

  it('rejects a manual route that crosses schematic nets', () => {
    const components: CircuitComponent[] = [
      { id: 'r1', type: 'resistor', name: 'R1', x: 80, y: 80, width: 60, height: 30, rotation: 0, properties: { resistance: 1000 } },
      { id: 'r2', type: 'resistor', name: 'R2', x: 240, y: 80, width: 60, height: 30, rotation: 0, properties: { resistance: 2200 } },
      { id: 'r3', type: 'resistor', name: 'R3', x: 80, y: 180, width: 60, height: 30, rotation: 0, properties: { resistance: 3300 } },
      { id: 'r4', type: 'resistor', name: 'R4', x: 240, y: 180, width: 60, height: 30, rotation: 0, properties: { resistance: 4700 } },
    ];
    const connections: CircuitConnection[] = [
      { id: 'w1', from_component: 'r1', from_port: '2', to_component: 'r2', to_port: '1', points: [] },
      { id: 'w2', from_component: 'r3', from_port: '2', to_component: 'r4', to_port: '1', points: [] },
    ];
    const layout = buildPcbLayoutFromCircuit(components, connections);
    const [firstNet, secondNet] = layout.nets;
    const edited = applyManualPcbRoutes(layout, [{
      id: 'bad', fromPadId: firstNet.padIds[0], toPadId: secondNet.padIds[0], layer: 'F.Cu',
    }]);
    expect(edited.traces.some((trace) => trace.id === 'manual_bad')).toBe(false);
  });
});
