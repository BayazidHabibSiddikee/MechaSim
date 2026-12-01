import React, { useMemo, useRef, useState } from 'react';
import {
  Activity,
  AudioWaveform,
  BarChart3,
  CheckCircle2,
  Cpu,
  Download,
  ImageDown,
  Layers,
  Sliders,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { CircuitComponent, CircuitConnection } from '../types/circuit';
import {
  InverterSimConfig,
  InverterSimResult,
  LoadSpec,
  PwmMode,
} from '../engine/inverterTypes';
import {
  createDefaultInverterSimConfig,
  runInverterSimulation,
} from '../engine/spwmInverterSolver';
import { exportDomSvgElement } from '../utils/graphExport';

export interface PvCircuitApplyPatch {
  scheme: PwmMode;
  f1Hz: number;
  fsKhz: number;
  deadTimeUs: number;
  deadTimeComp?: boolean;
  ma: number;
  filterEnabled: boolean;
  loadMode: 'A' | 'B';
  vdc: number;
}

export interface PowerElectronicsModalProps {
  open: boolean;
  circuitName: string;
  components: CircuitComponent[];
  connections: CircuitConnection[];
  onClose: () => void;
  onLoadPreset: (presetId: string) => void;
  onApplyPvOverrides: (patch: PvCircuitApplyPatch) => void;
  onStatus: (msg: string) => void;
}

const LOAD_A_SPEC: LoadSpec = {
  name: 'Load A (Resistive 26.45 Ω)',
  rOhm: 26.45,
  lHenry: 0,
};

const LOAD_B_SPEC: LoadSpec = {
  name: 'Load B (Inductive 20 Ω + 35 mH)',
  rOhm: 20.0,
  lHenry: 0.035,
};

interface HarmonicBarBin {
  order: number;
  freqHz: number;
  vInvRms: number;
  vOutRms: number;
  vOutPctOfV1: number;
}

/**
 * Computes odd harmonic magnitudes (n = 1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21)
 * on both unfiltered bridge voltage v_inv and filtered load voltage v_out.
 */
function computeHarmonicSpectrumBins(result: InverterSimResult): HarmonicBarBin[] {
  const { vInv, vOut, dtSec } = result.steady;
  const nSamples = vOut.length;
  const f1 = result.config.fFundamentalHz;
  const orders = [1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21];

  const computeOrderRms = (arr: Float64Array, order: number): number => {
    if (nSamples === 0) return 0;
    const omega = 2 * Math.PI * f1 * order;
    let sumCos = 0;
    let sumSin = 0;
    for (let i = 0; i < nSamples; i++) {
      const angle = omega * (i * dtSec);
      const v = arr[i];
      sumCos += v * Math.cos(angle);
      sumSin += v * Math.sin(angle);
    }
    const a = (2 / nSamples) * sumCos;
    const b = (2 / nSamples) * sumSin;
    return Math.hypot(a, b) / Math.SQRT2;
  };

  const v1Out = Math.max(1e-6, computeOrderRms(vOut, 1));

  return orders.map((order) => {
    const vInvRms = computeOrderRms(vInv, order);
    const vOutRms = computeOrderRms(vOut, order);
    return {
      order,
      freqHz: order * f1,
      vInvRms,
      vOutRms,
      vOutPctOfV1: (vOutRms / v1Out) * 100,
    };
  });
}

export const PowerElectronicsModal: React.FC<PowerElectronicsModalProps> = ({
  open,
  circuitName,
  components,
  onClose,
  onLoadPreset,
  onApplyPvOverrides,
  onStatus,
}) => {
  const [config, setConfig] = useState<InverterSimConfig>(() =>
    createDefaultInverterSimConfig()
  );
  const [loadMode, setLoadMode] = useState<'A' | 'B'>('A');

  const steadySvgRef = useRef<SVGSVGElement | null>(null);
  const fftSvgRef = useRef<SVGSVGElement | null>(null);
  const gateZoomSvgRef = useRef<SVGSVGElement | null>(null);

  const simResult = useMemo(() => {
    if (!open) return null;
    return runInverterSimulation(config);
  }, [open, config]);

  const harmonicBins = useMemo(() => {
    if (!simResult) return [];
    return computeHarmonicSpectrumBins(simResult);
  }, [simResult]);

  if (!open || !simResult) return null;

  const hasPvPresetLoaded = components.some(
    (c) => c.type === 'vfd_drive' && String(c.properties.inverter_mode ?? '') === 'spwm_full_bridge'
  );

  const applyPresetCase = (
    label: string,
    patch: Partial<InverterSimConfig>,
    nextLoadMode?: 'A' | 'B'
  ) => {
    const targetLoadMode = nextLoadMode ?? loadMode;
    setLoadMode(targetLoadMode);
    setConfig((prev) => ({
      ...prev,
      ...patch,
      load: targetLoadMode === 'A' ? LOAD_A_SPEC : LOAD_B_SPEC,
    }));
    onStatus(`Power Electronics FFT: ${label}`);
  };

  const handleSyncToCanvas = () => {
    onApplyPvOverrides({
      scheme: config.pwmMode,
      f1Hz: config.fFundamentalHz,
      fsKhz: Number((config.fCarrierHz / 1000).toFixed(2)),
      deadTimeUs: Number((config.deadTimeSec * 1e6).toFixed(2)),
      deadTimeComp: config.ma >= 0.85,
      ma: config.ma,
      filterEnabled: config.filterEnabled,
      loadMode,
      vdc: config.vdc,
    });
  };

  return (
    <div
      data-testid="power-electronics-modal"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 select-none"
    >
      <div className="w-full max-w-6xl max-h-[92vh] bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded-xl shadow-2xl flex flex-col overflow-hidden">
        {/* Top Modal Header */}
        <div className="px-4 py-3 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-400 shrink-0">
              <BarChart3 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-[var(--fs-text-1)] truncate">
                  Power Electronics Harmonic Spectrum &amp; SPWM FFT Analyzer (MTE 3201)
                </h2>
                <span className="px-2 py-0.5 text-[10px] font-mono font-semibold rounded bg-amber-500/15 text-amber-400 border border-amber-500/30 shrink-0">
                  2 MHz RK4 · dt = 0.5 µs
                </span>
              </div>
              <p className="text-[11px] text-[var(--fs-text-3)] truncate">
                2 kW Single-Phase PV H-Bridge Inverter · Hardware Dead-Time Blanking (4 ticks @ 2 µs) · LC Output Filter &amp; Odd Harmonic DFT
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="power-fft-load-pv-preset-btn"
              onClick={() => onLoadPreset('pv_spwm_hbridge_inverter')}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-1)] border border-[var(--fs-border-strong)] transition-colors cursor-pointer"
            >
              <Layers className="w-3.5 h-3.5 text-amber-400" />
              <span>{hasPvPresetLoaded ? 'Reload 2 kW PV Schematic' : 'Open 2 kW PV Schematic'}</span>
            </button>
            <button
              type="button"
              data-testid="power-fft-apply-to-circuit-btn"
              onClick={handleSyncToCanvas}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] text-white transition-colors cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Sync to 2D Circuit</span>
            </button>
            <button
              type="button"
              aria-label="Close Power Electronics FFT Modal"
              onClick={onClose}
              className="p-1.5 rounded-lg text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Assignment Q1-Q5 Preset Bar */}
        <div className="px-4 py-2 bg-[var(--fs-bg)] border-b border-[var(--fs-border)] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-[var(--fs-text-3)] mr-1 flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              <span>MTE 3201 Scenarios:</span>
            </span>
            <button
              type="button"
              data-testid="power-preset-q1-ideal"
              onClick={() =>
                applyPresetCase(
                  'Q1 Ideal Zero Dead-Time (400 V, ma=0.8132, td=0 µs, Load A)',
                  { vdc: 400, ma: 0.8132, deadTimeSec: 0, pwmMode: 'unipolar', filterEnabled: true },
                  'A'
                )
              }
              className="px-2 py-1 rounded text-[11px] font-medium bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-1)] border border-[var(--fs-border)] cursor-pointer"
            >
              Q1: Ideal (td = 0 µs)
            </button>
            <button
              type="button"
              data-testid="power-preset-q2-nominal"
              onClick={() =>
                applyPresetCase(
                  'Q2/Q3 Nominal Unipolar + 2 µs Dead-Time (400 V, ma=0.8132, Load A)',
                  { vdc: 400, ma: 0.8132, deadTimeSec: 2e-6, pwmMode: 'unipolar', filterEnabled: true },
                  'A'
                )
              }
              className="px-2 py-1 rounded text-[11px] font-medium bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/40 cursor-pointer"
            >
              Q2/Q3: Nominal (td = 2 µs, Load A)
            </button>
            <button
              type="button"
              data-testid="power-preset-q3-comp"
              onClick={() =>
                applyPresetCase(
                  'Q3 Dead-Time Compensated (ma = 0.865 -> Restores 230 Vrms / 2.0 kW)',
                  { vdc: 400, ma: 0.865, deadTimeSec: 2e-6, pwmMode: 'unipolar', filterEnabled: true },
                  'A'
                )
              }
              className="px-2 py-1 rounded text-[11px] font-medium bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/40 cursor-pointer"
            >
              Q3: Compensated (ma = 0.865)
            </button>
            <button
              type="button"
              data-testid="power-preset-q4-loadb"
              onClick={() =>
                applyPresetCase(
                  'Q4 Inductive Load B (R = 20 Ω, L = 35 mH, LC Filter ON)',
                  { vdc: 400, ma: 0.8132, deadTimeSec: 2e-6, pwmMode: 'unipolar', filterEnabled: true },
                  'B'
                )
              }
              className="px-2 py-1 rounded text-[11px] font-medium bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-1)] border border-[var(--fs-border)] cursor-pointer"
            >
              Q4: Inductive Load B (R-L)
            </button>
            <button
              type="button"
              data-testid="power-preset-q4-unfiltered"
              onClick={() =>
                applyPresetCase(
                  'Q4 Unfiltered Bypass (LC Filter OFF, Inductive Load B)',
                  { vdc: 400, ma: 0.8132, deadTimeSec: 2e-6, pwmMode: 'unipolar', filterEnabled: false },
                  'B'
                )
              }
              className="px-2 py-1 rounded text-[11px] font-medium bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-1)] border border-[var(--fs-border)] cursor-pointer"
            >
              Q4: Unfiltered (LC Bypass)
            </button>
            <button
              type="button"
              data-testid="power-preset-q5-pv320"
              onClick={() =>
                applyPresetCase(
                  'Q5 Low PV Irradiance Sag (Vdc = 320 V, ma = 0.995 Saturation Limit)',
                  { vdc: 320, ma: 0.995, deadTimeSec: 2e-6, pwmMode: 'unipolar', filterEnabled: true },
                  'A'
                )
              }
              className="px-2 py-1 rounded text-[11px] font-medium bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/40 cursor-pointer"
            >
              Q5: Vdc = 320 V Sag
            </button>
          </div>
        </div>

        {/* Main Content Grid */}
        <div className="flex-1 overflow-y-auto p-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left Column (4 cols): Inverter Parameters & Analytical Equations */}
          <div className="lg:col-span-4 space-y-3">
            <div className="p-3 rounded-lg bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-[var(--fs-text-2)] flex items-center gap-1.5">
                  <Sliders className="w-3.5 h-3.5 text-[var(--fs-accent-text)]" />
                  <span>H-Bridge &amp; SPWM Controls</span>
                </span>
                <span className="text-[10px] font-mono text-[var(--fs-text-4)]">
                  fc = {(1 / (2 * Math.PI * Math.sqrt(config.lfHenry * config.cfFarad))).toFixed(0)} Hz
                </span>
              </div>

              {/* PWM Scheme & Filter Switch */}
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setConfig((prev) => ({ ...prev, pwmMode: 'unipolar' }))}
                  className={`py-1.5 px-2 rounded text-xs font-medium border cursor-pointer ${
                    config.pwmMode === 'unipolar'
                      ? 'bg-[var(--fs-accent)] text-white border-[var(--fs-accent)]'
                      : 'bg-[var(--fs-input)] text-[var(--fs-text-2)] border-[var(--fs-border)]'
                  }`}
                >
                  Unipolar (3-Level)
                </button>
                <button
                  type="button"
                  onClick={() => setConfig((prev) => ({ ...prev, pwmMode: 'bipolar' }))}
                  className={`py-1.5 px-2 rounded text-xs font-medium border cursor-pointer ${
                    config.pwmMode === 'bipolar'
                      ? 'bg-[var(--fs-accent)] text-white border-[var(--fs-accent)]'
                      : 'bg-[var(--fs-input)] text-[var(--fs-text-2)] border-[var(--fs-border)]'
                  }`}
                >
                  Bipolar (2-Level)
                </button>
              </div>

              {/* Load Selector & LC Filter Toggle */}
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const next = loadMode === 'A' ? 'B' : 'A';
                    setLoadMode(next);
                    setConfig((prev) => ({
                      ...prev,
                      load: next === 'A' ? LOAD_A_SPEC : LOAD_B_SPEC,
                    }));
                  }}
                  className="py-1.5 px-2 rounded text-xs font-medium bg-[var(--fs-input)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-1)] border border-[var(--fs-border)] cursor-pointer"
                >
                  {loadMode === 'A' ? 'Load A: 26.45 Ω (R)' : 'Load B: 20 Ω + 35 mH'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setConfig((prev) => ({ ...prev, filterEnabled: !prev.filterEnabled }))
                  }
                  className={`py-1.5 px-2 rounded text-xs font-semibold border cursor-pointer ${
                    config.filterEnabled
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                      : 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                  }`}
                >
                  {config.filterEnabled ? 'LC Filter: ACTIVE' : 'LC Filter: BYPASSED'}
                </button>
              </div>

              {/* Sliders */}
              <div className="space-y-2 pt-1">
                <div>
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[var(--fs-text-3)]">PV DC Link Bus (V_dc)</span>
                    <span className="font-mono font-semibold text-[var(--fs-text-1)]">
                      {config.vdc} V
                    </span>
                  </div>
                  <input
                    type="range"
                    min={200}
                    max={500}
                    step={5}
                    value={config.vdc}
                    onChange={(e) =>
                      setConfig((prev) => ({ ...prev, vdc: Number(e.target.value) }))
                    }
                    className="w-full accent-amber-500 cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[var(--fs-text-3)]">Modulation Index (m_a)</span>
                    <span className="font-mono font-semibold text-[var(--fs-text-1)]">
                      {config.ma.toFixed(4)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.2}
                    max={1.0}
                    step={0.002}
                    value={config.ma}
                    onChange={(e) =>
                      setConfig((prev) => ({ ...prev, ma: Number(e.target.value) }))
                    }
                    className="w-full accent-sky-500 cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[var(--fs-text-3)]">Blanking Dead-Time (t_d)</span>
                    <span className="font-mono font-semibold text-[var(--fs-text-1)]">
                      {(config.deadTimeSec * 1e6).toFixed(1)} µs ({Math.round(config.deadTimeSec / config.dtSec)} steps)
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={5}
                    step={0.5}
                    value={config.deadTimeSec * 1e6}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        deadTimeSec: Number(e.target.value) * 1e-6,
                      }))
                    }
                    className="w-full accent-emerald-500 cursor-pointer"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <div className="flex justify-between text-[10px]">
                      <span className="text-[var(--fs-text-3)]">Carrier f_s</span>
                      <span className="font-mono text-[var(--fs-text-1)]">
                        {(config.fCarrierHz / 1000).toFixed(1)} kHz
                      </span>
                    </div>
                    <input
                      type="range"
                      min={2000}
                      max={20000}
                      step={1000}
                      value={config.fCarrierHz}
                      onChange={(e) =>
                        setConfig((prev) => ({ ...prev, fCarrierHz: Number(e.target.value) }))
                      }
                      className="w-full accent-indigo-500 cursor-pointer"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-[10px]">
                      <span className="text-[var(--fs-text-3)]">Grid f_1</span>
                      <span className="font-mono text-[var(--fs-text-1)]">
                        {config.fFundamentalHz} Hz
                      </span>
                    </div>
                    <input
                      type="range"
                      min={45}
                      max={65}
                      step={5}
                      value={config.fFundamentalHz}
                      onChange={(e) =>
                        setConfig((prev) => ({ ...prev, fFundamentalHz: Number(e.target.value) }))
                      }
                      className="w-full accent-indigo-500 cursor-pointer"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Dead-Time & Harmonic Analytical Reference Card */}
            <div className="p-3 rounded-lg bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-2 text-[11px]">
              <div className="font-bold text-[var(--fs-text-1)] flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5 text-amber-400" />
                <span>Analytical Verification Benchmark</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 font-mono text-[10.5px]">
                <div className="p-1.5 rounded bg-[var(--fs-bg)] border border-[var(--fs-border)]">
                  <div className="text-[var(--fs-text-4)]">Ideal V1,rms (td=0)</div>
                  <div className="text-[var(--fs-text-1)] font-bold">
                    {((config.ma * config.vdc) / Math.SQRT2).toFixed(2)} V
                  </div>
                </div>
                <div className="p-1.5 rounded bg-[var(--fs-bg)] border border-[var(--fs-border)]">
                  <div className="text-[var(--fs-text-4)]">Analytical ΔV1,dead</div>
                  <div className="text-amber-400 font-bold">
                    -{simResult.harmonics.deadTimeDropAnalyticalVrms.toFixed(2)} V
                  </div>
                </div>
                <div className="p-1.5 rounded bg-[var(--fs-bg)] border border-[var(--fs-border)]">
                  <div className="text-[var(--fs-text-4)]">RK4 Solved V1,rms</div>
                  <div className="text-emerald-400 font-bold">
                    {simResult.harmonics.fundamentalV1Rms.toFixed(2)} V
                  </div>
                </div>
                <div className="p-1.5 rounded bg-[var(--fs-bg)] border border-[var(--fs-border)]">
                  <div className="text-[var(--fs-text-4)]">3rd Harmonic V3/V1</div>
                  <div className="text-sky-400 font-bold">
                    {simResult.harmonics.v3ToV1Pct.toFixed(2)}% ({simResult.harmonics.thirdHarmonicV3Rms.toFixed(2)} V)
                  </div>
                </div>
              </div>
              <p className="text-[10.5px] text-[var(--fs-text-3)] leading-relaxed">
                During the 2 µs blanking window, both MOSFETs in a leg turn off and inductive load current forces the antiparallel diodes to clamp the pole voltage, subtracting a square error wave of amplitude <span className="font-mono">2·fs·td·Vdc = 16 V</span> (<span className="font-mono">≈14.4 Vrms</span> fundamental drop) and injecting 3rd, 5th, and 7th odd harmonics.
              </p>
            </div>
          </div>

          {/* Right Column (8 cols): KPI Metrics + 3 Synchronized SVG Plots */}
          <div className="lg:col-span-8 space-y-3">
            {/* Top 6 Telemetry Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2">
              <div className="p-2 rounded-lg bg-[var(--fs-surface-alt)] border border-[var(--fs-border)]">
                <div className="text-[10px] text-[var(--fs-text-3)]">Load V_out (RMS)</div>
                <div className="text-sm font-mono font-bold text-amber-400">
                  {simResult.metrics.vOutRms.toFixed(2)} V
                </div>
              </div>
              <div className="p-2 rounded-lg bg-[var(--fs-surface-alt)] border border-[var(--fs-border)]">
                <div className="text-[10px] text-[var(--fs-text-3)]">Bridge V_inv (RMS)</div>
                <div className="text-sm font-mono font-bold text-[var(--fs-text-1)]">
                  {simResult.metrics.vInvRms.toFixed(1)} V
                </div>
              </div>
              <div className="p-2 rounded-lg bg-[var(--fs-surface-alt)] border border-[var(--fs-border)]">
                <div className="text-[10px] text-[var(--fs-text-3)]">Load I_out (RMS)</div>
                <div className="text-sm font-mono font-bold text-sky-400">
                  {simResult.metrics.iLoadRms.toFixed(2)} A
                </div>
              </div>
              <div className="p-2 rounded-lg bg-[var(--fs-surface-alt)] border border-[var(--fs-border)]">
                <div className="text-[10px] text-[var(--fs-text-3)]">Active Power P</div>
                <div className="text-sm font-mono font-bold text-emerald-400">
                  {simResult.metrics.pActiveW.toFixed(1)} W
                </div>
              </div>
              <div className="p-2 rounded-lg bg-[var(--fs-surface-alt)] border border-[var(--fs-border)]">
                <div className="text-[10px] text-[var(--fs-text-3)]">Power Factor PF</div>
                <div className="text-sm font-mono font-bold text-[var(--fs-text-1)]">
                  {simResult.metrics.powerFactor.toFixed(4)}
                </div>
              </div>
              <div className="p-2 rounded-lg bg-[var(--fs-surface-alt)] border border-[var(--fs-border)]">
                <div className="text-[10px] text-[var(--fs-text-3)]">Output Voltage THD</div>
                <div className="text-sm font-mono font-bold text-purple-400">
                  {simResult.harmonics.thdPct.toFixed(2)}%
                </div>
              </div>
            </div>

            {/* Plot 1: Odd Harmonic FFT Spectrum Bar Chart */}
            <div className="p-3 rounded-lg bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--fs-text-1)]">
                  <BarChart3 className="w-3.5 h-3.5 text-purple-400" />
                  <span>Odd Harmonic DFT Spectrum (n = 1 .. 21 · {config.fFundamentalHz} Hz – {21 * config.fFundamentalHz} Hz)</span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      void exportDomSvgElement(
                        fftSvgRef.current,
                        `${circuitName}-spwm-harmonic-fft`,
                        'svg'
                      );
                      onStatus('Exported SPWM harmonic FFT spectrum as SVG');
                    }}
                    className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono bg-[var(--fs-input)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-2)] border border-[var(--fs-border)] cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>SVG</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void exportDomSvgElement(
                        fftSvgRef.current,
                        `${circuitName}-spwm-harmonic-fft`,
                        'png'
                      );
                      onStatus('Exported SPWM harmonic FFT spectrum as PNG');
                    }}
                    className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono bg-[var(--fs-input)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-2)] border border-[var(--fs-border)] cursor-pointer"
                  >
                    <ImageDown className="w-3 h-3" />
                    <span>PNG</span>
                  </button>
                </div>
              </div>
              <HarmonicSpectrumSvgChart svgRef={fftSvgRef} bins={harmonicBins} result={simResult} />
            </div>

            {/* Bottom 2-Column Grid: Steady-State Sine & 300 us Dead-Time Gate Zoom */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="p-3 rounded-lg bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-2 flex flex-col">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--fs-text-1)] flex items-center gap-1.5">
                    <Activity className="w-3.5 h-3.5 text-amber-400" />
                    <span>Steady-State v_out &amp; i_load (Final 2 Cycles)</span>
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        void exportDomSvgElement(
                          steadySvgRef.current,
                          `${circuitName}-spwm-steady`,
                          'svg'
                        );
                        onStatus('Exported steady-state waveform as SVG');
                      }}
                      className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-[var(--fs-input)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-2)] border border-[var(--fs-border)] cursor-pointer"
                    >
                      SVG
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void exportDomSvgElement(
                          steadySvgRef.current,
                          `${circuitName}-spwm-steady`,
                          'png'
                        );
                        onStatus('Exported steady-state waveform as PNG');
                      }}
                      className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-[var(--fs-input)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-2)] border border-[var(--fs-border)] cursor-pointer"
                    >
                      PNG
                    </button>
                  </div>
                </div>
                <SteadyWaveSvgChart svgRef={steadySvgRef} result={simResult} />
              </div>

              <div className="p-3 rounded-lg bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-2 flex flex-col">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--fs-text-1)] flex items-center gap-1.5">
                    <AudioWaveform className="w-3.5 h-3.5 text-emerald-400" />
                    <span>300 µs Gate-Pulse &amp; Dead-Time Zoom</span>
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        void exportDomSvgElement(
                          gateZoomSvgRef.current,
                          `${circuitName}-spwm-gate-zoom`,
                          'svg'
                        );
                        onStatus('Exported 300 µs gate-pulse zoom as SVG');
                      }}
                      className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-[var(--fs-input)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-2)] border border-[var(--fs-border)] cursor-pointer"
                    >
                      SVG
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void exportDomSvgElement(
                          gateZoomSvgRef.current,
                          `${circuitName}-spwm-gate-zoom`,
                          'png'
                        );
                        onStatus('Exported 300 µs gate-pulse zoom as PNG');
                      }}
                      className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-[var(--fs-input)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-2)] border border-[var(--fs-border)] cursor-pointer"
                    >
                      PNG
                    </button>
                  </div>
                </div>
                <GateZoomSvgChart svgRef={gateZoomSvgRef} result={simResult} />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

