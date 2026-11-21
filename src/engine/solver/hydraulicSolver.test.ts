import { describe, expect, it } from 'vitest';
import {
  createFluidSolverContext,
  reliefValveFlowLpm,
  solveHydraulicSystem,
} from './hydraulicSolver';
import { CircuitComponent, CircuitConnection, ComponentSimState } from '../../types/circuit';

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
): Record<string, ComponentSimState> {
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

  for (let i = 0; i < steps; i++) {
    solveHydraulicSystem(ctx, components, connections, compMap, states, dt, 'hydraulic');
  }

  return states;
}

describe('hydraulicSolver — Basic Pressure Propagation & Relief Valve Clamping', () => {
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

    const states = runHydraulicSteps(components, connections, 60);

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

    const states = runHydraulicSteps(components, connections, 60);

    expect(states.gauge_up.reading ?? 0).toBeGreaterThan(130);
    expect(states.gauge_down.reading ?? 0).toBe(0);
  });

  it('clamps upstream line pressure via relief valve cracking and routes bypass flow to tank', () => {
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

    const states = runHydraulicSteps(components, connections, 60);

    // Line pressure must be clamped within the proportional override band above 100 bar (well below 180 bar pump max)
    const pLine = states.gauge1.reading ?? 0;
    expect(pLine).toBeGreaterThanOrEqual(99);
    expect(pLine).toBeLessThanOrEqual(112);

    // Relief valve must report open with real bypass flow matching pump output returning to tank
    expect(states.rv1.open).toBe(true);
    expect(states.rv1.reliefFlowLpm ?? 0).toBeGreaterThan(24);
    expect(states.tank1.pressureA).toBe(0);
    expect(states.tank1.flowRate ?? 0).toBeGreaterThan(24);
  });

  it('keeps relief valve seated with zero bypass flow when line pressure stays below set_pressure', () => {
    // Direct constitutive check
    expect(reliefValveFlowLpm(80, 80, 120, 50)).toBe(0);
    expect(reliefValveFlowLpm(120, 120, 120, 50)).toBe(0);
    expect(reliefValveFlowLpm(124, 124, 120, 50)).toBeGreaterThan(0);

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

    const states = runHydraulicSteps(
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
  });
});
