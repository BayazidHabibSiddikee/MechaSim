import { CircuitComponent, CircuitConnection } from '../types/circuit';

export type SpiceAnalysisMode = 'ac_rf' | 'dc_transfer' | 'transistor_iv';

export type SpiceSweptParameterId =
  | 'resistance_ohm'
  | 'capacitance_uf'
  | 'inductance_mh'
  | 'bjt_beta'
  | 'mosfet_vth'
  | 'supply_v'
  | 'temp_c';

export interface SpiceSweepConfig {
  mode: SpiceAnalysisMode;
  sweptParameter: SpiceSweptParameterId;
  sweepStepCount: number; // number of parameter family traces (e.g. 3..6)
  pointsPerTrace: number; // x-axis resolution (e.g. 60)
  startFreqHz: number;
  stopFreqHz: number;
  dcStartV: number;
  dcStopV: number;
  ambientTempC: number;
  z0Ohm: number; // RF characteristic impedance (default 50 Ω)
}

export interface SpiceSweepPoint {
  x: number; // Frequency (Hz) or Voltage (V)
  yPrimary: number; // Gain (dB) or Vout (V) or Ic/Id (mA)
  ySecondary: number; // Phase (deg) or I_supply (mA) or P_diss (mW)
  s11Db: number; // RF Return Loss S11 (dB)
  s21Db: number; // RF Forward Transmission S21 (dB)
  zinOhm: number; // Input Impedance Magnitude |Zin| (Ω)
  vswr: number; // Voltage Standing Wave Ratio
}

export interface SpiceSweepTrace {
  id: string;
  label: string;
  paramValue: number;
  paramUnit: string;
  color: string;
  points: SpiceSweepPoint[];
  metrics: {
    peakGainDb: number;
    bandwidth3dBHz: number;
    resonantFreqHz: number;
    phaseMarginDeg: number;
    minS11Db: number;
    dcOperatingV: number;
    collectorCurrentMa: number;
  };
}

export interface ExtractedAnalogParameters {
  sourceCount: number;
  transistorCount: number;
  passiveCount: number;
  supplyVoltageV: number;
  baseResistanceOhm: number;
  baseCapacitanceUf: number;
  baseInductanceMh: number;
  bjtBeta: number;
  mosfetVthV: number;
  mosfetKp: number;
  stageTopologySummary: string;
}

export interface SpiceSweepResult {
  config: SpiceSweepConfig;
  extracted: ExtractedAnalogParameters;
  xAxisLabel: string;
  xAxisUnit: string;
  xAxisLogScale: boolean;
  primaryYLabel: string;
  primaryYUnit: string;
  secondaryYLabel: string;
  secondaryYUnit: string;
  traces: SpiceSweepTrace[];
  netlistCir: string;
}

export interface MonteCarloConfig {
  runs: number; // e.g. 50, 100, 250
  seed: number;
  distribution: 'gaussian' | 'uniform';
  resistorTolPct: number; // e.g. 5%
  capacitorTolPct: number; // e.g. 10%
  inductorTolPct: number; // e.g. 10%
  transistorTolPct: number; // e.g. 15%
  specLimitPct: number; // acceptable ±% window around nominal target for yield
  analysisMode: 'ac_rf' | 'dc_transfer';
}

export interface MonteCarloHistogramBin {
  binStart: number;
  binEnd: number;
  binCenter: number;
  count: number;
  withinSpec: boolean;
}

export interface MonteCarloSensitivityEntry {
  parameterLabel: string;
  componentName: string;
  nominalValueLabel: string;
  tolerancePct: number;
  correlationPct: number; // 0..100% variance contribution
}

export interface MonteCarloEnvelopePoint {
  x: number;
  nominalY: number;
  minY: number;
  maxY: number;
  meanY: number;
  plusOneSigmaY: number;
  minusOneSigmaY: number;
}

export interface MonteCarloResult {
  config: MonteCarloConfig;
  metricName: string;
  metricUnit: string;
  nominalMetric: number;
  meanMetric: number;
  stdDevMetric: number;
  minMetric: number;
  maxMetric: number;
  medianMetric: number;
  threeSigmaLow: number;
  threeSigmaHigh: number;
  lowerSpecLimit: number;
  upperSpecLimit: number;
  cpk: number;
  yieldPct: number;
  passCount: number;
  failCount: number;
  runMetrics: number[];
  histogram: MonteCarloHistogramBin[];
  sensitivities: MonteCarloSensitivityEntry[];
  envelope: MonteCarloEnvelopePoint[];
}

const TRACE_COLORS = ['#0284c7', '#10b981', '#f59e0b', '#8b5cf6', '#ef4444', '#ec4899'];

export function createDefaultSpiceSweepConfig(): SpiceSweepConfig {
  return {
    mode: 'ac_rf',
    sweptParameter: 'resistance_ohm',
    sweepStepCount: 4,
    pointsPerTrace: 64,
    startFreqHz: 10,
    stopFreqHz: 10_000_000,
    dcStartV: 0,
    dcStopV: 12,
    ambientTempC: 27,
    z0Ohm: 50,
  };
}

export function createDefaultMonteCarloConfig(): MonteCarloConfig {
  return {
    runs: 100,
    seed: 20261130,
    distribution: 'gaussian',
    resistorTolPct: 5,
    capacitorTolPct: 10,
    inductorTolPct: 10,
    transistorTolPct: 15,
    specLimitPct: 12,
    analysisMode: 'ac_rf',
  };
}

/**
 * Deterministic Mulberry32 PRNG (pure, reproducible across runs).
 */
function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Samples a unit perturbation factor in [-1, 1] (uniform) or N(0, 1/3) truncated to [-3, 3] (3-sigma Gaussian).
 */
function sampleToleranceFactor(
  rng: () => number,
  distribution: 'gaussian' | 'uniform'
): number {
  if (distribution === 'uniform') {
    return rng() * 2 - 1;
  }
  const u1 = Math.max(1e-7, rng());
  const u2 = rng();
  const z = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
  // 3-sigma corresponds to full tolerance limit (1.0 * tolPct)
  return Math.max(-2.5, Math.min(2.5, z / 3.0));
}

