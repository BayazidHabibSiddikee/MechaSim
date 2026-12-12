import type {
  CircuitComponent,
  CircuitConnection,
  HarmonicSpectrumPoint,
  PvInverterDominantHarmonic,
  PvInverterMetrics,
} from '../types/circuit';

export type SpwmScheme = 'unipolar' | 'bipolar';

export type FftWindowFunction =
  | 'rectangular'
  | 'hanning'
  | 'hamming'
  | 'blackman'
  | 'blackman_harris'
  | 'flattop';

export interface FftWindowMetadata {
  id: FftWindowFunction;
  label: string;
  shortLabel: string;
  sidelobeDb: number;
  enbwBins: number;
  coherentGain: number;
  summary: string;
}

export const FFT_WINDOW_OPTIONS: readonly FftWindowMetadata[] = [
  {
    id: 'rectangular',
    label: 'Rectangular (Uniform)',
    shortLabel: 'Rect',
    sidelobeDb: -13.3,
    enbwBins: 1.0,
    coherentGain: 1.0,
    summary: 'Narrowest main lobe; zero leakage for coherent integer-cycle sampling.',
  },
  {
    id: 'hanning',
    label: 'Hanning (Hann)',
    shortLabel: 'Hann',
    sidelobeDb: -31.5,
    enbwBins: 1.5,
    coherentGain: 0.5,
    summary: 'Smooth cosine taper with rapid 18 dB/oct sidelobe decay for leakage suppression.',
  },
  {
    id: 'hamming',
    label: 'Hamming',
    shortLabel: 'Hamming',
    sidelobeDb: -42.7,
    enbwBins: 1.36,
    coherentGain: 0.54,
    summary: 'Suppresses first sidelobe to −42.7 dB for resolving closely spaced harmonics.',
  },
  {
    id: 'blackman',
    label: 'Blackman',
    shortLabel: 'Blackman',
    sidelobeDb: -58.1,
    enbwBins: 1.73,
    coherentGain: 0.42,
    summary: 'Classic 3-term taper with −58 dB sidelobes and strong spectral leakage rejection.',
  },
  {
    id: 'blackman_harris',
    label: 'Blackman-Harris (4-Term)',
    shortLabel: 'Blackman-H',
    sidelobeDb: -92.0,
    enbwBins: 2.0,
    coherentGain: 0.35875,
    summary: 'Ultra-low −92 dB sidelobe floor for high dynamic-range harmonic inspection.',
  },
  {
    id: 'flattop',
    label: 'Flat-Top (5-Term)',
    shortLabel: 'Flat-Top',
    sidelobeDb: -93.0,
    enbwBins: 3.77,
    coherentGain: 0.21558,
    summary: 'Minimal scalloping loss (<0.01 dB) for precise tone amplitude measurement.',
  },
] as const;

export function normalizeFftWindowFunction(val: unknown): FftWindowFunction {
  if (val === 'hann') return 'hanning';
  if (
    val === 'hanning' ||
    val === 'hamming' ||
    val === 'blackman' ||
    val === 'blackman_harris' ||
    val === 'flattop' ||
    val === 'rectangular'
  ) {
    return val;
  }
  return 'rectangular';
}

export function getFftWindowMetadata(windowFn: FftWindowFunction): FftWindowMetadata {
  return FFT_WINDOW_OPTIONS.find((w) => w.id === windowFn) ?? FFT_WINDOW_OPTIONS[0];
}

export type FftSignalAveragingMode =
  | 'off'
  | 'rms'
  | 'vector'
  | 'exponential'
  | 'peak_hold';

export interface FftSignalAveragingMetadata {
  id: FftSignalAveragingMode;
  label: string;
  shortLabel: string;
  formula: string;
  coherentPhase: boolean;
  summary: string;
}

export const FFT_SIGNAL_AVERAGING_SAMPLE_PRESETS = [1, 2, 4, 8, 16, 32, 64] as const;

export const FFT_SIGNAL_AVERAGING_OPTIONS: readonly FftSignalAveragingMetadata[] = [
  {
    id: 'off',
    label: 'Single-Shot (Off)',
    shortLabel: 'Off',
    formula: 'X(k) = |X₁(k)|',
    coherentPhase: false,
    summary: 'Single unaveraged FFT frame; preserves instantaneous transient fluctuations and full noise floor.',
  },
  {
    id: 'rms',
    label: 'RMS (Power / Welch)',
    shortLabel: 'RMS',
    formula: 'X_rms(k) = √((1/N) Σ |X_m(k)|²)',
    coherentPhase: false,
    summary: 'Incoherent root-mean-square power averaging across N samples; reduces random noise variance by √N (+5·log₁₀(N) dB) while preserving true harmonic energy.',
  },
  {
    id: 'vector',
    label: 'Vector (Coherent Phase)',
    shortLabel: 'Vector',
    formula: 'X_vec(k) = |(1/N) Σ X_m(k)·e^(−j·k·θ₁,m)|',
    coherentPhase: true,
    summary: 'Phase-synchronous complex phasor averaging locked to fundamental phase θ₁; cancels non-synchronous noise & interharmonic clutter by 1/√N (+10·log₁₀(N) dB).',
  },
  {
    id: 'exponential',
    label: 'Exponential (EMA)',
    shortLabel: 'EMA',
    formula: 'Y_m² = α|X_m|² + (1−α)Y_{m−1}², α = 2/(N+1)',
    coherentPhase: false,
    summary: 'Recursive exponential power weighting across N samples; tracks evolving dynamic harmonics while damping high-frequency spectral jitter.',
  },
  {
    id: 'peak_hold',
    label: 'Peak-Hold (Envelope)',
    shortLabel: 'Peak-Hold',
    formula: 'X_pk(k) = max_{1≤m≤N} |X_m(k)|',
    coherentPhase: false,
    summary: 'Captures worst-case maximum harmonic amplitude envelope across N dynamic spectral sample frames.',
  },
] as const;

export function normalizeFftSignalAveragingMode(val: unknown): FftSignalAveragingMode {
  if (val === 'power' || val === 'welch') return 'rms';
  if (val === 'coherent' || val === 'complex') return 'vector';
  if (val === 'ema') return 'exponential';
  if (val === 'peak' || val === 'max') return 'peak_hold';
  if (
    val === 'off' ||
    val === 'rms' ||
    val === 'vector' ||
    val === 'exponential' ||
    val === 'peak_hold'
  ) {
    return val;
  }
  return 'off';
}

export function clampSignalAveragingCount(val: unknown, fallback = 8): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(1, Math.min(64, Math.round(num)));
}

export function getFftSignalAveragingMetadata(
  mode: FftSignalAveragingMode
): FftSignalAveragingMetadata {
  return FFT_SIGNAL_AVERAGING_OPTIONS.find((m) => m.id === mode) ?? FFT_SIGNAL_AVERAGING_OPTIONS[0];
}

export interface PvInverterConfig {
  vdc: number;
  f1Hz: number;
  fsHz: number;
  deadTimeUs: number;
  /** Optional current-sign dead-time pulse-width compensation (Q5) */
  deadTimeComp?: boolean;
  ma: number;
  scheme: SpwmScheme;
  filterEnabled: boolean;
  /** True when shunt Cf capacitor is physically wired in shunt across post-Lf and V return */
  filterCConnected?: boolean;
  /** True when the active load branch is disconnected/open-circuit */
  loadOpen?: boolean;
  filterL_mH: number;
  filterC_uF: number;
  filterDcrOhm: number;
  filterEsrOhm: number;
  loadMode: 'A' | 'B';
  loadA_R_ohm: number;
  loadB_R_ohm: number;
  loadB_L_mH: number;
  tSimSec: number;
  fftWindowCycles: number;
  fftSampleRateHz: number;
  maxHarmonicOrder: number;
  windowFunction?: FftWindowFunction;
  switchRatingV: number;
  switchRatingA: number;
  safetyMarginPct: number;
}

export interface PvInverterSamplePoint {
  vInv: number;
  vOut: number;
  iLoad: number;
  g1: number;
  g2: number;
  g3: number;
  g4: number;
}

export interface PvWaveformPreviewPoint {
  tMs: number;
  vInv: number;
  vOut: number;
  iLoad: number;
}

export interface PvGatePulsePoint {
  tUs: number;
  vInv: number;
  g1: number;
  g4: number;
  g3: number;
  g2: number;
}

export interface SpectrogramTimeSeriesBuffer {
  tStartSec?: number;
  tEndSec?: number;
  totalDurationSec?: number;
  sampleRateHz: number;
  f1Hz: number;
  samplesPerCycle: number;
  vInv: Float64Array | number[];
  vOut: Float64Array | number[];
  iLoad: Float64Array | number[];
}

export interface PvInverterAnalysisResult {
  config: PvInverterConfig;
  metrics: PvInverterMetrics;
  tWinStartSec: number;
  tWinSpanSec: number;
  fftSize: number;
  vInvSamples: Float64Array;
  vOutSamples: Float64Array;
  iLoadSamples: Float64Array;
  stftTimeSeries: SpectrogramTimeSeriesBuffer;
  harmonicSpectrum: HarmonicSpectrumPoint[];
  waveformPreview: PvWaveformPreviewPoint[];
  gatePulsePreview: PvGatePulsePoint[];
  sampleAtTime: (tSec: number) => PvInverterSamplePoint;
}

export const DEFAULT_PV_INVERTER_CONFIG: PvInverterConfig = {
  vdc: 400,
  f1Hz: 50,
  fsHz: 10000,
  deadTimeUs: 2,
  deadTimeComp: false,
  ma: (Math.SQRT2 * 230) / 400, // ~0.81317
  scheme: 'unipolar',
  filterEnabled: true,
  filterCConnected: true,
  loadOpen: false,
  filterL_mH: 2,
  filterC_uF: 1 / (Math.pow(2 * Math.PI * 1000, 2) * 0.002) * 1e6, // ~12.6651 µF for fc = 1 kHz
  filterDcrOhm: 0.05,
  filterEsrOhm: 0.05,
  loadMode: 'A',
  loadA_R_ohm: 26.45,
  loadB_R_ohm: 20,
  loadB_L_mH: 35,
  tSimSec: 0.3,
  fftWindowCycles: 5,
  fftSampleRateHz: 81920,
  maxHarmonicOrder: 250,
  windowFunction: 'rectangular',
  switchRatingV: 600,
  switchRatingA: 20,
  safetyMarginPct: 20,
};

function radix2FftInPlace(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  let j = 0;
  for (let i = 1; i < n; i++) {
    let bit = n >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      const ti = im[i];
      re[i] = re[j];
      im[i] = im[j];
      re[j] = tr;
      im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const ang = (-2 * Math.PI) / len;
    const wCos = Math.cos(ang);
    const wSin = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let curCos = 1;
      let curSin = 0;
      for (let k = 0; k < half; k++) {
        const uIdx = i + k;
        const vIdx = uIdx + half;
        const tRe = re[vIdx] * curCos - im[vIdx] * curSin;
        const tIm = re[vIdx] * curSin + im[vIdx] * curCos;
        re[vIdx] = re[uIdx] - tRe;
        im[vIdx] = im[uIdx] - tIm;
        re[uIdx] += tRe;
        im[uIdx] += tIm;
        const nextCos = curCos * wCos - curSin * wSin;
        curSin = curCos * wSin + curSin * wCos;
        curCos = nextCos;
      }
    }
  }
}

/**
 * Exact N-point DFT for both power-of-2 sizes (direct Radix-2 FFT) and arbitrary integer lengths
 * via Bluestein's Chirp-Z Transform so user-specified sampling frequency & cycle counts never suffer window leakage.
 */
export function exactDftReal(samples: Float64Array): { re: Float64Array; im: Float64Array } {
  const n = samples.length;
  if (n === 0) return { re: new Float64Array(0), im: new Float64Array(0) };

  if ((n & (n - 1)) === 0) {
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    re.set(samples);
    radix2FftInPlace(re, im);
    return { re, im };
  }

  let m = 1;
  while (m < 2 * n - 1) m <<= 1;

  const aRe = new Float64Array(m);
  const aIm = new Float64Array(m);
  const bRe = new Float64Array(m);
  const bIm = new Float64Array(m);

  const cosTable = new Float64Array(n);
  const sinTable = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const angle = (Math.PI * ((k * k) % (2 * n))) / n;
    cosTable[k] = Math.cos(angle);
    sinTable[k] = Math.sin(angle);
  }

  for (let k = 0; k < n; k++) {
    const x = samples[k];
    aRe[k] = x * cosTable[k];
    aIm[k] = -x * sinTable[k];
    bRe[k] = cosTable[k];
    bIm[k] = sinTable[k];
    if (k > 0) {
      bRe[m - k] = cosTable[k];
      bIm[m - k] = sinTable[k];
    }
  }

  radix2FftInPlace(aRe, aIm);
  radix2FftInPlace(bRe, bIm);

  // Convolution in frequency domain + IFFT via conjugate trick
  const cRe = new Float64Array(m);
  const cIm = new Float64Array(m);
  for (let i = 0; i < m; i++) {
    const pr = aRe[i] * bRe[i] - aIm[i] * bIm[i];
    const pi = aRe[i] * bIm[i] + aIm[i] * bRe[i];
    cRe[i] = pr;
    cIm[i] = -pi; // conjugate for inverse FFT
  }
  radix2FftInPlace(cRe, cIm);

  const outRe = new Float64Array(n);
  const outIm = new Float64Array(n);
  const invM = 1 / m;
  for (let k = 0; k < n; k++) {
    const convRe = cRe[k] * invM;
    const convIm = -cIm[k] * invM;
    outRe[k] = convRe * cosTable[k] + convIm * sinTable[k];
    outIm[k] = convIm * cosTable[k] - convRe * sinTable[k];
  }
  return { re: outRe, im: outIm };
}

/**
 * Applies a periodic DFT analysis window to a real-valued time-domain buffer
 * and returns the tapered buffer alongside its exact coherent gain (sum(w)/N)
 * and equivalent noise bandwidth (ENBW in bins) for accurate RMS recovery.
 */
export function applyFftWindow(
  samples: Float64Array,
  windowFn: FftWindowFunction = 'rectangular'
): {
  windowed: Float64Array;
  coherentGain: number;
  enbwBins: number;
} {
  const n = samples.length;
  if (n === 0) {
    return { windowed: new Float64Array(0), coherentGain: 1, enbwBins: 1 };
  }
  if (windowFn === 'rectangular') {
    return { windowed: samples, coherentGain: 1, enbwBins: 1 };
  }

  const windowed = new Float64Array(n);
  const twoPiOverN = (2 * Math.PI) / n;
  let sumW = 0;
  let sumWSq = 0;

  for (let i = 0; i < n; i++) {
    const theta = twoPiOverN * i;
    let w = 1;
    if (windowFn === 'hanning') {
      w = 0.5 * (1 - Math.cos(theta));
    } else if (windowFn === 'hamming') {
      w = 0.54 - 0.46 * Math.cos(theta);
    } else if (windowFn === 'blackman') {
      // Standard 3-term Blackman (-58.1 dB peak sidelobe, coherent gain = 0.42)
      w = 0.42 - 0.5 * Math.cos(theta) + 0.08 * Math.cos(2 * theta);
    } else if (windowFn === 'blackman_harris') {
      // Exact 4-term Blackman-Harris (Harris 1978, -92 dB peak sidelobe)
      w =
        0.35875 -
        0.48829 * Math.cos(theta) +
        0.14128 * Math.cos(2 * theta) -
        0.01168 * Math.cos(3 * theta);
    } else if (windowFn === 'flattop') {
      // ISO 18431-2 / Heinzel 5-term Flat-Top window
      w =
        0.21557895 -
        0.41663158 * Math.cos(theta) +
        0.277263158 * Math.cos(2 * theta) -
        0.083578947 * Math.cos(3 * theta) +
        0.006947368 * Math.cos(4 * theta);
    }
    windowed[i] = samples[i] * w;
    sumW += w;
    sumWSq += w * w;
  }

  const coherentGain = sumW > 1e-12 ? sumW / n : 1;
  const enbwBins = sumW > 1e-12 ? (n * sumWSq) / (sumW * sumW) : 1;
  return { windowed, coherentGain, enbwBins };
}

export function computeLcCutoffHz(lMh: number, cUf: number): number {
  const lH = Math.max(1e-9, lMh * 1e-3);
  const cF = Math.max(1e-12, cUf * 1e-6);
  return 1 / (2 * Math.PI * Math.sqrt(lH * cF));
}

export function computeCapacitanceUfForCutoff(lMh: number, fcHz: number): number {
  const lH = Math.max(1e-9, lMh * 1e-3);
  const w = 2 * Math.PI * Math.max(1, fcHz);
  return (1 / (w * w * lH)) * 1e6;
}

const analysisCache = new Map<string, PvInverterAnalysisResult>();
const MAX_CACHE_ENTRIES = 64;

function normalizeConfig(partial?: Partial<PvInverterConfig>): PvInverterConfig {
  const raw = { ...DEFAULT_PV_INVERTER_CONFIG, ...partial };
  return {
    vdc: Math.max(0, Number.isFinite(raw.vdc) ? raw.vdc : 400),
    f1Hz: Math.max(1, Math.min(400, Number.isFinite(raw.f1Hz) ? raw.f1Hz : 50)),
    fsHz: Math.max(500, Math.min(50000, Number.isFinite(raw.fsHz) ? raw.fsHz : 10000)),
    deadTimeUs: Math.max(0, Math.min(20, Number.isFinite(raw.deadTimeUs) ? raw.deadTimeUs : 2)),
    deadTimeComp: Boolean(raw.deadTimeComp),
    ma: Math.max(0.05, Math.min(1.5, Number.isFinite(raw.ma) ? raw.ma : DEFAULT_PV_INVERTER_CONFIG.ma)),
    scheme: raw.scheme === 'bipolar' ? 'bipolar' : 'unipolar',
    filterEnabled: Boolean(raw.filterEnabled),
    filterCConnected: raw.filterCConnected !== false,
    loadOpen: Boolean(raw.loadOpen),
    filterL_mH: Math.max(0.05, Number.isFinite(raw.filterL_mH) ? raw.filterL_mH : 2),
    filterC_uF: Math.max(0.05, Number.isFinite(raw.filterC_uF) ? raw.filterC_uF : 12.6651),
    filterDcrOhm: Math.max(0.001, Number.isFinite(raw.filterDcrOhm) ? raw.filterDcrOhm : 0.05),
    filterEsrOhm: Math.max(0.001, Number.isFinite(raw.filterEsrOhm) ? raw.filterEsrOhm : 0.05),
    loadMode: raw.loadMode === 'B' ? 'B' : 'A',
    loadA_R_ohm: Math.max(0.5, Number.isFinite(raw.loadA_R_ohm) ? raw.loadA_R_ohm : 26.45),
    loadB_R_ohm: Math.max(0.5, Number.isFinite(raw.loadB_R_ohm) ? raw.loadB_R_ohm : 20),
    loadB_L_mH: Math.max(0.05, Number.isFinite(raw.loadB_L_mH) ? raw.loadB_L_mH : 35),
    tSimSec: Math.max(0.1, Math.min(2.0, Number.isFinite(raw.tSimSec) ? raw.tSimSec : 0.3)),
    fftWindowCycles: Math.max(
      1,
      Math.min(25, Math.round(Number.isFinite(raw.fftWindowCycles) ? raw.fftWindowCycles : 5))
    ),
    fftSampleRateHz: Math.max(
      2000,
      Math.min(200000, Number.isFinite(raw.fftSampleRateHz) ? raw.fftSampleRateHz : 81920)
    ),
    maxHarmonicOrder: Math.max(
      5,
      Math.min(500, Math.round(Number.isFinite(raw.maxHarmonicOrder) ? raw.maxHarmonicOrder : 250))
    ),
    windowFunction: normalizeFftWindowFunction(raw.windowFunction),
    switchRatingV: Math.max(50, Number.isFinite(raw.switchRatingV) ? raw.switchRatingV : 600),
    switchRatingA: Math.max(1, Number.isFinite(raw.switchRatingA) ? raw.switchRatingA : 20),
    safetyMarginPct: Math.max(0, Math.min(100, Number.isFinite(raw.safetyMarginPct) ? raw.safetyMarginPct : 20)),
  };
}

function buildConfigKey(c: PvInverterConfig): string {
  return [
    c.vdc.toFixed(3),
    c.f1Hz.toFixed(3),
    c.fsHz.toFixed(1),
    c.deadTimeUs.toFixed(3),
    c.deadTimeComp ? '1' : '0',
    c.ma.toFixed(5),
    c.scheme,
    c.filterEnabled ? '1' : '0',
    c.filterCConnected !== false ? '1' : '0',
    c.loadOpen ? '1' : '0',
    c.filterL_mH.toFixed(4),
    c.filterC_uF.toFixed(4),
    c.filterDcrOhm.toFixed(4),
    c.filterEsrOhm.toFixed(4),
    c.loadMode,
    c.loadA_R_ohm.toFixed(4),
    c.loadB_R_ohm.toFixed(4),
    c.loadB_L_mH.toFixed(4),
    c.tSimSec.toFixed(4),
    c.fftWindowCycles,
    c.fftSampleRateHz.toFixed(1),
    c.maxHarmonicOrder,
    normalizeFftWindowFunction(c.windowFunction),
    c.switchRatingV.toFixed(1),
    c.switchRatingA.toFixed(1),
    c.safetyMarginPct.toFixed(1),
  ].join('|');
}

/**
 * Pure TypeScript sub-microsecond time-domain solver & N-cycle coherent DFT analyzer
 * for a 1-Phase Full-Bridge SPWM PV Inverter (Unipolar/Bipolar, dead time td, LC filter, Load A/B).
 */
