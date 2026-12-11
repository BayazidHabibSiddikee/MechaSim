import { describe, expect, it } from 'vitest';
import {
  analyzeSignalSpectrum,
  exactDftReal,
  type FftWindowFunction,
} from '../engine/pvInverterAnalysis';

function directDft(samples: Float64Array): { re: number[]; im: number[] } {
  const n = samples.length;
  const re = new Array<number>(n).fill(0);
  const im = new Array<number>(n).fill(0);

  for (let k = 0; k < n; k++) {
    for (let sample = 0; sample < n; sample++) {
      const angle = (2 * Math.PI * k * sample) / n;
      re[k] += samples[sample] * Math.cos(angle);
      im[k] -= samples[sample] * Math.sin(angle);
    }
  }

  return { re, im };
}

function periodicWindowCoefficient(
  window: FftWindowFunction,
  index: number,
  length: number
): number {
  const angle = (2 * Math.PI * index) / length;
  if (window === 'rectangular') return 1;
  if (window === 'hanning') return 0.5 * (1 - Math.cos(angle));
  if (window === 'hamming') return 0.54 - 0.46 * Math.cos(angle);
  if (window === 'blackman') {
    return 0.42 - 0.5 * Math.cos(angle) + 0.08 * Math.cos(2 * angle);
  }
  if (window === 'blackman_harris') {
    return (
      0.35875 -
      0.48829 * Math.cos(angle) +
      0.14128 * Math.cos(2 * angle) -
      0.01168 * Math.cos(3 * angle)
    );
  }
  return (
    0.21557895 -
    0.41663158 * Math.cos(angle) +
    0.277263158 * Math.cos(2 * angle) -
    0.083578947 * Math.cos(3 * angle) +
    0.006947368 * Math.cos(4 * angle)
  );
}

function directWindowedRmsAtBin(
  samples: Float64Array,
  bin: number,
  window: FftWindowFunction
): number {
  const n = samples.length;
  const windowed = new Float64Array(n);
  let sumWindow = 0;

  for (let i = 0; i < n; i++) {
    const weight = periodicWindowCoefficient(window, i, n);
    windowed[i] = samples[i] * weight;
    sumWindow += weight;
  }

  const spectrum = directDft(windowed);
  const coherentGain = sumWindow / n;
  const isNyquist = n % 2 === 0 && bin === n / 2;
  const scale = (isNyquist ? 1 : Math.SQRT2) / (n * coherentGain);
  return Math.hypot(spectrum.re[bin], spectrum.im[bin]) * scale;
}

function wrapDegrees(degrees: number): number {
  return ((((degrees + 180) % 360) + 360) % 360) - 180;
}

describe('Power Electronics FFT independent numerical references', () => {
  it.each([4, 7, 16, 31, 64, 127])(
    'matches an O(N²) DFT for length %i (radix-2 or Bluestein path)',
    (length) => {
      const samples = Float64Array.from(
        { length },
        (_, index) =>
          0.37 +
          1.2 * Math.cos((2 * Math.PI * 3 * index) / length + 0.31) +
          0.43 * Math.sin((2 * Math.PI * Math.min(2, Math.floor(length / 2)) * index) / length - 0.72)
      );

      const expected = directDft(samples);
      const actual = exactDftReal(samples);

      expect(actual.re).toHaveLength(length);
      expect(actual.im).toHaveLength(length);
      for (let bin = 0; bin < length; bin++) {
        expect(actual.re[bin]).toBeCloseTo(expected.re[bin], 8);
        expect(actual.im[bin]).toBeCloseTo(expected.im[bin], 8);
      }
    }
  );

  it.each([
    'rectangular',
    'hanning',
    'hamming',
    'blackman',
    'blackman_harris',
    'flattop',
  ] as const)(
    'recovers independent RMS amplitudes and phases with the %s window',
    (window) => {
      const sampleCount = 1024;
      const sampleRateHz = 8192;
      const fundamentalHz = 64;
      const phase1Deg = 37;
      const phase3Deg = -55;
      const phase5Deg = 121;
      const samples = Float64Array.from({ length: sampleCount }, (_, index) => {
        const t = index / sampleRateHz;
        return (
          1.25 +
          Math.SQRT2 * 10 * Math.cos(2 * Math.PI * fundamentalHz * t + (phase1Deg * Math.PI) / 180) +
          Math.SQRT2 * 2 * Math.cos(2 * Math.PI * 3 * fundamentalHz * t + (phase3Deg * Math.PI) / 180) +
          Math.SQRT2 * 0.75 * Math.cos(2 * Math.PI * 5 * fundamentalHz * t + (phase5Deg * Math.PI) / 180)
        );
      });

      const result = analyzeSignalSpectrum(
        samples,
        sampleRateHz,
        fundamentalHz,
        window,
        8
      );
      const expectedHarmonics = [
        { order: 1, bin: 8, rms: 10, phaseDeg: phase1Deg },
        { order: 3, bin: 24, rms: 2, phaseDeg: phase3Deg },
        { order: 5, bin: 40, rms: 0.75, phaseDeg: phase5Deg },
      ];

      for (const expected of expectedHarmonics) {
        const harmonic = result.harmonics.find((item) => item.order === expected.order);
        expect(harmonic, `H${expected.order} should exist`).toBeDefined();
        const directRms = directWindowedRmsAtBin(samples, expected.bin, window);
        expect(harmonic!.vInvRms).toBeCloseTo(directRms, 5);
        expect(harmonic!.vInvRms).toBeCloseTo(expected.rms, 4);
      }

      const peaksByOrder = new Map(
        result.peaks
          .filter((peak) => peak.harmonicOrder !== null)
          .map((peak) => [peak.harmonicOrder!, peak])
      );
      for (const expected of expectedHarmonics) {
        const peak = peaksByOrder.get(expected.order);
        expect(peak, `H${expected.order} peak should be classified`).toBeDefined();
        expect(wrapDegrees((peak!.phaseRad * 180) / Math.PI)).toBeCloseTo(expected.phaseDeg, 3);
      }
    }
  );

  it('uses the self-conjugate Nyquist scale rather than the interior-bin RMS scale', () => {
    const sampleCount = 1024;
    const sampleRateHz = 8192;
    const nyquistHz = sampleRateHz / 2;
    const peakAmplitude = 3.5;
    const samples = Float64Array.from(
      { length: sampleCount },
      (_, index) => peakAmplitude * Math.cos(Math.PI * index)
    );

    const result = analyzeSignalSpectrum(
      samples,
      sampleRateHz,
      nyquistHz,
      'rectangular',
      1
    );
    expect(result.harmonics).toHaveLength(1);
    expect(result.harmonics[0].freqHz).toBeCloseTo(nyquistHz, 8);
    expect(result.harmonics[0].vInvRms).toBeCloseTo(peakAmplitude, 8);
    expect(result.harmonics[0].vInvRms).toBeCloseTo(
      directWindowedRmsAtBin(samples, sampleCount / 2, 'rectangular'),
      8
    );
  });
});
