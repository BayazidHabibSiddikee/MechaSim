import { describe, expect, it } from 'vitest';
import {
  checkValveFlowLpm,
  computeAccumulatorState,
  createFluidSolverContext,
  orificeFlowLpm,
  pressureReducerFlowLpm,
  pumpDeliveryFlowLpm,
  reliefValveFlowLpm,
  solveHydraulicSystem,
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

describe('Dedicated Hydraulic Solver (src/engine/solver/hydraulicSolver.ts)', () => {
  it('evaluates constitutive pressure-flow laws accurately across regimes', () => {
    // 1. Turbulent/laminar orifice law
    expect(orificeFlowLpm(0, 12)).toBe(0);
    expect(orificeFlowLpm(9, 12)).toBeCloseTo(36, 4);
    expect(orificeFlowLpm(-9, 12)).toBeCloseTo(-36, 4);

    // 2. Proportional relief cracking & bypass law
    expect(reliefValveFlowLpm(100, 100, 120, 50)).toBe(0);
    expect(reliefValveFlowLpm(120, 120, 120, 50)).toBe(0);
    const qReliefMid = reliefValveFlowLpm(122.4, 122.4, 120, 50); // half of 4.8 bar override band
    expect(qReliefMid).toBeGreaterThan(20);
    expect(qReliefMid).toBeLessThan(30);

    // 3. Check & pilot-operated check valve
    expect(checkValveFlowLpm(0.4, 0.5, 10, false)).toBe(0);
    expect(checkValveFlowLpm(4.5, 0.5, 10, false)).toBeCloseTo(20, 4);
    expect(checkValveFlowLpm(-10, 0.5, 10, false)).toBe(0);
    expect(checkValveFlowLpm(-4, 0.5, 10, true)).toBeCloseTo(-20, 4);

    // 4. Modulating pressure reducer
    expect(pressureReducerFlowLpm(150, 80, 80, 18, 40)).toBe(0);
    expect(pressureReducerFlowLpm(150, 40, 80, 18, 40)).toBeGreaterThan(30);
    expect(pressureReducerFlowLpm(150, 79.2, 80, 18, 40)).toBeLessThan(
      pressureReducerFlowLpm(150, 40, 80, 18, 40)
    );

    // 5. Pump volumetric slip & compensator unloading
    const qLowP = pumpDeliveryFlowLpm(10, 150, 30, false);
    const qHighP = pumpDeliveryFlowLpm(140, 150, 30, false);
    expect(qLowP).toBeGreaterThan(qHighP);
    expect(pumpDeliveryFlowLpm(160, 150, 30, false)).toBe(0);

    // 6. Adiabatic nitrogen accumulator gas law
    expect(computeAccumulatorState(50, 1.0, 60).storedOilL).toBe(0);
    const acc = computeAccumulatorState(120, 1.0, 60);
    expect(acc.storedOilL).toBeCloseTo(1 - Math.pow(61.013 / 121.013, 1 / 1.4), 4);
  });

  it('enforces volumetric flow conservation (Q_pump = Q_branch1 + Q_branch2) across parallel throttles', () => {
    const pump = comp('p1', 'gear_pump', { running: true, pressure_max: 150, flow_rate: 30 });
    const thr1 = comp('t1', 'throttle', { opening: 75, flow_max: 30 });
    const thr2 = comp('t2', 'throttle', { opening: 25, flow_max: 30 });
    const tank = comp('tk', 'tank', { volume: 60 });

    const components = [pump, thr1, thr2, tank];
    const connections = [
      wire('w1', 'p1', 'P', 't1', 'A'),
      wire('w2', 'p1', 'P', 't2', 'A'),
      wire('w3', 't1', 'B', 'tk', 'T'),
      wire('w4', 't2', 'B', 'tk', 'T'),
      wire('w5', 'p1', 'T', 'tk', 'T'),
    ];

    const compMap = new Map(components.map((c) => [c.id, c]));
    const ctx = createFluidSolverContext();
    const states: Record<string, ComponentSimState> = {
      p1: { portPressures: {} },
      t1: { portPressures: {} },
      t2: { portPressures: {} },
      tk: { portPressures: {}, tankVolumeL: 46.8, level: 0.78 },
    };

    // Step to steady state (1.0s)
    for (let i = 0; i < 50; i++) {
      solveHydraulicSystem(ctx, components, connections, compMap, states, 0.02, 'hydraulic');
    }

    const qPump = states.p1.flowRate ?? 0;
    const q1 = states.t1.flowRate ?? 0;
    const q2 = states.t2.flowRate ?? 0;
    const qTankReturn = states.tk.flowRate ?? 0;

    // Steady-state continuity: pump output equals sum of parallel branch flows & tank return
    expect(qPump).toBeGreaterThan(25);
    expect(q1 + q2).toBeCloseTo(qPump, 0);
    expect(qTankReturn).toBeCloseTo(qPump, 0);

    // 75% vs 25% opening -> branch 1 carries ~3x the flow of branch 2 at identical dP
    expect(q1 / Math.max(0.1, q2)).toBeCloseTo(3.0, 1);
  });

  it('propagates steady pressure drops across cascaded series orifices and pressure relief', () => {
    const pump = comp('p1', 'gear_pump', { running: true, pressure_max: 160, flow_rate: 30 });
    const thr = comp('th1', 'throttle', { opening: 40, flow_max: 30 });
    const rv = comp('rv1', 'relief_valve', { set_pressure: 60, flow_max: 50 });
    const gaugeUp = comp('g_up', 'pressure_gauge');
    const gaugeDown = comp('g_dn', 'pressure_gauge');
    const tank = comp('tk', 'tank', { volume: 60 });

    const components = [pump, thr, rv, gaugeUp, gaugeDown, tank];
    const connections = [
      wire('w1', 'p1', 'P', 'th1', 'A'),
      wire('w2', 'p1', 'P', 'g_up', 'P'),
      wire('w3', 'th1', 'B', 'rv1', 'P'),
      wire('w4', 'th1', 'B', 'g_dn', 'P'),
      wire('w5', 'rv1', 'T', 'tk', 'T'),
    ];

    const compMap = new Map(components.map((c) => [c.id, c]));
    const ctx = createFluidSolverContext();
    const states: Record<string, ComponentSimState> = Object.fromEntries(
      components.map((c) => [c.id, { portPressures: {} }])
    );

    for (let i = 0; i < 60; i++) {
      solveHydraulicSystem(ctx, components, connections, compMap, states, 0.02, 'hydraulic');
    }

    const pUp = states.g_up.reading ?? 0;
    const pDown = states.g_dn.reading ?? 0;

    // Downstream manifold regulated near 60 bar relief setpoint; upstream strictly higher by orifice ΔP
    expect(pDown).toBeGreaterThan(58);
    expect(pDown).toBeLessThan(68);
    expect(pUp).toBeGreaterThan(pDown + 15);
    expect(states.rv1.open).toBe(true);
    expect(states.rv1.reliefFlowLpm ?? 0).toBeGreaterThan(20);
  });
});