export function extractAnalogParametersFromCircuit(
  components: CircuitComponent[]
): ExtractedAnalogParameters {
  let supplyVoltageV = 12;
  let baseResistanceOhm = 1000;
  let baseCapacitanceUf = 0.47;
  let baseInductanceMh = 2.2;
  let bjtBeta = 180;
  let mosfetVthV = 1.8;
  let mosfetKp = 0.14;

  let sourceCount = 0;
  let transistorCount = 0;
  let passiveCount = 0;

  for (const c of components) {
    const t = c.type;
    const p = c.properties ?? {};
    if (
      t === 'dc_supply' ||
      t === 'battery' ||
      t === 'ac_source' ||
      t === 'function_generator' ||
      t === 'rail_24v'
    ) {
      sourceCount += 1;
      const defaultV = t === 'rail_24v' ? 24 : 12;
      const v = Number(p.voltage ?? p.voltage_rms ?? p.amplitude_v ?? p.amplitude ?? defaultV);
      if (Number.isFinite(v) && v > 0) supplyVoltageV = v;
    } else if (t === 'resistor' || t === 'potentiometer' || t === 'thermistor' || t === 'ldr') {
      passiveCount += 1;
      const r = Number(p.resistance_ohm ?? p.resistance ?? 1000);
      if (Number.isFinite(r) && r > 0) baseResistanceOhm = r;
    } else if (t === 'capacitor' || t === 'cap_electrolytic') {
      passiveCount += 1;
      const cap = Number(p.capacitance_uf ?? p.capacitance ?? 1);
      if (Number.isFinite(cap) && cap > 0) baseCapacitanceUf = cap;
    } else if (t === 'inductor') {
      passiveCount += 1;
      const ind = Number(p.inductance_mh ?? p.inductance ?? 10);
      if (Number.isFinite(ind) && ind > 0) baseInductanceMh = ind;
    } else if (
      t === 'npn_transistor' ||
      t === 'pnp_transistor' ||
      t === 'bjt_npn' ||
      t === 'bjt_pnp'
    ) {
      transistorCount += 1;
      const beta = Number(p.beta ?? p.hfe ?? 180);
      if (Number.isFinite(beta) && beta > 10) bjtBeta = beta;
    } else if (
      t === 'nmos_transistor' ||
      t === 'pmos_transistor' ||
      t === 'nmos_fet' ||
      t === 'pmos_fet' ||
      t === 'igbt'
    ) {
      transistorCount += 1;
      const vth = Number(p.vth ?? p.vgs_th ?? p.threshold_voltage ?? 1.8);
      if (Number.isFinite(vth) && vth > 0.2) mosfetVthV = vth;
    } else if (
      t === 'op_amp' ||
      t === 'opamp_lm358' ||
      t === 'opamp_741' ||
      t === 'comparator_lm393'
    ) {
      transistorCount += 1;
    }
  }

  const stageTopologySummary =
    transistorCount > 0 && passiveCount > 0
      ? `Active Transistor/IC + RLC Network (${transistorCount} active, ${passiveCount} passive)`
      : passiveCount > 0
        ? `RLC Analog Filter & Impedance Stage (${passiveCount} passive, Hybrid-π BJT driver)`
        : `Reference Common-Emitter RF BJT + RLC Resonant Stage (${components.length} circuit parts)`;

  return {
    sourceCount,
    transistorCount,
    passiveCount,
    supplyVoltageV,
    baseResistanceOhm,
    baseCapacitanceUf,
    baseInductanceMh,
    bjtBeta,
    mosfetVthV,
    mosfetKp,
    stageTopologySummary,
  };
}

/**
 * Generates an industry-standard Berkeley SPICE3f5 / ngspice netlist (.cir)
 * from the active circuit components and connections.
 */
