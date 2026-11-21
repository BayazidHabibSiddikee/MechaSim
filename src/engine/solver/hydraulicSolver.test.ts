import { describe, expect, it } from 'vitest';
import {
  createFluidSolverContext,
  reliefValveFlowLpm,
  solveHydraulicSystem,
  stepReliefValveDynamics,
} from './hydraulicSolver';
import {
  CircuitComponent,
  CircuitConnection,
  ComponentSimState,
  SimulationSnapshot,
} from '../../types/circuit';

function mockComponent(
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

function mockConnection(
  id: string,
  from_component: string,
  from_port: string,
  to_component: string,
  to_port: string
): CircuitConnection {
  return { id, from_component, from_port, to_component, to_port, points: [] };
}

function runHydraulicSteps(
  components: CircuitComponent[],
  connections: CircuitConnection[],
  steps: number,
  dt = 0.02
): {
  states: Record<string, ComponentSimState>;
  connStates: SimulationSnapshot['connectionStates'];
} {
  const ctx = createFluidSolverContext();
  const compMap = new Map(components.map((c) => [c.id, c]));
  const states: Record<string, ComponentSimState> = {};

  for (const c of components) {
    states[c.id] = {
      portPressures: {},
      valvePos: Number(c.properties.valve_pos ?? (c.properties.actuated ? 1 : 0)),
      actuated: Boolean(c.properties.actuated),
      tankVolumeL: c.type === 'tank' ? Number(c.properties.volume ?? 50) * 0.78 : undefined,
      level: c.type === 'tank' ? 0.78 : undefined,
    };
  }

  let connStates: SimulationSnapshot['connectionStates'] = {};
  for (let i = 0; i < steps; i++) {
    connStates = solveHydraulicSystem(ctx, components, connections, compMap, states, dt, 'hydraulic');
  }

  return { states, connStates };
}

describe('hydraulicSolver — Pressure Propagation & Pressure-Dependent Relief Valve Dynamics', () => {
  it('propagates pump pressure downstream through an open 2/2 valve to a pressure gauge', () => {
    const pump = mockComponent('pump1', 'gear_pump', {
      running: true,
      pressure_max: 140,
      flow_rate: 30,
    });
    const valve = mockComponent('val1', 'valve_2_2', { actuated: true, valve_pos: 1 });
    const gauge = mockComponent('gauge1', 'pressure_gauge', { range_max: 250 });

    const components = [pump, valve, gauge];
    const connections = [
      mockConnection('c1', 'pump1', 'P', 'val1', 'P'),
      mockConnection('c2', 'val1', 'A', 'gauge1', 'P'),
    ];

    const { states } = runHydraulicSteps(components, connections, 60);

    expect(states.pump1.pressureA ?? 0).toBeGreaterThan(130);
    expect(states.gauge1.reading ?? 0).toBeGreaterThan(130);
    expect(Math.abs((states.pump1.pressureA ?? 0) - (states.gauge1.reading ?? 0))).toBeLessThan(2);
  });

  it('blocks downstream pressure propagation when an isolating 2/2 valve is closed', () => {
    const pump = mockComponent('pump1', 'gear_pump', {
      running: true,
      pressure_max: 140,
      flow_rate: 30,
    });
    const valve = mockComponent('val1', 'valve_2_2', { actuated: false, valve_pos: 0 });
    const gaugeUp = mockComponent('gauge_up', 'pressure_gauge', { range_max: 250 });
    const gaugeDown = mockComponent('gauge_down', 'pressure_gauge', { range_max: 250 });

    const components = [pump, valve, gaugeUp, gaugeDown];
    const connections = [
      mockConnection('c1', 'pump1', 'P', 'val1', 'P'),
      mockConnection('c2', 'pump1', 'P', 'gauge_up', 'P'),
      mockConnection('c3', 'val1', 'A', 'gauge_down', 'P'),
    ];

    const { states } = runHydraulicSteps(components, connections, 60);

    expect(states.gauge_up.reading ?? 0).toBeGreaterThan(130);
    expect(states.gauge_down.reading ?? 0).toBe(0);
  });

  it('models pressure-dependent relief flow to tank with active return-line flow and tank mass balance', () => {
    const pump = mockComponent('pump1', 'gear_pump', {
      running: true,
      pressure_max: 180,
      flow_rate: 30,
    });
    const relief = mockComponent('rv1', 'relief_valve', {
      set_pressure: 100,
      flow_max: 50,
    });
    const gauge = mockComponent('gauge1', 'pressure_gauge', { range_max: 250 });
    const tank = mockComponent('tank1', 'tank', { volume: 60 });

    const components = [pump, relief, gauge, tank];
    const connections = [
      mockConnection('c1', 'pump1', 'P', 'rv1', 'P'),
      mockConnection('c2', 'pump1', 'P', 'gauge1', 'P'),
      mockConnection('c3', 'rv1', 'T', 'tank1', 'T'),
    ];

    const initialTankVol = 60 * 0.78;
    const { states, connStates } = runHydraulicSteps(components, connections, 60);

    // Line pressure settles on the proportional override curve above 100 bar (not flat clamping)
    const pLine = states.gauge1.reading ?? 0;
    expect(pLine).toBeGreaterThan(101);
    expect(pLine).toBeLessThanOrEqual(108);

    // Relief valve opens proportionally and routes conserved bypass flow into tank
    expect(states.rv1.open).toBe(true);
    expect(states.rv1.valveOpening ?? 0).toBeGreaterThan(0.4);
    expect(states.rv1.reliefFlowLpm ?? 0).toBeGreaterThan(24);
    expect(states.tank1.pressureA).toBe(0);
    expect(states.tank1.flowRate ?? 0).toBeCloseTo(states.rv1.reliefFlowLpm ?? 0, 0);
    expect(states.tank1.tankVolumeL ?? 0).toBeGreaterThan(initialTankVol + 0.4);

    // Return line to tank (0 bar drain net) must still report active return flow
    expect(connStates.c3.flowing).toBe(true);
    expect(connStates.c3.flowLpm ?? 0).toBeGreaterThan(24);
  });

  it('exhibits a genuine pressure-flow override slope (higher flow requires higher upstream pressure)', () => {
    const runAtFlow = (flowRate: number) => {
      const pump = mockComponent('pump1', 'gear_pump', {
        running: true,
        pressure_max: 200,
        flow_rate: flowRate,
      });
      const relief = mockComponent('rv1', 'relief_valve', {
        set_pressure: 100,
        flow_max: 50,
      });
      const tank = mockComponent('tank1', 'tank', { volume: 60 });
      return runHydraulicSteps(
        [pump, relief, tank],
        [
          mockConnection('c1', 'pump1', 'P', 'rv1', 'P'),
          mockConnection('c2', 'rv1', 'T', 'tank1', 'T'),
        ],
        70
      ).states;
    };

    const lowFlow = runAtFlow(15);
    const highFlow = runAtFlow(60);

    // Higher bypass flow must produce larger poppet opening and higher steady-state override pressure
    expect(highFlow.rv1.pressureA ?? 0).toBeGreaterThan((lowFlow.rv1.pressureA ?? 0) + 2);
    expect(highFlow.rv1.valveOpening ?? 0).toBeGreaterThan((lowFlow.rv1.valveOpening ?? 0) * 2.5);
    expect(highFlow.tank1.flowRate ?? 0).toBeGreaterThan((lowFlow.tank1.flowRate ?? 0) * 3);
  });

  it('models dynamic poppet opening overshoot on rapid pressure rise and smooth recovery when unloading', () => {
    // Direct dynamic step verification
    const step1 = stepReliefValveDynamics(108, 0, 100, 50, 0, 0.002, { responseMs: 10 });
    const step2 = stepReliefValveDynamics(108, 0, 100, 50, step1.opening, 0.002, { responseMs: 10 });
    expect(step1.opening).toBeGreaterThan(0);
    expect(step2.opening).toBeGreaterThan(step1.opening);
    expect(step2.flowLpm).toBeGreaterThan(step1.flowLpm);

    // Full circuit transient overshoot & recovery test
    const pump = mockComponent('pump1', 'gear_pump', {
      running: true,
      pressure_max: 220,
      flow_rate: 45,
    });
    const relief = mockComponent('rv1', 'relief_valve', {
      set_pressure: 100,
      flow_max: 50,
      response_ms: 14,
    });
    const unloadValve = mockComponent('v1', 'valve_2_2', { actuated: false, valve_pos: 0 });
    const tank = mockComponent('tank1', 'tank', { volume: 60 });
    const components = [pump, relief, unloadValve, tank];
    const connections = [
      mockConnection('c1', 'pump1', 'P', 'rv1', 'P'),
      mockConnection('c2', 'pump1', 'P', 'v1', 'P'),
      mockConnection('c3', 'rv1', 'T', 'tank1', 'T'),
      mockConnection('c4', 'v1', 'A', 'tank1', 'T'),
    ];

    const ctx = createFluidSolverContext();
    const compMap = new Map(components.map((c) => [c.id, c]));
    const states: Record<string, ComponentSimState> = Object.fromEntries(
      components.map((c) => [
        c.id,
        {
          portPressures: {},
          valvePos: 0,
          actuated: false,
          tankVolumeL: c.type === 'tank' ? 46.8 : undefined,
        },
      ])
    );

    let peakP = 0;
    let steadyP = 0;
    for (let i = 0; i < 60; i++) {
      solveHydraulicSystem(ctx, components, connections, compMap, states, 0.02, 'hydraulic');
      const p = states.rv1.pressureA ?? 0;
      if (p > peakP) peakP = p;
      steadyP = p;
    }

    // Dynamic poppet inertia yields measurable transient pressure overshoot before settling
    expect(peakP).toBeGreaterThan(steadyP + 1);
    expect(steadyP).toBeGreaterThan(102);
    expect(steadyP).toBeLessThan(110);

    // Open unloading valve -> pressure drops and relief poppet smoothly reseats to zero flow
    unloadValve.properties.actuated = true;
    unloadValve.properties.valve_pos = 1;
    states.v1.actuated = true;
    states.v1.valvePos = 1;
    for (let i = 0; i < 40; i++) {
      solveHydraulicSystem(ctx, components, connections, compMap, states, 0.02, 'hydraulic');
    }

    expect(states.rv1.open).toBe(false);
    expect(states.rv1.valveOpening ?? 1).toBe(0);
    expect(states.rv1.reliefFlowLpm ?? 1).toBe(0);
  });

  it('accounts for return-line backpressure and requires a tank return path to relieve flow', () => {
    // 1. Return line routed through a restrictive throttle to tank -> backpressure at T shifts P upward
    const pump = mockComponent('pump1', 'gear_pump', {
      running: true,
      pressure_max: 200,
      flow_rate: 30,
    });
    const relief = mockComponent('rv1', 'relief_valve', { set_pressure: 100, flow_max: 50 });
    const retThrottle = mockComponent('th_ret', 'throttle', { opening: 60, flow_max: 30 });
    const tank = mockComponent('tank1', 'tank', { volume: 60 });

    const { states: backpressureStates } = runHydraulicSteps(
      [pump, relief, retThrottle, tank],
      [
        mockConnection('c1', 'pump1', 'P', 'rv1', 'P'),
        mockConnection('c2', 'rv1', 'T', 'th_ret', 'A'),
        mockConnection('c3', 'th_ret', 'B', 'tank1', 'T'),
      ],
      160
    );

    const pIn = backpressureStates.rv1.pressureA ?? 0;
    const pBack = backpressureStates.rv1.pressureB ?? 0;
    expect(pBack).toBeGreaterThan(30);
    // Upstream pressure rises by return-line backpressure (P_P = P_set + override + P_T)
    expect(pIn - pBack).toBeGreaterThan(100);
    expect(backpressureStates.tank1.flowRate ?? 0).toBeGreaterThan(25);
    expect(backpressureStates.tank1.flowRate ?? 0).toBeCloseTo(
      backpressureStates.rv1.reliefFlowLpm ?? 0,
      0
    );

    // 2. Relief valve with blocked/unconnected T port -> cannot dump flow to tank
    const { states: blockedStates } = runHydraulicSteps(
      [pump, relief],
      [mockConnection('c1', 'pump1', 'P', 'rv1', 'P')],
      120
    );

    expect(blockedStates.rv1.reliefFlowLpm ?? 1).toBeLessThan(0.5);
    expect(blockedStates.rv1.pressureB ?? 0).toBeGreaterThan(80);
    expect(blockedStates.pump1.pressureA ?? 0).toBeGreaterThan(190);
  });

  it('keeps relief valve seated with zero bypass flow when line pressure stays below set_pressure', () => {
    // Direct constitutive check
    expect(reliefValveFlowLpm(80, 80, 120, 50)).toBe(0);
    expect(reliefValveFlowLpm(120, 120, 120, 50)).toBe(0);
    expect(reliefValveFlowLpm(124, 124, 120, 50)).toBeGreaterThan(0);
    // Backpressure check: P_in = 130, P_T = 20 -> dP = 110 < set_pressure 120 -> seated
    expect(reliefValveFlowLpm(130, 110, 120, 50)).toBe(0);

    // Full circuit check: 90 bar pump against 140 bar relief valve
    const pump = mockComponent('pump1', 'gear_pump', {
      running: true,
      pressure_max: 90,
      flow_rate: 30,
    });
    const relief = mockComponent('rv1', 'relief_valve', {
      set_pressure: 140,
      flow_max: 50,
    });
    const tank = mockComponent('tank1', 'tank', { volume: 60 });

    const { states } = runHydraulicSteps(
      [pump, relief, tank],
      [
        mockConnection('c1', 'pump1', 'P', 'rv1', 'P'),
        mockConnection('c2', 'rv1', 'T', 'tank1', 'T'),
      ],
      50
    );

    expect(states.pump1.pressureA ?? 0).toBeGreaterThan(80);
    expect(states.pump1.pressureA ?? 0).toBeLessThanOrEqual(95);
    expect(states.rv1.open).toBe(false);
    expect(states.rv1.reliefFlowLpm ?? 0).toBe(0);
    expect(states.rv1.valveOpening ?? 0).toBe(0);
  });
});
