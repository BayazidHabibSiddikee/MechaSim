import { describe, expect, it } from 'vitest';
import {
  computeSteadyHarmonics,
  createDefaultInverterSimConfig,
  runInverterSimulation,
} from '../engine/spwmInverterSolver';
import { InverterSimConfig, LoadSpec } from '../engine/inverterTypes';

const LOAD_A: LoadSpec = { name: 'Load A (R)', rOhm: 26.45, lHenry: 0 };
const LOAD_B: LoadSpec = { name: 'Load B (R-L)', rOhm: 20.0, lHenry: 0.035 };

const BASE_CONFIG: InverterSimConfig = {
  vdc: 400,
  ma: 0.8132,
  fFundamentalHz: 50,
  fCarrierHz: 10000,
  deadTimeSec: 2e-6,
  pwmMode: 'unipolar',
  filterEnabled: true,
  lfHenry: 2e-3,
  cfFarad: 12.665e-6,
  load: LOAD_A,
  tSimSec: 0.30,
  dtSec: 0.5e-6,
  steadyCycles: 5,
};

describe('SPWM H-Bridge Inverter + Dead-Time + LC Filter Solver (2 MHz RK4)', () => {
  it('never causes shoot-through (g1 & g4 or g3 & g2 simultaneously HIGH)', () => {
    const res = runInverterSimulation(BASE_CONFIG);
    for (let i = 0; i < res.gateZoom.tSec.length; i++) {
      expect(res.gateZoom.g1[i] & res.gateZoom.g4[i]).toBe(0);
      expect(res.gateZoom.g3[i] & res.gateZoom.g2[i]).toBe(0);
    }
  });

  it('produces ~230V / ~2000W on Load A with zero dead time, and shows ~14V drop with 2us dead time', () => {
    const ideal = runInverterSimulation({ ...BASE_CONFIG, deadTimeSec: 0 });
    expect(ideal.metrics.vOutRms).toBeGreaterThan(228);
    expect(ideal.metrics.vOutRms).toBeLessThan(233);
    expect(ideal.metrics.pActiveW).toBeGreaterThan(1950);
    expect(ideal.metrics.pActiveW).toBeLessThan(2060);

    const withDeadTime = runInverterSimulation(BASE_CONFIG);
    const voltageDrop = ideal.metrics.vOutRms - withDeadTime.metrics.vOutRms;
    // Theoretical dead-time drop: (4 / (pi * sqrt(2))) * (2 * 10kHz * 2us * 400V) ≈ 14.4 Vrms
    expect(voltageDrop).toBeGreaterThan(11);
    expect(voltageDrop).toBeLessThan(17);

    expect(withDeadTime.harmonics.deadTimeDropAnalyticalVrms).toBeCloseTo(14.405, 1);
    expect(withDeadTime.harmonics.thdPct).toBeLessThan(5);
  });

  it('produces smoother unfiltered current on Load B (R-L) than Load A (R)', () => {
    const unfiltA = runInverterSimulation({
      ...BASE_CONFIG,
      filterEnabled: false,
      load: LOAD_A,
    });
    const unfiltB = runInverterSimulation({
      ...BASE_CONFIG,
      filterEnabled: false,
      load: LOAD_B,
    });

    // Resistive load without LC filter carries raw 400V PWM current spikes (400 / 26.45 ≈ 15.12 A)
    // Inductive load (35 mH) acts as a natural first-order current filter
    const crestFactorA = unfiltA.metrics.iLoadPeak / unfiltA.metrics.iLoadRms;
    const crestFactorB = unfiltB.metrics.iLoadPeak / unfiltB.metrics.iLoadRms;
    expect(crestFactorB).toBeLessThan(crestFactorA);

    const defaultCfg = createDefaultInverterSimConfig();
    expect(defaultCfg.dtSec).toBe(0.5e-6);
  });
});