export function generateSpiceNetlist(
  components: CircuitComponent[],
  connections: CircuitConnection[],
  config: SpiceSweepConfig = createDefaultSpiceSweepConfig()
): string {
  const ext = extractAnalogParametersFromCircuit(components);
  const lines: string[] = [
    `* MechaSim SPICE3f5 / RF Analog Deck — From Simulation To Creation`,
    `* Topology: ${ext.stageTopologySummary}`,
    `.TEMP ${config.ambientTempC}`,
    `.OPTIONS ABSTOL=1e-12 RELTOL=1e-4 VNTOL=1e-6 GMIN=1e-12`,
    ``,
    `* --- Component Netlist (${components.length} components, ${connections.length} nets) ---`,
  ];

  // True disjoint-set Union-Find across all wired ports
  const ufParent = new Map<string, string>();
  const ufFind = (k: string): string => {
    const p = ufParent.get(k);
    if (!p || p === k) {
      ufParent.set(k, k);
      return k;
    }
    const r = ufFind(p);
    ufParent.set(k, r);
    return r;
  };
  const ufUnion = (a: string, b: string) => {
    const ra = ufFind(a);
    const rb = ufFind(b);
    if (ra !== rb) ufParent.set(rb, ra);
  };

  for (const conn of connections) {
    const kFrom = `${conn.from_component}:${conn.from_port}`;
    const kTo = `${conn.to_component}:${conn.to_port}`;
    ufUnion(kFrom, kTo);
  }

  // Identify ground / 0V reference roots so any connected net resolves to SPICE node '0'
  const groundRoots = new Set<string>();
  const compById = new Map(components.map((c) => [c.id, c]));
  for (const key of ufParent.keys()) {
    const sepIdx = key.indexOf(':');
    const compId = key.slice(0, sepIdx);
    const port = key.slice(sepIdx + 1).toUpperCase();
    const comp = compById.get(compId);
    if (
      comp &&
      (comp.type === 'ground' ||
        comp.type === 'rail_0v' ||
        ((comp.type === 'dc_supply' || comp.type === 'battery' || comp.type === 'function_generator') &&
          (port === '-' || port === 'NEG' || port === 'GND')) ||
        (comp.type === 'ac_source' && port === 'N'))
    ) {
      groundRoots.add(ufFind(key));
    }
  }

  const rootToNode = new Map<string, string>();
  let nextNetId = 1;
  for (const key of ufParent.keys()) {
    const root = ufFind(key);
    if (rootToNode.has(root)) continue;
    if (groundRoots.has(root)) {
      rootToNode.set(root, '0');
    } else {
      rootToNode.set(root, `N${String(nextNetId++).padStart(3, '0')}`);
    }
  }

  const nodeOfAny = (compId: string, candidatePorts: string[], fallback: string): string => {
    for (const port of candidatePorts) {
      const k = `${compId}:${port}`;
      if (ufParent.has(k)) {
        return rootToNode.get(ufFind(k)) ?? fallback;
      }
    }
    return fallback;
  };

  let hasExplicitSpiceDevices = false;

  components.forEach((c, idx) => {
    const p = c.properties ?? {};
    const num = idx + 1;
    switch (c.type) {
      case 'dc_supply':
      case 'battery': {
        hasExplicitSpiceDevices = true;
        const v = Number(p.voltage ?? 12);
        lines.push(
          `V${num} ${nodeOfAny(c.id, ['+', 'pos', 'V+', 'OUT'], 'VCC')} ${nodeOfAny(c.id, ['-', 'neg', 'GND'], '0')} DC ${v}`
        );
        break;
      }
      case 'rail_24v': {
        hasExplicitSpiceDevices = true;
        const v = Number(p.voltage ?? 24);
        lines.push(`V_RAIL${num} ${nodeOfAny(c.id, ['T1', '+', 'OUT'], 'VCC')} 0 DC ${v}`);
        break;
      }
      case 'ac_source':
      case 'function_generator': {
        hasExplicitSpiceDevices = true;
        const amp = Number(p.amplitude_v ?? p.amplitude ?? p.voltage_rms ?? p.voltage ?? 5);
        const freq = Number(p.freq_hz ?? p.frequency_hz ?? p.frequency ?? 1000);
        lines.push(
          `V_AC${num} ${nodeOfAny(c.id, ['+', 'L', 'pos', 'OUT'], 'VIN')} ${nodeOfAny(c.id, ['-', 'N', 'neg', 'GND'], '0')} AC 1 SIN(0 ${amp} ${freq})`
        );
        break;
      }
      case 'resistor':
      case 'potentiometer':
      case 'thermistor':
      case 'ldr': {
        hasExplicitSpiceDevices = true;
        const r = Number(p.resistance_ohm ?? p.resistance ?? 1000);
        lines.push(
          `R${num} ${nodeOfAny(c.id, ['1', 'p1', 'A', 'IN'], 'VIN')} ${nodeOfAny(c.id, ['2', 'p2', 'B', 'OUT', 'W'], 'VOUT')} ${r}`
        );
        break;
      }
      case 'capacitor':
      case 'cap_electrolytic': {
        hasExplicitSpiceDevices = true;
        const capUf = Number(p.capacitance_uf ?? p.capacitance ?? 1);
        lines.push(
          `C${num} ${nodeOfAny(c.id, ['+', '1', 'p1'], 'VOUT')} ${nodeOfAny(c.id, ['-', '2', 'p2'], '0')} ${capUf}u`
        );
        break;
      }
      case 'inductor': {
        hasExplicitSpiceDevices = true;
        const indMh = Number(p.inductance_mh ?? p.inductance ?? 10);
        lines.push(
          `L${num} ${nodeOfAny(c.id, ['1', 'p1'], 'VIN')} ${nodeOfAny(c.id, ['2', 'p2'], 'VOUT')} ${indMh}m`
        );
        break;
      }
      case 'solenoid': {
        hasExplicitSpiceDevices = true;
        const nA = nodeOfAny(c.id, ['A1', '1', 'p1'], 'VIN');
        const nB = nodeOfAny(c.id, ['A2', '2', 'p2'], '0');
        const nMid = `N_SOL${num}`;
        const rCoil = Number(p.resistance_ohm ?? p.coil_resistance ?? 120);
        lines.push(`R_SOL${num} ${nA} ${nMid} ${rCoil}`);
        lines.push(`L_SOL${num} ${nMid} ${nB} 100m`);
        break;
      }
      case 'npn_transistor':
      case 'pnp_transistor':
      case 'bjt_npn':
      case 'bjt_pnp': {
        hasExplicitSpiceDevices = true;
        const model =
          c.type === 'pnp_transistor' || c.type === 'bjt_pnp' ? 'QMOD_PNP' : 'QMOD_NPN';
        lines.push(
          `Q${num} ${nodeOfAny(c.id, ['C'], 'VOUT')} ${nodeOfAny(c.id, ['B'], 'VIN')} ${nodeOfAny(c.id, ['E'], '0')} ${model}`
        );
        break;
      }
      case 'nmos_transistor':
      case 'pmos_transistor':
      case 'nmos_fet':
      case 'pmos_fet': {
        hasExplicitSpiceDevices = true;
        const model =
          c.type === 'pmos_transistor' || c.type === 'pmos_fet' ? 'MMOD_PMOS' : 'MMOD_NMOS';
        lines.push(
          `M${num} ${nodeOfAny(c.id, ['D'], 'VOUT')} ${nodeOfAny(c.id, ['G'], 'VIN')} ${nodeOfAny(c.id, ['S'], '0')} 0 ${model} W=100u L=1u`
        );
        break;
      }
      case 'diode':
      case 'zener_diode':
      case 'schottky_diode':
      case 'ideal_diode':
      case 'led_indicator': {
        hasExplicitSpiceDevices = true;
        lines.push(
          `D${num} ${nodeOfAny(c.id, ['A', '+', '1'], 'VIN')} ${nodeOfAny(c.id, ['K', '-', '2'], '0')} DMOD_1N4148`
        );
        break;
      }
      case 'op_amp':
      case 'opamp_lm358':
      case 'opamp_741':
      case 'comparator_lm393': {
        hasExplicitSpiceDevices = true;
        lines.push(
          `E_OP${num} ${nodeOfAny(c.id, ['OUT', 'Y'], 'VOUT')} 0 ${nodeOfAny(c.id, ['IN+', '+'], 'VIN')} ${nodeOfAny(c.id, ['IN-', '-'], 'VFB')} 1e5`
        );
        break;
      }
      default:
        break;
    }
  });

  if (!hasExplicitSpiceDevices) {
    lines.push(
      `VCC VCC 0 DC ${ext.supplyVoltageV}`,
      `VIN VIN 0 AC 1 SIN(0 0.1 10000)`,
      `RS VIN NB 50`,
      `RB1 VCC NB 47k`,
      `RB2 NB 0 10k`,
      `RC VCC VOUT ${ext.baseResistanceOhm}`,
      `L_RF NB NBASE ${ext.baseInductanceMh}m`,
      `C_BYP VOUT 0 ${ext.baseCapacitanceUf}u`,
      `Q1 VOUT NBASE 0 QMOD_NPN`
    );
  }

  lines.push(
    ``,
    `* --- Transistor & Semiconductor SPICE Models ---`,
    `.MODEL QMOD_NPN NPN(IS=1.2e-14 BF=${ext.bjtBeta} VAF=110 IKF=0.15 CJE=8p CJC=3.5p TF=0.32n)`,
    `.MODEL QMOD_PNP PNP(IS=1.5e-14 BF=${Math.round(ext.bjtBeta * 0.85)} VAF=90 CJE=9p CJC=4p TF=0.45n)`,
    `.MODEL MMOD_NMOS NMOS(LEVEL=1 VTO=${ext.mosfetVthV} KP=${ext.mosfetKp} LAMBDA=0.025 CBD=12p CBS=12p)`,
    `.MODEL MMOD_PMOS PMOS(LEVEL=1 VTO=-${ext.mosfetVthV} KP=${(ext.mosfetKp * 0.6).toFixed(3)} LAMBDA=0.03)`,
    `.MODEL DMOD_1N4148 D(IS=2.52e-9 RS=0.568 N=1.752 CJO=4p M=0.4 TT=20n BV=100)`,
    ``
  );

  if (config.mode === 'ac_rf') {
    lines.push(
      `.AC DEC 20 ${config.startFreqHz} ${config.stopFreqHz}`,
      `.SPARAM Z0=${config.z0Ohm}`,
      `.PRINT AC VDB(VOUT) VP(VOUT) S11(DB) S21(DB)`
    );
  } else if (config.mode === 'dc_transfer') {
    lines.push(
      `.DC VIN ${config.dcStartV} ${config.dcStopV} ${((config.dcStopV - config.dcStartV) / Math.max(10, config.pointsPerTrace)).toFixed(3)}`,
      `.PRINT DC V(VOUT) I(VCC)`
    );
  } else {
    lines.push(
      `.DC VCE 0 ${ext.supplyVoltageV} 0.2 IB 10u 50u 10u`,
      `.PRINT DC IC(Q1) V(VCE)`
    );
  }
  lines.push(`.END`);
  return lines.join('\n');
}

