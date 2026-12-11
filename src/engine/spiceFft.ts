import type { SpiceSweepTraceSeries } from './spiceMnaSolver';

export type SpiceFftWindowType = 'hann' | 'hamming' | 'blackman' | 'rect';

export interface SpiceFftOptions {
  windowType?: SpiceFftWindowType;
  maxSamples?: number;
}

export interface SpiceFftBin {
  freqHz: number;
  magnitude: number;
  magDb: number;
  dbv: number;
  phaseDeg: number;
  harmonicOrder: number | null;
}

export interface SpiceFftHarmonic {
  order: number;
  freqHz: number;
  magnitude: number;
  rms: number;
  amplitudeDbv: number;
  phaseDeg: number;
  phaseRelativeDeg: number;
  pctOfFundamental: number;
  dbRelative: number;
}

export type SpiceThdRating = 'clean' | 'moderate' | 'distorted';

export interface SpiceTraceFftResult {
  traceId: string;
  traceLabel: string;
  unit: string;
  windowType: SpiceFftWindowType;
  sampleCount: number;
  fftSize: number;
  sampleRateHz: number;
  nyquistHz: number;
  /** Spacing between zero-padded FFT output bins (Hz). */
  fftBinSpacingHz: number;
  /** Record-limited DFT spacing before zero padding (Hz), sampleRateHz / sampleCount. */
  recordResolutionHz: number;
  /** @deprecated Use fftBinSpacingHz; retained for compatibility. */
  freqResolutionHz: number;
  dcSigned: number;
  dcMagnitude: number;
  dcDbv: number;
  fundamentalHz: number;
  fundamentalPeakMag: number;
  fundamentalRms: number;
  thdPct: number;
  thdDb: number;
  thdRating: SpiceThdRating;
  harmonicRms: number;
  dominantHarmonicOrder: number | null;
  dominantHarmonicPct: number;
  noiseFloorDb: number;
  bins: SpiceFftBin[];
  harmonics: SpiceFftHarmonic[];
}

function wrapPhaseDeg(deg: number): number {
  let d = ((((deg + 180) % 360) + 360) % 360) - 180;
  if (d <= -180) d += 360;
  return Object.is(d, -0) ? 0 : d;
}

function computeRmsDbv(rmsVal: number, unit: string): number {
  const baseRms = unit === 'mA' ? rmsVal * 1e-3 : rmsVal;
  return Math.max(-240, 20 * Math.log10(Math.max(1e-12, baseRms)));
}

/**
 * Maps THD % onto a 3-zone piecewise gauge fraction [0..1]:
 *   0..5%   -> [0, 1/3)   (IEEE 519 clean zone)
 *   5..15%  -> [1/3, 2/3) (moderate harmonic distortion)
 *   15..100%-> [2/3, 1]   (high distortion)
 */
export function mapThdToGaugeFraction(thdPct: number): number {
  if (!Number.isFinite(thdPct) || thdPct <= 0) return 0;
  if (thdPct <= 5) return (thdPct / 5) * (1 / 3);
  if (thdPct <= 15) return 1 / 3 + ((thdPct - 5) / 10) * (1 / 3);
  return 2 / 3 + (Math.min(100, thdPct) - 15) / 85 * (1 / 3);
}

function getTimeUnitScaleToSeconds(xUnit: string): number {
  const norm = xUnit.trim().toLowerCase();
  if (norm === 'ms') return 1e-3;
  if (norm === 'us' || norm === 'µs') return 1e-6;
  if (norm === 'ns') return 1e-9;
  if (norm === 'ps') return 1e-12;
  return 1;
}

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
      const tmpRe = re[i];
      re[i] = re[j];
      re[j] = tmpRe;
      const tmpIm = im[i];
      im[i] = im[j];
      im[j] = tmpIm;
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const ang = (-2 * Math.PI) / len;
    const wLenRe = Math.cos(ang);
    const wLenIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let k = 0; k < half; k++) {
        const uRe = re[i + k];
        const uIm = im[i + k];
        const vRe = re[i + k + half] * wRe - im[i + k + half] * wIm;
        const vIm = re[i + k + half] * wIm + im[i + k + half] * wRe;
        re[i + k] = uRe + vRe;
        im[i + k] = uIm + vIm;
        re[i + k + half] = uRe - vRe;
        im[i + k + half] = uIm - vIm;
        const nextWRe = wRe * wLenRe - wIm * wLenIm;
        wIm = wRe * wLenIm + wIm * wLenRe;
        wRe = nextWRe;
      }
    }
  }
}

