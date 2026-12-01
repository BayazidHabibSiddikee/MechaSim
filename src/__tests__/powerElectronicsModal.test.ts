import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { PowerElectronicsModal } from '../components/PowerElectronicsModal';
import {
  analyzeCircuitPowerHarmonics,
  exactDftReal,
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
    expect(openHtml).toContain('data-testid="power-fft-metadata"');
    expect(openHtml).toContain('data-testid="power-chart-legend"');
    expect(openHtml).toContain('data-testid="power-recharts-container"');
    expect(openHtml).toContain('data-testid="power-view-gates-btn"');
    expect(openHtml).toContain('overflow-x-auto');
    expect(openHtml).toContain('Power Electronics Analysis');
    expect(openHtml).toContain('Harmonic Component Breakdown');
  });

  it('highlights THD > 5% and V3/V1 > 1% indicators in red while passing circuits render emerald targets met', () => {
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
    expect(passHtml).not.toContain('border-red-500/60');

    // 2. Unfiltered circuit (LC filter bypassed) exceeds THD > 5% -> red compliance banner + red THD card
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
    expect(thdFailHtml).toContain('border-red-500/60 bg-red-950/30');
    expect(thdFailHtml).toContain('border-red-500/60 bg-red-950/25');

    // 3. Practical dead time (td = 2 µs) keeps THDv <= 5% (~3.2%) while pushing V3/V1 > 1% (~2.37%) -> red compliance banner + red V3 card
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
    expect(v3FailHtml).toContain('text-red-400');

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
