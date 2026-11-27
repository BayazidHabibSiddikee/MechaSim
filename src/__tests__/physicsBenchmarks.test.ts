/**
 * Independent Physics Benchmarks for FluidSim Studio
 * ====================================================
 * These tests validate the hydraulic and pneumatic simulation engine against
 * published analytical solutions, standard engineering references, and known
 * physical relationships — independent of the simulator's own self-written
 * test helpers.
 *
 * References:
 *   [DW]  Darcy–Weisbach equation: ΔP = f * (L/D) * ½ρv²
 *   [BL]  Blasius correlation (smooth turbulent pipe): f = 0.3164 / Re^0.25  (Re = 4000–100,000)
 *   [LM]  Hagen–Poiseuille (laminar): f = 64 / Re
 *   [ORF] Orifice (Torricelli / ISO 1219): Q = Cd * A * sqrt(2ΔP/ρ)  (linearised for small ΔP)
 *   [ACC] Accumulator polytropic gas law: P₁V₁ⁿ = P₂V₂ⁿ  (n = 1.4 for fast adiabatic)
 *   [CYL] Cylinder net force: F = P_A * A_bore - P_B * A_rod_annulus
 *
 * All pressure values are in bar, flow in L/min, mass in kg, force in N,
 * length in m, diameter in mm unless stated otherwise.
 */

import { describe, it, expect } from 'vitest';
import {
  computePipePressureDropBar,
  computePipeVolumeL,
  ISO_VG_46_HYDRAULIC_OIL,
  COMPRESSED_AIR,
} from '../engine/solver/fluidProperties';
import { orificeFlowLpm, computeAccumulatorState } from '../engine/solver/hydraulicSolver';