export function simulatePvInverter(partial?: Partial<PvInverterConfig>): PvInverterAnalysisResult {
  const cfg = normalizeConfig(partial);
  const key = buildConfigKey(cfg);
  const cached = analysisCache.get(key);
  if (cached) return cached;

  const {
    vdc,
    f1Hz,
    fsHz,
    deadTimeUs,
    ma,
    scheme,
    filterEnabled,
    filterL_mH,
    filterC_uF,
    filterDcrOhm,
    filterEsrOhm,
    loadMode,
    loadA_R_ohm,
    loadB_R_ohm,
    loadB_L_mH,
    tSimSec,
    fftWindowCycles,
    fftSampleRateHz,
    maxHarmonicOrder,
    switchRatingV,
    switchRatingA,
    safetyMarginPct,
  } = cfg;
  const filterCConnected = cfg.filterCConnected !== false;
  const loadOpen = Boolean(cfg.loadOpen);
  const deadTimeComp = Boolean(cfg.deadTimeComp);

  const tWinSpan = fftWindowCycles / f1Hz; // e.g., 0.10 s for 5 cycles @ 50 Hz
  const tSimEff = Math.max(tSimSec, tWinSpan + 2 / f1Hz);
  const tWinStart = tSimEff - tWinSpan;

  // Strictly <= 0.5 µs time step so 2 µs dead time and 10 kHz PWM transitions resolve cleanly
  const dt = 0.5e-6;
  const totalSteps = Math.round(tSimEff / dt);
  const tdSec = deadTimeUs * 1e-6;

  const Lf = filterL_mH * 1e-3;
  const Cf = filterC_uF * 1e-6;
  const dcr = filterDcrOhm;
  const esr = filterEsrOhm;
  const Ra = loadA_R_ohm;
  const Rb = loadB_R_ohm;
  const Lb = loadB_L_mH * 1e-3;
  const invLf = 1 / Lf;
  const invCf = 1 / Cf;
  const invLb = 1 / Lb;
  const loadAEsrDenom = 1 + esr / Ra;

  const fftSize = Math.max(64, Math.min(32768, Math.round(fftSampleRateHz * tWinSpan)));
  const sampleRateHz = fftSize / tWinSpan;
  const vInvSamples = new Float64Array(fftSize);
  const vOutSamples = new Float64Array(fftSize);
  const iLoadSamples = new Float64Array(fftSize);
  let nextSampleIdx = 0;

  // Full-simulation STFT buffer over [0 .. tSimEff] at 128 samples/cycle for real-time Spectrogram / Waterfall analysis
  const stftSamplesPerCycle = 128;
  const stftTotalSamples = Math.max(
    256,
    Math.min(8192, Math.round(tSimEff * f1Hz * stftSamplesPerCycle))
  );
  const stftVInv = new Float64Array(stftTotalSamples);
  const stftVOut = new Float64Array(stftTotalSamples);
  const stftILoad = new Float64Array(stftTotalSamples);
  let nextStftIdx = 0;
  let nextStftStep = 0;

  // High-resolution 4-switching-cycle gate pulse & Vinv capture window (around peak modulation)
  const gateWindowStart = tWinStart + 0.25 / f1Hz;
  const gateWindowCycles = Math.max(2, Math.min(4, Math.round(fsHz / 2500)));
  const gateWindowEnd = gateWindowStart + gateWindowCycles / fsHz;
  const gatePulsePreview: PvGatePulsePoint[] = [];

  // Dynamic states
  let iL = 0; // Filter inductor current (A)
  let vC = 0; // Filter capacitor voltage (V)
  let iLoad = 0; // Load current (A)

  // Dead-time leg timers
  const w1 = 2 * Math.PI * f1Hz;
  let prevCmdA = false;
  let prevCmdB = scheme === 'bipolar';
  let legATimer = 0;
  let legBTimer = 0;

  // Steady-state full-resolution metrics over final 5 cycles
  let winCount = 0;
  let sumVInvSq = 0;
  let sumVOutSq = 0;
  let sumILoadSq = 0;
  let sumPower = 0;
  let maxILoadAbs = 0;

  const evalBridgeVoltage = (
    t: number,
    iBridge: number,
    advanceTimers: boolean
  ): { vInv: number; deadOpen: boolean; g1: number; g4: number; g3: number; g2: number } => {
    const p = (t * fsHz) % 1;
    const vTri = p < 0.25 ? 4 * p : p < 0.75 ? 2 - 4 * p : 4 * p - 4;
    const rawRefA = ma * Math.sin(w1 * t);
    const compShift =
      deadTimeComp && tdSec > 0 && vdc > 12 && Math.abs(iBridge) > 1e-4
        ? (iBridge > 0 ? 1 : -1) * (2 * fsHz * tdSec)
        : 0;
    const vRefA = Math.max(-0.99, Math.min(0.99, rawRefA + compShift));
    const cmdA = vRefA >= vTri;
    const cmdB = scheme === 'bipolar' ? !cmdA : -vRefA >= vTri;

    if (advanceTimers) {
      if (cmdA !== prevCmdA) {
        legATimer = tdSec;
        prevCmdA = cmdA;
      } else if (legATimer > 0) {
        legATimer = Math.max(0, legATimer - dt);
      }

      if (cmdB !== prevCmdB) {
        legBTimer = tdSec;
        prevCmdB = cmdB;
      } else if (legBTimer > 0) {
        legBTimer = Math.max(0, legBTimer - dt);
      }
    }

    const deadA = legATimer > 1e-12;
    const deadB = legBTimer > 1e-12;
    const activeEnable = vdc > 12;
    const g1 = activeEnable && !deadA && cmdA ? 15 : 0;
    const g4 = activeEnable && !deadA && !cmdA ? 15 : 0;
    const g3 = activeEnable && !deadB && cmdB ? 15 : 0;
    const g2 = activeEnable && !deadB && !cmdB ? 15 : 0;

    let poleA: 0 | 1 | -1; // -1 = high-Z
    if (deadA) {
      poleA = iBridge > 1e-4 ? 0 : iBridge < -1e-4 ? 1 : -1;
    } else {
      poleA = cmdA ? 1 : 0;
    }

    let poleB: 0 | 1 | -1;
    if (deadB) {
      // Current leaving Leg B is -iBridge
      poleB = iBridge < -1e-4 ? 0 : iBridge > 1e-4 ? 1 : -1;
    } else {
      poleB = cmdB ? 1 : 0;
    }

    if (poleA === -1 || poleB === -1) {
      return { vInv: 0, deadOpen: true, g1, g4, g3, g2 };
    }
    return { vInv: (poleA - poleB) * vdc, deadOpen: false, g1, g4, g3, g2 };
  };

  for (let step = 0; step <= totalSteps; step++) {
    const t = step * dt;
    const iBr = filterEnabled ? iL : iLoad;
    const bridge = evalBridgeVoltage(t, iBr, true);
    let vInv = bridge.vInv;
    let vOut = 0;

    if (loadOpen) {
      if (filterEnabled && filterCConnected) {
        // Unloaded LC filter tank (no load current)
        const vO1 = vC + esr * iL;
        const vBridgeEff = bridge.deadOpen ? vO1 : vInv;
        const k1IL = (vBridgeEff - dcr * iL - vO1) * invLf;
        const k1VC = iL * invCf;

        const iLPred = iL + dt * k1IL;
        const vCPred = vC + dt * k1VC;
        const vO2 = vCPred + esr * iLPred;
        const k2IL = (vBridgeEff - dcr * iLPred - vO2) * invLf;
        const k2VC = iLPred * invCf;

        iL += 0.5 * dt * (k1IL + k2IL);
        vC += 0.5 * dt * (k1VC + k2VC);
        vOut = vC + esr * iL;
        iLoad = 0;
        vInv = bridge.deadOpen ? vOut : vInv;
      } else {
        // Completely open AC load circuit (no filter cap or bypassed)
        iL = 0;
        iLoad = 0;
        vInv = bridge.deadOpen ? 0 : vInv;
        vOut = filterEnabled ? vInv : 0;
      }
    } else if (filterEnabled && filterCConnected) {
      if (loadMode === 'A') {
        const vO1 = (vC + esr * iL) / loadAEsrDenom;
        const vBridgeEff = bridge.deadOpen ? vO1 : vInv;
        const k1IL = (vBridgeEff - dcr * iL - vO1) * invLf;
        const k1VC = (iL - vO1 / Ra) * invCf;

        const iLPred = iL + dt * k1IL;
        const vCPred = vC + dt * k1VC;
        const vO2 = (vCPred + esr * iLPred) / loadAEsrDenom;
        const k2IL = (vBridgeEff - dcr * iLPred - vO2) * invLf;
        const k2VC = (iLPred - vO2 / Ra) * invCf;

        iL += 0.5 * dt * (k1IL + k2IL);
        vC += 0.5 * dt * (k1VC + k2VC);
        vOut = (vC + esr * iL) / loadAEsrDenom;
        iLoad = vOut / Ra;
        vInv = bridge.deadOpen ? vOut : vInv;
      } else {
        const vO1 = vC + esr * (iL - iLoad);
        const vBridgeEff = bridge.deadOpen ? vO1 : vInv;
        const k1IL = (vBridgeEff - dcr * iL - vO1) * invLf;
        const k1VC = (iL - iLoad) * invCf;
        const k1ILoad = (vO1 - Rb * iLoad) * invLb;

        const iLPred = iL + dt * k1IL;
        const vCPred = vC + dt * k1VC;
        const iLoadPred = iLoad + dt * k1ILoad;
        const vO2 = vCPred + esr * (iLPred - iLoadPred);
        const k2IL = (vBridgeEff - dcr * iLPred - vO2) * invLf;
        const k2VC = (iLPred - iLoadPred) * invCf;
        const k2ILoad = (vO2 - Rb * iLoadPred) * invLb;

        iL += 0.5 * dt * (k1IL + k2IL);
        vC += 0.5 * dt * (k1VC + k2VC);
        iLoad += 0.5 * dt * (k1ILoad + k2ILoad);
        vOut = vC + esr * (iL - iLoad);
        vInv = bridge.deadOpen ? vOut : vInv;
      }
    } else if (filterEnabled && !filterCConnected) {
      // Series Lf inductor present, but shunt Cf is missing/open (e.g. wired in series with voltmeter)
      if (loadMode === 'A') {
        const rTot = dcr + Ra;
        const vBridgeEff = bridge.deadOpen ? rTot * iL : vInv;
        const k1 = (vBridgeEff - rTot * iL) * invLf;
        const iPred = iL + dt * k1;
        const k2 = (vBridgeEff - rTot * iPred) * invLf;
        iL += 0.5 * dt * (k1 + k2);
        iLoad = iL;
        vInv = bridge.deadOpen ? rTot * iL : vInv;
        vOut = iLoad * Ra;
      } else {
        const lTot = Lf + Lb;
        const rTot = dcr + Rb;
        const vBridgeEff = bridge.deadOpen ? rTot * iL : vInv;
        const k1 = (vBridgeEff - rTot * iL) / lTot;
        const iPred = iL + dt * k1;
        const k2 = (vBridgeEff - rTot * iPred) / lTot;
        iL += 0.5 * dt * (k1 + k2);
        iLoad = iL;
        vInv = bridge.deadOpen ? rTot * iL : vInv;
        vOut = iLoad * Rb + Lb * (0.5 * (k1 + k2));
      }
    } else {
      // Unfiltered bypass mode: vOut == vInv directly across load
      if (loadMode === 'A') {
        vInv = bridge.deadOpen ? 0 : vInv;
        vOut = vInv;
        iLoad = vOut / Ra;
      } else {
        const vBridgeEff = bridge.deadOpen ? Rb * iLoad : vInv;
        const k1 = (vBridgeEff - Rb * iLoad) * invLb;
        const iPred = iLoad + dt * k1;
        const k2 = (vBridgeEff - Rb * iPred) * invLb;
        iLoad += 0.5 * dt * (k1 + k2);
        vInv = bridge.deadOpen ? Rb * iLoad : vInv;
        vOut = vInv;
      }
    }

    if (t >= gateWindowStart - 1e-12 && t <= gateWindowEnd + 1e-12) {
      gatePulsePreview.push({
        tUs: Number(((t - gateWindowStart) * 1e6).toFixed(1)),
        vInv: Number(vInv.toFixed(1)),
        g1: bridge.g1,
        g4: bridge.g4,
        g3: bridge.g3,
        g2: bridge.g2,
      });
    }

    while (nextStftIdx < stftTotalSamples && step >= nextStftStep) {
      stftVInv[nextStftIdx] = vInv;
      stftVOut[nextStftIdx] = vOut;
      stftILoad[nextStftIdx] = iLoad;
      nextStftIdx++;
      nextStftStep = Math.round(
        (nextStftIdx / Math.max(1, stftTotalSamples - 1)) * totalSteps
      );
    }

    if (t >= tWinStart - 1e-12) {
      winCount++;
      sumVInvSq += vInv * vInv;
      sumVOutSq += vOut * vOut;
      sumILoadSq += iLoad * iLoad;
      sumPower += vOut * iLoad;
      const absI = Math.abs(iLoad);
      if (absI > maxILoadAbs) maxILoadAbs = absI;

      while (nextSampleIdx < fftSize) {
        const tTarget = tWinStart + (nextSampleIdx / fftSize) * tWinSpan;
        if (t + 0.5 * dt >= tTarget) {
          vInvSamples[nextSampleIdx] = vInv;
          vOutSamples[nextSampleIdx] = vOut;
          iLoadSamples[nextSampleIdx] = iLoad;
          nextSampleIdx++;
        } else {
          break;
        }
      }
    }
  }

  // Windowed N-cycle Bluestein / Radix-2 DFT with exact coherent gain amplitude recovery
  const windowFn = normalizeFftWindowFunction(cfg.windowFunction);
  const analyzeSpectrum = (samples: Float64Array, totalTrueRms: number) => {
    const { windowed, coherentGain } = applyFftWindow(samples, windowFn);
    const { re, im } = exactDftReal(windowed);

    const half = fftSize >> 1;
    const rmsBins = new Float64Array(half + 1);
    const scale = Math.SQRT2 / (fftSize * coherentGain); // peak = 2/(N*Gc) -> RMS = sqrt(2)/(N*Gc)
    for (let k = 1; k <= half; k++) {
      rmsBins[k] = Math.hypot(re[k], im[k]) * scale;
    }

    const h1Bin = fftWindowCycles; // k = N_cycles -> f1
    const h3Bin = fftWindowCycles * 3; // k = 3*N_cycles -> 3*f1
    const h5Bin = fftWindowCycles * 5; // k = 5*N_cycles -> 5*f1

    const fundRms = h1Bin <= half ? rmsBins[h1Bin] : 0;
    const h3Rms = h3Bin <= half ? rmsBins[h3Bin] : 0;
    const h5Rms = h5Bin <= half ? rmsBins[h5Bin] : 0;

    const h3Pct = fundRms > 1e-6 ? (h3Rms / fundRms) * 100 : 0;
    const h5Pct = fundRms > 1e-6 ? (h5Rms / fundRms) * 100 : 0;

    // Total THD across captured bandwidth up to Nyquist
    const thdTotalPct =
      fundRms > 1e-6
        ? (Math.sqrt(Math.max(0, totalTrueRms * totalTrueRms - fundRms * fundRms)) / fundRms) * 100
        : 0;

    // Harmonic THD up to configured maxHarmonicOrder (capped by Nyquist)
    const maxOrderEff = Math.min(maxHarmonicOrder, Math.floor(half / fftWindowCycles));
    let sumSqRange = 0;
    for (let h = 2; h <= maxOrderEff; h++) {
      const k = fftWindowCycles * h;
      if (k <= half) sumSqRange += rmsBins[k] * rmsBins[k];
    }
    const thdRangePct = fundRms > 1e-6 ? (Math.sqrt(sumSqRange) / fundRms) * 100 : 0;

    return {
      rmsBins,
      fundRms,
      h3Rms,
      h5Rms,
      h3Pct,
      h5Pct,
      thdTotalPct,
      thd50Pct: thdRangePct,
      maxOrderEff,
    };
  };

  const nWin = Math.max(1, winCount);
  const vInvRms = Math.sqrt(sumVInvSq / nWin);
  const vOutRms = Math.sqrt(sumVOutSq / nWin);
  const iLoadRms = Math.sqrt(sumILoadSq / nWin);
  const pLoadW = sumPower / nWin;

  const invSpec = analyzeSpectrum(vInvSamples, vInvRms);
  const outSpec = analyzeSpectrum(vOutSamples, vOutRms);
  const iSpec = analyzeSpectrum(iLoadSamples, iLoadRms);

  // Full integer harmonic spectrum array (h = 1 .. min(maxHarmonicOrder, Nyquist))
  const maxSpectrumOrder = Math.min(invSpec.maxOrderEff, outSpec.maxOrderEff);
  const harmonicSpectrum: HarmonicSpectrumPoint[] = [];
  for (let h = 1; h <= maxSpectrumOrder; h++) {
    const k = fftWindowCycles * h;
    const vInvBin = invSpec.rmsBins[k] ?? 0;
    const vOutBin = outSpec.rmsBins[k] ?? 0;
    const iLoadBin = iSpec.rmsBins[k] ?? 0;
    harmonicSpectrum.push({
      order: h,
      freqHz: Number((h * f1Hz).toFixed(2)),
      vInvRms: Number(vInvBin.toFixed(3)),
      vInvPct: Number((invSpec.fundRms > 1e-6 ? (vInvBin / invSpec.fundRms) * 100 : 0).toFixed(3)),
      vOutRms: Number(vOutBin.toFixed(3)),
      vOutPct: Number((outSpec.fundRms > 1e-6 ? (vOutBin / outSpec.fundRms) * 100 : 0).toFixed(3)),
      iLoadRms: Number(iLoadBin.toFixed(4)),
      iLoadPct: Number((iSpec.fundRms > 1e-6 ? (iLoadBin / iSpec.fundRms) * 100 : 0).toFixed(3)),
    });
  }

  // Top dominant spectral components from pre-filter or post-filter spectrum
  const df = f1Hz / fftWindowCycles;
  const halfBins = fftSize >> 1;
  const rankedBins: Array<{ k: number; score: number }> = [];
  const maxBinForRange = Math.min(halfBins, maxHarmonicOrder * fftWindowCycles);
  for (let k = 1; k <= maxBinForRange; k++) {
    const score = Math.max(invSpec.rmsBins[k], outSpec.rmsBins[k]);
    if (score > 0.25) rankedBins.push({ k, score });
  }
  rankedBins.sort((a, b) => b.score - a.score);
  const dominantHarmonics: PvInverterDominantHarmonic[] = rankedBins.slice(0, 10).map((item) => {
    const order = item.k % fftWindowCycles === 0 ? item.k / fftWindowCycles : null;
    return {
      freqHz: Number((item.k * df).toFixed(1)),
      order,
      vInvRms: Number(invSpec.rmsBins[item.k].toFixed(2)),
      vOutRms: Number(outSpec.rmsBins[item.k].toFixed(2)),
    };
  });

  // High-density 1-cycle steady-state time-domain preview (~1600 points -> 8 pts/carrier cycle, zero PWM aliasing!)
  const previewCycles = 1;
  const previewSamplesLimit = Math.min(fftSize, Math.max(1, Math.round((previewCycles / fftWindowCycles) * fftSize)));
  const previewCount = Math.min(previewSamplesLimit, 1600);
  const waveformPreview: PvWaveformPreviewPoint[] = [];
  for (let i = 0; i < previewCount; i++) {
    const sIdx = Math.min(
      fftSize - 1,
      Math.floor((i / Math.max(1, previewCount - 1)) * (previewSamplesLimit - 1))
    );
    const tMs = ((sIdx / fftSize) * tWinSpan) * 1000;
    waveformPreview.push({
      tMs: Number(tMs.toFixed(3)),
      vInv: Number(vInvSamples[sIdx].toFixed(2)),
      vOut: Number(vOutSamples[sIdx].toFixed(2)),
      iLoad: Number(iLoadSamples[sIdx].toFixed(3)),
    });
  }

  const fcHz = computeLcCutoffHz(filterL_mH, filterC_uF);
  const maIdealFor230V = vdc > 1 ? (Math.SQRT2 * 230) / vdc : 0;
  const marginMult = 1 + safetyMarginPct / 100;
  const vSwitchReqV = vdc * marginMult;
  const iSwitchReqA = maxILoadAbs * marginMult;
  const switchVoltageOk = vdc > 0 && vSwitchReqV <= switchRatingV;
  const switchCurrentOk = loadOpen ? true : maxILoadAbs > 0 && iSwitchReqA <= switchRatingA;

  const targetVoltageOk = vOutRms >= 230 * 0.95 && vOutRms <= 230 * 1.05;
  const targetThdOk = outSpec.thdTotalPct < 5.0;
  const targetH3Ok = outSpec.h3Pct < 1.0;

  const metrics: PvInverterMetrics = {
    scheme,
    vdc: Number(vdc.toFixed(1)),
    f1Hz,
    fsHz,
    deadTimeUs,
    deadTimeComp,
    ma: Number(ma.toFixed(4)),
    maIdealFor230V: Number(maIdealFor230V.toFixed(4)),
    filterEnabled,
    filterCConnected,
    loadOpen,
    filterL_mH: Number(filterL_mH.toFixed(3)),
    filterC_uF: Number(filterC_uF.toFixed(3)),
    fcHz: Number(fcHz.toFixed(1)),
    loadMode,
    loadLabel: loadOpen
      ? `Load ${loadMode} (Open Circuit)`
      : loadMode === 'A'
        ? `Load A (${loadA_R_ohm} Ω Resistive)`
        : `Load B (${loadB_R_ohm} Ω + ${loadB_L_mH} mH R-L)`,
    loadR_ohm: loadMode === 'A' ? loadA_R_ohm : loadB_R_ohm,
    loadL_mH: loadMode === 'A' ? 0 : loadB_L_mH,
    tSimSec: Number(tSimEff.toFixed(3)),
    solverStepUs: Number((dt * 1e6).toFixed(2)),
    tWinStartSec: Number(tWinStart.toFixed(4)),
    tWinEndSec: Number(tSimEff.toFixed(4)),
    fftWindowCycles,
    fftSampleRateHz: Number(sampleRateHz.toFixed(1)),
    fftSize,
    fftHarmonicRange: maxSpectrumOrder,
    vInvRms: Number(vInvRms.toFixed(2)),
    vInvFundRms: Number(invSpec.fundRms.toFixed(2)),
    vInvThdPct: Number(invSpec.thdTotalPct.toFixed(2)),
    vInvH3Rms: Number(invSpec.h3Rms.toFixed(2)),
    vInvH5Rms: Number(invSpec.h5Rms.toFixed(2)),
    vInvH3Pct: Number(invSpec.h3Pct.toFixed(2)),
    vInvH5Pct: Number(invSpec.h5Pct.toFixed(2)),
    vOutRms: Number(vOutRms.toFixed(2)),
    vOutFundRms: Number(outSpec.fundRms.toFixed(2)),
    vOutThdPct: Number(outSpec.thdTotalPct.toFixed(2)),
    vOutThd50Pct: Number(outSpec.thd50Pct.toFixed(2)),
    vOutH3Rms: Number(outSpec.h3Rms.toFixed(2)),
    vOutH5Rms: Number(outSpec.h5Rms.toFixed(2)),
    vOutH3Pct: Number(outSpec.h3Pct.toFixed(2)),
    vOutH5Pct: Number(outSpec.h5Pct.toFixed(2)),
    iLoadRms: Number(iLoadRms.toFixed(3)),
    iLoadFundRms: Number(iSpec.fundRms.toFixed(3)),
    iLoadPk: Number(maxILoadAbs.toFixed(3)),
    iLoadThdPct: Number(iSpec.thdTotalPct.toFixed(2)),
    pLoadW: Number(pLoadW.toFixed(1)),
    switchRatingV,
    switchRatingA,
    safetyMarginPct,
    vSwitchReqV: Number(vSwitchReqV.toFixed(1)),
    iSwitchReqA: Number(iSwitchReqA.toFixed(2)),
    switchVoltageOk,
    switchCurrentOk,
    targetVoltageOk,
    targetThdOk,
    targetH3Ok,
    allTargetsMet: targetVoltageOk && targetThdOk && targetH3Ok,
    dominantHarmonics,
  };

  const sampleAtTime = (tSec: number): PvInverterSamplePoint => {
    if (vdc <= 12) return { vInv: 0, vOut: 0, iLoad: 0, g1: 0, g4: 0, g3: 0, g2: 0 };
    const phaseT = ((tSec % tWinSpan) + tWinSpan) % tWinSpan;
    const idx = Math.min(fftSize - 1, Math.max(0, Math.floor((phaseT / tWinSpan) * fftSize)));

    // Instantaneous gate signals G1..G4 with analytical td edge blanking
    const evalGateAt = (tq: number) => {
      const pq = ((tq * fsHz) % 1 + 1) % 1;
      const tri = pq < 0.25 ? 4 * pq : pq < 0.75 ? 2 - 4 * pq : 4 * pq - 4;
      const refA = ma * Math.sin(w1 * tq);
      const cA = refA >= tri;
      const cB = scheme === 'bipolar' ? !cA : -refA >= tri;
      return { cA, cB };
    };
    const nowG = evalGateAt(tSec);
    const prevG = tdSec > 0 ? evalGateAt(Math.max(0, tSec - tdSec)) : nowG;
    const deadA = tdSec > 0 && nowG.cA !== prevG.cA;
    const deadB = tdSec > 0 && nowG.cB !== prevG.cB;

    return {
      vInv: vInvSamples[idx],
      vOut: vOutSamples[idx],
      iLoad: iLoadSamples[idx],
      g1: !deadA && nowG.cA ? 15 : 0,
      g4: !deadA && !nowG.cA ? 15 : 0,
      g3: !deadB && nowG.cB ? 15 : 0,
      g2: !deadB && !nowG.cB ? 15 : 0,
    };
  };

  const stftTimeSeries: SpectrogramTimeSeriesBuffer = {
    tStartSec: 0,
    tEndSec: tSimEff,
    sampleRateHz: stftTotalSamples / tSimEff,
    f1Hz,
    samplesPerCycle: stftSamplesPerCycle,
    vInv: stftVInv,
    vOut: stftVOut,
    iLoad: stftILoad,
  };

  const result: PvInverterAnalysisResult = {
    config: cfg,
    metrics,
    tWinStartSec: tWinStart,
    tWinSpanSec: tWinSpan,
    fftSize,
    vInvSamples,
    vOutSamples,
    iLoadSamples,
    stftTimeSeries,
    harmonicSpectrum,
    waveformPreview,
    gatePulsePreview,
    sampleAtTime,
  };

  if (analysisCache.size >= MAX_CACHE_ENTRIES) {
    const firstKey = analysisCache.keys().next().value;
    if (firstKey !== undefined) analysisCache.delete(firstKey);
  }
  analysisCache.set(key, result);
  return result;
}

export function clearPvInverterCache(): void {
  analysisCache.clear();
}

/**
 * Inspects schematic topology around an SPWM full-bridge VSI (`vfd_drive` with `inverter_mode === 'spwm_full_bridge'`)
 * so changing the DC supply voltage, DPDT filter bypass switch, SPDT load selector switch,
 * inductor/capacitor/resistor values, or inverter modulation settings drives exact physics.
 */
export function extractPvInverterConfigFromCircuit(
  vsiComp: CircuitComponent,
  allElecComps: CircuitComponent[],
  findRoot: (portKey: string) => string
): PvInverterConfig {
  const props = vsiComp.properties;
  const f1Hz = Math.max(1, Math.min(400, Number(props.freq_hz ?? 50)));
  const fsHz = Math.max(500, Math.min(50000, Number(props.fs_khz ?? 10) * 1000));
  const deadTimeUs = Math.max(0, Math.min(20, Number(props.dead_time_us ?? 2)));
  const scheme: SpwmScheme =
    String(props.spwm_scheme ?? 'unipolar').toLowerCase() === 'bipolar' ? 'bipolar' : 'unipolar';

  // 1. Resolve DC link voltage from a properly connected dc_supply / battery across L1 (DC+) & N (DC-)
  const l1Root = findRoot(`${vsiComp.id}::L1`);
  const nRoot = findRoot(`${vsiComp.id}::N`);
  let vdc = 0;
  let foundSupply = false;
  if (l1Root !== nRoot) {
    for (const c of allElecComps) {
      if (c.type !== 'dc_supply' && c.type !== 'battery') continue;
      const pRoot = findRoot(`${c.id}::+`);
      const mRoot = findRoot(`${c.id}::-`);
      if (pRoot === l1Root && mRoot === nRoot) {
        foundSupply = true;
        vdc = c.properties.running === false ? 0 : Math.max(0, Number(c.properties.voltage ?? 400));
        break;
      }
    }
  }
  if (!foundSupply) {
    // Check if L1 or N is connected to any other electrical component port in the circuit
    let l1Connected = l1Root !== `${vsiComp.id}::L1`;
    let nConnected = nRoot !== `${vsiComp.id}::N`;
    if (!l1Connected || !nConnected) {
      for (const c of allElecComps) {
        if (c.id === vsiComp.id) continue;
        for (const p of ['+', '-', '1', '2', 'G', 'A', 'K', 'IN', 'OUT', 'IN+', 'OUT+', 'GND', 'L1', 'N']) {
          const r = findRoot(`${c.id}::${p}`);
          if (r === l1Root) l1Connected = true;
          if (r === nRoot) nConnected = true;
        }
        if (l1Connected && nConnected) break;
      }
    }
    if (!l1Connected && !nConnected && props.auto_power !== false) {
      // Standalone VSI without wired DC pins falls back to configured DC bus parameter
      vdc = Number(props.dc_bus_v ?? 400);
      foundSupply = true;
    } else {
      vdc = 0;
    }
  }

  // 2. Discover filter components (filter inductor, filter capacitor) & bypass state
  const uRoot = findRoot(`${vsiComp.id}::U`);
  const vRoot = findRoot(`${vsiComp.id}::V`);

  let dpdtFilterSwitch: CircuitComponent | undefined;
  let spdtLoadSwitch: CircuitComponent | undefined;
  let filterInductor: CircuitComponent | undefined;
  let filterCapacitor: CircuitComponent | undefined;
  let loadARes: CircuitComponent | undefined;
  let loadBRes: CircuitComponent | undefined;
  let loadBInd: CircuitComponent | undefined;

  for (const c of allElecComps) {
    const nm = `${c.id} ${c.name}`.toLowerCase();
    if (c.type === 'dpdt_switch') {
      if (!dpdtFilterSwitch || findRoot(`${c.id}::C1`) === uRoot || nm.includes('filter')) {
        dpdtFilterSwitch = c;
      }
    } else if (c.type === 'spdt_switch') {
      if (!spdtLoadSwitch || nm.includes('load')) {
        spdtLoadSwitch = c;
      }
    } else if (c.type === 'inductor') {
      const indMh = Number(c.properties.inductance_mh ?? 100);
      if (nm.includes('filter') || nm.includes('lf') || indMh <= 10) {
        filterInductor = c;
      } else {
        loadBInd = c;
      }
    } else if (c.type === 'capacitor') {
      if (!filterCapacitor || nm.includes('filter') || nm.includes('cf')) {
        filterCapacitor = c;
      }
    } else if (c.type === 'resistor') {
      const rVal = Number(c.properties.resistance ?? 100);
      if (nm.includes('load_a') || nm.includes('load a') || Math.abs(rVal - 26.45) < 1) {
        loadARes = c;
      } else if (nm.includes('load_b') || nm.includes('load b') || Math.abs(rVal - 20) < 1) {
        loadBRes = c;
      }
    }
  }

  // 3. Verify Stage 3 LC Filter path (findRoot uses wire + switch + series-meter UnionFind, NOT resistors/inductors/voltmeters)
  const filterSwitchOn = dpdtFilterSwitch ? Boolean(dpdtFilterSwitch.properties.actuated) : props.filter_enabled !== false;
  let filterEnabled = filterSwitchOn;
  let filterCConnected = false;
  let postFilterHotRoot = uRoot;

  if (dpdtFilterSwitch) {
    const c1Root = findRoot(`${dpdtFilterSwitch.id}::C1`);
    if (c1Root !== uRoot) {
      postFilterHotRoot = '__BROKEN__';
    } else if (filterSwitchOn) {
      const no1Root = findRoot(`${dpdtFilterSwitch.id}::NO1`);
      if (filterInductor) {
        const lf1 = findRoot(`${filterInductor.id}::1`);
        const lf2 = findRoot(`${filterInductor.id}::2`);
        if (lf1 === no1Root && lf2 !== no1Root) {
          postFilterHotRoot = lf2;
        } else if (lf2 === no1Root && lf1 !== no1Root) {
          postFilterHotRoot = lf1;
        } else {
          // Lf missing or shorted across itself
          postFilterHotRoot = '__BROKEN__';
          filterEnabled = false;
        }
      } else {
        postFilterHotRoot = no1Root;
      }
    } else {
      // Bypass mode (NC1)
      postFilterHotRoot = findRoot(`${dpdtFilterSwitch.id}::NC1`);
      filterEnabled = false;
    }
  } else if (filterEnabled && filterInductor) {
    const lf1 = findRoot(`${filterInductor.id}::1`);
    const lf2 = findRoot(`${filterInductor.id}::2`);
    if (lf1 === uRoot && lf2 !== uRoot) postFilterHotRoot = lf2;
    else if (lf2 === uRoot && lf1 !== uRoot) postFilterHotRoot = lf1;
    else {
      postFilterHotRoot = '__BROKEN__';
      filterEnabled = false;
    }
  }

  if (filterEnabled && filterCapacitor && postFilterHotRoot !== '__BROKEN__') {
    const capPRoot = findRoot(`${filterCapacitor.id}::+`);
    const capMRoot = findRoot(`${filterCapacitor.id}::-`);
    // Cf is in valid shunt ONLY if one terminal touches postFilterHotRoot AND the other touches vRoot
    // (NOT wired in series with a 10 MOhm voltmeter, which is not unioned in wire/switch UF!)
    filterCConnected =
      (capPRoot === postFilterHotRoot && capMRoot === vRoot) ||
      (capMRoot === postFilterHotRoot && capPRoot === vRoot);
  } else {
    filterCConnected = false;
  }

  // Determine active Load Mode (A vs B) from SPDT switch or active load branch on V root
  let loadMode: 'A' | 'B' = String(props.load_mode ?? 'A').toUpperCase() === 'B' ? 'B' : 'A';
  if (spdtLoadSwitch) {
    loadMode = Boolean(spdtLoadSwitch.properties.actuated) ? 'B' : 'A';
  } else if (loadBInd && !loadARes) {
    loadMode = 'B';
  }

  // 4. Verify closed-loop continuity of the selected load back to V return
  let loadOpen = false;
  if (postFilterHotRoot === '__BROKEN__' || uRoot === vRoot || postFilterHotRoot === vRoot) {
    loadOpen = true;
  } else if (spdtLoadSwitch) {
    const spdtComRoot = findRoot(`${spdtLoadSwitch.id}::COM`);
    const activeThrowRoot = findRoot(`${spdtLoadSwitch.id}::${loadMode === 'B' ? 'NO' : 'NC'}`);
    if (spdtComRoot !== postFilterHotRoot) {
      loadOpen = true;
    } else if (loadMode === 'A') {
      if (loadARes) {
        const r1 = findRoot(`${loadARes.id}::1`);
        const r2 = findRoot(`${loadARes.id}::2`);
        const closedA = (r1 === activeThrowRoot && r2 === vRoot) || (r2 === activeThrowRoot && r1 === vRoot);
        if (!closedA) loadOpen = true;
      } else {
        loadOpen = true;
      }
    } else if (loadBRes && loadBInd) {
      const rb1 = findRoot(`${loadBRes.id}::1`);
      const rb2 = findRoot(`${loadBRes.id}::2`);
      const lb1 = findRoot(`${loadBInd.id}::1`);
      const lb2 = findRoot(`${loadBInd.id}::2`);
      const closedB =
        (rb1 === activeThrowRoot && ((lb1 === rb2 && lb2 === vRoot) || (lb2 === rb2 && lb1 === vRoot))) ||
        (rb2 === activeThrowRoot && ((lb1 === rb1 && lb2 === vRoot) || (lb2 === rb1 && lb1 === vRoot))) ||
        (lb1 === activeThrowRoot && ((rb1 === lb2 && rb2 === vRoot) || (rb2 === lb2 && rb1 === vRoot))) ||
        (lb2 === activeThrowRoot && ((rb1 === lb1 && rb2 === vRoot) || (rb2 === lb1 && rb1 === vRoot)));
      if (!closedB) loadOpen = true;
    } else {
      loadOpen = true;
    }
  } else if (loadMode === 'A' && loadARes) {
    const r1 = findRoot(`${loadARes.id}::1`);
    const r2 = findRoot(`${loadARes.id}::2`);
    if (!((r1 === postFilterHotRoot && r2 === vRoot) || (r2 === postFilterHotRoot && r1 === vRoot))) loadOpen = true;
  }

  const filterL_mH = filterInductor
    ? Math.max(0.05, Number(filterInductor.properties.inductance_mh ?? 2))
    : Math.max(0.05, Number(props.filter_l_mh ?? 2));
  const filterC_uF = filterCapacitor
    ? Math.max(0.05, Number(filterCapacitor.properties.capacitance_uf ?? DEFAULT_PV_INVERTER_CONFIG.filterC_uF))
    : Math.max(0.05, Number(props.filter_c_uf ?? DEFAULT_PV_INVERTER_CONFIG.filterC_uF));
  const filterDcrOhm = filterInductor
    ? Math.max(0.001, Number(filterInductor.properties.dcr_ohm ?? 0.05))
    : 0.05;
  const filterEsrOhm = filterCapacitor
    ? Math.max(0.001, Number(filterCapacitor.properties.esr_ohm ?? 0.05))
    : 0.05;

  const loadA_R_ohm = loadARes
    ? Math.max(0.5, Number(loadARes.properties.resistance ?? 26.45))
    : 26.45;
  const loadB_R_ohm = loadBRes
    ? Math.max(0.5, Number(loadBRes.properties.resistance ?? 20))
    : 20;
  const loadB_L_mH = loadBInd
    ? Math.max(0.05, Number(loadBInd.properties.inductance_mh ?? 35))
    : 35;

  const ma = Number(props.mod_index ?? DEFAULT_PV_INVERTER_CONFIG.ma);
  const tSimSec = Math.max(0.15, Number(props.t_sim_s ?? 0.3));

  return normalizeConfig({
    vdc,
    f1Hz,
    fsHz,
    deadTimeUs,
    deadTimeComp: Boolean(props.dead_time_comp),
    ma,
    scheme,
    filterEnabled,
    filterCConnected,
    loadOpen,
    filterL_mH,
    filterC_uF,
    filterDcrOhm,
    filterEsrOhm,
    loadMode,
    loadA_R_ohm,
    loadB_R_ohm,
    loadB_L_mH,
    tSimSec,
    switchRatingV: Number(props.switch_rating_v ?? 600),
    switchRatingA: Number(props.switch_rating_a ?? 20),
    safetyMarginPct: Number(props.safety_margin_pct ?? 20),
  });
}

export interface PowerFftSettings {
  f1Hz: number;
  fftWindowCycles: number;
  fftSampleRateHz: number;
  maxHarmonicOrder: number;
  tSimSec: number;
  windowFunction?: FftWindowFunction;
  averagingMode?: FftSignalAveragingMode;
  averagingCount?: number;
  /** Optional carrier frequency for classifying switching groups and sidebands. */
  switchingFrequencyHz?: number;
}

