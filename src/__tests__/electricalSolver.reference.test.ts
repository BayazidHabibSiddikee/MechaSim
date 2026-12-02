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

/**
 * RSpice-style reference-output comparison suite for the electrical solver.
 *
 * Each test builds a hand-calculated reference circuit, runs the solver, and
 * asserts against closed-form analytical expectations with justified tolerances.
 * Existing tests in electricalSolver.test.ts are left untouched.
 */
describe('Electrical Solver Reference Output Comparison', () => {
  // -----------------------------------------------------------------------
  // 1. Voltage divider: 24 V source, two 48 Ω resistors in series.
  // Reference: Rtot = 48 + 48 = 96 Ω, I = 24 / 96 = 0.25 A,
  //            V across each resistor = 0.25 A × 48 Ω = 12 V.
  // -----------------------------------------------------------------------
  it('voltage divider: 24 V across two 48 Ω resistors splits to 12 V / 12 V at 0.25 A', () => {
    const engine = new FluidSimEngine();
    const dc = comp('dc1', 'dc_supply', { voltage: 24, running: true });
    const r1 = comp('r1', 'resistor', { resistance: 48 });
    const r2 = comp('r2', 'resistor', { resistance: 48 });
    const gnd = comp('gnd', 'ground', {});

    const snap = engine.step(
      [dc, r1, r2, gnd],
      [
        wire('w1', 'dc1', '+', 'r1', '1'),
        wire('w2', 'r1', '2', 'r2', '1'),
        wire('w3', 'r2', '2', 'gnd', 'G'),
        wire('w4', 'dc1', '-', 'gnd', 'G'),
      ]
    );

    expect(snap.componentStates.r1.voltage).toBeCloseTo(12, 1);
    expect(snap.componentStates.r2.voltage).toBeCloseTo(12, 1);
    expect(snap.componentStates.r1.currentA).toBeCloseTo(0.25, 2); // 24 V / 96 Ω
    expect(snap.componentStates.r2.currentA).toBeCloseTo(0.25, 2);
    expect(snap.componentStates.dc1.currentA).toBeCloseTo(0.25, 2);
  });
  // -----------------------------------------------------------------------
  // 2. RC charging: 10 V step into 1 kΩ + 1000 µF capacitor.
  // Reference: tau = R × C = 1000 × 1000e-6 = 1.0 s.
  //            Vc(tau) = 10 × (1 - e^-1) = 6.3212 V (~63.2 % of final).
  // Engine dt = 0.02 s, so 50 steps == 1.0 s == tau.
  // -----------------------------------------------------------------------
  it('RC charging: capacitor voltage reaches ~63.2 % of final at t = tau', () => {
    const engine = new FluidSimEngine();
    const dc = comp('dc1', 'dc_supply', { voltage: 10, running: true });
    const r = comp('r1', 'resistor', { resistance: 1000 });
    const c = comp('c1', 'capacitor', { capacitance_uf: 1000, esr_ohm: 0.2 });
    const gnd = comp('gnd', 'ground', {});

    const conns = [
      wire('w1', 'dc1', '+', 'r1', '1'),
      wire('w2', 'r1', '2', 'c1', '+'),
      wire('w3', 'c1', '-', 'gnd', 'G'),
      wire('w4', 'dc1', '-', 'gnd', 'G'),
    ];

    // Advance to t = tau = 1.0 s (50 steps x 0.02 s)
    let snap = engine.step([dc, r, c, gnd], conns);
    for (let i = 1; i < 50; i++) {
      snap = engine.step([dc, r, c, gnd], conns);
    }

    const vTau = snap.componentStates.c1.capVoltage ?? 0;
    const expected = 10 * (1 - Math.exp(-1)); // 6.3212 V analytical continuous

    // Reference: Vc(tau) = 6.321 V (63.2 % of 10 V). Discrete backward-Euler
    // integration stays within ~1 % of the continuous reference.
    expect(vTau).toBeCloseTo(expected, 1);
    expect(vTau).toBeGreaterThan(6.0);
    expect(snap.componentStates.c1.voltage).toBeCloseTo(vTau, 2);
  });
  // -----------------------------------------------------------------------
  // 3. Forward-biased diode with current limiting resistor.
  // Reference: silicon diode clamps near Vf = 0.7 V;
  //            I ≈ (24 - 0.7) / 1000 ≈ 0.023 A.
  // -----------------------------------------------------------------------
  it('forward-biased diode with current limiting resistor: drop ~ Vf and Ohmic current', () => {
    const engine = new FluidSimEngine();
    const dc = comp('dc1', 'dc_supply', { voltage: 24, running: true });
    const r = comp('r1', 'resistor', { resistance: 1000 });
    const d = comp('d1', 'diode', { vf: 0.7 });
    const gnd = comp('gnd', 'ground', {});

    const snap = engine.step(
      [dc, r, d, gnd],
      [
        wire('w1', 'dc1', '+', 'r1', '1'),
        wire('w2', 'r1', '2', 'd1', 'A'),
        wire('w3', 'd1', 'K', 'gnd', 'G'),
        wire('w4', 'dc1', '-', 'gnd', 'G'),
      ]
    );

    const diode = snap.componentStates.d1;
    const resistor = snap.componentStates.r1;

    expect(diode.energized).toBe(true);
    // Forward conduction clamps the anode-cathode drop near the knee voltage.
    expect(diode.voltage).toBeCloseTo(0.7, 1); // tolerance ±0.05 V
    // Series current set by the resistor: (24 - 0.7) / 1000 ≈ 0.023 A.
    const diodeCurrent = diode.currentA ?? 0;
    const resistorCurrent = resistor.currentA ?? 0;
    expect(diodeCurrent).toBeCloseTo(0.023, 3);
    expect(resistorCurrent).toBeCloseTo(diodeCurrent, 4); // series: equal current
  });

  // -----------------------------------------------------------------------
  // 4. Full adder truth table: A, B, Cin -> Sum, Cout (all 8 combinations).
  // Built from discrete gates: Sum = A ^ B ^ Cin, Cout = AB + (A^B)Cin.
  // Gate output HIGH ≈ 24 V / logic_out true, LOW ≈ 0 V / logic_out false.
  // -----------------------------------------------------------------------
  const ADDER_CASES = [
    { A: false, B: false, Cin: false, sum: false, cout: false },
    { A: false, B: false, Cin: true, sum: true, cout: false },
    { A: false, B: true, Cin: false, sum: true, cout: false },
    { A: false, B: true, Cin: true, sum: false, cout: true },
    { A: true, B: false, Cin: false, sum: true, cout: false },
    { A: true, B: false, Cin: true, sum: false, cout: true },
    { A: true, B: true, Cin: false, sum: false, cout: true },
    { A: true, B: true, Cin: true, sum: true, cout: true },
  ] as const;

  function buildFullAdder(A: boolean, B: boolean, Cin: boolean) {
    const a = comp('a', 'logic_state', { actuated: A, high_v: 5 });
    const b = comp('b', 'logic_state', { actuated: B, high_v: 5 });
    const cin = comp('cin', 'logic_state', { actuated: Cin, high_v: 5 });
    const xor1 = comp('xor1', 'xor_gate', {});
    const xor2 = comp('xor2', 'xor_gate', {}); // Sum stage
    const and1 = comp('and1', 'and_gate', {});
    const and2 = comp('and2', 'and_gate', {});
    const or1 = comp('or1', 'or_gate', {}); // Cout stage

    return {
      comps: [a, b, cin, xor1, xor2, and1, and2, or1],
      conns: [
        // xor1 = A ^ B
        wire('c1', 'a', 'OUT', 'xor1', 'A'),
        wire('c2', 'b', 'OUT', 'xor1', 'B'),
        // and1 = A & B
        wire('c3', 'a', 'OUT', 'and1', 'A'),
        wire('c4', 'b', 'OUT', 'and1', 'B'),
        // Sum = xor1 ^ Cin
        wire('c5', 'xor1', 'Y', 'xor2', 'A'),
        wire('c6', 'cin', 'OUT', 'xor2', 'B'),
        // and2 = xor1 & Cin
        wire('c7', 'xor1', 'Y', 'and2', 'A'),
        wire('c8', 'cin', 'OUT', 'and2', 'B'),
        // Cout = and1 | and2
        wire('c9', 'and1', 'Y', 'or1', 'A'),
        wire('c10', 'and2', 'Y', 'or1', 'B'),
      ],
      sumComp: 'xor2',
      coutComp: 'or1',
    };
  }

  it.each(ADDER_CASES)(
    'full adder: A=$A B=$B Cin=$Cin -> Sum=$sum Cout=$cout',
    ({ A, B, Cin, sum, cout }) => {
      const engine = new FluidSimEngine();
      const { comps, conns, sumComp, coutComp } = buildFullAdder(A, B, Cin);
      const snap = engine.step(comps, conns);

      expect(snap.componentStates[sumComp].logicOut).toBe(sum);
      expect(snap.componentStates[coutComp].logicOut).toBe(cout);
    }
  );

});
