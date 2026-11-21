import { describe, expect, it } from 'vitest';
import { FluidSimEngine } from '../engine/simulation';
import { CircuitComponent, CircuitConnection } from '../types/circuit';

function comp(
  id: string,
  type: string,
  properties: Record<string, number | string | boolean> = {}
): CircuitComponent {
  return {
    id,
    type,
    name: id,
    x: 0,
    y: 0,
    width: 80,
    height: 60,
    rotation: 0,
    properties,
  };
}

function wire(
  id: string,
  from_component: string,
  from_port: string,
  to_component: string,
  to_port: string
): CircuitConnection {
  return { id, from_component, from_port, to_component, to_port, points: [] };
}

function runSteps(
  engine: FluidSimEngine,
  components: CircuitComponent[],
  connections: CircuitConnection[],
  steps: number
) {
  let snap = engine.step(components, connections);
  for (let i = 1; i < steps; i++) {
    snap = engine.step(components, connections);
  }
  return snap;
}

describe('Fluid Network Solver', () => {
  it('models relief valve proportional cracking, bypass flow to tank, and pressure recovery', () => {
    const engine = new FluidSimEngine();
    const pump = comp('p1', 'gear_pump', { running: true, pressure_max: 200, flow_rate: 40 });
    const rv = comp('rv1', 'relief_valve', { set_pressure: 100, flow_max: 60 });
    const v22 = comp('v1', 'valve_2_2', { actuated: false, valve_pos: 0 });
    const tank = comp('t1', 'tank', { volume: 50 });
    const gauge = comp('g1', 'pressure_gauge', { range_max: 250 });

    const components = [pump, rv, v22, tank, gauge];
    const connections = [
      wire('w1', 'p1', 'P', 'rv1', 'P'),
      wire('w2', 'p1', 'P', 'v1', 'P'),
      wire('w3', 'p1', 'P', 'g1', 'P'),
      wire('w4', 'rv1', 'T', 't1', 'T'),
      wire('w5', 'v1', 'A', 't1', 'T'),
    ];

    // Closed 2/2 valve -> pump dead-heads against relief valve set at 100 bar
    const deadHead = runSteps(engine, components, connections, 60);
    const pDead = deadHead.componentStates.g1.reading ?? 0;
    const rvState = deadHead.componentStates.rv1;

    expect(pDead).toBeGreaterThanOrEqual(100);
    expect(pDead).toBeLessThan(112); // Realistic override band above 100 bar
    expect(rvState.open).toBe(true);
    expect(rvState.reliefFlowLpm ?? 0).toBeGreaterThan(30); // Real bypass flow returning to tank!
    expect(deadHead.componentStates.t1.flowRate ?? 0).toBeGreaterThan(30);
    expect(deadHead.componentStates.t1.tankVolumeL ?? 0).toBeGreaterThan(39); // Tank volume rose from return flow

    // Open 2/2 valve -> unloads pump directly to tank; relief valve must reseat & recover!
    v22.properties.actuated = true;
    v22.properties.valve_pos = 1;
    const unloaded = runSteps(engine, components, connections, 40);
    expect(unloaded.componentStates.g1.reading ?? 0).toBeLessThan(15);
    expect(unloaded.componentStates.rv1.open).toBe(false);
    expect(unloaded.componentStates.rv1.reliefFlowLpm ?? 0).toBeLessThan(0.1);
  });

  it('enforces check valve forward conduction and strict reverse blocking', () => {
    const engine = new FluidSimEngine();
    const pump = comp('p1', 'gear_pump', { running: true, pressure_max: 120, flow_rate: 25 });
    const chk = comp('c1', 'check_valve', { cracking_pressure: 2 });
    const gauge = comp('g1', 'pressure_gauge', { range_max: 250 });

    // Forward direction: P -> A -> B -> Gauge
    const forwardComps = [pump, chk, gauge];
    const forwardConns = [
      wire('w1', 'p1', 'P', 'c1', 'A'),
      wire('w2', 'c1', 'B', 'g1', 'P'),
    ];
    const snapFwd = runSteps(engine, forwardComps, forwardConns, 50);
    expect(snapFwd.componentStates.g1.reading ?? 0).toBeGreaterThan(110);

    // Reverse direction: P -> B (blocked!) -> A -> Gauge
    engine.reset();
    const revConns = [
      wire('w1', 'p1', 'P', 'c1', 'B'),
      wire('w2', 'c1', 'A', 'g1', 'P'),
    ];
    const snapRev = runSteps(engine, forwardComps, revConns, 50);
    expect(snapRev.componentStates.g1.reading ?? 0).toBeLessThan(0.5);
  });

  it('unlocks pilot check valve in reverse only when pilot pressure X meets threshold', () => {
    const engine = new FluidSimEngine();
    const pumpMain = comp('p1', 'gear_pump', { running: true, pressure_max: 100, flow_rate: 25 });
    const pumpPilot = comp('p2', 'gear_pump', { running: false, pressure_max: 40, flow_rate: 10 });
    const pchk = comp('pc1', 'pilot_check_valve', { cracking_pressure: 0.5, pilot_pressure: 20 });
    const gauge = comp('g1', 'pressure_gauge', { range_max: 250 });

    const components = [pumpMain, pumpPilot, pchk, gauge];
    const connections = [
      wire('w1', 'p1', 'P', 'pc1', 'B'), // Reverse direction
      wire('w2', 'pc1', 'A', 'g1', 'P'),
      wire('w3', 'p2', 'P', 'pc1', 'X'),
    ];

    // Pilot OFF -> blocked
    const locked = runSteps(engine, components, connections, 40);
    expect(locked.componentStates.g1.reading ?? 0).toBeLessThan(0.5);

    // Pilot ON (>= 20 bar) -> unlocks reverse flow!
    pumpPilot.properties.running = true;
    const unlocked = runSteps(engine, components, connections, 50);
    expect(unlocked.componentStates.g1.reading ?? 0).toBeGreaterThan(85);
  });

  it('supports 4/3 valve center configurations: closed vs tandem vs open', () => {
    const testCenter = (centerType: 'closed' | 'tandem' | 'open') => {
      const engine = new FluidSimEngine();
      const pump = comp('p1', 'gear_pump', { running: true, pressure_max: 150, flow_rate: 30 });
      const valve = comp('v43', 'valve_4_3', { valve_pos: 0, actuated: false, center_type: centerType });
      const tank = comp('t1', 'tank', { volume: 50 });
      const gaugeP = comp('gp', 'pressure_gauge', { range_max: 250 });
      const components = [pump, valve, tank, gaugeP];
      const connections = [
        wire('w1', 'p1', 'P', 'v43', 'P'),
        wire('w2', 'p1', 'P', 'gp', 'P'),
        wire('w3', 'v43', 'T', 't1', 'T'),
      ];
      return runSteps(engine, components, connections, 50).componentStates.gp.reading ?? 0;
    };

    const pClosed = testCenter('closed');
    const pTandem = testCenter('tandem');
    const pOpen = testCenter('open');

    // Closed center dead-heads pump at ~150 bar; tandem and open unload P -> T at low drop (<15 bar)
    expect(pClosed).toBeGreaterThan(135);
    expect(pTandem).toBeLessThan(15);
    expect(pOpen).toBeLessThan(15);
  });

  it('regulates downstream pressure via pressure reducing valve', () => {
    const engine = new FluidSimEngine();
    const pump = comp('p1', 'gear_pump', { running: true, pressure_max: 180, flow_rate: 30 });
    const red = comp('pr1', 'pressure_reducer', { set_pressure: 70, flow_max: 40 });
    const gauge = comp('g1', 'pressure_gauge', { range_max: 250 });

    const snap = runSteps(
      engine,
      [pump, red, gauge],
      [wire('w1', 'p1', 'P', 'pr1', 'P'), wire('w2', 'pr1', 'A', 'g1', 'P')],
      60
    );
    const pOut = snap.componentStates.g1.reading ?? 0;
    expect(pOut).toBeGreaterThan(60);
    expect(pOut).toBeLessThanOrEqual(73);
  });

  it('restricts flow through throttle valve proportional to opening percentage', () => {
    const measureFlow = (opening: number) => {
      const engine = new FluidSimEngine();
      const pump = comp('p1', 'gear_pump', { running: true, pressure_max: 100, flow_rate: 30 });
      const thr = comp('th1', 'throttle', { opening, flow_max: 30 });
      const tank = comp('t1', 'tank', { volume: 50 });
      const snap = runSteps(
        engine,
        [pump, thr, tank],
        [wire('w1', 'p1', 'P', 'th1', 'A'), wire('w2', 'th1', 'B', 't1', 'T')],
        50
      );
      return snap.componentStates.th1.flowRate ?? 0;
    };

    const qSmall = measureFlow(15);
    const qLarge = measureFlow(90);
    expect(qLarge).toBeGreaterThan(qSmall * 2.5);
  });
});