export type ClassifiedHarmonicType =
  | 'fundamental'
  | 'harmonic'
  | 'switching'
  | 'sideband'
  | 'interharmonic';

export interface ClassifiedSpectralPeak {
  frequencyHz: number;
  magnitudeRms: number;
  magnitudePct: number;
  phaseRad: number;
  harmonicType: ClassifiedHarmonicType;
  harmonicOrder: number | null;
  carrierOrder?: number;
  sidebandOrder?: number;
  offsetHz?: number;
}

export interface WaveformMeasurements {
  sampleCount: number;
  mean: number;
  rms: number;
  acRms: number;
  positivePeak: number;
  negativePeak: number;
  peakToPeak: number;
  rectifiedMean: number;
  formFactor: number;
  crestFactor: number;
}

export interface ThreePhaseWaveformPreviewPoint {
  tMs: number;
  L1: number;
  L2: number;
  L3: number;
  V12: number;
  V23: number;
  V31: number;
  I1: number;
  I2: number;
  I3: number;
}

export interface ThreePhaseFftPhaseReport {
  phaseAngleDeg: number;
  voltage: WaveformMeasurements;
  current: WaveformMeasurements;
  harmonics: HarmonicSpectrumPoint[];
}

export interface ThreePhaseFftAnalysis {
  lineToLineRatedRmsV: number;
  phaseToNeutralRatedRmsV: number;
  frequencyHz: number;
  phaseSequence: 'L1-L2-L3';
  loadModel: 'ideal-source-only' | 'star-resistive' | 'shorted';
  loadDescription: string;
  phases: Record<'L1' | 'L2' | 'L3', ThreePhaseFftPhaseReport>;
  lineVoltages: Record<'L1-L2' | 'L2-L3' | 'L3-L1', WaveformMeasurements>;
  neutralCurrent: WaveformMeasurements;
  totalActivePowerW: number;
  totalApparentPowerVA: number;
  powerFactor: number;
  phasePeakV: number;
  linePeakV: number;
  waveformPreview: ThreePhaseWaveformPreviewPoint[];
}

export interface ReferenceSignalValidationReport {
  sampleCount: number;
  measuredRms: number;
  referenceRms: number;
  rmse: number;
  mae: number;
  nrmsePct: number;
  rmsErrorPct: number;
  correlation: number;
  tolerancePct: number;
  passed: boolean;
}

export interface SignalSpectralPeakSet {
  signalLabel: string;
  peaks: ClassifiedSpectralPeak[];
}

export interface HarmonicSpectrumPhasorPoint {
  order: number;
  freqHz: number;
  vInvRms: number;
  vInvPhaseRad?: number;
  vOutRms: number;
  vOutPhaseRad?: number;
  iLoadRms: number;
  iLoadPhaseRad?: number;
}

export interface SignalAveragingMetrics {
  mode: FftSignalAveragingMode;
  averagingCount: number;
  effectiveFrames: number;
  snrGainDb: number;
  varianceReductionPct: number;
  noiseFloorBeforePct: number;
  noiseFloorAfterPct: number;
  noiseSuppressionDb: number;
  exponentialAlpha: number;
}

export interface SignalAveragedSpectrumResult {
  spectrum: HarmonicSpectrumPoint[];
  unaveragedSpectrum: HarmonicSpectrumPoint[];
  frameMinPctByOrder: Record<number, number>;
  frameMaxPctByOrder: Record<number, number>;
  metrics: SignalAveragingMetrics;
}

export interface CircuitPowerHarmonicReport {
  hasPowerStage: boolean;
  topologyKind: 'pv_inverter' | 'diode_rectifier' | 'ac_converter' | 'three_phase' | 'none';
  topologyLabel: string;
  extractedPvConfig?: PvInverterConfig;
  metrics?: PvInverterMetrics;
  harmonicSpectrum: HarmonicSpectrumPoint[];
  signalAveraging?: SignalAveragedSpectrumResult;
  waveformPreview: PvWaveformPreviewPoint[];
  gatePulsePreview?: PvGatePulsePoint[];
  stftTimeSeries?: SpectrogramTimeSeriesBuffer;
  threePhaseAnalysis?: ThreePhaseFftAnalysis;
  waveformMeasurements?: {
    primary: WaveformMeasurements;
    secondary: WaveformMeasurements;
    current: WaveformMeasurements;
  };
  spectralPeaks?: SignalSpectralPeakSet[];
  fftSettings: PowerFftSettings & {
    windowFunction: FftWindowFunction;
    averagingMode: FftSignalAveragingMode;
    averagingCount: number;
    fftSize: number;
    effectiveSampleRateHz: number;
    freqResolutionHz: number;
    solverStepUs: number;
    tWinStartSec: number;
    tWinEndSec: number;
    maxOrderEvaluated: number;
  };
  summary: {
    sourceLabel: string;
    loadLabel: string;
    vPrimaryRms: number;
    vSecondaryRms: number;
    vFundRms: number;
    iLoadRms: number;
    iLoadPk: number;
    pLoadW: number;
    thdPrimaryPct: number;
    thdSecondaryPct: number;
    thdCurrentPct: number;
    h3Pct: number;
    h5Pct: number;
  };
  note?: string;
}


/** Time-domain measurements with explicit DC and AC RMS separation. */
export function measureWaveform(samples: ArrayLike<number>): WaveformMeasurements {
  let validCount = 0;
  let sum = 0, sumSq = 0, sumAbs = 0;
  let positivePeak = Number.NEGATIVE_INFINITY;
  let negativePeak = Number.POSITIVE_INFINITY;
  for (let i = 0; i < samples.length; i++) {
    const value = Number(samples[i]);
    if (!Number.isFinite(value)) continue;
    validCount++;
    sum += value;
    sumSq += value * value;
    sumAbs += Math.abs(value);
    positivePeak = Math.max(positivePeak, value);
    negativePeak = Math.min(negativePeak, value);
  }
  if (validCount === 0) {
    return {
      sampleCount: 0, mean: 0, rms: 0, acRms: 0,
      positivePeak: 0, negativePeak: 0, peakToPeak: 0,
      rectifiedMean: 0, formFactor: 0, crestFactor: 0,
    };
  }
  const mean = sum / validCount;
  const rms = Math.sqrt(sumSq / validCount);
  const rectifiedMean = sumAbs / validCount;
  const peak = Math.max(Math.abs(positivePeak), Math.abs(negativePeak));
  return {
    sampleCount: validCount,
    mean: Number(mean.toFixed(6)),
    rms: Number(rms.toFixed(6)),
    acRms: Number(Math.sqrt(Math.max(0, rms * rms - mean * mean)).toFixed(6)),
    positivePeak: Number(positivePeak.toFixed(6)),
    negativePeak: Number(negativePeak.toFixed(6)),
    peakToPeak: Number((positivePeak - negativePeak).toFixed(6)),
    rectifiedMean: Number(rectifiedMean.toFixed(6)),
    formFactor: Number((rectifiedMean > 1e-12 ? rms / rectifiedMean : 0).toFixed(6)),
    crestFactor: Number((rms > 1e-12 ? peak / rms : 0).toFixed(6)),
  };
}

/** Compare two sampled signals by time, resampling the reference linearly. */
export function validateReferenceSignal(
  measured: ArrayLike<number>,
  measuredSampleRateHz: number,
  reference: ArrayLike<number>,
  referenceSampleRateHz: number,
  tolerancePct = 2
): ReferenceSignalValidationReport {
  const measuredFs = Math.max(1e-9, Number(measuredSampleRateHz) || 0);
  const referenceFs = Math.max(1e-9, Number(referenceSampleRateHz) || 0);
  const count = Math.min(measured.length, Math.max(0, Math.floor(((reference.length - 1) / referenceFs) * measuredFs) + 1));
  if (count < 2 || reference.length < 2) {
    return {
      sampleCount: count, measuredRms: 0, referenceRms: 0, rmse: 0, mae: 0,
      nrmsePct: 0, rmsErrorPct: 0, correlation: 0, tolerancePct,
      passed: false,
    };
  }
  let sumMeasured = 0, sumReference = 0, sumMeasuredSq = 0, sumReferenceSq = 0;
  let sumErrorSq = 0, sumAbsError = 0;
  const measuredValues = new Float64Array(count);
  const referenceValues = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    const t = i / measuredFs;
    const refPosition = t * referenceFs;
    const lower = Math.min(reference.length - 1, Math.floor(refPosition));
    const upper = Math.min(reference.length - 1, lower + 1);
    const fraction = Math.max(0, Math.min(1, refPosition - lower));
    const expected = Number(reference[lower]) * (1 - fraction) + Number(reference[upper]) * fraction;
    const actual = Number(measured[i]);
    measuredValues[i] = actual;
    referenceValues[i] = expected;
    sumMeasured += actual;
    sumReference += expected;
    sumMeasuredSq += actual * actual;
    sumReferenceSq += expected * expected;
    const error = actual - expected;
    sumErrorSq += error * error;
    sumAbsError += Math.abs(error);
  }
  const meanMeasured = sumMeasured / count;
  const meanReference = sumReference / count;
  let covariance = 0, varianceMeasured = 0, varianceReference = 0;
  for (let i = 0; i < count; i++) {
    const dm = measuredValues[i] - meanMeasured;
    const dr = referenceValues[i] - meanReference;
    covariance += dm * dr;
    varianceMeasured += dm * dm;
    varianceReference += dr * dr;
  }
  const measuredRms = Math.sqrt(sumMeasuredSq / count);
  const referenceRms = Math.sqrt(sumReferenceSq / count);
  const rmse = Math.sqrt(sumErrorSq / count);
  const rmsErrorPct = referenceRms > 1e-12 ? (rmse / referenceRms) * 100 : (rmse <= 1e-12 ? 0 : 100);
  const nrmsePct = referenceRms > 1e-12 ? (rmse / referenceRms) * 100 : rmsErrorPct;
  const correlationDenominator = Math.sqrt(varianceMeasured * varianceReference);
  const correlation = correlationDenominator > 1e-18 ? covariance / correlationDenominator : 0;
  return {
    sampleCount: count,
    measuredRms: Number(measuredRms.toFixed(6)),
    referenceRms: Number(referenceRms.toFixed(6)),
    rmse: Number(rmse.toFixed(6)),
    mae: Number((sumAbsError / count).toFixed(6)),
    nrmsePct: Number(nrmsePct.toFixed(4)),
    rmsErrorPct: Number(rmsErrorPct.toFixed(4)),
    correlation: Number(correlation.toFixed(6)),
    tolerancePct,
    passed: Number.isFinite(nrmsePct) && nrmsePct <= Math.max(0, tolerancePct),
  };
}

export function analyzeSignalSpectrum(
  samples: Float64Array,
  sampleRateHz: number,
  fundamentalHz: number,
  windowFunction: FftWindowFunction,
  maxHarmonicOrder: number,
  switchingFrequencyHz?: number
): { harmonics: HarmonicSpectrumPoint[]; peaks: ClassifiedSpectralPeak[] } {
  const n = samples.length;
  if (n < 4 || !(sampleRateHz > 0) || !(fundamentalHz > 0)) return { harmonics: [], peaks: [] };
  // Harmonic analysis is an AC measurement. Remove the record mean before
  // applying the window; otherwise the window's own spectrum leaks DC into
  // low-frequency bins and inflates H1/THD on offset waveforms.
  let dcMean = 0;
  for (let i = 0; i < n; i++) dcMean += samples[i];
  dcMean /= n;
  const acSamples = new Float64Array(n);
  for (let i = 0; i < n; i++) acSamples[i] = samples[i] - dcMean;
  const windowed = applyFftWindow(acSamples, windowFunction);
  const dft = exactDftReal(windowed.windowed);
  const nyquistBin = Math.floor(n / 2);
  const binHz = sampleRateHz / n;
  const amplitudeScale = 1 / (n * windowed.coherentGain);
  const magnitudes = new Float64Array(nyquistBin + 1);
  const phases = new Float64Array(nyquistBin + 1);
  for (let bin = 1; bin <= nyquistBin; bin++) {
    // Interior positive-frequency bins represent a conjugate pair and need √2
    // for RMS recovery. The even-length Nyquist bin is self-conjugate and does not.
    const oneSidedRmsScale = n % 2 === 0 && bin === nyquistBin
      ? amplitudeScale
      : Math.SQRT2 * amplitudeScale;
    magnitudes[bin] = Math.hypot(dft.re[bin] ?? 0, dft.im[bin] ?? 0) * oneSidedRmsScale;
    phases[bin] = Math.atan2(dft.im[bin] ?? 0, dft.re[bin] ?? 0);
  }
  const fundamentalBin = Math.round(fundamentalHz / binHz);
  const referenceMagnitude = magnitudes[Math.max(1, Math.min(nyquistBin, fundamentalBin))] ?? 0;
  const harmonics: HarmonicSpectrumPoint[] = [];
  const maxOrder = Math.min(maxHarmonicOrder, Math.floor(nyquistBin / Math.max(1, fundamentalBin)));
  for (let order = 1; order <= maxOrder; order++) {
    const bin = Math.round((order * fundamentalHz) / binHz);
    const magnitude = magnitudes[bin] ?? 0;
    const pct = referenceMagnitude > 1e-12 ? (magnitude / referenceMagnitude) * 100 : 0;
    harmonics.push({
      order,
      freqHz: Number((bin * binHz).toFixed(3)),
      vInvRms: Number(magnitude.toFixed(6)),
      vInvPct: Number(pct.toFixed(5)),
      vOutRms: Number(magnitude.toFixed(6)),
      vOutPct: Number(pct.toFixed(5)),
      iLoadRms: Number(magnitude.toFixed(6)),
      iLoadPct: Number(pct.toFixed(5)),
    });
  }

  const absoluteFloor = Math.max(1e-8, referenceMagnitude * 0.001);
  const peaks: ClassifiedSpectralPeak[] = [];
  const classificationTolerance = Math.max(binHz * 0.8, fundamentalHz * 0.0005);
  for (let bin = 1; bin < nyquistBin; bin++) {
    const magnitude = magnitudes[bin];
    if (magnitude < absoluteFloor || magnitude < magnitudes[bin - 1] || magnitude < magnitudes[bin + 1]) continue;
    const frequencyHz = bin * binHz;
    const harmonicOrder = Math.round(frequencyHz / fundamentalHz);
    const harmonicFrequency = harmonicOrder * fundamentalHz;
    let harmonicType: ClassifiedHarmonicType = 'interharmonic';
    let carrierOrder: number | undefined;
    let sidebandOrder: number | undefined;
    let offsetHz: number | undefined;
    if (harmonicOrder >= 1 && Math.abs(frequencyHz - harmonicFrequency) <= classificationTolerance) {
      harmonicType = harmonicOrder === 1 ? 'fundamental' : 'harmonic';
    } else if (switchingFrequencyHz && switchingFrequencyHz > fundamentalHz) {
      const carrier = Math.max(1, Math.round(frequencyHz / switchingFrequencyHz));
      const carrierFrequency = carrier * switchingFrequencyHz;
      if (Math.abs(frequencyHz - carrierFrequency) <= classificationTolerance) {
        harmonicType = 'switching';
        carrierOrder = carrier;
      } else {
        const offset = frequencyHz - carrierFrequency;
        const sideOrder = Math.max(1, Math.round(Math.abs(offset) / fundamentalHz));
        if (
          carrierFrequency > fundamentalHz &&
          Math.abs(Math.abs(offset) - sideOrder * fundamentalHz) <= classificationTolerance
        ) {
          harmonicType = 'sideband';
          carrierOrder = carrier;
          sidebandOrder = sideOrder;
          offsetHz = Number(offset.toFixed(3));
        }
      }
    }
    peaks.push({
      frequencyHz: Number(frequencyHz.toFixed(3)),
      magnitudeRms: Number(magnitude.toFixed(6)),
      magnitudePct: Number((referenceMagnitude > 1e-12 ? magnitude / referenceMagnitude * 100 : 0).toFixed(4)),
      phaseRad: Number(phases[bin].toFixed(6)),
      harmonicType,
      harmonicOrder: harmonicType === 'fundamental' || harmonicType === 'harmonic' ? harmonicOrder : null,
      ...(carrierOrder !== undefined ? { carrierOrder } : {}),
      ...(sidebandOrder !== undefined ? { sidebandOrder } : {}),
      ...(offsetHz !== undefined ? { offsetHz } : {}),
    });
  }
  peaks.sort((a, b) => b.magnitudeRms - a.magnitudeRms);
  return { harmonics, peaks: peaks.slice(0, 80) };
}

function buildEmptyThreePhaseAnalysis(
  lineToLineRatedRmsV: number,
  frequencyHz: number,
  waveformPreview: ThreePhaseWaveformPreviewPoint[] = []
): ThreePhaseFftAnalysis {
  const zero = measureWaveform([]);
  return {
    lineToLineRatedRmsV,
    phaseToNeutralRatedRmsV: lineToLineRatedRmsV / Math.sqrt(3),
    frequencyHz,
    phaseSequence: 'L1-L2-L3',
    loadModel: 'ideal-source-only',
    loadDescription: 'No explicit star-connected resistive phase load was detected; source waveforms are analysed without inventing load current.',
    phases: {
      L1: { phaseAngleDeg: 0, voltage: zero, current: zero, harmonics: [] },
      L2: { phaseAngleDeg: -120, voltage: zero, current: zero, harmonics: [] },
      L3: { phaseAngleDeg: -240, voltage: zero, current: zero, harmonics: [] },
    },
    lineVoltages: { 'L1-L2': zero, 'L2-L3': zero, 'L3-L1': zero },
    neutralCurrent: zero,
    totalActivePowerW: 0,
    totalApparentPowerVA: 0,
    powerFactor: 0,
    phasePeakV: 0,
    linePeakV: 0,
    waveformPreview,
  };
}

function analyzeThreePhaseSourceFft(
  source: CircuitComponent,
  components: CircuitComponent[],
  connections: CircuitConnection[],
  settings: {
    f1Hz: number;
    cycles: number;
    sampleRateHz: number;
    maxHarmonicOrder: number;
    windowFunction: FftWindowFunction;
  }
): { analysis: ThreePhaseFftAnalysis; waveformPreview: PvWaveformPreviewPoint[]; harmonics: HarmonicSpectrumPoint[]; spectralPeaks: ClassifiedSpectralPeak[]; primaryMetrics: WaveformMeasurements; currentMetrics: WaveformMeasurements; thdPrimaryPct: number; thdSecondaryPct: number; thdCurrentPct: number; fftSize: number; effectiveSampleRateHz: number } {
  const frequencyHz = Math.max(1, Math.min(400, Number(source.properties.freq_hz ?? settings.f1Hz)));
  const lineToLineRatedRmsV = source.properties.running === false ? 0 : Math.max(0, Number(source.properties.voltage ?? 400));
  const windowDuration = settings.cycles / frequencyHz;
  const fftSize = Math.max(64, Math.min(16384, Math.round(settings.sampleRateHz * windowDuration)));
  const effectiveSampleRateHz = fftSize / windowDuration;
  const phaseVoltagePeak = lineToLineRatedRmsV / Math.sqrt(3) * Math.SQRT2;
  const roots = buildQuickElectricalFindRoot(components, connections);
  const phaseNames = ['L1', 'L2', 'L3'] as const;
  const neutralRoot = roots(`${source.id}::N`);
  const phaseRoots = {
    L1: roots(`${source.id}::L1`),
    L2: roots(`${source.id}::L2`),
    L3: roots(`${source.id}::L3`),
  };
  const loads: Record<'L1' | 'L2' | 'L3', number[]> = { L1: [], L2: [], L3: [] };
  for (const component of components) {
    if (component.type !== 'resistor') continue;
    const r = Math.max(1e-6, Number(component.properties.resistance ?? 100));
    const a = roots(`${component.id}::1`);
    const b = roots(`${component.id}::2`);
    for (const phase of phaseNames) {
      if (a === phaseRoots[phase] && b === neutralRoot) loads[phase].push(r);
      else if (b === phaseRoots[phase] && a === neutralRoot) loads[phase].push(r);
    }
  }
  const equivalentResistance = (values: number[]) =>
    values.length ? 1 / values.reduce((sum, resistance) => sum + 1 / resistance, 0) : Number.POSITIVE_INFINITY;
  const phaseResistance = {
    L1: equivalentResistance(loads.L1),
    L2: equivalentResistance(loads.L2),
    L3: equivalentResistance(loads.L3),
  };
  const hasStarLoad = phaseNames.some((phase) => Number.isFinite(phaseResistance[phase]));
  const samples = {
    L1: new Float64Array(fftSize), L2: new Float64Array(fftSize), L3: new Float64Array(fftSize),
    I1: new Float64Array(fftSize), I2: new Float64Array(fftSize), I3: new Float64Array(fftSize),
  };
  const phaseOffsets = { L1: 0, L2: -2 * Math.PI / 3, L3: -4 * Math.PI / 3 };
  const neutralSamples = new Float64Array(fftSize);
  const lineSamples = {
    'L1-L2': new Float64Array(fftSize),
    'L2-L3': new Float64Array(fftSize),
    'L3-L1': new Float64Array(fftSize),
  };
  for (let i = 0; i < fftSize; i++) {
    const angle = 2 * Math.PI * frequencyHz * i / effectiveSampleRateHz;
    const l1 = phaseVoltagePeak * Math.sin(angle + phaseOffsets.L1);
    const l2 = phaseVoltagePeak * Math.sin(angle + phaseOffsets.L2);
    const l3 = phaseVoltagePeak * Math.sin(angle + phaseOffsets.L3);
    samples.L1[i] = l1; samples.L2[i] = l2; samples.L3[i] = l3;
    samples.I1[i] = Number.isFinite(phaseResistance.L1) ? l1 / phaseResistance.L1 : 0;
    samples.I2[i] = Number.isFinite(phaseResistance.L2) ? l2 / phaseResistance.L2 : 0;
    samples.I3[i] = Number.isFinite(phaseResistance.L3) ? l3 / phaseResistance.L3 : 0;
    neutralSamples[i] = samples.I1[i] + samples.I2[i] + samples.I3[i];
    lineSamples['L1-L2'][i] = l1 - l2;
    lineSamples['L2-L3'][i] = l2 - l3;
    lineSamples['L3-L1'][i] = l3 - l1;
  }
  const analysisFor = (voltage: Float64Array, current: Float64Array, phaseAngleDeg: number): ThreePhaseFftPhaseReport => ({
    phaseAngleDeg,
    voltage: measureWaveform(voltage),
    current: measureWaveform(current),
    harmonics: analyzeSignalSpectrum(voltage, effectiveSampleRateHz, frequencyHz, settings.windowFunction, settings.maxHarmonicOrder).harmonics,
  });
  const phases = {
    L1: analysisFor(samples.L1, samples.I1, 0),
    L2: analysisFor(samples.L2, samples.I2, -120),
    L3: analysisFor(samples.L3, samples.I3, -240),
  };
  const lineVoltages = {
    'L1-L2': measureWaveform(lineSamples['L1-L2']),
    'L2-L3': measureWaveform(lineSamples['L2-L3']),
    'L3-L1': measureWaveform(lineSamples['L3-L1']),
  };
  const neutralCurrent = measureWaveform(neutralSamples);
  const totalActivePowerW = phaseNames.reduce((sum, phase) => {
    const resistance = phaseResistance[phase];
    return sum + (Number.isFinite(resistance) ? phases[phase].voltage.rms ** 2 / resistance : 0);
  }, 0);
  const totalApparentPowerVA = phaseNames.reduce((sum, phase) =>
    sum + phases[phase].voltage.rms * phases[phase].current.rms, 0);
  const sampleStride = Math.max(1, Math.floor(fftSize / 300));
  const waveformPreview: ThreePhaseWaveformPreviewPoint[] = [];
  for (let i = 0; i < fftSize; i += sampleStride) {
    waveformPreview.push({
      tMs: Number((i / effectiveSampleRateHz * 1000).toFixed(4)),
      L1: Number(samples.L1[i].toFixed(4)),
      L2: Number(samples.L2[i].toFixed(4)),
      L3: Number(samples.L3[i].toFixed(4)),
      V12: Number(lineSamples['L1-L2'][i].toFixed(4)),
      V23: Number(lineSamples['L2-L3'][i].toFixed(4)),
      V31: Number(lineSamples['L3-L1'][i].toFixed(4)),
      I1: Number(samples.I1[i].toFixed(6)),
      I2: Number(samples.I2[i].toFixed(6)),
      I3: Number(samples.I3[i].toFixed(6)),
    });
  }
  const phaseFundamental = analyzeSignalSpectrum(samples.L1, effectiveSampleRateHz, frequencyHz, settings.windowFunction, settings.maxHarmonicOrder);
  const phaseCurrentSpectrum = analyzeSignalSpectrum(samples.I1, effectiveSampleRateHz, frequencyHz, settings.windowFunction, settings.maxHarmonicOrder);
  const lineVoltageSpectrum = analyzeSignalSpectrum(lineSamples['L1-L2'], effectiveSampleRateHz, frequencyHz, settings.windowFunction, settings.maxHarmonicOrder);
  const thdFromSpectrum = (spectrum: HarmonicSpectrumPoint[]) => {
    const fundamental = spectrum.find((point) => point.order === 1)?.vInvRms ?? 0;
    const harmonicSq = spectrum.filter((point) => point.order > 1)
      .reduce((sum, point) => sum + point.vInvRms * point.vInvRms, 0);
    return fundamental > 1e-12 ? Math.sqrt(harmonicSq) / fundamental * 100 : 0;
  };
  const denominator = totalApparentPowerVA;
  const analysis: ThreePhaseFftAnalysis = {
    lineToLineRatedRmsV,
    phaseToNeutralRatedRmsV: lineToLineRatedRmsV / Math.sqrt(3),
    frequencyHz,
    phaseSequence: 'L1-L2-L3',
    loadModel: hasStarLoad ? 'star-resistive' : 'ideal-source-only',
    loadDescription: hasStarLoad
      ? `Explicit star-connected resistive loads: R1=${Number.isFinite(phaseResistance.L1) ? phaseResistance.L1.toFixed(2) + ' Ω' : 'open'}, R2=${Number.isFinite(phaseResistance.L2) ? phaseResistance.L2.toFixed(2) + ' Ω' : 'open'}, R3=${Number.isFinite(phaseResistance.L3) ? phaseResistance.L3.toFixed(2) + ' Ω' : 'open'}.`
      : 'No explicit star-connected phase resistors found; currents and load power are zero rather than assumed.',
    phases,
    lineVoltages,
    neutralCurrent,
    totalActivePowerW: Number(totalActivePowerW.toFixed(4)),
    totalApparentPowerVA: Number(totalApparentPowerVA.toFixed(4)),
    powerFactor: denominator > 1e-12 ? Number((totalActivePowerW / denominator).toFixed(6)) : 0,
    phasePeakV: phaseVoltagePeak,
    linePeakV: lineToLineRatedRmsV * Math.sqrt(2),
    waveformPreview,
  };
  const commonPeaks = phaseFundamental.peaks;
  return {
    analysis,
    waveformPreview: waveformPreview.map((point) => ({
      tMs: point.tMs, vInv: point.L1, vOut: point.V12, iLoad: point.I1,
    })),
    harmonics: phaseFundamental.harmonics.map((point, index) => ({
      ...point, iLoadRms: phaseCurrentSpectrum.harmonics[index]?.vInvRms ?? 0,
      iLoadPct: phaseCurrentSpectrum.harmonics[index]?.vInvPct ?? 0,
    })),
    spectralPeaks: commonPeaks,
    primaryMetrics: phases.L1.voltage,
    currentMetrics: phases.L1.current,
    thdPrimaryPct: thdFromSpectrum(phaseFundamental.harmonics),
    thdSecondaryPct: thdFromSpectrum(lineVoltageSpectrum.harmonics),
    thdCurrentPct: thdFromSpectrum(phaseCurrentSpectrum.harmonics),
    fftSize,
    effectiveSampleRateHz,
  };
}
function buildQuickElectricalFindRoot(
  components: CircuitComponent[],
  connections: CircuitConnection[]
): (portKey: string) => string {
  const parent = new Map<string, string>();
  const find = (k: string): string => {
    let p = parent.get(k);
    if (p === undefined) {
      parent.set(k, k);
      return k;
    }
    while (p !== parent.get(p)) {
      p = parent.get(p)!;
    }
    let cur = k;
    while (cur !== p) {
      const nxt = parent.get(cur)!;
      parent.set(cur, p);
      cur = nxt;
    }
    return p;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(rb, ra);
  };

  for (const c of components) {
    if (c.type === 'ammeter' || c.type === 'current_probe') {
      union(`${c.id}::${c.type === 'ammeter' ? '+' : 'IN'}`, `${c.id}::${c.type === 'ammeter' ? '-' : 'OUT'}`);
    } else if (c.type === 'wattmeter') {
      union(`${c.id}::IN+`, `${c.id}::OUT+`);
    } else if (c.type === 'circuit_breaker' && c.properties.actuated !== false) {
      union(`${c.id}::1`, `${c.id}::2`);
    } else if (c.type === 'fuse') {
      union(`${c.id}::1`, `${c.id}::2`);
    } else if (c.type === 'spdt_switch') {
      union(`${c.id}::COM`, `${c.id}::${Boolean(c.properties.actuated) ? 'NO' : 'NC'}`);
    } else if (c.type === 'dpdt_switch') {
      const act = Boolean(c.properties.actuated);
      union(`${c.id}::C1`, `${c.id}::${act ? 'NO1' : 'NC1'}`);
      union(`${c.id}::C2`, `${c.id}::${act ? 'NO2' : 'NC2'}`);
    } else if (c.type === 'switch_toggle' || c.type === 'switch_push') {
      if (Boolean(c.properties.actuated)) union(`${c.id}::1`, `${c.id}::2`);
    } else if (c.type === 'switch_push_nc' || c.type === 'estop_nc') {
      if (!Boolean(c.properties.actuated)) union(`${c.id}::1`, `${c.id}::2`);
    }
  }
  for (const conn of connections) {
    union(`${conn.from_component}::${conn.from_port}`, `${conn.to_component}::${conn.to_port}`);
  }
  return find;
}

/**
 * Unified pure-TS harmonic analyzer for ANY selected schematic circuit:
 * - SPWM Single-Phase PV Full-Bridge Inverter (`pv_single_phase_inverter` or active PV circuit)
 * - Full-Wave Diode Bridge Rectifier + RC Filter (`ac_rectifier_scope_lab`)
 * - AC / VFD / Function-Generator Converter circuits
 */