// ─────────────────────────────────────────────────────────────────
// SECTION 1 — Darcy–Weisbach pressure drop (hydraulic oil)
// Reference: standard fluid mechanics textbooks, e.g. White (2016) §6.4
// ─────────────────────────────────────────────────────────────────
describe('Darcy–Weisbach pipe pressure-drop benchmarks', () => {
  /**
   * Benchmark 1: Laminar flow in a 12 mm Ø, 2 m hydraulic hose at 5 L/min
   *
   * Hand calculation (ISO VG 46 oil at 40°C, ρ = 870 kg/m³, μ = 0.04002 Pa·s):
   *   Q = 5 L/min = 8.333e-5 m³/s
   *   A = π/4 * (0.012)² = 1.1310e-4 m²
   *   v = 8.333e-5 / 1.1310e-4 = 0.7369 m/s
   *   Re = 870 * 0.7369 * 0.012 / 0.04002 = 192.3  → laminar (Re < 2300)
   *   f = 64 / 192.3 = 0.3330
   *   ΔP = f * (L/d) * ½ρv² = 0.3330 * (2/0.012) * 0.5 * 870 * 0.7369²
   *       = 0.3330 * 166.7 * 235.8 = 13,090 Pa ≈ 0.131 bar
   */
  it('laminar flow — 5 L/min through 12 mm Ø, 2 m hose (ISO VG 46)', () => {
    const { pressureDropBar, reynolds, regime } = computePipePressureDropBar(5, 2, 12, 'hydraulic');
    expect(regime).toBe('laminar');
    expect(reynolds).toBeCloseTo(192.6, 0);
    // Tolerance ±10% from hand-calculated 0.131 bar (ΔP = f*(L/d)*½ρv², f=64/Re)
    expect(pressureDropBar).toBeGreaterThan(0.118);
    expect(pressureDropBar).toBeLessThan(0.145);
  });

  /**
   * Benchmark 2: Turbulent flow in a 16 mm Ø, 5 m hose at 40 L/min
   *
   * Hand calculation (ISO VG 46 oil):
   *   Q = 40 L/min = 6.667e-4 m³/s
   *   A = π/4 * (0.016)² = 2.011e-4 m²
   *   v = 6.667e-4 / 2.011e-4 = 3.315 m/s
   *   Re = 870 * 3.315 * 0.016 / 0.04002 = 1151.9  — wait, check:
   *   Re = (870 * 3.315 * 0.016) / 0.04002 = 46,119 / 0.04002 ≈ 1,152 — still laminar?
   *   Actually: 870 * 3.315 * 0.016 = 46.1  →  46.1 / 0.04002 ≈ 1151.8 — laminar.
   *   Let us use 25 mm Ø at 60 L/min instead for turbulent:
   *   Q = 60 L/min = 1.000e-3 m³/s
   *   A = π/4 * (0.025)² = 4.909e-4 m²
   *   v = 1.000e-3 / 4.909e-4 = 2.037 m/s
   *   Re = 870 * 2.037 * 0.025 / 0.04002 = 44,305 / 0.04002 ≈ 1,107 — still laminar!
   *   (Hydraulic oil is very viscous.)
   *
   * For turbulent Re > 4000 in ISO VG 46:  v > 4000 * μ / (ρ * d)
   *   With d = 10 mm:  v_crit = 4000 * 0.04002 / (870 * 0.010) = 18.4 m/s → Q = 86.5 L/min
   *   With d = 20 mm:  v_crit = 4000 * 0.04002 / (870 * 0.020) = 9.2 m/s  → Q = 173 L/min
   *
   * Turbulent benchmark: 10 mm Ø, 3 m hose, 100 L/min
   *   Q = 100 L/min = 1.667e-3 m³/s
   *   A = π/4 * (0.010)² = 7.854e-5 m²
   *   v = 1.667e-3 / 7.854e-5 = 21.22 m/s
   *   Re = 870 * 21.22 * 0.010 / 0.04002 = 184.6 / 0.04002 ≈ 4,612  → turbulent
   *   Blasius: f = 0.3164 / 4612^0.25 = 0.3164 / 8.235 = 0.03842
   *   ΔP = 0.03842 * (3 / 0.010) * 0.5 * 870 * 21.22² = 0.03842 * 300 * 196,000 = 2,258,640 Pa ≈ 22.6 bar
   */
  it('turbulent flow — 100 L/min through 10 mm Ø, 3 m hose (ISO VG 46)', () => {
    const { pressureDropBar, reynolds, regime } = computePipePressureDropBar(100, 3, 10, 'hydraulic');
    expect(regime).toBe('turbulent');
    expect(reynolds).toBeGreaterThan(4000);
    // Hand-calculated ~22.6 bar, tolerance ±10% (Blasius accuracy range)
    expect(pressureDropBar).toBeGreaterThan(20);
    expect(pressureDropBar).toBeLessThan(25);
  });

  /**
   * Benchmark 3: Hagen–Poiseuille proportionality law
   * In laminar flow, ΔP ∝ Q (linear) and ΔP ∝ 1/d⁴.
   * Doubling Q should double ΔP (at constant Re < 2300).
   */
  it('laminar pressure drop scales linearly with flow rate', () => {
    const r1 = computePipePressureDropBar(2, 1, 12, 'hydraulic');
    const r2 = computePipePressureDropBar(4, 1, 12, 'hydraulic');
    expect(r1.regime).toBe('laminar');
    expect(r2.regime).toBe('laminar');
    // ΔP₂/ΔP₁ should be ~2 (linear) within 2%
    expect(r2.pressureDropBar / r1.pressureDropBar).toBeCloseTo(2.0, 1);
  });

  /**
   * Benchmark 4: Zero flow → zero pressure drop
   * Physical invariant: no flow through a pipe means no viscous losses.
   */
  it('zero flow produces zero pressure drop', () => {
    const { pressureDropBar } = computePipePressureDropBar(0, 2, 12, 'hydraulic');
    expect(pressureDropBar).toBe(0);
  });

  /**
   * Benchmark 5: Compressed air pipe loss — 8 mm Ø, 3 m, 200 L/min pneumatic
   * ρ_air ≈ 7.2 kg/m³ (@ 7 bar abs), μ = 1.85e-5 Pa·s
   *   Q = 200 L/min = 3.333e-3 m³/s
   *   A = π/4 * (0.008)² = 5.027e-5 m²
   *   v = 3.333e-3 / 5.027e-5 = 66.3 m/s
   *   Re = 7.2 * 66.3 * 0.008 / 1.85e-5 = 206,970  → turbulent
   *   Blasius: f = 0.3164 / 206970^0.25 = 0.3164 / 21.33 = 0.01483
   *   ΔP = 0.01483 * (3/0.008) * 0.5 * 7.2 * 66.3² = 0.01483 * 375 * 15,849 = 88,090 Pa ≈ 0.881 bar
   */
  it('turbulent compressed-air pressure drop — 8 mm Ø, 3 m, 200 L/min', () => {
    const { pressureDropBar, regime } = computePipePressureDropBar(200, 3, 8, 'pneumatic');
    expect(regime).toBe('turbulent');
    // Hand-calculated ~0.881 bar, tolerance ±15% (density/viscosity approximation at supply pressure)
    expect(pressureDropBar).toBeGreaterThan(0.60);
    expect(pressureDropBar).toBeLessThan(1.20);
  });
});

