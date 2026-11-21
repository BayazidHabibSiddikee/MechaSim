import { describe, expect, it } from 'vitest';
import { FluidSimEngine } from '../engine/simulation';
import { computeMotorMechanics, getCylinderGeometry, stepCylinderDynamics } from '../engine/mechanicalSolver';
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
    width: 100,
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

describe('Mechanical Solver & Analytical Hand-Calculation Verification', () => {
  it('follows Newtons Second Law a = (F_net - F_load - F_friction) / m without artificial scaling hacks', () => {
    const cyl = comp('cyl1', 'cylinder_double', {
      bore: 50,
      rod_diameter: 20,
      stroke: 200,
      mass: 10,
      load_force: 5000,
      friction: 100,
    });
    const geom = getCylinderGeometry(cyl, 'hydraulic');

    // Hand calculation at P_A = 50 bar, P_B = 0 bar:
    // A_bore = pi * 0.05^2 / 4 = 0.0019634954 m^2
    // F_A = 50 * 1e5 * A_bore = 9817.48 N
    // F_net = 9817.48 - 5000 - 100 = 4717.48 N
    // a = F_net / 10 kg = 471.75 m/s^2
    const dt = 0.001;
    const res = stepCylinderDynamics(
      cyl,
      { position: 0.2, velocity: 0, portPressures: {} },
      50,
      0,
      dt,
      'hydraulic'
    );
    const expectedFA = 50 * 1e5 * geom.boreArea;
    const expectedFNet = expectedFA - 5000 - 100;
    const expectedVel = (expectedFNet / 10) * dt;

    expect(res.forceNetN).toBeCloseTo(expectedFNet, 1);
    expect(res.velocity).toBeCloseTo(expectedVel, 4);
  });

  it('passes the full 9-step hydraulic load & relief benchmark circuit', () => {
    // Audit reference circuit: Pump + Relief Valve (120 bar) + 4/3 Center-Closed + Double Cylinder + Gauge + Tank
    const engine = new FluidSimEngine();
    const pump = comp('pump1', 'gear_pump', { running: true, pressure_max: 180, flow_rate: 30 });
    const relief = comp('rv1', 'relief_valve', { set_pressure: 120, flow_max: 60 });
    const valve = comp('v43', 'valve_4_3', { valve_pos: 0, actuated: false, center_type: 'closed' });
    const cyl = comp('cyl1', 'cylinder_double', {
      bore: 50,
      rod_diameter: 20,
      stroke: 200,
      mass: 4,
      load_force: 2000,
      friction: 40,
    });
    const tank = comp('tank1', 'tank', { volume: 50 });
    const gauge = comp('g1', 'pressure_gauge', { range_max: 250 });

    const components = [pump, relief, valve, cyl, tank, gauge];
    const connections = [
      wire('w1', 'pump1', 'P', 'v43', 'P'),
      wire('w2', 'pump1', 'P', 'rv1', 'P'),
      wire('w3', 'pump1', 'P', 'g1', 'P'),
      wire('w4', 'rv1', 'T', 'tank1', 'T'),
      wire('w5', 'v43', 'A', 'cyl1', 'A'),
      wire('w6', 'v43', 'B', 'cyl1', 'B'),
      wire('w7', 'v43', 'T', 'tank1', 'T'),
    ];

    // Step 1-2: Start pump in center-closed neutral -> pressure builds to relief valve (~120 bar), cylinder holds at 0
    const sNeutral = runSteps(engine, components, connections, 50);
    expect(sNeutral.componentStates.g1.reading ?? 0).toBeGreaterThanOrEqual(119);
    expect(sNeutral.componentStates.rv1.open).toBe(true);
    expect(sNeutral.componentStates.cyl1.position ?? 0).toBeCloseTo(0, 2);

    // Step 3-4: Shift 4/3 valve to Extend (+1) -> cylinder extends smoothly toward 1.0 under 2000 N load
    valve.properties.valve_pos = 1;
    valve.properties.actuated = true;
    const sExtend = runSteps(engine, components, connections, 80); // 1.6s -> full 0.2m stroke at ~0.25 m/s
    expect(sExtend.componentStates.cyl1.position ?? 0).toBeGreaterThan(0.95);

    // Step 5-6: Shift 4/3 valve to Retract (-1) -> cylinder retracts back to 0.0
    valve.properties.valve_pos = -1;
    valve.properties.actuated = true;
    const sRetract = runSteps(engine, components, connections, 80);
    expect(sRetract.componentStates.cyl1.position ?? 1).toBeLessThan(0.05);

    // Step 7-9: Increase external load above max relief force (F_max@120bar = 120e5 * 0.0019635 = 23,562 N)
    // Set load_force = 35,000 N -> cylinder must stall, system hits 120 bar relief & diverts bypass flow to tank!
    cyl.properties.load_force = 35000;
    valve.properties.valve_pos = 1;
    const sOverload = runSteps(engine, components, connections, 60);
    expect(sOverload.componentStates.cyl1.position ?? 1).toBeLessThan(0.05);
    expect(sOverload.componentStates.g1.reading ?? 0).toBeGreaterThanOrEqual(119);
    expect(sOverload.componentStates.rv1.open).toBe(true);
    expect(sOverload.componentStates.rv1.reliefFlowLpm ?? 0).toBeGreaterThan(20);
  });

  it('computes exact hydraulic motor speed n = Q*1000*eta_v/D and torque T = dP*D/(20*pi)*eta_m', () => {
    const motor = comp('m1', 'motor', {
      displacement: 25, // cc/rev
      rpm_max: 3000,
      vol_eff: 0.92,
      mech_eff: 0.90,
    });
    const dpBar = 100;
    const flowLpm = 30;
    const res = computeMotorMechanics(motor, 0, dpBar, flowLpm, 0.02);

    const expectedRpm = Math.round((flowLpm * 1000 * 0.92) / 25); // 1104 RPM
    const expectedTorque = Number((((dpBar * 25) / (20 * Math.PI)) * 0.9).toFixed(2)); // 35.81 Nm

    expect(res.speedRpm).toBe(expectedRpm);
    expect(res.torqueNm).toBeCloseTo(expectedTorque, 2);
  });
});