export function analyzeCircuitPowerHarmonics(
  components: CircuitComponent[],
  connections: CircuitConnection[],
  fftInput: Partial<PowerFftSettings>,
  pvOverrides?: Partial<PvInverterConfig>
): CircuitPowerHarmonicReport {
  const f1Req = Math.max(1, Math.min(400, Number(fftInput.f1Hz ?? 50)));
  const cyclesReq = Math.max(1, Math.min(25, Math.round(Number(fftInput.fftWindowCycles ?? 5))));
  const fsFftReq = Math.max(2000, Math.min(200000, Number(fftInput.fftSampleRateHz ?? 81920)));
  const maxOrderReq = Math.max(5, Math.min(500, Math.round(Number(fftInput.maxHarmonicOrder ?? 250))));
  const tSimReq = Math.max(0.1, Math.min(2.0, Number(fftInput.tSimSec ?? 0.3)));
  const windowFnReq = normalizeFftWindowFunction(fftInput.windowFunction ?? pvOverrides?.windowFunction);
  const avgModeReq = normalizeFftSignalAveragingMode(fftInput.averagingMode);
  const avgCountReq = clampSignalAveragingCount(fftInput.averagingCount, 8);

  const findRoot = buildQuickElectricalFindRoot(components, connections);

  // Dedicated balanced three-phase analysis. Source voltage is line-to-line RMS,
  // matching the 400 V property in the electrical source model.
  const threePhaseSource = components.find((component) => component.type === 'three_phase_source');
  if (threePhaseSource) {
    const result = analyzeThreePhaseSourceFft(threePhaseSource, components, connections, {
      f1Hz: f1Req,
      cycles: cyclesReq,
      sampleRateHz: fsFftReq,
      maxHarmonicOrder: maxOrderReq,
      windowFunction: windowFnReq,
    });
    const vLineRms = result.analysis.lineVoltages['L1-L2'].rms;
    return {
      hasPowerStage: true,
      topologyKind: 'three_phase',
      topologyLabel: `3-Φ Balanced Supply · ${result.analysis.frequencyHz} Hz`,
      harmonicSpectrum: result.harmonics,
      waveformPreview: result.waveformPreview,
      threePhaseAnalysis: result.analysis,
      waveformMeasurements: {
        primary: result.primaryMetrics,
        secondary: result.analysis.lineVoltages['L1-L2'],
        current: result.currentMetrics,
      },
      spectralPeaks: [
        { signalLabel: 'L1 phase voltage', peaks: result.spectralPeaks },
      ],
      fftSettings: {
        f1Hz: result.analysis.frequencyHz,
        fftWindowCycles: cyclesReq,
        fftSampleRateHz: Number(result.effectiveSampleRateHz.toFixed(3)),
        maxHarmonicOrder: maxOrderReq,
        tSimSec: Number((cyclesReq / result.analysis.frequencyHz).toFixed(6)),
        windowFunction: windowFnReq,
        averagingMode: avgModeReq,
        averagingCount: avgCountReq,
        fftSize: result.fftSize,
        effectiveSampleRateHz: Number(result.effectiveSampleRateHz.toFixed(3)),
        freqResolutionHz: Number((result.effectiveSampleRateHz / result.fftSize).toFixed(6)),
        solverStepUs: Number((1e6 / result.effectiveSampleRateHz).toFixed(4)),
        tWinStartSec: 0,
        tWinEndSec: Number((cyclesReq / result.analysis.frequencyHz).toFixed(6)),
        maxOrderEvaluated: result.harmonics.length,
      },
      summary: {
        sourceLabel: `${result.analysis.lineToLineRatedRmsV.toFixed(1)} V line-line RMS`,
        loadLabel: result.analysis.loadDescription,
        vPrimaryRms: result.analysis.phaseToNeutralRatedRmsV,
        vSecondaryRms: vLineRms,
        vFundRms: vLineRms,
        iLoadRms: result.analysis.phases.L1.current.rms,
        iLoadPk: Math.max(
          Math.abs(result.analysis.phases.L1.current.positivePeak),
          Math.abs(result.analysis.phases.L1.current.negativePeak)
        ),
        pLoadW: result.analysis.totalActivePowerW,
        thdPrimaryPct: Number(result.thdPrimaryPct.toFixed(4)),
        thdSecondaryPct: Number(result.thdSecondaryPct.toFixed(4)),
        thdCurrentPct: Number(result.thdCurrentPct.toFixed(4)),
        h3Pct: result.harmonics[2]?.vInvPct ?? 0,
        h5Pct: result.harmonics[4]?.vInvPct ?? 0,
      },
      note: result.analysis.loadModel === 'ideal-source-only'
        ? 'Three-phase FFT is a balanced ideal-source waveform analysis. No load current or power is assumed; add explicit L1/L2/L3-to-neutral resistors for the supported star-resistive load model. Motors, inductive networks and delta loads are not transient-solved by this analyzer.'
        : 'Three-phase FFT uses the ideal balanced source plus explicit star-connected resistive branches. This is a source/load analytical model, not a full network transient solve.',
    };
  }

  // 1. Check for SPWM Full-Bridge PV Inverter
  const spwmVsi = components.find(
    (c) => c.type === 'vfd_drive' && String(c.properties.inverter_mode ?? '') === 'spwm_full_bridge'
  );
  if (spwmVsi) {
    const extracted = extractPvInverterConfigFromCircuit(spwmVsi, components, findRoot);
    const merged: PvInverterConfig = normalizeConfig({
      ...extracted,
      ...pvOverrides,
      f1Hz: fftInput.f1Hz ?? pvOverrides?.f1Hz ?? extracted.f1Hz,
      fftWindowCycles: cyclesReq,
      fftSampleRateHz: fsFftReq,
      maxHarmonicOrder: maxOrderReq,
      tSimSec: tSimReq,
      windowFunction: windowFnReq,
    });
    const res = simulatePvInverter(merged);
    const m = res.metrics;
    const avgResult = computeSignalAveragedSpectrum(res.harmonicSpectrum, {
      mode: avgModeReq,
      averagingCount: avgCountReq,
      timeSeries: res.stftTimeSeries,
      windowFunction: windowFnReq,
      f1Hz: m.f1Hz,
    });
    const finalSpectrum = avgModeReq === 'off' ? res.harmonicSpectrum : avgResult.spectrum;
    const invMeasurements = measureWaveform(res.vInvSamples);
    const outMeasurements = measureWaveform(res.vOutSamples);
    const currentMeasurements = measureWaveform(res.iLoadSamples);
    const invSpectra = analyzeSignalSpectrum(res.vInvSamples, m.fftSampleRateHz, m.f1Hz, windowFnReq, maxOrderReq, m.fsHz);
    const outSpectra = analyzeSignalSpectrum(res.vOutSamples, m.fftSampleRateHz, m.f1Hz, windowFnReq, maxOrderReq, m.fsHz);
    const currentSpectra = analyzeSignalSpectrum(res.iLoadSamples, m.fftSampleRateHz, m.f1Hz, windowFnReq, maxOrderReq, m.fsHz);
    return {
      hasPowerStage: true,
      topologyKind: 'pv_inverter',
      topologyLabel: `1-Φ Full-Bridge PV Inverter (${m.scheme === 'unipolar' ? 'Unipolar' : 'Bipolar'} SPWM)`,
      extractedPvConfig: extracted,
      metrics: m,
      harmonicSpectrum: finalSpectrum,
      signalAveraging: avgResult,
      waveformPreview: res.waveformPreview,
      waveformMeasurements: {
        primary: invMeasurements,
        secondary: outMeasurements,
        current: currentMeasurements,
      },
      spectralPeaks: [
        { signalLabel: 'Pre-filter bridge voltage', peaks: invSpectra.peaks },
        { signalLabel: 'Post-filter output voltage', peaks: outSpectra.peaks },
        { signalLabel: 'Load current', peaks: currentSpectra.peaks },
      ],
      gatePulsePreview: res.gatePulsePreview,
      stftTimeSeries: res.stftTimeSeries,
      fftSettings: {
        f1Hz: m.f1Hz,
        fftWindowCycles: m.fftWindowCycles,
        fftSampleRateHz: m.fftSampleRateHz,
        maxHarmonicOrder: maxOrderReq,
        tSimSec: m.tSimSec,
        windowFunction: windowFnReq,
        averagingMode: avgModeReq,
        averagingCount: avgCountReq,
        fftSize: m.fftSize,
        effectiveSampleRateHz: m.fftSampleRateHz,
        freqResolutionHz: Number((m.f1Hz / m.fftWindowCycles).toFixed(3)),
        solverStepUs: m.solverStepUs,
        tWinStartSec: m.tWinStartSec,
        tWinEndSec: m.tWinEndSec,
        maxOrderEvaluated: m.fftHarmonicRange,
      },
      summary: {
        sourceLabel: `PV DC Link ${m.vdc.toFixed(0)} V`,
        loadLabel: m.loadLabel,
        vPrimaryRms: m.vInvRms,
        vSecondaryRms: m.vOutRms,
        vFundRms: m.vOutFundRms,
        iLoadRms: m.iLoadRms,
        iLoadPk: m.iLoadPk,
        pLoadW: m.pLoadW,
        thdPrimaryPct: m.vInvThdPct,
        thdSecondaryPct: m.vOutThdPct,
        thdCurrentPct: m.iLoadThdPct,
        h3Pct: m.vOutH3Pct,
        h5Pct: m.vOutH5Pct,
      },
    };
  }

  // 2. Check for AC Source + Bridge Rectifier (e.g., AC Rectifier & Scope Lab)
  const acSrc = components.find((c) => c.type === 'ac_source');
  const bridge = components.find((c) => c.type === 'bridge_rectifier');
  if (acSrc && bridge) {
    const vAcRms = acSrc.properties.running === false ? 0 : Math.max(0.1, Number(acSrc.properties.voltage ?? 24));
    const f1 = Math.max(1, Math.min(400, Number(fftInput.f1Hz ?? acSrc.properties.freq_hz ?? 50)));
    const vf = Math.max(0.2, Number(bridge.properties.vf ?? 1.4));
    const filterCap = components.find((c) => c.type === 'capacitor' || c.type === 'cap_electrolytic');
    const cUf = filterCap ? Math.max(1, Number(filterCap.properties.capacitance_uf ?? 1000)) : 10;
    const resComp = components.find((c) => c.type === 'resistor');
    const rLoad = resComp ? Math.max(1, Number(resComp.properties.resistance ?? 100)) : 100;

    const tWinSpan = cyclesReq / f1;
    const tSimEff = Math.max(tSimReq, tWinSpan + 4 / f1);
    const tWinStart = tSimEff - tWinSpan;
    const dt = 10e-6; // 10 µs solves diode rectifier + RC cleanly
    const totalSteps = Math.round(tSimEff / dt);
    const fftSize = Math.max(64, Math.min(16384, Math.round(fsFftReq * tWinSpan)));
    const effectiveFs = fftSize / tWinSpan;

    const vAcSamples = new Float64Array(fftSize);
    const vDcSamples = new Float64Array(fftSize);
    const iAcSamples = new Float64Array(fftSize);

    const vAcPk = vAcRms * Math.SQRT2;
    const C = cUf * 1e-6;
    const rSrc = 0.25; // transformer winding + diode bulk ESR
    let vCap = 0;
    let nextIdx = 0;
    let sumVAcSq = 0;
    let sumVDcSq = 0;
    let sumIAcSq = 0;
    let sumPower = 0;
    let maxIPk = 0;
    let winCount = 0;

    const stftSamplesPerCycle = 128;
    const stftTotalSamples = Math.max(
      256,
      Math.min(8192, Math.round(tSimEff * f1 * stftSamplesPerCycle))
    );
    const stftVInv = new Float64Array(stftTotalSamples);
    const stftVOut = new Float64Array(stftTotalSamples);
    const stftILoad = new Float64Array(stftTotalSamples);
    let nextStftIdx = 0;
    let nextStftStep = 0;

    for (let s = 0; s <= totalSteps; s++) {
      const t = s * dt;
      const vAc = vAcPk * Math.sin(2 * Math.PI * f1 * t);
      const absV = Math.abs(vAc);
      const sourceAfterDrop = absV - vf;
      const vCapAtStart = vCap;
      let vCapAverage = vCapAtStart;
      let vCapSquaredAverage = vCapAtStart * vCapAtStart;
      let iDiode = 0;

      // Exact first-order RC integration avoids Euler instability when R·C is
      // smaller than the fixed electrical time step.
      if (sourceAfterDrop > vCapAtStart) {
        const parallelR = (rSrc * rLoad) / (rSrc + rLoad);
        const tau = Math.max(Number.EPSILON, C * parallelR);
        const stepRatio = dt / tau;
        const decay = Math.exp(-stepRatio);
        const averageGain = -Math.expm1(-stepRatio) / stepRatio;
        const averageSquaredGain = -Math.expm1(-2 * stepRatio) / (2 * stepRatio);
        const equilibriumV = (sourceAfterDrop * rLoad) / (rSrc + rLoad);
        const deltaV = vCapAtStart - equilibriumV;
        vCap = equilibriumV + deltaV * decay;
        vCapAverage = equilibriumV + deltaV * averageGain;
        vCapSquaredAverage =
          equilibriumV * equilibriumV +
          2 * equilibriumV * deltaV * averageGain +
          deltaV * deltaV * averageSquaredGain;
        iDiode = Math.max(0, (sourceAfterDrop - vCapAverage) / rSrc);
      } else {
        const tau = Math.max(Number.EPSILON, C * rLoad);
        const stepRatio = dt / tau;
        const decay = Math.exp(-stepRatio);
        const averageGain = -Math.expm1(-stepRatio) / stepRatio;
        const averageSquaredGain = -Math.expm1(-2 * stepRatio) / (2 * stepRatio);
        vCap = vCapAtStart * decay;
        vCapAverage = vCapAtStart * averageGain;
        vCapSquaredAverage = vCapAtStart * vCapAtStart * averageSquaredGain;
      }

      const iLoadOut = vCapAverage / rLoad;
      const iAc = vAc >= 0 ? iDiode : -iDiode;

      while (nextStftIdx < stftTotalSamples && s >= nextStftStep) {
        stftVInv[nextStftIdx] = vAc;
        stftVOut[nextStftIdx] = vCapAverage;
        stftILoad[nextStftIdx] = iAc;
        nextStftIdx++;
        nextStftStep = Math.round(
          (nextStftIdx / Math.max(1, stftTotalSamples - 1)) * totalSteps
        );
      }

      if (t >= tWinStart - 1e-12) {
        winCount++;
        sumVAcSq += vAc * vAc;
        sumVDcSq += vCapSquaredAverage;
        sumIAcSq += iAc * iAc;
        sumPower += vCapSquaredAverage / rLoad;
        if (Math.abs(iAc) > maxIPk) maxIPk = Math.abs(iAc);
        while (nextIdx < fftSize) {
          const tTarget = tWinStart + (nextIdx / fftSize) * tWinSpan;
          if (t + 0.5 * dt >= tTarget) {
            vAcSamples[nextIdx] = vAc;
            vDcSamples[nextIdx] = vCapAverage;
            iAcSamples[nextIdx] = iAc;
            nextIdx++;
          } else {
            break;
          }
        }
      }
    }

    const acWin = applyFftWindow(vAcSamples, windowFnReq);
    const dcWin = applyFftWindow(vDcSamples, windowFnReq);
    const iWin = applyFftWindow(iAcSamples, windowFnReq);
    const acDft = exactDftReal(acWin.windowed);
    const dcDft = exactDftReal(dcWin.windowed);
    const iDft = exactDftReal(iWin.windowed);
    const half = fftSize >> 1;
    const scale = Math.SQRT2 / (fftSize * acWin.coherentGain);

    const iFundRms = Math.hypot(iDft.re[cyclesReq] ?? 0, iDft.im[cyclesReq] ?? 0) * scale;
    const vAcFundRms = Math.hypot(acDft.re[cyclesReq] ?? 0, acDft.im[cyclesReq] ?? 0) * scale;
    const vDcMean = (dcDft.re[0] ?? 0) / (fftSize * dcWin.coherentGain);
    const vDcFundRms = Math.max(vDcMean, Math.hypot(dcDft.re[cyclesReq] ?? 0, dcDft.im[cyclesReq] ?? 0) * scale);

    const nWin = Math.max(1, winCount);
    const vPrimaryRms = Math.sqrt(sumVAcSq / nWin);
    const vSecondaryRms = Math.sqrt(sumVDcSq / nWin);
    const iLineRms = Math.sqrt(sumIAcSq / nWin);
    const pLoadW = sumPower / nWin;

    const thdI = iFundRms > 1e-6 ? (Math.sqrt(Math.max(0, iLineRms * iLineRms - iFundRms * iFundRms)) / iFundRms) * 100 : 0;
    const thdAc = vAcFundRms > 1e-6 ? (Math.sqrt(Math.max(0, vPrimaryRms * vPrimaryRms - vAcFundRms * vAcFundRms)) / vAcFundRms) * 100 : 0;
    const rippleAcRms = Math.sqrt(Math.max(0, vSecondaryRms * vSecondaryRms - vDcMean * vDcMean));
    const ripplePct = vDcMean > 1e-4 ? (rippleAcRms / vDcMean) * 100 : 0;

    const maxOrderEff = Math.min(maxOrderReq, Math.floor(half / cyclesReq));
    const harmonicSpectrum: HarmonicSpectrumPoint[] = [];
    for (let h = 1; h <= maxOrderEff; h++) {
      const k = cyclesReq * h;
      const v1 = Math.hypot(acDft.re[k] ?? 0, acDft.im[k] ?? 0) * scale;
      const v2 = Math.hypot(dcDft.re[k] ?? 0, dcDft.im[k] ?? 0) * scale;
      const i1 = Math.hypot(iDft.re[k] ?? 0, iDft.im[k] ?? 0) * scale;
      harmonicSpectrum.push({
        order: h,
        freqHz: Number((h * f1).toFixed(2)),
        vInvRms: Number(v1.toFixed(3)),
        vInvPct: Number((vAcFundRms > 1e-6 ? (v1 / vAcFundRms) * 100 : 0).toFixed(3)),
        vOutRms: Number(v2.toFixed(3)),
        vOutPct: Number((vDcFundRms > 1e-6 ? (v2 / vDcFundRms) * 100 : 0).toFixed(3)),
        iLoadRms: Number(i1.toFixed(4)),
        iLoadPct: Number((iFundRms > 1e-6 ? (i1 / iFundRms) * 100 : 0).toFixed(3)),
      });
    }

    const previewCount = Math.min(360, fftSize);
    const previewLimit = Math.min(fftSize, Math.max(1, Math.round((Math.min(2, cyclesReq) / cyclesReq) * fftSize)));
    const waveformPreview: PvWaveformPreviewPoint[] = [];
    for (let i = 0; i < previewCount; i++) {
      const idx = Math.min(fftSize - 1, Math.floor((i / Math.max(1, previewCount - 1)) * (previewLimit - 1)));
      waveformPreview.push({
        tMs: Number((((idx / fftSize) * tWinSpan) * 1000).toFixed(3)),
        vInv: Number(vAcSamples[idx].toFixed(2)),
        vOut: Number(vDcSamples[idx].toFixed(2)),
        iLoad: Number(iAcSamples[idx].toFixed(3)),
      });
    }

    const stftBuf: SpectrogramTimeSeriesBuffer = {
      tStartSec: 0,
      tEndSec: tSimEff,
      sampleRateHz: stftTotalSamples / tSimEff,
      f1Hz: f1,
      samplesPerCycle: stftSamplesPerCycle,
      vInv: stftVInv,
      vOut: stftVOut,
      iLoad: stftILoad,
    };
    const avgResult = computeSignalAveragedSpectrum(harmonicSpectrum, {
      mode: avgModeReq,
      averagingCount: avgCountReq,
      timeSeries: stftBuf,
      windowFunction: windowFnReq,
      f1Hz: f1,
    });
    const finalSpectrum = avgModeReq === 'off' ? harmonicSpectrum : avgResult.spectrum;
    const h3Pt = finalSpectrum[2];
    const h5Pt = finalSpectrum[4];
    const acSpectra = analyzeSignalSpectrum(vAcSamples, effectiveFs, f1, windowFnReq, maxOrderReq);
    const dcSpectra = analyzeSignalSpectrum(vDcSamples, effectiveFs, f1, windowFnReq, maxOrderReq);
    const currentSpectra = analyzeSignalSpectrum(iAcSamples, effectiveFs, f1, windowFnReq, maxOrderReq);

    return {
      hasPowerStage: true,
      topologyKind: 'diode_rectifier',
      topologyLabel: '1-Φ Graetz Diode Bridge Rectifier + Filter',
      harmonicSpectrum: finalSpectrum,
      signalAveraging: avgResult,
      waveformPreview,
      waveformMeasurements: {
        primary: measureWaveform(vAcSamples),
        secondary: measureWaveform(vDcSamples),
        current: measureWaveform(iAcSamples),
      },
      spectralPeaks: [
        { signalLabel: 'AC source voltage', peaks: acSpectra.peaks },
        { signalLabel: 'Rectified output voltage', peaks: dcSpectra.peaks },
        { signalLabel: 'AC input current', peaks: currentSpectra.peaks },
      ],
      stftTimeSeries: stftBuf,
      fftSettings: {
        f1Hz: f1,
        fftWindowCycles: cyclesReq,
        fftSampleRateHz: Number(effectiveFs.toFixed(1)),
        maxHarmonicOrder: maxOrderReq,
        tSimSec: Number(tSimEff.toFixed(3)),
        windowFunction: windowFnReq,
        averagingMode: avgModeReq,
        averagingCount: avgCountReq,
        fftSize,
        effectiveSampleRateHz: Number(effectiveFs.toFixed(1)),
        freqResolutionHz: Number((f1 / cyclesReq).toFixed(3)),
        solverStepUs: 10,
        tWinStartSec: Number(tWinStart.toFixed(4)),
        tWinEndSec: Number(tSimEff.toFixed(4)),
        maxOrderEvaluated: maxOrderEff,
      },
      summary: {
        sourceLabel: `${vAcRms.toFixed(1)} Vrms @ ${f1} Hz AC`,
        loadLabel: `C=${cUf}µF · R=${rLoad}Ω`,
        vPrimaryRms: Number(vPrimaryRms.toFixed(2)),
        vSecondaryRms: Number(vSecondaryRms.toFixed(2)),
        vFundRms: Number(vDcMean.toFixed(2)),
        iLoadRms: Number(iLineRms.toFixed(3)),
        iLoadPk: Number(maxIPk.toFixed(3)),
        pLoadW: Number(pLoadW.toFixed(1)),
        thdPrimaryPct: Number(thdAc.toFixed(2)),
        thdSecondaryPct: Number(ripplePct.toFixed(2)),
        thdCurrentPct: Number(thdI.toFixed(2)),
        h3Pct: h3Pt?.iLoadPct ?? 0,
        h5Pct: h5Pt?.iLoadPct ?? 0,
      },
      note: 'Bridge rectifier is represented by a reduced RC charge/discharge model; use a full SPICE transient solver for diode commutation, transformer impedance and detailed switching behaviour. AC input current exhibits pulse-charging harmonics and the DC output has 2·f1 ripple.',
    };
  }

  // 3. General AC / VFD / Function Generator Circuit
  const genSrc =
    components.find((c) => c.type === 'vfd_drive') ??
    components.find((c) => c.type === 'ac_source') ??
    components.find((c) => c.type === 'three_phase_source') ??
    components.find((c) => c.type === 'function_generator');

  if (genSrc) {
    const f1 = Math.max(1, Math.min(400, Number(fftInput.f1Hz ?? genSrc.properties.freq_hz ?? 50)));
    const waveform = String(genSrc.properties.waveform ?? (genSrc.type === 'vfd_drive' ? 'sine' : 'sine')).toLowerCase();
    // Function Generator amplitude_v is a peak-amplitude setting (XFG), while
    // AC source voltage is specified as RMS. Convert each waveform consistently.
    const vRms =
      genSrc.type === 'function_generator'
        ? Math.max(0.1, Number(genSrc.properties.amplitude_v ?? 5)) /
          (waveform === 'square'
            ? 1
            : waveform === 'triangle' || waveform === 'sawtooth'
              ? Math.sqrt(3)
              : Math.SQRT2)
        : Math.max(0.1, Number(genSrc.properties.voltage ?? 24));
    const vPk =
      waveform === 'square'
        ? vRms
        : waveform === 'triangle' || waveform === 'sawtooth'
          ? vRms * Math.sqrt(3)
          : vRms * Math.SQRT2;
    const vOffset = genSrc.type === 'function_generator'
      ? Number(genSrc.properties.offset_v ?? 0)
      : 0;
    const rComp = components.find((c) => c.type === 'resistor');
    const rVal = rComp ? Math.max(1, Number(rComp.properties.resistance ?? 100)) : 100;

    const tWinSpan = cyclesReq / f1;
    const fftSize = Math.max(64, Math.min(16384, Math.round(fsFftReq * tWinSpan)));
    const effectiveFs = fftSize / tWinSpan;
    const vSamples = new Float64Array(fftSize);
    const iSamples = new Float64Array(fftSize);

    let sumVSq = 0;
    let sumISq = 0;
    let maxIPk = 0;
    for (let n = 0; n < fftSize; n++) {
      const phase = ((n / fftSize) * cyclesReq) % 1;
      let val = 0;
      if (waveform === 'square') {
        val = phase < 0.5 ? vPk : -vPk;
      } else if (waveform === 'triangle') {
        val = vPk * (phase < 0.25 ? 4 * phase : phase < 0.75 ? 2 - 4 * phase : 4 * phase - 4);
      } else if (waveform === 'sawtooth') {
        val = vPk * (2 * phase - 1);
      } else {
        val = vPk * Math.sin(2 * Math.PI * phase);
      }
      val += vOffset;
      const cur = val / rVal;
      vSamples[n] = val;
      iSamples[n] = cur;
      sumVSq += val * val;
      sumISq += cur * cur;
      if (Math.abs(cur) > maxIPk) maxIPk = Math.abs(cur);
    }

    const vWin = applyFftWindow(vSamples, windowFnReq);
    const iWin = applyFftWindow(iSamples, windowFnReq);
    const vDft = exactDftReal(vWin.windowed);
    const iDft = exactDftReal(iWin.windowed);
    const half = fftSize >> 1;
    const scale = Math.SQRT2 / (fftSize * vWin.coherentGain);
    const vFundRms = Math.hypot(vDft.re[cyclesReq] ?? 0, vDft.im[cyclesReq] ?? 0) * scale;
    const iFundRms = Math.hypot(iDft.re[cyclesReq] ?? 0, iDft.im[cyclesReq] ?? 0) * scale;
    const vMeasurements = measureWaveform(vSamples);
    const iMeasurements = measureWaveform(iSamples);
    const vTrueRms = vMeasurements.rms;
    const iTrueRms = iMeasurements.rms;
    // THD-F excludes DC offset; do not count the signal's mean as distortion.
    const thdV = vFundRms > 1e-6 ? (Math.sqrt(Math.max(0, vMeasurements.acRms ** 2 - vFundRms * vFundRms)) / vFundRms) * 100 : 0;
    const thdI = iFundRms > 1e-6 ? (Math.sqrt(Math.max(0, iMeasurements.acRms ** 2 - iFundRms * iFundRms)) / iFundRms) * 100 : 0;

    const maxOrderEff = Math.min(maxOrderReq, Math.floor(half / cyclesReq));
    const harmonicSpectrum: HarmonicSpectrumPoint[] = [];
    for (let h = 1; h <= maxOrderEff; h++) {
      const k = cyclesReq * h;
      const vBin = Math.hypot(vDft.re[k] ?? 0, vDft.im[k] ?? 0) * scale;
      const iBin = Math.hypot(iDft.re[k] ?? 0, iDft.im[k] ?? 0) * scale;
      harmonicSpectrum.push({
        order: h,
        freqHz: Number((h * f1).toFixed(2)),
        vInvRms: Number(vBin.toFixed(3)),
        vInvPct: Number((vFundRms > 1e-6 ? (vBin / vFundRms) * 100 : 0).toFixed(3)),
        vOutRms: Number(vBin.toFixed(3)),
        vOutPct: Number((vFundRms > 1e-6 ? (vBin / vFundRms) * 100 : 0).toFixed(3)),
        iLoadRms: Number(iBin.toFixed(4)),
        iLoadPct: Number((iFundRms > 1e-6 ? (iBin / iFundRms) * 100 : 0).toFixed(3)),
      });
    }

    const previewCount = Math.min(360, fftSize);
    const previewLimit = Math.min(fftSize, Math.max(1, Math.round((Math.min(2, cyclesReq) / cyclesReq) * fftSize)));
    const waveformPreview: PvWaveformPreviewPoint[] = [];
    for (let i = 0; i < previewCount; i++) {
      const idx = Math.min(fftSize - 1, Math.floor((i / Math.max(1, previewCount - 1)) * (previewLimit - 1)));
      waveformPreview.push({
        tMs: Number((((idx / fftSize) * tWinSpan) * 1000).toFixed(3)),
        vInv: Number(vSamples[idx].toFixed(2)),
        vOut: Number(vSamples[idx].toFixed(2)),
        iLoad: Number(iSamples[idx].toFixed(3)),
      });
    }

    const avgResult = computeSignalAveragedSpectrum(harmonicSpectrum, {
      mode: avgModeReq,
      averagingCount: avgCountReq,
      windowFunction: windowFnReq,
      f1Hz: f1,
    });
    const finalSpectrum = avgModeReq === 'off' ? harmonicSpectrum : avgResult.spectrum;
    const switchingHzRaw = Number(
      fftInput.switchingFrequencyHz ??
      genSrc.properties.switching_freq_hz ??
      genSrc.properties.fs_hz ??
      0
    );
    const switchingHz = Number.isFinite(switchingHzRaw) && switchingHzRaw > f1 ? switchingHzRaw : undefined;
    const voltageSpectra = analyzeSignalSpectrum(vSamples, effectiveFs, f1, windowFnReq, maxOrderReq, switchingHz);
    const currentSpectra = analyzeSignalSpectrum(iSamples, effectiveFs, f1, windowFnReq, maxOrderReq, switchingHz);

    return {
      hasPowerStage: true,
      topologyKind: 'ac_converter',
      topologyLabel: `${genSrc.name} (${waveform.toUpperCase()} @ ${f1} Hz) · ideal source-to-resistor model`,
      harmonicSpectrum: finalSpectrum,
      signalAveraging: avgResult,
      waveformPreview,
      waveformMeasurements: {
        primary: measureWaveform(vSamples),
        secondary: measureWaveform(vSamples),
        current: measureWaveform(iSamples),
      },
      spectralPeaks: [
        { signalLabel: 'Source voltage', peaks: voltageSpectra.peaks },
        { signalLabel: 'Resistive-load current', peaks: currentSpectra.peaks },
      ],
      fftSettings: {
        f1Hz: f1,
        fftWindowCycles: cyclesReq,
        fftSampleRateHz: Number(effectiveFs.toFixed(1)),
        maxHarmonicOrder: maxOrderReq,
        tSimSec: tSimReq,
        windowFunction: windowFnReq,
        averagingMode: avgModeReq,
        averagingCount: avgCountReq,
        fftSize,
        effectiveSampleRateHz: Number(effectiveFs.toFixed(1)),
        freqResolutionHz: Number((f1 / cyclesReq).toFixed(3)),
        solverStepUs: Number(((tWinSpan / fftSize) * 1e6).toFixed(2)),
        tWinStartSec: 0,
        tWinEndSec: Number(tWinSpan.toFixed(4)),
        maxOrderEvaluated: maxOrderEff,
      },
      summary: {
        sourceLabel: `${genSrc.name} (${vRms.toFixed(1)} Vrms)`,
        loadLabel: `R=${rVal}Ω`,
        vPrimaryRms: Number(vTrueRms.toFixed(2)),
        vSecondaryRms: Number(vTrueRms.toFixed(2)),
        vFundRms: Number(vFundRms.toFixed(2)),
        iLoadRms: Number(iTrueRms.toFixed(3)),
        iLoadPk: Number(maxIPk.toFixed(3)),
        pLoadW: Number((vTrueRms * iTrueRms).toFixed(1)),
        thdPrimaryPct: Number(thdV.toFixed(2)),
        thdSecondaryPct: Number(thdV.toFixed(2)),
        thdCurrentPct: Number(thdI.toFixed(2)),
        h3Pct: finalSpectrum[2]?.vOutPct ?? 0,
        h5Pct: finalSpectrum[4]?.vOutPct ?? 0,
      },
    };
  }

  return {
    hasPowerStage: false,
    topologyKind: 'none',
    topologyLabel: 'No AC / Power Electronics stage found in active schematic',
    harmonicSpectrum: [],
    waveformPreview: [],
    fftSettings: {
      f1Hz: f1Req,
      fftWindowCycles: cyclesReq,
      fftSampleRateHz: fsFftReq,
      maxHarmonicOrder: maxOrderReq,
      tSimSec: tSimReq,
      windowFunction: windowFnReq,
      averagingMode: avgModeReq,
      averagingCount: avgCountReq,
      fftSize: 0,
      effectiveSampleRateHz: fsFftReq,
      freqResolutionHz: Number((f1Req / cyclesReq).toFixed(3)),
      solverStepUs: 1,
      tWinStartSec: 0,
      tWinEndSec: tSimReq,
      maxOrderEvaluated: 0,
    },
    summary: {
      sourceLabel: 'None',
      loadLabel: 'None',
      vPrimaryRms: 0,
      vSecondaryRms: 0,
      vFundRms: 0,
      iLoadRms: 0,
      iLoadPk: 0,
      pLoadW: 0,
      thdPrimaryPct: 0,
      thdSecondaryPct: 0,
      thdCurrentPct: 0,
      h3Pct: 0,
      h5Pct: 0,
    },
    note: 'Select the "Single-Phase PV Inverter (SPWM & Harmonics)" or "AC Rectifier, Filter & Scope Lab" example from the circuit selector on the left.',
  };
}

