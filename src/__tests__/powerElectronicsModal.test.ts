import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { PowerElectronicsModal } from '../components/PowerElectronicsModal';
import {
  FFT_SIGNAL_AVERAGING_OPTIONS,
  FFT_WINDOW_OPTIONS,
  FftWindowFunction,
  SpectrogramTimeSeriesBuffer,
  analyzeCircuitPowerHarmonics,
  applyFftWindow,
  averageHarmonicSpectraFrames,
  buildPowerFftCsv,
  buildPowerFftCsvFilename,
  clampSignalAveragingCount,
  computeFftPeakHoldEnvelope,
  computePeakBasedThd,
  computePowerSpectrogram,
  computeSignalAveragedSpectrum,
  computeSpectrumThdSummary,
  detectSpectrumPeaks,
  exactDftReal,
  analyzeSignalSpectrum,
  measureWaveform,
  validateReferenceSignal,
  extractFundamentalHarmonicMarkers,
  extractHighlightedHarmonicMultiples,
  extractPrimaryAndSecondaryPeaks,
  formatFrequencyCompact,
  measureFftHarmonicCursors,
  measureSpectrogramCursors,
  mergeFftPeakHoldSpectra,
  normalizeFftSignalAveragingMode,
  normalizeFftWindowFunction,
  parseHarmonicMultiplesSpec,
  resolveHarmonicMultipleOrders,
  simulatePvInverter,
  snapToNearestIntegerHarmonic,
  stepHarmonicCursorOrder,
} from '../engine/pvInverterAnalysis';
import { CIRCUIT_PRESETS } from '../presets/circuits';

function installMockWindow() {
  const store = new Map<string, string>();
  (globalThis as unknown as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => store.clear(),
    },
    addEventListener: () => {},
    removeEventListener: () => {},
  };
}