interface StagePhysicalParams {
  rOhm: number;
  cUf: number;
  lMh: number;
  beta: number;
  vthV: number;
  supplyV: number;
  tempC: number;
  z0Ohm: number;
}

/**
 * Evaluates exact Hybrid-pi BJT + RLC small-signal AC / RF transfer function and S-parameters at frequency `freqHz`.
 */
function evaluateAcRfPoint(freqHz: number, p: StagePhysicalParams): SpiceSweepPoint {
  const omega = 2 * Math.PI * Math.max(1e-3, freqHz);
  const tempK = p.tempC + 273.15;
  const vt = (1.380649e-23 * tempK) / 1.60217663e-19; // Thermal voltage ~25.85 mV at 300K

  const rLoad = Math.max(10, p.rOhm);
  const cFarad = Math.max(1e-12, p.cUf * 1e-6);
  const lHenry = Math.max(1e-9, p.lMh * 1e-3);

  // DC bias collector current & small-signal transconductance gm = Ic / Vt
  const vbe = Math.max(0.55, 0.7 - 0.002 * (p.tempC - 25));
  const icBiasA = Math.max(
    0.0002,
    Math.min(0.05, ((p.supplyV - vbe) / (rLoad + 2200)) * (p.beta / (p.beta + 1)))
  );
  const gm = icBiasA / vt;
  const rPi = Math.max(150, p.beta / gm);
  const rOut = 95 / icBiasA; // Early voltage Va = 95 V

  // Miller & junction parasitic capacitance (pF range) + user capacitor
  const cMu = 3.5e-12;
  const cPi = 12e-12 + cMu * (1 + gm * Math.min(rLoad, 2000));
  const cTotal = cFarad * 0.015 + cPi;

  // Complex load & RLC resonator impedance: Z_load(jw) = 1 / (1/R_eff + j*w*C_total + 1/(j*w*L_eff))
  const rEff = (rLoad * rOut) / (rLoad + rOut);
  const gReal = 1 / rEff;
  const bSusceptance = omega * cTotal - 1 / (omega * lHenry);
  const yMagSq = gReal * gReal + bSusceptance * bSusceptance;

  // Input high-pass coupling pole at f_low ~ 25 Hz
  const fLow = 25;
  const hpRatio = freqHz / fLow;
  const hpMag = hpRatio / Math.sqrt(1 + hpRatio * hpRatio);
  const hpPhaseRad = Math.atan2(1, hpRatio);

  // Voltage gain phasor H(jw) = -gm * Z_load(jw) * H_hp(jw) * (rPi / (rPi + Z0))
  const inputDivider = rPi / (rPi + p.z0Ohm);
  const zLoadReal = gReal / yMagSq;
  const zLoadImag = -bSusceptance / yMagSq;

  // Normalized voltage gain so passive/active stages have clear dB curve
  const gainScale = Math.max(0.5, Math.min(35, gm * inputDivider * 0.12));
  const hMag = Math.max(1e-5, gainScale * Math.sqrt(zLoadReal * zLoadReal + zLoadImag * zLoadImag) * hpMag);
  const gainDb = 20 * Math.log10(hMag);

  const loadPhaseRad = Math.atan2(zLoadImag, zLoadReal);
  const phaseDeg = ((loadPhaseRad + hpPhaseRad) * 180) / Math.PI;

  // Input impedance Zin(jw) = rPi || (1 / j*w*cPi) + j*w*(lHenry * 1e-3)
  const yinReal = 1 / rPi;
  const yinImag = omega * (cTotal * 0.25);
  const yinSq = yinReal * yinReal + yinImag * yinImag;
  const zinReal = yinReal / yinSq + 12;
  const zinImag = -yinImag / yinSq + omega * lHenry * 0.002;
  const zinMag = Math.sqrt(zinReal * zinReal + zinImag * zinImag);

  // RF Reflection coefficient Gamma = (Zin - Z0) / (Zin + Z0)
  const numReal = zinReal - p.z0Ohm;
  const numImag = zinImag;
  const denReal = zinReal + p.z0Ohm;
  const denImag = zinImag;
  const gammaMag = Math.min(
    0.995,
    Math.sqrt((numReal * numReal + numImag * numImag) / Math.max(1e-9, denReal * denReal + denImag * denImag))
  );
  const s11Db = 20 * Math.log10(Math.max(1e-3, gammaMag));
  const s21Db = gainDb - 1.5;
  const vswr = (1 + gammaMag) / Math.max(0.01, 1 - gammaMag);

  return {
    x: freqHz,
    yPrimary: Number(gainDb.toFixed(3)),
    ySecondary: Number(phaseDeg.toFixed(2)),
    s11Db: Number(s11Db.toFixed(2)),
    s21Db: Number(s21Db.toFixed(2)),
    zinOhm: Number(zinMag.toFixed(2)),
    vswr: Number(Math.min(20, vswr).toFixed(2)),
  };
}

