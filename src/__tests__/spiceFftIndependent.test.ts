import { describe, expect, it } from 'vitest';
import { computeSpiceTraceFft } from '../engine/spiceFft';
import type { SpiceSweepTraceSeries } from '../engine/spiceMnaSolver';

function trace(values: number[]): SpiceSweepTraceSeries {
  return {
    id: 'node:test',
    label: 'V(test)',
    targetType: 'node_voltage',
    targetKey: 'test',
    unit: 'V',
    values,
  };
}

function samples(fn: (t: number) => number, count = 513): { time: number[]; values: number[] } {
  const time = Array.from({ length: count }, (_, i) => i / (count - 1));
  return { time, values: time.map(fn) };
}

function directWindowedAmplitude(values: number[], window: (n: number, length: number) => number, bin: number) {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  let re = 0;
  let im = 0;
  let windowSum = 0;
  for (let n = 0; n < values.length; n++) {
    const weight = window(n, values.length);
    const angle = (2 * Math.PI * bin * n) / values.length;
    re += (values[n] - mean) * weight * Math.cos(angle);
    im -= (values[n] - mean) * weight * Math.sin(angle);
    windowSum += weight;
  }
  return (2 * Math.hypot(re, im)) / windowSum;
}

const hann = (n: number, length: number) => 0.5 * (1 - Math.cos((2 * Math.PI * n) / (length - 1)));