describe('Power Electronics Modal & Arbitrary-Length Coherent FFT Engine', () => {
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window;
  });

  it('exactDftReal computes zero-leakage Bluestein DFT on non-power-of-2 arbitrary sample sizes', () => {
    // 5 fundamental cycles sampled at 50 kHz for f1=50Hz -> N = 5000 (not power of 2)
    const cycles = 5;
    const N = 5000;
    const samples = new Float64Array(N);
    const v1Rms = 230;
    const v3Rms = 12;
    const v5Rms = 4.5;
    for (let i = 0; i < N; i++) {
      const th = (2 * Math.PI * cycles * i) / N;
      samples[i] =
        v1Rms * Math.SQRT2 * Math.sin(th) +
        v3Rms * Math.SQRT2 * Math.sin(3 * th + 0.35) +
        v5Rms * Math.SQRT2 * Math.cos(5 * th);
    }

    const { re, im } = exactDftReal(samples);
    const scale = Math.SQRT2 / N;
    const recV1 = Math.hypot(re[cycles], im[cycles]) * scale;
    const recV2 = Math.hypot(re[cycles * 2], im[cycles * 2]) * scale;
    const recV3 = Math.hypot(re[cycles * 3], im[cycles * 3]) * scale;
    const recV5 = Math.hypot(re[cycles * 5], im[cycles * 5]) * scale;

    expect(recV1).toBeCloseTo(230, 4);
    expect(recV2).toBeCloseTo(0, 6);
    expect(recV3).toBeCloseTo(12, 4);
    expect(recV5).toBeCloseTo(4.5, 4);

    // Also verify composite odd length N = 315 (3 cycles @ 105 pts/cyc)
    const nOdd = 315;
    const oddSamples = new Float64Array(nOdd);
    for (let i = 0; i < nOdd; i++) {
      const th = (2 * Math.PI * 3 * i) / nOdd;
      oddSamples[i] = 100 * Math.SQRT2 * Math.sin(th) + 10 * Math.SQRT2 * Math.sin(7 * th);
    }
    const oddDft = exactDftReal(oddSamples);
    expect(Math.hypot(oddDft.re[3], oddDft.im[3]) * (Math.SQRT2 / nOdd)).toBeCloseTo(100, 4);
    expect(Math.hypot(oddDft.re[21], oddDft.im[21]) * (Math.SQRT2 / nOdd)).toBeCloseTo(10, 4);
  });

  it('simulatePvInverter honors custom MTE 3201 FFT cycles, sampling frequency, and harmonics range', () => {
    const res50k = simulatePvInverter({
      fftWindowCycles: 5,
      fftSampleRateHz: 50000,
      maxHarmonicOrder: 250,
      tSimSec: 0.3,
    });

    expect(res50k.fftSize).toBe(5000);
    expect(res50k.metrics.fftWindowCycles).toBe(5);
    expect(res50k.metrics.fftSampleRateHz).toBe(50000);
    expect(res50k.metrics.tWinStartSec).toBeCloseTo(0.2, 4);
    expect(res50k.metrics.tWinEndSec).toBeCloseTo(0.3, 4);
    expect(res50k.metrics.fftHarmonicRange).toBe(250);
    expect(res50k.harmonicSpectrum).toHaveLength(250);
    expect(res50k.harmonicSpectrum[0].order).toBe(1);
    expect(res50k.harmonicSpectrum[0].freqHz).toBe(50);
    expect(res50k.harmonicSpectrum[0].vOutRms).toBeCloseTo(res50k.metrics.vOutFundRms, 1);
    expect(res50k.waveformPreview.length).toBeGreaterThanOrEqual(80);
  });

  it('applyFftWindow preserves exact coherent RMS amplitude and suppresses non-integer-cycle spectral leakage', () => {
    // 1. Coherent amplitude recovery across all supported windows (5 cycles -> adjacent harmonics 5 bins apart)
    const cycles = 5;
    const N = 2048;
    const coherent = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const th = (2 * Math.PI * cycles * i) / N;
      coherent[i] = 230 * Math.SQRT2 * Math.sin(th) + 12 * Math.SQRT2 * Math.sin(3 * th + 0.25);
    }

    const expectedGains: Record<FftWindowFunction, number> = {
      rectangular: 1.0,
      hanning: 0.5,
      hamming: 0.54,
      blackman: 0.42,
      blackman_harris: 0.35875,
      flattop: 0.21557895,
    };

    expect(normalizeFftWindowFunction('hann')).toBe('hanning');
    expect(normalizeFftWindowFunction('blackman')).toBe('blackman');
    expect(normalizeFftWindowFunction('unknown')).toBe('rectangular');

    for (const meta of FFT_WINDOW_OPTIONS) {
      const { windowed, coherentGain, enbwBins } = applyFftWindow(coherent, meta.id);
      expect(coherentGain).toBeCloseTo(expectedGains[meta.id], 4);
      expect(enbwBins).toBeCloseTo(meta.enbwBins, 1);

      const { re, im } = exactDftReal(windowed);
      const scale = Math.SQRT2 / (N * coherentGain);
      const recV1 = Math.hypot(re[cycles], im[cycles]) * scale;
      const recV3 = Math.hypot(re[cycles * 3], im[cycles * 3]) * scale;

      expect(recV1).toBeCloseTo(230, 2);
      expect(recV3).toBeCloseTo(12, 2);
    }

    // 2. Non-integer-cycle tone (5.35 cycles) -> verify far-bin spectral leakage reduction
    const leakyN = 1024;
    const leakyTone = new Float64Array(leakyN);
    for (let i = 0; i < leakyN; i++) {
      leakyTone[i] = 100 * Math.SQRT2 * Math.sin((2 * Math.PI * 5.35 * i) / leakyN);
    }

    const measureFarLeakageRms = (win: FftWindowFunction) => {
      const { windowed, coherentGain } = applyFftWindow(leakyTone, win);
      const { re, im } = exactDftReal(windowed);
      const scale = Math.SQRT2 / (leakyN * coherentGain);
      let maxFarBin = 0;
      for (let k = 25; k <= 200; k++) {
        const mag = Math.hypot(re[k], im[k]) * scale;
        if (mag > maxFarBin) maxFarBin = mag;
      }
      return maxFarBin;
    };

    const rectLeak = measureFarLeakageRms('rectangular');
    const hannLeak = measureFarLeakageRms('hanning');
    const hammLeak = measureFarLeakageRms('hamming');
    const blackmanLeak = measureFarLeakageRms('blackman');
    const bhLeak = measureFarLeakageRms('blackman_harris');

    expect(rectLeak).toBeGreaterThan(1.0);
    expect(hannLeak).toBeLessThan(rectLeak * 0.05);
    expect(hammLeak).toBeLessThan(rectLeak * 0.25);
    expect(blackmanLeak).toBeLessThan(hannLeak);
    expect(blackmanLeak).toBeLessThan(rectLeak * 0.01);
    expect(bhLeak).toBeLessThan(rectLeak * 0.002); // >50 dB suppression vs rectangular
  });

  it('propagates selected FFT window function through PV Inverter and Diode Rectifier harmonic reports', () => {
    const pvPreset = CIRCUIT_PRESETS.find((p) => p.id === 'pv_single_phase_inverter')!;
    const rectPreset = CIRCUIT_PRESETS.find((p) => p.id === 'ac_rectifier_scope_lab')!;

    for (const win of ['hanning', 'hamming', 'blackman', 'blackman_harris', 'flattop'] as const) {
      const pvRep = analyzeCircuitPowerHarmonics(
        pvPreset.data.components,
        pvPreset.data.connections,
        {
          f1Hz: 50,
          fftWindowCycles: 5,
          fftSampleRateHz: 50000,
          maxHarmonicOrder: 60,
          tSimSec: 0.3,
          windowFunction: win,
        }
      );
      expect(pvRep.fftSettings.windowFunction).toBe(win);
      expect(pvRep.summary.vFundRms).toBeGreaterThan(210);
      expect(pvRep.summary.vFundRms).toBeLessThan(235);
      expect(pvRep.harmonicSpectrum[0].vOutRms).toBeCloseTo(pvRep.summary.vFundRms, 1);
    }

    const rectHann = analyzeCircuitPowerHarmonics(
      rectPreset.data.components,
      rectPreset.data.connections,
      {
        f1Hz: 50,
        fftWindowCycles: 5,
        fftSampleRateHz: 25000,
        maxHarmonicOrder: 40,
        tSimSec: 0.3,
        windowFunction: 'hanning',
      }
    );
    expect(rectHann.fftSettings.windowFunction).toBe('hanning');
    expect(rectHann.summary.vFundRms).toBeGreaterThan(10);
    expect(rectHann.summary.thdCurrentPct).toBeGreaterThan(20);
  });

  it('detectSpectrumPeaks automatically identifies dominant harmonic and carrier peak frequencies', () => {
    expect(formatFrequencyCompact(50)).toBe('50 Hz');
    expect(formatFrequencyCompact(150)).toBe('150 Hz');
    expect(formatFrequencyCompact(10000)).toBe('10 kHz');
    expect(formatFrequencyCompact(19950)).toBe('19.95 kHz');
    expect(detectSpectrumPeaks([])).toEqual([]);

    const res = simulatePvInverter({
      deadTimeUs: 2,
      deadTimeComp: false,
      fftWindowCycles: 5,
      fftSampleRateHz: 81920,
      maxHarmonicOrder: 450,
    });

    // Low-order output spectrum: H1 (50 Hz) is Primary (#1), H3 (150 Hz) is Secondary (#2)
    const low50 = res.harmonicSpectrum.filter((pt) => pt.order <= 50);
    const outSummary = extractPrimaryAndSecondaryPeaks(low50, {
      channel: 'vOut',
      maxPeaks: 4,
      minOrderSpacing: 2,
    });
    const outPeaks = outSummary.peaks;
    expect(outPeaks.length).toBeGreaterThanOrEqual(2);
    expect(outPeaks[0].rank).toBe(1);
    expect(outPeaks[0].tier).toBe('primary');
    expect(outPeaks[0].tierLabel).toBe('Primary');
    expect(outPeaks[0].order).toBe(1);
    expect(outPeaks[0].freqLabel).toBe('50 Hz');
    expect(outSummary.primary?.order).toBe(1);
    expect(outPeaks[1].tier).toBe('secondary');
    expect(outPeaks[1].tierLabel).toBe('Secondary');
    expect(outPeaks[1].order).toBe(3);
    expect(outPeaks[1].freqLabel).toBe('150 Hz');
    expect(outSummary.secondary?.order).toBe(3);

    // Excluding fundamental promotes H3 (150 Hz) to Primary and H5 (250 Hz) to Secondary
    const noH1Summary = extractPrimaryAndSecondaryPeaks(
      low50.filter((pt) => pt.order > 1),
      { channel: 'vOut', maxPeaks: 4, minOrderSpacing: 2 }
    );
    const noH1Peaks = noH1Summary.peaks;
    expect(noH1Summary.primary?.order).toBe(3);
    expect(noH1Summary.primary?.tier).toBe('primary');
    expect(noH1Peaks[0].order).toBe(3);
    expect(noH1Peaks[0].freqHz).toBe(150);
    expect(noH1Summary.secondary?.tier).toBe('secondary');
    expect(noH1Peaks.some((p) => p.order === 5 && p.freqLabel === '250 Hz')).toBe(true);

    // Low-distortion filtered spectrum still detects a secondary peak below default 0.15% threshold
    const ultraCleanSynthetic = [
      { order: 1, freqHz: 60, vInvRms: 230, vInvPct: 100, vOutRms: 230, vOutPct: 100, iLoadRms: 8.7, iLoadPct: 100 },
      { order: 3, freqHz: 180, vInvRms: 0.4, vInvPct: 0.17, vOutRms: 0.09, vOutPct: 0.04, iLoadRms: 0.003, iLoadPct: 0.04 },
      { order: 5, freqHz: 300, vInvRms: 0.2, vInvPct: 0.09, vOutRms: 0.02, vOutPct: 0.01, iLoadRms: 0.001, iLoadPct: 0.01 },
    ];
    const cleanSummary = extractPrimaryAndSecondaryPeaks(ultraCleanSynthetic, { channel: 'vOut' });
    expect(cleanSummary.primary?.order).toBe(1);
    expect(cleanSummary.primary?.freqLabel).toBe('60 Hz');
    expect(cleanSummary.secondary?.order).toBe(3);
    expect(cleanSummary.secondary?.freqLabel).toBe('180 Hz');
    expect(cleanSummary.secondary?.tier).toBe('secondary');

    // Pre-filter unipolar SPWM spectrum highlights 2*fs (~20 kHz, around H399/H401) carrier sidebands
    const invPeaks = detectSpectrumPeaks(
      res.harmonicSpectrum.filter((pt) => pt.order > 1),
      { channel: 'vInv', maxPeaks: 4, minOrderSpacing: 2 }
    );
    expect(invPeaks.length).toBeGreaterThanOrEqual(2);
    expect(invPeaks.some((p) => p.freqHz >= 19000 && p.freqHz <= 21000)).toBe(true);

    // Enforces minOrderSpacing between selected peaks
    for (let i = 0; i < invPeaks.length; i++) {
      for (let j = i + 1; j < invPeaks.length; j++) {
        expect(Math.abs(invPeaks[i].order - invPeaks[j].order)).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('extractFundamentalHarmonicMarkers extracts f1 and its first three harmonics (2f1, 3f1, 4f1)', () => {
    expect(extractFundamentalHarmonicMarkers([])).toEqual([]);

    const res = simulatePvInverter({
      f1Hz: 50,
      deadTimeUs: 2,
      deadTimeComp: false,
      fftWindowCycles: 5,
      fftSampleRateHz: 50000,
      maxHarmonicOrder: 50,
    });

    const markers = extractFundamentalHarmonicMarkers(res.harmonicSpectrum, {
      channel: 'vOut',
      harmonicCount: 3,
    });
    expect(markers).toHaveLength(4);
    expect(markers.map((m) => m.order)).toEqual([1, 2, 3, 4]);
    expect(markers.map((m) => m.harmonicLabel)).toEqual(['f1', '2f1', '3f1', '4f1']);
    expect(markers.map((m) => m.freqLabel)).toEqual(['50 Hz', '100 Hz', '150 Hz', '200 Hz']);
    expect(markers[0].magnitudePct).toBeCloseTo(100, 1);
    expect(markers[2].magnitudePct).toBeGreaterThan(1.0); // dead-time 3rd harmonic

    // When fundamental is hidden/omitted from a slice, returns remaining harmonics cleanly
    const withoutH1 = extractFundamentalHarmonicMarkers(
      res.harmonicSpectrum.filter((pt) => pt.order > 1),
      { channel: 'iLoad', harmonicCount: 3 }
    );
    expect(withoutH1.map((m) => m.order)).toEqual([2, 3, 4]);
    expect(withoutH1.every((m) => m.channel === 'iLoad')).toBe(true);
  });

  it('computeSpectrumThdSummary calculates exact analytical THD-F, THD-R, harmonic RMS, and distortion factor', () => {
    expect(computeSpectrumThdSummary([]).rows).toEqual([]);

    // Analytical 3-4-5 triangle benchmark: V1=200 Vrms, V3=30 Vrms, V5=40 Vrms -> V_H=50 Vrms, THD-F=25.00%
    const synthetic = [
      { order: 1, freqHz: 50, vInvRms: 200, vInvPct: 100, vOutRms: 200, vOutPct: 100, iLoadRms: 10, iLoadPct: 100 },
      { order: 3, freqHz: 150, vInvRms: 60, vInvPct: 30, vOutRms: 30, vOutPct: 15, iLoadRms: 1.5, iLoadPct: 15 },
      { order: 5, freqHz: 250, vInvRms: 80, vInvPct: 40, vOutRms: 40, vOutPct: 20, iLoadRms: 2.0, iLoadPct: 20 },
    ];
    const sum = computeSpectrumThdSummary(synthetic, 'pv_inverter');
    expect(sum.fundamentalHz).toBe(50);
    expect(sum.harmonicCount).toBe(2);
    expect(sum.maxOrderEvaluated).toBe(5);
    expect(sum.rows).toHaveLength(3);

    const vOutRow = sum.rows.find((r) => r.channel === 'vOut')!;
    expect(vOutRow.fundamentalRms).toBeCloseTo(200, 3);
    expect(vOutRow.harmonicRms).toBeCloseTo(50, 3);
    expect(vOutRow.totalSpectralRms).toBeCloseTo(Math.hypot(200, 50), 2);
    expect(vOutRow.thdFPct).toBeCloseTo(25.0, 2);
    expect(vOutRow.thdRPct).toBeCloseTo((50 / Math.hypot(200, 50)) * 100, 2);
    expect(vOutRow.thd50Pct).toBeCloseTo(25.0, 2);
    expect(vOutRow.distortionFactor).toBeCloseTo(1 / Math.sqrt(1 + 0.25 * 0.25), 4);
    expect(vOutRow.dominantOrder).toBe(5);
    expect(vOutRow.dominantFreqLabel).toBe('250 Hz');
    expect(vOutRow.dominantPct).toBeCloseTo(20.0, 2);

    const vInvRow = sum.rows.find((r) => r.channel === 'vInv')!;
    expect(vInvRow.thdFPct).toBeCloseTo(50.0, 2); // sqrt(60^2 + 80^2) / 200 = 100 / 200 = 50%

    // Verify consistency against live PV inverter simulation
    const pvRes = simulatePvInverter({
      f1Hz: 50,
      deadTimeUs: 2,
      deadTimeComp: false,
      fftWindowCycles: 5,
      fftSampleRateHz: 50000,
      maxHarmonicOrder: 50,
    });
    const liveSummary = computeSpectrumThdSummary(pvRes.harmonicSpectrum, 'pv_inverter');
    const liveOut = liveSummary.rows.find((r) => r.channel === 'vOut')!;
    expect(liveOut.thd50Pct).toBeCloseTo(pvRes.metrics.vOutThd50Pct, 1);
    expect(liveOut.dominantOrder).toBe(3);
    expect(liveOut.dominantFreqLabel).toBe('150 Hz');
  });

  it('computePeakBasedThd calculates THD-F and THD-R directly from identified spectral peaks', () => {
    expect(computePeakBasedThd([]).thdPct).toBe(0);

    // 3-4-5 triangle peak benchmark: Primary H1 = 200 Vrms, Secondary H3 = 30 Vrms, P3 H5 = 40 Vrms -> Peak THD-F = 25.00%
    const synthetic = [
      { order: 1, freqHz: 50, vInvRms: 200, vInvPct: 100, vOutRms: 200, vOutPct: 100, iLoadRms: 10, iLoadPct: 100 },
      { order: 3, freqHz: 150, vInvRms: 60, vInvPct: 30, vOutRms: 30, vOutPct: 15, iLoadRms: 1.5, iLoadPct: 15 },
      { order: 5, freqHz: 250, vInvRms: 80, vInvPct: 40, vOutRms: 40, vOutPct: 20, iLoadRms: 2.0, iLoadPct: 20 },
    ];
    const peaks = detectSpectrumPeaks(synthetic, { channel: 'vOut', maxPeaks: 5, minOrderSpacing: 2 });
    const peakThd = computePeakBasedThd(peaks);
    expect(peakThd.peakCount).toBe(3);
    expect(peakThd.primaryPeak?.order).toBe(1);
    expect(peakThd.harmonicPeaks.map((p) => p.order)).toEqual([5, 3]);
    expect(peakThd.harmonicPeaksRms).toBeCloseTo(50, 3);
    expect(peakThd.thdPct).toBeCloseTo(25.0, 2);
    expect(peakThd.thdRPct).toBeCloseTo((50 / Math.hypot(200, 50)) * 100, 2);
    expect(peakThd.usingTrueFundamentalRef).toBe(false);

    // When H1 is hidden (e.g. Hide H1 toggle), fundamentalRmsOverride preserves exact THD vs H1
    const noH1Peaks = detectSpectrumPeaks(synthetic.slice(1), {
      channel: 'vOut',
      maxPeaks: 5,
      minOrderSpacing: 2,
    });
    const peakThdNoH1 = computePeakBasedThd(noH1Peaks, { fundamentalRmsOverride: 200 });
    expect(peakThdNoH1.usingTrueFundamentalRef).toBe(true);
    expect(peakThdNoH1.harmonicPeaks.map((p) => p.order)).toEqual([5, 3]);
    expect(peakThdNoH1.thdPct).toBeCloseTo(25.0, 2);

    // Single fundamental peak with no harmonic peaks yields 0% THD
    const singlePeakThd = computePeakBasedThd(peaks.slice(0, 1));
    expect(singlePeakThd.thdPct).toBe(0);
    expect(singlePeakThd.thdRPct).toBe(0);
    expect(singlePeakThd.harmonicPeaks).toHaveLength(0);
  });

  it('buildPowerFftCsv serializes spectral frequencies, RMS/%/dBc magnitudes, window metadata, and THD headers', () => {
    const pvPreset = CIRCUIT_PRESETS.find((p) => p.id === 'pv_single_phase_inverter')!;
    const pvReport = analyzeCircuitPowerHarmonics(
      pvPreset.data.components,
      pvPreset.data.connections,
      {
        f1Hz: 50,
        fftWindowCycles: 5,
        fftSampleRateHz: 50000,
        maxHarmonicOrder: 50,
        tSimSec: 0.3,
        windowFunction: 'hanning',
      }
    );

    const fullCsv = buildPowerFftCsv(pvReport, { circuitLabel: pvPreset.title });
    const lines = fullCsv.split('\n');
    expect(lines[0]).toBe('# MechaSim Power Electronics & FFT Spectral Export');
    expect(fullCsv).toContain('WindowFn=Hanning (Hann)');
    expect(fullCsv).toContain('THD_F_VOut_Pct=');

    const headerIdx = lines.findIndex((l) => l.startsWith('Order,Freq_Hz,'));
    expect(headerIdx).toBeGreaterThan(0);
    expect(lines[headerIdx]).toBe(
      'Order,Freq_Hz,V_PreFilter_Vrms,V_PreFilter_Pct,V_PreFilter_dBc,V_Out_Vrms,V_Out_Pct,V_Out_dBc,I_Load_Arms,I_Load_Pct,I_Load_dBc'
    );

    const dataRows = lines.slice(headerIdx + 1);
    expect(dataRows).toHaveLength(pvReport.harmonicSpectrum.length);

    // Verify H1 row has 11 columns, 50 Hz frequency, 100% fundamental, 0.00 dBc
    const h1Cols = dataRows[0].split(',');
    expect(h1Cols).toHaveLength(11);
    expect(Number(h1Cols[0])).toBe(1);
    expect(Number(h1Cols[1])).toBe(50);
    expect(Number(h1Cols[6])).toBeCloseTo(100, 1);
    expect(Number(h1Cols[7])).toBeCloseTo(0, 2);

    // Verify filtered slice export respects custom spectrum subset & scope label
    const slicedCsv = buildPowerFftCsv(pvReport, {
      circuitLabel: pvPreset.title,
      spectrum: pvReport.harmonicSpectrum.slice(0, 10),
      scopeLabel: 'Low-Order (H1-H10)',
    });
    expect(slicedCsv).toContain('# Scope: Low-Order (H1-H10) (10 bins)');
    const slicedLines = slicedCsv.split('\n');
    const slicedHeaderIdx = slicedLines.findIndex((l) => l.startsWith('Order,Freq_Hz,'));
    expect(slicedLines.slice(slicedHeaderIdx + 1)).toHaveLength(10);

    // Verify sanitized filename builder
    const fname = buildPowerFftCsvFilename('PV Inverter / Lab 1', pvReport, 'low50');
    expect(fname).toBe('fft-spectrum-pv-inverter-lab-1-50hz-5cyc-hanning-low50.csv');
  });

  it('analyzeCircuitPowerHarmonics handles PV Inverter, Diode Rectifier, and non-power fallback', () => {
    const pvPreset = CIRCUIT_PRESETS.find((p) => p.id === 'pv_single_phase_inverter')!;
    const rectPreset = CIRCUIT_PRESETS.find((p) => p.id === 'ac_rectifier_scope_lab')!;
    const hydPreset = CIRCUIT_PRESETS.find((p) => p.id === 'hydraulic_double_acting')!;

    const pvReport = analyzeCircuitPowerHarmonics(
      pvPreset.data.components,
      pvPreset.data.connections,
      { f1Hz: 50, fftWindowCycles: 5, fftSampleRateHz: 50000, maxHarmonicOrder: 60, tSimSec: 0.3 }
    );
    expect(pvReport.hasPowerStage).toBe(true);
    expect(pvReport.topologyKind).toBe('pv_inverter');
    expect(pvReport.fftSettings.fftSize).toBe(5000);
    expect(pvReport.fftSettings.freqResolutionHz).toBe(10);
    expect(pvReport.summary.vSecondaryRms).toBeGreaterThan(210);
    expect(pvReport.summary.vSecondaryRms).toBeLessThan(235);
    expect(pvReport.summary.thdSecondaryPct).toBeLessThan(5);

    const pvCompensated = analyzeCircuitPowerHarmonics(
      pvPreset.data.components,
      pvPreset.data.connections,
      { f1Hz: 50, fftWindowCycles: 5, fftSampleRateHz: 50000, maxHarmonicOrder: 60, tSimSec: 0.3 },
      { ma: 0.865 }
    );
    expect(pvCompensated.metrics?.targetVoltageOk).toBe(true);
    expect(pvCompensated.summary.vSecondaryRms).toBeGreaterThan(218.5);
    expect(pvCompensated.summary.vSecondaryRms).toBeLessThan(241.5);

    // Bipolar comparison override has significantly higher pre-filter / unfiltered THD than Unipolar (Q3)
    const pvBipolar = analyzeCircuitPowerHarmonics(
      pvPreset.data.components,
      pvPreset.data.connections,
      { f1Hz: 50, fftWindowCycles: 5, fftSampleRateHz: 50000, maxHarmonicOrder: 60, tSimSec: 0.3 },
      { scheme: 'bipolar', filterEnabled: false }
    );
    expect(pvBipolar.metrics?.scheme).toBe('bipolar');
    expect(pvBipolar.metrics!.vInvThdPct).toBeGreaterThan(pvReport.metrics!.vInvThdPct);
    expect(pvBipolar.metrics!.vOutThdPct).toBeGreaterThan(75);

    const rectReport = analyzeCircuitPowerHarmonics(
      rectPreset.data.components,
      rectPreset.data.connections,
      { f1Hz: 50, fftWindowCycles: 3, fftSampleRateHz: 25000, maxHarmonicOrder: 40, tSimSec: 0.3 }
    );
    expect(rectReport.hasPowerStage).toBe(true);
    expect(rectReport.topologyKind).toBe('diode_rectifier');
    expect(rectReport.harmonicSpectrum.length).toBeGreaterThanOrEqual(30);
    expect(rectReport.summary.thdCurrentPct).toBeGreaterThan(20);

    const hydReport = analyzeCircuitPowerHarmonics(
      hydPreset.data.components,
      hydPreset.data.connections,
      { f1Hz: 50, fftWindowCycles: 5, fftSampleRateHz: 50000, maxHarmonicOrder: 50, tSimSec: 0.3 }
    );
    expect(hydReport.hasPowerStage).toBe(false);
    expect(hydReport.topologyKind).toBe('none');
  });

  it('keeps the requested RMS voltage consistent for sine, square, triangle and sawtooth sources', () => {
    const rectPreset = CIRCUIT_PRESETS.find((p) => p.id === 'ac_rectifier_scope_lab')!;
    const source = rectPreset.data.components.find((c) => c.type === 'ac_source')!;
    const load = rectPreset.data.components.find((c) => c.type === 'resistor')!;

    for (const waveform of ['sine', 'square', 'triangle', 'sawtooth']) {
      const components = [
        { ...source, properties: { ...source.properties, voltage: 120, freq_hz: 60, waveform } },
        { ...load, properties: { ...load.properties, resistance: 100 } },
      ];
      const report = analyzeCircuitPowerHarmonics(components, [], {
        f1Hz: 60,
        fftWindowCycles: 5,
        fftSampleRateHz: 12000,
        maxHarmonicOrder: 40,
        tSimSec: 0.2,
      });

      expect(report.hasPowerStage).toBe(true);
      expect(report.summary.vPrimaryRms).toBeCloseTo(120, 1);
    }
  });

  it('interprets Function Generator amplitude_v as peak amplitude for all supported waveforms', () => {
    const preset = CIRCUIT_PRESETS.find((p) => p.id === 'multisim_opamp_scope')!;
    const source = preset.data.components.find((c) => c.type === 'function_generator')!;
    const expectedRms: Record<string, number> = {
      sine: 120 / Math.SQRT2,
      square: 120,
      triangle: 120 / Math.sqrt(3),
      sawtooth: 120 / Math.sqrt(3),
    };

    for (const [waveform, expected] of Object.entries(expectedRms)) {
      const component = {
        ...source,
        properties: {
          ...source.properties,
          amplitude_v: 120,
          freq_hz: 60,
          waveform,
        },
      };
      const report = analyzeCircuitPowerHarmonics([component], [], {
        f1Hz: 60,
        fftWindowCycles: 5,
        fftSampleRateHz: 12000,
        maxHarmonicOrder: 40,
        tSimSec: 0.2,
      });

      expect(report.hasPowerStage, waveform).toBe(true);
      expect(report.summary.vPrimaryRms, waveform).toBeCloseTo(expected, 1);
    }
  });

  it('keeps function-generator DC offset out of THD-F while measuring true RMS', () => {
    const preset = CIRCUIT_PRESETS.find((p) => p.id === 'multisim_opamp_scope')!;
    const source = preset.data.components.find((component) => component.type === 'function_generator')!;
    const report = analyzeCircuitPowerHarmonics([{
      ...source,
      properties: {
        ...source.properties,
        amplitude_v: 120,
        offset_v: 25,
        freq_hz: 60,
        waveform: 'sine',
      },
    }], [], {
      f1Hz: 60,
      fftWindowCycles: 5,
      fftSampleRateHz: 12000,
      maxHarmonicOrder: 40,
      tSimSec: 0.2,
    });
    expect(report.waveformMeasurements?.primary.mean).toBeCloseTo(25, 1);
    expect(report.waveformMeasurements?.primary.acRms).toBeCloseTo(120 / Math.SQRT2, 1);
    expect(report.waveformMeasurements?.primary.rms).toBeCloseTo(Math.sqrt(25 ** 2 + (120 / Math.SQRT2) ** 2), 1);
    expect(report.summary.thdPrimaryPct).toBeLessThan(0.5);
    expect(report.spectralPeaks?.[0].peaks.some((peak) => peak.harmonicType === 'fundamental')).toBe(true);
  });

  it('analyses balanced three-phase source voltages with correct phase and line RMS values', () => {
    const rectPreset = CIRCUIT_PRESETS.find((p) => p.id === 'ac_rectifier_scope_lab')!;
    const source = rectPreset.data.components.find((component) => component.type === 'ac_source')!;
    const threePhaseSource = {
      ...source,
      type: 'three_phase_source',
      properties: { ...source.properties, voltage: 400, freq_hz: 50, running: true },
    };
    const report = analyzeCircuitPowerHarmonics([threePhaseSource], [], {
      f1Hz: 50,
      fftWindowCycles: 5,
      fftSampleRateHz: 50000,
      maxHarmonicOrder: 50,
      tSimSec: 0.3,
    });
    const threePhase = report.threePhaseAnalysis!;

    expect(report.hasPowerStage).toBe(true);
    expect(report.topologyKind).toBe('three_phase');
    expect(report.topologyLabel).toContain('3-Φ');
    expect(threePhase.lineToLineRatedRmsV).toBeCloseTo(400, 6);
    expect(threePhase.phaseToNeutralRatedRmsV).toBeCloseTo(400 / Math.sqrt(3), 6);
    expect(threePhase.phases.L1.voltage.rms).toBeCloseTo(400 / Math.sqrt(3), 2);
    expect(threePhase.phases.L2.phaseAngleDeg).toBe(-120);
    expect(threePhase.phases.L3.phaseAngleDeg).toBe(-240);
    expect(threePhase.lineVoltages['L1-L2'].rms).toBeCloseTo(400, 2);
    expect(threePhase.lineVoltages['L2-L3'].rms).toBeCloseTo(400, 2);
    expect(threePhase.lineVoltages['L3-L1'].rms).toBeCloseTo(400, 2);
    expect(threePhase.loadModel).toBe('ideal-source-only');
    expect(threePhase.phases.L1.current.rms).toBe(0);
    expect(report.summary.pLoadW).toBe(0);
    expect(report.fftSettings.fftSize).toBeGreaterThan(0);
    expect(report.harmonicSpectrum[0].vInvRms).toBeCloseTo(400 / Math.sqrt(3), 2);
    expect(report.spectralPeaks?.[0].peaks.some((peak) => peak.harmonicType === 'fundamental')).toBe(true);
  });

  it('calculates three-phase star-resistive load current, active power and neutral imbalance', () => {
    const rectPreset = CIRCUIT_PRESETS.find((p) => p.id === 'ac_rectifier_scope_lab')!;
    const source = rectPreset.data.components.find((component) => component.type === 'ac_source')!;
    const resistor = rectPreset.data.components.find((component) => component.type === 'resistor')!;
    const threePhaseSource = {
      ...source,
      id: 'tp',
      type: 'three_phase_source',
      properties: { ...source.properties, voltage: 400, freq_hz: 50, running: true },
    };
    const resistors = (['L1', 'L2', 'L3'] as const).map((phase, index) => ({
      ...resistor,
      id: `r${phase}`,
      properties: { ...resistor.properties, resistance: index === 0 ? 100 : 100 },
    }));
    const connections = (['L1', 'L2', 'L3'] as const).flatMap((phase) => [
      { id: `${phase}_a`, from_component: 'tp', from_port: phase, to_component: `r${phase}`, to_port: '1', points: [] },
      { id: `${phase}_n`, from_component: `r${phase}`, from_port: '2', to_component: 'tp', to_port: 'N', points: [] },
    ]);
    const balanced = analyzeCircuitPowerHarmonics([threePhaseSource, ...resistors], connections, {
      f1Hz: 50, fftWindowCycles: 5, fftSampleRateHz: 50000, maxHarmonicOrder: 50, tSimSec: 0.3,
    });
    expect(balanced.threePhaseAnalysis?.loadModel).toBe('star-resistive');
    expect(balanced.threePhaseAnalysis?.phases.L1.current.rms).toBeCloseTo((400 / Math.sqrt(3)) / 100, 2);
    expect(balanced.threePhaseAnalysis?.totalActivePowerW).toBeCloseTo(1600, 0);
    expect(balanced.threePhaseAnalysis?.powerFactor).toBeCloseTo(1, 4);
    expect(balanced.threePhaseAnalysis?.neutralCurrent.rms).toBeCloseTo(0, 4);

    const unbalancedResistors = resistors.map((component, index) => ({
      ...component,
      properties: { ...component.properties, resistance: [100, 200, 400][index] },
    }));
    const unbalanced = analyzeCircuitPowerHarmonics([threePhaseSource, ...unbalancedResistors], connections, {
      f1Hz: 50, fftWindowCycles: 5, fftSampleRateHz: 50000, maxHarmonicOrder: 50, tSimSec: 0.3,
    });
    expect(unbalanced.threePhaseAnalysis?.neutralCurrent.rms).toBeGreaterThan(0.5);
  });

  it('measures AC RMS separately from DC offset and validates time-aligned reference waveforms', () => {
    const samples = new Float64Array(1024);
    for (let i = 0; i < samples.length; i++) {
      samples[i] = 3 + Math.SQRT2 * Math.sin(2 * Math.PI * i / samples.length);
    }
    const metrics = measureWaveform(samples);
    expect(metrics.mean).toBeCloseTo(3, 5);
    expect(metrics.acRms).toBeCloseTo(1, 3);
    expect(metrics.rms).toBeCloseTo(Math.sqrt(10), 3);
    expect(metrics.formFactor).toBeGreaterThan(1);
    expect(metrics.crestFactor).toBeGreaterThan(1);

    const comparison = validateReferenceSignal(samples, 1024, samples, 1024, 0.1);
    expect(comparison.passed).toBe(true);
    expect(comparison.rmse).toBeCloseTo(0, 6);
    expect(comparison.correlation).toBeCloseTo(1, 6);

    const shifted = Float64Array.from(samples, (value, index) => samples[(index + 128) % samples.length]);
    expect(validateReferenceSignal(shifted, 1024, samples, 1024, 0.1).passed).toBe(false);
  });

  it('classifies switching carriers, PWM sidebands and interharmonics separately', async () => {
    const { analyzeSignalSpectrum } = await import('../engine/pvInverterAnalysis');
    const sampleRateHz = 8192;
    const samples = new Float64Array(sampleRateHz);
    for (let i = 0; i < samples.length; i++) {
      const t = i / sampleRateHz;
      samples[i] =
        100 * Math.SQRT2 * Math.sin(2 * Math.PI * 50 * t) +
        10 * Math.SQRT2 * Math.sin(2 * Math.PI * 1030 * t) +
        5 * Math.SQRT2 * Math.sin(2 * Math.PI * 980 * t) +
        4 * Math.SQRT2 * Math.sin(2 * Math.PI * 1080 * t) +
        3 * Math.SQRT2 * Math.sin(2 * Math.PI * 317 * t);
    }
    const result = analyzeSignalSpectrum(samples, sampleRateHz, 50, 'rectangular', 80, 1030);
    expect(result.peaks.some((peak) => peak.harmonicType === 'fundamental')).toBe(true);
    expect(result.peaks.some((peak) => peak.harmonicType === 'switching' && Math.abs(peak.frequencyHz - 1030) < 1)).toBe(true);
    expect(result.peaks.some((peak) => peak.harmonicType === 'sideband' && Math.abs(peak.frequencyHz - 980) < 1)).toBe(true);
    expect(result.peaks.some((peak) => peak.harmonicType === 'sideband' && Math.abs(peak.frequencyHz - 1080) < 1)).toBe(true);
    expect(result.peaks.some((peak) => peak.harmonicType === 'interharmonic' && Math.abs(peak.frequencyHz - 317) < 1)).toBe(true);
  });

  it('renders the three-phase FFT instrument and its waveform measurements', () => {
    installMockWindow();
    const rectPreset = CIRCUIT_PRESETS.find((p) => p.id === 'ac_rectifier_scope_lab')!;
    const source = rectPreset.data.components.find((component) => component.type === 'ac_source')!;
    const threePhaseSource = {
      ...source,
      type: 'three_phase_source',
      properties: { ...source.properties, voltage: 400, freq_hz: 50 },
    };
    const html = renderToStaticMarkup(
      React.createElement(PowerElectronicsModal, {
        open: true,
        circuitName: 'Three Phase Test',
        components: [threePhaseSource],
        connections: [],
        onClose: () => {},
        onLoadPreset: () => {},
      })
    );
    expect(html).toContain('fft-three-phase-analysis');
    expect(html).toContain('Line-to-line RMS');
    expect(html).toContain('L1 · 0°');
    expect(html).toContain('Detailed spectral peak classification');
  });

  it('keeps rectifier FFT results finite when the load RC time constant is below the solver step', () => {
    const rectPreset = CIRCUIT_PRESETS.find((p) => p.id === 'ac_rectifier_scope_lab')!;
    const stressedComponents = rectPreset.data.components.map((component) => {
      if (component.type === 'capacitor') {
        return { ...component, properties: { ...component.properties, capacitance_uf: 1 } };
      }
      if (component.type === 'resistor') {
        return { ...component, properties: { ...component.properties, resistance: 1 } };
      }
      if (component.type === 'ac_source') {
        return { ...component, properties: { ...component.properties, voltage: 120 } };
      }
      return component;
    });
    const report = analyzeCircuitPowerHarmonics(stressedComponents, rectPreset.data.connections, {
      f1Hz: 50,
      fftWindowCycles: 3,
      fftSampleRateHz: 25000,
      maxHarmonicOrder: 40,
      tSimSec: 0.3,
    });
    const measured = [
      report.summary.vPrimaryRms,
      report.summary.vSecondaryRms,
      report.summary.iLoadRms,
      report.summary.iLoadPk,
      report.summary.pLoadW,
      ...report.harmonicSpectrum.flatMap((point) => [
        point.vInvRms,
        point.vOutRms,
        point.iLoadRms,
      ]),
    ];

    expect(report.topologyKind).toBe('diode_rectifier');
    expect(measured.every(Number.isFinite)).toBe(true);
    expect(report.summary.vSecondaryRms).toBeGreaterThan(0);
    expect(report.summary.vSecondaryRms).toBeLessThan(200);
  });

  it('labels non-PV FFT output as measured data rather than passing unspecified assignment limits', () => {
    const rectPreset = CIRCUIT_PRESETS.find((p) => p.id === 'ac_rectifier_scope_lab')!;
    const html = renderToStaticMarkup(
      React.createElement(PowerElectronicsModal, {
        open: true,
        circuitName: rectPreset.title,
        components: rectPreset.data.components,
        connections: rectPreset.data.connections,
        onClose: () => {},
        onLoadPreset: () => {},
      })
    );

    expect(html).toContain('Measured results:');
    expect(html).toContain('Measurement only · no assignment limits');
    expect(html).not.toContain('Assignment Spec Targets Met:');
    expect(html).not.toContain('≤ 5% PASS');
  });

  it('keeps advanced FFT controls collapsed by default', () => {
    const pvPreset = CIRCUIT_PRESETS.find((p) => p.id === 'pv_single_phase_inverter')!;
    const html = renderToStaticMarkup(
      React.createElement(PowerElectronicsModal, {
        open: true,
        circuitName: pvPreset.title,
        components: pvPreset.data.components,
        connections: pvPreset.data.connections,
        onClose: () => {},
        onLoadPreset: () => {},
      })
    );

    expect(html).toContain('data-testid="power-fft-advanced-toggle"');
    expect(html).toMatch(/data-testid="power-fft-advanced-spectrum-controls" class="hidden"/);
    expect(html).toMatch(/class="hidden"[^>]*data-testid="fft-advanced-range"/);
  });
  it('PowerElectronicsModal renders FFT fields and Recharts harmonic container via SSR when open', () => {
    const pvPreset = CIRCUIT_PRESETS.find((p) => p.id === 'pv_single_phase_inverter')!;
    const noop = () => {};

    const closedHtml = renderToStaticMarkup(
      React.createElement(PowerElectronicsModal, {
        open: false,
        circuitName: pvPreset.title,
        components: pvPreset.data.components,
        connections: pvPreset.data.connections,
        onClose: noop,
        onLoadPreset: noop,
      })
    );
    expect(closedHtml).toBe('');

    const openHtml = renderToStaticMarkup(
      React.createElement(PowerElectronicsModal, {
        open: true,
        circuitName: pvPreset.title,
        components: pvPreset.data.components,
        connections: pvPreset.data.connections,
        onClose: noop,
        onLoadPreset: noop,
        defaultShowPeakMarkers: true,
      })
    );
    expect(openHtml).toContain('data-testid="power-electronics-modal"');
    expect(openHtml).toContain('data-testid="power-circuit-select"');
    expect(openHtml).toContain('data-testid="fft-f1-input"');
    expect(openHtml).toContain('data-testid="fft-cycles-input"');
    expect(openHtml).toContain('data-testid="fft-samplerate-input"');
    expect(openHtml).toContain('data-testid="fft-max-order-input"');
    expect(openHtml).toContain('data-testid="fft-tsim-input"');
    expect(openHtml).toContain('data-testid="fft-window-select"');
    expect(openHtml).toContain('data-testid="power-spectrum-window-select"');
    expect(openHtml).toContain('Rectangular (Uniform)');
    expect(openHtml).toContain('Hanning (Hann)');
    expect(openHtml).toContain('Hamming');
    expect(openHtml).toContain('Blackman');
    expect(openHtml).toContain('Blackman-Harris (4-Term)');
    expect(openHtml).toContain('Flat-Top (5-Term)');
    expect(openHtml).toContain('Window: Hann');
    expect(openHtml).toContain('Window: Blackman');
    expect(openHtml).toContain('Win=Rect');
    expect(openHtml).toContain('data-testid="power-fft-metadata"');
    expect(openHtml).toContain('data-testid="power-chart-legend"');
    expect(openHtml).toContain('data-testid="power-recharts-container"');
    expect(openHtml).toContain('data-testid="power-view-gates-btn"');
    expect(openHtml).toContain('data-testid="power-quick-scenarios"');
    expect(openHtml).toContain('data-testid="power-unit-db"');
    expect(openHtml).toContain('data-testid="power-peaks-toggle-btn"');
    expect(openHtml).toContain('data-testid="power-primary-secondary-peaks"');
    expect(openHtml).toContain('data-testid="power-primary-peak-readout"');
    expect(openHtml).toContain('data-testid="power-secondary-peak-readout"');
    expect(openHtml).toContain('data-testid="power-peak-thd-display"');
    expect(openHtml).toContain('data-testid="power-peak-thd-value"');
    expect(openHtml).toContain('Peak THD:');
    expect(openHtml).toContain('Peak-Est. THD =');
    expect(openHtml).toContain('Primary (1°)');
    expect(openHtml).toContain('Secondary (2°)');
    expect(openHtml).toContain('1° Primary');
    expect(openHtml).toContain('2° Secondary');
    expect(openHtml).toContain('data-testid="power-harmonics-toggle-btn"');
    expect(openHtml).toContain('f1–4f1');
    expect(openHtml).not.toContain('data-testid="power-fundamental-harmonics-bar"');
    expect(openHtml).toContain('data-testid="power-peak-markers-bar"');
    expect(openHtml).toContain('data-testid="power-peak-marker-1"');
    expect(openHtml).toContain('data-testid="power-peak-marker-3"');
    expect(openHtml).toContain('Detected Peaks');
    expect(openHtml).toContain('50 Hz');
    expect(openHtml).toContain('150 Hz');
    expect(openHtml).toContain('data-testid="power-thd-summary-section"');
    expect(openHtml).toContain('data-testid="power-thd-summary-table"');
    expect(openHtml).toContain('data-testid="power-thd-row-vOut"');
    expect(openHtml).toContain('data-testid="power-thd-row-vInv"');
    expect(openHtml).toContain('data-testid="power-thd-row-iLoad"');
    expect(openHtml).toContain('Total Harmonic Distortion (THD) Summary');
    expect(openHtml).toContain('THD-F (%)');
    expect(openHtml).toContain('THD-R (%)');
    expect(openHtml).toContain('Dist. Factor');
    expect(openHtml).toContain('data-testid="power-copy-summary-btn"');
    expect(openHtml).toContain('data-testid="power-export-csv-btn"');
    expect(openHtml).toContain('data-testid="power-spectrum-export-csv-btn"');
    expect(openHtml).toContain('Export FFT CSV');
    expect(openHtml).toContain('Export CSV');
    expect(openHtml).toContain('data-testid="power-tray-diag-tab"');
    expect(openHtml).toContain('Filter Atten');
    expect(openHtml).toContain('overflow-x-auto');
    expect(openHtml).toContain('Power FFT Workbench');
    expect(openHtml).toContain('FFT bin spacing');
    expect(openHtml).toContain('Record resolution');
    expect(openHtml).toContain('Harmonic Component Breakdown');

    // When fundamental + first 3 harmonics toggle is active, renders f1–4f1 legend & marker strip
    const harmonicsOnHtml = renderToStaticMarkup(
      React.createElement(PowerElectronicsModal, {
        open: true,
        circuitName: pvPreset.title,
        components: pvPreset.data.components,
        connections: pvPreset.data.connections,
        onClose: noop,
        onLoadPreset: noop,
        defaultShowHarmonicMarkers: true,
      })
    );
    expect(harmonicsOnHtml).toContain('data-testid="power-fundamental-harmonics-bar"');
    expect(harmonicsOnHtml).toContain('data-testid="power-harmonic-marker-1"');
    expect(harmonicsOnHtml).toContain('data-testid="power-harmonic-marker-2"');
    expect(harmonicsOnHtml).toContain('data-testid="power-harmonic-marker-3"');
    expect(harmonicsOnHtml).toContain('data-testid="power-harmonic-marker-4"');
    expect(harmonicsOnHtml).toContain('Harmonics (f1–4f1)');
    expect(harmonicsOnHtml).toContain('100 Hz');
    expect(harmonicsOnHtml).toContain('200 Hz');
  });

  it('highlights THD > 5% and V3/V1 > 1% indicators in error tokens while passing circuits render ok targets met', () => {
    const pvPreset = CIRCUIT_PRESETS.find((p) => p.id === 'pv_single_phase_inverter')!;
    const noop = () => {};

    // 1. Filtered PV inverter with ideal switches (dead_time_us = 0) meets THDv <= 5% and V3/V1 <= 1%
    const idealComps = pvPreset.data.components.map((c) =>
      c.id === 'vsi_bridge' ? { ...c, properties: { ...c.properties, dead_time_us: 0 } } : c
    );
    const passHtml = renderToStaticMarkup(
      React.createElement(PowerElectronicsModal, {
        open: true,
        circuitName: `${pvPreset.title} (Ideal)`,
        components: idealComps,
        connections: pvPreset.data.connections,
        onClose: noop,
        onLoadPreset: noop,
      })
    );
    expect(passHtml).toContain('data-testid="power-spec-compliance-indicator"');
    expect(passHtml).toContain('Assignment Spec Targets Met:');
    expect(passHtml).toContain('≤ 5% PASS');
    expect(passHtml).toContain('V3 ≤ 1% OK');
    expect(passHtml).not.toContain('Spec Limit Exceeded:');
    expect(passHtml).not.toContain('bg-[var(--fs-err-soft)]');

    // 2. Unfiltered circuit (LC filter bypassed) exceeds THD > 5% -> error compliance banner + error THD cell
    const unfilteredComps = pvPreset.data.components.map((c) =>
      c.id === 'sw_filter' ? { ...c, properties: { ...c.properties, actuated: false } } : c
    );
    const thdFailHtml = renderToStaticMarkup(
      React.createElement(PowerElectronicsModal, {
        open: true,
        circuitName: `${pvPreset.title} (Unfiltered)`,
        components: unfilteredComps,
        connections: pvPreset.data.connections,
        onClose: noop,
        onLoadPreset: noop,
      })
    );
    expect(thdFailHtml).toContain('Spec Limit Exceeded:');
    expect(thdFailHtml).toContain('&gt; 5% FAIL');
    expect(thdFailHtml).toContain('border-[var(--fs-err-border)] bg-[var(--fs-err-soft)]');
    expect(thdFailHtml).toContain('text-[var(--fs-err-text)]');

    // 3. Practical dead time (td = 2 µs) keeps THDv <= 5% (~3.2%) while pushing V3/V1 > 1% (~2.37%) -> error compliance banner + error V3 cell
    const v3FailHtml = renderToStaticMarkup(
      React.createElement(PowerElectronicsModal, {
        open: true,
        circuitName: pvPreset.title,
        components: pvPreset.data.components,
        connections: pvPreset.data.connections,
        onClose: noop,
        onLoadPreset: noop,
      })
    );
    expect(v3FailHtml).toContain('Spec Limit Exceeded:');
    expect(v3FailHtml).toContain('≤ 5% PASS');
    expect(v3FailHtml).toContain('V3 &gt; 1% FAIL');
    expect(v3FailHtml).toContain('td-Comp: OFF');
    expect(v3FailHtml).toContain('text-[var(--fs-err-text)]');

    // 4. Enabling active dead-time compensation (dead_time_comp: true) at td=2us, ma=0.8132 passes all targets
    const compPassComps = pvPreset.data.components.map((c) =>
      c.id === 'vsi_bridge'
        ? { ...c, properties: { ...c.properties, dead_time_us: 2, mod_index: 0.8132, dead_time_comp: true } }
        : c
    );
    const compPassHtml = renderToStaticMarkup(
      React.createElement(PowerElectronicsModal, {
        open: true,
        circuitName: `${pvPreset.title} (Compensated)`,
        components: compPassComps,
        connections: pvPreset.data.connections,
        onClose: noop,
        onLoadPreset: noop,
      })
    );
    expect(compPassHtml).toContain('Assignment Spec Targets Met:');
    expect(compPassHtml).toContain('V3 ≤ 1% OK');
    expect(compPassHtml).toContain('td-Comp: ON');
    expect(compPassHtml).not.toContain('Spec Limit Exceeded:');
  });

  it('App header exposes Power FFT and standalone PCB triggers cleanly without the Main Workbench switcher bar', () => {
    installMockWindow();
    const html = renderToStaticMarkup(React.createElement(App));
    expect(html).toContain('data-testid="header-open-power-fft-btn"');
    expect(html).toContain('data-testid="header-open-pcb-btn"');
    expect(html).toContain('data-testid="open-cheatsheet-modal-btn"');
    expect(html).not.toContain('data-testid="main-workbench-switcher-bar"');
    expect(html).not.toContain('data-testid="main-embedded-spice-fft-stage"');
    expect(html).toContain('Power FFT');
  });

  it('computePowerSpectrogram and measureSpectrogramCursors resolve transient harmonic events and cursor measurements', () => {
    // 1. Construct a synthetic time-series buffer where a 3rd harmonic (150 Hz) burst occurs in the first half
    //    and a 5th harmonic (250 Hz) burst occurs in the second half.
    const f1Hz = 50;
    const samplesPerCycle = 128;
    const sampleRateHz = f1Hz * samplesPerCycle;
    const totalCycles = 12;
    const totalSamples = totalCycles * samplesPerCycle;
    const vOut: number[] = new Array(totalSamples);
    const vInv: number[] = new Array(totalSamples);
    const iLoad: number[] = new Array(totalSamples);
    const sqrt2 = Math.SQRT2;

    for (let i = 0; i < totalSamples; i++) {
      const t = i / sampleRateHz;
      const w1 = 2 * Math.PI * f1Hz * t;
      const inFirstHalf = t < 0.12;
      const h3Rms = inFirstHalf ? 30 : 2;
      const h5Rms = inFirstHalf ? 2 : 40;
      const sample =
        100 * sqrt2 * Math.sin(w1) +
        h3Rms * sqrt2 * Math.sin(3 * w1) +
        h5Rms * sqrt2 * Math.sin(5 * w1);
      vOut[i] = sample;
      vInv[i] = sample;
      iLoad[i] = sample / 10;
    }

    const buffer: SpectrogramTimeSeriesBuffer = {
      f1Hz,
      sampleRateHz,
      samplesPerCycle,
      totalDurationSec: totalCycles / f1Hz,
      vOut,
      vInv,
      iLoad,
    };

    const spec = computePowerSpectrogram(buffer, {
      channel: 'vOut',
      windowFunction: 'hanning',
      windowCycles: 2,
      frameCount: 16,
      maxHarmonicOrder: 15,
      transientProfile: 'raw_stft',
    });

    expect(spec.frames.length).toBe(16);
    expect(spec.orders[0]).toBe(1);
    expect(spec.orders).toContain(3);
    expect(spec.orders).toContain(5);
    expect(spec.transientEvent).not.toBeNull();

    // Measure early time cursor (frame 1 -> inside first half where H3 = 30 Vrms, 30%)
    const earlyH3 = measureSpectrogramCursors(spec, {
      timeFrameIndex: 1,
      harmonicOrder: 3,
      deltaTimeFrameIndex: 13,
      deltaHarmonicOrder: 3,
    });
    expect(earlyH3.order).toBe(3);
    expect(earlyH3.freqHz).toBe(150);
    expect(earlyH3.magnitudeRms).toBeCloseTo(30, 0);
    expect(earlyH3.magnitudePct).toBeCloseTo(30, 0);
    expect(earlyH3.deltaReadout).not.toBeNull();
    // In late frame 13, H3 dropped from 30% to ~2%, so deltaPct is roughly -28%
    expect(earlyH3.deltaReadout!.deltaPct).toBeLessThan(-20);
    expect(earlyH3.deltaReadout!.deltaTimeMs).toBeGreaterThan(100);

    // Measure late time cursor (frame 13 -> inside second half where H5 = 40 Vrms, 40%)
    const lateH5 = measureSpectrogramCursors(spec, {
      timeFrameIndex: 13,
      harmonicOrder: 5,
    });
    expect(lateH5.order).toBe(5);
    expect(lateH5.freqHz).toBe(250);
    expect(lateH5.magnitudeRms).toBeCloseTo(40, 0);
    expect(lateH5.magnitudePct).toBeCloseTo(40, 0);
    expect(lateH5.freqTemporalStats.peakPct).toBeGreaterThan(35);
    expect(lateH5.freqTemporalStats.transientCrestFactor).toBeGreaterThan(1.3);
    expect(lateH5.timeProfileAtFreq.length).toBe(16);
    expect(lateH5.spectrumSliceAtTime.length).toBe(spec.orders.length);
  });

  it('renders PowerElectronicsModal Spectrogram view (2D heatmap and 3D waterfall) with interactive time and frequency cursors', () => {
    const pvPreset = CIRCUIT_PRESETS.find((p) => p.id === 'pv_single_phase_inverter');
    expect(pvPreset).toBeDefined();
    if (!pvPreset) return;

    const noop = () => {};
    const heatmapHtml = renderToStaticMarkup(
      React.createElement(PowerElectronicsModal, {
        open: true,
        circuitName: pvPreset.title,
        components: pvPreset.data.components,
        connections: pvPreset.data.connections,
        onClose: noop,
        onLoadPreset: noop,
        defaultChartView: 'spectrogram',
        defaultSpectrogramMode: 'heatmap',
      })
    );

    expect(heatmapHtml).toContain('data-testid="power-view-spectrogram-btn"');
    expect(heatmapHtml).toContain('data-testid="power-spectrogram-mode-toggle"');
    expect(heatmapHtml).toContain('data-testid="power-spectrogram-transient-select"');
    expect(heatmapHtml).toContain('data-testid="power-spectrogram-cursor-bar"');
    expect(heatmapHtml).toContain('data-testid="power-spectrogram-time-cursor-input"');
    expect(heatmapHtml).toContain('data-testid="power-spectrogram-freq-cursor-select"');
    expect(heatmapHtml).toContain('data-testid="power-spectrogram-c1-readout"');
    expect(heatmapHtml).toContain('data-testid="power-spectrogram-delta-readout"');
    expect(heatmapHtml).toContain('data-testid="power-spectrogram-svg"');
    expect(heatmapHtml).toContain('data-mode="heatmap"');
    expect(heatmapHtml).toContain('data-testid="spectrogram-time-cursor-line"');
    expect(heatmapHtml).toContain('data-testid="spectrogram-freq-cursor-line"');
    expect(heatmapHtml).toContain('data-testid="spectrogram-cursor-crosshair"');
    expect(heatmapHtml).toContain('data-testid="power-spectrogram-cursor-profiles"');
    expect(heatmapHtml).toContain('data-testid="power-spectrogram-time-profile-svg"');
    expect(heatmapHtml).toContain('data-testid="power-spectrogram-freq-slice-svg"');

    const waterfallHtml = renderToStaticMarkup(
      React.createElement(PowerElectronicsModal, {
        open: true,
        circuitName: pvPreset.title,
        components: pvPreset.data.components,
        connections: pvPreset.data.connections,
        onClose: noop,
        onLoadPreset: noop,
        defaultChartView: 'spectrogram',
        defaultSpectrogramMode: 'waterfall',
      })
    );

    expect(waterfallHtml).toContain('data-mode="waterfall"');
    expect(waterfallHtml).toContain('data-testid="spectrogram-waterfall-active-ridge"');
    expect(waterfallHtml).toContain('3D Waterfall STFT');
  });

  it('parses integer multiples specs, resolves preset orders, and calculates highlighted multiple distortion shares and group THD', () => {
    expect(parseHarmonicMultiplesSpec('3, 5, 7-11, 15f1, H17', 25)).toEqual([
      3, 5, 7, 8, 9, 10, 11, 15, 17,
    ]);
    expect(resolveHarmonicMultipleOrders('odd', '', 11)).toEqual([3, 5, 7, 9, 11]);
    expect(resolveHarmonicMultipleOrders('even', '', 10)).toEqual([2, 4, 6, 8, 10]);
    expect(resolveHarmonicMultipleOrders('triplen', '', 15)).toEqual([3, 6, 9, 12, 15]);
    expect(resolveHarmonicMultipleOrders('first10', '', 25)).toEqual([
      2, 3, 4, 5, 6, 7, 8, 9, 10,
    ]);
    expect(resolveHarmonicMultipleOrders('off', '3, 5', 25)).toEqual([]);

    // Analytical 3-4-5 benchmark: V1 = 100 V, V3 = 30 V, V5 = 40 V -> Total THD = 50%
    const synthSpectrum = [
      { order: 1, freqHz: 50, vInvRms: 100, vInvPct: 100, vOutRms: 100, vOutPct: 100, iLoadRms: 10, iLoadPct: 100 },
      { order: 2, freqHz: 100, vInvRms: 0, vInvPct: 0, vOutRms: 0, vOutPct: 0, iLoadRms: 0, iLoadPct: 0 },
      { order: 3, freqHz: 150, vInvRms: 30, vInvPct: 30, vOutRms: 30, vOutPct: 30, iLoadRms: 3, iLoadPct: 30 },
      { order: 4, freqHz: 200, vInvRms: 0, vInvPct: 0, vOutRms: 0, vOutPct: 0, iLoadRms: 0, iLoadPct: 0 },
      { order: 5, freqHz: 250, vInvRms: 40, vInvPct: 40, vOutRms: 40, vOutPct: 40, iLoadRms: 4, iLoadPct: 40 },
    ];

    const summary = extractHighlightedHarmonicMultiples(synthSpectrum, {
      mode: 'custom',
      customSpec: '3, 5',
      maxOrder: 25,
    });

    expect(summary.fundamentalHz).toBe(50);
    expect(summary.fundamentalRms).toBe(100);
    expect(summary.orders).toEqual([3, 5]);
    expect(summary.items).toHaveLength(2);
    expect(summary.items[0].order).toBe(3);
    expect(summary.items[0].multipleLabel).toBe('3×f1');
    expect(summary.items[0].distortionSharePct).toBeCloseTo(36, 4);
    expect(summary.items[1].order).toBe(5);
    expect(summary.items[1].multipleLabel).toBe('5×f1');
    expect(summary.items[1].distortionSharePct).toBeCloseTo(64, 4);
    expect(summary.groupThdPct).toBeCloseTo(50, 4);
    expect(summary.totalHarmonicThdPct).toBeCloseTo(50, 4);
    expect(summary.groupShareOfTotalThdPct).toBeCloseTo(100, 4);
  });

  it('renders integer multiple highlighting controls, distortion level strip, and custom multiple input in PowerElectronicsModal', () => {
    const pvPreset = CIRCUIT_PRESETS.find((p) => p.id === 'pv_single_phase_inverter');
    expect(pvPreset).toBeDefined();
    if (!pvPreset) return;

    const noop = () => {};
    const oddHtml = renderToStaticMarkup(
      React.createElement(PowerElectronicsModal, {
        open: true,
        circuitName: pvPreset.title,
        components: pvPreset.data.components,
        connections: pvPreset.data.connections,
        onClose: noop,
        onLoadPreset: noop,
        defaultChartView: 'spectrum',
        defaultHighlightMultiplesMode: 'odd',
      })
    );

    expect(oddHtml).toContain('data-testid="power-harmonic-multiples-select"');
    expect(oddHtml).toContain('data-testid="power-legend-harmonic-multiples"');
    expect(oddHtml).toContain('data-testid="power-highlighted-multiples-bar"');
    expect(oddHtml).toContain('data-testid="power-highlighted-multiples-thd"');
    expect(oddHtml).toContain('data-testid="power-highlighted-multiples-thd-value"');
    expect(oddHtml).toContain('data-testid="power-harmonic-multiple-chip-3"');
    expect(oddHtml).toContain('data-testid="power-harmonic-multiple-chip-5"');
    expect(oddHtml).toContain('3×f1');
    expect(oddHtml).toContain('5×f1');

    const customHtml = renderToStaticMarkup(
      React.createElement(PowerElectronicsModal, {
        open: true,
        circuitName: pvPreset.title,
        components: pvPreset.data.components,
        connections: pvPreset.data.connections,
        onClose: noop,
        onLoadPreset: noop,
        defaultChartView: 'spectrum',
        defaultHighlightMultiplesMode: 'custom',
        defaultCustomMultiplesSpec: '3, 5, 7, 11',
      })
    );

    expect(customHtml).toContain('data-testid="power-harmonic-multiples-custom-input"');
    expect(customHtml).toContain('value="3, 5, 7, 11"');
    expect(customHtml).toContain('data-testid="power-harmonic-multiple-chip-11"');
  });

  it('computes exact RMS, Vector (coherent phase), Exponential, and Peak-Hold signal averaging across adjustable N samples', () => {
    expect(FFT_SIGNAL_AVERAGING_OPTIONS.map((o) => o.id)).toEqual([
      'off',
      'rms',
      'vector',
      'exponential',
      'peak_hold',
    ]);
    expect(normalizeFftSignalAveragingMode('welch')).toBe('rms');
    expect(normalizeFftSignalAveragingMode('coherent')).toBe('vector');
    expect(normalizeFftSignalAveragingMode('ema')).toBe('exponential');
    expect(clampSignalAveragingCount(0, 8)).toBe(1);
    expect(clampSignalAveragingCount(120, 8)).toBe(64);

    // 2-frame analytical benchmark:
    // - Order 1 (50 Hz): coherent 100 V at phase 0 in both frames
    // - Order 3 (150 Hz): coherent 20 V at phase 0 in both frames
    // - Order 5 (250 Hz): non-synchronous noise of 10 V at phase 0 in frame 0 and phase π (180°) in frame 1
    // - Order 7 (350 Hz): fluctuating amplitude 6 V in frame 0 and 8 V in frame 1 (phase 0)
    const frames = [
      [
        { order: 1, freqHz: 50, vInvRms: 100, vInvPhaseRad: 0, vOutRms: 100, vOutPhaseRad: 0, iLoadRms: 10, iLoadPhaseRad: 0 },
        { order: 3, freqHz: 150, vInvRms: 20, vInvPhaseRad: 0, vOutRms: 20, vOutPhaseRad: 0, iLoadRms: 2, iLoadPhaseRad: 0 },
        { order: 5, freqHz: 250, vInvRms: 10, vInvPhaseRad: 0, vOutRms: 10, vOutPhaseRad: 0, iLoadRms: 1, iLoadPhaseRad: 0 },
        { order: 7, freqHz: 350, vInvRms: 6, vInvPhaseRad: 0, vOutRms: 6, vOutPhaseRad: 0, iLoadRms: 0.6, iLoadPhaseRad: 0 },
      ],
      [
        { order: 1, freqHz: 50, vInvRms: 100, vInvPhaseRad: 0, vOutRms: 100, vOutPhaseRad: 0, iLoadRms: 10, iLoadPhaseRad: 0 },
        { order: 3, freqHz: 150, vInvRms: 20, vInvPhaseRad: 0, vOutRms: 20, vOutPhaseRad: 0, iLoadRms: 2, iLoadPhaseRad: 0 },
        { order: 5, freqHz: 250, vInvRms: 10, vInvPhaseRad: Math.PI, vOutRms: 10, vOutPhaseRad: Math.PI, iLoadRms: 1, iLoadPhaseRad: Math.PI },
        { order: 7, freqHz: 350, vInvRms: 8, vInvPhaseRad: 0, vOutRms: 8, vOutPhaseRad: 0, iLoadRms: 0.8, iLoadPhaseRad: 0 },
      ],
    ];

    // 1. RMS (Power) Averaging:
    // H5 = sqrt((10^2 + 10^2)/2) = 10 V
    // H7 = sqrt((6^2 + 8^2)/2) = sqrt(100/2) = 7.071 V
    const rmsRes = averageHarmonicSpectraFrames(frames, { mode: 'rms', averagingCount: 2 });
    expect(rmsRes.metrics.effectiveFrames).toBe(2);
    expect(rmsRes.metrics.snrGainDb).toBeCloseTo(5 * Math.log10(2), 2);
    expect(rmsRes.spectrum.find((p) => p.order === 3)?.vOutRms).toBeCloseTo(20, 3);
    expect(rmsRes.spectrum.find((p) => p.order === 5)?.vOutRms).toBeCloseTo(10, 3);
    expect(rmsRes.spectrum.find((p) => p.order === 7)?.vOutRms).toBeCloseTo(Math.SQRT1_2 * 10, 3);

    // 2. Vector (Coherent Phase) Averaging:
    // H3 coherent in-phase -> (20 + 20)/2 = 20 V
    // H5 anti-phase noise (0 vs π) -> |(10 + 10*e^(jπ))/2| = 0 V (complete coherent noise cancellation!)
    // H7 in-phase -> (6 + 8)/2 = 7 V
    const vecRes = averageHarmonicSpectraFrames(frames, { mode: 'vector', averagingCount: 2 });
    expect(vecRes.metrics.effectiveFrames).toBe(2);
    expect(vecRes.metrics.snrGainDb).toBeCloseTo(10 * Math.log10(2), 2);
    expect(vecRes.spectrum.find((p) => p.order === 3)?.vOutRms).toBeCloseTo(20, 3);
    expect(vecRes.spectrum.find((p) => p.order === 5)?.vOutRms).toBeCloseTo(0, 3);
    expect(vecRes.spectrum.find((p) => p.order === 7)?.vOutRms).toBeCloseTo(7, 3);

    // 3. Peak-Hold Envelope:
    // H7 = max(6, 8) = 8 V
    const pkRes = averageHarmonicSpectraFrames(frames, { mode: 'peak_hold', averagingCount: 2 });
    expect(pkRes.spectrum.find((p) => p.order === 7)?.vOutRms).toBeCloseTo(8, 3);

    // 4. Multi-sample dynamic ensemble smoothing (N=16 vs N=2)
    const baseSpec = [
      { order: 1, freqHz: 50, vInvRms: 230, vInvPct: 100, vOutRms: 230, vOutPct: 100, iLoadRms: 10, iLoadPct: 100 },
      { order: 2, freqHz: 100, vInvRms: 0.1, vInvPct: 0.043, vOutRms: 0.05, vOutPct: 0.022, iLoadRms: 0.002, iLoadPct: 0.02 },
      { order: 3, freqHz: 150, vInvRms: 5.0, vInvPct: 2.174, vOutRms: 2.5, vOutPct: 1.087, iLoadRms: 0.11, iLoadPct: 1.1 },
      { order: 4, freqHz: 200, vInvRms: 0.1, vInvPct: 0.043, vOutRms: 0.05, vOutPct: 0.022, iLoadRms: 0.002, iLoadPct: 0.02 },
    ];
    const dynVec2 = computeSignalAveragedSpectrum(baseSpec, { mode: 'vector', averagingCount: 2 });
    const dynVec16 = computeSignalAveragedSpectrum(baseSpec, { mode: 'vector', averagingCount: 16 });
    expect(dynVec16.metrics.snrGainDb).toBeGreaterThan(dynVec2.metrics.snrGainDb);
    expect(dynVec16.metrics.noiseFloorAfterPct).toBeLessThan(dynVec16.metrics.noiseFloorBeforePct);
  });

  it('renders Signal Averaging mode selectors, adjustable sample count controls, and telemetry strip in PowerElectronicsModal', () => {
    const pvPreset = CIRCUIT_PRESETS.find((p) => p.id === 'pv_single_phase_inverter');
    expect(pvPreset).toBeDefined();
    if (!pvPreset) return;

    const noop = () => {};
    const html = renderToStaticMarkup(
      React.createElement(PowerElectronicsModal, {
        open: true,
        circuitName: pvPreset.title,
        components: pvPreset.data.components,
        connections: pvPreset.data.connections,
        onClose: noop,
        onLoadPreset: noop,
        defaultChartView: 'spectrum',
        defaultAveragingMode: 'vector',
        defaultAveragingCount: 16,
      })
    );

    expect(html).toContain('data-testid="fft-averaging-mode-select"');
    expect(html).toContain('data-testid="fft-averaging-count-slider"');
    expect(html).toContain('data-testid="fft-averaging-count-input"');
    expect(html).toContain('data-testid="fft-averaging-preset-16"');
    expect(html).toContain('data-testid="power-spectrum-averaging-mode-select"');
    expect(html).toContain('data-testid="power-spectrum-averaging-count-input"');
    expect(html).toContain('data-testid="power-legend-signal-averaging"');
    expect(html).toContain('data-testid="power-signal-averaging-bar"');
    expect(html).toContain('data-testid="power-signal-averaging-mode-badge"');
    expect(html).toContain('data-testid="power-signal-averaging-snr-gain"');
    expect(html).toContain('data-testid="power-signal-averaging-variance-reduction"');
    expect(html).toContain('data-testid="power-signal-averaging-noise-floor"');
    expect(html).toContain('data-testid="power-averaging-overlay-toggle"');
    expect(html).toContain('Vector (Coherent Phase) · N = 16 Samples');
  });

  it('snaps FFT cursors to integer harmonics of the fundamental frequency and computes exact frequencies and relative magnitude differences', () => {
    const syntheticSpectrum = [
      { order: 1, freqHz: 50, vInvRms: 220, vInvPct: 100, vOutRms: 200, vOutPct: 100, iLoadRms: 10, iLoadPct: 100 },
      { order: 2, freqHz: 100, vInvRms: 4.4, vInvPct: 2, vOutRms: 2, vOutPct: 1, iLoadRms: 0.1, iLoadPct: 1 },
      { order: 3, freqHz: 150, vInvRms: 44, vInvPct: 20, vOutRms: 20, vOutPct: 10, iLoadRms: 1.0, iLoadPct: 10 },
      { order: 4, freqHz: 200, vInvRms: 2.2, vInvPct: 1, vOutRms: 1, vOutPct: 0.5, iLoadRms: 0.05, iLoadPct: 0.5 },
      { order: 5, freqHz: 250, vInvRms: 22, vInvPct: 10, vOutRms: 10, vOutPct: 5, iLoadRms: 0.5, iLoadPct: 5 },
    ];

    // Continuous frequency query (162 Hz) snaps to nearest integer harmonic H3 (3 * 50 Hz = 150 Hz)
    const snappedH3 = snapToNearestIntegerHarmonic(syntheticSpectrum, {
      targetFreqHz: 162,
      fundamentalHz: 50,
      snapFilter: 'all',
    });
    expect(snappedH3?.order).toBe(3);
    expect(snappedH3?.freqHz).toBe(150);

    // Odd-only snap filter snaps 110 Hz (between H1=50 Hz and H3=150 Hz, closer to 150 Hz) to H3
    const snappedOdd = snapToNearestIntegerHarmonic(syntheticSpectrum, {
      targetFreqHz: 110,
      fundamentalHz: 50,
      snapFilter: 'odd',
    });
    expect(snappedOdd?.order).toBe(3);

    // Even-only snap filter snaps 185 Hz (near H4=200 Hz) to nearest even integer harmonic H4
    const snappedEven = snapToNearestIntegerHarmonic(syntheticSpectrum, {
      targetFreqHz: 185,
      fundamentalHz: 50,
      snapFilter: 'even',
    });
    expect(snappedEven?.order).toBe(4);
    expect(snappedEven?.freqHz).toBe(200);

    // Stepping integer harmonic cursor orders with odd filter
    expect(stepHarmonicCursorOrder(syntheticSpectrum, 1, 1, 'odd')).toBe(3);
    expect(stepHarmonicCursorOrder(syntheticSpectrum, 3, 1, 'odd')).toBe(5);
    expect(stepHarmonicCursorOrder(syntheticSpectrum, 5, -1, 'odd')).toBe(3);

    // Full harmonic cursor measurement between C1 = H1 (50 Hz, 200 V) and C2 = H3 (150 Hz, 20 V)
    const measurement = measureFftHarmonicCursors(syntheticSpectrum, {
      channel: 'vOut',
      cursor1Order: 1,
      cursor2Order: 3,
      snapFilter: 'all',
    });

    expect(measurement.fundamentalHz).toBe(50);
    expect(measurement.fundamentalRms).toBe(200);
    expect(measurement.cursor1?.order).toBe(1);
    expect(measurement.cursor1?.freqHz).toBe(50);
    expect(measurement.cursor1?.magnitudeRms).toBe(200);
    expect(measurement.cursor1?.diffFromFundamentalDb).toBeCloseTo(0, 5);

    expect(measurement.cursor2?.order).toBe(3);
    expect(measurement.cursor2?.freqHz).toBe(150);
    expect(measurement.cursor2?.magnitudeRms).toBe(20);
    expect(measurement.cursor2?.magnitudePct).toBeCloseTo(10, 5);
    expect(measurement.cursor2?.diffFromFundamentalRms).toBeCloseTo(-180, 5);
    expect(measurement.cursor2?.diffFromFundamentalPct).toBeCloseTo(-90, 5);
    expect(measurement.cursor2?.diffFromFundamentalDb).toBeCloseTo(-20, 4);

    // Relative difference Δ(C2 vs C1)
    expect(measurement.delta).not.toBeNull();
    expect(measurement.delta?.deltaOrder).toBe(2);
    expect(measurement.delta?.deltaFreqHz).toBe(100);
    expect(measurement.delta?.freqRatio).toBeCloseTo(3, 5);
    expect(measurement.delta?.deltaRms).toBeCloseTo(-180, 5);
    expect(measurement.delta?.deltaPctPoints).toBeCloseTo(-90, 5);
    expect(measurement.delta?.relativeDiffPctOfC1).toBeCloseTo(-90, 5);
    expect(measurement.delta?.magnitudeRatioC2ToC1).toBeCloseTo(0.1, 5);
    expect(measurement.delta?.deltaDb).toBeCloseTo(-20, 4);

    // Per-harmonic relative table verifies relative differences against H1 and C1
    const rowH5 = measurement.harmonicRows.find((r) => r.order === 5);
    expect(rowH5).toBeDefined();
    expect(rowH5?.freqHz).toBe(250);
    expect(rowH5?.deltaVsH1Db).toBeCloseTo(-26.02, 2);
    expect(rowH5?.deltaVsC1Db).toBeCloseTo(-26.02, 2);
  });

  it('renders interactive FFT harmonic cursor controls, C1/C2 readouts, delta badge, and per-harmonic relative strip in PowerElectronicsModal', () => {
    const pvPreset = CIRCUIT_PRESETS.find((p) => p.id === 'pv_single_phase_inverter');
    expect(pvPreset).toBeDefined();
    if (!pvPreset) return;

    const noop = () => {};
    const html = renderToStaticMarkup(
      React.createElement(PowerElectronicsModal, {
        open: true,
        circuitName: pvPreset.title,
        components: pvPreset.data.components,
        connections: pvPreset.data.connections,
        onClose: noop,
        onLoadPreset: noop,
        defaultChartView: 'spectrum',
        defaultShowFftHarmonicCursors: true,
        defaultFftCursor1Order: 1,
        defaultFftCursor2Order: 3,
      })
    );

    expect(html).toContain('data-testid="power-fft-cursors-toggle-btn"');
    expect(html).toContain('data-testid="power-legend-fft-cursors"');
    expect(html).toContain('data-testid="power-fft-harmonic-cursor-bar"');
    expect(html).toContain('data-testid="power-fft-cursor-snap-filter"');
    expect(html).toContain('data-testid="power-fft-cursor-c1-select"');
    expect(html).toContain('data-testid="power-fft-cursor-c1-slider"');
    expect(html).toContain('data-testid="power-fft-cursor-c1-readout"');
    expect(html).toContain('data-testid="power-fft-cursor-c2-select"');
    expect(html).toContain('data-testid="power-fft-cursor-c2-slider"');
    expect(html).toContain('data-testid="power-fft-cursor-c2-readout"');
    expect(html).toContain('data-testid="power-fft-cursor-delta-readout"');
    expect(html).toContain('data-testid="power-fft-harmonic-diff-strip"');
    expect(html).toContain('data-testid="power-fft-cursor-harmonic-chip-1"');
    expect(html).toContain('data-testid="power-fft-cursor-harmonic-chip-3"');
    expect(html).toContain('data-testid="power-fft-cursor-harmonic-chip-5"');
  });

  it('uses single-sided RMS scaling correctly at the Nyquist bin and ignores invalid waveform samples', () => {
    const sampleRateHz = 8000;
    const sampleCount = 1024;
    const nyquistSamples = Float64Array.from(
      { length: sampleCount },
      (_, index) => 12 * Math.cos(Math.PI * index)
    );
    const spectrum = analyzeSignalSpectrum(
      nyquistSamples,
      sampleRateHz,
      1000,
      'rectangular',
      4
    );
    expect(spectrum.harmonics.find((point) => point.order === 4)?.vInvRms).toBeCloseTo(12, 5);

    const measured = measureWaveform([1, Number.NaN, 3, Number.POSITIVE_INFINITY]);
    expect(measured.sampleCount).toBe(2);
    expect(measured.mean).toBe(2);
    expect(measured.rms).toBeCloseTo(Math.sqrt(5), 6);
    expect(measured.positivePeak).toBe(3);
    expect(measured.negativePeak).toBe(1);

    const invalidOnly = measureWaveform([Number.NaN, Number.POSITIVE_INFINITY]);
    expect(invalidOnly.sampleCount).toBe(0);
    expect(invalidOnly.rms).toBe(0);
    expect(Number.isFinite(invalidOnly.crestFactor)).toBe(true);
  });

  it('tracks and latches the Peak Hold maximum magnitude reached for every frequency bin across the simulation run', () => {
    const steadySpectrum = [
      { order: 1, freqHz: 50, vInvRms: 230, vInvPct: 100, vOutRms: 200, vOutPct: 100, iLoadRms: 10, iLoadPct: 100 },
      { order: 2, freqHz: 100, vInvRms: 2.3, vInvPct: 1, vOutRms: 1.0, vOutPct: 0.5, iLoadRms: 0.05, iLoadPct: 0.5 },
      { order: 3, freqHz: 150, vInvRms: 23, vInvPct: 10, vOutRms: 6.0, vOutPct: 3.0, iLoadRms: 0.3, iLoadPct: 3.0 },
      { order: 5, freqHz: 250, vInvRms: 11.5, vInvPct: 5, vOutRms: 4.0, vOutPct: 2.0, iLoadRms: 0.2, iLoadPct: 2.0 },
    ];
    const earlierBurstFrame = [
      { order: 1, freqHz: 50, vInvRms: 235, vInvPct: 102.174, vOutRms: 208, vOutPct: 104, iLoadRms: 10.4, iLoadPct: 104 },
      { order: 2, freqHz: 100, vInvRms: 2.0, vInvPct: 0.87, vOutRms: 0.8, vOutPct: 0.4, iLoadRms: 0.04, iLoadPct: 0.4 },
      { order: 3, freqHz: 150, vInvRms: 46, vInvPct: 20, vOutRms: 20.0, vOutPct: 10.0, iLoadRms: 1.0, iLoadPct: 10.0 },
      { order: 5, freqHz: 250, vInvRms: 9.0, vInvPct: 3.9, vOutRms: 3.0, vOutPct: 1.5, iLoadRms: 0.15, iLoadPct: 1.5 },
    ];

    // 1. mergeFftPeakHoldSpectra retains bin-by-bin maxima across frames
    const merged = mergeFftPeakHoldSpectra(earlierBurstFrame, steadySpectrum);
    expect(merged.find((b) => b.order === 1)?.vOutRms).toBe(208);
    expect(merged.find((b) => b.order === 2)?.vOutRms).toBe(1.0); // steady frame was higher on H2
    expect(merged.find((b) => b.order === 3)?.vOutRms).toBe(20.0); // burst frame was higher on H3
    expect(merged.find((b) => b.order === 5)?.vOutRms).toBe(4.0); // steady frame was higher on H5

    // 2. computeFftPeakHoldEnvelope tracks maximum magnitude for every frequency bin over the run
    const summary = computeFftPeakHoldEnvelope(steadySpectrum, {
      historySpectra: [earlierBurstFrame],
      channel: 'vOut',
      f1Hz: 50,
      tSimSec: 0.3,
      includeStartupTransient: false,
    });

    expect(summary.runDurationMs).toBe(300);
    expect(summary.bins).toHaveLength(4);
    for (const bin of summary.bins) {
      expect(bin.maxRms).toBeGreaterThanOrEqual(bin.currentRms);
      expect(bin.maxPct).toBeGreaterThanOrEqual(bin.currentPct);
      expect(bin.overshootRatio).toBeGreaterThanOrEqual(1);
    }

    const binH3 = summary.byOrder[3];
    expect(binH3.currentRms).toBe(6.0);
    expect(binH3.maxRms).toBe(20.0);
    expect(binH3.currentPct).toBe(3.0);
    expect(binH3.maxPct).toBe(10.0);
    expect(binH3.deltaRms).toBeCloseTo(14.0, 3);
    expect(binH3.deltaPct).toBeCloseTo(7.0, 3);
    expect(binH3.deltaDb).toBeCloseTo(20 * Math.log10(20 / 6), 2);
    expect(summary.dominantTransientBin?.order).toBe(3);
    expect(summary.peakHoldThdPct).toBeGreaterThan(summary.currentThdPct);

    // 3. Full simulation run with STFT time series tracks real sliding-window maxima across [0, tSimSec]
    const pvSim = simulatePvInverter({ tSimSec: 0.2, fftWindowCycles: 5 });
    const runEnvelope = computeFftPeakHoldEnvelope(pvSim.harmonicSpectrum, {
      timeSeries: pvSim.stftTimeSeries,
      channel: 'vOut',
      f1Hz: pvSim.metrics.f1Hz,
      tSimSec: pvSim.metrics.tSimSec,
      includeStartupTransient: true,
    });
    expect(runEnvelope.bins.length).toBe(pvSim.harmonicSpectrum.length);
    expect(runEnvelope.framesEvaluated).toBeGreaterThan(1);
    expect(runEnvelope.peakHoldThdPct).toBeGreaterThanOrEqual(runEnvelope.currentThdPct);
  });

  it('renders Peak Hold controls, legend badge, per-bin envelope strip, and table column in PowerElectronicsModal', () => {
    const pvPreset = CIRCUIT_PRESETS.find((p) => p.id === 'pv_single_phase_inverter');
    expect(pvPreset).toBeDefined();
    if (!pvPreset) return;

    const noop = () => {};
    const html = renderToStaticMarkup(
      React.createElement(PowerElectronicsModal, {
        open: true,
        circuitName: pvPreset.title,
        components: pvPreset.data.components,
        connections: pvPreset.data.connections,
        onClose: noop,
        onLoadPreset: noop,
        defaultChartView: 'spectrum',
        defaultShowPeakHold: true,
      })
    );

    expect(html).toContain('data-testid="power-fft-peak-hold-toggle-btn"');
    expect(html).toContain('data-testid="power-fft-peak-hold-reset-btn"');
    expect(html).toContain('data-testid="power-legend-peak-hold"');
    expect(html).toContain('data-testid="power-fft-peak-hold-bar"');
    expect(html).toContain('data-testid="power-fft-peak-hold-badge"');
    expect(html).toContain('data-testid="power-fft-peak-hold-thd"');
    expect(html).toContain('data-testid="power-fft-peak-hold-max-transient"');
    expect(html).toContain('data-testid="power-fft-peak-hold-transient-toggle"');
    expect(html).toContain('data-testid="power-fft-peak-hold-clear-btn"');
    expect(html).toContain('data-testid="power-fft-peak-hold-bins-strip"');
    expect(html).toContain('data-testid="power-fft-peak-hold-bin-chip-1"');
    expect(html).toContain('data-testid="power-fft-peak-hold-bin-chip-3"');
    expect(html).toContain('data-testid="power-table-col-peak-hold"');
    expect(html).toContain('data-testid="power-table-cell-peak-hold-1"');
    expect(html).toContain('data-testid="power-table-cell-peak-hold-3"');
  });
});