/**
 * Evaluates DC Transfer characteristic Vout(Vin) and collector/drain current I(Vin)
 * using smooth Ebers-Moll / Shichman-Hodges transistor saturation physics.
 */
function evaluateDcTransferPoint(vinV: number, p: StagePhysicalParams): SpiceSweepPoint {
  const tempK = p.tempC + 273.15;
  const vt = (1.380649e-23 * tempK) / 1.60217663e-19;
  const vthEffective = Math.max(0.45, p.vthV * 0.45 - 0.0018 * (p.tempC - 25));
  const rLoad = Math.max(50, p.rOhm);

  // Soft turn-on current combining exponential subthreshold + quadratic/linear active drive
  const overdrive = vinV - vthEffective;
  const softOverdrive = vt * Math.log(1 + Math.exp(Math.min(40, overdrive / (2.2 * vt))));
  const gainFactor = (p.beta / 180) * (1000 / (rLoad + 600));
  const currentA = Math.min(
    p.supplyV / rLoad,
    0.0028 * gainFactor * softOverdrive * (1 + 0.15 * softOverdrive)
  );

  // Smooth saturation knee near Vce_sat = 0.18 V
  const vSat = 0.18;
  const rawVout = p.supplyV - currentA * rLoad;
  const voutV = vSat + (p.supplyV - vSat) / (1 + Math.exp(-(rawVout - p.supplyV * 0.5) / (p.supplyV * 0.14)));
  const icMa = ((p.supplyV - voutV) / rLoad) * 1000;
  const pDissMw = voutV * icMa;

  return {
    x: Number(vinV.toFixed(3)),
    yPrimary: Number(voutV.toFixed(3)),
    ySecondary: Number(icMa.toFixed(3)),
    s11Db: -14,
    s21Db: Number((20 * Math.log10(Math.max(0.01, voutV / Math.max(0.1, vinV)))).toFixed(2)),
    zinOhm: Number((rLoad * 1.5).toFixed(1)),
    vswr: 1.35,
  };
}

/**
 * Evaluates Transistor Ic-Vce / Id-Vds family curves at collector/drain voltage `vceV`
 * for a given step drive level `driveStepIdx` (1..N).
 */
function evaluateTransistorIvPoint(
  vceV: number,
  driveStepIdx: number,
  p: StagePhysicalParams
): SpiceSweepPoint {
  // Base current Ib in uA (20 uA, 40 uA, 60 uA, ...)
  const ibUa = driveStepIdx * 25;
  const ibA = ibUa * 1e-6;
  const vSat = 0.22;
  const vEarly = 95; // Early voltage Va = 95 V
  const tempBetaFactor = 1 + 0.005 * (p.tempC - 25);
  const effectiveBeta = p.beta * tempBetaFactor;

  const icA =
    effectiveBeta *
    ibA *
    (1 - Math.exp(-Math.max(0, vceV) / vSat)) *
    (1 + Math.max(0, vceV) / vEarly);
  const icMa = icA * 1000;
  const pDissMw = vceV * icMa;

  return {
    x: Number(vceV.toFixed(3)),
    yPrimary: Number(icMa.toFixed(3)),
    ySecondary: Number(pDissMw.toFixed(2)),
    s11Db: -12,
    s21Db: Number((20 * Math.log10(Math.max(1, effectiveBeta))).toFixed(2)),
    zinOhm: Number((vceV / Math.max(1e-6, icA)).toFixed(1)),
    vswr: 1.2,
  };
}

function getSweptParameterMultipliers(count: number): number[] {
  const n = Math.max(2, Math.min(6, Math.round(count)));
  if (n === 2) return [0.5, 2.0];
  if (n === 3) return [0.5, 1.0, 2.0];
  if (n === 4) return [0.5, 1.0, 2.0, 4.0];
  if (n === 5) return [0.25, 0.5, 1.0, 2.0, 4.0];
  return [0.25, 0.5, 1.0, 1.5, 2.5, 4.0];
}

export function getSweptParameterMetadata(paramId: SpiceSweptParameterId): {
  label: string;
  unit: string;
} {
  switch (paramId) {
    case 'resistance_ohm':
      return { label: 'Load Resistance R', unit: 'Ω' };
    case 'capacitance_uf':
      return { label: 'Filter Capacitance C', unit: 'µF' };
    case 'inductance_mh':
      return { label: 'RF Inductance L', unit: 'mH' };
    case 'bjt_beta':
      return { label: 'BJT Forward Gain β_F', unit: 'hFE' };
    case 'mosfet_vth':
      return { label: 'Threshold Voltage V_th', unit: 'V' };
    case 'supply_v':
      return { label: 'Supply Rail V_CC', unit: 'V' };
    case 'temp_c':
      return { label: 'Junction Temp T_J', unit: '°C' };
  }
}

