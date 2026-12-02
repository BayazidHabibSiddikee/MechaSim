import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  CheckCircle2,
  Download,
  RefreshCw,
  Sliders,
  UploadCloud,
  Waves,
  X,
  AlertCircle,
  AlertTriangle,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CircuitComponent,
  CircuitConnection,
  HarmonicSpectrumPoint,
} from '../types/circuit';
import { CIRCUIT_PRESETS } from '../presets/circuits';
import {
  DEFAULT_PV_INVERTER_CONFIG,
  PowerFftSettings,
  PvInverterConfig,
  SpwmScheme,
  analyzeCircuitPowerHarmonics,
  computeLcCutoffHz,
} from '../engine/pvInverterAnalysis';

export interface PvCircuitApplyPatch {
  vdc: number;
  f1Hz: number;
  fsKhz: number;
  deadTimeUs: number;
  deadTimeComp?: boolean;
  ma: number;
  scheme: SpwmScheme;
  filterEnabled: boolean;
  loadMode: 'A' | 'B';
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

type ChartViewMode = 'spectrum' | 'waveform' | 'gates';
type TraceTarget = 'vOut' | 'vInv' | 'compare' | 'iLoad';
type SpectrumUnit = 'pct' | 'rms';
type HarmonicBandFilter = 'low50' | 'all' | 'carrier';

const POWER_PRESET_IDS = [
  'pv_single_phase_inverter',
  'ac_rectifier_scope_lab',
  'multisim_opamp_scope',
] as const;

function downloadCsvFile(content: string, filename: string) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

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
  const hasActivePvInverter = useMemo(
    () =>
      components.some(
        (c) => c.type === 'vfd_drive' && String(c.properties.inverter_mode ?? '') === 'spwm_full_bridge'
      ),
    [components]
  );

  const hasActivePowerStage = useMemo(
    () =>
      hasActivePvInverter ||
      components.some(
        (c) =>
          c.type === 'ac_source' ||
          c.type === 'three_phase_source' ||
          c.type === 'bridge_rectifier' ||
          c.type === 'function_generator' ||
          c.type === 'vfd_drive'
      ),
    [components, hasActivePvInverter]
  );

  // Default to Active Circuit when it contains a power electronics stage, else PV Inverter example
  const [selectedSourceId, setSelectedSourceId] = useState<string>(() =>
    hasActivePowerStage ? 'active' : 'pv_single_phase_inverter'
  );

  // FFT Settings state (MTE 3201 defaults: f1=50 Hz, 5 final fundamental cycles, fs_fft=81,920 Hz, H1..H250)
  const [fftSettings, setFftSettings] = useState<PowerFftSettings>({
    f1Hz: 50,
    fftWindowCycles: 5,
    fftSampleRateHz: 81920,
    maxHarmonicOrder: 250,
    tSimSec: 0.3,
  });

  // Optional PV inverter operating overrides
  const [pvOverride, setPvOverride] = useState<Partial<PvInverterConfig>>({});

  // Chart presentation controls
  const [chartView, setChartView] = useState<ChartViewMode>('spectrum');
  const [traceTarget, setTraceTarget] = useState<TraceTarget>('vOut');
  const [spectrumUnit, setSpectrumUnit] = useState<SpectrumUnit>('pct');
  const [bandFilter, setBandFilter] = useState<HarmonicBandFilter>('low50');
  const [excludeFundamental, setExcludeFundamental] = useState<boolean>(false);

  // Reset source selection sensibly when modal opens if current canvas changed
  useEffect(() => {
    if (!open) return;
    setSelectedSourceId((prev) => {
      if (prev === 'active' || POWER_PRESET_IDS.includes(prev as (typeof POWER_PRESET_IDS)[number])) {
        if (prev === 'active' && !hasActivePowerStage) return 'pv_single_phase_inverter';
        return prev;
      }
      return hasActivePowerStage ? 'active' : 'pv_single_phase_inverter';
    });
  }, [open, hasActivePowerStage]);

  const targetCircuit = useMemo(() => {
    if (selectedSourceId === 'active') {
      return {
        id: 'active',
        label: `Active Canvas · ${circuitName}`,
        components,
        connections,
      };
    }
    const preset =
      CIRCUIT_PRESETS.find((p) => p.id === selectedSourceId) ??
      CIRCUIT_PRESETS.find((p) => p.id === 'pv_single_phase_inverter');
    return {
      id: preset?.id ?? 'pv_single_phase_inverter',
      label: preset?.title ?? 'Single-Phase PV Inverter',
      components: preset?.data.components ?? components,
      connections: preset?.data.connections ?? connections,
    };
  }, [selectedSourceId, circuitName, components, connections]);

  const report = useMemo(
    () =>
      analyzeCircuitPowerHarmonics(
        targetCircuit.components,
        targetCircuit.connections,
        fftSettings,
        pvOverride
      ),
    [targetCircuit.components, targetCircuit.connections, fftSettings, pvOverride]
  );

  // Merged PV settings for controlled inputs
  const effectivePv = useMemo<PvInverterConfig>(() => {
    const base = report.extractedPvConfig ?? DEFAULT_PV_INVERTER_CONFIG;
    return {
      ...base,
      ...pvOverride,
      f1Hz: fftSettings.f1Hz,
      fftWindowCycles: fftSettings.fftWindowCycles,
      fftSampleRateHz: fftSettings.fftSampleRateHz,
      maxHarmonicOrder: fftSettings.maxHarmonicOrder,
      tSimSec: fftSettings.tSimSec,
    };
  }, [report.extractedPvConfig, pvOverride, fftSettings]);

  const nyquistOrderLimit = Math.floor(
    fftSettings.fftSampleRateHz / (2 * Math.max(1, fftSettings.f1Hz))
  );

  // Filter harmonic spectrum data for Recharts readability
  const chartSpectrumData = useMemo(() => {
    let rows = report.harmonicSpectrum;
    if (excludeFundamental) {
      rows = rows.filter((r) => r.order > 1);
    }
    if (bandFilter === 'low50') {
      return rows.filter((r) => r.order <= 50);
    }
    if (bandFilter === 'carrier') {
      const carrierOrder = report.metrics
        ? Math.round(report.metrics.fsHz / Math.max(1, fftSettings.f1Hz))
        : 200;
      const minOrd = Math.max(1, carrierOrder - 25);
      const maxOrd = carrierOrder + 25;
      const band = rows.filter(
        (r) => (r.order >= minOrd && r.order <= maxOrd) || (r.order >= 2 * carrierOrder - 25 && r.order <= 2 * carrierOrder + 25)
      );
      return band.length > 0 ? band : rows.slice(-60);
    }
    // In 'all' mode up to 500 harmonics, keep up to 120 most significant + low-order bars so SVG renders crisply
    if (rows.length > 140) {
      return rows.filter(
        (r) =>
          r.order <= 35 ||
          r.vOutPct >= 0.08 ||
          r.vInvPct >= 0.4 ||
          r.iLoadPct >= 0.15
      );
    }
    return rows;
  }, [report.harmonicSpectrum, report.metrics, bandFilter, excludeFundamental, fftSettings.f1Hz]);

  // Key harmonic breakdown table rows (H1, H3, H5, H7 + top carrier/sideband orders)
  const keyHarmonicRows = useMemo(() => {
    const map = new Map<number, HarmonicSpectrumPoint>();
    for (const pt of report.harmonicSpectrum) {
      map.set(pt.order, pt);
    }
    const baseOrders = [1, 2, 3, 5, 7, 9, 11, 13];
    const picked = new Map<number, HarmonicSpectrumPoint>();
    for (const ord of baseOrders) {
      const hit = map.get(ord);
      if (hit) picked.set(ord, hit);
    }
    // Add top 6 higher-order dominant harmonics (>13)
    const high = report.harmonicSpectrum
      .filter((p) => p.order > 13)
      .slice()
      .sort((a, b) => Math.max(b.vInvPct, b.vOutPct) - Math.max(a.vInvPct, a.vOutPct))
      .slice(0, 6);
    for (const pt of high) picked.set(pt.order, pt);
    return Array.from(picked.values()).sort((a, b) => a.order - b.order);
  }, [report.harmonicSpectrum]);