function computeWindowCoeff(
  windowType: SpiceFftWindowType,
  n: number,
  length: number
): number {
  if (length <= 1 || windowType === 'rect') return 1;
  const phase = (2 * Math.PI * n) / (length - 1);
  if (windowType === 'hamming') {
    return 0.54 - 0.46 * Math.cos(phase);
  }
  if (windowType === 'blackman') {
    return 0.42 - 0.5 * Math.cos(phase) + 0.08 * Math.cos(2 * phase);
  }
  // Default: Hann
  return 0.5 * (1 - Math.cos(phase));
}

function evalWindowedDft(
  winZeroMean: Float64Array,
  tStart: number,
  dtUniform: number,
  freqHz: number
): { re: number; im: number; mag: number } {
  let projRe = 0;
  let projIm = 0;
  const twoPiF = 2 * Math.PI * freqHz;
  const m = winZeroMean.length;
  for (let n = 0; n < m; n++) {
    const ang = twoPiF * (tStart + n * dtUniform);
    const xw = winZeroMean[n];
    projRe += xw * Math.cos(ang);
    projIm -= xw * Math.sin(ang);
  }
  return { re: projRe, im: projIm, mag: Math.hypot(projRe, projIm) };
}

/**
 * Computes a single-sided Radix-2 Fast Fourier Transform (FFT) harmonic spectrum
 * from a SPICE transient trace, uniformly resampling adaptive time steps before
 * applying the selected spectral window and extracting harmonics, dBV, phase angles, & THD %.
 */