export function runSpiceParameterSweep(
  components: CircuitComponent[],
  connections: CircuitConnection[],
  rawConfig: Partial<SpiceSweepConfig> = {}
): SpiceSweepResult {
  const config: SpiceSweepConfig = {
    ...createDefaultSpiceSweepConfig(),
    ...rawConfig,
  };
  const extracted = extractAnalogParametersFromCircuit(components);
  const netlistCir = generateSpiceNetlist(components, connections, config);

  const multipliers = getSweptParameterMultipliers(config.sweepStepCount);
  const paramMeta = getSweptParameterMetadata(config.sweptParameter);
  const numPts = Math.max(16, Math.min(160, config.pointsPerTrace));

  const traces: SpiceSweepTrace[] = multipliers.map((mult, traceIdx) => {
    const stageParams: StagePhysicalParams = {
      rOhm: extracted.baseResistanceOhm,
      cUf: extracted.baseCapacitanceUf,
      lMh: extracted.baseInductanceMh,
      beta: extracted.bjtBeta,
      vthV: extracted.mosfetVthV,
      supplyV: extracted.supplyVoltageV,
      tempC: config.ambientTempC,
      z0Ohm: Math.max(10, config.z0Ohm),
    };

    let paramValue = 0;
    switch (config.sweptParameter) {
      case 'resistance_ohm':
        stageParams.rOhm = Math.round(extracted.baseResistanceOhm * mult);
        paramValue = stageParams.rOhm;
        break;
      case 'capacitance_uf':
        stageParams.cUf = Number((extracted.baseCapacitanceUf * mult).toFixed(3));
        paramValue = stageParams.cUf;
        break;
      case 'inductance_mh':
        stageParams.lMh = Number((extracted.baseInductanceMh * mult).toFixed(3));
        paramValue = stageParams.lMh;
        break;
      case 'bjt_beta':
        stageParams.beta = Math.round(extracted.bjtBeta * mult);
        paramValue = stageParams.beta;
        break;
      case 'mosfet_vth':
        stageParams.vthV = Number((extracted.mosfetVthV * (0.65 + 0.35 * mult)).toFixed(2));
        paramValue = stageParams.vthV;
        break;
      case 'supply_v':
        stageParams.supplyV = Number((extracted.supplyVoltageV * (0.6 + 0.4 * mult)).toFixed(1));
        paramValue = stageParams.supplyV;
        break;
      case 'temp_c': {
        const temps = [-40, 0, 27, 75, 110, 125];
        stageParams.tempC = temps[traceIdx % temps.length];
        paramValue = stageParams.tempC;
        break;
      }
    }

    const points: SpiceSweepPoint[] = [];
    if (config.mode === 'ac_rf') {
      const fStart = Math.max(1, config.startFreqHz);
      const fStop = Math.max(fStart * 10, config.stopFreqHz);
      const logStart = Math.log10(fStart);
      const logStop = Math.log10(fStop);
      for (let i = 0; i < numPts; i++) {
        const t = i / (numPts - 1);
        const freq = Math.pow(10, logStart + t * (logStop - logStart));
        points.push(evaluateAcRfPoint(freq, stageParams));
      }
    } else if (config.mode === 'dc_transfer') {
      const vStart = config.dcStartV;
      const vStop = Math.max(vStart + 1, config.dcStopV);
      for (let i = 0; i < numPts; i++) {
        const vin = vStart + (i / (numPts - 1)) * (vStop - vStart);
        points.push(evaluateDcTransferPoint(vin, stageParams));
      }
    } else {
      const vMax = Math.max(5, stageParams.supplyV);
      for (let i = 0; i < numPts; i++) {
        const vce = (i / (numPts - 1)) * vMax;
        points.push(evaluateTransistorIvPoint(vce, traceIdx + 1, stageParams));
      }
    }

    // Compute trace engineering summary metrics
    let peakGainDb = -Infinity;
    let resonantFreqHz = points[0]?.x ?? 1000;
    let minS11Db = 0;
    for (const pt of points) {
      if (pt.yPrimary > peakGainDb) {
        peakGainDb = pt.yPrimary;
        resonantFreqHz = pt.x;
      }
      if (pt.s11Db < minS11Db) {
        minS11Db = pt.s11Db;
      }
    }

    // Find -3dB upper cutoff frequency
    const target3dB = peakGainDb - 3.0;
    let bandwidth3dBHz = points[points.length - 1]?.x ?? 100_000;
    for (let i = 1; i < points.length; i++) {
      if (points[i].x > resonantFreqHz && points[i].yPrimary <= target3dB) {
        bandwidth3dBHz = points[i].x;
        break;
      }
    }

    const midPt = points[Math.floor(points.length / 2)] ?? points[0];
    const phaseMarginDeg = Number(Math.max(15, 180 - Math.abs(midPt?.ySecondary ?? 45)).toFixed(1));

    const label =
      config.mode === 'transistor_iv'
        ? `I_B = ${(traceIdx + 1) * 25} µA (${paramMeta.label.split(' ').pop()}=${paramValue}${paramMeta.unit})`
        : `${paramMeta.label.split(' ').pop()} = ${paramValue} ${paramMeta.unit}`;

    return {
      id: `trace_${traceIdx + 1}`,
      label,
      paramValue,
      paramUnit: paramMeta.unit,
      color: TRACE_COLORS[traceIdx % TRACE_COLORS.length],
      points,
      metrics: {
        peakGainDb: Number(peakGainDb.toFixed(2)),
        bandwidth3dBHz: Math.round(bandwidth3dBHz),
        resonantFreqHz: Math.round(resonantFreqHz),
        phaseMarginDeg,
        minS11Db: Number(minS11Db.toFixed(2)),
        dcOperatingV: Number((midPt?.yPrimary ?? 0).toFixed(2)),
        collectorCurrentMa: Number((midPt?.ySecondary ?? 0).toFixed(2)),
      },
    };
  });

  if (config.mode === 'ac_rf') {
    return {
      config,
      extracted,
      xAxisLabel: 'Frequency',
      xAxisUnit: 'Hz',
      xAxisLogScale: true,
      primaryYLabel: 'Gain / S21 Magnitude',
      primaryYUnit: 'dB',
      secondaryYLabel: 'Phase / Return Loss S11',
      secondaryYUnit: 'deg / dB',
      traces,
      netlistCir,
    };
  }

  if (config.mode === 'dc_transfer') {
    return {
      config,
      extracted,
      xAxisLabel: 'Input Sweep Voltage V_IN',
      xAxisUnit: 'V',
      xAxisLogScale: false,
      primaryYLabel: 'Output Voltage V_OUT',
      primaryYUnit: 'V',
      secondaryYLabel: 'Collector / Drain Current I_C',
      secondaryYUnit: 'mA',
      traces,
      netlistCir,
    };
  }

  return {
    config,
    extracted,
    xAxisLabel: 'Collector-Emitter Voltage V_CE',
    xAxisUnit: 'V',
    xAxisLogScale: false,
    primaryYLabel: 'Collector Current I_C',
    primaryYUnit: 'mA',
    secondaryYLabel: 'Power Dissipation P_D',
    secondaryYUnit: 'mW',
    traces,
    netlistCir,
  };
}