  const stackedGateData = useMemo(() => {
    const pts = report.gatePulsePreview ?? [];
    return pts.map((p) => ({
      tUs: p.tUs,
      g1Trace: p.g1 + 54,
      g4Trace: p.g4 + 36,
      g3Trace: p.g3 + 18,
      g2Trace: p.g2,
      g1Raw: p.g1,
      g4Raw: p.g4,
      g3Raw: p.g3,
      g2Raw: p.g2,
      vInv: p.vInv,
    }));
  }, [report.gatePulsePreview]);

  useEffect(() => {
    if (chartView === 'gates' && (!report.gatePulsePreview || report.gatePulsePreview.length === 0)) {
      setChartView('spectrum');
    }
  }, [chartView, report.gatePulsePreview]);

  if (!open) return null;

  const isPv = report.topologyKind === 'pv_inverter';
  const m = report.metrics;
  const thdValuePct =
    report.topologyKind === 'diode_rectifier'
      ? report.summary.thdCurrentPct
      : report.summary.thdSecondaryPct;
  const thdExceedsTarget = thdValuePct > 5;
  const v3ExceedsTarget = report.summary.h3Pct > 1;
  const specLimitFailed = thdExceedsTarget || v3ExceedsTarget;

  const handleExportCsv = () => {
    const headerLines = [
      `# RoboSim Power Electronics & FFT Harmonic Report`,
      `# Circuit: ${targetCircuit.label}`,
      `# Topology: ${report.topologyLabel}`,
      `# f1_Hz=${report.fftSettings.f1Hz}, Cycles=${report.fftSettings.fftWindowCycles}, fs_fft_Hz=${report.fftSettings.effectiveSampleRateHz}, FFT_Size=${report.fftSettings.fftSize}, df_Hz=${report.fftSettings.freqResolutionHz}, Window=[${report.fftSettings.tWinStartSec}s..${report.fftSettings.tWinEndSec}s], SolverStep_us=${report.fftSettings.solverStepUs}`,
      'Order,Freq_Hz,V_PreFilter_Vrms,V_PreFilter_Pct,V_Out_Vrms,V_Out_Pct,I_Load_Arms,I_Load_Pct',
    ];
    const body = report.harmonicSpectrum.map(
      (r) =>
        `${r.order},${r.freqHz},${r.vInvRms},${r.vInvPct},${r.vOutRms},${r.vOutPct},${r.iLoadRms},${r.iLoadPct}`
    );
    const fname = `fft-harmonics-${targetCircuit.id}-${fftSettings.f1Hz}hz-${fftSettings.fftWindowCycles}cyc.csv`;
    downloadCsvFile([...headerLines, ...body].join('\n'), fname);
    onStatus?.(`Exported FFT harmonic spectrum CSV: ${fname}`);
  };

  const handleApplyPvToSchematic = () => {
    if (!onApplyPvOverrides) return;
    onApplyPvOverrides({
      vdc: effectivePv.vdc,
      f1Hz: effectivePv.f1Hz,
      fsKhz: Number((effectivePv.fsHz / 1000).toFixed(2)),
      deadTimeUs: effectivePv.deadTimeUs,
      deadTimeComp: Boolean(effectivePv.deadTimeComp),
      ma: Number(effectivePv.ma.toFixed(4)),
      scheme: effectivePv.scheme,
      filterEnabled: effectivePv.filterEnabled,
      loadMode: effectivePv.loadMode,
    });
    setPvOverride({});
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 sm:p-5 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Power Electronics Analysis and Harmonic Spectrum"
      data-testid="power-electronics-modal"
    >
      <div className="w-full max-w-[1400px] h-[92vh] max-h-[920px] flex flex-col rounded-xl bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] shadow-2xl overflow-hidden text-[var(--fs-text-1)]">
        {/* Top Modal Header Bar */}
        <header className="h-13 shrink-0 px-5 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <BarChart3 className="w-4 h-4 text-[var(--fs-accent-text)] shrink-0" />
            <h2 className="text-sm font-semibold tracking-tight whitespace-nowrap shrink-0">
              Power Electronics Analysis
            </h2>
            <span className="hidden md:inline text-xs text-[var(--fs-text-3)] truncate">
              <span aria-hidden="true">· </span>
              {report.topologyLabel}
              <span aria-hidden="true"> · </span>
              Coherent {fftSettings.fftWindowCycles}-Cycle FFT
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="power-export-csv-btn"
              disabled={!report.hasPowerStage}
              onClick={handleExportCsv}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[var(--fs-border)] bg-[var(--fs-elevated)] hover:border-[var(--fs-accent-border)] hover:bg-[var(--fs-elevated-hover)] text-xs font-medium text-[var(--fs-text-1)] disabled:opacity-40 whitespace-nowrap cursor-pointer transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-[var(--fs-accent-text)] shrink-0" />
              <span>Export FFT CSV</span>
            </button>
            <button
              type="button"
              data-testid="power-modal-close-btn"
              onClick={onClose}
              aria-label="Close Power Electronics Analysis"
              className="p-1.5 rounded-md text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Main 2-Column Analytical Body */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          {/* Left Configuration Column */}
          <aside className="w-full lg:w-[336px] shrink-0 bg-[var(--fs-surface-alt)] border-b lg:border-b-0 lg:border-r border-[var(--fs-border)] p-4 overflow-y-auto space-y-5 max-h-[38vh] lg:max-h-none">
            {/* Section 1: Circuit Under Test */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold tracking-tight text-[var(--fs-text-2)]">
                  Circuit Under Test
                </span>
                {selectedSourceId !== 'active' && (
                  <button
                    type="button"
                    onClick={() => {
                      onLoadPreset(selectedSourceId);
                      setSelectedSourceId('active');
                      setPvOverride({});
                    }}
                    className="flex items-center gap-1 text-xs font-medium text-[var(--fs-accent-text)] hover:underline whitespace-nowrap cursor-pointer"
                  >
                    <UploadCloud className="w-3.5 h-3.5 shrink-0" />
                    <span>Load on Canvas</span>
                  </button>
                )}
              </div>

              <select
                data-testid="power-circuit-select"
                aria-label="Select circuit for power electronics analysis"
                value={selectedSourceId}
                onChange={(e) => {
                  setSelectedSourceId(e.target.value);
                  setPvOverride({});
                }}
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md px-2.5 py-2 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)] cursor-pointer"
              >
                <option value="active">Active Canvas ({circuitName})</option>
                {POWER_PRESET_IDS.map((pid) => {
                  const preset = CIRCUIT_PRESETS.find((p) => p.id === pid);
                  if (!preset) return null;
                  return (
                    <option key={preset.id} value={preset.id}>
                      Example · {preset.title}
                    </option>
                  );
                })}
              </select>
            </section>

