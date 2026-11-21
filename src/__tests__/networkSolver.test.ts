import { describe, expect, it } from 'vitest';
import {
  buildHydraulicTopology,
  createFluidSolverContext,
  createNetworkFlowAccumulators,
} from '../engine/solver/networkSolver';
import {
  computeAccumulatorState,
  initializeNetPressures,
  integrateNetPressures,
  orificeFlowLpm,
  persistPortPressures,
  propagateNetworkSubstep,
} from '../engine/solver/hydraulicSolver';
import { CircuitComponent, CircuitConnection, ComponentSimState } from '../types/circuit';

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

describe('Hydraulic Network Topology & Pressure Propagation Solver (networkSolver.ts)', () => {
  it('merges wire-connected fluid ports into shared manifolds and pins drain nets', () => {
    const pump = comp('p1', 'gear_pump', { running: true, pressure_max: 150, flow_rate: 30 });
    const gauge = comp('g1', 'pressure_gauge');
    const acc = comp('a1', 'accumulator', { volume: 2.0, pre_charge: 80 });
    const tank = comp('t1', 'tank', { volume: 50 });

    const components = [pump, gauge, acc, tank];
    const connections = [
      wire('w1', 'p1', 'P', 'g1', 'P'),
      wire('w2', 'p1', 'P', 'a1', 'P'),
      wire('w3', 'p1', 'T', 't1', 'T'),
    ];
    const compMap = new Map(components.map((c) => [c.id, c]));
    const states: Record<string, ComponentSimState> = {};

    const topo = buildHydraulicTopology(components, connections, compMap, states, 'hydraulic');

    // Pump P, Gauge P, and Accumulator P must share one manifold net
    const pumpPNet = topo.getNet('p1', 'P');
    expect(pumpPNet).toBeGreaterThanOrEqual(0);
    expect(topo.getNet('g1', 'P')).toBe(pumpPNet);
    expect(topo.getNet('a1', 'P')).toBe(pumpPNet);

    // Adiabatic accumulator registers on the manifold and boosts compliance above hydraulic base (0.0018)
    expect(topo.accumulatorNets).toHaveLength(1);
    expect(topo.accumulatorNets[0].netId).toBe(pumpPNet);
    expect(topo.netCap[pumpPNet]).toBeGreaterThan(0.015);

    // Verify exact adiabatic nitrogen gas law P * V^1.4 = const
    expect(computeAccumulatorState(70, 2.0, 80).storedOilL).toBe(0);
    const above = computeAccumulatorState(120, 1.0, 60);
    const expectedOil = 1.0 * (1 - Math.pow((60 + 1.013) / (120 + 1.013), 1 / 1.4));
    expect(above.storedOilL).toBeCloseTo(expectedOil, 4);
    expect(above.capacitanceLPerBar).toBeGreaterThan(0.003);

    // Tank T & Pump T share a drain net pinned to atmospheric 0 bar
    const tankNet = topo.getNet('t1', 'T');
    expect(topo.getNet('p1', 'T')).toBe(tankNet);
    expect(topo.isDrainNet[tankNet]).toBe(1);
    expect(topo.isDrainNet[pumpPNet]).toBe(0);
  });

  it('propagates and integrates manifold pressures smoothly across substeps without React', () => {
    const pump = comp('p1', 'gear_pump', { running: true, pressure_max: 120, flow_rate: 30 });
    const valve = comp('v1', 'valve_2_2', { actuated: true, valve_pos: 1 });
    const gauge = comp('g1', 'pressure_gauge');
    const components = [pump, valve, gauge];
    const connections = [
      wire('w1', 'p1', 'P', 'v1', 'P'),
      wire('w2', 'v1', 'A', 'g1', 'P'),
    ];
    const compMap = new Map(components.map((c) => [c.id, c]));
    const states: Record<string, ComponentSimState> = {
      v1: { portPressures: {}, valvePos: 1, actuated: true },
    };

    const ctx = createFluidSolverContext();
    const topo = buildHydraulicTopology(components, connections, compMap, states, 'hydraulic');
    const netP = initializeNetPressures(ctx, topo);
    const acc = createNetworkFlowAccumulators(topo.numNets);

    // Propagate 500 substeps (0.5s at h = 0.001s):
    // 2 manifolds * 0.0018 L/bar = 0.0036 L/bar; 30 L/min = 0.5 L/s -> 0.25 L / 0.0036 ≈ 69.4 bar
    for (let i = 0; i < 500; i++) {
      const netQ = propagateNetworkSubstep(topo, components, compMap, netP, acc, 0.001);
      integrateNetPressures(topo, netP, netQ, 0.001);
    }
    expect(netP[topo.getNet('p1', 'P')]).toBeGreaterThan(65);
    expect(netP[topo.getNet('p1', 'P')]).toBeLessThan(72);

    // Continue another 500 substeps (total 1.0s) -> reaches steady-state 120 bar across both manifolds
    for (let i = 0; i < 500; i++) {
      const netQ = propagateNetworkSubstep(topo, components, compMap, netP, acc, 0.001);
      integrateNetPressures(topo, netP, netQ, 0.001);
    }
    persistPortPressures(ctx, topo, netP);

    const pPump = ctx.portPressures.get('p1::P') ?? 0;
    const pGauge = ctx.portPressures.get('g1::P') ?? 0;
    expect(pPump).toBeGreaterThan(110);
    expect(pGauge).toBeGreaterThan(110);
    expect(Math.abs(pPump - pGauge)).toBeLessThan(1.5);
  });

  it('evaluates smooth orifice flow law symmetrically without singularity near zero dP', () => {
    expect(orificeFlowLpm(0, 10)).toBe(0);
    expect(orificeFlowLpm(4, 10)).toBeCloseTo(20, 4);
    expect(orificeFlowLpm(-4, 10)).toBeCloseTo(-20, 4);
    expect(orificeFlowLpm(0.1, 10)).toBeGreaterThan(0);
    expect(orificeFlowLpm(0.1, 10)).toBeLessThan(orificeFlowLpm(0.25, 10));
  });
});