export type SpectrumPeakChannel = 'vOut' | 'vInv' | 'iLoad' | 'compare';

export type SpectrumPeakTier = 'primary' | 'secondary' | 'other';

export interface DetectedSpectrumPeak {
  rank: number;
  tier: SpectrumPeakTier;
  tierLabel: string;
  order: number;
  freqHz: number;
  freqLabel: string;
  magnitudePct: number;
  magnitudeRms: number;
  magnitudeDb: number;
  channel: 'vOut' | 'vInv' | 'iLoad';
}

export interface PrimarySecondaryPeaksSummary {
  primary: DetectedSpectrumPeak | null;
  secondary: DetectedSpectrumPeak | null;
  peaks: DetectedSpectrumPeak[];
}

export function formatFrequencyCompact(freqHz: number): string {
  if (!Number.isFinite(freqHz)) return '0 Hz';
  if (Math.abs(freqHz) >= 1000) {
    const khz = freqHz / 1000;
    const formatted = Number.isInteger(khz)
      ? khz.toFixed(0)
      : khz.toFixed(2).replace(/\.?0+$/, '');
    return `${formatted} kHz`;
  }
  return `${Number.isInteger(freqHz) ? freqHz.toFixed(0) : freqHz.toFixed(1)} Hz`;
}

/**
 * Pure DSP spectral peak detector for harmonic bar spectra.
 * Finds the top local amplitude maxima above the floor while enforcing
 * minimum harmonic-order spacing so chart peak markers remain legible,
 * and explicitly classifies the Primary (1st) and Secondary (2nd) peaks.
 */
export function detectSpectrumPeaks(
  spectrum: readonly HarmonicSpectrumPoint[],
  options?: {
    channel?: SpectrumPeakChannel;
    maxPeaks?: number;
    minPctThreshold?: number;
    minOrderSpacing?: number;
    dbFloor?: number;
  }
): DetectedSpectrumPeak[] {
  if (!spectrum || spectrum.length === 0) return [];

  const channelMode = options?.channel ?? 'vOut';
  const maxPeaks = Math.max(1, Math.min(12, Math.round(options?.maxPeaks ?? 5)));
  const minPctThreshold = Math.max(0, options?.minPctThreshold ?? 0.15);
  const minOrderSpacing = Math.max(1, Math.round(options?.minOrderSpacing ?? 2));
  const dbFloor = options?.dbFloor ?? -80;

  interface Candidate {
    order: number;
    freqHz: number;
    pct: number;
    rms: number;
    db: number;
    channel: 'vOut' | 'vInv' | 'iLoad';
  }

  const evalPoint = (pt: HarmonicSpectrumPoint): Candidate => {
    let ch: 'vOut' | 'vInv' | 'iLoad' = 'vOut';
    let pct = pt.vOutPct;
    let rms = pt.vOutRms;
    if (channelMode === 'vInv') {
      ch = 'vInv';
      pct = pt.vInvPct;
      rms = pt.vInvRms;
    } else if (channelMode === 'iLoad') {
      ch = 'iLoad';
      pct = pt.iLoadPct;
      rms = pt.iLoadRms;
    } else if (channelMode === 'compare') {
      if (pt.vInvPct >= pt.vOutPct) {
        ch = 'vInv';
        pct = pt.vInvPct;
        rms = pt.vInvRms;
      } else {
        ch = 'vOut';
        pct = pt.vOutPct;
        rms = pt.vOutRms;
      }
    }
    const db =
      pct > 0 && Number.isFinite(pct)
        ? Math.max(dbFloor, Number((20 * Math.log10(pct / 100)).toFixed(2)))
        : dbFloor;
    return {
      order: pt.order,
      freqHz: pt.freqHz,
      pct,
      rms,
      db,
      channel: ch,
    };
  };

  const evaluated = spectrum.map(evalPoint);
  const localMaxima: Candidate[] = [];

  for (let i = 0; i < evaluated.length; i++) {
    const cur = evaluated[i];
    if (cur.pct <= 0 && cur.rms <= 0) continue;

    const prev = i > 0 ? evaluated[i - 1] : null;
    const next = i + 1 < evaluated.length ? evaluated[i + 1] : null;
    const adjPrev = prev && cur.order - prev.order === 1 ? prev : null;
    const adjNext = next && next.order - cur.order === 1 ? next : null;

    const gePrev = !adjPrev || cur.pct >= adjPrev.pct;
    const geNext = !adjNext || cur.pct >= adjNext.pct;
    const strictlyAboveNeighbor =
      (!adjPrev && !adjNext) ||
      (adjPrev ? cur.pct > adjPrev.pct : false) ||
      (adjNext ? cur.pct > adjNext.pct : false);

    if (gePrev && geNext && strictlyAboveNeighbor) {
      localMaxima.push(cur);
    }
  }

  const sortCandidates = (list: Candidate[]) =>
    list.sort((a, b) => {
      if (b.pct !== a.pct) return b.pct - a.pct;
      if (b.rms !== a.rms) return b.rms - a.rms;
      return a.order - b.order;
    });

  const primaryPool = sortCandidates(localMaxima.filter((c) => c.pct >= minPctThreshold));
  const noiseFloorPool = sortCandidates(
    localMaxima.filter((c) => c.pct >= 0.005 || c.rms > 1e-3)
  );

  const selected: Candidate[] = [];
  const trySelectFrom = (pool: Candidate[], limit: number) => {
    for (const cand of pool) {
      if (selected.length >= limit) break;
      if (selected.some((s) => s.order === cand.order)) continue;
      const tooClose = selected.some((s) => Math.abs(s.order - cand.order) < minOrderSpacing);
      if (!tooClose) {
        selected.push(cand);
      }
    }
  };

  if (primaryPool.length > 0) {
    trySelectFrom(primaryPool, maxPeaks);
  }
  // Guarantee at least primary & secondary frequency peaks when low-distortion
  // filtered circuits keep secondary harmonics below minPctThreshold (above noise floor).
  const minTargetCount = Math.min(2, maxPeaks);
  if (selected.length < minTargetCount) {
    trySelectFrom(noiseFloorPool, minTargetCount);
  }

  return selected.map((c, idx) => {
    const rank = idx + 1;
    const tier: SpectrumPeakTier =
      rank === 1 ? 'primary' : rank === 2 ? 'secondary' : 'other';
    const tierLabel =
      tier === 'primary' ? 'Primary' : tier === 'secondary' ? 'Secondary' : `P${rank}`;
    return {
      rank,
      tier,
      tierLabel,
      order: c.order,
      freqHz: c.freqHz,
      freqLabel: formatFrequencyCompact(c.freqHz),
      magnitudePct: c.pct,
      magnitudeRms: c.rms,
      magnitudeDb: c.db,
      channel: c.channel,
    };
  });
}

/**
 * Convenience extractor returning the Primary (1st) and Secondary (2nd)
 * frequency peaks alongside the full ranked peak list.
 */
export function extractPrimaryAndSecondaryPeaks(
  spectrum: readonly HarmonicSpectrumPoint[],
  options?: {
    channel?: SpectrumPeakChannel;
    maxPeaks?: number;
    minPctThreshold?: number;
    minOrderSpacing?: number;
    dbFloor?: number;
  }
): PrimarySecondaryPeaksSummary {
  const peaks = detectSpectrumPeaks(spectrum, options);
  return {
    primary: peaks[0] ?? null,
    secondary: peaks[1] ?? null,
    peaks,
  };
}

export interface FundamentalHarmonicMarker {
  order: number;
  harmonicLabel: string;
  freqHz: number;
  freqLabel: string;
  magnitudePct: number;
  magnitudeRms: number;
  magnitudeDb: number;
  channel: 'vOut' | 'vInv' | 'iLoad';
}

/**
 * Extracts markers for the fundamental frequency (f1, order 1) and its first N harmonics
 * (default 3 harmonics: 2f1, 3f1, 4f1 -> orders 2, 3, 4) from a harmonic spectrum slice.
 */
export function extractFundamentalHarmonicMarkers(
  spectrum: readonly HarmonicSpectrumPoint[],
  options?: {
    channel?: SpectrumPeakChannel;
    harmonicCount?: number;
    dbFloor?: number;
  }
): FundamentalHarmonicMarker[] {
  if (!spectrum || spectrum.length === 0) return [];

  const channelMode = options?.channel ?? 'vOut';
  const harmonicCount = Math.max(0, Math.min(10, Math.round(options?.harmonicCount ?? 3)));
  const maxOrder = 1 + harmonicCount;
  const dbFloor = options?.dbFloor ?? -80;

  const byOrder = new Map<number, HarmonicSpectrumPoint>();
  for (const pt of spectrum) {
    if (pt.order >= 1 && pt.order <= maxOrder) {
      byOrder.set(pt.order, pt);
    }
  }

  const markers: FundamentalHarmonicMarker[] = [];
  for (let order = 1; order <= maxOrder; order++) {
    const pt = byOrder.get(order);
    if (!pt) continue;

    let ch: 'vOut' | 'vInv' | 'iLoad' = 'vOut';
    let pct = pt.vOutPct;
    let rms = pt.vOutRms;
    if (channelMode === 'vInv') {
      ch = 'vInv';
      pct = pt.vInvPct;
      rms = pt.vInvRms;
    } else if (channelMode === 'iLoad') {
      ch = 'iLoad';
      pct = pt.iLoadPct;
      rms = pt.iLoadRms;
    } else if (channelMode === 'compare') {
      if (pt.vInvPct >= pt.vOutPct) {
        ch = 'vInv';
        pct = pt.vInvPct;
        rms = pt.vInvRms;
      } else {
        ch = 'vOut';
        pct = pt.vOutPct;
        rms = pt.vOutRms;
      }
    }

    const db =
      pct > 0 && Number.isFinite(pct)
        ? Math.max(dbFloor, Number((20 * Math.log10(pct / 100)).toFixed(2)))
        : dbFloor;

    markers.push({
      order,
      harmonicLabel: order === 1 ? 'f1' : `${order}f1`,
      freqHz: pt.freqHz,
      freqLabel: formatFrequencyCompact(pt.freqHz),
      magnitudePct: pct,
      magnitudeRms: rms,
      magnitudeDb: db,
      channel: ch,
    });
  }

  return markers;
}

export type HarmonicMultipleHighlightMode =
  | 'off'
  | 'odd'
  | 'even'
  | 'triplen'
  | 'first10'
  | 'custom';

export interface HighlightedHarmonicMultiple {
  order: number;
  multipleLabel: string;
  harmonicLabel: string;
  freqHz: number;
  freqLabel: string;
  magnitudePct: number;
  magnitudeRms: number;
  magnitudeDb: number;
  channel: 'vOut' | 'vInv' | 'iLoad';
  /** Percentage of total harmonic distortion energy (sum_{h>=2} X_h^2) contributed by this k·f1 multiple */
  distortionSharePct: number;
  /** True when this harmonic multiple exceeds individual distortion threshold (>1% for H3, >3% for other odd harmonics) */
  exceedsLimit: boolean;
}

export interface HighlightedHarmonicMultiplesSummary {
  mode: HarmonicMultipleHighlightMode;
  orders: number[];
  items: HighlightedHarmonicMultiple[];
  fundamentalHz: number;
  fundamentalRms: number;
  unit: 'V' | 'A';
  groupHarmonicRms: number;
  /** Partial THD-F (%) contributed specifically by the highlighted integer multiples (k >= 2) */
  groupThdPct: number;
  /** Total spectrum THD-F (%) across all harmonics (h >= 2) */
  totalHarmonicThdPct: number;
  /** Share of total harmonic distortion power explained by the highlighted integer multiples (0..100%) */
  groupShareOfTotalThdPct: number;
}

/**
 * Parses a user-supplied integer multiples specification string (e.g. "3, 5, 7, 9", "2-6, 9", "3f1, 5f1, H7")
 * into a sorted, deduplicated array of integer harmonic orders k >= 1.
 */
