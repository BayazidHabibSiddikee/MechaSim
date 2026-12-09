import React, { useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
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
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CircuitComponent, CircuitConnection } from '../types/circuit';
import {
  analyzeCircuitPowerHarmonics,
  CircuitPowerHarmonicReport,
  PowerFftSettings,
  PvGatePulsePoint,
  PvInverterConfig,
  PvWaveformPreviewPoint,
  SpwmScheme,
} from '../engine/pvInverterAnalysis';
import { CIRCUIT_PRESETS } from '../presets/circuits';
import { exportDomSvgElement } from '../utils/graphExport';
import {
  CrosshairPointerState,
  RechartsCrosshairCursor,
  renderRechartsCoordinateTooltip,
} from './RechartsCrosshair';

export interface PvCircuitApplyPatch {
  scheme: SpwmScheme;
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
  onApplyPvOverrides?: (patch: PvCircuitApplyPatch) => void;
  onStatus?: (msg: string) => void;
}

const DEFAULT_FFT_SETTINGS: PowerFftSettings = {
  f1Hz: 50,
  fftWindowCycles: 5,
  fftSampleRateHz: 50000,
  maxHarmonicOrder: 60,
  tSimSec: 0.3,
};

export const PowerElectronicsModal: React.FC<PowerElectronicsModalProps> = ({
  open,
  circuitName,
  components,
  connections,
  onClose,
  onLoadPreset,
  onApplyPvOverrides,
  onStatus,
}) => {
  const [selectedPresetKey, setSelectedPresetKey] = useState<string>('__active__');
  const [fftSettings, setFftSettings] = useState<PowerFftSettings>(DEFAULT_FFT_SETTINGS);
  const [pvOverrides, setPvOverrides] = useState<Partial<PvInverterConfig> | undefined>(undefined);
  const [showGateZoom, setShowGateZoom] = useState(false);
  const [harmonicPointer, setHarmonicPointer] = useState<CrosshairPointerState | null>(null);

  const steadySvgRef = useRef<SVGSVGElement | null>(null);
  const gateZoomSvgRef = useRef<SVGSVGElement | null>(null);

  const activeSource = useMemo(() => {
    if (selectedPresetKey !== '__active__') {
      const preset = CIRCUIT_PRESETS.find((p) => p.id === selectedPresetKey);
      if (preset) {
        return {
          title: preset.title,
          components: preset.data.components,
          connections: preset.data.connections,
        };
      }
    }
    return {
      title: circuitName,
      components,
      connections,
    };
  }, [selectedPresetKey, circuitName, components, connections]);

  const report: CircuitPowerHarmonicReport | null = useMemo(() => {
    if (!open) return null;
    return analyzeCircuitPowerHarmonics(
      activeSource.components,
      activeSource.connections,
      fftSettings,
      pvOverrides
    );
  }, [open, activeSource, fftSettings, pvOverrides]);

  if (!open || !report) return null;

  const isPv = report.topologyKind === 'pv_inverter' && Boolean(report.metrics);
  const m = report.metrics;
  const effCfg: PvInverterConfig | undefined = report.extractedPvConfig
    ? { ...report.extractedPvConfig, ...pvOverrides }
    : undefined;

  const chartHarmonics = report.harmonicSpectrum.slice(0, 45).map((pt) => ({
    label: `h${pt.order}`,
    order: pt.order,
    freqHz: pt.freqHz,
    vInvPct: pt.vInvPct,
    vOutPct: pt.vOutPct,
    vInvRms: pt.vInvRms,
    vOutRms: pt.vOutRms,
  }));

  const applyPvCase = (label: string, patch: Partial<PvInverterConfig>) => {
    setPvOverrides((prev) => ({ ...(prev ?? {}), ...patch }));
    if (patch.f1Hz !== undefined) {
      setFftSettings((prev) => ({ ...prev, f1Hz: patch.f1Hz! }));
    }
    onStatus?.(`Power Electronics FFT: ${label}`);
  };

  const handleSyncToCanvas = () => {
    if (!m) return;
    onApplyPvOverrides?.({
      scheme: m.scheme,
      f1Hz: m.f1Hz,
      fsKhz: Number((m.fsHz / 1000).toFixed(2)),
      deadTimeUs: m.deadTimeUs,
      deadTimeComp: m.deadTimeComp,
      ma: m.ma,
      filterEnabled: m.filterEnabled,
      loadMode: m.loadMode,
      vdc: m.vdc,
    });
  };

  const powerPresetOptions = CIRCUIT_PRESETS.filter(
    (p) =>
      p.recommendedDomain === 'electrical' ||
      p.id.includes('inverter') ||
      p.id.includes('rectifier') ||
      p.id.includes('ac_')
  );

  return (
    <div
      data-testid="power-electronics-modal"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 select-none"
    >
      <div className="w-full max-w-6xl max-h-[92vh] bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded-xl shadow-2xl flex flex-col overflow-hidden">
        {/* Top Modal Header */}
        <div className="px-4 py-3 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-400 shrink-0">
              <BarChart3 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-[var(--fs-text-1)] truncate">
                  Power Electronics Analysis &amp; Coherent FFT Spectrum
                </h2>
                <span className="px-2 py-0.5 text-[10px] font-mono font-semibold rounded bg-amber-500/15 text-amber-400 border border-amber-500/30 shrink-0">
                  {report.fftSettings.solverStepUs} µs Step · N={report.fftSettings.fftSize}
                </span>
              </div>
              <p className="text-[11px] text-[var(--fs-text-3)] truncate">
                {report.topologyLabel} · {activeSource.title}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <select
              data-testid="power-circuit-select"
              value={selectedPresetKey}
              onChange={(e) => {
                setSelectedPresetKey(e.target.value);
                setPvOverrides(undefined);
              }}
              className="px-2.5 py-1.5 rounded-lg text-xs bg-[var(--fs-input)] text-[var(--fs-text-1)] border border-[var(--fs-border-strong)] max-w-[230px] cursor-pointer"
            >
              <option value="__active__">Active Canvas: {circuitName}</option>
              {powerPresetOptions.map((p) => (
                <option key={p.id} value={p.id}>
                  Preset: {p.title}
                </option>
              ))}
            </select>

            <button
              type="button"
              data-testid="power-fft-load-pv-preset-btn"
              onClick={() =>
                onLoadPreset(
                  selectedPresetKey !== '__active__'
                    ? selectedPresetKey
                    : 'pv_single_phase_inverter'
                )
              }
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-1)] border border-[var(--fs-border-strong)] transition-colors cursor-pointer"
            >
              <Layers className="w-3.5 h-3.5 text-amber-400" />
              <span>Load PV Schematic</span>
            </button>

            {isPv && onApplyPvOverrides && (
              <button
                type="button"
                data-testid="power-fft-apply-to-circuit-btn"
                onClick={handleSyncToCanvas}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] text-white transition-colors cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Sync to 2D Circuit</span>
              </button>
            )}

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

        {/* MTE 3201 Quick Scenarios Bar */}
        {isPv && (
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
                  applyPvCase('Q1 Ideal (td=0 µs, ma=0.8132, Load A)', {
                    vdc: 400,
                    ma: 0.8132,
                    deadTimeUs: 0,
                    deadTimeComp: false,
                    scheme: 'unipolar',
                    filterEnabled: true,
                    loadMode: 'A',
                  })
                }
                className="px-2 py-1 rounded text-[11px] font-medium bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-1)] border border-[var(--fs-border)] cursor-pointer"
              >
                Q1: Ideal (td = 0 µs)
              </button>
              <button
                type="button"
                data-testid="power-preset-q2-nominal"
                onClick={() =>
                  applyPvCase('Q2/Q3 Nominal (td=2 µs, ma=0.865, Load A)', {
                    vdc: 400,
                    ma: 0.865,
                    deadTimeUs: 2,
                    deadTimeComp: false,
                    scheme: 'unipolar',
                    filterEnabled: true,
                    loadMode: 'A',
                  })
                }
                className="px-2 py-1 rounded text-[11px] font-medium bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/40 cursor-pointer"
              >
                Q2/Q3: Nominal (td = 2 µs)
              </button>
              <button
                type="button"
                data-testid="power-preset-q3-comp"
                onClick={() =>
                  applyPvCase('Q5 Active Dead-Time Comp (ma=0.8132, td-Comp ON)', {
                    vdc: 400,
                    ma: 0.8132,
                    deadTimeUs: 2,
                    deadTimeComp: true,
                    scheme: 'unipolar',
                    filterEnabled: true,
                    loadMode: 'A',
                  })
                }
                className="px-2 py-1 rounded text-[11px] font-medium bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/40 cursor-pointer"
              >
                Q5: td-Comp ON (ma=0.8132)
              </button>
              <button
                type="button"
                data-testid="power-preset-q4-loadb"
                onClick={() =>
                  applyPvCase('Q4 Inductive Load B (20 Ω + 35 mH)', {
                    vdc: 400,
                    ma: 0.865,
                    deadTimeUs: 2,
                    scheme: 'unipolar',
                    filterEnabled: true,
                    loadMode: 'B',
                  })
                }
                className="px-2 py-1 rounded text-[11px] font-medium bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-1)] border border-[var(--fs-border)] cursor-pointer"
              >
                Q4: Load B (R-L)
              </button>
              <button
                type="button"
                data-testid="power-preset-q4-unfiltered"
                onClick={() =>
                  applyPvCase('Q4 Unfiltered Bypass (LC Filter OFF)', {
                    vdc: 400,
                    ma: 0.865,
                    deadTimeUs: 2,
                    scheme: 'unipolar',
                    filterEnabled: false,
                    loadMode: 'A',
                  })
                }
                className="px-2 py-1 rounded text-[11px] font-medium bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-1)] border border-[var(--fs-border)] cursor-pointer"
              >
                Q4: LC Bypass
              </button>
              <button
                type="button"
                data-testid="power-preset-q5-pv320"
                onClick={() =>
                  applyPvCase('Q5 Low PV Irradiance (Vdc = 320 V)', {
                    vdc: 320,
                    ma: 0.865,
                    deadTimeUs: 2,
                    scheme: 'unipolar',
                    filterEnabled: true,
                    loadMode: 'A',
                  })
                }
                className="px-2 py-1 rounded text-[11px] font-medium bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/40 cursor-pointer"
              >
                Q5: Vdc = 320 V
              </button>
            </div>

            {pvOverrides && (
              <button
                type="button"
                onClick={() => setPvOverrides(undefined)}
                className="px-2 py-1 rounded text-[11px] text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] bg-[var(--fs-surface)] border border-[var(--fs-border)] cursor-pointer"
              >
                Reset Overrides
              </button>
            )}
          </div>
        )}

        {/* Main Content Grid */}
        <div className="flex-1 overflow-y-auto p-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left Column (4 cols): FFT Window Controls + PV Converter Controls */}
          <div className="lg:col-span-4 space-y-3">
            {/* FFT Configuration Panel */}
            <div className="p-3 rounded-lg bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-[var(--fs-text-2)] flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5 text-amber-400" />
                  <span>Coherent FFT Settings</span>
                </span>
                <span className="text-[10px] font-mono text-[var(--fs-text-4)]">
                  Bluestein DFT
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <label className="space-y-1">
                  <span className="text-[var(--fs-text-3)] block">Fundamental f1 (Hz)</span>
                  <input
                    data-testid="fft-f1-input"
                    type="number"
                    min={1}
                    max={400}
                    value={fftSettings.f1Hz}
                    onChange={(e) =>
                      setFftSettings((p) => ({ ...p, f1Hz: Number(e.target.value) || 50 }))
                    }
                    className="w-full px-2 py-1 rounded bg-[var(--fs-input)] border border-[var(--fs-border)] font-mono text-[var(--fs-text-1)]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[var(--fs-text-3)] block">Window Cycles</span>
                  <input
                    data-testid="fft-cycles-input"
                    type="number"
                    min={1}
                    max={25}
                    value={fftSettings.fftWindowCycles}
                    onChange={(e) =>
                      setFftSettings((p) => ({
                        ...p,
                        fftWindowCycles: Number(e.target.value) || 5,
                      }))
                    }
                    className="w-full px-2 py-1 rounded bg-[var(--fs-input)] border border-[var(--fs-border)] font-mono text-[var(--fs-text-1)]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[var(--fs-text-3)] block">Sample Rate (Hz)</span>
                  <input
                    data-testid="fft-samplerate-input"
                    type="number"
                    min={2000}
                    max={200000}
                    step={1000}
                    value={fftSettings.fftSampleRateHz}
                    onChange={(e) =>
                      setFftSettings((p) => ({
                        ...p,
                        fftSampleRateHz: Number(e.target.value) || 50000,
                      }))
                    }
                    className="w-full px-2 py-1 rounded bg-[var(--fs-input)] border border-[var(--fs-border)] font-mono text-[var(--fs-text-1)]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[var(--fs-text-3)] block">Max Harmonic Order</span>
                  <input
                    data-testid="fft-max-order-input"
                    type="number"
                    min={5}
                    max={500}
                    value={fftSettings.maxHarmonicOrder}
                    onChange={(e) =>
                      setFftSettings((p) => ({
                        ...p,
                        maxHarmonicOrder: Number(e.target.value) || 60,
                      }))
                    }
                    className="w-full px-2 py-1 rounded bg-[var(--fs-input)] border border-[var(--fs-border)] font-mono text-[var(--fs-text-1)]"
                  />
                </label>
                <label className="space-y-1 col-span-2">
                  <span className="text-[var(--fs-text-3)] block">Simulation Horizon T_sim (s)</span>
                  <input
                    data-testid="fft-tsim-input"
                    type="number"
                    min={0.1}
                    max={2.0}
                    step={0.05}
                    value={fftSettings.tSimSec}
                    onChange={(e) =>
                      setFftSettings((p) => ({ ...p, tSimSec: Number(e.target.value) || 0.3 }))
                    }
                    className="w-full px-2 py-1 rounded bg-[var(--fs-input)] border border-[var(--fs-border)] font-mono text-[var(--fs-text-1)]"
                  />
                </label>
              </div>

              <div
                data-testid="power-fft-metadata"
                className="p-2 rounded bg-[var(--fs-bg)] border border-[var(--fs-border)] text-[10.5px] font-mono text-[var(--fs-text-3)] space-y-0.5"
              >
                <div>
                  FFT Size N = {report.fftSettings.fftSize} · Δf ={' '}
                  {report.fftSettings.freqResolutionHz} Hz
                </div>
                <div>
                  Window [{report.fftSettings.tWinStartSec.toFixed(3)}s ..{' '}
                  {report.fftSettings.tWinEndSec.toFixed(3)}s] · fs_eff ={' '}
                  {report.fftSettings.effectiveSampleRateHz} Hz
                </div>
                <div>
                  Evaluated Orders: 1 .. {report.fftSettings.maxOrderEvaluated} · Step:{' '}
                  {report.fftSettings.solverStepUs} µs
                </div>
              </div>
            </div>

            {/* SPWM Controls when PV inverter is active */}
            {isPv && m && effCfg && (
              <div className="p-3 rounded-lg bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-[var(--fs-text-2)] flex items-center gap-1.5">
                    <Sliders className="w-3.5 h-3.5 text-[var(--fs-accent-text)]" />
                    <span>H-Bridge &amp; SPWM Controls</span>
                  </span>
                  <span className="text-[10px] font-mono text-[var(--fs-text-4)]">
                    fc = {m.fcHz.toFixed(0)} Hz
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => applyPvCase('Unipolar SPWM', { scheme: 'unipolar' })}
                    className={`py-1.5 px-2 rounded text-xs font-medium border cursor-pointer ${
                      m.scheme === 'unipolar'
                        ? 'bg-[var(--fs-accent)] text-white border-[var(--fs-accent)]'
                        : 'bg-[var(--fs-input)] text-[var(--fs-text-2)] border-[var(--fs-border)]'
                    }`}
                  >
                    Unipolar (3-Level)
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPvCase('Bipolar SPWM', { scheme: 'bipolar' })}
                    className={`py-1.5 px-2 rounded text-xs font-medium border cursor-pointer ${
                      m.scheme === 'bipolar'
                        ? 'bg-[var(--fs-accent)] text-white border-[var(--fs-accent)]'
                        : 'bg-[var(--fs-input)] text-[var(--fs-text-2)] border-[var(--fs-border)]'
                    }`}
                  >
                    Bipolar (2-Level)
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      applyPvCase(`Load ${m.loadMode === 'A' ? 'B' : 'A'}`, {
                        loadMode: m.loadMode === 'A' ? 'B' : 'A',
                      })
                    }
                    className="py-1.5 px-2 rounded text-xs font-medium bg-[var(--fs-input)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-1)] border border-[var(--fs-border)] cursor-pointer"
                  >
                    {m.loadMode === 'A' ? 'Load A: 26.45 Ω (R)' : 'Load B: 20 Ω + 35 mH'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      applyPvCase(`LC Filter ${m.filterEnabled ? 'OFF' : 'ON'}`, {
                        filterEnabled: !m.filterEnabled,
                      })
                    }
                    className={`py-1.5 px-2 rounded text-xs font-semibold border cursor-pointer ${
                      m.filterEnabled
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                        : 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                    }`}
                  >
                    {m.filterEnabled ? 'LC Filter: ACTIVE' : 'LC Filter: BYPASSED'}
                  </button>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] text-[var(--fs-text-3)]">
                    Active Dead-Time Comp
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      applyPvCase(`Dead-Time Comp ${!m.deadTimeComp ? 'ON' : 'OFF'}`, {
                        deadTimeComp: !m.deadTimeComp,
                      })
                    }
                    className={`px-2 py-0.5 rounded text-[11px] font-mono font-semibold border cursor-pointer ${
                      m.deadTimeComp
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                        : 'bg-[var(--fs-input)] text-[var(--fs-text-3)] border-[var(--fs-border)]'
                    }`}
                  >
                    td-Comp: {m.deadTimeComp ? 'ON' : 'OFF'}
                  </button>
                </div>

                <div className="space-y-2 pt-1">
                  <div>
                    <div className="flex justify-between text-[11px]">
                      <span className="text-[var(--fs-text-3)]">PV DC Link Bus (Vdc)</span>
                      <span className="font-mono font-semibold text-[var(--fs-text-1)]">
                        {m.vdc} V
                      </span>
                    </div>
                    <input
                      type="range"
                      min={200}
                      max={500}
                      step={5}
                      value={m.vdc}
                      onChange={(e) => applyPvCase('Vdc adjust', { vdc: Number(e.target.value) })}
                      className="w-full accent-amber-500 cursor-pointer"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px]">
                      <span className="text-[var(--fs-text-3)]">Modulation Index (ma)</span>
                      <span className="font-mono font-semibold text-[var(--fs-text-1)]">
                        {m.ma.toFixed(4)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.2}
                      max={1.0}
                      step={0.002}
                      value={m.ma}
                      onChange={(e) => applyPvCase('ma adjust', { ma: Number(e.target.value) })}
                      className="w-full accent-sky-500 cursor-pointer"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px]">
                      <span className="text-[var(--fs-text-3)]">Blanking Dead-Time (td)</span>
                      <span className="font-mono font-semibold text-[var(--fs-text-1)]">
                        {m.deadTimeUs.toFixed(1)} µs
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={5}
                      step={0.5}
                      value={m.deadTimeUs}
                      onChange={(e) =>
                        applyPvCase('Dead-time adjust', { deadTimeUs: Number(e.target.value) })
                      }
                      className="w-full accent-emerald-500 cursor-pointer"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Right Column (8 cols): Compliance Indicator + Telemetry + Recharts Harmonic Breakdown + Waveforms */}
          <div className="lg:col-span-8 space-y-3">
            {/* Spec Compliance Indicator (MTE 3201) */}
            {isPv && m && (() => {
              const specHarmonicsOk = m.targetThdOk && m.targetH3Ok;
              return (
                <div
                  data-testid="power-spec-compliance-indicator"
                  className={`px-3 py-2 rounded-lg border flex flex-wrap items-center justify-between gap-2 text-xs ${
                    specHarmonicsOk
                      ? 'border-emerald-500/50 bg-emerald-950/30 text-emerald-300'
                      : 'border-red-500/60 bg-red-950/30 text-red-300'
                  }`}
                >
                  <div className="flex items-center gap-2 font-semibold">
                    {specHarmonicsOk ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                    )}
                    <span>
                      {specHarmonicsOk
                        ? 'Assignment Spec Targets Met:'
                        : 'Spec Limit Exceeded:'}{' '}
                      Vo = {m.vOutRms.toFixed(1)} V · THDv = {m.vOutThdPct.toFixed(2)}% · V3/V1 ={' '}
                      {m.vOutH3Pct.toFixed(2)}%
                    </span>
                  </div>
                <div className="flex items-center gap-2 font-mono text-[11px]">
                  <span className={m.targetThdOk ? 'text-emerald-300' : 'text-red-400 font-bold'}>
                    {m.targetThdOk ? '≤ 5% PASS' : '> 5% FAIL'}
                  </span>
                  <span>·</span>
                  <span className={m.targetH3Ok ? 'text-emerald-300' : 'text-red-400 font-bold'}>
                    {m.targetH3Ok ? 'V3 ≤ 1% OK' : 'V3 > 1% FAIL'}
                  </span>
                  <span>·</span>
                  <span className="text-slate-300">
                    td-Comp: {m.deadTimeComp ? 'ON' : 'OFF'}
                  </span>
                </div>
                </div>
              );
            })()}

            {/* KPI Telemetry Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2">
              <div className="p-2 rounded-lg bg-[var(--fs-surface-alt)] border border-[var(--fs-border)]">
                <div className="text-[10px] text-[var(--fs-text-3)]">Load Vo (RMS)</div>
                <div className="text-sm font-mono font-bold text-amber-400">
                  {report.summary.vSecondaryRms.toFixed(2)} V
                </div>
              </div>
              <div className="p-2 rounded-lg bg-[var(--fs-surface-alt)] border border-[var(--fs-border)]">
                <div className="text-[10px] text-[var(--fs-text-3)]">Bridge Vinv (RMS)</div>
                <div className="text-sm font-mono font-bold text-[var(--fs-text-1)]">
                  {report.summary.vPrimaryRms.toFixed(1)} V
                </div>
              </div>
              <div className="p-2 rounded-lg bg-[var(--fs-surface-alt)] border border-[var(--fs-border)]">
                <div className="text-[10px] text-[var(--fs-text-3)]">Load I_out (RMS)</div>
                <div className="text-sm font-mono font-bold text-sky-400">
                  {report.summary.iLoadRms.toFixed(2)} A
                </div>
              </div>
              <div className="p-2 rounded-lg bg-[var(--fs-surface-alt)] border border-[var(--fs-border)]">
                <div className="text-[10px] text-[var(--fs-text-3)]">Active Power P</div>
                <div className="text-sm font-mono font-bold text-emerald-400">
                  {report.summary.pLoadW.toFixed(1)} W
                </div>
              </div>
              <div
                className={`p-2 rounded-lg border ${
                  isPv && m && !m.targetThdOk
                    ? 'border-red-500/60 bg-red-950/25'
                    : 'bg-[var(--fs-surface-alt)] border-[var(--fs-border)]'
                }`}
              >
                <div className="text-[10px] text-[var(--fs-text-3)]">Output THDv</div>
                <div
                  className={`text-sm font-mono font-bold ${
                    isPv && m && !m.targetThdOk ? 'text-red-400' : 'text-purple-400'
                  }`}
                >
                  {report.summary.thdSecondaryPct.toFixed(2)}%
                </div>
                {isPv && m && (
                  <div
                    className={`text-[9.5px] font-mono ${
                      m.targetThdOk ? 'text-emerald-400' : 'text-red-400'
                    }`}
                  >
                    {m.targetThdOk ? '≤ 5% PASS' : '> 5% FAIL'}
                  </div>
                )}
              </div>
              <div
                className={`p-2 rounded-lg border ${
                  isPv && m && !m.targetH3Ok
                    ? 'border-red-500/60 bg-red-950/25'
                    : 'bg-[var(--fs-surface-alt)] border-[var(--fs-border)]'
                }`}
              >
                <div className="text-[10px] text-[var(--fs-text-3)]">3rd Harm (V3/V1)</div>
                <div
                  className={`text-sm font-mono font-bold ${
                    isPv && m && !m.targetH3Ok ? 'text-red-400' : 'text-sky-400'
                  }`}
                >
                  {report.summary.h3Pct.toFixed(2)}%
                </div>
                {isPv && m && (
                  <div
                    className={`text-[9.5px] font-mono ${
                      m.targetH3Ok ? 'text-emerald-400' : 'text-red-400'
                    }`}
                  >
                    {m.targetH3Ok ? 'V3 ≤ 1% OK' : 'V3 > 1% FAIL'} · td-Comp: {m.deadTimeComp ? 'ON' : 'OFF'}
                  </div>
                )}
              </div>
            </div>

            {/* Recharts Harmonic Component Breakdown */}
            <div className="p-3 rounded-lg bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--fs-text-1)]">
                  <BarChart3 className="w-3.5 h-3.5 text-purple-400" />
                  <span>Harmonic Component Breakdown (% of Fundamental)</span>
                </div>
                <button
                  type="button"
                  data-testid="power-view-gates-btn"
                  onClick={() => setShowGateZoom((v) => !v)}
                  className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium bg-[var(--fs-input)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-1)] border border-[var(--fs-border)] cursor-pointer"
                >
                  <AudioWaveform className="w-3.5 h-3.5 text-emerald-400" />
                  <span>{showGateZoom ? 'Hide Gate-Pulse Zoom' : 'View Gate Pulses (G1–G4)'}</span>
                </button>
              </div>

              <div
                data-testid="power-recharts-container"
                className="w-full h-56 rounded border border-slate-800 bg-[#070c15] p-2 cursor-crosshair"
                onMouseMove={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  setHarmonicPointer({ y: e.clientY - rect.top, width: rect.width });
                }}
                onMouseLeave={() => setHarmonicPointer(null)}
              >
                {report.hasPowerStage && chartHarmonics.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartHarmonics} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                      <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 10 }} />
                      <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} unit="%" />
                      <Tooltip
                        isAnimationActive={false}
                        cursor={
                          <RechartsCrosshairCursor
                            pointer={harmonicPointer}
                            accentColor="#fbbf24"
                            isBarChart
                          />
                        }
                        content={renderRechartsCoordinateTooltip({
                          formatLabel: (label, payload) => {
                            const row = payload?.[0]?.payload as
                              | { order?: number; freqHz?: number }
                              | undefined;
                            return row?.freqHz
                              ? `${String(label)} (${row.freqHz.toFixed(1)} Hz)`
                              : `Harmonic ${String(label)}`;
                          },
                          formatEntry: (value, name, entry) => {
                            const row = entry?.payload as
                              | { vInvRms?: number; vOutRms?: number }
                              | undefined;
                            const num = Number(value ?? 0);
                            const key = String(name ?? '');
                            if (key === 'vInvPct') {
                              const vTxt =
                                row?.vInvRms !== undefined ? ` (${row.vInvRms.toFixed(2)} V)` : '';
                              return {
                                valueText: `${num.toFixed(2)}%${vTxt}`,
                                labelText: 'Pre-Filter Vinv',
                              };
                            }
                            const vTxt =
                              row?.vOutRms !== undefined ? ` (${row.vOutRms.toFixed(2)} V)` : '';
                            return {
                              valueText: `${num.toFixed(2)}%${vTxt}`,
                              labelText: 'Post-Filter Vo',
                            };
                          },
                        })}
                      />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="vInvPct" name="Pre-Filter Vinv (%)" fill="#64748b" />
                      <Bar dataKey="vOutPct" name="Post-Filter Vo (%)" fill="#fbbf24" />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-xs text-[var(--fs-text-3)] text-center px-4">
                    {report.note ?? 'No AC or Power Converter stage detected in active schematic.'}
                  </div>
                )}
              </div>
            </div>

            {/* Time-Domain Steady Waveform + Optional 300 µs Gate-Pulse Zoom */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="p-3 rounded-lg bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-2 flex flex-col">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--fs-text-1)] flex items-center gap-1.5">
                    <Activity className="w-3.5 h-3.5 text-amber-400" />
                    <span>Steady-State Vo &amp; I_load Preview</span>
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        void exportDomSvgElement(
                          steadySvgRef.current,
                          `${activeSource.title}-steady`,
                          'svg'
                        );
                        onStatus?.('Exported steady-state waveform as SVG');
                      }}
                      className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono bg-[var(--fs-input)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-2)] border border-[var(--fs-border)] cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                      <span>SVG</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void exportDomSvgElement(
                          steadySvgRef.current,
                          `${activeSource.title}-steady`,
                          'png'
                        );
                        onStatus?.('Exported steady-state waveform as PNG');
                      }}
                      className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono bg-[var(--fs-input)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-2)] border border-[var(--fs-border)] cursor-pointer"
                    >
                      <ImageDown className="w-3 h-3" />
                      <span>PNG</span>
                    </button>
                  </div>
                </div>
                <SteadyPreviewSvg
                  svgRef={steadySvgRef}
                  points={report.waveformPreview}
                  vRms={report.summary.vSecondaryRms}
                  iRms={report.summary.iLoadRms}
                />
              </div>

              {(showGateZoom || (report.gatePulsePreview && report.gatePulsePreview.length > 0)) && (
                <div className="p-3 rounded-lg bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-2 flex flex-col">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--fs-text-1)] flex items-center gap-1.5">
                      <AudioWaveform className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Gate-Pulse &amp; Dead-Time Zoom (G1–G4)</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        void exportDomSvgElement(
                          gateZoomSvgRef.current,
                          `${activeSource.title}-gate-zoom`,
                          'svg'
                        );
                        onStatus?.('Exported gate-pulse zoom as SVG');
                      }}
                      className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-[var(--fs-input)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-2)] border border-[var(--fs-border)] cursor-pointer"
                    >
                      SVG
                    </button>
                  </div>
                  <GatePulseSvg
                    svgRef={gateZoomSvgRef}
                    points={report.gatePulsePreview ?? []}
                    deadTimeUs={m?.deadTimeUs ?? 2}
                    vdc={m?.vdc ?? 400}
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

