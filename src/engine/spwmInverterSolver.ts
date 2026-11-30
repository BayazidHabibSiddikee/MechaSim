import {
  InverterHarmonicMetrics,
  InverterSimConfig,
  InverterSimResult,
} from './inverterTypes';

/**
 * Models one half-bridge leg (Top switch + Bottom switch + antiparallel diodes)
 * with hardware turn-on dead-time delay and immediate turn-off.
 */
class HalfBridgeLeg {
  private topDelay = 0;
  private botDelay = 0;
  public gTop = false;
  public gBot = false;

  constructor(private readonly deadTimeSteps: number) {}

  public stepGates(cmdTop: boolean): void {
    const cmdBot = !cmdTop;

    // Immediate turn-off; delay turn-on by deadTimeSteps
    if (!cmdTop) {
      this.gTop = false;
      this.topDelay = 0;
    } else if (!this.gTop) {
      if (this.topDelay >= this.deadTimeSteps) {
        this.gTop = true;
      } else {
        this.topDelay++;
      }
    }

    if (!cmdBot) {
      this.gBot = false;
      this.botDelay = 0;
    } else if (!this.gBot) {
      if (this.botDelay >= this.deadTimeSteps) {
        this.gBot = true;
      } else {
        this.botDelay++;
      }
    }
  }

  /**
   * Computes pole voltage relative to DC-.
   * @param iPoleOut Current leaving this leg into the load/filter (A)
   * @param hasInductance True when Lf or Lb sustains freewheeling diode current
   */
  public poleVoltage(vdc: number, iPoleOut: number, hasInductance: boolean): number | null {
    if (this.gTop && !this.gBot) return vdc;
    if (!this.gTop && this.gBot) return 0;

    // Dead-time blanking interval (both switches OFF)
    if (!hasInductance || Math.abs(iPoleOut) < 1e-9) {
      return null; // High-Z open circuit (resistive unfiltered load drops to 0 V)
    }
    // Inductive freewheeling through antiparallel diodes
    return iPoleOut > 0 ? 0 : vdc;
  }
}

/** Unit-amplitude symmetric triangle carrier in [-1, +1] at fCarrierHz */
function triangleCarrier(t: number, fCarrierHz: number): number {
  const phase = (t * fCarrierHz) % 1;
  if (phase < 0.25) return 4 * phase;
  if (phase < 0.75) return 2 - 4 * phase;
  return 4 * phase - 4;
}

/**
 * Computes exact Fourier harmonic RMS magnitudes (50 Hz fundamental, 3rd, 5th, 7th)
 * and total harmonic distortion (THD) over the integer-cycle steady-state window.
 */
export function computeSteadyHarmonics(
  waveform: Float64Array,
  vOutRms: number,
  dtSec: number,
  fFundamentalHz: number,
  vdc: number,
  fCarrierHz: number,
  deadTimeSec: number
): InverterHarmonicMetrics {
  const n = waveform.length;
  if (n === 0) {
    return {
      fundamentalV1Rms: 0,
      thirdHarmonicV3Rms: 0,
      v3ToV1Pct: 0,
      fifthHarmonicV5Rms: 0,
      seventhHarmonicV7Rms: 0,
      thdPct: 0,
      deadTimeDropAnalyticalVrms: 0,
    };
  }

  // Stride by 20 (100 kHz effective integration rate) for fast exact DFT projections
  const stride = Math.max(1, Math.floor(n / 10000));
  const harmonicRms = (order: number): number => {
    const omega = 2 * Math.PI * fFundamentalHz * order;
    let sumCos = 0;
    let sumSin = 0;
    let count = 0;
    for (let i = 0; i < n; i += stride) {
      const t = i * dtSec;
      const v = waveform[i];
      sumCos += v * Math.cos(omega * t);
      sumSin += v * Math.sin(omega * t);
      count++;
    }
    const peak = (2 / Math.max(1, count)) * Math.hypot(sumCos, sumSin);
    return peak / Math.SQRT2;
  };

  const v1 = harmonicRms(1);
  const v3 = harmonicRms(3);
  const v5 = harmonicRms(5);
  const v7 = harmonicRms(7);

  const distortionPower = Math.max(0, vOutRms * vOutRms - v1 * v1);
  const thdPct = v1 > 1e-3 ? (Math.sqrt(distortionPower) / v1) * 100 : 0;
  const v3ToV1Pct = v1 > 1e-3 ? (v3 / v1) * 100 : 0;

  // Analytical dead-time fundamental RMS drop: (4 / (pi * sqrt(2))) * (2 * fs * td * Vdc)
  const deltaVAvg = 2 * fCarrierHz * deadTimeSec * vdc;
  const deadTimeDropAnalyticalVrms = (4 / (Math.PI * Math.SQRT2)) * deltaVAvg;

  return {
    fundamentalV1Rms: Number(v1.toFixed(2)),
    thirdHarmonicV3Rms: Number(v3.toFixed(2)),
    v3ToV1Pct: Number(v3ToV1Pct.toFixed(2)),
    fifthHarmonicV5Rms: Number(v5.toFixed(2)),
    seventhHarmonicV7Rms: Number(v7.toFixed(2)),
    thdPct: Number(thdPct.toFixed(2)),
    deadTimeDropAnalyticalVrms: Number(deadTimeDropAnalyticalVrms.toFixed(2)),
  };
}

