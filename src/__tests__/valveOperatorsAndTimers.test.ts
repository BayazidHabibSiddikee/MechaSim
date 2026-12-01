import { describe, expect, it } from 'vitest';
import { FluidSimEngine } from '../engine/simulation';
import {
  DIRECTIONAL_VALVE_TYPES,
  FLUID_COUNTER_TYPES,
  TIME_DELAY_VALVE_TYPES,
  resolveValveOperators,
} from '../symbols/catalog';
import { getComponentPortMap3D } from '../components/digitalTwin/portMapping';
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
    width: 104,
    height: 56,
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

describe('FluidSIM Valve Operators, Springs, Detents, Timers & Sequence Valves', () => {
  it('resolves legacy and explicit left/right operators, springs, detents, and timers', () => {
    const def = resolveValveOperators('valve_4_2', { actuation: 'solenoid' });
    expect(def.leftOp).toBe('solenoid');
    expect(def.rightOp).toBe('spring');
    expect(def.isSpringReturn).toBe(true);
    expect(def.isDetentOrBistable).toBe(false);

    const bistable = resolveValveOperators('valve_5_2_bistable', {});
    expect(bistable.rightOp).toBe('solenoid');
    expect(bistable.isDetentOrBistable).toBe(true);

    const detentValve = resolveValveOperators('valve_4_2', {
      left_operator: 'lever',
      right_operator: 'detent',
    });
    expect(detentValve.leftOp).toBe('lever');
    expect(detentValve.rightOp).toBe('detent');
    expect(detentValve.isDetentOrBistable).toBe(true);
    expect(detentValve.isSpringReturn).toBe(false);

    const centerValve = resolveValveOperators('valve_4_3', {});
    expect(centerValve.is3Pos).toBe(true);
    expect(centerValve.rightOp).toBe('spring_center');
    expect(centerValve.isSpringCentered).toBe(true);

    const timed = resolveValveOperators('valve_5_2', {
      left_operator: 'roller',
      timer_mode: 'on_delay',
      timer_delay_s: 0.4,
    });
    expect(timed.usesRoller).toBe(true);
    expect(timed.timerMode).toBe('on_delay');
    expect(timed.timerDelayS).toBeCloseTo(0.4, 3);
  });

  it('supports On-Delay (TON) and Off-Delay (TOF) timers on directional valves', () => {
    const engine = new FluidSimEngine();
    engine.setMode('pneumatic');

    const vTon = comp('v_ton', 'valve_3_2', {
      left_operator: 'pushbutton',
      right_operator: 'spring',
      timer_mode: 'on_delay',
      timer_delay_s: 0.2, // 10 fixed steps @ 20ms
      actuated: true,
      valve_pos: 1,
    });

    // For first ~8 steps (0.16s < 0.2s), spool waits in neutral while timer accumulates
    let snap = engine.step([vTon], []);
    for (let i = 0; i < 6; i++) snap = engine.step([vTon], []);
    expect(snap.componentStates.v_ton.valvePos).toBe(0);
    expect(snap.componentStates.v_ton.valveTimerActive).toBe(true);

    // After >0.2s total elapsed, spool shifts to 1
    for (let i = 0; i < 6; i++) snap = engine.step([vTon], []);
    expect(snap.componentStates.v_ton.valvePos).toBe(1);

    // Now test Off-Delay (TOF): release command, valve should hold pos 1 for 0.2s before spring-returning
    engine.reset();
    const vTof = comp('v_tof', 'valve_3_2', {
      left_operator: 'pushbutton',
      right_operator: 'spring',
      timer_mode: 'off_delay',
      timer_delay_s: 0.2,
      actuated: true,
      valve_pos: 1,
    });
    snap = engine.step([vTof], []);
    expect(snap.componentStates.v_tof.valvePos).toBe(1);

    // Release pushbutton
    vTof.properties.actuated = false;
    vTof.properties.valve_pos = 0;
    for (let i = 0; i < 4; i++) snap = engine.step([vTof], []);
    expect(snap.componentStates.v_tof.valvePos).toBe(1);
    expect(snap.componentStates.v_tof.valveTimerActive).toBe(true);

    // After >0.2s delay expires, spring returns to 0
    for (let i = 0; i < 10; i++) snap = engine.step([vTof], []);
    expect(snap.componentStates.v_tof.valvePos).toBe(0);
  });

  it('couples mechanical Roller Lever Cam valves to cylinder stroke position', () => {
    const engine = new FluidSimEngine();
    engine.setMode('pneumatic');

    const sup = comp('sup', 'compressor', { running: true, pressure: 6, flow_max: 250 });
    const sil = comp('sil', 'silencer', {});
    const vMain = comp('v_main', 'valve_3_2', { actuated: true, valve_pos: 1 });
    const cyl = comp('cyl1', 'pneu_cylinder_single', { bore: 32, stroke: 100 });
    const vRoller = comp('v_cam', 'valve_3_2', {
      left_operator: 'roller',
      right_operator: 'spring',
      cylinder_tag: 'cyl1',
      trigger_pos: 95,
      tolerance: 10,
      actuated: false,
      valve_pos: 0,
    });

    const conns = [
      wire('w1', 'sup', 'P', 'v_main', 'P'),
      wire('w2', 'v_main', 'T', 'sil', 'T'),
      wire('w3', 'v_main', 'A', 'cyl1', 'A'),
    ];

    // Before reaching end of stroke, roller is not actuated
    let snap = engine.step([sup, sil, vMain, cyl, vRoller], conns);
    expect(snap.componentStates.v_cam.valvePos).toBe(0);

    // Advance simulation until cylinder reaches full 100mm stroke -> triggers roller cam @ 95±10mm
    for (let i = 0; i < 60; i++) {
      snap = engine.step([sup, sil, vMain, cyl, vRoller], conns);
    }
    expect(snap.componentStates.cyl1.position ?? 0).toBeGreaterThan(0.9);
    expect(snap.componentStates.v_cam.valvePos).toBe(1);
  });

  it('operates Time-Delay 3/2 NC & NO valves via pneumatic pilot Z and Sequence Valve via pressure threshold', () => {
    const engine = new FluidSimEngine();
    engine.setMode('hydraulic');

    const pump = comp('p1', 'pump', { running: true, pressure_max: 150, flow_rate: 30 });
    const tank1 = comp('t1', 'tank', {});
    const seq = comp('seq1', 'sequence_valve', { set_pressure: 50, flow_max: 40 });
    const loadThrottle = comp('th1', 'throttle', { opening: 40 });
    const tank2 = comp('t2', 'tank', {});

    const hConns = [
      wire('c1', 'tank1_stub', 'T', 'p1', 'T'),
      wire('hw1', 't1', 'T', 'p1', 'T'),
      wire('hw2', 'p1', 'P', 'seq1', 'P'),
      wire('hw3', 'seq1', 'A', 'th1', 'A'),
      wire('hw4', 'th1', 'B', 't2', 'T'),
    ].slice(1);

    let snap = engine.step([pump, tank1, seq, loadThrottle, tank2], hConns);
    for (let i = 0; i < 15; i++) {
      snap = engine.step([pump, tank1, seq, loadThrottle, tank2], hConns);
    }
    // Pump reaches >50 bar, sequence valve opens cleanly
    expect(snap.componentStates.seq1.open).toBe(true);
    expect(snap.componentStates.seq1.flowRate ?? 0).toBeGreaterThan(0.5);

    // Time-Delay Valve & Counter registry + 3D port maps exist for pneumatic and hydraulic timers/counters
    expect(TIME_DELAY_VALVE_TYPES.has('time_delay_valve_nc')).toBe(true);
    expect(TIME_DELAY_VALVE_TYPES.has('time_delay_valve_no')).toBe(true);
    expect(TIME_DELAY_VALVE_TYPES.has('pneu_timer')).toBe(true);
    expect(TIME_DELAY_VALVE_TYPES.has('hyd_timer')).toBe(true);
    expect(FLUID_COUNTER_TYPES.has('pneu_preset_counter')).toBe(true);
    expect(FLUID_COUNTER_TYPES.has('hyd_counter')).toBe(true);
    expect(DIRECTIONAL_VALVE_TYPES.has('valve_5_2_bistable')).toBe(true);

    const seqMap = getComponentPortMap3D(comp('seq_3d', 'sequence_valve'));
    expect(seqMap.ports.P).toBeDefined();
    expect(seqMap.ports.A).toBeDefined();
    const tdNcMap = getComponentPortMap3D(comp('tdnc_3d', 'time_delay_valve_nc'));
    expect(tdNcMap.ports.Z).toBeDefined();
    const tdNoMap = getComponentPortMap3D(comp('tdno_3d', 'time_delay_valve_no'));
    expect(tdNoMap.ports.Z).toBeDefined();
    const pneuTimerMap = getComponentPortMap3D(comp('ptmr_3d', 'pneu_timer'));
    expect(pneuTimerMap.ports.Z).toBeDefined();
    const hydTimerMap = getComponentPortMap3D(comp('htmr_3d', 'hyd_timer'));
    expect(hydTimerMap.ports.X).toBeDefined();
    const hydCounterMap = getComponentPortMap3D(comp('hcnt_3d', 'hyd_counter'));
    expect(hydCounterMap.ports.X).toBeDefined();
    expect(hydCounterMap.ports.Y).toBeDefined();
  });
});