const SteadyPreviewSvg: React.FC<{
  svgRef?: React.RefObject<SVGSVGElement | null>;
  points: PvWaveformPreviewPoint[];
  vRms: number;
  iRms: number;
}> = ({ svgRef, points, vRms, iRms }) => {
  const width = 440;
  const height = 165;
  const padL = 28;
  const padR = 14;
  const padT = 12;
  const padB = 20;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const midY = padT + plotH / 2;

  const vPeak = Math.max(20, ...points.map((p) => Math.max(Math.abs(p.vInv), Math.abs(p.vOut))));
  const iPeak = Math.max(0.5, ...points.map((p) => Math.abs(p.iLoad)));
  const n = Math.max(1, points.length - 1);

  const vInvPts = points
    .map((p, i) => `${(padL + (i / n) * plotW).toFixed(1)},${(midY - (p.vInv / vPeak) * (plotH * 0.44)).toFixed(1)}`)
    .join(' ');
  const vOutPts = points
    .map((p, i) => `${(padL + (i / n) * plotW).toFixed(1)},${(midY - (p.vOut / vPeak) * (plotH * 0.44)).toFixed(1)}`)
    .join(' ');
  const iPts = points
    .map((p, i) => `${(padL + (i / n) * plotW).toFixed(1)},${(midY - (p.iLoad / iPeak) * (plotH * 0.4)).toFixed(1)}`)
    .join(' ');

  return (
    <svg
      ref={svgRef}
      data-testid="power-steady-wave-svg"
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-40 rounded border border-slate-800 bg-[#070c15]"
    >
      <line x1={padL} y1={midY} x2={width - padR} y2={midY} stroke="#1e293b" strokeWidth="1" />
      {points.length > 1 && (
        <>
          <polyline fill="none" stroke="rgba(148,163,184,0.28)" strokeWidth="0.8" points={vInvPts} />
          <polyline fill="none" stroke="#fbbf24" strokeWidth="1.8" points={vOutPts} />
          <polyline fill="none" stroke="#38bdf8" strokeWidth="1.4" points={iPts} />
        </>
      )}
      <text x={padL + 4} y={height - 5} fill="#fbbf24" fontSize="8.5" fontFamily="monospace">
        ━ Vo ({vRms.toFixed(1)} Vrms)
      </text>
      <text x={padL + 140} y={height - 5} fill="#38bdf8" fontSize="8.5" fontFamily="monospace">
        ━ I_load ({iRms.toFixed(2)} Arms)
      </text>
    </svg>
  );
};

const GatePulseSvg: React.FC<{
  svgRef?: React.RefObject<SVGSVGElement | null>;
  points: PvGatePulsePoint[];
  deadTimeUs: number;
  vdc: number;
}> = ({ svgRef, points, deadTimeUs, vdc }) => {
  const width = 440;
  const height = 165;
  const padL = 32;
  const padR = 12;
  const plotW = width - padL - padR;
  const n = Math.max(1, points.length - 1);

  const mkPts = (fn: (p: PvGatePulsePoint) => number) =>
    points.map((p, i) => `${(padL + (i / n) * plotW).toFixed(1)},${fn(p).toFixed(1)}`).join(' ');

  return (
    <svg
      ref={svgRef}
      data-testid="power-gate-zoom-svg"
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-40 rounded border border-slate-800 bg-[#070c15]"
    >
      {points.length > 1 && (
        <>
          <polyline fill="none" stroke="#34d399" strokeWidth="1.3" points={mkPts((p) => 28 - p.g1 * 14)} />
          <polyline fill="none" stroke="#10b981" strokeWidth="1.3" points={mkPts((p) => 54 - p.g4 * 14)} />
          <polyline fill="none" stroke="#38bdf8" strokeWidth="1.3" points={mkPts((p) => 80 - p.g3 * 14)} />
          <polyline fill="none" stroke="#818cf8" strokeWidth="1.3" points={mkPts((p) => 106 - p.g2 * 14)} />
          <polyline
            fill="none"
            stroke="#fbbf24"
            strokeWidth="1.3"
            points={mkPts((p) => 132 - (p.vInv / Math.max(1, vdc)) * 14)}
          />
        </>
      )}
      <text x={padL - 4} y={24} textAnchor="end" fill="#34d399" fontSize="8" fontFamily="monospace">G1</text>
      <text x={padL - 4} y={50} textAnchor="end" fill="#10b981" fontSize="8" fontFamily="monospace">G4</text>
      <text x={padL - 4} y={76} textAnchor="end" fill="#38bdf8" fontSize="8" fontFamily="monospace">G3</text>
      <text x={padL - 4} y={102} textAnchor="end" fill="#818cf8" fontSize="8" fontFamily="monospace">G2</text>
      <text x={padL - 4} y={134} textAnchor="end" fill="#fbbf24" fontSize="8" fontFamily="monospace">Vinv</text>
      <text x={padL + 4} y={height - 6} fill="#94a3b8" fontSize="8.5" fontFamily="monospace">
        Dead-time blanking td = {deadTimeUs.toFixed(1)} µs · Zero leg shoot-through
      </text>
    </svg>
  );
};
