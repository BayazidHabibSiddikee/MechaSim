import { describe, expect, it } from 'vitest';
import {
  buildPcbLayoutFromCircuit,
  createDefaultPcbBoardConfig,
  runPcbDrc,
} from '../engine/ultiboardPcbEngine';
import type { CircuitComponent, CircuitConnection } from '../types/circuit';

const component = (id: string, type: string, name: string): CircuitComponent => ({
  id,
  type,
  name,
  x: 100,
  y: 100,
  width: 64,
  height: 48,
  rotation: 0,
  properties: {},
});

describe('PCB electrical connectivity integrity', () => {
  it('rejects unknown schematic ports instead of guessing a footprint pad', () => {
    const components = [
      component('r1', 'resistor', 'R1'),
      component('v1', 'dc_supply', 'V1'),
    ];
    const connections: CircuitConnection[] = [
      {
        id: 'wire_unknown_port',
        from_component: 'r1',
        from_port: 'MYSTERY_PIN',
        to_component: 'v1',
        to_port: '+',
        points: [],
      },
    ];

    const layout = buildPcbLayoutFromCircuit(components, connections);
    expect(layout.unmappedPins).toHaveLength(1);
    expect(layout.unmappedPins?.[0]).toMatchObject({
      connectionId: 'wire_unknown_port',
      componentId: 'r1',
      portLabel: 'MYSTERY_PIN',
    });
    expect(layout.drc.passed).toBe(false);
    expect(layout.drc.violations.some((v) => v.ruleCode === 'UNMAPPED_PIN')).toBe(true);
  });

  it('does not count a net as routed when one or more pads are disconnected', () => {
    // Keep this as a focused connectivity regression: a single two-pad net
    // exercises the disconnected-pad DRC without paying for a full MCU/factory
    // preset autoroute (which made this test intermittently exceed Vitest's
    // five-second default timeout on shared CI runners).
    const components = [
      component('r1', 'resistor', 'R1'),
      component('v1', 'dc_supply', 'V1'),
    ];
    const connections: CircuitConnection[] = [{
      id: 'wire_r1_to_v1',
      from_component: 'r1',
      from_port: '1',
      to_component: 'v1',
      to_port: '+',
      points: [],
    }];
    const layout = buildPcbLayoutFromCircuit(components, connections);
    expect(layout.nets.length).toBeGreaterThan(0);
    const targetNet = layout.nets[0].netName;
    const brokenLayout = {
      ...layout,
      traces: layout.traces.filter((trace) => trace.netName !== targetNet),
    };

    const drc = runPcbDrc(brokenLayout);
    expect(drc.routedNetCount).toBeLessThan(drc.totalNetCount);
    expect(drc.passed).toBe(false);
    expect(
      drc.violations.some(
        (violation) =>
          violation.ruleCode === 'UNROUTED_NET' &&
          violation.message.includes(targetNet)
      )
    ).toBe(true);
  });

  it('keeps surface-mount pad routes on the top copper layer', () => {
    const components = [
      component('r_smd', 'resistor', 'R1'),
      component('v1', 'dc_supply', 'V1'),
    ];
    const connections: CircuitConnection[] = [
      {
        id: 'wire_smd_to_supply',
        from_component: 'r_smd',
        from_port: '1',
        to_component: 'v1',
        to_port: '+',
        points: [],
      },
    ];

    const layout = buildPcbLayoutFromCircuit(
      components,
      connections,
      { ...createDefaultPcbBoardConfig('SMD_Routing_Check'), preferSmdPassives: true }
    );
    const smdPads = layout.footprints.flatMap((fp) => fp.pads).filter((pad) => pad.drillMm === 0 && pad.netName !== null);
    expect(smdPads.length).toBeGreaterThan(0);

    for (const pad of smdPads) {
      const touchingTraces = layout.traces.filter((trace) => {
        if (trace.layer !== 'F.Cu' || !trace.netName) return false;
        if (pad.netName !== trace.netName) return false;
        return trace.points.some(
          (point) => Math.hypot(point.xMm - pad.xMm, point.yMm - pad.yMm) < 0.05
        );
      });
      expect(touchingTraces.length).toBeGreaterThan(0);
    }
  });
});
