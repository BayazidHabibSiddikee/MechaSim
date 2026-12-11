import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { computeSpiceTraceFft, mapThdToGaugeFraction } from '../engine/spiceFft';
import type { SpiceSweepTraceSeries } from '../engine/spiceMnaSolver';
import {
  createDefaultSpiceAnalysisConfig,
  type SpiceSimulationRunResult,
} from '../engine/spiceAdapter';
import { WaveformProbeWindow } from '../components/WaveformProbeWindow';

function makeTimeSeries(
  stopMs: number,
  dtMs: number,
  fn: (tSec: number) => number
): { xValues: number[]; values: number[] } {
  const xValues: number[] = [];
  const values: number[] = [];
  const count = Math.round(stopMs / dtMs) + 1;
  for (let i = 0; i < count; i++) {
    const tMs = i * dtMs;
    xValues.push(tMs);
    values.push(fn(tMs * 1e-3));
  }
  return { xValues, values };
}

describe('SPICE FFT Harmonic Spectrum Engine & Probe UI', () => {
  it('extracts fundamental frequency and amplitude from a pure 100 Hz SPICE transient sine trace', () => {
    const { xValues, values } = makeTimeSeries(60, 0.2, (t) => 5 * Math.sin(2 * Math.PI * 100 * t));
    const trace: SpiceSweepTraceSeries = {
      id: 'node:out',
      label: 'V(out)',
      targetType: 'node_voltage',
      targetKey: 'out',
      unit: 'V',
      values,
    };

    const fft = computeSpiceTraceFft(xValues, 'ms', trace, { windowType: 'hann' });
    expect(fft).not.toBeNull();
    expect(fft!.fundamentalHz).toBeGreaterThan(98);
    expect(fft!.fundamentalHz).toBeLessThan(102);
    expect(fft!.fundamentalPeakMag).toBeGreaterThan(4.6);
    expect(fft!.fundamentalPeakMag).toBeLessThan(5.3);
    expect(fft!.dcMagnitude).toBeLessThan(0.1);
    expect(fft!.thdPct).toBeLessThan(2.5);
  });

  it('computes accurate dBV levels and cosine-referenced phase angles for fundamental and harmonics', () => {
    // 1.41421 Vpk = 1.0 Vrms => 0.00 dBV at +45 deg; H3 = 0.7071 Vpk = 0.5 Vrms => -6.02 dBV at -60 deg
    const { xValues, values } = makeTimeSeries(100, 0.2, (t) => {
      return (
        Math.SQRT2 * Math.cos(2 * Math.PI * 50 * t + (45 * Math.PI) / 180) +
        (Math.SQRT2 / 2) * Math.cos(2 * Math.PI * 150 * t - (60 * Math.PI) / 180)
      );
    });
    const trace: SpiceSweepTraceSeries = {
      id: 'node:sig',
      label: 'V(sig)',
      targetType: 'node_voltage',
      targetKey: 'sig',
      unit: 'V',
      values,
    };

    const fft = computeSpiceTraceFft(xValues, 'ms', trace, { windowType: 'hann' });
    expect(fft).not.toBeNull();
    const h1 = fft!.harmonics.find((h) => h.order === 1);
    const h3 = fft!.harmonics.find((h) => h.order === 3);
    expect(h1).toBeDefined();
    expect(h3).toBeDefined();
    expect(h1!.amplitudeDbv).toBeGreaterThan(-0.6);
    expect(h1!.amplitudeDbv).toBeLessThan(0.6);
    expect(h1!.phaseDeg).toBeGreaterThan(42);
    expect(h1!.phaseDeg).toBeLessThan(48);
    expect(h3!.amplitudeDbv).toBeGreaterThan(-6.7);
    expect(h3!.amplitudeDbv).toBeLessThan(-5.4);
    expect(h3!.phaseDeg).toBeGreaterThan(-64);
    expect(h3!.phaseDeg).toBeLessThan(-56);
  });

  it('resolves H1, H3, H5 harmonic magnitudes, DC offset, and THD % for distorted waveforms', () => {
    const { xValues, values } = makeTimeSeries(100, 0.2, (t) => {
      return (
        1.2 +
        10 * Math.sin(2 * Math.PI * 50 * t) +
        2.5 * Math.sin(2 * Math.PI * 150 * t) +
        1.0 * Math.sin(2 * Math.PI * 250 * t)
      );
    });
    const trace: SpiceSweepTraceSeries = {
      id: 'branch:R1',
      label: 'I(R1)',
      targetType: 'branch_current',
      targetKey: 'R1',
      unit: 'mA',
      values,
    };

    const fft = computeSpiceTraceFft(xValues, 'ms', trace, { windowType: 'blackman' });
    expect(fft).not.toBeNull();
    expect(fft!.dcSigned).toBeCloseTo(1.2, 1);
    expect(fft!.fundamentalHz).toBeGreaterThan(48.5);
    expect(fft!.fundamentalHz).toBeLessThan(51.5);

    const h1 = fft!.harmonics.find((h) => h.order === 1);
    const h3 = fft!.harmonics.find((h) => h.order === 3);
    const h5 = fft!.harmonics.find((h) => h.order === 5);
    expect(h1).toBeDefined();
    expect(h3).toBeDefined();
    expect(h5).toBeDefined();
    // 10 mA pk = 7.071 mArms = 0.007071 A => 20*log10(0.007071) ≈ -43.0 dBA
    expect(h1!.amplitudeDbv).toBeGreaterThan(-43.6);
    expect(h1!.amplitudeDbv).toBeLessThan(-42.4);
    // Pure sin(ωt) = cos(ωt - 90°)
    expect(h1!.phaseDeg).toBeGreaterThan(-93);
    expect(h1!.phaseDeg).toBeLessThan(-87);
    expect(h3!.pctOfFundamental).toBeGreaterThan(22);
    expect(h3!.pctOfFundamental).toBeLessThan(28);
    expect(h5!.pctOfFundamental).toBeGreaterThan(8);
    expect(h5!.pctOfFundamental).toBeLessThan(12.5);
    // Expected THD = sqrt(2.5^2 + 1.0^2) / 10 * 100 = 26.93%
    expect(fft!.thdPct).toBeGreaterThan(24);
    expect(fft!.thdPct).toBeLessThan(30);
    expect(fft!.thdRating).toBe('distorted');
    expect(fft!.thdDb).toBeGreaterThan(-12.5);
    expect(fft!.thdDb).toBeLessThan(-10.4);
    expect(fft!.dominantHarmonicOrder).toBe(3);
    expect(fft!.dominantHarmonicPct).toBeGreaterThan(22);
    expect(fft!.harmonicRms).toBeGreaterThan(1.7);
    expect(fft!.harmonicRms).toBeLessThan(2.2);
  });

  it('distinguishes zero-padded FFT bin spacing from record-limited frequency resolution', () => {
    // 513 recorded samples are zero-padded to 1024 FFT points.
    const { xValues, values } = makeTimeSeries(102.4, 0.2, (t) => Math.sin(2 * Math.PI * 50 * t));
    const trace: SpiceSweepTraceSeries = {
      id: 'node:resolution', label: 'V(resolution)', targetType: 'node_voltage', targetKey: 'resolution', unit: 'V', values,
    };
    const fft = computeSpiceTraceFft(xValues, 'ms', trace, { windowType: 'hann' });
    expect(fft).not.toBeNull();
    expect(fft!.sampleCount).toBe(513);
    expect(fft!.fftSize).toBe(1024);
    expect(fft!.fftBinSpacingHz).toBeCloseTo(fft!.sampleRateHz / fft!.fftSize, 10);
    expect(fft!.recordResolutionHz).toBeCloseTo(fft!.sampleRateHz / fft!.sampleCount, 10);
    expect(fft!.recordResolutionHz).toBeGreaterThan(fft!.fftBinSpacingHz);
    expect(fft!.freqResolutionHz).toBe(fft!.fftBinSpacingHz);
  });
  it('calibrates the 3-zone piecewise THD gauge arc fraction across clean, moderate, and distorted bands', () => {
    expect(mapThdToGaugeFraction(0)).toBe(0);
    expect(mapThdToGaugeFraction(-2)).toBe(0);
    expect(mapThdToGaugeFraction(5)).toBeCloseTo(1 / 3, 6);
    expect(mapThdToGaugeFraction(15)).toBeCloseTo(2 / 3, 6);
    expect(mapThdToGaugeFraction(100)).toBeCloseTo(1, 6);
    expect(mapThdToGaugeFraction(250)).toBeCloseTo(1, 6);
  });

  it('handles all window types and constant DC-only traces safely without NaN', () => {
    const { xValues, values } = makeTimeSeries(20, 0.25, () => 3.3);
    const trace: SpiceSweepTraceSeries = {
      id: 'node:vcc',
      label: 'V(vcc)',
      targetType: 'node_voltage',
      targetKey: 'vcc',
      unit: 'V',
      values,
    };

    for (const win of ['hann', 'hamming', 'blackman', 'rect'] as const) {
      const fft = computeSpiceTraceFft(xValues, 'ms', trace, { windowType: win });
      expect(fft).not.toBeNull();
      expect(fft!.dcSigned).toBeCloseTo(3.3, 4);
      expect(fft!.fundamentalHz).toBe(0);
      expect(fft!.thdPct).toBe(0);
      expect(Number.isFinite(fft!.noiseFloorDb)).toBe(true);
    }
  });

  it('renders WaveformProbeWindow FFT harmonic table with frequencies, dBV amplitudes, and phase angles', () => {
    const { xValues, values } = makeTimeSeries(80, 0.2, (t) => {
      return (
        Math.SQRT2 * Math.cos(2 * Math.PI * 50 * t) +
        0.5 * Math.SQRT2 * Math.cos(2 * Math.PI * 150 * t + Math.PI / 2)
      );
    });
    const run: SpiceSimulationRunResult = {
      circuitHash: 'abc12345',
      config: createDefaultSpiceAnalysisConfig(),
      elapsedMs: 4,
      build: {
        deckText: '* test\n.TRAN 0.2m 80m',
        circuitHash: 'abc12345',
        elementCount: 2,
        netCount: 2,
        filteredFluidCount: 0,
        connIdToSpiceNet: {},
        spiceNetToConnIds: {},
        compMap: {},
        availableSourceRefs: ['V1'],
        warnings: [],
      },
      result: {
        kind: 'tran',
        title: 'Harmonic Test',
        converged: true,
        cancelled: false,
        iterations: 10,
        convergenceMethod: 'trapezoidal_be_nr',
        maxResidualA: 1e-12,
        nodes: ['out'],
        xLabel: 'Time',
        xUnit: 'ms',
        xLogScale: false,
        xValues,
        dcOp: {
          converged: true,
          iterations: 1,
          method: 'newton',
          maxResidualA: 1e-12,
          nodeVoltages: { out: 0 },
          branchCurrents: {},
          deviceVoltages: {},
        },
        traces: [
          {
            id: 'node:out',
            label: 'V(out)',
            targetType: 'node_voltage',
            targetKey: 'out',
            unit: 'V',
            values,
          },
        ],
        warnings: [],
        errors: [],
      },
    };

    const html = renderToStaticMarkup(
      React.createElement(WaveformProbeWindow, {
        open: true,
        circuitName: 'Harmonic Test',
        currentCircuitHash: 'abc12345',
        lastRun: run,
        isRunning: false,
        probeMode: false,
        probedTraceIds: ['node:out'],
        hiddenTraceIds: [],
        initialViewMode: 'fft',
        onToggleProbeMode: () => {},
        onAddTraceId: () => {},
        onRemoveTraceId: () => {},
        onToggleHideTraceId: () => {},
        onClearProbes: () => {},
        onRunSpice: () => {},
        onClose: () => {},
      })
    );
    expect(html).toContain('data-testid="waveform-fft-thd-gauge"');
    expect(html).toContain('data-testid="thd-gauge-arc"');
    expect(html).toContain('data-testid="thd-gauge-rating-badge"');
    expect(html).toContain('TOTAL HARMONIC DISTORTION');
    expect(html).toContain('Harmonics RMS');
    expect(html).toContain('Dominant Spur');
    expect(html).toContain('data-testid="waveform-fft-harmonics-table"');
    expect(html).toContain('Frequency');
    expect(html).toContain('dBV');
    expect(html).toContain('Phase (°)');
    expect(html).toContain('H1 (f₁)');
    expect(html).toContain('H3');
    expect(html).toMatch(/(88|89|90|91|92)\.\d°/);
  });
});