describe('SPICE FFT independent numerical references', () => {
  it('matches a direct windowed DFT for amplitude and frequency', () => {
    const { time, values } = samples((t) => 2.5 * Math.sin(2 * Math.PI * 8 * t));
    const result = computeSpiceTraceFft(time, 's', trace(values), { windowType: 'hann' });
    expect(result).not.toBeNull();
    const expected = directWindowedAmplitude(values, hann, 8);
    expect(result!.fundamentalHz).toBeCloseTo(8, 2);
    expect(result!.fundamentalPeakMag).toBeCloseTo(expected, 1);
    expect(result!.fundamentalPeakMag).toBeCloseTo(2.5, 1);
  });

  it('resolves an off-bin sinusoid and shows lower leakage with Hann than rectangular window', () => {
    const { time, values } = samples((t) => 1.5 * Math.sin(2 * Math.PI * 8.5 * t));
    const rect = computeSpiceTraceFft(time, 's', trace(values), { windowType: 'rect' });
    const hannResult = computeSpiceTraceFft(time, 's', trace(values), { windowType: 'hann' });
    expect(rect).not.toBeNull();
    expect(hannResult).not.toBeNull();
    expect(hannResult!.fundamentalHz).toBeCloseTo(8.5, 2);
    const rectSpur = rect!.bins.filter((bin) => bin.freqHz > 15 && bin.freqHz < 30).reduce((sum, bin) => sum + bin.magnitude ** 2, 0);
    const hannSpur = hannResult!.bins.filter((bin) => bin.freqHz > 15 && bin.freqHz < 30).reduce((sum, bin) => sum + bin.magnitude ** 2, 0);
    expect(hannSpur).toBeLessThan(rectSpur);
  });

  it('preserves cosine phase using the documented cosine reference convention', () => {
    const phaseDeg = 37;
    const { time, values } = samples((t) => Math.SQRT2 * Math.cos(2 * Math.PI * 8 * t + (phaseDeg * Math.PI) / 180));
    const result = computeSpiceTraceFft(time, 's', trace(values), { windowType: 'hann' });
    const h1 = result?.harmonics.find((harmonic) => harmonic.order === 1);
    expect(h1).toBeDefined();
    expect(h1!.phaseDeg).toBeCloseTo(phaseDeg, 1);
    expect(h1!.amplitudeDbv).toBeCloseTo(0, 1);
  });

  it('keeps DC separate from AC RMS and reports finite edge-bin values', () => {
    const { time, values } = samples((t) => 3 + 2 * Math.sin(2 * Math.PI * 8 * t));
    const result = computeSpiceTraceFft(time, 's', trace(values), { windowType: 'hamming' });
    expect(result).not.toBeNull();
    expect(result!.dcSigned).toBeCloseTo(3, 2);
    expect(result!.fundamentalPeakMag).toBeCloseTo(2, 1);
    expect(result!.bins.every((bin) => Number.isFinite(bin.magnitude) && Number.isFinite(bin.phaseDeg))).toBe(true);
    expect(result!.bins.at(-1)!.freqHz).toBeCloseTo(result!.nyquistHz, 8);
  });

  it('keeps frequency estimates stable across seconds, milliseconds, microseconds, and nanoseconds', () => {
    const seconds = samples((t) => Math.sin(2 * Math.PI * 40 * t));
    const units = [
      ['s', 1],
      ['ms', 1e3],
      ['us', 1e6],
      ['ns', 1e9],
    ] as const;
    for (const [unit, scale] of units) {
      const result = computeSpiceTraceFft(seconds.time.map((t) => t * scale), unit, trace(seconds.values));
      expect(result, unit).not.toBeNull();
      expect(result!.fundamentalHz, unit).toBeCloseTo(40, 1);
    }
  });

  it('resamples jittered adaptive timestamps and rejects duplicate or backward samples without NaN', () => {
    const time: number[] = [];
    const values: number[] = [];
    for (let i = 0; i <= 512; i++) {
      const jitter = i === 0 || i === 512 ? 0 : (i % 7 - 3) * 0.00001;
      const t = i / 512 + jitter;
      time.push(t);
      values.push(Math.sin(2 * Math.PI * 32 * t));
    }
    time.splice(100, 0, time[100]);
    values.splice(100, 0, values[100]);
    time.splice(220, 0, time[219] - 0.0001);
    values.splice(220, 0, values[219]);
    const result = computeSpiceTraceFft(time, 's', trace(values));
    expect(result).not.toBeNull();
    expect(result!.fundamentalHz).toBeCloseTo(32, 1);
    expect(result!.bins.every((bin) => Number.isFinite(bin.magnitude))).toBe(true);
  });

  it('rejects out-of-band energy when maxSamples forces downsampling', () => {
    const { time, values } = samples((t) => Math.sin(2 * Math.PI * 240 * t), 4097);
    const result = computeSpiceTraceFft(time, 's', trace(values), { maxSamples: 128, windowType: 'hamming' });
    expect(result).not.toBeNull();
    expect(result!.sampleCount).toBeLessThanOrEqual(128);
    const inBandPeak = Math.max(...result!.bins.filter((bin) => bin.freqHz > 0).map((bin) => bin.magnitude));
    expect(inBandPeak).toBeLessThan(0.05);
  });


  it('preserves a valid in-band tone during anti-aliased downsampling', () => {
    const { time, values } = samples((t) => 1.25 * Math.sin(2 * Math.PI * 40 * t), 4097);
    const result = computeSpiceTraceFft(time, 's', trace(values), { maxSamples: 128, windowType: 'hann' });
    expect(result).not.toBeNull();
    expect(result!.fundamentalHz).toBeCloseTo(40, 1);
    expect(result!.fundamentalPeakMag).toBeCloseTo(1.25, 1);
  });
  it('keeps H1 as the fundamental when H3 has the largest amplitude', () => {
    const { time, values } = samples((t) => Math.sin(2 * Math.PI * 50 * t) + 3 * Math.sin(2 * Math.PI * 150 * t));
    const result = computeSpiceTraceFft(time, 's', trace(values), { windowType: 'hann' });
    expect(result).not.toBeNull();
    expect(result!.fundamentalHz).toBeCloseTo(50, 1);
    expect(result!.fundamentalPeakMag).toBeCloseTo(1, 1);
    expect(result!.harmonics.find((harmonic) => harmonic.order === 3)?.magnitude).toBeCloseTo(3, 1);
    expect(result!.thdPct).toBeCloseTo(300, 0);
  });
});
