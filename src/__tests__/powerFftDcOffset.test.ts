import { describe, expect, it } from 'vitest';
import { analyzeSignalSpectrum, type FftWindowFunction } from '../engine/pvInverterAnalysis';

describe('Power Electronics FFT DC-offset handling', () => {
  const windows: FftWindowFunction[] = ['rectangular', 'hanning', 'hamming', 'blackman', 'blackman_harris', 'flattop'];

  it.each(windows)('keeps AC harmonics unchanged with a DC offset using the %s window', (window) => {
    const sampleCount = 1024;
    const sampleRateHz = 8192;
    const fundamentalHz = 64;
    const ac = Float64Array.from({ length: sampleCount }, (_, index) => {
      const t = index / sampleRateHz;
      return 10 * Math.SQRT2 * Math.cos(2 * Math.PI * fundamentalHz * t + 0.37)
        + 2.5 * Math.SQRT2 * Math.cos(6 * Math.PI * fundamentalHz * t - 0.61);
    });
    const offset = Float64Array.from(ac, (value) => value + 48.75);

    const reference = analyzeSignalSpectrum(ac, sampleRateHz, fundamentalHz, window, 8);
    const measured = analyzeSignalSpectrum(offset, sampleRateHz, fundamentalHz, window, 8);

    expect(measured.harmonics).toHaveLength(reference.harmonics.length);
    for (let index = 0; index < reference.harmonics.length; index++) {
      expect(measured.harmonics[index].order).toBe(reference.harmonics[index].order);
      expect(measured.harmonics[index].vInvRms).toBeCloseTo(reference.harmonics[index].vInvRms, 5);
    }
    expect(measured.peaks.map((peak) => peak.frequencyHz)).toEqual(reference.peaks.map((peak) => peak.frequencyHz));
  });
});