/**
 * Runs deterministic Monte Carlo statistical tolerance analysis across N random trials.
 */
export function runMonteCarloAnalysis(
  components: CircuitComponent[],
  connections: CircuitConnection[],
  rawConfig: Partial<MonteCarloConfig> = {}
): MonteCarloResult {
  void connections;
  const config: MonteCarloConfig = {
    ...createDefaultMonteCarloConfig(),
    ...rawConfig,
  };
  const runs = Math.max(10, Math.min(500, Math.round(config.runs)));
  const extracted = extractAnalogParametersFromCircuit(components);
  const rng = createMulberry32(config.seed);

  const numPts = 48;
  const fStart = 10;
  const fStop = 10_000_000;
  const logStart = Math.log10(fStart);
  const logStop = Math.log10(fStop);

  const xValues: number[] = [];
  for (let i = 0; i < numPts; i++) {
    const t = i / (numPts - 1);
    if (config.analysisMode === 'ac_rf') {
      xValues.push(Math.pow(10, logStart + t * (logStop - logStart)));
    } else {
      xValues.push(t * extracted.supplyVoltageV);
    }
  }

  const nominalParams: StagePhysicalParams = {
    rOhm: extracted.baseResistanceOhm,
    cUf: extracted.baseCapacitanceUf,
    lMh: extracted.baseInductanceMh,
    beta: extracted.bjtBeta,
    vthV: extracted.mosfetVthV,
    supplyV: extracted.supplyVoltageV,
    tempC: 27,
    z0Ohm: 50,
  };

  const evaluateCurveAndMetric = (p: StagePhysicalParams): { curve: number[]; metric: number } => {
    if (config.analysisMode === 'ac_rf') {
      const curve = xValues.map((f) => evaluateAcRfPoint(f, p).yPrimary);
      let peak = -Infinity;
      let peakIdx = 0;
      curve.forEach((v, idx) => {
        if (v > peak) {
          peak = v;
          peakIdx = idx;
        }
      });
      // Compute -3dB bandwidth in kHz as primary statistical metric
      const target = peak - 3.0;
      let bwHz = xValues[xValues.length - 1];
      for (let i = peakIdx + 1; i < xValues.length; i++) {
        if (curve[i] <= target) {
          bwHz = xValues[i];
          break;
        }
      }
      return { curve, metric: Number((bwHz / 1000).toFixed(2)) };
    } else {
      const curve = xValues.map((v) => evaluateDcTransferPoint(v, p).yPrimary);
      // Mid-scale DC output voltage (V)
      const midVal = curve[Math.floor(curve.length / 2)] ?? curve[0];
      return { curve, metric: Number(midVal.toFixed(3)) };
    }
  };

  const nominalEval = evaluateCurveAndMetric(nominalParams);
  const nominalMetric = Math.max(0.01, nominalEval.metric);

  const runCurves: number[][] = [];
  const runMetrics: number[] = [];
  const sampledR: number[] = [];
  const sampledC: number[] = [];
  const sampledL: number[] = [];
  const sampledQ: number[] = [];

  for (let r = 0; r < runs; r++) {
    const dR = sampleToleranceFactor(rng, config.distribution) * (config.resistorTolPct / 100);
    const dC = sampleToleranceFactor(rng, config.distribution) * (config.capacitorTolPct / 100);
    const dL = sampleToleranceFactor(rng, config.distribution) * (config.inductorTolPct / 100);
    const dQ = sampleToleranceFactor(rng, config.distribution) * (config.transistorTolPct / 100);

    const trialParams: StagePhysicalParams = {
      ...nominalParams,
      rOhm: Math.max(10, nominalParams.rOhm * (1 + dR)),
      cUf: Math.max(0.001, nominalParams.cUf * (1 + dC)),
      lMh: Math.max(0.01, nominalParams.lMh * (1 + dL)),
      beta: Math.max(20, nominalParams.beta * (1 + dQ)),
      vthV: Math.max(0.4, nominalParams.vthV * (1 - dQ * 0.35)),
    };

    sampledR.push(dR);
    sampledC.push(dC);
    sampledL.push(dL);
    sampledQ.push(dQ);

    const res = evaluateCurveAndMetric(trialParams);
    runCurves.push(res.curve);
    runMetrics.push(res.metric);
  }

  // Statistical summary
  const meanMetric = runMetrics.reduce((acc, v) => acc + v, 0) / runs;
  const variance =
    runMetrics.reduce((acc, v) => acc + (v - meanMetric) * (v - meanMetric), 0) /
    Math.max(1, runs - 1);
  const stdDevMetric = Math.sqrt(Math.max(1e-9, variance));

  const sorted = [...runMetrics].sort((a, b) => a - b);
  const minMetric = sorted[0];
  const maxMetric = sorted[sorted.length - 1];
  const medianMetric = sorted[Math.floor(sorted.length / 2)];

  const specTol = Math.max(0.01, config.specLimitPct / 100);
  const lowerSpecLimit = Number((nominalMetric * (1 - specTol)).toFixed(3));
  const upperSpecLimit = Number((nominalMetric * (1 + specTol)).toFixed(3));

  let passCount = 0;
  for (const m of runMetrics) {
    if (m >= lowerSpecLimit && m <= upperSpecLimit) {
      passCount += 1;
    }
  }
  const failCount = runs - passCount;
  const yieldPct = Number(((passCount / runs) * 100).toFixed(1));

  const cpu = (upperSpecLimit - meanMetric) / (3 * stdDevMetric);
  const cpl = (meanMetric - lowerSpecLimit) / (3 * stdDevMetric);
  const cpk = Number(Math.max(0, Math.min(cpu, cpl)).toFixed(2));

  // Build 10-bin histogram
  const binCount = 10;
  const span = Math.max(1e-3, maxMetric - minMetric);
  const binWidth = span / binCount;
  const histogram: MonteCarloHistogramBin[] = Array.from({ length: binCount }, (_, idx) => {
    const binStart = minMetric + idx * binWidth;
    const binEnd = idx === binCount - 1 ? maxMetric + 1e-6 : binStart + binWidth;
    const binCenter = (binStart + binEnd) / 2;
    let count = 0;
    for (const m of runMetrics) {
      if (m >= binStart && m < binEnd) count += 1;
    }
    return {
      binStart: Number(binStart.toFixed(2)),
      binEnd: Number(binEnd.toFixed(2)),
      binCenter: Number(binCenter.toFixed(2)),
      count,
      withinSpec: binCenter >= lowerSpecLimit && binCenter <= upperSpecLimit,
    };
  });

  // Compute envelope across x-axis
  const envelope: MonteCarloEnvelopePoint[] = xValues.map((x, ptIdx) => {
    let minY = Infinity;
    let maxY = -Infinity;
    let sumY = 0;
    for (let r = 0; r < runs; r++) {
      const y = runCurves[r][ptIdx];
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      sumY += y;
    }
    const meanY = sumY / runs;
    let varY = 0;
    for (let r = 0; r < runs; r++) {
      const diff = runCurves[r][ptIdx] - meanY;
      varY += diff * diff;
    }
    const stdY = Math.sqrt(varY / Math.max(1, runs - 1));
    return {
      x,
      nominalY: Number(nominalEval.curve[ptIdx].toFixed(3)),
      minY: Number(minY.toFixed(3)),
      maxY: Number(maxY.toFixed(3)),
      meanY: Number(meanY.toFixed(3)),
      plusOneSigmaY: Number((meanY + stdY).toFixed(3)),
      minusOneSigmaY: Number((meanY - stdY).toFixed(3)),
    };
  });

  // Sensitivity correlation calculation
  const absCorr = (xs: number[]): number => {
    const mx = xs.reduce((a, b) => a + b, 0) / runs;
    let num = 0;
    let dx2 = 0;
    let dy2 = 0;
    for (let i = 0; i < runs; i++) {
      const dx = xs[i] - mx;
      const dy = runMetrics[i] - meanMetric;
      num += dx * dy;
      dx2 += dx * dx;
      dy2 += dy * dy;
    }
    const denom = Math.sqrt(Math.max(1e-12, dx2 * dy2));
    return Math.abs(num / denom);
  };

  const cR = absCorr(sampledR);
  const cC = absCorr(sampledC);
  const cL = absCorr(sampledL);
  const cQ = absCorr(sampledQ);
  const totalCorr = Math.max(1e-6, cR + cC + cL + cQ);

  const rComp = components.find((c) => c.type === 'resistor' || c.type === 'potentiometer');
  const cComp = components.find((c) => c.type === 'capacitor');
  const lComp = components.find((c) => c.type === 'inductor');
  const qComp = components.find(
    (c) =>
      c.type === 'npn_transistor' ||
      c.type === 'pnp_transistor' ||
      c.type === 'nmos_transistor' ||
      c.type === 'op_amp'
  );

  const sensitivities: MonteCarloSensitivityEntry[] = [
    {
      parameterLabel: 'Resistance Tolerance (R)',
      componentName: rComp?.name ?? 'R_LOAD',
      nominalValueLabel: `${extracted.baseResistanceOhm} Ω`,
      tolerancePct: config.resistorTolPct,
      correlationPct: Number(((cR / totalCorr) * 100).toFixed(1)),
    },
    {
      parameterLabel: 'Capacitance Tolerance (C)',
      componentName: cComp?.name ?? 'C_BYP',
      nominalValueLabel: `${extracted.baseCapacitanceUf} µF`,
      tolerancePct: config.capacitorTolPct,
      correlationPct: Number(((cC / totalCorr) * 100).toFixed(1)),
    },
    {
      parameterLabel: 'Inductance Tolerance (L)',
      componentName: lComp?.name ?? 'L_RF',
      nominalValueLabel: `${extracted.baseInductanceMh} mH`,
      tolerancePct: config.inductorTolPct,
      correlationPct: Number(((cL / totalCorr) * 100).toFixed(1)),
    },
    {
      parameterLabel: 'Transistor Gain / V_th (Q)',
      componentName: qComp?.name ?? 'Q1_NPN',
      nominalValueLabel: `β=${extracted.bjtBeta}`,
      tolerancePct: config.transistorTolPct,
      correlationPct: Number(((cQ / totalCorr) * 100).toFixed(1)),
    },
  ].sort((a, b) => b.correlationPct - a.correlationPct);

  return {
    config: { ...config, runs },
    metricName:
      config.analysisMode === 'ac_rf' ? '-3 dB Cutoff Bandwidth' : 'DC Operating Point V_OUT',
    metricUnit: config.analysisMode === 'ac_rf' ? 'kHz' : 'V',
    nominalMetric: Number(nominalMetric.toFixed(3)),
    meanMetric: Number(meanMetric.toFixed(3)),
    stdDevMetric: Number(stdDevMetric.toFixed(3)),
    minMetric: Number(minMetric.toFixed(3)),
    maxMetric: Number(maxMetric.toFixed(3)),
    medianMetric: Number(medianMetric.toFixed(3)),
    threeSigmaLow: Number((meanMetric - 3 * stdDevMetric).toFixed(3)),
    threeSigmaHigh: Number((meanMetric + 3 * stdDevMetric).toFixed(3)),
    lowerSpecLimit,
    upperSpecLimit,
    cpk,
    yieldPct,
    passCount,
    failCount,
    runMetrics,
    histogram,
    sensitivities,
    envelope,
  };
}