const HarmonicSpectrumSvgChart: React.FC<{
  svgRef?: React.RefObject<SVGSVGElement | null>;
  bins: HarmonicBarBin[];
  result: InverterSimResult;
}> = ({ svgRef, bins, result }) => {
  const width = 680;
  const height = 165;
  const padL = 42;
  const padR = 18;
  const padT = 18;
  const padB = 30;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const colW = plotW / Math.max(1, bins.length);

  return (
    <svg
      ref={svgRef}
      data-testid="power-harmonic-fft-svg"
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-40 rounded border border-slate-800 bg-[#070c15]"
    >
      {/* Horizontal grid lines */}
      {[0, 0.25, 0.5, 0.75, 1].map((frac, idx) => {
        const y = padT + plotH * (1 - frac);
        return (
          <g key={idx}>
            <line
              x1={padL}
              y1={y}
              x2={width - padR}
              y2={y}
              stroke="#1e293b"
              strokeDasharray={frac === 0 ? undefined : '3 3'}
              strokeWidth="0.9"
            />
          </g>
        );
      })}

      {bins.map((bin, idx) => {
        // Plot fundamental (n=1) normalized to full height, and higher harmonics magnified 10x for clear visibility
        const isFundamental = bin.order === 1;
        const scaledRatio = isFundamental
          ? Math.min(1, bin.vOutRms / 250)
          : Math.min(1, (bin.vOutPctOfV1 / 12));
        const barH = Math.max(2, scaledRatio * (plotH - 12));
        const x = padL + idx * colW + colW * 0.2;
        const barW = Math.max(10, colW * 0.6);
        const y = padT + plotH - barH;

        return (
          <g key={bin.order}>
            <rect
              x={x}
              y={y}
              width={barW}
              height={barH}
              rx={2}
              fill={isFundamental ? '#fbbf24' : bin.order === 3 ? '#f43f5e' : '#38bdf8'}
              opacity={0.9}
            />
            <text
              x={x + barW / 2}
              y={y - 4}
              textAnchor="middle"
              fill={isFundamental ? '#fde047' : '#cbd5e1'}
              fontSize="8.5"
              fontFamily="monospace"
            >
              {isFundamental
                ? `${bin.vOutRms.toFixed(1)}V`
                : `${bin.vOutPctOfV1.toFixed(2)}%`}
            </text>
            <text
              x={x + barW / 2}
              y={height - 14}
              textAnchor="middle"
              fill="#94a3b8"
              fontSize="9"
              fontFamily="monospace"
            >
              h{bin.order}
            </text>
            <text
              x={x + barW / 2}
              y={height - 4}
              textAnchor="middle"
              fill="#64748b"
              fontSize="8"
              fontFamily="monospace"
            >
              {bin.freqHz}Hz
            </text>
          </g>
        );
      })}

      <text x={padL + 6} y={padT + 10} fill="#94a3b8" fontSize="9" fontFamily="monospace">
        Fundamental V1 = {result.harmonics.fundamentalV1Rms.toFixed(2)} Vrms · 3rd Harmonic V3 = {result.harmonics.thirdHarmonicV3Rms.toFixed(2)} Vrms ({result.harmonics.v3ToV1Pct.toFixed(2)}%) · THD = {result.harmonics.thdPct.toFixed(2)}%
      </text>
    </svg>
  );
};

const SteadyWaveSvgChart: React.FC<{
  svgRef?: React.RefObject<SVGSVGElement | null>;
  result: InverterSimResult;
}> = ({ svgRef, result }) => {
  const width = 440;
  const height = 180;
  const padL = 32;
  const padR = 26;
  const padT = 14;
  const padB = 22;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const { vInv, vOut, iLoad, dtSec } = result.steady;
  const totalSamples = vOut.length;
  const twoCyclesSamples = Math.min(
    totalSamples,
    Math.max(100, Math.round((2 / result.config.fFundamentalHz) / dtSec))
  );
  const startIdx = Math.max(0, totalSamples - twoCyclesSamples);
  const stride = Math.max(1, Math.floor(twoCyclesSamples / 520));

  const vPeakScale = Math.max(420, result.config.vdc * 1.08);
  const iPeakScale = Math.max(15, result.metrics.iLoadPeak * 1.25);
  const midY = padT + plotH / 2;

  const vInvPts: string[] = [];
  const vOutPts: string[] = [];
  const iLoadPts: string[] = [];

  for (let offset = 0; offset < twoCyclesSamples; offset += stride) {
    const idx = startIdx + offset;
    const x = padL + (offset / Math.max(1, twoCyclesSamples - 1)) * plotW;
    const yVinv = midY - (vInv[idx] / vPeakScale) * (plotH * 0.44);
    const yVout = midY - (vOut[idx] / vPeakScale) * (plotH * 0.44);
    const yIload = midY - (iLoad[idx] / iPeakScale) * (plotH * 0.42);
    vInvPts.push(`${x.toFixed(1)},${yVinv.toFixed(1)}`);
    vOutPts.push(`${x.toFixed(1)},${yVout.toFixed(1)}`);
    iLoadPts.push(`${x.toFixed(1)},${yIload.toFixed(1)}`);
  }

  return (
    <svg
      ref={svgRef}
      data-testid="power-steady-wave-svg"
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-40 rounded border border-slate-800 bg-[#070c15]"
    >
      <line x1={padL} y1={midY} x2={width - padR} y2={midY} stroke="#1e293b" strokeWidth="1" />
      <polyline fill="none" stroke="rgba(148,163,184,0.22)" strokeWidth="0.7" points={vInvPts.join(' ')} />
      <polyline fill="none" stroke="#fbbf24" strokeWidth="1.8" points={vOutPts.join(' ')} />
      <polyline fill="none" stroke="#38bdf8" strokeWidth="1.5" points={iLoadPts.join(' ')} />
      <text x={padL + 4} y={height - 6} fill="#fbbf24" fontSize="8.5" fontFamily="monospace">
        ━ v_out ({result.metrics.vOutRms.toFixed(1)} Vrms)
      </text>
      <text x={padL + 150} y={height - 6} fill="#38bdf8" fontSize="8.5" fontFamily="monospace">
        ━ i_load ({result.metrics.iLoadRms.toFixed(2)} Arms)
      </text>
    </svg>
  );
};

const GateZoomSvgChart: React.FC<{
  svgRef?: React.RefObject<SVGSVGElement | null>;
  result: InverterSimResult;
}> = ({ svgRef, result }) => {
  const width = 440;
  const height = 180;
  const padL = 32;
  const padR = 14;
  const padT = 12;
  const plotW = width - padL - padR;

  const { tSec, vRef, vTri, g1, g4, g3, g2, vInv } = result.gateZoom;
  const n = Math.max(1, tSec.length);
  const carrierMidY = padT + 20;
  const carrierAmpY = 16;

  const vRefPts: string[] = [];
  const vTriPts: string[] = [];
  const g1Pts: string[] = [];
  const g4Pts: string[] = [];
  const g3Pts: string[] = [];
  const g2Pts: string[] = [];
  const vInvPts: string[] = [];

  for (let i = 0; i < n; i++) {
    const x = padL + (i / Math.max(1, n - 1)) * plotW;
    vRefPts.push(`${x.toFixed(1)},${(carrierMidY - vRef[i] * carrierAmpY).toFixed(1)}`);
    vTriPts.push(`${x.toFixed(1)},${(carrierMidY - vTri[i] * carrierAmpY).toFixed(1)}`);
    g1Pts.push(`${x.toFixed(1)},${(68 - g1[i] * 10).toFixed(1)}`);
    g4Pts.push(`${x.toFixed(1)},${(88 - g4[i] * 10).toFixed(1)}`);
    g3Pts.push(`${x.toFixed(1)},${(108 - g3[i] * 10).toFixed(1)}`);
    g2Pts.push(`${x.toFixed(1)},${(128 - g2[i] * 10).toFixed(1)}`);
    vInvPts.push(`${x.toFixed(1)},${(152 - (vInv[i] / Math.max(1, result.config.vdc)) * 12).toFixed(1)}`);
  }

  return (
    <svg
      ref={svgRef}
      data-testid="power-gate-zoom-svg"
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-40 rounded border border-slate-800 bg-[#070c15]"
    >
      <polyline fill="none" stroke="#64748b" strokeWidth="1" points={vTriPts.join(' ')} />
      <polyline fill="none" stroke="#f59e0b" strokeWidth="1.5" points={vRefPts.join(' ')} />
      <polyline fill="none" stroke="#34d399" strokeWidth="1.3" points={g1Pts.join(' ')} />
      <polyline fill="none" stroke="#10b981" strokeWidth="1.3" points={g4Pts.join(' ')} />
      <polyline fill="none" stroke="#38bdf8" strokeWidth="1.3" points={g3Pts.join(' ')} />
      <polyline fill="none" stroke="#818cf8" strokeWidth="1.3" points={g2Pts.join(' ')} />
      <polyline fill="none" stroke="#fbbf24" strokeWidth="1.3" points={vInvPts.join(' ')} />
      <text x={padL - 3} y={66} textAnchor="end" fill="#34d399" fontSize="8" fontFamily="monospace">G1</text>
      <text x={padL - 3} y={86} textAnchor="end" fill="#10b981" fontSize="8" fontFamily="monospace">G4</text>
      <text x={padL - 3} y={106} textAnchor="end" fill="#38bdf8" fontSize="8" fontFamily="monospace">G3</text>
      <text x={padL - 3} y={126} textAnchor="end" fill="#818cf8" fontSize="8" fontFamily="monospace">G2</text>
      <text x={padL - 3} y={154} textAnchor="end" fill="#fbbf24" fontSize="8" fontFamily="monospace">Vinv</text>
      <text x={padL + 4} y={height - 6} fill="#94a3b8" fontSize="8.5" fontFamily="monospace">
        td = {(result.config.deadTimeSec * 1e6).toFixed(1)} µs ({Math.round(result.config.deadTimeSec / result.config.dtSec)} ticks @ 2 MHz)
      </text>
    </svg>
  );
};
