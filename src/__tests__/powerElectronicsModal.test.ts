import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import {
  handlePowerTabKeyDown,
  PowerElectronicsModal,
} from '../components/PowerElectronicsModal';
import {
  FFT_WINDOW_OPTIONS,
  FftWindowFunction,
  analyzeCircuitPowerHarmonics,
  applyFftWindow,
  buildPowerFftCsv,
  buildPowerFftCsvFilename,
  computeSpectrumThdSummary,
  detectSpectrumPeaks,
  exactDftReal,
  extractFundamentalHarmonicMarkers,
  formatFrequencyCompact,
  normalizeFftWindowFunction,
  simulatePvInverter,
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
    vi.unstubAllGlobals();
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

    // Low-order output spectrum: H1 (50 Hz) is peak #1, H3 (150 Hz) is peak #2
    const low50 = res.harmonicSpectrum.filter((pt) => pt.order <= 50);
    const outPeaks = detectSpectrumPeaks(low50, { channel: 'vOut', maxPeaks: 4, minOrderSpacing: 2 });
    expect(outPeaks.length).toBeGreaterThanOrEqual(2);
    expect(outPeaks[0].rank).toBe(1);
    expect(outPeaks[0].order).toBe(1);
    expect(outPeaks[0].freqLabel).toBe('50 Hz');
    expect(outPeaks[1].order).toBe(3);
    expect(outPeaks[1].freqLabel).toBe('150 Hz');

    // Excluding fundamental surfaces H3 (150 Hz) as peak #1 and H5 (250 Hz) among top peaks
    const noH1Peaks = detectSpectrumPeaks(
      low50.filter((pt) => pt.order > 1),
      { channel: 'vOut', maxPeaks: 4, minOrderSpacing: 2 }
    );
    expect(noH1Peaks[0].order).toBe(3);
    expect(noH1Peaks[0].freqHz).toBe(150);
    expect(noH1Peaks.some((p) => p.order === 5 && p.freqLabel === '250 Hz')).toBe(true);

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
    expect(openHtml).toContain('Power Electronics Analysis');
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

  it('PowerFFT chart tabs move focus and activate the next view with ArrowRight', () => {
    const tabs = Array.from({ length: 3 }, () => ({
      focus: vi.fn(),
      click: vi.fn(),
    }));
    vi.stubGlobal('document', { activeElement: tabs[0] });
    const preventDefault = vi.fn();
    const event = {
      key: 'ArrowRight',
      currentTarget: { querySelectorAll: vi.fn().mockReturnValue(tabs) },
      preventDefault,
    } as unknown as React.KeyboardEvent<HTMLDivElement>;

    handlePowerTabKeyDown(event);

    expect(preventDefault).toHaveBeenCalledOnce();
    expect(tabs[1].focus).toHaveBeenCalledOnce();
    expect(tabs[1].click).toHaveBeenCalledOnce();
    expect(tabs[0].focus).not.toHaveBeenCalled();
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

  it('App header exposes Power FFT trigger button', () => {
    installMockWindow();
    const html = renderToStaticMarkup(React.createElement(App));
    expect(html).toContain('data-testid="header-open-power-fft-btn"');
    expect(html).toContain('Power FFT');
  });
});
