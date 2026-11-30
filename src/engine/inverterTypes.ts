export type PwmMode = 'unipolar' | 'bipolar';

export interface LoadSpec {
  name: string;
  rOhm: number; // Load A: 26.45 Ohm, Load B: 20 Ohm
  lHenry: number; // Load A: 0 H, Load B: 0.035 H
}

export interface InverterSimConfig {
  vdc: number; // Nominal 400 V (or 320 V for Q5 check)
  ma: number; // Modulation index (e.g., 0.8132 nominal, ~0.865 dead-time compensated)
  fFundamentalHz: number; // 50 Hz
  fCarrierHz: number; // 10,000 Hz
  deadTimeSec: number; // 2e-6 s (2 us)
  pwmMode: PwmMode;

  filterEnabled: boolean;
  lfHenry: number; // 2e-3 H (2 mH)
  cfFarad: number; // 12.665e-6 F (12.665 uF)
  rfEsrOhm?: number; // Optional inductor ESR (default 0 for ideal assignment spec)

  load: LoadSpec;

  tSimSec: number; // >= 0.30 s
  dtSec: number; // 0.5e-6 s (2 MHz sample rate -> 4 ticks per 2 us dead time)
  steadyCycles: number; // Final 5 fundamental cycles (0.10 s at 50 Hz)
}

export interface SteadyStateMetrics {
  vInvRms: number;
  vOutRms: number;
  iInvRms: number;
  iLoadRms: number;
  iLoadPeak: number;
  pActiveW: number;
  powerFactor: number;
  sampleRateHz: number;
  windowStartSec: number;
  windowEndSec: number;
}

export interface InverterHarmonicMetrics {
  fundamentalV1Rms: number;
  thirdHarmonicV3Rms: number;
  v3ToV1Pct: number;
  fifthHarmonicV5Rms: number;
  seventhHarmonicV7Rms: number;
  thdPct: number;
  deadTimeDropAnalyticalVrms: number;
}

export interface InverterSimResult {
  config: InverterSimConfig;
  metrics: SteadyStateMetrics;
  harmonics: InverterHarmonicMetrics;
  // Full-resolution final-5-cycle arrays (pass directly into FFT analyzer)
  steady: {
    dtSec: number;
    vInv: Float64Array;
    vOut: Float64Array;
    iLoad: Float64Array;
  };
  // High-resolution 300 us capture around steady-state peak for Q2 gate-pulse & dead-time plots
  gateZoom: {
    tSec: Float64Array;
    vRef: Float64Array;
    vTri: Float64Array;
    g1: Uint8Array; // Leg A Top    (Q1)
    g4: Uint8Array; // Leg A Bottom (Q4)
    g3: Uint8Array; // Leg B Top    (Q3)
    g2: Uint8Array; // Leg B Bottom (Q2)
    vInv: Float64Array;
  };
}