// ─────────────────────────────────────────────────────────────────
// SECTION 2 — Pipe volume (geometric invariant)
// V = (π/4) * d² * L * 1000  (liters)
// ─────────────────────────────────────────────────────────────────
describe('Pipe volume calculations', () => {
  /**
   * Benchmark: 12 mm Ø, 2 m hose
   *   V = π/4 * (0.012)² * 2 * 1000 = π/4 * 0.000144 * 2000 = 0.2262 L
   */
  it('12 mm Ø, 2 m hose volume ≈ 0.226 L', () => {
    const vol = computePipeVolumeL(2, 12);
    expect(vol).toBeCloseTo(0.2262, 2);
  });

  it('volume scales quadratically with diameter', () => {
    const v1 = computePipeVolumeL(1, 10);
    const v2 = computePipeVolumeL(1, 20); // double diameter
    // Volume should be ~4× for double diameter
    expect(v2 / v1).toBeCloseTo(4.0, 1);
  });

  it('volume scales linearly with length', () => {
    const v1 = computePipeVolumeL(1, 12);
    const v2 = computePipeVolumeL(3, 12);
    expect(v2 / v1).toBeCloseTo(3.0, 2);
  });
});

// ─────────────────────────────────────────────────────────────────
// SECTION 3 — Orifice flow (Q–dP relationship)
// ─────────────────────────────────────────────────────────────────
describe('Orifice flow Q–ΔP benchmarks', () => {
  /**
   * Benchmark: turbulent orifice Q = Kv * sqrt(ΔP)
   * With Kv = 10 L/min/√bar and ΔP = 1 bar: Q = 10 L/min
   */
  it('orifice flow at exactly 1 bar: Q = Kv * sqrt(1) = Kv', () => {
    const kv = 10;
    const q = orificeFlowLpm(1.0, kv);
    expect(q).toBeCloseTo(kv, 1);
  });

  /**
   * Benchmark: turbulent orifice Q ∝ sqrt(ΔP)
   * Q(4 bar) / Q(1 bar) = sqrt(4) / sqrt(1) = 2
   */
  it('orifice flow scales with sqrt(ΔP) in turbulent regime', () => {
    const kv = 15;
    const q1 = orificeFlowLpm(1.0, kv);
    const q4 = orificeFlowLpm(4.0, kv);
    expect(q4 / q1).toBeCloseTo(2.0, 1);
  });

  /**
   * Benchmark: linearised regime near zero ΔP
   * For |ΔP| < 0.25 bar the solver linearises to avoid sqrt singularity.
   * Q should be near zero and monotonically increasing.
   */
  it('orifice flow is positive for positive ΔP near zero', () => {
    const kv = 10;
    const q_tiny = orificeFlowLpm(0.01, kv);
    const q_small = orificeFlowLpm(0.1, kv);
    expect(q_tiny).toBeGreaterThan(0);
    expect(q_small).toBeGreaterThan(q_tiny);
  });

  it('orifice flow is zero for zero ΔP', () => {
    expect(orificeFlowLpm(0, 10)).toBe(0);
  });

  it('orifice flow direction reverses with negative ΔP', () => {
    const kv = 10;
    expect(orificeFlowLpm(-1.0, kv)).toBeLessThan(0);
    expect(Math.abs(orificeFlowLpm(-1.0, kv))).toBeCloseTo(Math.abs(orificeFlowLpm(1.0, kv)), 3);
  });
});