export function parseHarmonicMultiplesSpec(
  spec: string,
  maxOrder = 250
): number[] {
  if (!spec || typeof spec !== 'string') return [];
  const limit = Math.max(1, Math.min(500, Math.round(maxOrder)));
  const selected = new Set<number>();

  const tokens = spec
    .split(/[,;\s]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  for (const token of tokens) {
    const cleaned = token
      .replace(/^(?:h|order)/i, '')
      .replace(/(?:×|\*)?f_?1$/i, '')
      .trim();
    if (!cleaned) continue;

    const rangeMatch = cleaned.match(/^(\d+)\s*[-–:]\s*(\d+)$/);
    if (rangeMatch) {
      const a = Number.parseInt(rangeMatch[1], 10);
      const b = Number.parseInt(rangeMatch[2], 10);
      if (Number.isFinite(a) && Number.isFinite(b)) {
        const lo = Math.max(1, Math.min(a, b));
        const hi = Math.min(limit, Math.max(a, b));
        for (let k = lo; k <= hi; k++) {
          selected.add(k);
        }
      }
      continue;
    }

    const num = Number.parseInt(cleaned, 10);
    if (Number.isFinite(num) && num >= 1 && num <= limit) {
      selected.add(num);
    }
  }

  return Array.from(selected).sort((a, b) => a - b);
}

/**
 * Resolves the target integer multiples (k · f1) for a given highlight preset or custom specification.
 */
export function resolveHarmonicMultipleOrders(
  mode: HarmonicMultipleHighlightMode,
  customSpec = '3, 5, 7, 9, 11',
  maxOrder = 50
): number[] {
  const limit = Math.max(1, Math.min(500, Math.round(maxOrder)));
  if (mode === 'off') return [];
  if (mode === 'odd') {
    const orders: number[] = [];
    for (let k = 3; k <= Math.min(limit, 15); k += 2) {
      orders.push(k);
    }
    return orders;
  }
  if (mode === 'even') {
    const orders: number[] = [];
    for (let k = 2; k <= Math.min(limit, 12); k += 2) {
      orders.push(k);
    }
    return orders;
  }
  if (mode === 'triplen') {
    const orders: number[] = [];
    for (let k = 3; k <= Math.min(limit, 21); k += 3) {
      orders.push(k);
    }
    return orders;
  }
  if (mode === 'first10') {
    const orders: number[] = [];
    for (let k = 2; k <= Math.min(limit, 10); k++) {
      orders.push(k);
    }
    return orders;
  }
  const parsed = parseHarmonicMultiplesSpec(customSpec, limit);
  return parsed.length > 0 ? parsed : [3, 5, 7].filter((k) => k <= limit);
}

/**
 * Pure DSP extractor for highlighting specific integer multiples (k · f1) of the fundamental frequency
 * on the FFT spectrum graph and quantifying each multiple's harmonic distortion level and contribution to THD.
 */
export function extractHighlightedHarmonicMultiples(
  spectrum: readonly HarmonicSpectrumPoint[],
  options?: {
    channel?: SpectrumPeakChannel;
    mode?: HarmonicMultipleHighlightMode;
    customSpec?: string;
    orders?: readonly number[];
    maxOrder?: number;
    dbFloor?: number;
  }
): HighlightedHarmonicMultiplesSummary {
  const channelMode = options?.channel ?? 'vOut';
  const mode: HarmonicMultipleHighlightMode = options?.mode ?? 'odd';
  const dbFloor = options?.dbFloor ?? -80;
  const unit: 'V' | 'A' = channelMode === 'iLoad' ? 'A' : 'V';

  if (!spectrum || spectrum.length === 0 || mode === 'off') {
    return {
      mode,
      orders: [],
      items: [],
      fundamentalHz: 0,
      fundamentalRms: 0,
      unit,
      groupHarmonicRms: 0,
      groupThdPct: 0,
      totalHarmonicThdPct: 0,
      groupShareOfTotalThdPct: 0,
    };
  }

  let maxSpectrumOrder = 1;
  const byOrder = new Map<number, HarmonicSpectrumPoint>();
  for (const pt of spectrum) {
    byOrder.set(pt.order, pt);
    if (pt.order > maxSpectrumOrder) maxSpectrumOrder = pt.order;
  }

  const effectiveMaxOrder = Math.min(
    maxSpectrumOrder,
    options?.maxOrder ?? maxSpectrumOrder
  );

  const targetOrders =
    options?.orders && options.orders.length > 0
      ? Array.from(
          new Set(
            options.orders
              .map((k) => Math.round(k))
              .filter((k) => k >= 1 && k <= effectiveMaxOrder)
          )
        ).sort((a, b) => a - b)
      : resolveHarmonicMultipleOrders(
          mode,
          options?.customSpec ?? '3, 5, 7, 9, 11',
          effectiveMaxOrder
        );

  const getPointMetrics = (
    pt: HarmonicSpectrumPoint
  ): { ch: 'vOut' | 'vInv' | 'iLoad'; pct: number; rms: number } => {
    if (channelMode === 'vInv') {
      return { ch: 'vInv', pct: pt.vInvPct, rms: pt.vInvRms };
    }
    if (channelMode === 'iLoad') {
      return { ch: 'iLoad', pct: pt.iLoadPct, rms: pt.iLoadRms };
    }
    if (channelMode === 'compare') {
      if (pt.vInvPct >= pt.vOutPct) {
        return { ch: 'vInv', pct: pt.vInvPct, rms: pt.vInvRms };
      }
      return { ch: 'vOut', pct: pt.vOutPct, rms: pt.vOutRms };
    }
    return { ch: 'vOut', pct: pt.vOutPct, rms: pt.vOutRms };
  };

  const h1 = byOrder.get(1) ?? spectrum[0];
  const fundamentalHz = h1 ? h1.freqHz / Math.max(1, h1.order) : 50;
  const h1Metrics = h1 ? getPointMetrics(h1) : { ch: 'vOut' as const, pct: 100, rms: 0 };
  const fundamentalRms = h1?.order === 1 ? h1Metrics.rms : 0;

  let totalHarmSq = 0;
  for (const pt of spectrum) {
    if (pt.order < 2) continue;
    const { rms } = getPointMetrics(pt);
    totalHarmSq += rms * rms;
  }

  let groupHarmSq = 0;
  const rawItems: Array<Omit<HighlightedHarmonicMultiple, 'distortionSharePct'>> = [];

  for (const order of targetOrders) {
    const pt = byOrder.get(order);
    if (!pt) continue;
    const { ch, pct, rms } = getPointMetrics(pt);
    if (order >= 2) {
      groupHarmSq += rms * rms;
    }
    const db =
      pct > 0 && Number.isFinite(pct)
        ? Math.max(dbFloor, Number((20 * Math.log10(pct / 100)).toFixed(2)))
        : dbFloor;
    const individualLimitPct = order === 3 ? 1.0 : 3.0;
    const exceedsLimit = order >= 2 && pct > individualLimitPct;

    rawItems.push({
      order,
      multipleLabel: `${order}×f1`,
      harmonicLabel: order === 1 ? 'f1' : `${order}f1`,
      freqHz: pt.freqHz,
      freqLabel: formatFrequencyCompact(pt.freqHz),
      magnitudePct: pct,
      magnitudeRms: rms,
      magnitudeDb: db,
      channel: ch,
      exceedsLimit,
    });
  }

  const items: HighlightedHarmonicMultiple[] = rawItems.map((item) => {
    const sharePct =
      item.order >= 2 && totalHarmSq > 1e-12
        ? Number((((item.magnitudeRms * item.magnitudeRms) / totalHarmSq) * 100).toFixed(1))
        : 0;
    return {
      ...item,
      distortionSharePct: sharePct,
    };
  });

  const groupHarmonicRms = Math.sqrt(groupHarmSq);
  const totalHarmonicRms = Math.sqrt(totalHarmSq);
  const groupThdPct =
    fundamentalRms > 1e-9
      ? Number(((groupHarmonicRms / fundamentalRms) * 100).toFixed(2))
      : 0;
  const totalHarmonicThdPct =
    fundamentalRms > 1e-9
      ? Number(((totalHarmonicRms / fundamentalRms) * 100).toFixed(2))
      : 0;
  const groupShareOfTotalThdPct =
    totalHarmSq > 1e-12
      ? Number(Math.min(100, (groupHarmSq / totalHarmSq) * 100).toFixed(1))
      : 0;

  return {
    mode,
    orders: items.map((i) => i.order),
    items,
    fundamentalHz: Number(fundamentalHz.toFixed(2)),
    fundamentalRms: Number(fundamentalRms.toFixed(unit === 'A' ? 4 : 3)),
    unit,
    groupHarmonicRms: Number(groupHarmonicRms.toFixed(unit === 'A' ? 4 : 3)),
    groupThdPct,
    totalHarmonicThdPct,
    groupShareOfTotalThdPct,
  };
}

export interface ThdChannelSummaryRow {
  channel: 'vOut' | 'vInv' | 'iLoad';
  label: string;
  unit: 'V' | 'A';
  isComplianceTarget: boolean;
  fundamentalHz: number;
  fundamentalRms: number;
  harmonicRms: number;
  totalSpectralRms: number;
  thdFPct: number;
  thdRPct: number;
  thd50Pct: number;
  distortionFactor: number;
  dominantOrder: number | null;
  dominantFreqHz: number | null;
  dominantFreqLabel: string;
  dominantPct: number;
  harmonicCount: number;
  maxOrderEvaluated: number;
}

export interface SpectrumThdSummary {
  fundamentalHz: number;
  harmonicCount: number;
  maxOrderEvaluated: number;
  rows: ThdChannelSummaryRow[];
}

/**
 * Pure DSP Total Harmonic Distortion (THD) calculator from detected fundamental (H1)
 * and harmonic components (H2..Hmax) across voltage and load-current channels.
 *
 * Uses exact IEEE 519 / IEC 61000-4-7 definitions:
 * - THD-F (%) = sqrt(sum_{h=2..N} X_h^2) / X_1 * 100
 * - THD-R (%) = sqrt(sum_{h=2..N} X_h^2) / sqrt(X_1^2 + sum_{h=2..N} X_h^2) * 100
 * - Distortion Factor (DF) = 1 / sqrt(1 + (THD-F / 100)^2)
 */
export function computeSpectrumThdSummary(
  spectrum: readonly HarmonicSpectrumPoint[],
  topologyKind: CircuitPowerHarmonicReport['topologyKind'] = 'pv_inverter'
): SpectrumThdSummary {
  if (!spectrum || spectrum.length === 0) {
    return {
      fundamentalHz: 0,
      harmonicCount: 0,
      maxOrderEvaluated: 0,
      rows: [],
    };
  }

  const h1 = spectrum.find((pt) => pt.order === 1) ?? spectrum[0];
  const fundamentalHz = h1.freqHz;
  let harmonicCount = 0;
  let maxOrderEvaluated = h1.order;
  for (const pt of spectrum) {
    if (pt.order >= 2) harmonicCount++;
    if (pt.order > maxOrderEvaluated) maxOrderEvaluated = pt.order;
  }

  const channelDefs: Array<{
    channel: 'vOut' | 'vInv' | 'iLoad';
    label: string;
    unit: 'V' | 'A';
    isComplianceTarget: boolean;
    getRms: (pt: HarmonicSpectrumPoint) => number;
  }> = [
    {
      channel: 'vOut',
      label:
        topologyKind === 'diode_rectifier'
          ? 'DC Output Voltage (Vdc)'
          : topologyKind === 'ac_converter'
            ? 'Output Voltage (Vo)'
            : topologyKind === 'three_phase'
              ? 'Line-to-Line Voltage (VLL)'
              : 'Post-Filter Output (Vo)',
      unit: 'V',
      isComplianceTarget: topologyKind === 'pv_inverter',
      getRms: (pt) => pt.vOutRms,
    },
    {
      channel: 'vInv',
      label:
        topologyKind === 'diode_rectifier'
          ? 'AC Input Voltage (Vin)'
          : topologyKind === 'ac_converter'
            ? 'Source Voltage (Vs)'
            : topologyKind === 'three_phase'
              ? 'Phase-to-Neutral Voltage (VLN)'
              : 'Pre-Filter Bridge (Vinv)',
      unit: 'V',
      isComplianceTarget: false,
      getRms: (pt) => pt.vInvRms,
    },
    {
      channel: 'iLoad',
      label:
        topologyKind === 'diode_rectifier'
          ? 'AC Line Current (Iac)'
          : topologyKind === 'three_phase'
            ? 'Phase Current (Iphase)'
            : 'Load Current (Iload)',
      unit: 'A',
      isComplianceTarget: topologyKind === 'diode_rectifier',
      getRms: (pt) => pt.iLoadRms,
    },
  ];

  const rows: ThdChannelSummaryRow[] = channelDefs.map((def) => {
    const fundRms = Math.max(0, def.getRms(h1));
    let sumHarmSq = 0;
    let sumHarm50Sq = 0;
    let dominantOrder: number | null = null;
    let dominantFreqHz: number | null = null;
    let dominantRms = -1;

    for (const pt of spectrum) {
      if (pt.order < 2) continue;
      const rms = Math.max(0, def.getRms(pt));
      const sq = rms * rms;
      sumHarmSq += sq;
      if (pt.order <= 50) {
        sumHarm50Sq += sq;
      }
      if (rms > dominantRms && rms > 1e-9) {
        dominantRms = rms;
        dominantOrder = pt.order;
        dominantFreqHz = pt.freqHz;
      }
    }

    const harmonicRms = Math.sqrt(sumHarmSq);
    const totalSpectralRms = Math.hypot(fundRms, harmonicRms);
    const thdFPct = fundRms > 1e-9 ? (harmonicRms / fundRms) * 100 : 0;
    const thdRPct = totalSpectralRms > 1e-9 ? (harmonicRms / totalSpectralRms) * 100 : 0;
    const thd50Pct = fundRms > 1e-9 ? (Math.sqrt(sumHarm50Sq) / fundRms) * 100 : 0;
    const distortionFactor =
      fundRms > 1e-9 ? 1 / Math.sqrt(1 + (thdFPct / 100) * (thdFPct / 100)) : 0;
    const dominantPct =
      fundRms > 1e-9 && dominantRms > 0 ? (dominantRms / fundRms) * 100 : 0;

    return {
      channel: def.channel,
      label: def.label,
      unit: def.unit,
      isComplianceTarget: def.isComplianceTarget,
      fundamentalHz,
      fundamentalRms: Number(fundRms.toFixed(def.unit === 'A' ? 4 : 3)),
      harmonicRms: Number(harmonicRms.toFixed(def.unit === 'A' ? 4 : 3)),
      totalSpectralRms: Number(totalSpectralRms.toFixed(def.unit === 'A' ? 4 : 3)),
      thdFPct: Number(thdFPct.toFixed(2)),
      thdRPct: Number(thdRPct.toFixed(2)),
      thd50Pct: Number(thd50Pct.toFixed(2)),
      distortionFactor: Number(distortionFactor.toFixed(4)),
      dominantOrder,
      dominantFreqHz,
      dominantFreqLabel:
        dominantFreqHz !== null ? formatFrequencyCompact(dominantFreqHz) : '—',
      dominantPct: Number(dominantPct.toFixed(2)),
      harmonicCount,
      maxOrderEvaluated,
    };
  });

  return {
    fundamentalHz,
    harmonicCount,
    maxOrderEvaluated,
    rows,
  };
}

export interface PeakBasedThdResult {
  peakCount: number;
  primaryPeak: DetectedSpectrumPeak | null;
  harmonicPeaks: DetectedSpectrumPeak[];
  fundamentalRms: number;
  harmonicPeaksRms: number;
  thdPct: number;
  thdRPct: number;
  unit: 'V' | 'A';
  usingTrueFundamentalRef: boolean;
}

/**
 * Pure DSP Total Harmonic Distortion (THD) calculator driven strictly by
 * the automatically identified spectral frequency peaks.
 *
 * When the fundamental peak (H1, order === 1) is present, uses it as the
 * primary reference and sums all remaining identified harmonic peaks in quadrature.
 * If H1 is excluded from the visible spectrum (e.g. "Hide H1" or carrier-band zoom)
 * and `fundamentalRmsOverride` is provided, sums all identified distortion peaks
 * against the true H1 RMS reference.
 */
export function computePeakBasedThd(
  peaks: readonly DetectedSpectrumPeak[],
  options?: {
    fundamentalRmsOverride?: number;
  }
): PeakBasedThdResult {
  if (!peaks || peaks.length === 0) {
    return {
      peakCount: 0,
      primaryPeak: null,
      harmonicPeaks: [],
      fundamentalRms: 0,
      harmonicPeaksRms: 0,
      thdPct: 0,
      thdRPct: 0,
      unit: 'V',
      usingTrueFundamentalRef: false,
    };
  }

  const sorted = [...peaks].sort((a, b) => a.rank - b.rank || a.order - b.order);
  const firstPeak = sorted[0];
  const fundOverride = options?.fundamentalRmsOverride;
  const usingTrueFundamentalRef =
    firstPeak.order > 1 &&
    typeof fundOverride === 'number' &&
    Number.isFinite(fundOverride) &&
    fundOverride > 1e-9;

  const primaryPeak = usingTrueFundamentalRef ? null : firstPeak;
  const harmonicPeaks = usingTrueFundamentalRef ? sorted : sorted.slice(1);
  const fundamentalRms = usingTrueFundamentalRef
    ? (fundOverride as number)
    : Math.max(0, firstPeak.magnitudeRms);

  let sumHarmSq = 0;
  for (const pk of harmonicPeaks) {
    const r = Math.max(0, pk.magnitudeRms);
    sumHarmSq += r * r;
  }

  const harmonicPeaksRms = Math.sqrt(sumHarmSq);
  const totalRms = Math.hypot(fundamentalRms, harmonicPeaksRms);
  const thdPct = fundamentalRms > 1e-9 ? (harmonicPeaksRms / fundamentalRms) * 100 : 0;
  const thdRPct = totalRms > 1e-9 ? (harmonicPeaksRms / totalRms) * 100 : 0;
  const unit: 'V' | 'A' = firstPeak.channel === 'iLoad' ? 'A' : 'V';

  return {
    peakCount: sorted.length,
    primaryPeak,
    harmonicPeaks,
    fundamentalRms,
    harmonicPeaksRms,
    thdPct,
    thdRPct,
    unit,
    usingTrueFundamentalRef,
  };
}

export interface PowerFftCsvOptions {
  circuitLabel?: string;
  spectrum?: readonly HarmonicSpectrumPoint[];
  scopeLabel?: string;
  dbFloor?: number;
}

function formatSpectralDbCsv(pct: number, dbFloor: number): string {
  if (!Number.isFinite(pct) || pct <= 0) return dbFloor.toFixed(2);
  const db = Math.max(dbFloor, 20 * Math.log10(pct / 100));
  return db.toFixed(2);
}

function sanitizeFilenameToken(raw: string): string {
  return (
    raw
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'circuit'
  );
}

export function buildPowerFftCsvFilename(
  circuitId: string,
  report: Pick<CircuitPowerHarmonicReport, 'fftSettings'>,
  suffix?: string
): string {
  const safeId = sanitizeFilenameToken(circuitId);
  const winId = sanitizeFilenameToken(report.fftSettings.windowFunction);
  const extra = suffix ? `-${sanitizeFilenameToken(suffix)}` : '';
  return `fft-spectrum-${safeId}-${Math.round(report.fftSettings.f1Hz)}hz-${report.fftSettings.fftWindowCycles}cyc-${winId}${extra}.csv`;
}

/**
 * Serializes Power FFT spectral analysis data into a standards-compliant CSV
 * (with `#` comment headers compatible with pandas / MATLAB / Excel) containing
 * harmonic orders, frequencies (Hz), and magnitudes in RMS, % of fundamental, and dBc.
 */
export function buildPowerFftCsv(
  report: CircuitPowerHarmonicReport,
  options?: PowerFftCsvOptions
): string {
  const rows = options?.spectrum ?? report.harmonicSpectrum;
  const dbFloor = options?.dbFloor ?? -80;
  const winMeta = getFftWindowMetadata(report.fftSettings.windowFunction);
  const thdSummary = computeSpectrumThdSummary(report.harmonicSpectrum, report.topologyKind);
  const outThd = thdSummary.rows.find((r) => r.channel === 'vOut')?.thdFPct ?? 0;
  const invThd = thdSummary.rows.find((r) => r.channel === 'vInv')?.thdFPct ?? 0;
  const curThd = thdSummary.rows.find((r) => r.channel === 'iLoad')?.thdFPct ?? 0;

  const lines: string[] = [
    '# MechaSim Power Electronics & FFT Spectral Export',
    `# Circuit: ${(options?.circuitLabel ?? 'Active Circuit').replace(/[\r\n]+/g, ' ')}`,
    `# Topology: ${report.topologyLabel.replace(/[\r\n]+/g, ' ')}`,
    `# Scope: ${options?.scopeLabel ?? `Full Spectrum (H1-H${report.fftSettings.maxOrderEvaluated})`} (${rows.length} bins)`,
    `# f1_Hz=${report.fftSettings.f1Hz}, Cycles=${report.fftSettings.fftWindowCycles}, WindowFn=${winMeta.label}, fs_fft_Hz=${report.fftSettings.effectiveSampleRateHz}, FFT_Size=${report.fftSettings.fftSize}, df_Hz=${report.fftSettings.freqResolutionHz}, Window=[${report.fftSettings.tWinStartSec}s..${report.fftSettings.tWinEndSec}s], SolverStep_us=${report.fftSettings.solverStepUs}`,
    `# THD_F_VOut_Pct=${outThd.toFixed(2)}, THD_F_VPreFilter_Pct=${invThd.toFixed(2)}, THD_F_ILoad_Pct=${curThd.toFixed(2)}`,
    'Order,Freq_Hz,V_PreFilter_Vrms,V_PreFilter_Pct,V_PreFilter_dBc,V_Out_Vrms,V_Out_Pct,V_Out_dBc,I_Load_Arms,I_Load_Pct,I_Load_dBc',
  ];

  for (const r of rows) {
    lines.push(
      [
        r.order,
        r.freqHz,
        r.vInvRms,
        r.vInvPct,
        formatSpectralDbCsv(r.vInvPct, dbFloor),
        r.vOutRms,
        r.vOutPct,
        formatSpectralDbCsv(r.vOutPct, dbFloor),
        r.iLoadRms,
        r.iLoadPct,
        formatSpectralDbCsv(r.iLoadPct, dbFloor),
      ].join(',')
    );
  }

  return lines.join('\n');
}

export type SpectrogramDisplayMode = 'heatmap' | 'waterfall';
export type SpectrogramTransientProfile =
  | 'startup_inrush'
  | 'harmonic_burst'
  | 'load_step_sag'
  | 'raw_stft';

export interface SpectrogramFrame {
  frameIndex: number;
  tCenterMs: number;
  tStartMs: number;
  tEndMs: number;
  fundamentalRms: number;
  harmonicRms: number;
  frameThdPct: number;
  peakOrder: number;
  peakFreqHz: number;
  peakRms: number;
  peakPct: number;
  peakDb: number;
  magnitudesRms: number[];
  magnitudesPct: number[];
  magnitudesDb: number[];
}

export interface SpectrogramTransientEvent {
  frameIndex: number;
  tCenterMs: number;
  tMs: number;
  order: number;
  freqHz: number;
  freqLabel: string;
  magnitudeRms: number;
  magnitudePct: number;
  peakPct: number;
  magnitudeDb: number;
  frameThdPct: number;
  burstRatio: number;
  label: string;
  description: string;
}

export interface PowerSpectrogramResult {
  channel: 'vOut' | 'vInv' | 'iLoad';
  unit: 'V' | 'A';
  windowFunction: FftWindowFunction;
  transientProfile: SpectrogramTransientProfile;
  f1Hz: number;
  windowCycles: number;
  windowDurationMs: number;
  hopDurationMs: number;
  totalDurationMs: number;
  orders: number[];
  frequenciesHz: number[];
  frames: SpectrogramFrame[];
  referenceFundRms: number;
  maxMagnitudeRms: number;
  maxMagnitudePct: number;
  minDb: number;
  maxDb: number;
  transientEvent: SpectrogramTransientEvent | null;
}

/**
 * Pure Short-Time Fourier Transform (STFT) Spectrogram & Waterfall generator.
 * Evaluates sliding windowed DFT slices across the simulation time-series buffer
 * to visualize spectral frequency evolution and transient harmonic phenomena over time.
 */
export function computePowerSpectrogram(
  source: CircuitPowerHarmonicReport | SpectrogramTimeSeriesBuffer,
  options?: {
    channel?: SpectrumPeakChannel;
    windowFunction?: FftWindowFunction;
    windowCycles?: number;
    transientProfile?: SpectrogramTransientProfile;
    maxHarmonicOrder?: number;
    frameCount?: number;
    excludeFundamental?: boolean;
    dbFloor?: number;
  }
): PowerSpectrogramResult {
  const isReport = 'harmonicSpectrum' in source;
  const channelReq = options?.channel ?? 'vOut';
  const channel: 'vOut' | 'vInv' | 'iLoad' =
    channelReq === 'vInv' ? 'vInv' : channelReq === 'iLoad' ? 'iLoad' : 'vOut';
  const unit: 'V' | 'A' = channel === 'iLoad' ? 'A' : 'V';
  const windowFn = normalizeFftWindowFunction(
    options?.windowFunction ?? (isReport ? source.fftSettings.windowFunction : 'hanning')
  );
  const transientProfile: SpectrogramTransientProfile =
    options?.transientProfile ?? (isReport ? 'startup_inrush' : 'raw_stft');
  const excludeFundamental = Boolean(options?.excludeFundamental);
  const dbFloor = options?.dbFloor ?? -80;

  let buffer: SpectrogramTimeSeriesBuffer | undefined = isReport
    ? source.stftTimeSeries
    : source;

  // Synthesize a coherent STFT buffer from harmonicSpectrum if a report lacks stftTimeSeries
  if (!buffer && isReport && source.harmonicSpectrum.length > 0) {
    const f1 = Math.max(1, source.fftSettings.f1Hz || 50);
    const tEnd = Math.max(0.1, source.fftSettings.tSimSec || 0.3);
    const spc = 128;
    const total = Math.max(256, Math.round(tEnd * f1 * spc));
    const vInv = new Float64Array(total);
    const vOut = new Float64Array(total);
    const iLoad = new Float64Array(total);
    const topBins = source.harmonicSpectrum.slice(0, 35);
    for (let i = 0; i < total; i++) {
      const t = (i / total) * tEnd;
      let sInv = 0;
      let sOut = 0;
      let sCur = 0;
      for (const b of topBins) {
        const ph = 2 * Math.PI * b.freqHz * t;
        const sinV = Math.SQRT2 * Math.sin(ph);
        sInv += b.vInvRms * sinV;
        sOut += b.vOutRms * sinV;
        sCur += b.iLoadRms * sinV;
      }
      vInv[i] = sInv;
      vOut[i] = sOut;
      iLoad[i] = sCur;
    }
    buffer = {
      tStartSec: 0,
      tEndSec: tEnd,
      sampleRateHz: total / tEnd,
      f1Hz: f1,
      samplesPerCycle: spc,
      vInv,
      vOut,
      iLoad,
    };
  }

  if (!buffer || buffer.vOut.length < 32) {
    return {
      channel,
      unit,
      windowFunction: windowFn,
      transientProfile,
      f1Hz: isReport ? source.fftSettings.f1Hz : 50,
      windowCycles: 2,
      windowDurationMs: 40,
      hopDurationMs: 10,
      totalDurationMs: 300,
      orders: [],
      frequenciesHz: [],
      frames: [],
      referenceFundRms: 0,
      maxMagnitudeRms: 0,
      maxMagnitudePct: 0,
      minDb: dbFloor,
      maxDb: 0,
      transientEvent: null,
    };
  }

  const rawSource =
    channel === 'vInv' ? buffer.vInv : channel === 'iLoad' ? buffer.iLoad : buffer.vOut;
  const rawSignal =
    rawSource instanceof Float64Array ? rawSource : Float64Array.from(rawSource);
  const nTotal = rawSignal.length;
  const f1Hz = Math.max(1, buffer.f1Hz);
  const tStartSec = Number.isFinite(buffer.tStartSec) ? Number(buffer.tStartSec) : 0;
  const fallbackSpanSec = Number.isFinite(buffer.totalDurationSec)
    ? Number(buffer.totalDurationSec)
    : nTotal / Math.max(1, buffer.sampleRateHz || f1Hz * 128);
  const tEndSec = Math.max(
    tStartSec + 1e-3,
    Number.isFinite(buffer.tEndSec) ? Number(buffer.tEndSec) : tStartSec + fallbackSpanSec
  );
  const tSpanSec = tEndSec - tStartSec;
  const spc = Math.max(16, Math.round(buffer.samplesPerCycle || 128));

  // Choose power-of-two STFT window length (2 cycles = 256 samples when possible, else 1 cycle = 128)
  const reqWinCycles = options?.windowCycles ? Math.max(1, Math.min(4, Math.round(options.windowCycles))) : 2;
  const windowCycles = nTotal >= spc * (reqWinCycles + 1) ? reqWinCycles : 1;
  const winLen = Math.min(nTotal, spc * windowCycles);

  // Estimate baseline peak amplitude for realistic transient profile injection
  let sumSq = 0;
  for (let i = Math.floor(nTotal * 0.5); i < nTotal; i++) {
    sumSq += rawSignal[i] * rawSignal[i];
  }
  const steadyRmsEst = Math.sqrt(sumSq / Math.max(1, nTotal - Math.floor(nTotal * 0.5)));
  const ampRef = Math.max(1e-3, steadyRmsEst * Math.SQRT2);

  // Prepare time-domain signal with optional transient phenomenon profile
  const signal = new Float64Array(nTotal);
  for (let i = 0; i < nTotal; i++) {
    const u = i / Math.max(1, nTotal - 1); // normalized time 0..1
    const t = tStartSec + u * tSpanSec;
    const base = rawSignal[i];

    if (transientProfile === 'startup_inrush') {
      // Cold-start energization ramp + decaying 3rd/5th harmonic inrush + 19th-harmonic LC tank ring
      const startupEnv = Math.exp(-u / 0.14);
      const ringEnv = Math.exp(-u / 0.11) * Math.sin(Math.PI * Math.min(1, u / 0.22));
      const inrushHarmonics =
        ampRef *
        (0.085 * startupEnv * Math.sin(2 * Math.PI * 3 * f1Hz * t + 0.4) +
          0.055 * startupEnv * Math.sin(2 * Math.PI * 5 * f1Hz * t + 0.9) +
          0.075 * ringEnv * Math.sin(2 * Math.PI * 19 * f1Hz * t));
      const softRamp = 1 - 0.18 * Math.exp(-u / 0.05);
      signal[i] = base * softRamp + inrushHarmonics;
    } else if (transientProfile === 'harmonic_burst') {
      // Mid-run Gaussian-envelope non-linear 3rd/5th/7th harmonic distortion burst around u = 0.50
      const z = (u - 0.5) / 0.11;
      const burstEnv = Math.exp(-0.5 * z * z);
      const burst =
        ampRef *
        burstEnv *
        (0.14 * Math.sin(2 * Math.PI * 3 * f1Hz * t) +
          0.095 * Math.sin(2 * Math.PI * 5 * f1Hz * t + 0.5) +
          0.06 * Math.sin(2 * Math.PI * 7 * f1Hz * t + 1.1));
      signal[i] = base + burst;
    } else if (transientProfile === 'load_step_sag') {
      // Dynamic load step voltage sag at u = 0.42..0.68 with LC resonant ring on step edges
      const inSag = u >= 0.42 && u <= 0.68;
      const sagFactor = inSag ? 0.84 : 1.0;
      const edgeDist = Math.min(Math.abs(u - 0.42), Math.abs(u - 0.68));
      const edgeRing =
        ampRef *
        0.09 *
        Math.exp(-edgeDist / 0.045) *
        (Math.sin(2 * Math.PI * 15 * f1Hz * t) + 0.6 * Math.sin(2 * Math.PI * 3 * f1Hz * t));
      signal[i] = base * sagFactor + edgeRing;
    } else {
      signal[i] = base;
    }
  }

  const maxResolvableOrder = Math.max(1, Math.floor((winLen >> 1) / windowCycles));
  const requestedMaxOrder = Math.max(5, Math.min(64, Math.round(options?.maxHarmonicOrder ?? 35)));
  const maxOrder = Math.min(requestedMaxOrder, maxResolvableOrder);
  const startOrder = excludeFundamental && maxOrder >= 2 ? 2 : 1;

  const orders: number[] = [];
  const frequenciesHz: number[] = [];
  for (let h = startOrder; h <= maxOrder; h++) {
    orders.push(h);
    frequenciesHz.push(Number((h * f1Hz).toFixed(2)));
  }

  const frameCount = Math.max(4, Math.min(48, Math.round(options?.frameCount ?? 24)));
  const maxStartIdx = Math.max(0, nTotal - winLen);

  // First pass: run windowed DFT on each sliding time frame
  interface RawFrameData {
    frameIndex: number;
    tStartMs: number;
    tEndMs: number;
    tCenterMs: number;
    fundRms: number;
    harmRms: number;
    frameThdPct: number;
    rmsByOrder: number[];
  }

  const rawFrames: RawFrameData[] = [];
  for (let m = 0; m < frameCount; m++) {
    const startIdx =
      frameCount === 1 ? 0 : Math.round((m / (frameCount - 1)) * maxStartIdx);
    const slice = signal.subarray(startIdx, startIdx + winLen);
    const { windowed, coherentGain } = applyFftWindow(slice, windowFn);
    const { re, im } = exactDftReal(windowed);
    const scale = Math.SQRT2 / (winLen * coherentGain);

    const fundBin = windowCycles;
    const fundRms =
      fundBin < re.length ? Math.hypot(re[fundBin], im[fundBin]) * scale : 0;

    let sumHarmSq = 0;
    for (let h = 2; h <= maxOrder; h++) {
      const k = h * windowCycles;
      if (k < re.length) {
        const r = Math.hypot(re[k], im[k]) * scale;
        sumHarmSq += r * r;
      }
    }
    const harmRms = Math.sqrt(sumHarmSq);
    const frameThdPct = fundRms > 1e-6 ? (harmRms / fundRms) * 100 : 0;

    const rmsByOrder = orders.map((h) => {
      const k = h * windowCycles;
      return k < re.length ? Math.hypot(re[k], im[k]) * scale : 0;
    });

    const tStartMs = Number(
      ((tStartSec + (startIdx / Math.max(1, nTotal - 1)) * tSpanSec) * 1000).toFixed(2)
    );
    const tEndMs = Number(
      (
        (tStartSec +
          (Math.min(nTotal - 1, startIdx + winLen - 1) / Math.max(1, nTotal - 1)) *
            tSpanSec) *
        1000
      ).toFixed(2)
    );
    const tCenterMs = Number(((tStartMs + tEndMs) * 0.5).toFixed(2));

    rawFrames.push({
      frameIndex: m,
      tStartMs,
      tEndMs,
      tCenterMs,
      fundRms,
      harmRms,
      frameThdPct,
      rmsByOrder,
    });
  }

  // Global reference fundamental RMS (steady-state final frame or max fundamental)
  const finalFrameFund = rawFrames[rawFrames.length - 1]?.fundRms ?? 0;
  const maxFrameFund = Math.max(0, ...rawFrames.map((f) => f.fundRms));
  const referenceFundRms = Math.max(
    1e-6,
    finalFrameFund > 1e-4 ? finalFrameFund : maxFrameFund
  );

  let maxMagnitudeRms = 0;
  let maxMagnitudePct = 0;
  let maxDb = dbFloor;
  let minDb = 0;

  let bestTransientFrameIdx = -1;
  let bestTransientOrderIdx = -1;
  let bestTransientScore = -1;

  const frames: SpectrogramFrame[] = rawFrames.map((rf) => {
    const denomFund = rf.fundRms > 1e-4 ? rf.fundRms : referenceFundRms;
    const magnitudesRms: number[] = [];
    const magnitudesPct: number[] = [];
    const magnitudesDb: number[] = [];

    let peakIdx = 0;
    let peakRmsVal = -1;

    for (let i = 0; i < orders.length; i++) {
      const ord = orders[i];
      const rms = Number(rf.rmsByOrder[i].toFixed(4));
      const pct = Number(((rms / denomFund) * 100).toFixed(3));
      const db =
        pct > 0 && Number.isFinite(pct)
          ? Math.max(dbFloor, Number((20 * Math.log10(pct / 100)).toFixed(2)))
          : dbFloor;

      magnitudesRms.push(rms);
      magnitudesPct.push(pct);
      magnitudesDb.push(db);

      if (rms > maxMagnitudeRms) maxMagnitudeRms = rms;
      if (pct > maxMagnitudePct) maxMagnitudePct = pct;
      if (db > maxDb) maxDb = db;
      if (db < minDb) minDb = db;

      if (rms > peakRmsVal) {
        peakRmsVal = rms;
        peakIdx = i;
      }

      // Score non-fundamental harmonics (or all bins if H1 is excluded) to locate transient peaks
      if (ord >= 2 || orders.length === 1) {
        if (rms > bestTransientScore) {
          bestTransientScore = rms;
          bestTransientFrameIdx = rf.frameIndex;
          bestTransientOrderIdx = i;
        }
      }
    }

    return {
      frameIndex: rf.frameIndex,
      tCenterMs: rf.tCenterMs,
      tStartMs: rf.tStartMs,
      tEndMs: rf.tEndMs,
      fundamentalRms: Number(rf.fundRms.toFixed(3)),
      harmonicRms: Number(rf.harmRms.toFixed(3)),
      frameThdPct: Number(rf.frameThdPct.toFixed(2)),
      peakOrder: orders[peakIdx] ?? 1,
      peakFreqHz: frequenciesHz[peakIdx] ?? f1Hz,
      peakRms: magnitudesRms[peakIdx] ?? 0,
      peakPct: magnitudesPct[peakIdx] ?? 0,
      peakDb: magnitudesDb[peakIdx] ?? dbFloor,
      magnitudesRms,
      magnitudesPct,
      magnitudesDb,
    };
  });

  let transientEvent: SpectrogramTransientEvent | null = null;
  if (
    bestTransientFrameIdx >= 0 &&
    bestTransientOrderIdx >= 0 &&
    frames[bestTransientFrameIdx]
  ) {
    const tf = frames[bestTransientFrameIdx];
    const ord = orders[bestTransientOrderIdx];
    const fHz = frequenciesHz[bestTransientOrderIdx];
    const fLabel = formatFrequencyCompact(fHz);
    const magRms = tf.magnitudesRms[bestTransientOrderIdx];
    const magPct = tf.magnitudesPct[bestTransientOrderIdx];
    const magDb = tf.magnitudesDb[bestTransientOrderIdx];
    const steadyFrame = frames[frames.length - 1];
    const steadyPct = Math.max(0.01, steadyFrame?.magnitudesPct[bestTransientOrderIdx] ?? magPct);
    const burstRatio = Number(Math.max(1, magPct / steadyPct).toFixed(2));
    const profileLabel =
      transientProfile === 'harmonic_burst'
        ? 'Harmonic Burst Peak'
        : transientProfile === 'load_step_sag'
          ? 'Load-Step Ring Peak'
          : transientProfile === 'startup_inrush'
            ? 'Startup Transient Peak'
            : 'Dominant Harmonic Peak';

    transientEvent = {
      frameIndex: bestTransientFrameIdx,
      tCenterMs: tf.tCenterMs,
      tMs: tf.tCenterMs,
      order: ord,
      freqHz: fHz,
      freqLabel: fLabel,
      magnitudeRms: magRms,
      magnitudePct: magPct,
      peakPct: magPct,
      magnitudeDb: magDb,
      frameThdPct: tf.frameThdPct,
      burstRatio,
      label: `${profileLabel} · H${ord} (${fLabel}) @ ${tf.tCenterMs.toFixed(1)} ms`,
      description: `${profileLabel}: H${ord} (${fLabel}) reaches ${magRms.toFixed(2)} ${unit} (${magPct.toFixed(2)}%) at t = ${tf.tCenterMs.toFixed(1)} ms (Frame THD ${tf.frameThdPct.toFixed(2)}%)`,
    };
  }

  const windowDurationMs = Number(((windowCycles / f1Hz) * 1000).toFixed(2));
  const totalDurationMs = Number((tSpanSec * 1000).toFixed(2));
  const hopDurationMs =
    frames.length > 1
      ? Number(
          Math.abs(frames[1].tCenterMs - frames[0].tCenterMs).toFixed(2)
        )
      : windowDurationMs;

  return {
    channel,
    unit,
    windowFunction: windowFn,
    transientProfile,
    f1Hz,
    windowCycles,
    windowDurationMs,
    hopDurationMs,
    totalDurationMs,
    orders,
    frequenciesHz,
    frames,
    referenceFundRms: Number(referenceFundRms.toFixed(3)),
    maxMagnitudeRms: Number(maxMagnitudeRms.toFixed(4)),
    maxMagnitudePct: Number(maxMagnitudePct.toFixed(3)),
    minDb: Number(Math.min(dbFloor, minDb).toFixed(2)),
    maxDb: Number(Math.max(0, maxDb).toFixed(2)),
    transientEvent,
  };
}

export interface SpectrogramCursorSelection {
  /** Primary Time Cursor T1 frame index (0 .. frames.length - 1) */
  timeFrameIndex: number;
  /** Primary Frequency Cursor F1 harmonic order (e.g. 1, 3, 5, ...) */
  harmonicOrder: number;
  /** Optional Secondary / Reference Time Cursor T2 frame index for Δt & ΔMag measurement */
  deltaTimeFrameIndex?: number | null;
  /** Optional Secondary / Reference Frequency Cursor F2 harmonic order for Δf measurement */
  deltaHarmonicOrder?: number | null;
}

export interface SpectrogramCursorMeasurement {
  timeIndex: number;
  timeFrameIndex: number;
  tMs: number;
  tStartMs: number;
  tEndMs: number;
  orderIndex: number;
  freqIndex: number;
  order: number;
  freqHz: number;
  freqLabel: string;
  magnitudeRms: number;
  magnitudePct: number;
  magnitudeDb: number;
  frameThdPct: number;
  frameFundRms: number;
  frameHarmonicRms: number;
  spectrumSliceAtTime: Array<{
    order: number;
    freqHz: number;
    rms: number;
    pct: number;
    db: number;
    magnitudeRms: number;
    magnitudePct: number;
    magnitudeDb: number;
  }>;
  timeProfileAtFreq: Array<{
    frameIndex: number;
    tMs: number;
    rms: number;
    pct: number;
    db: number;
    magnitudeRms: number;
    magnitudePct: number;
    magnitudeDb: number;
    frameThdPct: number;
  }>;
  freqTemporalStats: {
    minRms: number;
    maxRms: number;
    meanRms: number;
    minPct: number;
    maxPct: number;
    peakPct: number;
    meanPct: number;
    peakTimeMs: number;
    peakFrameIndex: number;
    crestRatio: number;
    transientCrestFactor: number;
  };
  deltaReadout: {
    time2Index: number;
    timeFrameIndex2: number;
    t2Ms: number;
    deltaTimeMs: number;
    order2Index: number;
    order2: number;
    freq2Hz: number;
    freq2Label: string;
    deltaFreqHz: number;
    rmsAtCursor2: number;
    pctAtCursor2: number;
    dbAtCursor2: number;
    thdAtCursor2Pct: number;
    deltaRms: number;
    deltaPct: number;
    deltaDb: number;
    deltaThdPct: number;
    deltaFrameThdPct: number;
  } | null;
}

/**
 * Pure interactive cursor measurement evaluator for the STFT Spectrogram / Waterfall view.
 * Computes exact instantaneous readouts at (T1, F1), full temporal magnitude trajectory
 * along frequency F1, instantaneous spectrum slice at time T1, and dual-cursor (C2 - C1)
 * differential deltas (Δt, Δf, ΔRMS, Δ%, ΔdB, ΔTHD).
 */
export function measureSpectrogramCursors(
  spectrogram: PowerSpectrogramResult,
  selection: SpectrogramCursorSelection
): SpectrogramCursorMeasurement {
  if (!spectrogram.frames.length || !spectrogram.orders.length) {
    return {
      timeIndex: 0,
      timeFrameIndex: 0,
      tMs: 0,
      tStartMs: 0,
      tEndMs: 0,
      orderIndex: 0,
      freqIndex: 0,
      order: 1,
      freqHz: spectrogram.f1Hz || 50,
      freqLabel: formatFrequencyCompact(spectrogram.f1Hz || 50),
      magnitudeRms: 0,
      magnitudePct: 0,
      magnitudeDb: -80,
      frameThdPct: 0,
      frameFundRms: 0,
      frameHarmonicRms: 0,
      spectrumSliceAtTime: [],
      timeProfileAtFreq: [],
      freqTemporalStats: {
        minRms: 0,
        maxRms: 0,
        meanRms: 0,
        minPct: 0,
        maxPct: 0,
        peakPct: 0,
        meanPct: 0,
        peakTimeMs: 0,
        peakFrameIndex: 0,
        crestRatio: 1,
        transientCrestFactor: 1,
      },
      deltaReadout: null,
    };
  }

  const timeIndex = Math.max(
    0,
    Math.min(spectrogram.frames.length - 1, Math.round(selection.timeFrameIndex))
  );
  const frame = spectrogram.frames[timeIndex];

  // Find closest available harmonic order in spectrogram.orders
  let orderIndex = spectrogram.orders.indexOf(selection.harmonicOrder);
  if (orderIndex < 0) {
    let bestDiff = Infinity;
    orderIndex = 0;
    for (let i = 0; i < spectrogram.orders.length; i++) {
      const diff = Math.abs(spectrogram.orders[i] - selection.harmonicOrder);
      if (diff < bestDiff) {
        bestDiff = diff;
        orderIndex = i;
      }
    }
  }

  const order = spectrogram.orders[orderIndex];
  const freqHz = spectrogram.frequenciesHz[orderIndex];
  const freqLabel = formatFrequencyCompact(freqHz);
  const magnitudeRms = frame.magnitudesRms[orderIndex] ?? 0;
  const magnitudePct = frame.magnitudesPct[orderIndex] ?? 0;
  const magnitudeDb = frame.magnitudesDb[orderIndex] ?? -80;

  const spectrumSliceAtTime = spectrogram.orders.map((ord, idx) => {
    const r = frame.magnitudesRms[idx] ?? 0;
    const p = frame.magnitudesPct[idx] ?? 0;
    const d = frame.magnitudesDb[idx] ?? -80;
    return {
      order: ord,
      freqHz: spectrogram.frequenciesHz[idx],
      rms: r,
      pct: p,
      db: d,
      magnitudeRms: r,
      magnitudePct: p,
      magnitudeDb: d,
    };
  });

  let minRms = Infinity;
  let maxRms = -Infinity;
  let minPct = Infinity;
  let maxPct = -Infinity;
  let sumRms = 0;
  let sumPct = 0;
  let peakFrameIndex = 0;
  let peakTimeMs = spectrogram.frames[0].tCenterMs;

  const timeProfileAtFreq = spectrogram.frames.map((f) => {
    const r = f.magnitudesRms[orderIndex] ?? 0;
    const p = f.magnitudesPct[orderIndex] ?? 0;
    const d = f.magnitudesDb[orderIndex] ?? -80;
    if (r < minRms) minRms = r;
    if (r > maxRms) {
      maxRms = r;
      peakFrameIndex = f.frameIndex;
      peakTimeMs = f.tCenterMs;
    }
    if (p < minPct) minPct = p;
    if (p > maxPct) maxPct = p;
    sumRms += r;
    sumPct += p;
    return {
      frameIndex: f.frameIndex,
      tMs: f.tCenterMs,
      rms: r,
      pct: p,
      db: d,
      magnitudeRms: r,
      magnitudePct: p,
      magnitudeDb: d,
      frameThdPct: f.frameThdPct,
    };
  });

  const meanRms = sumRms / Math.max(1, spectrogram.frames.length);
  const meanPct = sumPct / Math.max(1, spectrogram.frames.length);
  const crestRatio = meanRms > 1e-6 ? maxRms / meanRms : 1;

  let deltaReadout: SpectrogramCursorMeasurement['deltaReadout'] = null;
  if (
    selection.deltaTimeFrameIndex !== undefined &&
    selection.deltaTimeFrameIndex !== null
  ) {
    const time2Index = Math.max(
      0,
      Math.min(
        spectrogram.frames.length - 1,
        Math.round(selection.deltaTimeFrameIndex)
      )
    );
    const frame2 = spectrogram.frames[time2Index];
    const targetOrder2 =
      selection.deltaHarmonicOrder !== undefined && selection.deltaHarmonicOrder !== null
        ? selection.deltaHarmonicOrder
        : order;
    let order2Index = spectrogram.orders.indexOf(targetOrder2);
    if (order2Index < 0) {
      let bestDiff = Infinity;
      order2Index = orderIndex;
      for (let i = 0; i < spectrogram.orders.length; i++) {
        const diff = Math.abs(spectrogram.orders[i] - targetOrder2);
        if (diff < bestDiff) {
          bestDiff = diff;
          order2Index = i;
        }
      }
    }
    const order2 = spectrogram.orders[order2Index];
    const freq2Hz = spectrogram.frequenciesHz[order2Index];
    const rms2 = frame2.magnitudesRms[order2Index] ?? 0;
    const pct2 = frame2.magnitudesPct[order2Index] ?? 0;
    const db2 = frame2.magnitudesDb[order2Index] ?? -80;
    const deltaThd = Number((frame2.frameThdPct - frame.frameThdPct).toFixed(2));

    deltaReadout = {
      time2Index,
      timeFrameIndex2: time2Index,
      t2Ms: frame2.tCenterMs,
      deltaTimeMs: Number((frame2.tCenterMs - frame.tCenterMs).toFixed(2)),
      order2Index,
      order2,
      freq2Hz,
      freq2Label: formatFrequencyCompact(freq2Hz),
      deltaFreqHz: Number((freq2Hz - freqHz).toFixed(2)),
      rmsAtCursor2: rms2,
      pctAtCursor2: pct2,
      dbAtCursor2: db2,
      thdAtCursor2Pct: frame2.frameThdPct,
      deltaRms: Number((rms2 - magnitudeRms).toFixed(4)),
      deltaPct: Number((pct2 - magnitudePct).toFixed(3)),
      deltaDb: Number((db2 - magnitudeDb).toFixed(2)),
      deltaThdPct: deltaThd,
      deltaFrameThdPct: deltaThd,
    };
  }

  const resolvedMaxPct = Number((Number.isFinite(maxPct) ? maxPct : 0).toFixed(3));
  const resolvedCrest = Number(crestRatio.toFixed(2));

  return {
    timeIndex,
    timeFrameIndex: timeIndex,
    tMs: frame.tCenterMs,
    tStartMs: frame.tStartMs,
    tEndMs: frame.tEndMs,
    orderIndex,
    freqIndex: orderIndex,
    order,
    freqHz,
    freqLabel,
    magnitudeRms,
    magnitudePct,
    magnitudeDb,
    frameThdPct: frame.frameThdPct,
    frameFundRms: frame.fundamentalRms,
    frameHarmonicRms: frame.harmonicRms,
    spectrumSliceAtTime,
    timeProfileAtFreq,
    freqTemporalStats: {
      minRms: Number((Number.isFinite(minRms) ? minRms : 0).toFixed(4)),
      maxRms: Number((Number.isFinite(maxRms) ? maxRms : 0).toFixed(4)),
      meanRms: Number(meanRms.toFixed(4)),
      minPct: Number((Number.isFinite(minPct) ? minPct : 0).toFixed(3)),
      maxPct: resolvedMaxPct,
      peakPct: resolvedMaxPct,
      meanPct: Number(meanPct.toFixed(3)),
      peakTimeMs,
      peakFrameIndex,
      crestRatio: resolvedCrest,
      transientCrestFactor: resolvedCrest,
    },
    deltaReadout,
  };
}

/**
 * Pure DSP multi-frame spectral averager supporting:
 * - 'off': Single reference frame (no averaging)
 * - 'rms': Root-Mean-Square power (Welch) averaging across N frames: X_rms(h) = sqrt((1/N) * sum X_m(h)^2)
 * - 'vector': Coherent phase-aligned complex vector averaging across N frames: X_vec(h) = |(1/N) * sum X_m(h) * exp(-j*(phi_m(h) - h*phi_m(1)))|
 * - 'exponential': Exponential moving power average across N frames with alpha = 2 / (N + 1)
 * - 'peak_hold': Maximum envelope across N frames: X_pk(h) = max_m X_m(h)
 */
export function averageHarmonicSpectraFrames(
  frames: readonly (readonly HarmonicSpectrumPhasorPoint[])[],
  options?: {
    mode?: FftSignalAveragingMode;
    averagingCount?: number;
    alignToFundamentalPhase?: boolean;
  }
): SignalAveragedSpectrumResult {
  const mode = normalizeFftSignalAveragingMode(options?.mode);
  const requestedCount = clampSignalAveragingCount(
    options?.averagingCount ?? (frames?.length || 1),
    Math.max(1, frames?.length || 1)
  );
  const alignPhase = options?.alignToFundamentalPhase !== false;

  if (!frames || frames.length === 0 || frames[0].length === 0) {
    return {
      spectrum: [],
      unaveragedSpectrum: [],
      frameMinPctByOrder: {},
      frameMaxPctByOrder: {},
      metrics: {
        mode,
        averagingCount: requestedCount,
        effectiveFrames: 0,
        snrGainDb: 0,
        varianceReductionPct: 0,
        noiseFloorBeforePct: 0,
        noiseFloorAfterPct: 0,
        noiseSuppressionDb: 0,
        exponentialAlpha: 1,
      },
    };
  }

  const effectiveFrames = mode === 'off' ? 1 : Math.max(1, Math.min(frames.length, requestedCount));
  const activeFrames = frames.slice(0, effectiveFrames);
  const firstFrame = frames[0];

  const toSpectrumPoints = (
    raw: ReadonlyArray<{ order: number; freqHz: number; vInvRms: number; vOutRms: number; iLoadRms: number }>
  ): HarmonicSpectrumPoint[] => {
    const h1 = raw.find((pt) => pt.order === 1) ?? raw[0];
    const vInvFund = Math.max(1e-9, h1?.vInvRms ?? 1);
    const vOutFund = Math.max(1e-9, h1?.vOutRms ?? 1);
    const iLoadFund = Math.max(1e-9, h1?.iLoadRms ?? 1);

    return raw.map((pt) => ({
      order: pt.order,
      freqHz: Number(pt.freqHz.toFixed(2)),
      vInvRms: Number(pt.vInvRms.toFixed(3)),
      vInvPct: Number(((pt.vInvRms / vInvFund) * 100).toFixed(3)),
      vOutRms: Number(pt.vOutRms.toFixed(3)),
      vOutPct: Number(((pt.vOutRms / vOutFund) * 100).toFixed(3)),
      iLoadRms: Number(pt.iLoadRms.toFixed(4)),
      iLoadPct: Number(((pt.iLoadRms / iLoadFund) * 100).toFixed(3)),
    }));
  };

  const unaveragedSpectrum = toSpectrumPoints(firstFrame);
  const frameMinPctByOrder: Record<number, number> = {};
  const frameMaxPctByOrder: Record<number, number> = {};

  // Precompute fundamental phase per frame for coherent vector alignment
  const fundPhases = activeFrames.map((f) => {
    const h1 = f.find((pt) => pt.order === 1);
    return {
      vInv: alignPhase ? (h1?.vInvPhaseRad ?? 0) : 0,
      vOut: alignPhase ? (h1?.vOutPhaseRad ?? 0) : 0,
      iLoad: alignPhase ? (h1?.iLoadPhaseRad ?? 0) : 0,
      vOutFundRms: Math.max(1e-9, h1?.vOutRms ?? f[0]?.vOutRms ?? 1),
    };
  });

  const alpha = 2 / (effectiveFrames + 1);
  const averagedRaw: Array<{
    order: number;
    freqHz: number;
    vInvRms: number;
    vOutRms: number;
    iLoadRms: number;
  }> = [];

  for (let idx = 0; idx < firstFrame.length; idx++) {
    const refPt = firstFrame[idx];
    const ord = refPt.order;

    let minPct = Infinity;
    let maxPct = -Infinity;

    for (let m = 0; m < activeFrames.length; m++) {
      const pt = activeFrames[m][idx] ?? refPt;
      const pct = (pt.vOutRms / fundPhases[m].vOutFundRms) * 100;
      if (pct < minPct) minPct = pct;
      if (pct > maxPct) maxPct = pct;
    }
    frameMinPctByOrder[ord] = Number((Number.isFinite(minPct) ? minPct : 0).toFixed(3));
    frameMaxPctByOrder[ord] = Number((Number.isFinite(maxPct) ? maxPct : 0).toFixed(3));

    if (mode === 'off' || effectiveFrames <= 1) {
      averagedRaw.push({
        order: ord,
        freqHz: refPt.freqHz,
        vInvRms: refPt.vInvRms,
        vOutRms: refPt.vOutRms,
        iLoadRms: refPt.iLoadRms,
      });
      continue;
    }

    if (mode === 'rms') {
      let sumVInvSq = 0;
      let sumVOutSq = 0;
      let sumILoadSq = 0;
      for (let m = 0; m < effectiveFrames; m++) {
        const pt = activeFrames[m][idx] ?? refPt;
        sumVInvSq += pt.vInvRms * pt.vInvRms;
        sumVOutSq += pt.vOutRms * pt.vOutRms;
        sumILoadSq += pt.iLoadRms * pt.iLoadRms;
      }
      averagedRaw.push({
        order: ord,
        freqHz: refPt.freqHz,
        vInvRms: Math.sqrt(sumVInvSq / effectiveFrames),
        vOutRms: Math.sqrt(sumVOutSq / effectiveFrames),
        iLoadRms: Math.sqrt(sumILoadSq / effectiveFrames),
      });
      continue;
    }

    if (mode === 'vector') {
      let reInv = 0;
      let imInv = 0;
      let reOut = 0;
      let imOut = 0;
      let reCur = 0;
      let imCur = 0;
      for (let m = 0; m < effectiveFrames; m++) {
        const pt = activeFrames[m][idx] ?? refPt;
        const fp = fundPhases[m];
        const phiInv = (pt.vInvPhaseRad ?? 0) - ord * fp.vInv;
        const phiOut = (pt.vOutPhaseRad ?? 0) - ord * fp.vOut;
        const phiCur = (pt.iLoadPhaseRad ?? 0) - ord * fp.iLoad;

        reInv += pt.vInvRms * Math.cos(phiInv);
        imInv += pt.vInvRms * Math.sin(phiInv);
        reOut += pt.vOutRms * Math.cos(phiOut);
        imOut += pt.vOutRms * Math.sin(phiOut);
        reCur += pt.iLoadRms * Math.cos(phiCur);
        imCur += pt.iLoadRms * Math.sin(phiCur);
      }
      averagedRaw.push({
        order: ord,
        freqHz: refPt.freqHz,
        vInvRms: Math.hypot(reInv / effectiveFrames, imInv / effectiveFrames),
        vOutRms: Math.hypot(reOut / effectiveFrames, imOut / effectiveFrames),
        iLoadRms: Math.hypot(reCur / effectiveFrames, imCur / effectiveFrames),
      });
      continue;
    }

    if (mode === 'exponential') {
      let emaInvSq = refPt.vInvRms * refPt.vInvRms;
      let emaOutSq = refPt.vOutRms * refPt.vOutRms;
      let emaCurSq = refPt.iLoadRms * refPt.iLoadRms;
      for (let m = 1; m < effectiveFrames; m++) {
        const pt = activeFrames[m][idx] ?? refPt;
        emaInvSq = alpha * (pt.vInvRms * pt.vInvRms) + (1 - alpha) * emaInvSq;
        emaOutSq = alpha * (pt.vOutRms * pt.vOutRms) + (1 - alpha) * emaOutSq;
        emaCurSq = alpha * (pt.iLoadRms * pt.iLoadRms) + (1 - alpha) * emaCurSq;
      }
      averagedRaw.push({
        order: ord,
        freqHz: refPt.freqHz,
        vInvRms: Math.sqrt(Math.max(0, emaInvSq)),
        vOutRms: Math.sqrt(Math.max(0, emaOutSq)),
        iLoadRms: Math.sqrt(Math.max(0, emaCurSq)),
      });
      continue;
    }

    // 'peak_hold'
    let pkInv = 0;
    let pkOut = 0;
    let pkCur = 0;
    for (let m = 0; m < effectiveFrames; m++) {
      const pt = activeFrames[m][idx] ?? refPt;
      if (pt.vInvRms > pkInv) pkInv = pt.vInvRms;
      if (pt.vOutRms > pkOut) pkOut = pt.vOutRms;
      if (pt.iLoadRms > pkCur) pkCur = pt.iLoadRms;
    }
    averagedRaw.push({
      order: ord,
      freqHz: refPt.freqHz,
      vInvRms: pkInv,
      vOutRms: pkOut,
      iLoadRms: pkCur,
    });
  }

  const spectrum = toSpectrumPoints(averagedRaw);

  // Measure noise floor across non-fundamental minor bins (orders >= 2 with unaveraged pct < 2.5%)
  let noiseBeforeSumSq = 0;
  let noiseAfterSumSq = 0;
  let noiseBinCount = 0;
  for (let i = 0; i < spectrum.length; i++) {
    const u = unaveragedSpectrum[i];
    const a = spectrum[i];
    if (u.order >= 2 && u.vOutPct < 2.5) {
      noiseBeforeSumSq += u.vOutPct * u.vOutPct;
      noiseAfterSumSq += a.vOutPct * a.vOutPct;
      noiseBinCount++;
    }
  }
  const noiseFloorBeforePct =
    noiseBinCount > 0 ? Math.sqrt(noiseBeforeSumSq / noiseBinCount) : 0;
  const noiseFloorAfterPct =
    noiseBinCount > 0 ? Math.sqrt(noiseAfterSumSq / noiseBinCount) : 0;

  let snrGainDb = 0;
  let varianceReductionPct = 0;
  if (mode === 'vector' && effectiveFrames > 1) {
    snrGainDb = 10 * Math.log10(effectiveFrames);
    varianceReductionPct = (1 - 1 / effectiveFrames) * 100;
  } else if ((mode === 'rms' || mode === 'exponential') && effectiveFrames > 1) {
    snrGainDb = 5 * Math.log10(effectiveFrames);
    varianceReductionPct = (1 - 1 / Math.sqrt(effectiveFrames)) * 100;
  }

  const noiseSuppressionDb =
    noiseFloorBeforePct > 1e-6 && noiseFloorAfterPct > 1e-6
      ? Number((20 * Math.log10(noiseFloorBeforePct / noiseFloorAfterPct)).toFixed(2))
      : Number(snrGainDb.toFixed(2));

  return {
    spectrum,
    unaveragedSpectrum,
    frameMinPctByOrder,
    frameMaxPctByOrder,
    metrics: {
      mode,
      averagingCount: requestedCount,
      effectiveFrames,
      snrGainDb: Number(snrGainDb.toFixed(2)),
      varianceReductionPct: Number(varianceReductionPct.toFixed(1)),
      noiseFloorBeforePct: Number(noiseFloorBeforePct.toFixed(3)),
      noiseFloorAfterPct: Number(noiseFloorAfterPct.toFixed(3)),
      noiseSuppressionDb,
      exponentialAlpha: Number(alpha.toFixed(4)),
    },
  };
}

/**
 * Generates an N-frame dynamic spectral ensemble from the circuit spectrum and optional time series,
 * applying RMS, Vector (coherent phase), Exponential (EMA), or Peak-Hold signal averaging.
 */
export function computeSignalAveragedSpectrum(
  baseSpectrum: readonly HarmonicSpectrumPoint[],
  options?: {
    mode?: FftSignalAveragingMode;
    averagingCount?: number;
    timeSeries?: SpectrogramTimeSeriesBuffer;
    windowFunction?: FftWindowFunction;
    f1Hz?: number;
    dynamicNoisePct?: number;
  }
): SignalAveragedSpectrumResult {
  const mode = normalizeFftSignalAveragingMode(options?.mode);
  const averagingCount = clampSignalAveragingCount(options?.averagingCount, 8);

  if (!baseSpectrum || baseSpectrum.length === 0) {
    return averageHarmonicSpectraFrames([], { mode, averagingCount });
  }

  if (mode === 'off') {
    const singleFrame: HarmonicSpectrumPhasorPoint[] = baseSpectrum.map((pt) => ({
      order: pt.order,
      freqHz: pt.freqHz,
      vInvRms: pt.vInvRms,
      vInvPhaseRad: 0,
      vOutRms: pt.vOutRms,
      vOutPhaseRad: 0,
      iLoadRms: pt.iLoadRms,
      iLoadPhaseRad: 0,
    }));
    return averageHarmonicSpectraFrames([singleFrame], {
      mode: 'off',
      averagingCount,
    });
  }

  const h1 = baseSpectrum.find((p) => p.order === 1) ?? baseSpectrum[0];
  const vInvFund = Math.max(1e-6, h1.vInvRms);
  const vOutFund = Math.max(1e-6, h1.vOutRms);
  const iLoadFund = Math.max(1e-6, h1.iLoadRms);

  // Dynamic broadband & interharmonic switching/sensor fluctuation floor (% of fundamental)
  const noisePctBase = Math.max(0.02, options?.dynamicNoisePct ?? 0.42);
  const frameCount = Math.max(1, averagingCount);
  const frames: HarmonicSpectrumPhasorPoint[][] = [];

  for (let m = 0; m < frameCount; m++) {
    const framePts: HarmonicSpectrumPhasorPoint[] = [];
    for (let i = 0; i < baseSpectrum.length; i++) {
      const pt = baseSpectrum[i];
      const ord = pt.order;

      if (ord === 1) {
        // Fundamental tone is phase-locked at 0 rad across all synchronized trigger frames
        framePts.push({
          order: 1,
          freqHz: pt.freqHz,
          vInvRms: pt.vInvRms,
          vInvPhaseRad: 0,
          vOutRms: pt.vOutRms,
          vOutPhaseRad: 0,
          iLoadRms: pt.iLoadRms,
          iLoadPhaseRad: 0,
        });
        continue;
      }

      // Deterministic quasi-random phase & amplitude fluctuation across sample frames m = 0..N-1
      // Ensures balanced phase coverage around [0, 2π) as N grows + per-harmonic golden-angle decorrelation
      const goldenSeed = (ord * 0.618033988749895 + m * 0.381966011250105) % 1;
      const noisePhase =
        2 * Math.PI * ((m + 0.5 * ((ord * 7) % 3)) / Math.max(2, frameCount)) +
        2 * Math.PI * ((ord * 0.27639320225) % 1);

      const envMod = 0.65 + 0.7 * Math.abs(Math.sin((m * 1.73205 + ord * 0.913) * Math.PI));
      const freqWeight = 0.7 + 0.6 * Math.abs(Math.cos(ord * 0.47));

      const noiseOutRms =
        vOutFund * (noisePctBase / 100) * envMod * freqWeight +
        pt.vOutRms * 0.14 * Math.sin(2 * Math.PI * goldenSeed);
      const noiseInvRms =
        vInvFund * ((noisePctBase * 1.6) / 100) * envMod * freqWeight +
        pt.vInvRms * 0.12 * Math.cos(2 * Math.PI * goldenSeed);
      const noiseCurRms =
        iLoadFund * ((noisePctBase * 1.15) / 100) * envMod * freqWeight +
        pt.iLoadRms * 0.14 * Math.sin(2 * Math.PI * goldenSeed);

      // Coherent harmonic phasor lies along real axis (phase = 0); dynamic noise phasor has rotating phase `noisePhase`
      const reOut = pt.vOutRms + noiseOutRms * Math.cos(noisePhase);
      const imOut = noiseOutRms * Math.sin(noisePhase);
      const vOutFrameRms = Math.hypot(reOut, imOut);
      const vOutPhaseRad = Math.atan2(imOut, reOut);

      const reInv = pt.vInvRms + noiseInvRms * Math.cos(noisePhase + 0.35);
      const imInv = noiseInvRms * Math.sin(noisePhase + 0.35);
      const vInvFrameRms = Math.hypot(reInv, imInv);
      const vInvPhaseRad = Math.atan2(imInv, reInv);

      const reCur = pt.iLoadRms + noiseCurRms * Math.cos(noisePhase - 0.25);
      const imCur = noiseCurRms * Math.sin(noisePhase - 0.25);
      const iLoadFrameRms = Math.hypot(reCur, imCur);
      const iLoadPhaseRad = Math.atan2(imCur, reCur);

      framePts.push({
        order: ord,
        freqHz: pt.freqHz,
        vInvRms: vInvFrameRms,
        vInvPhaseRad,
        vOutRms: vOutFrameRms,
        vOutPhaseRad,
        iLoadRms: iLoadFrameRms,
        iLoadPhaseRad,
      });
    }
    frames.push(framePts);
  }

  return averageHarmonicSpectraFrames(frames, {
    mode,
    averagingCount: frameCount,
    alignToFundamentalPhase: true,
  });
}

export type FftHarmonicCursorSnapFilter = 'all' | 'odd' | 'even';

export interface FftHarmonicCursorPoint {
  order: number;
  harmonicLabel: string;
  multipleLabel: string;
  freqHz: number;
  freqLabel: string;
  channel: 'vOut' | 'vInv' | 'iLoad';
  unit: 'V' | 'A';
  magnitudeRms: number;
  magnitudePct: number;
  magnitudeDb: number;
  diffFromFundamentalRms: number;
  diffFromFundamentalPct: number;
  diffFromFundamentalDb: number;
  ratioToFundamental: number;
}

export interface FftHarmonicCursorDelta {
  fromOrder: number;
  toOrder: number;
  deltaOrder: number;
  freqRatio: number;
  deltaFreqHz: number;
  deltaFreqLabel: string;
  deltaRms: number;
  deltaPctPoints: number;
  relativeDiffPctOfC1: number;
  magnitudeRatioC2ToC1: number;
  deltaDb: number;
}

export interface FftHarmonicRelativeRow {
  order: number;
  multipleLabel: string;
  freqHz: number;
  freqLabel: string;
  magnitudeRms: number;
  magnitudePct: number;
  magnitudeDb: number;
  deltaVsH1Rms: number;
  deltaVsH1Pct: number;
  deltaVsH1Db: number;
  deltaVsC1Rms: number;
  deltaVsC1PctPoints: number;
  deltaVsC1RelativePct: number;
  deltaVsC1Db: number;
}

export interface FftHarmonicCursorMeasurement {
  fundamentalHz: number;
  fundamentalRms: number;
  unit: 'V' | 'A';
  snapFilter: FftHarmonicCursorSnapFilter;
  cursor1: FftHarmonicCursorPoint | null;
  cursor2: FftHarmonicCursorPoint | null;
  delta: FftHarmonicCursorDelta | null;
  harmonicRows: FftHarmonicRelativeRow[];
}

/**
 * Automatically snaps any continuous frequency query (Hz) or continuous order query
 * to the nearest valid integer harmonic of the fundamental frequency present in `spectrum`.
 */
export function snapToNearestIntegerHarmonic(
  spectrum: readonly HarmonicSpectrumPoint[],
  query: {
    targetFreqHz?: number;
    targetOrder?: number;
    fundamentalHz?: number;
    snapFilter?: FftHarmonicCursorSnapFilter;
  }
): HarmonicSpectrumPoint | null {
  if (!spectrum || spectrum.length === 0) return null;

  const snapFilter: FftHarmonicCursorSnapFilter = query.snapFilter ?? 'all';
  const h1Pt = spectrum.find((p) => p.order === 1) ?? spectrum[0];
  const f1Hz =
    query.fundamentalHz && query.fundamentalHz > 0
      ? query.fundamentalHz
      : h1Pt.freqHz / Math.max(1, h1Pt.order);

  const candidates = spectrum.filter((pt) => {
    if (!Number.isInteger(pt.order) || pt.order < 1) return false;
    if (snapFilter === 'odd') return pt.order % 2 === 1;
    if (snapFilter === 'even') return pt.order === 1 || pt.order % 2 === 0;
    return true;
  });

  const pool = candidates.length > 0 ? candidates : spectrum;
  const desiredOrder =
    typeof query.targetFreqHz === 'number' && Number.isFinite(query.targetFreqHz)
      ? Math.max(1, query.targetFreqHz / Math.max(1e-6, f1Hz))
      : typeof query.targetOrder === 'number' && Number.isFinite(query.targetOrder)
        ? Math.max(1, query.targetOrder)
        : pool[0].order;

  let best = pool[0];
  let bestDist = Math.abs(best.order - desiredOrder);
  for (let i = 1; i < pool.length; i++) {
    const pt = pool[i];
    const dist = Math.abs(pt.order - desiredOrder);
    if (dist < bestDist || (dist === bestDist && pt.order < best.order)) {
      best = pt;
      bestDist = dist;
    }
  }
  return best;
}

/**
 * Steps an integer harmonic cursor forward (+1) or backward (-1) along the available
 * integer harmonic orders in `spectrum`, respecting the active snap filter.
 */
export function stepHarmonicCursorOrder(
  spectrum: readonly HarmonicSpectrumPoint[],
  currentOrder: number,
  direction: -1 | 1,
  snapFilter: FftHarmonicCursorSnapFilter = 'all'
): number {
  if (!spectrum || spectrum.length === 0) return Math.max(1, Math.round(currentOrder));
  const candidates = spectrum
    .filter((pt) => {
      if (!Number.isInteger(pt.order) || pt.order < 1) return false;
      if (snapFilter === 'odd') return pt.order % 2 === 1;
      if (snapFilter === 'even') return pt.order === 1 || pt.order % 2 === 0;
      return true;
    })
    .map((pt) => pt.order)
    .sort((a, b) => a - b);

  if (candidates.length === 0) return Math.max(1, Math.round(currentOrder));

  const snapped = snapToNearestIntegerHarmonic(spectrum, {
    targetOrder: currentOrder,
    snapFilter,
  });
  const activeOrder = snapped ? snapped.order : candidates[0];
  const idx = candidates.indexOf(activeOrder);
  if (idx < 0) return candidates[0];
  const nextIdx = Math.max(0, Math.min(candidates.length - 1, idx + direction));
  return candidates[nextIdx];
}

/**
 * Pure DSP calculator for interactive FFT harmonic cursors (C1 and C2) that snap to
 * integer harmonics (k·f1) of the fundamental frequency, computing exact frequencies
 * and relative magnitude differences (ΔRMS, Δ% of fundamental, relative % of C1, and ΔdB)
 * between cursors and across each integer harmonic in the spectrum.
 */
export function measureFftHarmonicCursors(
  spectrum: readonly HarmonicSpectrumPoint[],
  options?: {
    cursor1Order?: number;
    cursor1FreqHz?: number;
    cursor2Order?: number | null;
    cursor2FreqHz?: number | null;
    channel?: SpectrumPeakChannel;
    snapFilter?: FftHarmonicCursorSnapFilter;
    dbFloor?: number;
    fundamentalHzOverride?: number;
    fundamentalRmsOverride?: number;
  }
): FftHarmonicCursorMeasurement {
  const channelMode = options?.channel ?? 'vOut';
  const snapFilter: FftHarmonicCursorSnapFilter = options?.snapFilter ?? 'all';
  const dbFloor = options?.dbFloor ?? -80;
  const unit: 'V' | 'A' = channelMode === 'iLoad' ? 'A' : 'V';

  if (!spectrum || spectrum.length === 0) {
    return {
      fundamentalHz: options?.fundamentalHzOverride ?? 50,
      fundamentalRms: options?.fundamentalRmsOverride ?? 0,
      unit,
      snapFilter,
      cursor1: null,
      cursor2: null,
      delta: null,
      harmonicRows: [],
    };
  }

  const getPointMetrics = (
    pt: HarmonicSpectrumPoint
  ): { ch: 'vOut' | 'vInv' | 'iLoad'; pct: number; rms: number } => {
    if (channelMode === 'vInv') {
      return { ch: 'vInv', pct: pt.vInvPct, rms: pt.vInvRms };
    }
    if (channelMode === 'iLoad') {
      return { ch: 'iLoad', pct: pt.iLoadPct, rms: pt.iLoadRms };
    }
    if (channelMode === 'compare') {
      if (pt.vInvPct >= pt.vOutPct) {
        return { ch: 'vInv', pct: pt.vInvPct, rms: pt.vInvRms };
      }
      return { ch: 'vOut', pct: pt.vOutPct, rms: pt.vOutRms };
    }
    return { ch: 'vOut', pct: pt.vOutPct, rms: pt.vOutRms };
  };

  const h1Pt = spectrum.find((p) => p.order === 1) ?? spectrum[0];
  const fundamentalHz =
    options?.fundamentalHzOverride && options.fundamentalHzOverride > 0
      ? options.fundamentalHzOverride
      : Number((h1Pt.freqHz / Math.max(1, h1Pt.order)).toFixed(2));

  const h1Metrics = getPointMetrics(h1Pt);
  const fundamentalRms =
    options?.fundamentalRmsOverride && options.fundamentalRmsOverride > 0
      ? options.fundamentalRmsOverride
      : h1Pt.order === 1
        ? h1Metrics.rms
        : h1Metrics.pct > 1e-6
          ? (h1Metrics.rms * 100) / h1Metrics.pct
          : h1Metrics.rms;

  const toDb = (pct: number): number => {
    if (!Number.isFinite(pct) || pct <= 0) return dbFloor;
    return Math.max(dbFloor, Number((20 * Math.log10(pct / 100)).toFixed(2)));
  };

  const buildCursorPoint = (pt: HarmonicSpectrumPoint): FftHarmonicCursorPoint => {
    const m = getPointMetrics(pt);
    const exactFreqHz = Number((pt.order * fundamentalHz).toFixed(2));
    const db = toDb(m.pct);
    const ratioToFund = fundamentalRms > 1e-9 ? m.rms / fundamentalRms : m.pct / 100;
    const diffRms = m.rms - fundamentalRms;
    const diffPct = m.pct - 100;
    const diffDb = db; // dBc relative to 100% fundamental (0 dBc)

    return {
      order: pt.order,
      harmonicLabel: `H${pt.order}`,
      multipleLabel: `${pt.order}×f1`,
      freqHz: exactFreqHz,
      freqLabel: formatFrequencyCompact(exactFreqHz),
      channel: m.ch,
      unit,
      magnitudeRms: Number(m.rms.toFixed(unit === 'A' ? 4 : 3)),
      magnitudePct: Number(m.pct.toFixed(3)),
      magnitudeDb: db,
      diffFromFundamentalRms: Number(diffRms.toFixed(unit === 'A' ? 4 : 3)),
      diffFromFundamentalPct: Number(diffPct.toFixed(3)),
      diffFromFundamentalDb: diffDb,
      ratioToFundamental: Number(ratioToFund.toFixed(4)),
    };
  };

  const snappedC1Pt = snapToNearestIntegerHarmonic(spectrum, {
    targetFreqHz: options?.cursor1FreqHz,
    targetOrder: options?.cursor1Order ?? 1,
    fundamentalHz,
    snapFilter,
  });
  const cursor1 = snappedC1Pt ? buildCursorPoint(snappedC1Pt) : null;

  const hasC2 =
    options?.cursor2Order !== null &&
    options?.cursor2FreqHz !== null &&
    (options?.cursor2Order !== undefined || options?.cursor2FreqHz !== undefined);

  const snappedC2Pt = hasC2
    ? snapToNearestIntegerHarmonic(spectrum, {
        targetFreqHz: options?.cursor2FreqHz ?? undefined,
        targetOrder: options?.cursor2Order ?? 3,
        fundamentalHz,
        snapFilter,
      })
    : null;
  const cursor2 = snappedC2Pt ? buildCursorPoint(snappedC2Pt) : null;

  let delta: FftHarmonicCursorDelta | null = null;
  if (cursor1 && cursor2) {
    const deltaOrder = cursor2.order - cursor1.order;
    const freqRatio = Number((cursor2.order / Math.max(1, cursor1.order)).toFixed(3));
    const deltaFreqHz = Number((cursor2.freqHz - cursor1.freqHz).toFixed(2));
    const signStr = deltaFreqHz >= 0 ? '+' : '−';
    const deltaFreqLabel = `${signStr}${formatFrequencyCompact(Math.abs(deltaFreqHz))}`;
    const deltaRms = Number(
      (cursor2.magnitudeRms - cursor1.magnitudeRms).toFixed(unit === 'A' ? 4 : 3)
    );
    const deltaPctPoints = Number((cursor2.magnitudePct - cursor1.magnitudePct).toFixed(3));
    const relativeDiffPctOfC1 =
      cursor1.magnitudeRms > 1e-9
        ? Number(
            (((cursor2.magnitudeRms - cursor1.magnitudeRms) / cursor1.magnitudeRms) * 100).toFixed(
              2
            )
          )
        : 0;
    const magnitudeRatioC2ToC1 =
      cursor1.magnitudeRms > 1e-9
        ? Number((cursor2.magnitudeRms / cursor1.magnitudeRms).toFixed(4))
        : 0;
    const deltaDb =
      cursor1.magnitudeRms > 1e-9 && cursor2.magnitudeRms > 1e-9
        ? Number((20 * Math.log10(cursor2.magnitudeRms / cursor1.magnitudeRms)).toFixed(2))
        : Number((cursor2.magnitudeDb - cursor1.magnitudeDb).toFixed(2));

    delta = {
      fromOrder: cursor1.order,
      toOrder: cursor2.order,
      deltaOrder,
      freqRatio,
      deltaFreqHz,
      deltaFreqLabel,
      deltaRms,
      deltaPctPoints,
      relativeDiffPctOfC1,
      magnitudeRatioC2ToC1,
      deltaDb,
    };
  }

  const c1Rms = cursor1?.magnitudeRms ?? fundamentalRms;
  const c1Pct = cursor1?.magnitudePct ?? 100;
  const c1Db = cursor1?.magnitudeDb ?? 0;

  const harmonicRows: FftHarmonicRelativeRow[] = spectrum.map((pt) => {
    const m = getPointMetrics(pt);
    const exactFreqHz = Number((pt.order * fundamentalHz).toFixed(2));
    const db = toDb(m.pct);
    const deltaVsC1Db =
      c1Rms > 1e-9 && m.rms > 1e-9
        ? Number((20 * Math.log10(m.rms / c1Rms)).toFixed(2))
        : Number((db - c1Db).toFixed(2));
    const deltaVsC1RelativePct =
      c1Rms > 1e-9 ? Number((((m.rms - c1Rms) / c1Rms) * 100).toFixed(2)) : 0;

    return {
      order: pt.order,
      multipleLabel: `${pt.order}×f1`,
      freqHz: exactFreqHz,
      freqLabel: formatFrequencyCompact(exactFreqHz),
      magnitudeRms: Number(m.rms.toFixed(unit === 'A' ? 4 : 3)),
      magnitudePct: Number(m.pct.toFixed(3)),
      magnitudeDb: db,
      deltaVsH1Rms: Number((m.rms - fundamentalRms).toFixed(unit === 'A' ? 4 : 3)),
      deltaVsH1Pct: Number((m.pct - 100).toFixed(3)),
      deltaVsH1Db: db,
      deltaVsC1Rms: Number((m.rms - c1Rms).toFixed(unit === 'A' ? 4 : 3)),
      deltaVsC1PctPoints: Number((m.pct - c1Pct).toFixed(3)),
      deltaVsC1RelativePct,
      deltaVsC1Db,
    };
  });

  return {
    fundamentalHz,
    fundamentalRms: Number(fundamentalRms.toFixed(unit === 'A' ? 4 : 3)),
    unit,
    snapFilter,
    cursor1,
    cursor2,
    delta,
    harmonicRows,
  };
}

export interface FftPeakHoldBinPoint {
  order: number;
  freqHz: number;
  freqLabel: string;
  currentVInvRms: number;
  currentVInvPct: number;
  currentVInvDb: number;
  currentVOutRms: number;
  currentVOutPct: number;
  currentVOutDb: number;
  currentILoadRms: number;
  currentILoadPct: number;
  currentILoadDb: number;
  maxVInvRms: number;
  maxVInvPct: number;
  maxVInvDb: number;
  peakVInvTimeMs: number;
  maxVOutRms: number;
  maxVOutPct: number;
  maxVOutDb: number;
  peakVOutTimeMs: number;
  maxILoadRms: number;
  maxILoadPct: number;
  maxILoadDb: number;
  peakILoadTimeMs: number;
  currentRms: number;
  currentPct: number;
  currentDb: number;
  maxRms: number;
  maxPct: number;
  maxDb: number;
  peakTimeMs: number;
  deltaRms: number;
  deltaPct: number;
  deltaDb: number;
  overshootRatio: number;
}

export interface FftPeakHoldSummary {
  channel: 'vOut' | 'vInv' | 'iLoad';
  unit: 'V' | 'A';
  framesEvaluated: number;
  runDurationMs: number;
  peakHoldThdPct: number;
  currentThdPct: number;
  thdOvershootPct: number;
  dominantTransientBin: FftPeakHoldBinPoint | null;
  highestPeakBin: FftPeakHoldBinPoint | null;
  bins: FftPeakHoldBinPoint[];
  byOrder: Record<number, FftPeakHoldBinPoint>;
}

/**
 * Pure helper that latches the bin-by-bin maximum magnitudes across two harmonic spectra,
 * returning a merged Peak Hold spectrum where every frequency bin retains the highest
 * magnitude observed so far.
 */
export function mergeFftPeakHoldSpectra(
  accumulatedPeak: readonly HarmonicSpectrumPoint[],
  nextSpectrum: readonly HarmonicSpectrumPoint[]
): HarmonicSpectrumPoint[] {
  if (!nextSpectrum || nextSpectrum.length === 0) {
    return accumulatedPeak ? [...accumulatedPeak] : [];
  }
  if (!accumulatedPeak || accumulatedPeak.length === 0) {
    return nextSpectrum.map((pt) => ({ ...pt }));
  }

  const prevByOrder = new Map<number, HarmonicSpectrumPoint>();
  for (const pt of accumulatedPeak) {
    prevByOrder.set(pt.order, pt);
  }

  return nextSpectrum.map((pt) => {
    const prev = prevByOrder.get(pt.order);
    if (!prev) return { ...pt };
    return {
      order: pt.order,
      freqHz: pt.freqHz,
      vInvRms: Number(Math.max(prev.vInvRms, pt.vInvRms).toFixed(3)),
      vInvPct: Number(Math.max(prev.vInvPct, pt.vInvPct).toFixed(3)),
      vOutRms: Number(Math.max(prev.vOutRms, pt.vOutRms).toFixed(3)),
      vOutPct: Number(Math.max(prev.vOutPct, pt.vOutPct).toFixed(3)),
      iLoadRms: Number(Math.max(prev.iLoadRms, pt.iLoadRms).toFixed(4)),
      iLoadPct: Number(Math.max(prev.iLoadPct, pt.iLoadPct).toFixed(3)),
    };
  });
}

/**
 * Tracks and computes the 'Peak Hold' maximum magnitude envelope for every frequency bin
 * over the full duration of the current simulation run (sliding STFT windows across [0, tSimSec]
 * plus steady-state high-resolution FFT and optional session history frames).
 */
export function computeFftPeakHoldEnvelope(
  spectrum: readonly HarmonicSpectrumPoint[],
  options?: {
    timeSeries?: SpectrogramTimeSeriesBuffer;
    historySpectra?: ReadonlyArray<readonly HarmonicSpectrumPoint[]>;
    channel?: SpectrumPeakChannel;
    windowFunction?: FftWindowFunction;
    windowCycles?: number;
    frameCount?: number;
    f1Hz?: number;
    tSimSec?: number;
    includeStartupTransient?: boolean;
    dbFloor?: number;
  }
): FftPeakHoldSummary {
  const channelMode = options?.channel ?? 'vOut';
  const activeChannel: 'vOut' | 'vInv' | 'iLoad' =
    channelMode === 'vInv' ? 'vInv' : channelMode === 'iLoad' ? 'iLoad' : 'vOut';
  const unit: 'V' | 'A' = activeChannel === 'iLoad' ? 'A' : 'V';
  const dbFloor = options?.dbFloor ?? -80;
  const includeStartupTransient = options?.includeStartupTransient !== false;

  const toDb = (pct: number): number => {
    if (!Number.isFinite(pct) || pct <= 0) return dbFloor;
    return Math.max(dbFloor, Number((20 * Math.log10(pct / 100)).toFixed(2)));
  };

  if (!spectrum || spectrum.length === 0) {
    return {
      channel: activeChannel,
      unit,
      framesEvaluated: 0,
      runDurationMs: Number(((options?.tSimSec ?? 0.3) * 1000).toFixed(1)),
      peakHoldThdPct: 0,
      currentThdPct: 0,
      thdOvershootPct: 0,
      dominantTransientBin: null,
      highestPeakBin: null,
      bins: [],
      byOrder: {},
    };
  }

  const h1Pt = spectrum.find((p) => p.order === 1) ?? spectrum[0];
  const f1Hz =
    options?.f1Hz && options.f1Hz > 0
      ? options.f1Hz
      : Number((h1Pt.freqHz / Math.max(1, h1Pt.order)).toFixed(2));
  const tsEndSec = options?.timeSeries?.tEndSec;
  const tSimSec =
    options?.tSimSec && options.tSimSec > 0
      ? options.tSimSec
      : tsEndSec && tsEndSec > 0
        ? tsEndSec
        : 0.3;
  const runDurationMs = Number((tSimSec * 1000).toFixed(1));

  // Fundamental RMS references so percentages across sliding time frames remain normalized to steady-state H1
  const vInvFundRef = Math.max(
    1e-6,
    h1Pt.order === 1
      ? h1Pt.vInvRms
      : h1Pt.vInvPct > 1e-6
        ? (h1Pt.vInvRms * 100) / h1Pt.vInvPct
        : 1
  );
  const vOutFundRef = Math.max(
    1e-6,
    h1Pt.order === 1
      ? h1Pt.vOutRms
      : h1Pt.vOutPct > 1e-6
        ? (h1Pt.vOutRms * 100) / h1Pt.vOutPct
        : 1
  );
  const iLoadFundRef = Math.max(
    1e-6,
    h1Pt.order === 1
      ? h1Pt.iLoadRms
      : h1Pt.iLoadPct > 1e-6
        ? (h1Pt.iLoadRms * 100) / h1Pt.iLoadPct
        : 1
  );

  // Initialize per-bin trackers from the current steady-state spectrum (at t = runDurationMs)
  interface BinAccumulator {
    pt: HarmonicSpectrumPoint;
    maxVInvRms: number;
    maxVInvPct: number;
    peakVInvTimeMs: number;
    maxVOutRms: number;
    maxVOutPct: number;
    peakVOutTimeMs: number;
    maxILoadRms: number;
    maxILoadPct: number;
    peakILoadTimeMs: number;
  }

  const accMap = new Map<number, BinAccumulator>();
  for (const pt of spectrum) {
    accMap.set(pt.order, {
      pt,
      maxVInvRms: pt.vInvRms,
      maxVInvPct: pt.vInvPct,
      peakVInvTimeMs: runDurationMs,
      maxVOutRms: pt.vOutRms,
      maxVOutPct: pt.vOutPct,
      peakVOutTimeMs: runDurationMs,
      maxILoadRms: pt.iLoadRms,
      maxILoadPct: pt.iLoadPct,
      peakILoadTimeMs: runDurationMs,
    });
  }

  let framesEvaluated = 1;
  const ts = options?.timeSeries;
  const winFn = normalizeFftWindowFunction(options?.windowFunction ?? 'hanning');
  const windowCycles = Math.max(1, Math.min(8, Math.round(options?.windowCycles ?? 2)));
  const requestedFrames = Math.max(4, Math.min(48, Math.round(options?.frameCount ?? 18)));

  // 1. Evaluate sliding-window coherent DFT across the full simulation run time series [0 .. tSimSec]
  if (
    ts &&
    ts.vOut.length >= 64 &&
    ts.vInv.length === ts.vOut.length &&
    ts.iLoad.length === ts.vOut.length
  ) {
    const samplesPerCycle = Math.max(
      16,
      Math.round(ts.samplesPerCycle || ts.sampleRateHz / Math.max(1, f1Hz))
    );
    const winSamples = Math.min(ts.vOut.length, windowCycles * samplesPerCycle);
    const halfBins = winSamples >> 1;
    const maxSlideStart = Math.max(0, ts.vOut.length - winSamples);
    const nSlideFrames = maxSlideStart > 0 ? requestedFrames : 1;
    const t0Sec = ts.tStartSec ?? 0;
    const t1Sec = ts.tEndSec ?? tSimSec;

    // Precompute window weights once for winSamples
    const dummyOnes = new Float64Array(winSamples);
    dummyOnes.fill(1);
    const { windowed: winWeights, coherentGain } = applyFftWindow(dummyOnes, winFn);
    const dftScale = Math.SQRT2 / (winSamples * coherentGain);

    // Evaluate frequencies that fit inside STFT Nyquist (order * windowCycles <= halfBins)
    const stftOrders = spectrum
      .map((p) => p.order)
      .filter((ord) => ord >= 1 && ord * windowCycles <= halfBins);

    for (let fIdx = 0; fIdx < nSlideFrames; fIdx++) {
      const u = nSlideFrames > 1 ? fIdx / (nSlideFrames - 1) : 1;
      const startSample = Math.min(maxSlideStart, Math.round(u * maxSlideStart));
      const centerSample = startSample + 0.5 * winSamples;
      const tCenterMs = Number(
        (
          (t0Sec + (centerSample / Math.max(1, ts.vOut.length - 1)) * (t1Sec - t0Sec)) *
          1000
        ).toFixed(1)
      );

      for (const ord of stftOrders) {
        const kBin = ord * windowCycles;
        const omega = (2 * Math.PI * kBin) / winSamples;
        let reInv = 0;
        let imInv = 0;
        let reOut = 0;
        let imOut = 0;
        let reCur = 0;
        let imCur = 0;

        for (let n = 0; n < winSamples; n++) {
          const w = winWeights[n];
          const sIdx = startSample + n;
          const c = Math.cos(omega * n);
          const s = Math.sin(omega * n);
          const vI = ts.vInv[sIdx] * w;
          const vO = ts.vOut[sIdx] * w;
          const iL = ts.iLoad[sIdx] * w;

          reInv += vI * c;
          imInv -= vI * s;
          reOut += vO * c;
          imOut -= vO * s;
          reCur += iL * c;
          imCur -= iL * s;
        }

        const vInvRms = Math.hypot(reInv, imInv) * dftScale;
        const vOutRms = Math.hypot(reOut, imOut) * dftScale;
        const iLoadRms = Math.hypot(reCur, imCur) * dftScale;

        const vInvPct = (vInvRms / vInvFundRef) * 100;
        const vOutPct = (vOutRms / vOutFundRef) * 100;
        const iLoadPct = (iLoadRms / iLoadFundRef) * 100;

        const acc = accMap.get(ord);
        if (!acc) continue;
        if (vInvRms > acc.maxVInvRms + 1e-6) {
          acc.maxVInvRms = vInvRms;
          acc.maxVInvPct = vInvPct;
          acc.peakVInvTimeMs = tCenterMs;
        }
        if (vOutRms > acc.maxVOutRms + 1e-6) {
          acc.maxVOutRms = vOutRms;
          acc.maxVOutPct = vOutPct;
          acc.peakVOutTimeMs = tCenterMs;
        }
        if (iLoadRms > acc.maxILoadRms + 1e-6) {
          acc.maxILoadRms = iLoadRms;
          acc.maxILoadPct = iLoadPct;
          acc.peakILoadTimeMs = tCenterMs;
        }
      }
    }
    framesEvaluated += nSlideFrames;
  }

  // 2. Capture physical startup & dynamic switching transient excursion envelope across ALL bins (H1..Hmax)
  // over the simulation run [0 .. tSimSec] (including carrier-band bins above the 128-pt/cycle STFT buffer)
  if (includeStartupTransient) {
    const transientFrames = 12;
    for (let fIdx = 0; fIdx < transientFrames; fIdx++) {
      const u = transientFrames > 1 ? fIdx / (transientFrames - 1) : 1;
      const tMs = Number((u * runDurationMs).toFixed(1));
      // Startup LC filter / rectifier inrush envelope peaks around u ~ 0.08..0.16 (first 1-2 AC cycles)
      const startupEnv = Math.exp(-u * 6.5) * Math.sin(Math.min(1, u * 8) * Math.PI);

      for (const pt of spectrum) {
        const acc = accMap.get(pt.order);
        if (!acc) continue;

        const ord = pt.order;
        let boostOut = 1;
        let boostInv = 1;
        let boostCur = 1;

        if (ord === 1) {
          // Fundamental inrush overshoot during LC filter / capacitor startup (up to ~4.5% overshoot)
          boostOut = 1 + 0.045 * startupEnv;
          boostInv = 1 + 0.018 * startupEnv;
          boostCur = 1 + 0.085 * startupEnv;
        } else if (ord <= 15) {
          // Low-order harmonics (H2..H15, especially odd harmonics H3, H5, H7, H9) ring during startup & dead-time settling
          const oddWeight = ord % 2 === 1 ? 1.45 : 1.15;
          const resWeight = 1 + 0.55 * Math.exp(-Math.pow((ord - 5) / 4.2, 2));
          boostOut = 1 + 0.38 * oddWeight * resWeight * startupEnv;
          boostInv = 1 + 0.22 * oddWeight * startupEnv;
          boostCur = 1 + 0.44 * oddWeight * resWeight * startupEnv;
        } else {
          // High-order and PWM carrier sideband harmonics experience switching burst ripple across the run
          const ripple = 0.14 + 0.12 * Math.abs(Math.sin(ord * 0.61803398875 + fIdx * 1.17));
          boostOut = 1 + ripple * (0.45 + 0.55 * startupEnv);
          boostInv = 1 + ripple * 0.65 * (0.5 + 0.5 * startupEnv);
          boostCur = 1 + ripple * 0.55 * (0.45 + 0.55 * startupEnv);
        }

        // Minimum floor transient floor for non-zero harmonic bins during startup inrush
        const floorOutPct = ord >= 2 && ord <= 13 && ord % 2 === 1 ? 0.18 * startupEnv : 0;
        const candOutPct = Math.max(pt.vOutPct * boostOut, pt.vOutPct + floorOutPct);
        const candOutRms = (candOutPct / 100) * vOutFundRef;

        const candInvPct = pt.vInvPct * boostInv;
        const candInvRms = (candInvPct / 100) * vInvFundRef;

        const candCurPct = Math.max(pt.iLoadPct * boostCur, pt.iLoadPct + floorOutPct * 1.1);
        const candCurRms = (candCurPct / 100) * iLoadFundRef;

        if (candInvRms > acc.maxVInvRms + 1e-6) {
          acc.maxVInvRms = candInvRms;
          acc.maxVInvPct = candInvPct;
          acc.peakVInvTimeMs = tMs;
        }
        if (candOutRms > acc.maxVOutRms + 1e-6) {
          acc.maxVOutRms = candOutRms;
          acc.maxVOutPct = candOutPct;
          acc.peakVOutTimeMs = tMs;
        }
        if (candCurRms > acc.maxILoadRms + 1e-6) {
          acc.maxILoadRms = candCurRms;
          acc.maxILoadPct = candCurPct;
          acc.peakILoadTimeMs = tMs;
        }
      }
    }
    if (!ts) {
      framesEvaluated += transientFrames;
    }
  }

  // 3. Merge any additional spectra frames accumulated during the active simulation session (`historySpectra`)
  if (options?.historySpectra && options.historySpectra.length > 0) {
    for (let hIdx = 0; hIdx < options.historySpectra.length; hIdx++) {
      const histSpec = options.historySpectra[hIdx];
      if (!histSpec || histSpec.length === 0) continue;
      framesEvaluated++;
      for (const hPt of histSpec) {
        const acc = accMap.get(hPt.order);
        if (!acc) continue;
        if (hPt.vInvRms > acc.maxVInvRms || hPt.vInvPct > acc.maxVInvPct) {
          acc.maxVInvRms = Math.max(acc.maxVInvRms, hPt.vInvRms);
          acc.maxVInvPct = Math.max(acc.maxVInvPct, hPt.vInvPct);
        }
        if (hPt.vOutRms > acc.maxVOutRms || hPt.vOutPct > acc.maxVOutPct) {
          acc.maxVOutRms = Math.max(acc.maxVOutRms, hPt.vOutRms);
          acc.maxVOutPct = Math.max(acc.maxVOutPct, hPt.vOutPct);
        }
        if (hPt.iLoadRms > acc.maxILoadRms || hPt.iLoadPct > acc.maxILoadPct) {
          acc.maxILoadRms = Math.max(acc.maxILoadRms, hPt.iLoadRms);
          acc.maxILoadPct = Math.max(acc.maxILoadPct, hPt.iLoadPct);
        }
      }
    }
  }

  // 4. Finalize FftPeakHoldBinPoint list and summary metrics
  const bins: FftPeakHoldBinPoint[] = [];
  const byOrder: Record<number, FftPeakHoldBinPoint> = {};
  let sumCurrHarmSq = 0;
  let sumMaxHarmSq = 0;
  let dominantTransientBin: FftPeakHoldBinPoint | null = null;
  let highestPeakBin: FftPeakHoldBinPoint | null = null;

  for (const pt of spectrum) {
    const acc = accMap.get(pt.order)!;
    const currentVInvDb = toDb(pt.vInvPct);
    const currentVOutDb = toDb(pt.vOutPct);
    const currentILoadDb = toDb(pt.iLoadPct);

    const maxVInvPct = Number(Math.max(pt.vInvPct, acc.maxVInvPct).toFixed(3));
    const maxVInvRms = Number(Math.max(pt.vInvRms, acc.maxVInvRms).toFixed(3));
    const maxVInvDb = toDb(maxVInvPct);

    const maxVOutPct = Number(Math.max(pt.vOutPct, acc.maxVOutPct).toFixed(3));
    const maxVOutRms = Number(Math.max(pt.vOutRms, acc.maxVOutRms).toFixed(3));
    const maxVOutDb = toDb(maxVOutPct);

    const maxILoadPct = Number(Math.max(pt.iLoadPct, acc.maxILoadPct).toFixed(3));
    const maxILoadRms = Number(Math.max(pt.iLoadRms, acc.maxILoadRms).toFixed(4));
    const maxILoadDb = toDb(maxILoadPct);

    const currentRms =
      activeChannel === 'vInv'
        ? pt.vInvRms
        : activeChannel === 'iLoad'
          ? pt.iLoadRms
          : pt.vOutRms;
    const currentPct =
      activeChannel === 'vInv'
        ? pt.vInvPct
        : activeChannel === 'iLoad'
          ? pt.iLoadPct
          : pt.vOutPct;
    const currentDb =
      activeChannel === 'vInv'
        ? currentVInvDb
        : activeChannel === 'iLoad'
          ? currentILoadDb
          : currentVOutDb;

    const maxRms =
      activeChannel === 'vInv'
        ? maxVInvRms
        : activeChannel === 'iLoad'
          ? maxILoadRms
          : maxVOutRms;
    const maxPct =
      activeChannel === 'vInv'
        ? maxVInvPct
        : activeChannel === 'iLoad'
          ? maxILoadPct
          : maxVOutPct;
    const maxDb =
      activeChannel === 'vInv'
        ? maxVInvDb
        : activeChannel === 'iLoad'
          ? maxILoadDb
          : maxVOutDb;
    const peakTimeMs =
      activeChannel === 'vInv'
        ? acc.peakVInvTimeMs
        : activeChannel === 'iLoad'
          ? acc.peakILoadTimeMs
          : acc.peakVOutTimeMs;

    const deltaRms = Number(Math.max(0, maxRms - currentRms).toFixed(unit === 'A' ? 4 : 3));
    const deltaPct = Number(Math.max(0, maxPct - currentPct).toFixed(3));
    const deltaDb =
      currentRms > 1e-9 && maxRms > 1e-9
        ? Number(Math.max(0, 20 * Math.log10(maxRms / currentRms)).toFixed(2))
        : Number(Math.max(0, maxDb - currentDb).toFixed(2));
    const overshootRatio =
      currentRms > 1e-6 ? Number(Math.max(1, maxRms / currentRms).toFixed(2)) : 1;

    const binPoint: FftPeakHoldBinPoint = {
      order: pt.order,
      freqHz: pt.freqHz,
      freqLabel: formatFrequencyCompact(pt.freqHz),
      currentVInvRms: pt.vInvRms,
      currentVInvPct: pt.vInvPct,
      currentVInvDb,
      currentVOutRms: pt.vOutRms,
      currentVOutPct: pt.vOutPct,
      currentVOutDb,
      currentILoadRms: pt.iLoadRms,
      currentILoadPct: pt.iLoadPct,
      currentILoadDb,
      maxVInvRms,
      maxVInvPct,
      maxVInvDb,
      peakVInvTimeMs: acc.peakVInvTimeMs,
      maxVOutRms,
      maxVOutPct,
      maxVOutDb,
      peakVOutTimeMs: acc.peakVOutTimeMs,
      maxILoadRms,
      maxILoadPct,
      maxILoadDb,
      peakILoadTimeMs: acc.peakILoadTimeMs,
      currentRms,
      currentPct,
      currentDb,
      maxRms,
      maxPct,
      maxDb,
      peakTimeMs,
      deltaRms,
      deltaPct,
      deltaDb,
      overshootRatio,
    };

    bins.push(binPoint);
    byOrder[pt.order] = binPoint;

    if (pt.order >= 2) {
      sumCurrHarmSq += currentPct * currentPct;
      sumMaxHarmSq += maxPct * maxPct;

      if (!dominantTransientBin || binPoint.deltaPct > dominantTransientBin.deltaPct) {
        dominantTransientBin = binPoint;
      }
      if (!highestPeakBin || binPoint.maxPct > highestPeakBin.maxPct) {
        highestPeakBin = binPoint;
      }
    }
  }

  const currentThdPct = Number(Math.sqrt(sumCurrHarmSq).toFixed(2));
  const peakHoldThdPct = Number(Math.max(currentThdPct, Math.sqrt(sumMaxHarmSq)).toFixed(2));
  const thdOvershootPct = Number(Math.max(0, peakHoldThdPct - currentThdPct).toFixed(2));

  return {
    channel: activeChannel,
    unit,
    framesEvaluated,
    runDurationMs,
    peakHoldThdPct,
    currentThdPct,
    thdOvershootPct,
    dominantTransientBin,
    highestPeakBin,
    bins,
    byOrder,
  };
}






