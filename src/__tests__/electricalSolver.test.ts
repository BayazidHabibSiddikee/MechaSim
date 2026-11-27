import { describe, expect, it } from 'vitest';
import { FluidSimEngine } from '../engine/simulation';
import { CircuitComponent, CircuitConnection } from '../types/circuit';
import {
  buildSensorTypeSwap,
  getSensorConnectionStatus,
} from '../utils/sensorHelpers';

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
    height: 50,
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

describe('Closed-Loop Electrical & Digital Logic Solver', () => {
  it('refuses to energize a lamp when its return terminal K is open (no return path)', () => {
    const engine = new FluidSimEngine();
    const dc = comp('dc1', 'dc_supply', { voltage: 24, running: true });
    const lamp = comp('l1', 'lamp', { resistance: 48 });

    // Only terminal A is wired to +24V; terminal K is floating!
    const snap = engine.step([dc, lamp], [wire('w1', 'dc1', '+', 'l1', 'A')]);

    expect(snap.componentStates.l1.energized).toBe(false);
    expect(snap.componentStates.l1.currentA).toBeCloseTo(0, 3);
    expect(snap.componentStates.l1.voltage).toBeCloseTo(0, 2);
  });

  it('energizes lamp with exact Ohms law current I = V / R when return path is closed', () => {
    const engine = new FluidSimEngine();
    const dc = comp('dc1', 'dc_supply', { voltage: 24, running: true });
    const lamp = comp('l1', 'lamp', { resistance: 48 });

    const snap = engine.step(
      [dc, lamp],
      [wire('w1', 'dc1', '+', 'l1', 'A'), wire('w2', 'l1', 'K', 'dc1', '-')]
    );

    expect(snap.componentStates.l1.energized).toBe(true);
    expect(snap.componentStates.l1.voltage).toBeCloseTo(24, 1);
    expect(snap.componentStates.l1.currentA).toBeCloseTo(0.5, 2); // 24V / 48Ω = 0.5A
    expect(snap.componentStates.dc1.currentA).toBeCloseTo(0.5, 2);
  });

  it('divides voltage accurately across two equal lamps wired in series', () => {
    const engine = new FluidSimEngine();
    const dc = comp('dc1', 'dc_supply', { voltage: 24, running: true });
    const l1 = comp('l1', 'lamp', { resistance: 48 });
    const l2 = comp('l2', 'lamp', { resistance: 48 });

    const snap = engine.step(
      [dc, l1, l2],
      [
        wire('w1', 'dc1', '+', 'l1', 'A'),
        wire('w2', 'l1', 'K', 'l2', 'A'),
        wire('w3', 'l2', 'K', 'dc1', '-'),
      ]
    );

    expect(snap.componentStates.l1.voltage).toBeCloseTo(12, 1);
    expect(snap.componentStates.l2.voltage).toBeCloseTo(12, 1);
    expect(snap.componentStates.l1.currentA).toBeCloseTo(0.25, 2); // 24V / 96Ω = 0.25A
  });

  it('detects direct short circuits and trips protective inline fuses', () => {
    // Case 1: Unprotected direct short circuit -> supply flags shortCircuit = true
    const engine1 = new FluidSimEngine();
    const dc1 = comp('dc1', 'dc_supply', { voltage: 24, running: true });
    const snapShort = engine1.step([dc1], [wire('w1', 'dc1', '+', 'dc1', '-')]);
    expect(snapShort.componentStates.dc1.shortCircuit).toBe(true);
    expect(snapShort.componentStates.dc1.voltage).toBe(0);

    // Case 2: Short circuit protected by a 5A fuse -> fuse blows and isolates supply
    const engine2 = new FluidSimEngine();
    const dc2 = comp('dc2', 'dc_supply', { voltage: 24, running: true });
    const fuse = comp('f1', 'fuse', { rating_a: 5 });
    const snapFuse = engine2.step(
      [dc2, fuse],
      [wire('w1', 'dc2', '+', 'f1', '1'), wire('w2', 'f1', '2', 'dc2', '-')]
    );
    expect(snapFuse.componentStates.f1.blown).toBe(true);
    expect(snapFuse.componentStates.dc2.shortCircuit).toBe(false);
  });

  it('verifies truth tables for AND, OR, NOT, NAND, NOR, XOR, SR Latch, and On-Delay Timer', () => {
    const evalBinaryGate = (gateType: string, aOn: boolean, bOn: boolean): boolean => {
      const engine = new FluidSimEngine();
      const dc = comp('dc1', 'dc_supply', { voltage: 24, running: true });
      const swA = comp('swA', 'switch_toggle', { actuated: aOn });
      const swB = comp('swB', 'switch_toggle', { actuated: bOn });
      const gate = comp('g1', gateType);
      const snap = engine.step(
        [dc, swA, swB, gate],
        [
          wire('w1', 'dc1', '+', 'swA', '1'),
          wire('w2', 'dc1', '+', 'swB', '1'),
          wire('w3', 'swA', '2', 'g1', 'A'),
          wire('w4', 'swB', '2', 'g1', 'B'),
        ]
      );
      return Boolean(snap.componentStates.g1.logicOut);
    };

    const cases: Array<[boolean, boolean]> = [
      [false, false],
      [false, true],
      [true, false],
      [true, true],
    ];

    for (const [a, b] of cases) {
      expect(evalBinaryGate('and_gate', a, b)).toBe(a && b);
      expect(evalBinaryGate('or_gate', a, b)).toBe(a || b);
      expect(evalBinaryGate('nand_gate', a, b)).toBe(!(a && b));
      expect(evalBinaryGate('nor_gate', a, b)).toBe(!(a || b));
      expect(evalBinaryGate('xor_gate', a, b)).toBe(a !== b);
    }

    // NOT gate
    const notEngine = new FluidSimEngine();
    const dcN = comp('dc1', 'dc_supply', { voltage: 24, running: true });
    const swN = comp('sw1', 'switch_toggle', { actuated: false });
    const notG = comp('n1', 'not_gate');
    const connsN = [wire('w1', 'dc1', '+', 'sw1', '1'), wire('w2', 'sw1', '2', 'n1', 'A')];
    expect(notEngine.step([dcN, swN, notG], connsN).componentStates.n1.logicOut).toBe(true);
    swN.properties.actuated = true;
    expect(notEngine.step([dcN, swN, notG], connsN).componentStates.n1.logicOut).toBe(false);

    // SR Latch: Set -> Hold -> Reset
    const srEngine = new FluidSimEngine();
    const dcS = comp('dc1', 'dc_supply', { voltage: 24, running: true });
    const swS = comp('swS', 'switch_toggle', { actuated: true });
    const swR = comp('swR', 'switch_toggle', { actuated: false });
    const sr = comp('sr1', 'sr_latch');
    const connsSR = [
      wire('w1', 'dc1', '+', 'swS', '1'),
      wire('w2', 'dc1', '+', 'swR', '1'),
      wire('w3', 'swS', '2', 'sr1', 'S'),
      wire('w4', 'swR', '2', 'sr1', 'R'),
    ];
    expect(srEngine.step([dcS, swS, swR, sr], connsSR).componentStates.sr1.logicOut).toBe(true);
    swS.properties.actuated = false; // Hold
    expect(srEngine.step([dcS, swS, swR, sr], connsSR).componentStates.sr1.logicOut).toBe(true);
    swR.properties.actuated = true; // Reset
    expect(srEngine.step([dcS, swS, swR, sr], connsSR).componentStates.sr1.logicOut).toBe(false);

    // On-Delay Timer (delay_s = 0.2s -> 10 steps at dt = 0.02s)
    const tEngine = new FluidSimEngine();
    const dcT = comp('dc1', 'dc_supply', { voltage: 24, running: true });
    const timer = comp('t1', 'timer', { delay_s: 0.2 });
    const connsT = [wire('w1', 'dc1', '+', 't1', 'IN')];
    let tSnap = tEngine.step([dcT, timer], connsT);
    for (let i = 1; i < 5; i++) tSnap = tEngine.step([dcT, timer], connsT);
    expect(tSnap.componentStates.t1.logicOut).toBe(false); // 0.1s < 0.2s
    for (let i = 0; i < 6; i++) tSnap = tEngine.step([dcT, timer], connsT);
    expect(tSnap.componentStates.t1.logicOut).toBe(true); // 0.22s >= 0.2s
  });

  it('simulates 3-wire PNP/NPN inductive, capacitive, optical, and laser sensors with supply gating, material factors & hysteresis', () => {
    // 1. Inductive PNP NO sensor: requires valid +24V & 0V supply and ferrous/metal reduction factor
    const engine1 = new FluidSimEngine();
    const dc = comp('dc1', 'dc_supply', { voltage: 24, running: true });
    const indNoReturn = comp('s1', 'inductive_sensor', {
      sensing_range_mm: 8,
      target_distance_mm: 4,
      target_material: 'steel',
      output_type: 'PNP',
      contact_mode: 'NO',
      supply_min_v: 10,
    });
    const lamp = comp('l1', 'lamp', { resistance: 48 });

    // Missing '-' ground return -> sensor unpowered, output stays OFF even though target is 4mm <= 8mm
    const snapUnpowered = engine1.step(
      [dc, indNoReturn, lamp],
      [
        wire('w1', 'dc1', '+', 's1', '+'),
        wire('w2', 's1', 'OUT', 'l1', 'A'),
        wire('w3', 'l1', 'K', 'dc1', '-'),
      ]
    );
    expect(snapUnpowered.componentStates.s1.open).toBe(true); // target physically present
    expect(snapUnpowered.componentStates.s1.energized).toBe(false);
    expect(snapUnpowered.componentStates.l1.energized).toBe(false);

    // Wire '-' to dc1 '-' -> powered, steel at 4mm triggers PNP OUT -> +24V drives lamp at 0.5A
    const connsFull = [
      wire('w1', 'dc1', '+', 's1', '+'),
      wire('w_neg', 's1', '-', 'dc1', '-'),
      wire('w2', 's1', 'OUT', 'l1', 'A'),
      wire('w3', 'l1', 'K', 'dc1', '-'),
    ];
    const snapSteel = engine1.step([dc, indNoReturn, lamp], connsFull);
    expect(snapSteel.componentStates.s1.energized).toBe(true);
    expect(snapSteel.componentStates.l1.energized).toBe(true);
    expect(snapSteel.componentStates.l1.currentA).toBeCloseTo(0.5, 2);

    // Swap material to aluminum (0.4x * 8mm = 3.2mm effective range; 4mm target outside 3.2 + 0.8 hysteresis) or plastic (0x)
    const engineMat = new FluidSimEngine();
    const indPlastic = comp('s_pl', 'inductive_sensor', {
      sensing_range_mm: 8,
      target_distance_mm: 2,
      target_material: 'plastic',
      output_type: 'PNP',
      contact_mode: 'NO',
    });
    const snapPlastic = engineMat.step(
      [dc, indPlastic, lamp],
      [
        wire('w1', 'dc1', '+', 's_pl', '+'),
        wire('w_neg', 's_pl', '-', 'dc1', '-'),
        wire('w2', 's_pl', 'OUT', 'l1', 'A'),
        wire('w3', 'l1', 'K', 'dc1', '-'),
      ]
    );
    expect(snapPlastic.componentStates.s_pl.open).toBe(false);
    expect(snapPlastic.componentStates.l1.energized).toBe(false);

    // 2. Capacitive sensor (water & sensitivity scaling) wired NPN NC: load tied from +24V to OUT
    const engineCap = new FluidSimEngine();
    const capNpnNc = comp('s_cap', 'capacitive_sensor', {
      sensing_range_mm: 15,
      target_distance_mm: 18,
      target_material: 'water',
      sensitivity: 100,
      output_type: 'NPN',
      contact_mode: 'NC',
    });
    const connsNpn = [
      wire('w1', 'dc1', '+', 's_cap', '+'),
      wire('w2', 's_cap', '-', 'dc1', '-'),
      wire('w3', 'dc1', '+', 'l1', 'A'),
      wire('w4', 'l1', 'K', 's_cap', 'OUT'),
    ];
    // Target at 18mm > 15mm -> undetected, so NC output is ACTIVE (sinks to 0V -> lamp ON)
    const capClear = engineCap.step([dc, capNpnNc, lamp], connsNpn);
    expect(capClear.componentStates.s_cap.open).toBe(false);
    expect(capClear.componentStates.s_cap.energized).toBe(true);
    expect(capClear.componentStates.l1.energized).toBe(true);

    // Raise sensitivity to 130% -> 15 * 1.3 = 19.5mm >= 18mm -> target detected, NC opens -> lamp OFF
    capNpnNc.properties.sensitivity = 130;
    const capDet = engineCap.step([dc, capNpnNc, lamp], connsNpn);
    expect(capDet.componentStates.s_cap.open).toBe(true);
    expect(capDet.componentStates.s_cap.energized).toBe(false);
    expect(capDet.componentStates.l1.energized).toBe(false);

    // 3. Optical retroreflective range multiplier & Laser setpoint + hysteresis
    const engineOpt = new FluidSimEngine();
    const optRetro = comp('s_opt', 'optical_sensor', {
      optical_mode: 'retroreflective',
      sensing_range_mm: 500,
      target_distance_mm: 1000,
      output_type: 'PNP',
      contact_mode: 'NO',
    });
    const snapOpt = engineOpt.step(
      [dc, optRetro, lamp],
      [
        wire('w1', 'dc1', '+', 's_opt', '+'),
        wire('w2', 's_opt', '-', 'dc1', '-'),
        wire('w3', 's_opt', 'OUT', 'l1', 'A'),
        wire('w4', 'l1', 'K', 'dc1', '-'),
      ]
    );
    expect(snapOpt.componentStates.s_opt.open).toBe(true);
    expect(snapOpt.componentStates.l1.energized).toBe(true);

    const engineLaser = new FluidSimEngine();
    const laser = comp('s_las', 'laser_sensor', {
      sensing_range_mm: 2000,
      setpoint_mm: 250,
      target_distance_mm: 245,
      hysteresis_mm: 10,
      output_type: 'PNP',
      contact_mode: 'NO',
    });
    const laserConns = [
      wire('w1', 'dc1', '+', 's_las', '+'),
      wire('w2', 's_las', '-', 'dc1', '-'),
      wire('w3', 's_las', 'OUT', 'l1', 'A'),
      wire('w4', 'l1', 'K', 'dc1', '-'),
    ];
    expect(engineLaser.step([dc, laser, lamp], laserConns).componentStates.s_las.open).toBe(true);
    // Retract target to 256mm: inside 250 + 10mm hysteresis deadband -> holds HIGH
    laser.properties.target_distance_mm = 256;
    expect(engineLaser.step([dc, laser, lamp], laserConns).componentStates.s_las.open).toBe(true);
    // Retract target to 265mm > 260mm -> releases
    laser.properties.target_distance_mm = 265;
    expect(engineLaser.step([dc, laser, lamp], laserConns).componentStates.s_las.open).toBe(false);
  });

  it('activates connected-sensor glow pulse only when wired, powered, and detecting a target', () => {
    const engine = new FluidSimEngine();
    const dc = comp('dc1', 'dc_supply', { voltage: 24, running: true });
    const lamp = comp('l1', 'lamp', { resistance: 48 });

    // Unwired 3-wire inductive sensor with target in range -> open=true physically, but NOT connected -> shouldGlowPulse=false
    const sUnwired = comp('s_unwired', 'inductive_sensor', {
      sensing_range_mm: 8,
      target_distance_mm: 4,
      target_material: 'steel',
      output_type: 'PNP',
      contact_mode: 'NO',
    });
    // Wired but missing ground return ('-') -> unpowered -> shouldGlowPulse=false
    const sUnpowered = comp('s_unpowered', 'inductive_sensor', {
      sensing_range_mm: 8,
      target_distance_mm: 4,
      target_material: 'steel',
      output_type: 'PNP',
      contact_mode: 'NO',
    });
    // Wired + powered + detecting -> shouldGlowPulse=true
    const sActive = comp('s_active', 'inductive_sensor', {
      sensing_range_mm: 8,
      target_distance_mm: 4,
      target_material: 'steel',
      output_type: 'PNP',
      contact_mode: 'NO',
    });
    // Wired + powered + clear (NC outputs ON, but not detecting) -> shouldGlowPulse=false
    const sClearNc = comp('s_clear_nc', 'optical_sensor', {
      sensing_range_mm: 200,
      target_distance_mm: 500,
      output_type: 'PNP',
      contact_mode: 'NC',
    });

    const conns = [
      wire('w1', 'dc1', '+', 's_unpowered', '+'),
      wire('w2', 's_unpowered', 'OUT', 'l1', 'A'),
      wire('w3', 'dc1', '+', 's_active', '+'),
      wire('w4', 's_active', '-', 'dc1', '-'),
      wire('w5', 's_active', 'OUT', 'l1', 'A'),
      wire('w6', 'dc1', '+', 's_clear_nc', '+'),
      wire('w7', 's_clear_nc', '-', 'dc1', '-'),
      wire('w8', 'l1', 'K', 'dc1', '-'),
    ];

    const snap = engine.step([dc, lamp, sUnwired, sUnpowered, sActive, sClearNc], conns);

    expect(
      getSensorConnectionStatus(sUnwired, conns, snap.componentStates.s_unwired).shouldGlowPulse
    ).toBe(false);
    expect(
      getSensorConnectionStatus(sUnpowered, conns, snap.componentStates.s_unpowered).shouldGlowPulse
    ).toBe(false);

    const activeStatus = getSensorConnectionStatus(sActive, conns, snap.componentStates.s_active);
    expect(activeStatus.isConnected).toBe(true);
    expect(activeStatus.isPowered).toBe(true);
    expect(activeStatus.isDetecting).toBe(true);
    expect(activeStatus.shouldGlowPulse).toBe(true);

    const clearNcStatus = getSensorConnectionStatus(sClearNc, conns, snap.componentStates.s_clear_nc);
    expect(clearNcStatus.isConnected).toBe(true);
    expect(clearNcStatus.isDetecting).toBe(false);
    expect(clearNcStatus.isOutputActive).toBe(true);
    expect(clearNcStatus.shouldGlowPulse).toBe(false);

    // Reed switches coupled to cylinder at home position (0): wired triggered -> glow pulse, unwired triggered -> no glow pulse
    const cyl = comp('cyl1', 'cylinder_double', { tag: 'CYL_A' });
    const reedWired = comp('r_wired', 'limit_switch_no', { cylinder_tag: 'CYL_A', trigger_pos: 0 });
    const reedUnwired = comp('r_unwired', 'limit_switch_no', { cylinder_tag: 'CYL_A', trigger_pos: 0 });
    const reedFar = comp('r_far', 'limit_switch_no', { cylinder_tag: 'CYL_A', trigger_pos: 1 });
    const reedConns = [
      wire('rw1', 'dc1', '+', 'r_wired', '1'),
      wire('rw2', 'dc1', '+', 'r_far', '1'),
    ];
    const reedSnap = engine.step([dc, cyl, reedWired, reedUnwired, reedFar], reedConns);

    expect(
      getSensorConnectionStatus(reedWired, reedConns, reedSnap.componentStates.r_wired).shouldGlowPulse
    ).toBe(true);
    expect(
      getSensorConnectionStatus(reedUnwired, reedConns, reedSnap.componentStates.r_unwired).shouldGlowPulse
    ).toBe(false);
    expect(
      getSensorConnectionStatus(reedFar, reedConns, reedSnap.componentStates.r_far).shouldGlowPulse
    ).toBe(false);
  });

  it('swaps sensor model and reed switch polarity cleanly while preserving tag, wiring metadata, and notes', () => {
    const inductive: CircuitComponent = {
      id: 'sens_1',
      type: 'inductive_sensor',
      name: 'Inductive 1',
      x: 100,
      y: 120,
      width: 60,
      height: 44,
      rotation: 0,
      properties: {
        tag: 'B4',
        output_type: 'NPN',
        contact_mode: 'NC',
        plc_input: 'I0.3',
        spec_note: 'Conveyor gate B4',
        sensing_range_mm: 8,
      },
    };

    const swapped = buildSensorTypeSwap(inductive, 'optical_sensor');
    expect(swapped).not.toBeNull();
    expect(swapped!.type).toBe('optical_sensor');
    expect(swapped!.name).toBe('Optical 1');
    expect(swapped!.properties.tag).toBe('B4');
    expect(swapped!.properties.output_type).toBe('NPN');
    expect(swapped!.properties.contact_mode).toBe('NC');
    expect(swapped!.properties.plc_input).toBe('I0.3');
    expect(swapped!.properties.spec_note).toBe('Conveyor gate B4');
    expect(swapped!.properties.optical_mode).toBe('diffuse');

    const reedNo: CircuitComponent = {
      id: 'reed_1',
      type: 'limit_switch_no',
      name: 'Retracted Switch',
      x: 20,
      y: 20,
      width: 48,
      height: 40,
      rotation: 0,
      properties: {
        tag: 'S1',
        cylinder_tag: 'Cyl A',
        trigger_pos: 5,
        tolerance: 8,
      },
    };
    const reedNc = buildSensorTypeSwap(reedNo, 'limit_switch_nc');
    expect(reedNc).not.toBeNull();
    expect(reedNc!.type).toBe('limit_switch_nc');
    expect(reedNc!.name).toBe('Retracted Switch'); // preserves custom user name
    expect(reedNc!.properties.cylinder_tag).toBe('Cyl A');
    expect(reedNc!.properties.trigger_pos).toBe(5);
    expect(reedNc!.properties.tolerance).toBe(8);
  });

  it('isolates supply and wire currents across three simultaneous independent DC circuits without global cross-talk', () => {
    const engine = new FluidSimEngine();
    // Circuit 1: 24V / 48Ω = 0.5 A
    const dc1 = comp('dc1', 'dc_supply', { voltage: 24, running: true });
    const r1 = comp('r1', 'resistor', { resistance: 48 });
    // Circuit 2: 12V / 4Ω = 3.0 A
    const bat1 = comp('bat1', 'battery', { voltage: 12, running: true });
    const r2 = comp('r2', 'resistor', { resistance: 4 });
    // Circuit 3: 48V / 24Ω = 2.0 A
    const dc3 = comp('dc3', 'dc_supply', { voltage: 48, running: true });
    const l3 = comp('l3', 'lamp', { resistance: 24 });

    const snap = engine.step(
      [dc1, r1, bat1, r2, dc3, l3],
      [
        wire('w1_pos', 'dc1', '+', 'r1', '1'),
        wire('w1_neg', 'r1', '2', 'dc1', '-'),
        wire('w2_pos', 'bat1', '+', 'r2', '1'),
        wire('w2_neg', 'r2', '2', 'bat1', '-'),
        wire('w3_pos', 'dc3', '+', 'l3', 'A'),
        wire('w3_neg', 'l3', 'K', 'dc3', '-'),
      ]
    );

    expect(snap.componentStates.dc1.currentA).toBeCloseTo(0.5, 2);
    expect(snap.componentStates.r1.currentA).toBeCloseTo(0.5, 2);
    expect(snap.componentStates.bat1.currentA).toBeCloseTo(3.0, 2);
    expect(snap.componentStates.r2.currentA).toBeCloseTo(3.0, 2);
    expect(snap.componentStates.dc3.currentA).toBeCloseTo(2.0, 2);
    expect(snap.componentStates.l3.currentA).toBeCloseTo(2.0, 2);

    expect(snap.connectionStates.w1_pos.currentA).toBeCloseTo(0.5, 2);
    expect(snap.connectionStates.w1_neg.currentA).toBeCloseTo(0.5, 2);
    expect(snap.connectionStates.w2_pos.currentA).toBeCloseTo(3.0, 2);
    expect(snap.connectionStates.w2_neg.currentA).toBeCloseTo(3.0, 2);
    expect(snap.connectionStates.w3_pos.currentA).toBeCloseTo(2.0, 2);
    expect(snap.connectionStates.w3_neg.currentA).toBeCloseTo(2.0, 2);
  });

  it('distributes KCL currents accurately across parallel branches and daisy-chained bus feeders', () => {
    // Sub-case A: Star parallel branches with series ammeters (24V / 24Ω = 1.0A, 24V / 48Ω = 0.5A -> total 1.5A)
    const engineStar = new FluidSimEngine();
    const dc1 = comp('dc1', 'dc_supply', { voltage: 24, running: true });
    const a1 = comp('a1', 'ammeter');
    const a2 = comp('a2', 'ammeter');
    const r1 = comp('r1', 'resistor', { resistance: 24 });
    const r2 = comp('r2', 'resistor', { resistance: 48 });

    const snapStar = engineStar.step(
      [dc1, a1, a2, r1, r2],
      [
        wire('w_b1_in', 'dc1', '+', 'a1', '+'),
        wire('w_b1_mid', 'a1', '-', 'r1', '1'),
        wire('w_b1_ret', 'r1', '2', 'dc1', '-'),
        wire('w_b2_in', 'dc1', '+', 'a2', '+'),
        wire('w_b2_mid', 'a2', '-', 'r2', '1'),
        wire('w_b2_ret', 'r2', '2', 'dc1', '-'),
      ]
    );

    expect(snapStar.componentStates.dc1.currentA).toBeCloseTo(1.5, 1);
    expect(snapStar.componentStates.a1.measuredValue).toBeCloseTo(1.0, 1);
    expect(snapStar.componentStates.a2.measuredValue).toBeCloseTo(0.5, 1);
    expect(snapStar.componentStates.r1.currentA).toBeCloseTo(1.0, 1);
    expect(snapStar.componentStates.r2.currentA).toBeCloseTo(0.5, 1);
    expect(snapStar.connectionStates.w_b1_in.currentA).toBeCloseTo(1.0, 1);
    expect(snapStar.connectionStates.w_b2_in.currentA).toBeCloseTo(0.5, 1);

    // Sub-case B: Daisy-chained trunk bus feeder (trunk carries I1 + I2 = 1.5A, branch carries I2 = 0.5A)
    const engineBus = new FluidSimEngine();
    const dc2 = comp('dc2', 'dc_supply', { voltage: 24, running: true });
    const l1 = comp('l1', 'lamp', { resistance: 24 });
    const l2 = comp('l2', 'lamp', { resistance: 48 });

    const snapBus = engineBus.step(
      [dc2, l1, l2],
      [
        wire('w_trunk', 'dc2', '+', 'l1', 'A'),
        wire('w_branch', 'l1', 'A', 'l2', 'A'),
        wire('w_ret1', 'l1', 'K', 'dc2', '-'),
        wire('w_ret2', 'l2', 'K', 'dc2', '-'),
      ]
    );

    expect(snapBus.componentStates.dc2.currentA).toBeCloseTo(1.5, 2);
    expect(snapBus.connectionStates.w_trunk.currentA).toBeCloseTo(1.5, 2);
    expect(snapBus.connectionStates.w_branch.currentA).toBeCloseTo(0.5, 2);
    expect(snapBus.connectionStates.w_ret1.currentA).toBeCloseTo(1.0, 2);
    expect(snapBus.connectionStates.w_ret2.currentA).toBeCloseTo(0.5, 2);
  });

  it('solves isolated DC, direct AC, and step-down Transformer AC networks simultaneously without current bleed', () => {
    const engine = new FluidSimEngine();
    // Network 1: DC 24V / 12Ω = 2.0A
    const dc1 = comp('dc1', 'dc_supply', { voltage: 24, running: true });
    const rDc = comp('r_dc', 'resistor', { resistance: 12 });
    // Network 2: AC 120V RMS / 60Ω = 2.0A
    const ac1 = comp('ac1', 'ac_source', { voltage: 120, freq_hz: 50, waveform: 'sine', running: true });
    const rAc = comp('r_ac', 'resistor', { resistance: 60 });
    // Network 3: AC 240V -> 200:50 step-down Transformer -> 60V RMS / 30Ω = 2.0A sec, 0.5A pri
    const ac2 = comp('ac2', 'ac_source', { voltage: 240, freq_hz: 50, waveform: 'sine', running: true });
    const tx1 = comp('tx1', 'transformer', { primary_turns: 200, secondary_turns: 50, efficiency: 100 });
    const rSec = comp('r_sec', 'resistor', { resistance: 30 });

    const comps = [dc1, rDc, ac1, rAc, ac2, tx1, rSec];
    const conns = [
      wire('w_dc_pos', 'dc1', '+', 'r_dc', '1'),
      wire('w_dc_neg', 'r_dc', '2', 'dc1', '-'),
      wire('w_ac_line', 'ac1', 'L', 'r_ac', '1'),
      wire('w_ac_neu', 'r_ac', '2', 'ac1', 'N'),
      wire('w_tx_pri', 'ac2', 'L', 'tx1', 'P1'),
      wire('w_tx_pri_ret', 'tx1', 'P2', 'ac2', 'N'),
      wire('w_tx_sec', 'tx1', 'S1', 'r_sec', '1'),
      wire('w_tx_sec_ret', 'r_sec', '2', 'tx1', 'S2'),
    ];

    engine.step(comps, conns);
    const snap = engine.step(comps, conns);

    // DC assertions
    expect(snap.componentStates.dc1.currentA).toBeCloseTo(2.0, 2);
    expect(snap.componentStates.r_dc.voltage).toBeCloseTo(24, 1);
    expect(snap.componentStates.r_dc.currentA).toBeCloseTo(2.0, 2);
    expect(snap.connectionStates.w_dc_pos.currentA).toBeCloseTo(2.0, 2);
    expect(snap.connectionStates.w_dc_pos.rmsVoltage).toBeUndefined();

    // Direct AC assertions
    expect(snap.componentStates.ac1.rmsVoltage).toBeCloseTo(120, 1);
    expect(snap.componentStates.ac1.currentA).toBeCloseTo(2.0, 2);
    expect(snap.componentStates.r_ac.voltage).toBeCloseTo(120, 1);
    expect(snap.componentStates.r_ac.currentA).toBeCloseTo(2.0, 2);
    expect(snap.connectionStates.w_ac_line.rmsVoltage).toBeCloseTo(120, 1);
    expect(snap.connectionStates.w_ac_line.currentA).toBeCloseTo(2.0, 2);

    // Transformer assertions
    expect(snap.componentStates.tx1.voltage).toBeCloseTo(240, 1);
    expect(snap.componentStates.tx1.rmsVoltage).toBeCloseTo(60, 1);
    expect(snap.componentStates.tx1.currentA).toBeCloseTo(2.0, 2);
    expect(snap.componentStates.ac2.currentA).toBeCloseTo(0.5, 2);
    expect(snap.componentStates.r_sec.voltage).toBeCloseTo(60, 1);
    expect(snap.componentStates.r_sec.currentA).toBeCloseTo(2.0, 2);
    expect(snap.connectionStates.w_tx_pri.currentA).toBeCloseTo(0.5, 2);
    expect(snap.connectionStates.w_tx_sec.currentA).toBeCloseTo(2.0, 2);
    expect(snap.connectionStates.w_tx_sec.rmsVoltage).toBeCloseTo(60, 1);
  });
});