export function computeSpiceTraceFft(
  xValues: ReadonlyArray<number>,
  xUnit: string,
  trace: SpiceSweepTraceSeries,
  options: SpiceFftOptions = {}
): SpiceTraceFftResult | null {
  const windowType: SpiceFftWindowType = options.windowType ?? 'hann';
  const maxSamples = Math.max(64, Math.min(8192, options.maxSamples ?? 4096));

  const len = Math.min(xValues.length, trace.values.length);
  if (len < 8) return null;

  const scaleToSec = getTimeUnitScaleToSeconds(xUnit);
  const timesSec: number[] = [];
  const vals: number[] = [];
  const rawDts: number[] = [];

  for (let i = 0; i < len; i++) {
    const t = xValues[i] * scaleToSec;
    const v = trace.values[i];
    if (!Number.isFinite(t) || !Number.isFinite(v)) continue;
    if (timesSec.length > 0) {
      const dt = t - timesSec[timesSec.length - 1];
      if (dt <= 0) continue;
      rawDts.push(dt);
    }
    timesSec.push(t);
    vals.push(v);
  }

  if (timesSec.length < 8 || rawDts.length === 0) return null;

  const sortedDts = [...rawDts].sort((a, b) => a - b);
  const dtMedian = Math.max(1e-12, sortedDts[Math.floor(sortedDts.length / 2)]);
  const tStart = timesSec[0];
  const tEnd = timesSec[timesSec.length - 1];
  const totalSpan = tEnd - tStart;
  if (!(totalSpan > 0)) return null;

  // Resample uniformly onto M points across [tStart, tEnd]
  const rawM = Math.max(16, Math.round(totalSpan / dtMedian) + 1);
  const M = Math.min(maxSamples, rawM);
  const dtUniform = totalSpan / Math.max(1, M - 1);
  const sampleRateHz = 1 / dtUniform;
  const nyquistHz = sampleRateHz / 2;

  const uniform = new Float64Array(M);
  const downsampling = rawM > M;
  const supportSec = 8 * dtUniform;
  const cutoffHz = sampleRateHz * 0.45;
  const sampleWeights = downsampling ? new Float64Array(timesSec.length) : null;
  if (sampleWeights) {
    sampleWeights[0] = (timesSec[1] - timesSec[0]) * 0.5;
    for (let i = 1; i < timesSec.length - 1; i++) {
      sampleWeights[i] = (timesSec[i + 1] - timesSec[i - 1]) * 0.5;
    }
    const last = timesSec.length - 1;
    sampleWeights[last] = (timesSec[last] - timesSec[last - 1]) * 0.5;
  }
  const sinc = (x: number): number => {
    if (Math.abs(x) < 1e-8) return 1;
    const px = Math.PI * x;
    return Math.sin(px) / px;
  };
  let cursor = 0;
  let filterCursor = 0;
  let sum = 0;
  for (let i = 0; i < M; i++) {
    const tTarget = tStart + i * dtUniform;
    let sample: number;
    if (downsampling && sampleWeights) {
      // Reconstruct the irregular SPICE record with a finite, Blackman-windowed
      // sinc low-pass before reducing its sample rate. Linear interpolation alone
      // aliases switching/ripple content above the new Nyquist frequency.
      while (filterCursor < timesSec.length - 1 && timesSec[filterCursor] < tTarget - supportSec) {
        filterCursor++;
      }
      let weightedSum = 0;
      let weightSum = 0;
      for (let j = filterCursor; j < timesSec.length && timesSec[j] <= tTarget + supportSec; j++) {
        const delta = tTarget - timesSec[j];
        const distance = Math.abs(delta) / supportSec;
        if (distance >= 1) continue;
        const window = 0.42 + 0.5 * Math.cos(Math.PI * distance) + 0.08 * Math.cos(2 * Math.PI * distance);
        const kernel = 2 * cutoffHz * sinc(2 * cutoffHz * delta) * window;
        const weight = kernel * sampleWeights[j];
        weightedSum += vals[j] * weight;
        weightSum += weight;
      }
      sample = Math.abs(weightSum) > 1e-12 ? weightedSum / weightSum : 0;
    } else {
      while (cursor < timesSec.length - 2 && timesSec[cursor + 1] < tTarget) {
        cursor++;
      }
      const t0 = timesSec[cursor];
      const t1 = timesSec[Math.min(timesSec.length - 1, cursor + 1)];
      const v0 = vals[cursor];
      const v1 = vals[Math.min(vals.length - 1, cursor + 1)];
      const frac = t1 > t0 ? Math.max(0, Math.min(1, (tTarget - t0) / (t1 - t0))) : 0;
      sample = v0 + (v1 - v0) * frac;
    }
    uniform[i] = sample;
    sum += sample;
  }

  const dcSigned = sum / M;
  const dcMagnitude = Math.abs(dcSigned);
  const dcDbv = computeRmsDbv(dcMagnitude, trace.unit);

  // Choose Radix-2 FFT size >= M (256..8192)
  let fftSize = 256;
  while (fftSize < M && fftSize < 8192) {
    fftSize <<= 1;
  }

  const re = new Float64Array(fftSize);
  const im = new Float64Array(fftSize);
  const winZeroMean = new Float64Array(M);
  let windowSum = 0;
  for (let n = 0; n < M; n++) {
    const w = computeWindowCoeff(windowType, n, M);
    const xw = (uniform[n] - dcSigned) * w;
    winZeroMean[n] = xw;
    re[n] = xw;
    windowSum += w;
  }
  const normFactor = 2 / Math.max(1e-12, windowSum);

  radix2FftInPlace(re, im);

  const halfBins = fftSize >> 1;
  const fftBinSpacingHz = sampleRateHz / fftSize;
  const recordResolutionHz = sampleRateHz / M;
  // Keep the legacy field equal to the actual FFT bin spacing. The separate
  // recordResolutionHz field makes the zero-padding distinction explicit.
  const rawMags = new Float64Array(halfBins + 1);
  rawMags[0] = dcMagnitude;

  let acPeakMax = 0;
  let dominantBin = -1;
  for (let k = 1; k <= halfBins; k++) {
    const mag = Math.hypot(re[k], im[k]) * normFactor * (k === halfBins ? 0.5 : 1);
    rawMags[k] = mag;
    if (mag > acPeakMax) {
      acPeakMax = mag;
      dominantBin = k;
    }
  }

  // With no nominal-frequency input, prefer the lowest significant spectral
  // peak as H1. A distorted waveform can have H3 (or another harmonic) larger
  // than H1; choosing the global maximum silently relabels that harmonic as H1.
  // The window-specific threshold rejects the expected sidelobes of a single tone.
  let fundamentalBin = dominantBin;
  if (dominantBin > 1 && acPeakMax > 1e-9) {
    const peakThresholdRatio = windowType === 'rect' ? 0.25 : windowType === 'hann' ? 0.05 : windowType === 'hamming' ? 0.02 : 0.01;
    const peakThreshold = Math.max(1e-9, acPeakMax * peakThresholdRatio);
    for (let k = 1; k < dominantBin; k++) {
      const harmonicRatio = dominantBin / k;
      const nearestOrder = Math.round(harmonicRatio);
      const ratioTolerance = Math.max(0.04, 0.75 / k);
      const alignsWithHarmonicFamily =
        nearestOrder >= 2 && nearestOrder <= 16 && Math.abs(harmonicRatio - nearestOrder) <= ratioTolerance;
      const isLocalPeak = rawMags[k] >= rawMags[k - 1] && rawMags[k] >= rawMags[k + 1];
      if (alignsWithHarmonicFamily && isLocalPeak && rawMags[k] >= peakThreshold) {
        fundamentalBin = k;
        break;
      }
    }
  }

  // Refine the selected H1 frequency via Golden-Section maximization of |Z(f)| within +/- 1 DFT bin.
  let fundamentalHz = 0;
  let fundamentalPeakMag = 0;
  if (fundamentalBin >= 1 && acPeakMax > 1e-9) {
    let a = Math.max(fftBinSpacingHz * 0.25, (fundamentalBin - 1) * fftBinSpacingHz);
    let b = Math.min(nyquistHz, (fundamentalBin + 1) * fftBinSpacingHz);
    const phi = (Math.sqrt(5) - 1) / 2;
    let c = b - phi * (b - a);
    let d = a + phi * (b - a);
    let fc = evalWindowedDft(winZeroMean, tStart, dtUniform, c).mag;
    let fd = evalWindowedDft(winZeroMean, tStart, dtUniform, d).mag;
    for (let iter = 0; iter < 16; iter++) {
      if (fc < fd) {
        a = c;
        c = d;
        fc = fd;
        d = a + phi * (b - a);
        fd = evalWindowedDft(winZeroMean, tStart, dtUniform, d).mag;
      } else {
        b = d;
        d = c;
        fd = fc;
        c = b - phi * (b - a);
        fc = evalWindowedDft(winZeroMean, tStart, dtUniform, c).mag;
      }
    }
    fundamentalHz = (a + b) * 0.5;
    const refinedMagnitude = evalWindowedDft(winZeroMean, tStart, dtUniform, fundamentalHz).mag * normFactor;
    fundamentalPeakMag = refinedMagnitude * (fundamentalBin === halfBins ? 0.5 : 1);
  }

  const refPeak = Math.max(1e-9, acPeakMax > 1e-7 ? acPeakMax : dcMagnitude);
  const harmonicOrderByBin = new Map<number, number>();
  const harmonics: SpiceFftHarmonic[] = [];

  if (fundamentalHz > 1e-6 && fundamentalPeakMag > 1e-9) {
    const searchRadiusBins = Math.max(1, Math.min(3, Math.ceil((fundamentalHz * 0.08) / fftBinSpacingHz)));
    let h1PhaseDeg = 0;
    for (let order = 1; order <= 16; order++) {
      const fTarget = order * fundamentalHz;
      if (fTarget > nyquistHz) break;
      const centerK = Math.round(fTarget / fftBinSpacingHz);
      if (centerK < 1 || centerK > halfBins) break;

      let bestK = centerK;
      let bestBinMag = -1;
      for (let dk = -searchRadiusBins; dk <= searchRadiusBins; dk++) {
        const idx = centerK + dk;
        if (idx >= 1 && idx <= halfBins && rawMags[idx] > bestBinMag) {
          bestBinMag = rawMags[idx];
          bestK = idx;
        }
      }
      if (bestBinMag < 0) continue;

      if (!harmonicOrderByBin.has(bestK)) {
        harmonicOrderByBin.set(bestK, order);
      }

      const proj = evalWindowedDft(winZeroMean, tStart, dtUniform, fTarget);
      const exactMag = proj.mag * normFactor * (centerK === halfBins ? 0.5 : 1);
      const phaseDeg =
        exactMag > 1e-7 && proj.mag > 1e-12
          ? wrapPhaseDeg((Math.atan2(proj.im, proj.re) * 180) / Math.PI)
          : 0;
      if (order === 1) {
        h1PhaseDeg = phaseDeg;
      }
      const phaseRelativeDeg = order === 1 ? 0 : wrapPhaseDeg(phaseDeg - h1PhaseDeg);

      const rms = exactMag / Math.SQRT2;
      const amplitudeDbv = computeRmsDbv(rms, trace.unit);
      const pctOfFundamental =
        fundamentalPeakMag > 1e-12 ? (exactMag / fundamentalPeakMag) * 100 : 0;
      const dbRelative =
        exactMag > 1e-12 && fundamentalPeakMag > 1e-12
          ? Math.max(-100, Math.min(20, 20 * Math.log10(exactMag / fundamentalPeakMag)))
          : -100;

      harmonics.push({
        order,
        freqHz: fTarget,
        magnitude: exactMag,
        rms,
        amplitudeDbv,
        phaseDeg,
        phaseRelativeDeg,
        pctOfFundamental,
        dbRelative,
      });
    }
  }

  // Compute THD % across harmonics H2..H16 within Nyquist
  let sumHarmSq = 0;
  let dominantHarmonicOrder: number | null = null;
  let dominantHarmonicMag = 0;
  let dominantHarmonicPct = 0;
  for (const h of harmonics) {
    if (h.order >= 2) {
      sumHarmSq += h.magnitude * h.magnitude;
      if (h.magnitude > dominantHarmonicMag) {
        dominantHarmonicMag = h.magnitude;
        dominantHarmonicOrder = h.order;
        dominantHarmonicPct = h.pctOfFundamental;
      }
    }
  }
  const harmonicRms = Math.sqrt(sumHarmSq) / Math.SQRT2;
  const thdPct =
    fundamentalPeakMag > 1e-9
      ? Math.min(500, (Math.sqrt(sumHarmSq) / fundamentalPeakMag) * 100)
      : 0;
  const thdDb =
    thdPct > 1e-5
      ? Math.max(-100, Math.min(20, 20 * Math.log10(thdPct / 100)))
      : -100;
  const thdRating: SpiceThdRating =
    thdPct < 5 ? 'clean' : thdPct <= 15 ? 'moderate' : 'distorted';

  const bins: SpiceFftBin[] = new Array(halfBins + 1);
  for (let k = 0; k <= halfBins; k++) {
    const mag = rawMags[k];
    const ratio = Math.max(1e-10, mag / refPeak);
    const magDb = Math.max(-100, Math.min(0, 20 * Math.log10(ratio)));
    const binRms = k === 0 ? mag : mag / Math.SQRT2;
    const dbv = computeRmsDbv(binRms, trace.unit);
    const phaseDeg =
      k === 0
        ? dcSigned >= 0
          ? 0
          : 180
        : mag > 1e-9
          ? wrapPhaseDeg((Math.atan2(im[k], re[k]) * 180) / Math.PI)
          : 0;
    bins[k] = {
      freqHz: k * fftBinSpacingHz,
      magnitude: mag,
      magDb,
      dbv,
      phaseDeg,
      harmonicOrder: harmonicOrderByBin.get(k) ?? null,
    };
  }

  const acDbs = bins.slice(1).map((b) => b.magDb).sort((a, b) => a - b);
  const noiseFloorDb = acDbs.length > 0 ? acDbs[Math.floor(acDbs.length / 2)] : -100;

  return {
    traceId: trace.id,
    traceLabel: trace.label,
    unit: trace.unit,
    windowType,
    sampleCount: M,
    fftSize,
    sampleRateHz,
    nyquistHz,
    fftBinSpacingHz,
    recordResolutionHz,
    freqResolutionHz: fftBinSpacingHz,
    dcSigned,
    dcMagnitude,
    dcDbv,
    fundamentalHz,
    fundamentalPeakMag,
    fundamentalRms: fundamentalPeakMag / Math.SQRT2,
    thdPct,
    thdDb,
    thdRating,
    harmonicRms,
    dominantHarmonicOrder: dominantHarmonicPct >= 0.01 ? dominantHarmonicOrder : null,
    dominantHarmonicPct: dominantHarmonicPct >= 0.01 ? dominantHarmonicPct : 0,
    noiseFloorDb,
    bins,
    harmonics,
  };
}