            {/* Section 2: FFT Configuration (MTE 3201 Guideline #5) */}
            <section className="pt-4 border-t border-[var(--fs-border)] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold tracking-tight text-[var(--fs-text-2)] flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-[var(--fs-accent-text)] shrink-0" />
                  <span>FFT Settings (MTE 3201)</span>
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setFftSettings({
                      f1Hz: 50,
                      fftWindowCycles: 5,
                      fftSampleRateHz: 81920,
                      maxHarmonicOrder: 250,
                      tSimSec: 0.3,
                    })
                  }
                  className="text-[11px] font-medium text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] cursor-pointer"
                >
                  Defaults
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="block space-y-1">
                  <span className="text-[11px] text-[var(--fs-text-3)]">Fundamental f1 (Hz)</span>
                  <input
                    type="number"
                    data-testid="fft-f1-input"
                    aria-label="Fundamental frequency Hz"
                    min={10}
                    max={400}
                    step={1}
                    value={fftSettings.f1Hz}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isFinite(val) && val >= 1) {
                        setFftSettings((s) => ({ ...s, f1Hz: Math.min(400, val) }));
                      }
                    }}
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md px-2.5 py-1.5 text-xs font-mono tabular-nums text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] text-[var(--fs-text-3)]">Window Cycles</span>
                  <input
                    type="number"
                    data-testid="fft-cycles-input"
                    aria-label="Fundamental cycles in FFT window"
                    min={1}
                    max={25}
                    step={1}
                    value={fftSettings.fftWindowCycles}
                    onChange={(e) => {
                      const val = Math.round(Number(e.target.value));
                      if (Number.isFinite(val) && val >= 1) {
                        setFftSettings((s) => ({ ...s, fftWindowCycles: Math.min(25, val) }));
                      }
                    }}
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md px-2.5 py-1.5 text-xs font-mono tabular-nums text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="grid grid-cols-2 p-0.5 rounded-md bg-[var(--fs-input)] border border-[var(--fs-border)]">
                  {[50, 60].map((hz) => (
                    <button
                      key={hz}
                      type="button"
                      onClick={() => setFftSettings((s) => ({ ...s, f1Hz: hz }))}
                      className={`py-1 rounded text-[11px] font-mono tabular-nums whitespace-nowrap cursor-pointer transition-colors ${
                        fftSettings.f1Hz === hz
                          ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] font-semibold'
                          : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                      }`}
                    >
                      {hz} Hz
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-3 p-0.5 rounded-md bg-[var(--fs-input)] border border-[var(--fs-border)]">
                  {[1, 5, 10].map((cyc) => (
                    <button
                      key={cyc}
                      type="button"
                      onClick={() => setFftSettings((s) => ({ ...s, fftWindowCycles: cyc }))}
                      className={`py-1 rounded text-[11px] font-mono tabular-nums whitespace-nowrap cursor-pointer transition-colors ${
                        fftSettings.fftWindowCycles === cyc
                          ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] font-semibold'
                          : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                      }`}
                    >
                      {cyc}c
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block space-y-1">
                  <span className="text-[11px] text-[var(--fs-text-3)]">Sampling Frequency fs_fft (Hz)</span>
                  <input
                    type="number"
                    data-testid="fft-samplerate-input"
                    aria-label="FFT sampling frequency Hz"
                    min={2000}
                    max={200000}
                    step={1000}
                    value={fftSettings.fftSampleRateHz}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isFinite(val) && val >= 2000) {
                        setFftSettings((s) => ({ ...s, fftSampleRateHz: Math.min(200000, val) }));
                      }
                    }}
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md px-2.5 py-1.5 text-xs font-mono tabular-nums text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                  />
                </label>

                <div className="grid grid-cols-4 p-0.5 rounded-md bg-[var(--fs-input)] border border-[var(--fs-border)]">
                  {[
                    { label: '20k', hz: 20000 },
                    { label: '50k', hz: 50000 },
                    { label: '81.92k', hz: 81920 },
                    { label: '100k', hz: 100000 },
                  ].map((opt) => (
                    <button
                      key={opt.hz}
                      type="button"
                      onClick={() => setFftSettings((s) => ({ ...s, fftSampleRateHz: opt.hz }))}
                      className={`py-1 rounded text-[11px] font-mono tabular-nums whitespace-nowrap cursor-pointer transition-colors ${
                        fftSettings.fftSampleRateHz === opt.hz
                          ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] font-semibold'
                          : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="block space-y-1">
                  <span className="text-[11px] text-[var(--fs-text-3)]">Max Harmonic (Hmax)</span>
                  <input
                    type="number"
                    data-testid="fft-max-order-input"
                    aria-label="Maximum harmonic order"
                    min={10}
                    max={500}
                    step={5}
                    value={fftSettings.maxHarmonicOrder}
                    onChange={(e) => {
                      const val = Math.round(Number(e.target.value));
                      if (Number.isFinite(val) && val >= 10) {
                        setFftSettings((s) => ({ ...s, maxHarmonicOrder: Math.min(500, val) }));
                      }
                    }}
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md px-2.5 py-1.5 text-xs font-mono tabular-nums text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] text-[var(--fs-text-3)]">Duration Tsim (s)</span>
                  <input
                    type="number"
                    data-testid="fft-tsim-input"
                    aria-label="Simulation duration seconds"
                    min={0.15}
                    max={2.0}
                    step={0.05}
                    value={fftSettings.tSimSec}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isFinite(val) && val >= 0.1) {
                        setFftSettings((s) => ({ ...s, tSimSec: Math.min(2.0, val) }));
                      }
                    }}
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md px-2.5 py-1.5 text-xs font-mono tabular-nums text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 p-0.5 rounded-md bg-[var(--fs-input)] border border-[var(--fs-border)]">
                {[50, 250, 450].map((ord) => (
                  <button
                    key={ord}
                    type="button"
                    onClick={() => setFftSettings((s) => ({ ...s, maxHarmonicOrder: ord }))}
                    className={`py-1 rounded text-[11px] font-mono tabular-nums whitespace-nowrap cursor-pointer transition-colors ${
                      fftSettings.maxHarmonicOrder === ord
                        ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] font-semibold'
                        : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                    }`}
                  >
                    H1–H{ord}
                  </button>
                ))}
              </div>

              {fftSettings.maxHarmonicOrder > nyquistOrderLimit && (
                <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-[11px] text-[var(--fs-warn-text)] leading-snug">
                  Nyquist cap at {fftSettings.fftSampleRateHz.toLocaleString()} Hz limits resolvable harmonics to H{nyquistOrderLimit}. Raise fs_fft to inspect higher orders.
                </div>
              )}
            </section>

            {/* Section 3: Inverter & Load Operating Overrides (PV Inverter Only) */}
            {isPv && (
              <section className="pt-4 border-t border-[var(--fs-border)] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold tracking-tight text-[var(--fs-text-2)] flex items-center gap-1.5">
                    <Sliders className="w-3.5 h-3.5 text-[var(--fs-warn-text)] shrink-0" />
                    <span>PV Inverter Stage</span>
                  </span>
                  {Object.keys(pvOverride).length > 0 && (
                    <button
                      type="button"
                      onClick={() => setPvOverride({})}
                      className="flex items-center gap-1 text-[11px] font-medium text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3 shrink-0" />
                      <span>Reset</span>
                    </button>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="grid grid-cols-2 gap-1 p-0.5 bg-[var(--fs-input)] rounded-md border border-[var(--fs-border)]">
                    {(['unipolar', 'bipolar'] as const).map((sch) => (
                      <button
                        key={sch}
                        type="button"
                        onClick={() => setPvOverride((p) => ({ ...p, scheme: sch }))}
                        className={`py-1.5 text-[11px] font-semibold rounded whitespace-nowrap cursor-pointer transition-colors ${
                          effectivePv.scheme === sch
                            ? 'bg-[var(--fs-accent)] text-white'
                            : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                        }`}
                      >
                        {sch === 'unipolar' ? 'Unipolar' : 'Bipolar'}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-1 p-0.5 bg-[var(--fs-input)] rounded-md border border-[var(--fs-border)]">
                    {[
                      { val: true, label: 'LC Filter ON' },
                      { val: false, label: 'Unfiltered' },
                    ].map((opt) => (
                      <button
                        key={String(opt.val)}
                        type="button"
                        onClick={() => setPvOverride((p) => ({ ...p, filterEnabled: opt.val }))}
                        className={`py-1.5 text-[11px] font-semibold rounded whitespace-nowrap cursor-pointer transition-colors ${
                          effectivePv.filterEnabled === opt.val
                            ? 'bg-emerald-600 text-white'
                            : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-1 p-0.5 bg-[var(--fs-input)] rounded-md border border-[var(--fs-border)]">
                    {(['A', 'B'] as const).map((lm) => (
                      <button
                        key={lm}
                        type="button"
                        onClick={() => setPvOverride((p) => ({ ...p, loadMode: lm }))}
                        className={`py-1.5 text-[11px] font-semibold rounded whitespace-nowrap cursor-pointer transition-colors ${
                          effectivePv.loadMode === lm
                            ? 'bg-amber-600 text-white'
                            : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                        }`}
                      >
                        {lm === 'A' ? 'Load A (26.45Ω)' : 'Load B (R-L)'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--fs-text-3)]">DC Link Vdc (V)</span>
                    <input
                      type="number"
                      min={100}
                      max={800}
                      step={10}
                      value={effectivePv.vdc}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v) && v >= 50) setPvOverride((p) => ({ ...p, vdc: v }));
                      }}
                      className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md px-2.5 py-1.5 text-xs font-mono tabular-nums text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--fs-text-3)]">Modulation ma</span>
                    <input
                      type="number"
                      min={0.1}
                      max={1.2}
                      step={0.01}
                      value={Number(effectivePv.ma.toFixed(4))}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v) && v >= 0.05) setPvOverride((p) => ({ ...p, ma: v }));
                      }}
                      className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md px-2.5 py-1.5 text-xs font-mono tabular-nums text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="grid grid-cols-2 p-0.5 rounded-md bg-[var(--fs-input)] border border-[var(--fs-border)]">
                    {[400, 320].map((vdcPreset) => (
                      <button
                        key={vdcPreset}
                        type="button"
                        onClick={() => setPvOverride((p) => ({ ...p, vdc: vdcPreset }))}
                        className={`py-1 rounded text-[10.5px] font-mono tabular-nums whitespace-nowrap cursor-pointer transition-colors ${
                          effectivePv.vdc === vdcPreset
                            ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] font-semibold'
                            : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                        }`}
                      >
                        {vdcPreset}V
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 p-0.5 rounded-md bg-[var(--fs-input)] border border-[var(--fs-border)]">
                    {[0.8132, 0.865].map((maPreset) => (
                      <button
                        key={maPreset}
                        type="button"
                        onClick={() => setPvOverride((p) => ({ ...p, ma: maPreset }))}
                        className={`py-1 rounded text-[10.5px] font-mono tabular-nums whitespace-nowrap cursor-pointer transition-colors ${
                          Math.abs(effectivePv.ma - maPreset) < 0.001
                            ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] font-semibold'
                            : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                        }`}
                      >
                        {maPreset}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--fs-text-3)]">Carrier fs (kHz)</span>
                    <input
                      type="number"
                      min={1}
                      max={30}
                      step={0.5}
                      value={Number((effectivePv.fsHz / 1000).toFixed(2))}
                      onChange={(e) => {
                        const khz = Number(e.target.value);
                        if (Number.isFinite(khz) && khz >= 0.5) {
                          setPvOverride((p) => ({ ...p, fsHz: khz * 1000 }));
                        }
                      }}
                      className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md px-2.5 py-1.5 text-xs font-mono tabular-nums text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--fs-text-3)]">Dead Time td (µs)</span>
                    <input
                      type="number"
                      min={0}
                      max={15}
                      step={0.5}
                      value={effectivePv.deadTimeUs}
                      onChange={(e) => {
                        const td = Number(e.target.value);
                        if (Number.isFinite(td) && td >= 0) setPvOverride((p) => ({ ...p, deadTimeUs: td }));
                      }}
                      className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md px-2.5 py-1.5 text-xs font-mono tabular-nums text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                    />
                  </label>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setPvOverride((p) => ({
                      ...p,
                      deadTimeComp: !(p.deadTimeComp ?? effectivePv.deadTimeComp),
                    }))
                  }
                  aria-pressed={Boolean(effectivePv.deadTimeComp)}
                  className={`w-full py-1.5 px-2.5 rounded-md text-xs font-mono border flex items-center justify-between cursor-pointer transition-colors ${
                    effectivePv.deadTimeComp
                      ? 'bg-emerald-500/15 border-emerald-500/50 text-[var(--fs-ok-text)] font-semibold'
                      : 'bg-[var(--fs-input)] border-[var(--fs-border-strong)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
                  }`}
                >
                  <span>Dead-Time Compensation</span>
                  <span>td-Comp: {effectivePv.deadTimeComp ? 'ON' : 'OFF'}</span>
                </button>

                <div className="text-[11px] font-mono tabular-nums text-[var(--fs-text-3)] leading-relaxed">
                  LC Tank: L = {effectivePv.filterL_mH} mH · C = {effectivePv.filterC_uF.toFixed(2)} µF · fc ={' '}
                  {computeLcCutoffHz(effectivePv.filterL_mH, effectivePv.filterC_uF).toFixed(1)} Hz
                </div>

                {selectedSourceId === 'active' && hasActivePvInverter && onApplyPvOverrides && (
                  <button
                    type="button"
                    data-testid="power-apply-pv-btn"
                    onClick={handleApplyPvToSchematic}
                    className="w-full py-2 px-3 rounded-md bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] text-xs font-semibold text-white cursor-pointer transition-colors"
                  >
                    Apply Operating Params to Canvas
                  </button>
                )}
              </section>
            )}
          </aside>

          {/* Right Chart & Harmonic Data Viewport */}
          <main className="flex-1 min-w-0 min-h-0 flex flex-col p-4 gap-3.5 overflow-y-auto bg-[var(--fs-bg)]">
            {!report.hasPowerStage ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center gap-4 p-8 rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)]">
                <Waves className="w-10 h-10 text-[var(--fs-accent-text)]" />
                <div className="space-y-1.5 max-w-md">
                  <h3 className="text-sm font-semibold text-[var(--fs-text-1)]">
                    No AC or Power Electronics Stage Detected
                  </h3>
                  <p className="text-xs text-[var(--fs-text-3)] leading-relaxed">
                    {report.note}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedSourceId('pv_single_phase_inverter')}
                  className="px-4 py-2 rounded-md bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] text-xs font-semibold text-white cursor-pointer transition-colors"
                >
                  Analyze Single-Phase PV Inverter Example
                </button>
              </div>
            ) : (
              <>
                {/* Assignment Spec Compliance Indicator (Red highlight when THD > 5% or V3/V1 > 1%) */}
                <div
                  data-testid="power-spec-compliance-indicator"
                  role="status"
                  className={`px-3.5 py-2.5 rounded-lg border flex flex-wrap items-center justify-between gap-2 text-xs shrink-0 ${
                    specLimitFailed
                      ? 'border-red-500/60 bg-red-950/30 text-[var(--fs-err-text)]'
                      : 'border-emerald-500/40 bg-emerald-500/10 text-[var(--fs-ok-text)]'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {specLimitFailed ? (
                      <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 text-[var(--fs-ok-text)] shrink-0" />
                    )}
                    <span className="font-semibold">
                      {specLimitFailed
                        ? 'Spec Limit Exceeded:'
                        : 'Assignment Spec Targets Met:'}
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-[var(--fs-text-1)]">
                      {specLimitFailed
                        ? [
                            thdExceedsTarget
                              ? `${report.topologyKind === 'diode_rectifier' ? 'THDi' : 'THDv'} ${thdValuePct.toFixed(2)}% > 5%`
                              : null,
                            v3ExceedsTarget ? `V3/V1 ${report.summary.h3Pct.toFixed(2)}% > 1%` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')
                        : `THD ${thdValuePct.toFixed(2)}% ≤ 5% · V3/V1 ${report.summary.h3Pct.toFixed(2)}% ≤ 1%`}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5 font-mono tabular-nums text-[11px]">
                    <span className={thdExceedsTarget ? 'text-red-400 font-semibold' : 'text-[var(--fs-ok-text)] font-medium'}>
                      THD {thdExceedsTarget ? 'FAIL (>5%)' : 'OK (≤5%)'}
                    </span>
                    <span className="text-[var(--fs-text-4)]" aria-hidden="true">·</span>
                    <span className={v3ExceedsTarget ? 'text-red-400 font-semibold' : 'text-[var(--fs-ok-text)] font-medium'}>
                      V3/V1 {v3ExceedsTarget ? 'FAIL (>1%)' : 'OK (≤1%)'}
                    </span>
                  </div>
                </div>

                {/* Top Metrics KPI Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-2.5 shrink-0">
                  <div className="p-3 rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)]">
                    <div className="text-[11px] text-[var(--fs-text-3)]">
                      {isPv ? 'Output Voltage Vo,rms' : 'Secondary RMS'}
                    </div>
                    <div className="mt-1 flex items-baseline justify-between gap-1 font-mono tabular-nums">
                      <span className="text-lg font-bold text-[var(--fs-text-1)]">
                        {report.summary.vSecondaryRms.toFixed(2)}
                        <span className="text-xs font-normal text-[var(--fs-text-3)] ml-1">V</span>
                      </span>
                      {m && (
                        <span
                          className={`text-[10.5px] font-semibold whitespace-nowrap ${
                            m.targetVoltageOk ? 'text-[var(--fs-ok-text)]' : 'text-[var(--fs-warn-text)]'
                          }`}
                        >
                          {m.targetVoltageOk ? '230V±5% OK' : 'OUT OF BAND'}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-[10.5px] font-mono tabular-nums text-[var(--fs-text-4)] truncate">
                      V1 = {report.summary.vFundRms.toFixed(2)} V · Pre = {report.summary.vPrimaryRms.toFixed(1)} V
                    </div>
                  </div>

                  <div
                    data-testid="kpi-thd-card"
                    className={`p-3 rounded-lg border transition-colors ${
                      thdExceedsTarget
                        ? 'border-red-500/60 bg-red-950/25'
                        : 'border-[var(--fs-border)] bg-[var(--fs-surface)]'
                    }`}
                  >
                    <div className={`text-[11px] ${thdExceedsTarget ? 'text-[var(--fs-err-text)] font-medium' : 'text-[var(--fs-text-3)]'}`}>
                      {report.topologyKind === 'diode_rectifier' ? 'AC Line Current THDi' : 'Output Voltage THDv'}
                    </div>
                    <div className="mt-1 flex items-baseline justify-between gap-1 font-mono tabular-nums">
                      <span className={`text-lg font-bold ${thdExceedsTarget ? 'text-red-400' : 'text-[var(--fs-accent-text)]'}`}>
                        {thdValuePct.toFixed(2)}%
                      </span>
                      <span
                        data-testid="kpi-thd-status"
                        className={`text-[10.5px] font-semibold whitespace-nowrap ${
                          thdExceedsTarget ? 'text-red-400' : 'text-[var(--fs-ok-text)]'
                        }`}
                      >
                        {thdExceedsTarget ? '> 5% FAIL' : '≤ 5% PASS'}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[10.5px] font-mono tabular-nums text-[var(--fs-text-4)] truncate">
                      {m
                        ? `Pre THD = ${m.vInvThdPct.toFixed(1)}% · ≤50th = ${m.vOutThd50Pct.toFixed(2)}%`
                        : `Primary THDv = ${report.summary.thdPrimaryPct.toFixed(2)}%`}
                    </div>
                  </div>

                  <div
                    data-testid="kpi-v3-card"
                    className={`p-3 rounded-lg border transition-colors ${
                      v3ExceedsTarget
                        ? 'border-red-500/60 bg-red-950/25'
                        : 'border-[var(--fs-border)] bg-[var(--fs-surface)]'
                    }`}
                  >
                    <div className={`text-[11px] ${v3ExceedsTarget ? 'text-[var(--fs-err-text)] font-medium' : 'text-[var(--fs-text-3)]'}`}>
                      Low-Order Harmonics (V3 / V5)
                    </div>
                    <div className="mt-1 flex items-baseline justify-between gap-1 font-mono tabular-nums">
                      <span className={`text-lg font-bold ${v3ExceedsTarget ? 'text-red-400' : 'text-[var(--fs-text-1)]'}`}>
                        {report.summary.h3Pct.toFixed(2)}% / {report.summary.h5Pct.toFixed(2)}%
                      </span>
                      <span
                        data-testid="kpi-v3-status"
                        className={`text-[10.5px] font-semibold whitespace-nowrap ${
                          v3ExceedsTarget ? 'text-red-400' : 'text-[var(--fs-ok-text)]'
                        }`}
                      >
                        {v3ExceedsTarget ? 'V3 > 1% FAIL' : 'V3 ≤ 1% OK'}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[10.5px] font-mono tabular-nums text-[var(--fs-text-4)] truncate">
                      {m
                        ? `V3 = ${m.vOutH3Rms.toFixed(2)}V · V5 = ${m.vOutH5Rms.toFixed(2)}V`
                        : `${3 * report.fftSettings.f1Hz} Hz / ${5 * report.fftSettings.f1Hz} Hz`}
                    </div>
                  </div>

                  <div className="p-3 rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)]">
                    <div className="text-[11px] text-[var(--fs-text-3)]">Load Current &amp; Power</div>
                    <div className="mt-1 flex items-baseline justify-between gap-1 font-mono tabular-nums">
                      <span className="text-lg font-bold text-[var(--fs-ok-text)]">
                        {report.summary.iLoadRms.toFixed(2)}
                        <span className="text-xs font-normal text-[var(--fs-text-3)] ml-1">A</span>
                      </span>
                      <span className="text-[10.5px] text-[var(--fs-text-2)] whitespace-nowrap">
                        Ipk {report.summary.iLoadPk.toFixed(2)} A
                      </span>
                    </div>
                    <div className="mt-0.5 text-[10.5px] font-mono tabular-nums text-[var(--fs-text-4)] truncate">
                      P = {report.summary.pLoadW.toFixed(0)} W · {report.summary.loadLabel}
                    </div>
                  </div>

                  {m && (
                    <div className="p-3 rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] col-span-2 sm:col-span-2 xl:col-span-1">
                      <div className="text-[11px] text-[var(--fs-text-3)] truncate">
                        Switch Rating ({m.switchRatingV}V / {m.switchRatingA}A +{m.safetyMarginPct}%)
                      </div>
                      <div className="mt-1 flex items-center gap-1.5 font-mono tabular-nums">
                        {m.switchVoltageOk && m.switchCurrentOk ? (
                          <CheckCircle2 className="w-4 h-4 text-[var(--fs-ok-text)] shrink-0" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 text-[var(--fs-warn-text)] shrink-0" />
                        )}
                        <span className="text-base font-bold text-[var(--fs-text-1)]">
                          {m.vSwitchReqV}V / {m.iSwitchReqA}A
                        </span>
                      </div>
                      <div className="mt-0.5 text-[10.5px] font-mono tabular-nums text-[var(--fs-text-4)] truncate">
                        ma,ideal = {m.maIdealFor230V.toFixed(4)} · Active = {m.ma.toFixed(4)}
                      </div>
                    </div>
                  )}
                </div>

                {/* Explicit FFT Window & Solver Metadata Line (MTE 3201 Guideline #5) */}
                <div
                  data-testid="power-fft-metadata"
                  className="px-3.5 py-2 rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] text-[11px] font-mono tabular-nums text-[var(--fs-text-3)] flex flex-wrap items-center gap-x-2.5 gap-y-1 shrink-0"
                >
                  <span>
                    f1 = <strong className="text-[var(--fs-text-1)] font-semibold">{report.fftSettings.f1Hz} Hz</strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Cycles = <strong className="text-[var(--fs-text-1)] font-semibold">{report.fftSettings.fftWindowCycles}</strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Window = [{report.fftSettings.tWinStartSec.toFixed(4)}s .. {report.fftSettings.tWinEndSec.toFixed(4)}s]
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    fs_fft = <strong className="text-[var(--fs-text-1)] font-semibold">{report.fftSettings.effectiveSampleRateHz.toLocaleString()} Hz</strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>N = {report.fftSettings.fftSize.toLocaleString()} pts</span>
                  <span aria-hidden="true">·</span>
                  <span>Δf = {report.fftSettings.freqResolutionHz} Hz</span>
                  <span aria-hidden="true">·</span>
                  <span>Δt_solver = {report.fftSettings.solverStepUs} µs</span>
                  <span aria-hidden="true">·</span>
                  <span>Range = H1–H{report.fftSettings.maxOrderEvaluated}</span>
                </div>

                {/* Primary Recharts Visualization Card */}
                <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] p-3.5 shrink-0 space-y-3">
                  {/* Chart Controls Toolbar */}
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex items-center p-0.5 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border)]">
                        <button
                          type="button"
                          data-testid="power-view-spectrum-btn"
                          onClick={() => setChartView('spectrum')}
                          className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                            chartView === 'spectrum'
                              ? 'bg-[var(--fs-accent)] text-white'
                              : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                          }`}
                        >
                          <BarChart3 className="w-3.5 h-3.5 shrink-0" />
                          <span>Harmonic Spectrum</span>
                        </button>
                        <button
                          type="button"
                          data-testid="power-view-waveform-btn"
                          onClick={() => setChartView('waveform')}
                          className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                            chartView === 'waveform'
                              ? 'bg-[var(--fs-accent)] text-white'
                              : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                          }`}
                        >
                          <Waves className="w-3.5 h-3.5 shrink-0" />
                          <span>Waveforms</span>
                        </button>
                        {isPv && (report.gatePulsePreview?.length ?? 0) > 0 && (
                          <button
                            type="button"
                            data-testid="power-view-gates-btn"
                            onClick={() => setChartView('gates')}
                            className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                              chartView === 'gates'
                                ? 'bg-[var(--fs-accent)] text-white'
                                : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                            }`}
                          >
                            <Activity className="w-3.5 h-3.5 shrink-0" />
                            <span>Gate Pulses (G1–G4)</span>
                          </button>
                        )}
                      </div>

                      {chartView !== 'gates' ? (
                        <select
                          aria-label="Harmonic signal trace"
                          value={traceTarget}
                          onChange={(e) => setTraceTarget(e.target.value as TraceTarget)}
                          className="bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md px-2.5 py-1 text-xs text-[var(--fs-text-1)] cursor-pointer focus:outline-none focus:border-[var(--fs-accent)]"
                        >
                          <option value="vOut">
                            {report.topologyKind === 'diode_rectifier' ? 'DC Output Voltage' : 'Post-Filter Output Vo'}
                          </option>
                          <option value="vInv">
                            {report.topologyKind === 'diode_rectifier' ? 'AC Input Voltage' : 'Pre-Filter Inverter Vinv'}
                          </option>
                          <option value="compare">Compare Pre-Filter vs Output</option>
                          <option value="iLoad">Load Current Iload</option>
                        </select>
                      ) : (
                        <span className="text-[11px] font-mono text-[var(--fs-text-3)] px-1">
                          Leg A (G1/G4) · Leg B (G3/G2) · td = {m?.deadTimeUs ?? 2} µs · Vinv (V)
                        </span>
                      )}
                    </div>

                    {chartView === 'spectrum' && (
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="flex items-center p-0.5 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border)]">
                          <button
                            type="button"
                            onClick={() => setSpectrumUnit('pct')}
                            className={`px-2 py-0.5 rounded text-[11px] font-mono whitespace-nowrap cursor-pointer ${
                              spectrumUnit === 'pct'
                                ? 'bg-[var(--fs-elevated)] text-[var(--fs-text-1)] font-semibold'
                                : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                            }`}
                          >
                            % Fund
                          </button>
                          <button
                            type="button"
                            onClick={() => setSpectrumUnit('rms')}
                            className={`px-2 py-0.5 rounded text-[11px] font-mono whitespace-nowrap cursor-pointer ${
                              spectrumUnit === 'rms'
                                ? 'bg-[var(--fs-elevated)] text-[var(--fs-text-1)] font-semibold'
                                : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                            }`}
                          >
                            RMS (V/A)
                          </button>
                        </div>

                        <select
                          aria-label="Harmonic frequency band filter"
                          value={bandFilter}
                          onChange={(e) => setBandFilter(e.target.value as HarmonicBandFilter)}
                          className="bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md px-2 py-1 text-xs text-[var(--fs-text-1)] cursor-pointer focus:outline-none focus:border-[var(--fs-accent)]"
                        >
                          <option value="low50">Low-Order (H1–H50)</option>
                          <option value="all">Full Range (H1–H{report.fftSettings.maxOrderEvaluated})</option>
                          {isPv && <option value="carrier">Switching Carrier Sidebands</option>}
                        </select>

                        <label className="flex items-center gap-1.5 text-xs text-[var(--fs-text-2)] cursor-pointer select-none whitespace-nowrap">
                          <input
                            type="checkbox"
                            checked={excludeFundamental}
                            onChange={(e) => setExcludeFundamental(e.target.checked)}
                            className="accent-sky-500 cursor-pointer"
                          />
                          <span>Hide H1</span>
                        </label>
                      </div>
                    )}
                  </div>

                  {/* Active Trace Color Legend */}
                  <div
                    data-testid="power-chart-legend"
                    className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] text-[11px] font-mono text-[var(--fs-text-2)]"
                  >
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                      {chartView === 'gates' ? (
                        <>
                          <span className="flex items-center gap-1.5">
                            <span className="w-2.5 h-0.5 bg-[#38BDF8] inline-block" />
                            <span>G1 (Leg A+)</span>
                          </span>
                          <span className="flex items-center gap-1.5">
                            <span className="w-2.5 h-0.5 bg-[#A78BFA] inline-block" />
                            <span>G4 (Leg A−)</span>
                          </span>
                          <span className="flex items-center gap-1.5">
                            <span className="w-2.5 h-0.5 bg-[#34D399] inline-block" />
                            <span>G3 (Leg B+)</span>
                          </span>
                          <span className="flex items-center gap-1.5">
                            <span className="w-2.5 h-0.5 bg-[#F472B6] inline-block" />
                            <span>G2 (Leg B−)</span>
                          </span>
                          <span className="flex items-center gap-1.5">
                            <span className="w-2.5 h-0.5 bg-[#F59E0B] inline-block" />
                            <span>Bridge Vinv (V)</span>
                          </span>
                        </>
                      ) : (
                        <>
                          {(traceTarget === 'vInv' || traceTarget === 'compare') && (
                            <span className="flex items-center gap-1.5">
                              <span className="w-2.5 h-2.5 rounded-xs bg-[#F59E0B] inline-block" />
                              <span>{report.topologyKind === 'diode_rectifier' ? 'AC Input Vin' : 'Pre-Filter Vinv'}</span>
                            </span>
                          )}
                          {(traceTarget === 'vOut' || traceTarget === 'compare') && (
                            <span className="flex items-center gap-1.5">
                              <span className="w-2.5 h-2.5 rounded-xs bg-[#0EA5E9] inline-block" />
                              <span>{report.topologyKind === 'diode_rectifier' ? 'DC Output Vdc' : 'Output Vo'}</span>
                            </span>
                          )}
                          {(traceTarget === 'iLoad' || chartView === 'waveform') && (
                            <span className="flex items-center gap-1.5">
                              <span className="w-2.5 h-2.5 rounded-xs bg-[#10B981] inline-block" />
                              <span>Load Current Iload</span>
                            </span>
                          )}
                        </>
                      )}
                    </div>
                    {chartView === 'spectrum' && spectrumUnit === 'pct' && excludeFundamental && (
                      <span className="text-[10.5px] text-[var(--fs-text-3)]">
                        Dashed limits: 5% THD · 1% V3/V1
                      </span>
                    )}
                  </div>

                  {/* Chart Stage */}
                  <div
                    data-testid="power-recharts-container"
                    className="h-[300px] min-h-[260px] w-full"
                  >
                    {chartView === 'spectrum' ? (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={chartSpectrumData}
                          margin={{ top: 12, right: 20, left: 10, bottom: 24 }}
                        >
                          <CartesianGrid stroke="var(--fs-grid-stroke)" strokeDasharray="3 3" vertical={false} />
                          <XAxis
                            dataKey="order"
                            tickFormatter={(h: number) => `H${h}`}
                            stroke="#64748B"
                            tick={{ fontSize: 10, fontFamily: 'IBM Plex Mono, monospace', fill: 'var(--fs-text-3)' }}
                            minTickGap={18}
                            label={{
                              value: `Harmonic Order (f1 = ${report.fftSettings.f1Hz} Hz)`,
                              position: 'insideBottom',
                              offset: -16,
                              style: { fill: 'var(--fs-text-3)', fontSize: 10.5, fontFamily: 'IBM Plex Mono, monospace' },
                            }}
                          />
                          <YAxis
                            stroke="#64748B"
                            tick={{ fontSize: 10, fontFamily: 'IBM Plex Mono, monospace', fill: 'var(--fs-text-3)' }}
                            width={58}
                            tickFormatter={(v: number) =>
                              spectrumUnit === 'pct' ? `${v}%` : `${v}`
                            }
                            label={{
                              value:
                                spectrumUnit === 'pct'
                                  ? '% of Fundamental'
                                  : traceTarget === 'iLoad'
                                    ? 'RMS (A)'
                                    : 'RMS (V)',
                              angle: -90,
                              position: 'insideLeft',
                              offset: 4,
                              style: {
                                fill: 'var(--fs-text-3)',
                                fontSize: 10.5,
                                fontFamily: 'IBM Plex Mono, monospace',
                                textAnchor: 'middle',
                              },
                            }}
                          />
                          <Tooltip
                            isAnimationActive={false}
                            contentStyle={{
                              backgroundColor: 'var(--fs-surface)',
                              border: '1px solid var(--fs-border-strong)',
                              borderRadius: '6px',
                              fontSize: '11px',
                              fontFamily: 'IBM Plex Mono, monospace',
                              color: 'var(--fs-text-1)',
                            }}
                            labelFormatter={(ord) => {
                              const h = Number(ord);
                              return `Harmonic H${h} (${(h * report.fftSettings.f1Hz).toFixed(0)} Hz)`;
                            }}
                            formatter={(value: unknown, name: unknown) => {
                              const num = Number(value ?? 0);
                              const key = String(name ?? '');
                              if (key.includes('Pct')) return [`${num.toFixed(2)}%`, key === 'vInvPct' ? 'Pre-Filter Vinv' : key === 'iLoadPct' ? 'Load Current' : 'Output Vo'];
                              if (key === 'iLoadRms') return [`${num.toFixed(3)} Arms`, 'Load Current'];
                              return [`${num.toFixed(2)} Vrms`, key === 'vInvRms' ? 'Pre-Filter Vinv' : 'Output Vo'];
                            }}
                          />
                          {spectrumUnit === 'pct' && excludeFundamental && (
                            <>
                              <ReferenceLine
                                y={5}
                                stroke={thdExceedsTarget ? '#EF4444' : '#F59E0B'}
                                strokeDasharray="4 4"
                                label={{
                                  value: '5% THD Limit',
                                  fill: thdExceedsTarget ? '#EF4444' : '#F59E0B',
                                  fontSize: 10,
                                  position: 'insideTopRight',
                                }}
                              />
                              <ReferenceLine
                                y={1}
                                stroke={v3ExceedsTarget ? '#EF4444' : '#10B981'}
                                strokeDasharray="3 3"
                                label={{
                                  value: '1% V3/V1 Limit',
                                  fill: v3ExceedsTarget ? '#EF4444' : '#10B981',
                                  fontSize: 10,
                                  position: 'insideBottomRight',
                                }}
                              />
                            </>
                          )}
                          {(traceTarget === 'vInv' || traceTarget === 'compare') && (
                            <Bar
                              dataKey={spectrumUnit === 'pct' ? 'vInvPct' : 'vInvRms'}
                              name={spectrumUnit === 'pct' ? 'vInvPct' : 'vInvRms'}
                              fill="#F59E0B"
                              radius={[2, 2, 0, 0]}
                              isAnimationActive={false}
                            />
                          )}
                          {(traceTarget === 'vOut' || traceTarget === 'compare') && (
                            <Bar
                              dataKey={spectrumUnit === 'pct' ? 'vOutPct' : 'vOutRms'}
                              name={spectrumUnit === 'pct' ? 'vOutPct' : 'vOutRms'}
                              fill="#0EA5E9"
                              radius={[2, 2, 0, 0]}
                              isAnimationActive={false}
                            />
                          )}
                          {traceTarget === 'iLoad' && (
                            <Bar
                              dataKey={spectrumUnit === 'pct' ? 'iLoadPct' : 'iLoadRms'}
                              name={spectrumUnit === 'pct' ? 'iLoadPct' : 'iLoadRms'}
                              fill="#10B981"
                              radius={[2, 2, 0, 0]}
                              isAnimationActive={false}
                            />
                          )}
                        </BarChart>
                      </ResponsiveContainer>
                    ) : chartView === 'gates' ? (
                      <ResponsiveContainer width="100%" height="100%">
                        <ComposedChart
                          data={stackedGateData}
                          margin={{ top: 12, right: 20, left: 10, bottom: 24 }}
                        >
                          <CartesianGrid stroke="var(--fs-grid-stroke)" strokeDasharray="3 3" vertical={false} />
                          <XAxis
                            dataKey="tUs"
                            type="number"
                            domain={['dataMin', 'dataMax']}
                            tickFormatter={(v: number) => `${v.toFixed(0)}µs`}
                            stroke="#64748B"
                            tick={{ fontSize: 10, fontFamily: 'IBM Plex Mono, monospace', fill: 'var(--fs-text-3)' }}
                            label={{
                              value: `Switching Gate Pulses (fs = ${m ? (m.fsHz / 1000).toFixed(1) : 10} kHz, td = ${m?.deadTimeUs ?? 2} µs)`,
                              position: 'insideBottom',
                              offset: -16,
                              style: { fill: 'var(--fs-text-3)', fontSize: 10.5, fontFamily: 'IBM Plex Mono, monospace' },
                            }}
                          />
                          <YAxis
                            yAxisId="gate"
                            orientation="left"
                            domain={[0, 74]}
                            ticks={[7, 25, 43, 61]}
                            tickFormatter={(v: number) =>
                              v >= 54 ? 'G1' : v >= 36 ? 'G4' : v >= 18 ? 'G3' : 'G2'
                            }
                            stroke="#38BDF8"
                            width={44}
                            tick={{ fontSize: 10, fontFamily: 'IBM Plex Mono, monospace', fill: 'var(--fs-text-2)' }}
                          />
                          <YAxis
                            yAxisId="vinv"
                            orientation="right"
                            stroke="#F59E0B"
                            width={58}
                            tick={{ fontSize: 10, fontFamily: 'IBM Plex Mono, monospace', fill: 'var(--fs-warn-text)' }}
                            label={{
                              value: 'Vinv (V)',
                              angle: 90,
                              position: 'insideRight',
                              offset: 4,
                              style: { fill: 'var(--fs-warn-text)', fontSize: 10.5, textAnchor: 'middle' },
                            }}
                          />
                          <Tooltip
                            isAnimationActive={false}
                            contentStyle={{
                              backgroundColor: 'var(--fs-surface)',
                              border: '1px solid var(--fs-border-strong)',
                              borderRadius: '6px',
                              fontSize: '11px',
                              fontFamily: 'IBM Plex Mono, monospace',
                              color: 'var(--fs-text-1)',
                            }}
                            labelFormatter={(v) => `t = ${Number(v).toFixed(1)} µs`}
                            formatter={(val: unknown, name: unknown) => {
                              const n = Number(val ?? 0);
                              const k = String(name ?? '');
                              if (k === 'g1Trace') return [`${(n - 54).toFixed(0)} V`, 'G1 (Leg A High)'];
                              if (k === 'g4Trace') return [`${(n - 36).toFixed(0)} V`, 'G4 (Leg A Low)'];
                              if (k === 'g3Trace') return [`${(n - 18).toFixed(0)} V`, 'G3 (Leg B High)'];
                              if (k === 'g2Trace') return [`${n.toFixed(0)} V`, 'G2 (Leg B Low)'];
                              return [`${n.toFixed(1)} V`, 'Bridge Vinv'];
                            }}
                          />
                          <Line yAxisId="gate" type="stepAfter" dataKey="g1Trace" stroke="#38BDF8" strokeWidth={1.6} dot={false} isAnimationActive={false} />
                          <Line yAxisId="gate" type="stepAfter" dataKey="g4Trace" stroke="#A78BFA" strokeWidth={1.6} dot={false} isAnimationActive={false} />
                          <Line yAxisId="gate" type="stepAfter" dataKey="g3Trace" stroke="#34D399" strokeWidth={1.6} dot={false} isAnimationActive={false} />
                          <Line yAxisId="gate" type="stepAfter" dataKey="g2Trace" stroke="#F472B6" strokeWidth={1.6} dot={false} isAnimationActive={false} />
                          <Line yAxisId="vinv" type="stepAfter" dataKey="vInv" stroke="#F59E0B" strokeWidth={1.5} dot={false} isAnimationActive={false} />
                        </ComposedChart>
                      </ResponsiveContainer>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <ComposedChart
                          data={report.waveformPreview}
                          margin={{ top: 12, right: 20, left: 10, bottom: 24 }}
                        >
                          <CartesianGrid stroke="var(--fs-grid-stroke)" strokeDasharray="3 3" vertical={false} />
                          <XAxis
                            dataKey="tMs"
                            type="number"
                            domain={['dataMin', 'dataMax']}
                            tickFormatter={(v: number) => `${v.toFixed(0)}ms`}
                            stroke="#64748B"
                            tick={{ fontSize: 10, fontFamily: 'IBM Plex Mono, monospace', fill: 'var(--fs-text-3)' }}
                            label={{
                              value: `Time in Coherent FFT Window (${report.fftSettings.fftWindowCycles} cycles @ ${report.fftSettings.f1Hz} Hz)`,
                              position: 'insideBottom',
                              offset: -16,
                              style: { fill: 'var(--fs-text-3)', fontSize: 10.5, fontFamily: 'IBM Plex Mono, monospace' },
                            }}
                          />
                          <YAxis
                            yAxisId="volt"
                            orientation="left"
                            stroke="#0EA5E9"
                            width={54}
                            tick={{ fontSize: 10, fontFamily: 'IBM Plex Mono, monospace', fill: 'var(--fs-accent-text)' }}
                            label={{
                              value: 'Voltage (V)',
                              angle: -90,
                              position: 'insideLeft',
                              offset: 4,
                              style: { fill: 'var(--fs-accent-text)', fontSize: 10.5, textAnchor: 'middle' },
                            }}
                          />
                          <YAxis
                            yAxisId="curr"
                            orientation="right"
                            stroke="#10B981"
                            width={52}
                            tick={{ fontSize: 10, fontFamily: 'IBM Plex Mono, monospace', fill: 'var(--fs-ok-text)' }}
                            label={{
                              value: 'Current (A)',
                              angle: 90,
                              position: 'insideRight',
                              offset: 4,
                              style: { fill: 'var(--fs-ok-text)', fontSize: 10.5, textAnchor: 'middle' },
                            }}
                          />
                          <Tooltip
                            isAnimationActive={false}
                            contentStyle={{
                              backgroundColor: 'var(--fs-surface)',
                              border: '1px solid var(--fs-border-strong)',
                              borderRadius: '6px',
                              fontSize: '11px',
                              fontFamily: 'IBM Plex Mono, monospace',
                              color: 'var(--fs-text-1)',
                            }}
                            labelFormatter={(v) => `t_win = ${Number(v).toFixed(2)} ms`}
                            formatter={(val: unknown, name: unknown) => {
                              const n = Number(val ?? 0);
                              const k = String(name ?? '');
                              if (k === 'iLoad') return [`${n.toFixed(2)} A`, 'Load Current'];
                              if (k === 'vInv') return [`${n.toFixed(1)} V`, 'Pre-Filter Vinv'];
                              return [`${n.toFixed(1)} V`, 'Output Vo'];
                            }}
                          />
                          {(traceTarget === 'vInv' || traceTarget === 'compare') && (
                            <Line
                              yAxisId="volt"
                              type="stepAfter"
                              dataKey="vInv"
                              stroke="#F59E0B"
                              strokeWidth={1.25}
                              dot={false}
                              isAnimationActive={false}
                            />
                          )}
                          {(traceTarget === 'vOut' || traceTarget === 'compare') && (
                            <Line
                              yAxisId="volt"
                              type="monotone"
                              dataKey="vOut"
                              stroke="#0EA5E9"
                              strokeWidth={2}
                              dot={false}
                              isAnimationActive={false}
                            />
                          )}
                          <Line
                            yAxisId="curr"
                            type="monotone"
                            dataKey="iLoad"
                            stroke="#10B981"
                            strokeWidth={1.75}
                            dot={false}
                            isAnimationActive={false}
                          />
                        </ComposedChart>
                      </ResponsiveContainer>
                    )}
                  </div>
                </div>

                {/* Key Harmonic Orders Breakdown Table */}
                <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] overflow-hidden shrink-0">
                  <div className="px-3.5 py-2 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex items-center justify-between text-xs font-semibold text-[var(--fs-text-2)]">
                    <span>Harmonic Component Breakdown (Low-Order + Switching Sidebands)</span>
                    <span className="font-mono font-normal text-[11px] text-[var(--fs-text-3)]">
                      {keyHarmonicRows.length} orders displayed
                    </span>
                  </div>
                  <div className="max-h-56 overflow-x-auto overflow-y-auto">
                    <table className="w-full min-w-[640px] text-right border-collapse text-[11px] font-mono tabular-nums">
                      <thead className="sticky top-0 bg-[var(--fs-surface-alt)] text-[var(--fs-text-3)] border-b border-[var(--fs-border)]">
                        <tr>
                          <th className="px-3 py-1.5 text-left font-medium">Order</th>
                          <th className="px-3 py-1.5 font-medium">Freq (Hz)</th>
                          <th className="px-3 py-1.5 font-medium">Vinv (Vrms)</th>
                          <th className="px-3 py-1.5 font-medium">Vinv (%)</th>
                          <th className="px-3 py-1.5 font-medium">Vo (Vrms)</th>
                          <th className="px-3 py-1.5 font-medium">Vo (%)</th>
                          <th className="px-3 py-1.5 font-medium">Iload (Arms)</th>
                          <th className="px-3 py-1.5 font-medium">Iload (%)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--fs-border)]">
                        {keyHarmonicRows.map((row) => {
                          const isH3OverLimit = row.order === 3 && row.vOutPct > 1;
                          return (
                            <tr key={row.order} className="hover:bg-[var(--fs-elevated)]/60">
                              <td className={`px-3 py-1.5 text-left font-semibold ${isH3OverLimit ? 'text-red-400' : 'text-[var(--fs-accent-text)]'}`}>
                                H{row.order}
                                {isH3OverLimit && (
                                  <span className="ml-1.5 text-[10px] font-semibold text-[var(--fs-err-text)]">
                                    (&gt;1%)
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-1.5 text-[var(--fs-text-2)]">{row.freqHz.toFixed(0)}</td>
                              <td className="px-3 py-1.5 text-[var(--fs-warn-text)]">{row.vInvRms.toFixed(2)}</td>
                              <td className="px-3 py-1.5 text-[var(--fs-warn-text)] opacity-85">{row.vInvPct.toFixed(2)}%</td>
                              <td className="px-3 py-1.5 text-[var(--fs-text-1)]">{row.vOutRms.toFixed(2)}</td>
                              <td className={`px-3 py-1.5 ${isH3OverLimit ? 'text-red-400 font-semibold' : 'text-[var(--fs-accent-text)]'}`}>
                                {row.vOutPct.toFixed(2)}%
                              </td>
                              <td className="px-3 py-1.5 text-[var(--fs-ok-text)]">{row.iLoadRms.toFixed(3)}</td>
                              <td className="px-3 py-1.5 text-[var(--fs-ok-text)] opacity-85">{row.iLoadPct.toFixed(2)}%</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </main>
        </div>
      </div>
    </div>
  );
};