export function createDefaultInverterSimConfig(): InverterSimConfig {
  return {
    vdc: 400,
    ma: Number(((Math.SQRT2 * 230) / 400).toFixed(5)), // 0.81317
    fFundamentalHz: 50,
    fCarrierHz: 10_000,
    deadTimeSec: 2e-6,
    pwmMode: 'unipolar',
    filterEnabled: true,
    lfHenry: 2e-3,
    cfFarad: 12.665e-6,
    rfEsrOhm: 0,
    load: { name: 'Load A (Resistive 2 kW)', rOhm: 26.45, lHenry: 0 },
    tSimSec: 0.30,
    dtSec: 0.5e-6,
    steadyCycles: 5,
  };
}

export function runInverterSimulation(config: InverterSimConfig): InverterSimResult {
  const {
    vdc,
    ma,
    fFundamentalHz,
    fCarrierHz,
    deadTimeSec,
    pwmMode,
    filterEnabled,
    lfHenry,
    cfFarad,
    rfEsrOhm = 0,
    load,
    tSimSec,
    dtSec,
    steadyCycles,
  } = config;

  const totalSteps = Math.round(tSimSec / dtSec);
  const steadyWindowSec = steadyCycles / fFundamentalHz;
  const steadySteps = Math.round(steadyWindowSec / dtSec);
  const steadyStartStep = Math.max(0, totalSteps - steadySteps);

  // Capture 300 us (3 carrier periods) near the first positive peak inside the steady window
  const zoomStartStep = Math.min(
    totalSteps - 1,
    steadyStartStep + Math.round(0.00485 / dtSec)
  );
  const zoomSteps = Math.round(300e-6 / dtSec);

  const deadTimeSteps = Math.round(deadTimeSec / dtSec);
  const legA = new HalfBridgeLeg(deadTimeSteps); // Q1 (top), Q4 (bottom)
  const legB = new HalfBridgeLeg(deadTimeSteps); // Q3 (top), Q2 (bottom)

  // Output buffers
  const steadyVInv = new Float64Array(steadySteps);
  const steadyVOut = new Float64Array(steadySteps);
  const steadyILoad = new Float64Array(steadySteps);

  const zoomT = new Float64Array(zoomSteps);
  const zoomVRef = new Float64Array(zoomSteps);
  const zoomVTri = new Float64Array(zoomSteps);
  const zoomG1 = new Uint8Array(zoomSteps);
  const zoomG4 = new Uint8Array(zoomSteps);
  const zoomG3 = new Uint8Array(zoomSteps);
  const zoomG2 = new Uint8Array(zoomSteps);
  const zoomVInv = new Float64Array(zoomSteps);

  // Dynamic state variables
  let iL = 0; // Filter inductor current (A)
  let vC = 0; // Filter capacitor voltage = Vo when filtered (V)
  let iLoad = 0; // Load current (A)

  // Steady-state accumulators
  let sumVInvSq = 0;
  let sumVOutSq = 0;
  let sumIInvSq = 0;
  let sumILoadSq = 0;
  let sumP = 0;
  let maxAbsILoad = 0;

  const twoPiF1 = 2 * Math.PI * fFundamentalHz;
  const hasInductance = filterEnabled || load.lHenry > 0;
  const invLf = filterEnabled ? 1 / lfHenry : 0;
  const invCf = filterEnabled ? 1 / cfFarad : 0;
  const invLb = load.lHenry > 0 ? 1 / load.lHenry : 0;

  for (let k = 0; k < totalSteps; k++) {
    const t = k * dtSec;
    const vRef = ma * Math.sin(twoPiF1 * t);
    const vTri = triangleCarrier(t, fCarrierHz);

    // 1. Generate PWM commands & apply hardware turn-on dead time
    const cmdLegA = vRef >= vTri;
    const cmdLegB = pwmMode === 'unipolar' ? -vRef >= vTri : !cmdLegA;

    legA.stepGates(cmdLegA);
    legB.stepGates(cmdLegB);

    // 2. Compute inverter bridge output voltage Vinv = vA - vB
    const iBridge = filterEnabled ? iL : iLoad;
    const vA = legA.poleVoltage(vdc, iBridge, hasInductance);
    const vB = legB.poleVoltage(vdc, -iBridge, hasInductance);
    const vInv = vA !== null && vB !== null ? vA - vB : 0;

    // 3. Advance LC filter + load ODEs by one step dtSec (RK4)
    let vOut = vInv;

    if (filterEnabled) {
      if (load.lHenry <= 0) {
        // 2-state LC + Resistive Load A
        const invR = 1 / load.rOhm;
        const d1i = (vInv - rfEsrOhm * iL - vC) * invLf;
        const d1v = (iL - vC * invR) * invCf;

        const i2 = iL + 0.5 * dtSec * d1i;
        const v2 = vC + 0.5 * dtSec * d1v;
        const d2i = (vInv - rfEsrOhm * i2 - v2) * invLf;
        const d2v = (i2 - v2 * invR) * invCf;

        const i3 = iL + 0.5 * dtSec * d2i;
        const v3 = vC + 0.5 * dtSec * d2v;
        const d3i = (vInv - rfEsrOhm * i3 - v3) * invLf;
        const d3v = (i3 - v3 * invR) * invCf;

        const i4 = iL + dtSec * d3i;
        const v4 = vC + dtSec * d3v;
        const d4i = (vInv - rfEsrOhm * i4 - v4) * invLf;
        const d4v = (i4 - v4 * invR) * invCf;

        iL += (dtSec / 6) * (d1i + 2 * d2i + 2 * d3i + d4i);
        vC += (dtSec / 6) * (d1v + 2 * d2v + 2 * d3v + d4v);
        vOut = vC;
        iLoad = vC * invR;
      } else {
        // 3-state LC + Inductive R-L Load B
        const d1iL = (vInv - rfEsrOhm * iL - vC) * invLf;
        const d1vC = (iL - iLoad) * invCf;
        const d1iO = (vC - load.rOhm * iLoad) * invLb;

        const iL2 = iL + 0.5 * dtSec * d1iL;
        const vC2 = vC + 0.5 * dtSec * d1vC;
        const iO2 = iLoad + 0.5 * dtSec * d1iO;
        const d2iL = (vInv - rfEsrOhm * iL2 - vC2) * invLf;
        const d2vC = (iL2 - iO2) * invCf;
        const d2iO = (vC2 - load.rOhm * iO2) * invLb;

        const iL3 = iL + 0.5 * dtSec * d2iL;
        const vC3 = vC + 0.5 * dtSec * d2vC;
        const iO3 = iLoad + 0.5 * dtSec * d2iO;
        const d3iL = (vInv - rfEsrOhm * iL3 - vC3) * invLf;
        const d3vC = (iL3 - iO3) * invCf;
        const d3iO = (vC3 - load.rOhm * iO3) * invLb;

        const iL4 = iL + dtSec * d3iL;
        const vC4 = vC + dtSec * d3vC;
        const iO4 = iLoad + dtSec * d3iO;
        const d4iL = (vInv - rfEsrOhm * iL4 - vC4) * invLf;
        const d4vC = (iL4 - iO4) * invCf;
        const d4iO = (vC4 - load.rOhm * iO4) * invLb;

        iL += (dtSec / 6) * (d1iL + 2 * d2iL + 2 * d3iL + d4iL);
        vC += (dtSec / 6) * (d1vC + 2 * d2vC + 2 * d3vC + d4vC);
        iLoad += (dtSec / 6) * (d1iO + 2 * d2iO + 2 * d3iO + d4iO);
        vOut = vC;
      }
    } else {
      // LC Filter Bypassed (for Q2 & Q3 unfiltered analysis)
      vOut = vInv;
      if (load.lHenry <= 0) {
        iLoad = vInv / load.rOhm;
      } else {
        // 1-state R-L load driven directly by Vinv (RK4)
        const d1 = (vInv - load.rOhm * iLoad) * invLb;
        const d2 = (vInv - load.rOhm * (iLoad + 0.5 * dtSec * d1)) * invLb;
        const d3 = (vInv - load.rOhm * (iLoad + 0.5 * dtSec * d2)) * invLb;
        const d4 = (vInv - load.rOhm * (iLoad + dtSec * d3)) * invLb;
        iLoad += (dtSec / 6) * (d1 + 2 * d2 + 2 * d3 + d4);
      }
      iL = iLoad;
    }

    // 4. Record steady-state final-5-cycle window
    if (k >= steadyStartStep) {
      const idx = k - steadyStartStep;
      steadyVInv[idx] = vInv;
      steadyVOut[idx] = vOut;
      steadyILoad[idx] = iLoad;

      sumVInvSq += vInv * vInv;
      sumVOutSq += vOut * vOut;
      sumIInvSq += iL * iL;
      sumILoadSq += iLoad * iLoad;
      sumP += vOut * iLoad;
      const absI = Math.abs(iLoad);
      if (absI > maxAbsILoad) maxAbsILoad = absI;
    }

    // 5. Record high-res gate-pulse zoom window
    if (k >= zoomStartStep && k < zoomStartStep + zoomSteps) {
      const z = k - zoomStartStep;
      zoomT[z] = t;
      zoomVRef[z] = vRef;
      zoomVTri[z] = vTri;
      zoomG1[z] = legA.gTop ? 1 : 0;
      zoomG4[z] = legA.gBot ? 1 : 0;
      zoomG3[z] = legB.gTop ? 1 : 0;
      zoomG2[z] = legB.gBot ? 1 : 0;
      zoomVInv[z] = vInv;
    }
  }

  const vOutRms = Math.sqrt(sumVOutSq / steadySteps);
  const iLoadRms = Math.sqrt(sumILoadSq / steadySteps);
  const pActiveW = sumP / steadySteps;
  const sApparent = vOutRms * iLoadRms;

  const harmonics = computeSteadyHarmonics(
    steadyVOut,
    vOutRms,
    dtSec,
    fFundamentalHz,
    vdc,
    fCarrierHz,
    deadTimeSec
  );

  return {
    config,
    metrics: {
      vInvRms: Math.sqrt(sumVInvSq / steadySteps),
      vOutRms,
      iInvRms: Math.sqrt(sumIInvSq / steadySteps),
      iLoadRms,
      iLoadPeak: maxAbsILoad,
      pActiveW,
      powerFactor: sApparent > 1e-6 ? pActiveW / sApparent : 0,
      sampleRateHz: 1 / dtSec,
      windowStartSec: steadyStartStep * dtSec,
      windowEndSec: totalSteps * dtSec,
    },
    harmonics,
    steady: {
      dtSec,
      vInv: steadyVInv,
      vOut: steadyVOut,
      iLoad: steadyILoad,
    },
    gateZoom: {
      tSec: zoomT,
      vRef: zoomVRef,
      vTri: zoomVTri,
      g1: zoomG1,
      g4: zoomG4,
      g3: zoomG3,
      g2: zoomG2,
      vInv: zoomVInv,
    },
  };
}