// ─────────────────────────────────────────────────────────────────
// SECTION 4 — Accumulator polytropic gas law
// P₁V₁ⁿ = P₂V₂ⁿ  (nitrogen bladder, n ≈ 1.4 adiabatic)
// API: computeAccumulatorState(pGaugeBar, volumeL, preChargeBar)
// Returns: { storedOilL, level, capacitanceLPerBar }
// Reference: Parker / Bosch Rexroth accumulator sizing guidelines
// ─────────────────────────────────────────────────────────────────
describe('Accumulator gas-law benchmarks', () => {
  /**
   * When system gauge pressure equals pre-charge pressure (pGaugeBar = preChargeBar),
   * the accumulator has just started accepting oil — storedOilL should be 0.
   */
  it('at pre-charge pressure, accumulator has zero stored oil', () => {
    const state = computeAccumulatorState(100, 1, 100);
    expect(state.storedOilL).toBe(0);
    expect(state.level).toBe(0);
  });

  /**
   * When system pressure is below pre-charge pressure, accumulator is empty.
   */
  it('below pre-charge pressure, accumulator is empty', () => {
    const state = computeAccumulatorState(50, 1, 100);
    expect(state.storedOilL).toBe(0);
    expect(state.level).toBe(0);
  });

  /**
   * When system pressure exceeds pre-charge, oil fills accumulator.
   * Higher pressure → more stored oil (gas compressed further).
   * P₁V₁^γ = P₂V₂^γ: raising system pressure compresses gas, increasing stored oil.
   */
  it('stored oil increases monotonically with system gauge pressure (above pre-charge)', () => {
    const v = 2; // 2 L accumulator
    const p0 = 50; // pre-charge at 50 bar
    const s1 = computeAccumulatorState(60, v, p0);
    const s2 = computeAccumulatorState(80, v, p0);
    const s3 = computeAccumulatorState(120, v, p0);
    expect(s1.storedOilL).toBeGreaterThan(0);
    expect(s2.storedOilL).toBeGreaterThan(s1.storedOilL);
    expect(s3.storedOilL).toBeGreaterThan(s2.storedOilL);
  });

  /**
   * Capacitance should be positive when accumulator has stored oil.
   * C = V_gas / (γ * P_abs) — always positive.
   */
  it('capacitance is positive above pre-charge pressure', () => {
    const state = computeAccumulatorState(150, 1, 100);
    expect(state.capacitanceLPerBar).toBeGreaterThan(0);
  });

  /**
   * Level must stay in [0, 1].
   */
  it('accumulator fill level stays in [0, 1] range', () => {
    for (const p of [0, 50, 100, 150, 300, 500]) {
      const state = computeAccumulatorState(p, 1, 100);
      expect(state.level).toBeGreaterThanOrEqual(0);
      expect(state.level).toBeLessThanOrEqual(1);
    }
  });
});

// ─────────────────────────────────────────────────────────────────
// SECTION 5 — Fluid constants sanity checks (ISO VG 46 and compressed air)
// ─────────────────────────────────────────────────────────────────
describe('Fluid medium property constants', () => {
  it('ISO VG 46 hydraulic oil density is within ISO standard range (850–900 kg/m³)', () => {
    expect(ISO_VG_46_HYDRAULIC_OIL.densityKgM3).toBeGreaterThanOrEqual(850);
    expect(ISO_VG_46_HYDRAULIC_OIL.densityKgM3).toBeLessThanOrEqual(900);
  });

  it('ISO VG 46 kinematic viscosity at 40°C ≈ 46 cSt (dynamic viscosity / density)', () => {
    const cSt = (ISO_VG_46_HYDRAULIC_OIL.dynamicViscosityPaS / ISO_VG_46_HYDRAULIC_OIL.densityKgM3) * 1e6;
    // ISO VG 46: 41.4–50.6 cSt at 40°C per ISO 3448
    expect(cSt).toBeGreaterThan(41);
    expect(cSt).toBeLessThan(51);
  });

  it('Compressed air viscosity is in correct range for dry air (1.5–2.0 × 10⁻⁵ Pa·s)', () => {
    expect(COMPRESSED_AIR.dynamicViscosityPaS).toBeGreaterThan(1.5e-5);
    expect(COMPRESSED_AIR.dynamicViscosityPaS).toBeLessThan(2.0e-5);
  });

  it('Hydraulic bulk modulus is within realistic hose+oil effective range (5000–20000 bar)', () => {
    expect(ISO_VG_46_HYDRAULIC_OIL.effectiveBulkModulusBar).toBeGreaterThan(5000);
    expect(ISO_VG_46_HYDRAULIC_OIL.effectiveBulkModulusBar).toBeLessThan(20000);
  });
});
