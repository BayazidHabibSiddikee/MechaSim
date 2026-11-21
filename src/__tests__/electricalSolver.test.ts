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
});
