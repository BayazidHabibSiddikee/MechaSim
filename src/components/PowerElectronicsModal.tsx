import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  BarChart3,
  Check,
  CheckCircle2,
  Copy,
  Crosshair,
  Download,
  Layers,
  RefreshCw,
  Sliders,
  UploadCloud,
  Waves,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceDot,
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
import { triggerTextDownload } from '../utils/download';
import { CIRCUIT_PRESETS } from '../presets/circuits';
import {
  DEFAULT_PV_INVERTER_CONFIG,
  DetectedSpectrumPeak,
  FFT_WINDOW_OPTIONS,
  FftWindowFunction,
  FundamentalHarmonicMarker,
  PowerFftSettings,
  PvInverterConfig,
  SpwmScheme,
  analyzeCircuitPowerHarmonics,
  buildPowerFftCsv,
  buildPowerFftCsvFilename,
  computeLcCutoffHz,
  computeSpectrumThdSummary,
  detectSpectrumPeaks,
  extractFundamentalHarmonicMarkers,
  getFftWindowMetadata,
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
  defaultShowHarmonicMarkers?: boolean;
}

type ChartViewMode = 'spectrum' | 'waveform' | 'gates';
type TraceTarget = 'vOut' | 'vInv' | 'compare' | 'iLoad';
type SpectrumUnit = 'pct' | 'rms' | 'db';
type HarmonicBandFilter = 'low50' | 'all' | 'carrier';
type TableFilterMode = 'key' | 'odd' | 'over1';
type BottomTrayTab = 'table' | 'diagnostics';

export function handlePowerTabKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
  const tabs = Array.from(
    e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')
  );
  if (tabs.length === 0) return;
  const currentIndex = tabs.indexOf(document.activeElement as HTMLButtonElement);
  const nextIndex =
    e.key === 'Home'
      ? 0
      : e.key === 'End'
        ? tabs.length - 1
        : (currentIndex + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
  e.preventDefault();
  tabs[nextIndex]?.focus();
  tabs[nextIndex]?.click();
}

const POWER_PRESET_IDS = [
  'pv_single_phase_inverter',
  'ac_rectifier_scope_lab',
  'multisim_opamp_scope',
] as const;

const DB_FLOOR = -80;

function pctToDb(pct: number): number {
  if (!Number.isFinite(pct) || pct <= 0) return DB_FLOOR;
  const db = 20 * Math.log10(pct / 100);
  return Math.max(DB_FLOOR, Number(db.toFixed(2)));
}

function computeFilterAttenDb(vInvRms: number, vOutRms: number): string {
  if (vInvRms <= 1e-6 || vOutRms <= 1e-6) return '—';
  const db = 20 * Math.log10(vInvRms / vOutRms);
  if (!Number.isFinite(db)) return '—';
  return `${db >= 0 ? '−' : '+'}${Math.abs(db).toFixed(1)} dB`;
}

function downloadCsvFile(content: string, filename: string) {
  triggerTextDownload(content, filename, 'text/csv;charset=utf-8');
}

interface PvQuickScenario {
  id: string;
  label: string;
  hint: string;
  patch: Partial<PvInverterConfig>;
  matches: (cfg: PvInverterConfig) => boolean;
}

const PV_QUICK_SCENARIOS: PvQuickScenario[] = [
  {
    id: 'ideal',
    label: 'Ideal Filtered',
    hint: 'td=0 µs · Unipolar',
    patch: { scheme: 'unipolar', filterEnabled: true, deadTimeUs: 0, deadTimeComp: false, ma: 0.8132 },
    matches: (c) => c.scheme === 'unipolar' && c.filterEnabled && c.deadTimeUs === 0,
  },
  {
    id: 'practical',
    label: 'Dead-Time 2µs',
    hint: 'Uncompensated V3',
    patch: { scheme: 'unipolar', filterEnabled: true, deadTimeUs: 2, deadTimeComp: false, ma: 0.8132 },
    matches: (c) => c.scheme === 'unipolar' && c.filterEnabled && c.deadTimeUs > 0 && !c.deadTimeComp,
  },
  {
    id: 'compensated',
    label: 'Compensated',
    hint: 'td=2 µs · Comp ON',
    patch: { scheme: 'unipolar', filterEnabled: true, deadTimeUs: 2, deadTimeComp: true, ma: 0.8132 },
    matches: (c) => c.scheme === 'unipolar' && c.filterEnabled && c.deadTimeUs > 0 && Boolean(c.deadTimeComp),
  },
  {
    id: 'unfiltered',
    label: 'Unfiltered Bridge',
    hint: 'LC Filter Bypass',
    patch: { scheme: 'unipolar', filterEnabled: false },
    matches: (c) => !c.filterEnabled,
  },
];

export const PowerElectronicsModal: React.FC<PowerElectronicsModalProps> = ({
  open,
  circuitName,
  components,
  connections,
  onClose,
  onLoadPreset,
  onApplyPvOverrides,
  onStatus,
  defaultShowHarmonicMarkers = false,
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

  const [selectedSourceId, setSelectedSourceId] = useState<string>(() =>
    hasActivePowerStage ? 'active' : 'pv_single_phase_inverter'
  );

  const [fftSettings, setFftSettings] = useState<PowerFftSettings>({
    f1Hz: 50,
    fftWindowCycles: 5,
    fftSampleRateHz: 81920,
    maxHarmonicOrder: 250,
    tSimSec: 0.3,
    windowFunction: 'rectangular',
  });

  const [pvOverride, setPvOverride] = useState<Partial<PvInverterConfig>>({});
  const [chartView, setChartView] = useState<ChartViewMode>('spectrum');
  const [traceTarget, setTraceTarget] = useState<TraceTarget>('vOut');
  const [spectrumUnit, setSpectrumUnit] = useState<SpectrumUnit>('pct');
  const [bandFilter, setBandFilter] = useState<HarmonicBandFilter>('low50');
  const [excludeFundamental, setExcludeFundamental] = useState<boolean>(false);
  const [showPeakMarkers, setShowPeakMarkers] = useState<boolean>(true);
  const [showFundamentalHarmonics, setShowFundamentalHarmonics] = useState<boolean>(
    defaultShowHarmonicMarkers
  );
  const [tableFilter, setTableFilter] = useState<TableFilterMode>('key');
  const [bottomTab, setBottomTab] = useState<BottomTrayTab>('table');
  const [selectedOrder, setSelectedOrder] = useState<number | null>(null);
  const [copiedSummary, setCopiedSummary] = useState<boolean>(false);
  const [exportedCsvScope, setExportedCsvScope] = useState<'full' | 'view' | null>(null);

  // Escape key closes modal cleanly
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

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
      windowFunction: fftSettings.windowFunction ?? 'rectangular',
    };
  }, [report.extractedPvConfig, pvOverride, fftSettings]);

  const nyquistOrderLimit = Math.floor(
    fftSettings.fftSampleRateHz / (2 * Math.max(1, fftSettings.f1Hz))
  );

  const chartSpectrumData = useMemo(() => {
    let rows = report.harmonicSpectrum;
    if (excludeFundamental) {
      rows = rows.filter((r) => r.order > 1);
    }
    if (bandFilter === 'low50') {
      rows = rows.filter((r) => r.order <= 50);
    } else if (bandFilter === 'carrier') {
      const carrierOrder = report.metrics
        ? Math.round(report.metrics.fsHz / Math.max(1, fftSettings.f1Hz))
        : 200;
      const minOrd = Math.max(1, carrierOrder - 25);
      const maxOrd = carrierOrder + 25;
      const band = rows.filter(
        (r) =>
          (r.order >= minOrd && r.order <= maxOrd) ||
          (r.order >= 2 * carrierOrder - 25 && r.order <= 2 * carrierOrder + 25)
      );
      rows = band.length > 0 ? band : rows.slice(-60);
    } else if (rows.length > 140) {
      rows = rows.filter(
        (r) =>
          r.order <= 35 ||
          r.vOutPct >= 0.08 ||
          r.vInvPct >= 0.4 ||
          r.iLoadPct >= 0.15
      );
    }

    return rows.map((r) => ({
      ...r,
      vOutDb: Number((pctToDb(r.vOutPct) - DB_FLOOR).toFixed(2)),
      vInvDb: Number((pctToDb(r.vInvPct) - DB_FLOOR).toFixed(2)),
      iLoadDb: Number((pctToDb(r.iLoadPct) - DB_FLOOR).toFixed(2)),
    }));
  }, [report.harmonicSpectrum, report.metrics, bandFilter, excludeFundamental, fftSettings.f1Hz]);

  const detectedPeaks = useMemo(() => {
    const rawPeaks = detectSpectrumPeaks(chartSpectrumData, {
      channel: traceTarget,
      maxPeaks: 5,
      minOrderSpacing: bandFilter === 'all' ? 4 : 2,
      dbFloor: DB_FLOOR,
    });
    if (rawPeaks.length === 0) return [];

    const orderToIdx = new Map<number, number>();
    chartSpectrumData.forEach((row, idx) => orderToIdx.set(row.order, idx));

    const getY = (p: DetectedSpectrumPeak) =>
      spectrumUnit === 'pct'
        ? p.magnitudePct
        : spectrumUnit === 'db'
          ? Number((p.magnitudeDb - DB_FLOOR).toFixed(2))
          : p.magnitudeRms;

    const maxY = Math.max(
      1e-6,
      ...rawPeaks.map(getY),
      spectrumUnit === 'db' ? -DB_FLOOR : 0
    );
    const minIdxGap = Math.max(3, Math.round(chartSpectrumData.length * 0.11));

    const placed: Array<{ idx: number; yNorm: number; labelOffset: number }> = [];
    return rawPeaks.map((peak) => {
      const idx = orderToIdx.get(peak.order) ?? 0;
      const yVal = getY(peak);
      const yNorm = yVal / maxY;
      let labelOffset = 7;
      for (const prev of placed) {
        if (Math.abs(prev.idx - idx) < minIdxGap && Math.abs(prev.yNorm - yNorm) < 0.18) {
          labelOffset = Math.max(labelOffset, prev.labelOffset + 13);
        }
      }
      placed.push({ idx, yNorm, labelOffset });
      const valueText =
        spectrumUnit === 'pct'
          ? `${peak.magnitudePct.toFixed(peak.magnitudePct >= 10 ? 1 : 2)}%`
          : spectrumUnit === 'db'
            ? `${peak.magnitudeDb.toFixed(1)} dBc`
            : `${peak.magnitudeRms.toFixed(peak.channel === 'iLoad' ? 2 : 1)}${peak.channel === 'iLoad' ? ' A' : ' V'}`;
      return {
        ...peak,
        chartY: yVal,
        labelOffset,
        valueText,
      };
    });
  }, [chartSpectrumData, traceTarget, bandFilter, spectrumUnit]);

  const fundamentalHarmonicMarkers = useMemo(() => {
    const raw = extractFundamentalHarmonicMarkers(report.harmonicSpectrum, {
      channel: traceTarget,
      harmonicCount: 3,
      dbFloor: DB_FLOOR,
    });
    if (raw.length === 0) return [];

    const visibleOrders = new Set<number>(chartSpectrumData.map((r) => r.order));
    const orderToIdx = new Map<number, number>();
    chartSpectrumData.forEach((row, idx) => orderToIdx.set(row.order, idx));

    const getY = (m: FundamentalHarmonicMarker) =>
      spectrumUnit === 'pct'
        ? m.magnitudePct
        : spectrumUnit === 'db'
          ? Number((m.magnitudeDb - DB_FLOOR).toFixed(2))
          : m.magnitudeRms;

    const maxY = Math.max(
      1e-6,
      ...chartSpectrumData.map((row) => {
        const key =
          traceTarget === 'vInv'
            ? spectrumUnit === 'pct'
              ? row.vInvPct
              : spectrumUnit === 'db'
                ? row.vInvDb
                : row.vInvRms
            : traceTarget === 'iLoad'
              ? spectrumUnit === 'pct'
                ? row.iLoadPct
                : spectrumUnit === 'db'
                  ? row.iLoadDb
                  : row.iLoadRms
              : spectrumUnit === 'pct'
                ? row.vOutPct
                : spectrumUnit === 'db'
                  ? row.vOutDb
                  : row.vOutRms;
        return key;
      }),
      spectrumUnit === 'db' ? -DB_FLOOR : 0
    );

    const minIdxGap = Math.max(3, Math.round(chartSpectrumData.length * 0.11));
    const placed: Array<{ idx: number; yNorm: number; labelOffset: number }> = [];

    return raw.map((marker) => {
      const visibleOnChart = visibleOrders.has(marker.order);
      const idx = orderToIdx.get(marker.order) ?? -1;
      const chartY = getY(marker);
      const yNorm = chartY / maxY;
      let labelOffset = 7;
      if (visibleOnChart) {
        for (const prev of placed) {
          if (Math.abs(prev.idx - idx) < minIdxGap && Math.abs(prev.yNorm - yNorm) < 0.22) {
            labelOffset = Math.max(labelOffset, prev.labelOffset + 13);
          }
        }
        placed.push({ idx, yNorm, labelOffset });
      }
      const valueText =
        spectrumUnit === 'pct'
          ? `${marker.magnitudePct.toFixed(marker.magnitudePct >= 10 ? 1 : 2)}%`
          : spectrumUnit === 'db'
            ? `${marker.magnitudeDb.toFixed(1)} dBc`
            : `${marker.magnitudeRms.toFixed(marker.channel === 'iLoad' ? 2 : 1)}${marker.channel === 'iLoad' ? ' A' : ' V'}`;
      return {
        ...marker,
        visibleOnChart,
        chartY,
        labelOffset,
        valueText,
      };
    });
  }, [report.harmonicSpectrum, chartSpectrumData, traceTarget, spectrumUnit]);

  const thdSummary = useMemo(
    () => computeSpectrumThdSummary(report.harmonicSpectrum, report.topologyKind),
    [report.harmonicSpectrum, report.topologyKind]
  );

  const tableHarmonicRows = useMemo(() => {
    if (tableFilter === 'odd') {
      return report.harmonicSpectrum
        .filter((p) => p.order % 2 === 1 && p.order <= 49)
        .slice(0, 25);
    }
    if (tableFilter === 'over1') {
      return report.harmonicSpectrum
        .filter((p) => p.order === 1 || p.vOutPct >= 0.5 || p.vInvPct >= 2 || p.iLoadPct >= 1)
        .slice(0, 30);
    }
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
    const high = report.harmonicSpectrum
      .filter((p) => p.order > 13)
      .slice()
      .sort((a, b) => Math.max(b.vInvPct, b.vOutPct) - Math.max(a.vInvPct, a.vOutPct))
      .slice(0, 6);
    for (const pt of high) picked.set(pt.order, pt);
    return Array.from(picked.values()).sort((a, b) => a.order - b.order);
  }, [report.harmonicSpectrum, tableFilter]);

  const pinnedHarmonic = useMemo(
    () => (selectedOrder !== null ? report.harmonicSpectrum.find((p) => p.order === selectedOrder) ?? null : null),
    [report.harmonicSpectrum, selectedOrder]
  );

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
  const lcCutoffHz = computeLcCutoffHz(effectivePv.filterL_mH, effectivePv.filterC_uF);
  const activeWindowMeta = getFftWindowMetadata(report.fftSettings.windowFunction);

  const handleExportCsv = () => {
    const csv = buildPowerFftCsv(report, {
      circuitLabel: targetCircuit.label,
      dbFloor: DB_FLOOR,
    });
    const fname = buildPowerFftCsvFilename(targetCircuit.id, report);
    downloadCsvFile(csv, fname);
    setExportedCsvScope('full');
    onStatus?.(`Exported FFT harmonic spectrum CSV: ${fname}`);
    window.setTimeout(() => setExportedCsvScope((prev) => (prev === 'full' ? null : prev)), 1800);
  };

  const handleExportVisibleSpectrumCsv = () => {
    const scopeText =
      bandFilter === 'low50'
        ? `Low-Order (${excludeFundamental ? 'H2-H50' : 'H1-H50'})`
        : bandFilter === 'carrier'
          ? 'Carrier Sidebands'
          : `Displayed Range (${excludeFundamental ? 'H2' : 'H1'}-H${report.fftSettings.maxOrderEvaluated})`;
    const csv = buildPowerFftCsv(report, {
      circuitLabel: targetCircuit.label,
      spectrum: chartSpectrumData,
      scopeLabel: scopeText,
      dbFloor: DB_FLOOR,
    });
    const fname = buildPowerFftCsvFilename(targetCircuit.id, report, bandFilter);
    downloadCsvFile(csv, fname);
    setExportedCsvScope('view');
    onStatus?.(`Exported current spectral view CSV (${chartSpectrumData.length} bins): ${fname}`);
    window.setTimeout(() => setExportedCsvScope((prev) => (prev === 'view' ? null : prev)), 1800);
  };

  const handleCopySummary = () => {
    const lines = [
      `MechaSim Power FFT Summary — ${targetCircuit.label}`,
      `Topology: ${report.topologyLabel}`,
      `Output Vo,rms: ${report.summary.vSecondaryRms.toFixed(2)} V (V1 = ${report.summary.vFundRms.toFixed(2)} V)`,
      `${report.topologyKind === 'diode_rectifier' ? 'AC Line THDi' : 'Output THDv'}: ${thdValuePct.toFixed(2)}% (${thdExceedsTarget ? 'FAIL >5%' : 'PASS ≤5%'})`,
      `Low-Order Harmonics: V3/V1 = ${report.summary.h3Pct.toFixed(2)}% (${v3ExceedsTarget ? 'FAIL >1%' : 'OK ≤1%'}), V5/V1 = ${report.summary.h5Pct.toFixed(2)}%`,
      `Load Current: ${report.summary.iLoadRms.toFixed(2)} Arms (Peak ${report.summary.iLoadPk.toFixed(2)} A, P = ${report.summary.pLoadW.toFixed(0)} W)`,
      `FFT Window: ${activeWindowMeta.label}, f1=${report.fftSettings.f1Hz} Hz, ${report.fftSettings.fftWindowCycles} cycles, fs=${report.fftSettings.effectiveSampleRateHz} Hz, N=${report.fftSettings.fftSize}, df=${report.fftSettings.freqResolutionHz} Hz`,
    ];
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(lines.join('\n')).catch(() => {});
    }
    setCopiedSummary(true);
    onStatus?.('Copied Power FFT report summary to clipboard');
    window.setTimeout(() => setCopiedSummary(false), 1800);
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

  const getDataKey = (channel: 'vOut' | 'vInv' | 'iLoad') => {
    if (spectrumUnit === 'pct') return `${channel}Pct`;
    if (spectrumUnit === 'db') return `${channel}Db`;
    return `${channel}Rms`;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-2.5 sm:p-4 backdrop-blur-xs [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-offset-2 [&_button:focus-visible]:outline-[var(--fs-accent)] [&_input:focus-visible]:outline-2 [&_input:focus-visible]:outline-offset-2 [&_input:focus-visible]:outline-[var(--fs-accent)] [&_select:focus-visible]:outline-2 [&_select:focus-visible]:outline-offset-2 [&_select:focus-visible]:outline-[var(--fs-accent)]"
      role="dialog"
      aria-modal="true"
      aria-label="Power Electronics Analysis and Harmonic Spectrum"
      data-testid="power-electronics-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-[1560px] h-[94vh] max-h-[960px] flex flex-col rounded-lg bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] shadow-2xl overflow-hidden text-[var(--fs-text-1)]">
        {/* Top Instrument Header Bar */}
        <header className="min-h-12 shrink-0 px-4 py-2 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <BarChart3 className="w-4 h-4 text-[var(--fs-accent-text)] shrink-0" />
            <h2 className="text-sm font-semibold tracking-tight whitespace-nowrap shrink-0">
              Power Electronics Analysis
            </h2>
            <span className="hidden xl:inline text-xs text-[var(--fs-text-3)] truncate">
              <span aria-hidden="true">· </span>
              {report.topologyLabel}
              <span aria-hidden="true"> · </span>
              Coherent {fftSettings.fftWindowCycles}-Cycle FFT
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <select
                data-testid="power-circuit-select"
                aria-label="Select circuit for power electronics analysis"
                value={selectedSourceId}
                onChange={(e) => {
                  setSelectedSourceId(e.target.value);
                  setPvOverride({});
                  setSelectedOrder(null);
                }}
                className="bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2.5 py-1.5 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)] cursor-pointer max-w-[260px]"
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

              {selectedSourceId !== 'active' && (
                <button
                  type="button"
                  onClick={() => {
                    onLoadPreset(selectedSourceId);
                    setSelectedSourceId('active');
                    setPvOverride({});
                  }}
                  title="Load this example circuit onto the main schematic canvas"
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[var(--fs-accent-border)] bg-[var(--fs-accent-soft)] text-xs font-medium text-[var(--fs-accent-text)] hover:opacity-90 whitespace-nowrap shrink-0 cursor-pointer transition-opacity"
                >
                  <UploadCloud className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">Load on Canvas</span>
                </button>
              )}
            </div>

            <div className="h-4 w-px bg-[var(--fs-border)] hidden sm:block shrink-0" />

            <button
              type="button"
              data-testid="power-copy-summary-btn"
              disabled={!report.hasPowerStage}
              onClick={handleCopySummary}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[var(--fs-border)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-xs font-medium text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              {copiedSummary ? (
                <Check className="w-3.5 h-3.5 text-[var(--fs-ok-text)] shrink-0" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
              )}
              <span className="hidden md:inline">{copiedSummary ? 'Copied' : 'Copy Summary'}</span>
            </button>

            <button
              type="button"
              data-testid="power-export-csv-btn"
              disabled={!report.hasPowerStage}
              onClick={handleExportCsv}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] text-xs font-medium text-white disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              {exportedCsvScope === 'full' ? (
                <Check className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Download className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{exportedCsvScope === 'full' ? 'CSV Exported' : 'Export FFT CSV'}</span>
            </button>

            <button
              type="button"
              data-testid="power-modal-close-btn"
              onClick={onClose}
              aria-label="Close Power Electronics Analysis"
              title="Close (Esc)"
              className="p-1.5 rounded-md text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Main 2-Column Analytical Split Console */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          {/* Left Parameter Console */}
          <aside aria-label="Power and FFT analysis controls" className="w-full lg:w-[304px] xl:w-[320px] shrink-0 bg-[var(--fs-surface-alt)] border-b lg:border-b-0 lg:border-r border-[var(--fs-border)] p-3.5 lg:p-4 overflow-y-auto space-y-5 max-h-[40vh] lg:max-h-none">
            {/* Section 1: PV Inverter Stage Controls & Quick Lab Scenarios */}
            {isPv && (
              <section className="space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold tracking-tight text-[var(--fs-text-1)] flex items-center gap-1.5">
                    <Sliders className="w-3.5 h-3.5 text-[var(--fs-accent-text)] shrink-0" />
                    <span>PV Inverter Stage</span>
                  </span>
                  {Object.keys(pvOverride).length > 0 && (
                    <button
                      type="button"
                      onClick={() => setPvOverride({})}
                      className="flex items-center gap-1 text-[11px] font-medium text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] cursor-pointer whitespace-nowrap"
                    >
                      <RefreshCw className="w-3 h-3 shrink-0" />
                      <span>Reset</span>
                    </button>
                  )}
                </div>

                {/* 1-Click Quick Scenarios */}
                <div data-testid="power-quick-scenarios" className="grid grid-cols-2 gap-1.5">
                  {PV_QUICK_SCENARIOS.map((sc) => {
                    const active = sc.matches(effectivePv);
                    return (
                      <button
                        key={sc.id}
                        type="button"
                        data-testid={`power-scenario-${sc.id}`}
                        onClick={() => setPvOverride((prev) => ({ ...prev, ...sc.patch }))}
                        className={`text-left px-2.5 py-1.5 rounded-md border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)]'
                            : 'bg-[var(--fs-surface)] border-[var(--fs-border)] text-[var(--fs-text-2)] hover:border-[var(--fs-border-strong)] hover:text-[var(--fs-text-1)]'
                        }`}
                      >
                        <div className="text-[11px] font-semibold leading-tight truncate">
                          {sc.label}
                        </div>
                        <div className="text-[10px] font-mono text-[var(--fs-text-3)] truncate mt-0.5">
                          {sc.hint}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Switching / Filter / Load Mode Matrix */}
                <div className="space-y-1.5">
                  <div className="grid grid-cols-2 gap-1 p-0.5 bg-[var(--fs-input)] rounded-md border border-[var(--fs-border)]">
                    {(['unipolar', 'bipolar'] as const).map((sch) => (
                      <button
                        key={sch}
                        type="button"
                        onClick={() => setPvOverride((p) => ({ ...p, scheme: sch }))}
                        className={`py-1.5 text-[11px] font-medium rounded whitespace-nowrap cursor-pointer transition-colors ${
                          effectivePv.scheme === sch
                            ? 'bg-[var(--fs-accent)] text-white font-semibold'
                            : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                        }`}
                      >
                        {sch === 'unipolar' ? 'Unipolar SPWM' : 'Bipolar SPWM'}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-1 p-0.5 bg-[var(--fs-input)] rounded-md border border-[var(--fs-border)]">
                    {[
                      { val: true, label: 'LC Filter ON' },
                      { val: false, label: 'Filter Bypass' },
                    ].map((opt) => (
                      <button
                        key={String(opt.val)}
                        type="button"
                        onClick={() => setPvOverride((p) => ({ ...p, filterEnabled: opt.val }))}
                        className={`py-1.5 text-[11px] font-medium rounded whitespace-nowrap cursor-pointer transition-colors ${
                          effectivePv.filterEnabled === opt.val
                            ? 'bg-[var(--fs-elevated)] text-[var(--fs-text-1)] font-semibold shadow-xs'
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
                        className={`py-1.5 text-[11px] font-medium rounded whitespace-nowrap cursor-pointer transition-colors ${
                          effectivePv.loadMode === lm
                            ? 'bg-[var(--fs-elevated)] text-[var(--fs-text-1)] font-semibold shadow-xs'
                            : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                        }`}
                      >
                        {lm === 'A' ? 'Load A (26.45Ω)' : 'Load B (R-L)'}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Calibrated Operating Parameters */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <label htmlFor="pv-vdc-input" className="text-[11px] text-[var(--fs-text-3)]">
                        DC Link Vdc
                      </label>
                      <div className="flex items-center gap-1 font-mono text-[10px]">
                        {[400, 320].map((v) => (
                          <button
                            key={v}
                            type="button"
                            onClick={() => setPvOverride((p) => ({ ...p, vdc: v }))}
                            className={`px-1 rounded cursor-pointer ${
                              effectivePv.vdc === v
                                ? 'text-[var(--fs-accent-text)] font-semibold underline'
                                : 'text-[var(--fs-text-4)] hover:text-[var(--fs-text-1)]'
                            }`}
                          >
                            {v}V
                          </button>
                        ))}
                      </div>
                    </div>
                    <input
                      id="pv-vdc-input"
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
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <label htmlFor="pv-ma-input" className="text-[11px] text-[var(--fs-text-3)]">
                        Modulation ma
                      </label>
                      <div className="flex items-center gap-1 font-mono text-[10px]">
                        {[0.8132, 0.865].map((val) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => setPvOverride((p) => ({ ...p, ma: val }))}
                            className={`px-0.5 rounded cursor-pointer ${
                              Math.abs(effectivePv.ma - val) < 0.001
                                ? 'text-[var(--fs-accent-text)] font-semibold underline'
                                : 'text-[var(--fs-text-4)] hover:text-[var(--fs-text-1)]'
                            }`}
                          >
                            {val === 0.8132 ? '.81' : '.86'}
                          </button>
                        ))}
                      </div>
                    </div>
                    <input
                      id="pv-ma-input"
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
                  </div>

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
                      ? 'bg-[var(--fs-ok-soft)] border-[var(--fs-ok-border)] text-[var(--fs-ok-text)] font-semibold'
                      : 'bg-[var(--fs-input)] border-[var(--fs-border-strong)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
                  }`}
                >
                  <span className="font-sans font-medium">Dead-Time Compensation</span>
                  <span>td-Comp: {effectivePv.deadTimeComp ? 'ON' : 'OFF'}</span>
                </button>

                <div className="text-[11px] font-mono tabular-nums text-[var(--fs-text-3)] leading-relaxed">
                  LC Tank · L = {effectivePv.filterL_mH} mH · C = {effectivePv.filterC_uF.toFixed(2)} µF · fc ={' '}
                  {lcCutoffHz.toFixed(1)} Hz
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

            {/* Section 2: FFT Acquisition Parameters (MTE 3201 Guideline #5) */}
            <section className={`${isPv ? 'pt-4 border-t border-[var(--fs-border)]' : ''} space-y-3`}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold tracking-tight text-[var(--fs-text-1)] flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-[var(--fs-accent-text)] shrink-0" />
                  <span>FFT Acquisition (MTE 3201)</span>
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
                      windowFunction: 'rectangular',
                    })
                  }
                  className="text-[11px] font-medium text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] cursor-pointer whitespace-nowrap"
                >
                  Defaults
                </button>
              </div>

              {/* FFT Windowing Function Selector */}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-1">
                  <label htmlFor="fft-window-field" className="text-[11px] text-[var(--fs-text-3)]">
                    Window Function
                  </label>
                  <span className="text-[10px] font-mono tabular-nums text-[var(--fs-text-4)]">
                    {activeWindowMeta.sidelobeDb.toFixed(1)} dB · ENBW {activeWindowMeta.enbwBins.toFixed(2)}
                  </span>
                </div>
                <select
                  id="fft-window-field"
                  data-testid="fft-window-select"
                  aria-label="FFT windowing function"
                  value={fftSettings.windowFunction ?? 'rectangular'}
                  onChange={(e) =>
                    setFftSettings((s) => ({
                      ...s,
                      windowFunction: e.target.value as FftWindowFunction,
                    }))
                  }
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md px-2.5 py-1.5 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)] cursor-pointer"
                >
                  {FFT_WINDOW_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <p className="text-[10.5px] text-[var(--fs-text-4)] leading-snug">
                  {activeWindowMeta.summary}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-1">
                    <label htmlFor="fft-f1-field" className="text-[11px] text-[var(--fs-text-3)]">
                      f1 (Hz)
                    </label>
                    <div className="flex items-center gap-1 font-mono text-[10px]">
                      {[50, 60].map((hz) => (
                        <button
                          key={hz}
                          type="button"
                          onClick={() => setFftSettings((s) => ({ ...s, f1Hz: hz }))}
                          className={`px-1 rounded cursor-pointer ${
                            fftSettings.f1Hz === hz
                              ? 'text-[var(--fs-accent-text)] font-semibold underline'
                              : 'text-[var(--fs-text-4)] hover:text-[var(--fs-text-1)]'
                          }`}
                        >
                          {hz}
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    id="fft-f1-field"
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
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-1">
                    <label htmlFor="fft-cycles-field" className="text-[11px] text-[var(--fs-text-3)]">
                      Cycles
                    </label>
                    <div className="flex items-center gap-1 font-mono text-[10px]">
                      {[1, 5, 10].map((cyc) => (
                        <button
                          key={cyc}
                          type="button"
                          onClick={() => setFftSettings((s) => ({ ...s, fftWindowCycles: cyc }))}
                          className={`px-0.5 rounded cursor-pointer ${
                            fftSettings.fftWindowCycles === cyc
                              ? 'text-[var(--fs-accent-text)] font-semibold underline'
                              : 'text-[var(--fs-text-4)] hover:text-[var(--fs-text-1)]'
                          }`}
                        >
                          {cyc}c
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    id="fft-cycles-field"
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
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between gap-1">
                  <label htmlFor="fft-fs-field" className="text-[11px] text-[var(--fs-text-3)]">
                    Sampling fs_fft (Hz)
                  </label>
                  <div className="flex items-center gap-1.5 font-mono text-[10px]">
                    {[
                      { label: '20k', hz: 20000 },
                      { label: '50k', hz: 50000 },
                      { label: '81.9k', hz: 81920 },
                      { label: '100k', hz: 100000 },
                    ].map((opt) => (
                      <button
                        key={opt.hz}
                        type="button"
                        onClick={() => setFftSettings((s) => ({ ...s, fftSampleRateHz: opt.hz }))}
                        className={`rounded cursor-pointer ${
                          fftSettings.fftSampleRateHz === opt.hz
                            ? 'text-[var(--fs-accent-text)] font-semibold underline'
                            : 'text-[var(--fs-text-4)] hover:text-[var(--fs-text-1)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  id="fft-fs-field"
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
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-1">
                    <label htmlFor="fft-hmax-field" className="text-[11px] text-[var(--fs-text-3)]">
                      Hmax
                    </label>
                    <div className="flex items-center gap-1 font-mono text-[10px]">
                      {[50, 250, 450].map((ord) => (
                        <button
                          key={ord}
                          type="button"
                          onClick={() => setFftSettings((s) => ({ ...s, maxHarmonicOrder: ord }))}
                          className={`rounded cursor-pointer ${
                            fftSettings.maxHarmonicOrder === ord
                              ? 'text-[var(--fs-accent-text)] font-semibold underline'
                              : 'text-[var(--fs-text-4)] hover:text-[var(--fs-text-1)]'
                          }`}
                        >
                          {ord}
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    id="fft-hmax-field"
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
                </div>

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

              {fftSettings.maxHarmonicOrder > nyquistOrderLimit && (
                <div className="rounded-md border border-[var(--fs-warn-border)] bg-[var(--fs-warn-soft)] px-2.5 py-2 text-[11px] text-[var(--fs-warn-text)] leading-snug">
                  Nyquist cap at {fftSettings.fftSampleRateHz.toLocaleString()} Hz limits resolvable harmonics to H{nyquistOrderLimit}. Raise fs_fft to inspect higher orders.
                </div>
              )}

              {((fftSettings.fftWindowCycles < 4 &&
                (activeWindowMeta.id === 'blackman_harris' || activeWindowMeta.id === 'flattop')) ||
                (fftSettings.fftWindowCycles < 3 && activeWindowMeta.id === 'blackman')) && (
                  <div className="rounded-md border border-[var(--fs-warn-border)] bg-[var(--fs-warn-soft)] px-2.5 py-2 text-[11px] text-[var(--fs-warn-text)] leading-snug">
                    {activeWindowMeta.label} has a wide main lobe. Use ≥ {activeWindowMeta.id === 'blackman' ? '3' : '5'} cycles to keep adjacent integer harmonics fully separated.
                  </div>
                )}
            </section>
          </aside>

          {/* Right Analytical Viewport */}
          <main aria-label="Power electronics analysis results" className="flex-1 min-w-0 min-h-0 flex flex-col p-3 sm:p-4 gap-3 overflow-y-auto bg-[var(--fs-bg)]">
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
                {/* Tier 1: Unified Spec Compliance & KPI Telemetry Panel (Single flat surface, hairline dividers) */}
                <section className="rounded border border-[var(--fs-border)] bg-[var(--fs-surface)] overflow-hidden shrink-0">
                  {/* Compliance Header Strip */}
                  <div
                    data-testid="power-spec-compliance-indicator"
                    role="status"
                    className={`px-3.5 py-2 border-b flex flex-wrap items-center justify-between gap-2 text-xs ${
                      specLimitFailed
                        ? 'border-[var(--fs-err-border)] bg-[var(--fs-err-soft)] text-[var(--fs-err-text)]'
                        : 'border-[var(--fs-ok-border)] bg-[var(--fs-ok-soft)] text-[var(--fs-ok-text)]'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {specLimitFailed ? (
                        <AlertCircle className="w-4 h-4 shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                      )}
                      <span className="font-semibold whitespace-nowrap">
                        {specLimitFailed
                          ? 'Spec Limit Exceeded:'
                          : 'Assignment Spec Targets Met:'}
                      </span>
                      <span className="font-mono tabular-nums text-[11px] text-[var(--fs-text-1)] truncate">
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
                    <div className="flex items-center gap-2.5 font-mono tabular-nums text-[11px] shrink-0">
                      <span className={thdExceedsTarget ? 'text-[var(--fs-err-text)] font-semibold' : 'text-[var(--fs-ok-text)] font-medium'}>
                        THD {thdExceedsTarget ? 'FAIL (>5%)' : 'OK (≤5%)'}
                      </span>
                      <span className="text-[var(--fs-text-4)]" aria-hidden="true">·</span>
                      <span className={v3ExceedsTarget ? 'text-[var(--fs-err-text)] font-semibold' : 'text-[var(--fs-ok-text)] font-medium'}>
                        V3/V1 {v3ExceedsTarget ? 'FAIL (>1%)' : 'OK (≤1%)'}
                      </span>
                    </div>
                  </div>

                  {/* Unified Hairline KPI Strip */}
                  <div className={`grid grid-cols-2 sm:grid-cols-3 ${m ? 'xl:grid-cols-5' : 'xl:grid-cols-4'} divide-y sm:divide-y-0 sm:divide-x divide-[var(--fs-border)]`}>
                    <div className="px-3.5 py-2.5">
                      <div className="text-[11px] text-[var(--fs-text-3)] truncate">
                        {isPv ? 'Output Voltage Vo,rms' : 'Secondary RMS'}
                      </div>
                      <div className="mt-0.5 flex items-baseline justify-between gap-1 font-mono tabular-nums">
                        <span className="text-lg font-bold text-[var(--fs-text-1)]">
                          {report.summary.vSecondaryRms.toFixed(2)}
                          <span className="text-[11px] font-normal text-[var(--fs-text-3)] ml-1">V</span>
                        </span>
                        {m && (
                          <span
                            className={`text-[10.5px] font-semibold whitespace-nowrap ${
                              m.targetVoltageOk ? 'text-[var(--fs-ok-text)]' : 'text-[var(--fs-warn-text)]'
                            }`}
                          >
                            {m.targetVoltageOk ? '230V OK' : 'OUT BAND'}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[10.5px] font-mono tabular-nums text-[var(--fs-text-4)] truncate">
                        V1 = {report.summary.vFundRms.toFixed(1)} V · Pre = {report.summary.vPrimaryRms.toFixed(0)} V
                      </div>
                    </div>

                    <div
                      data-testid="kpi-thd-card"
                      className={`px-3.5 py-2.5 transition-colors ${
                        thdExceedsTarget ? 'bg-[var(--fs-err-soft)]' : ''
                      }`}
                    >
                      <div className={`text-[11px] truncate ${thdExceedsTarget ? 'text-[var(--fs-err-text)] font-medium' : 'text-[var(--fs-text-3)]'}`}>
                        {report.topologyKind === 'diode_rectifier' ? 'AC Line Current THDi' : 'Output Voltage THDv'}
                      </div>
                      <div className="mt-0.5 flex items-baseline justify-between gap-1 font-mono tabular-nums">
                        <span className={`text-lg font-bold ${thdExceedsTarget ? 'text-[var(--fs-err-text)]' : 'text-[var(--fs-accent-text)]'}`}>
                          {thdValuePct.toFixed(2)}
                          <span className="text-[11px] font-normal ml-0.5">%</span>
                        </span>
                        <span
                          data-testid="kpi-thd-status"
                          className={`text-[10.5px] font-semibold whitespace-nowrap ${
                            thdExceedsTarget ? 'text-[var(--fs-err-text)]' : 'text-[var(--fs-ok-text)]'
                          }`}
                        >
                          {thdExceedsTarget ? '> 5% FAIL' : '≤ 5% PASS'}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[10.5px] font-mono tabular-nums text-[var(--fs-text-4)] truncate">
                        {m
                          ? `Pre = ${m.vInvThdPct.toFixed(1)}% · ≤50th = ${m.vOutThd50Pct.toFixed(2)}%`
                          : `Primary = ${report.summary.thdPrimaryPct.toFixed(2)}%`}
                      </div>
                    </div>

                    <div
                      data-testid="kpi-v3-card"
                      className={`px-3.5 py-2.5 transition-colors ${
                        v3ExceedsTarget ? 'bg-[var(--fs-err-soft)]' : ''
                      }`}
                    >
                      <div className={`text-[11px] truncate ${v3ExceedsTarget ? 'text-[var(--fs-err-text)] font-medium' : 'text-[var(--fs-text-3)]'}`}>
                        Low-Order (V3 / V5)
                      </div>
                      <div className="mt-0.5 flex items-baseline justify-between gap-1 font-mono tabular-nums">
                        <span className={`text-lg font-bold ${v3ExceedsTarget ? 'text-[var(--fs-err-text)]' : 'text-[var(--fs-text-1)]'}`}>
                          {report.summary.h3Pct.toFixed(2)}%
                          <span className="text-xs font-normal text-[var(--fs-text-3)] mx-1">/</span>
                          <span className="text-sm font-semibold">{report.summary.h5Pct.toFixed(2)}%</span>
                        </span>
                        <span
                          data-testid="kpi-v3-status"
                          className={`text-[10.5px] font-semibold whitespace-nowrap ${
                            v3ExceedsTarget ? 'text-[var(--fs-err-text)]' : 'text-[var(--fs-ok-text)]'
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

                    <div className="px-3.5 py-2.5">
                      <div className="text-[11px] text-[var(--fs-text-3)] truncate">Load Current &amp; Power</div>
                      <div className="mt-0.5 flex items-baseline justify-between gap-1 font-mono tabular-nums">
                        <span className="text-lg font-bold text-[var(--fs-ok-text)]">
                          {report.summary.iLoadRms.toFixed(2)}
                          <span className="text-[11px] font-normal text-[var(--fs-text-3)] ml-1">A</span>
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
                      <div className="px-3.5 py-2.5 col-span-2 sm:col-span-2 xl:col-span-1">
                        <div className="text-[11px] text-[var(--fs-text-3)] truncate">
                          Switch Rating ({m.switchRatingV}V / {m.switchRatingA}A)
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 font-mono tabular-nums">
                          {m.switchVoltageOk && m.switchCurrentOk ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-[var(--fs-ok-text)] shrink-0" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5 text-[var(--fs-warn-text)] shrink-0" />
                          )}
                          <span className="text-base font-bold text-[var(--fs-text-1)]">
                            {m.vSwitchReqV}V / {m.iSwitchReqA}A
                          </span>
                        </div>
                        <div className="mt-0.5 text-[10.5px] font-mono tabular-nums text-[var(--fs-text-4)] truncate">
                          ma,ideal = {m.maIdealFor230V.toFixed(4)} · +{m.safetyMarginPct}% margin
                        </div>
                      </div>
                    )}
                  </div>
                </section>

                {/* Tier 2: Dominant Primary Spectrum / Waveform / Gate Stage */}
                <section className="rounded border border-[var(--fs-border)] bg-[var(--fs-surface)] overflow-hidden shrink-0">
                  {/* Chart Controls Header */}
                  <div className="px-3.5 py-2.5 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <div
                        role="tablist"
                        aria-label="Power analysis view"
                        onKeyDown={handlePowerTabKeyDown}
                        className="flex items-center p-0.5 rounded bg-[var(--fs-input)] border border-[var(--fs-border)]"
                      >
                        <button
                          type="button"
                          id="power-view-spectrum-tab"
                          role="tab"
                          tabIndex={chartView === 'spectrum' ? 0 : -1}
                          aria-selected={chartView === 'spectrum'}
                          aria-controls="power-analysis-panel"
                          data-testid="power-view-spectrum-btn"
                          onClick={() => setChartView('spectrum')}
                          className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                            chartView === 'spectrum'
                              ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] font-semibold'
                              : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                          }`}
                        >
                          <BarChart3 className="w-3.5 h-3.5 shrink-0" />
                          <span>Harmonic Spectrum</span>
                        </button>
                        <button
                          type="button"
                          id="power-view-waveform-tab"
                          role="tab"
                          tabIndex={chartView === 'waveform' ? 0 : -1}
                          aria-selected={chartView === 'waveform'}
                          aria-controls="power-analysis-panel"
                          data-testid="power-view-waveform-btn"
                          onClick={() => setChartView('waveform')}
                          className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                            chartView === 'waveform'
                              ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] font-semibold'
                              : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                          }`}
                        >
                          <Waves className="w-3.5 h-3.5 shrink-0" />
                          <span>Waveforms</span>
                        </button>
                        {isPv && (report.gatePulsePreview?.length ?? 0) > 0 && (
                          <button
                            type="button"
                            id="power-view-gates-tab"
                            role="tab"
                            tabIndex={chartView === 'gates' ? 0 : -1}
                            aria-selected={chartView === 'gates'}
                            aria-controls="power-analysis-panel"
                            data-testid="power-view-gates-btn"
                            onClick={() => setChartView('gates')}
                            className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                              chartView === 'gates'
                                ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] font-semibold'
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
                          Leg A (G1/G4) · Leg B (G3/G2) · td = {m?.deadTimeUs ?? 2} µs
                        </span>
                      )}
                    </div>

                    {chartView === 'spectrum' && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <div
                          data-testid="power-spectrum-unit-toggle"
                          className="flex items-center p-0.5 rounded-md bg-[var(--fs-input)] border border-[var(--fs-border)]"
                        >
                          {(
                            [
                              { id: 'pct', label: '% Fund' },
                              { id: 'rms', label: 'RMS' },
                              { id: 'db', label: 'dBc' },
                            ] as const
                          ).map((u) => (
                            <button
                              key={u.id}
                              type="button"
                              data-testid={`power-unit-${u.id}`}
                              onClick={() => setSpectrumUnit(u.id)}
                              className={`px-2 py-0.5 rounded text-[11px] font-mono whitespace-nowrap cursor-pointer transition-colors ${
                                spectrumUnit === u.id
                                  ? 'bg-[var(--fs-elevated)] text-[var(--fs-text-1)] font-semibold'
                                  : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                              }`}
                            >
                              {u.label}
                            </button>
                          ))}
                        </div>

                        <select
                          aria-label="Harmonic frequency band filter"
                          value={bandFilter}
                          onChange={(e) => setBandFilter(e.target.value as HarmonicBandFilter)}
                          className="bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md px-2 py-1 text-xs text-[var(--fs-text-1)] cursor-pointer focus:outline-none focus:border-[var(--fs-accent)]"
                        >
                          <option value="low50">Low-Order (H1–H50)</option>
                          <option value="all">Full Range (H1–H{report.fftSettings.maxOrderEvaluated})</option>
                          {isPv && <option value="carrier">Carrier Sidebands</option>}
                        </select>

                        <select
                          data-testid="power-spectrum-window-select"
                          aria-label="Spectrum window function"
                          title={`${activeWindowMeta.label} — ${activeWindowMeta.summary} (Sidelobe ${activeWindowMeta.sidelobeDb.toFixed(1)} dB, ENBW ${activeWindowMeta.enbwBins.toFixed(2)} bins)`}
                          value={fftSettings.windowFunction ?? 'rectangular'}
                          onChange={(e) =>
                            setFftSettings((s) => ({
                              ...s,
                              windowFunction: e.target.value as FftWindowFunction,
                            }))
                          }
                          className="bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md px-2 py-1 text-xs text-[var(--fs-text-1)] cursor-pointer focus:outline-none focus:border-[var(--fs-accent)]"
                        >
                          {FFT_WINDOW_OPTIONS.map((opt) => (
                            <option key={opt.id} value={opt.id}>
                              Window: {opt.shortLabel}
                            </option>
                          ))}
                        </select>

                        <button
                          type="button"
                          data-testid="power-hide-h1-btn"
                          aria-pressed={excludeFundamental}
                          onClick={() => setExcludeFundamental((v) => !v)}
                          className={`px-2.5 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                            excludeFundamental
                              ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)] font-semibold'
                              : 'bg-[var(--fs-input)] border-[var(--fs-border-strong)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
                          }`}
                        >
                          {excludeFundamental ? 'H1 Hidden' : 'Hide H1'}
                        </button>

                        <button
                          type="button"
                          data-testid="power-peaks-toggle-btn"
                          aria-pressed={showPeakMarkers}
                          onClick={() => setShowPeakMarkers((v) => !v)}
                          title="Automatically highlight and label peak amplitude frequencies"
                          className={`flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                            showPeakMarkers
                              ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)] font-semibold'
                              : 'bg-[var(--fs-input)] border-[var(--fs-border-strong)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
                          }`}
                        >
                          <Crosshair className="w-3 h-3 shrink-0" />
                          <span>Peaks</span>
                        </button>

                        <button
                          type="button"
                          data-testid="power-harmonics-toggle-btn"
                          aria-pressed={showFundamentalHarmonics}
                          onClick={() => setShowFundamentalHarmonics((v) => !v)}
                          title="Mark and label the fundamental frequency (f1) and its first three harmonics (2f1, 3f1, 4f1)"
                          className={`flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                            showFundamentalHarmonics
                              ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)] font-semibold'
                              : 'bg-[var(--fs-input)] border-[var(--fs-border-strong)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
                          }`}
                        >
                          <Layers className="w-3 h-3 shrink-0" />
                          <span>f1–4f1</span>
                        </button>

                        <button
                          type="button"
                          data-testid="power-spectrum-export-csv-btn"
                          disabled={chartSpectrumData.length === 0}
                          onClick={handleExportVisibleSpectrumCsv}
                          title="Export the currently displayed spectral frequencies and magnitudes as a CSV file"
                          className="flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--fs-border-strong)] bg-[var(--fs-input)] hover:bg-[var(--fs-elevated)] text-[11px] font-medium text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] disabled:opacity-40 whitespace-nowrap cursor-pointer transition-colors"
                        >
                          {exportedCsvScope === 'view' ? (
                            <Check className="w-3 h-3 text-[var(--fs-ok-text)] shrink-0" />
                          ) : (
                            <Download className="w-3 h-3 shrink-0" />
                          )}
                          <span>{exportedCsvScope === 'view' ? 'Saved CSV' : 'Export CSV'}</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Quiet Legend + Coherent FFT Metadata Ribbon */}
                  <div className="px-3.5 py-1.5 border-b border-[var(--fs-border)] bg-[var(--fs-surface-muted)] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                    <div
                      data-testid="power-chart-legend"
                      className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[var(--fs-text-2)]"
                    >
                      {chartView === 'gates' ? (
                        <>
                          <span className="flex items-center gap-1.5">
                            <span className="w-2.5 h-0.5 bg-[#0EA5E9] inline-block" />
                            <span>G1</span>
                          </span>
                          <span className="flex items-center gap-1.5">
                            <span className="w-2.5 h-0.5 bg-[#8B5CF6] inline-block" />
                            <span>G4</span>
                          </span>
                          <span className="flex items-center gap-1.5">
                            <span className="w-2.5 h-0.5 bg-[#10B981] inline-block" />
                            <span>G3</span>
                          </span>
                          <span className="flex items-center gap-1.5">
                            <span className="w-2.5 h-0.5 bg-[#EC4899] inline-block" />
                            <span>G2</span>
                          </span>
                          <span className="flex items-center gap-1.5">
                            <span className="w-2.5 h-0.5 bg-[#F59E0B] inline-block" />
                            <span>Bridge Vinv</span>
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
                          {chartView === 'spectrum' && showPeakMarkers && detectedPeaks.length > 0 && (
                            <span className="flex items-center gap-1.5">
                              <span className="w-2 h-2 rounded-full bg-[#EF4444] inline-block" />
                              <span>Peak Markers ({detectedPeaks.length})</span>
                            </span>
                          )}
                          {chartView === 'spectrum' &&
                            showFundamentalHarmonics &&
                            fundamentalHarmonicMarkers.length > 0 && (
                              <span className="flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full bg-[var(--fs-accent)] inline-block" />
                                <span>Harmonics (f1–4f1)</span>
                              </span>
                            )}
                        </>
                      )}
                    </div>

                    <div
                      data-testid="power-fft-metadata"
                      className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-[var(--fs-text-3)]"
                    >
                      <span>Win={activeWindowMeta.shortLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span>f1={report.fftSettings.f1Hz}Hz</span>
                      <span aria-hidden="true">·</span>
                      <span>{report.fftSettings.fftWindowCycles}cyc [{report.fftSettings.tWinStartSec.toFixed(2)}–{report.fftSettings.tWinEndSec.toFixed(2)}s]</span>
                      <span aria-hidden="true">·</span>
                      <span>fs={report.fftSettings.effectiveSampleRateHz.toLocaleString()}Hz</span>
                      <span aria-hidden="true">·</span>
                      <span>N={report.fftSettings.fftSize.toLocaleString()}</span>
                      <span aria-hidden="true">·</span>
                      <span>Δf={report.fftSettings.freqResolutionHz}Hz</span>
                      <span aria-hidden="true">·</span>
                      <span>H1–H{report.fftSettings.maxOrderEvaluated}</span>
                    </div>
                  </div>

                  {/* Chart Stage */}
                  <div
                    id="power-analysis-panel"
                    role="tabpanel"
                    tabIndex={0}
                    aria-labelledby={`power-view-${chartView}-tab`}
                    aria-label="Power waveform and harmonic analysis"
                    data-testid="power-recharts-container"
                    className="h-[320px] lg:h-[360px] 2xl:h-[400px] w-full px-2 pt-3 pb-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fs-accent)]"
                  >
                    {chartView === 'spectrum' ? (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={chartSpectrumData}
                          margin={{
                            top: showFundamentalHarmonics ? 44 : showPeakMarkers ? 28 : 12,
                            right: 24,
                            left: 10,
                            bottom: 22,
                          }}
                          onClick={(state) => {
                            const ord = Number(state?.activeLabel);
                            if (Number.isFinite(ord) && ord >= 1) {
                              setSelectedOrder((prev) => (prev === ord ? null : ord));
                            }
                          }}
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
                              offset: -14,
                              style: { fill: 'var(--fs-text-3)', fontSize: 10.5, fontFamily: 'IBM Plex Mono, monospace' },
                            }}
                          />
                          <YAxis
                            stroke="#64748B"
                            domain={spectrumUnit === 'db' ? [0, -DB_FLOOR] : [0, 'auto']}
                            tick={{ fontSize: 10, fontFamily: 'IBM Plex Mono, monospace', fill: 'var(--fs-text-3)' }}
                            width={58}
                            tickFormatter={(v: number) =>
                              spectrumUnit === 'pct'
                                ? `${v}%`
                                : spectrumUnit === 'db'
                                  ? `${v + DB_FLOOR}dB`
                                  : `${v}`
                            }
                            label={{
                              value:
                                spectrumUnit === 'pct'
                                  ? '% of Fundamental'
                                  : spectrumUnit === 'db'
                                    ? 'Magnitude (dBc)'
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
                              const chLabel =
                                key.startsWith('vInv')
                                  ? 'Pre-Filter Vinv'
                                  : key.startsWith('iLoad')
                                    ? 'Load Current'
                                    : 'Output Vo';
                              if (key.endsWith('Pct')) return [`${num.toFixed(2)}%`, chLabel];
                              if (key.endsWith('Db')) return [`${(num + DB_FLOOR).toFixed(1)} dBc`, chLabel];
                              if (key === 'iLoadRms') return [`${num.toFixed(3)} Arms`, chLabel];
                              return [`${num.toFixed(2)} Vrms`, chLabel];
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
                          {spectrumUnit === 'db' && (
                            <ReferenceLine
                              y={-40 - DB_FLOOR}
                              stroke="#10B981"
                              strokeDasharray="3 3"
                              label={{
                                value: '−40 dBc (1%)',
                                fill: '#10B981',
                                fontSize: 10,
                                position: 'insideTopRight',
                              }}
                            />
                          )}
                          {(traceTarget === 'vInv' || traceTarget === 'compare') && (
                            <Bar
                              dataKey={getDataKey('vInv')}
                              name={getDataKey('vInv')}
                              fill="#F59E0B"
                              radius={[2, 2, 0, 0]}
                              isAnimationActive={false}
                            />
                          )}
                          {(traceTarget === 'vOut' || traceTarget === 'compare') && (
                            <Bar
                              dataKey={getDataKey('vOut')}
                              name={getDataKey('vOut')}
                              fill="#0EA5E9"
                              radius={[2, 2, 0, 0]}
                              isAnimationActive={false}
                            />
                          )}
                          {traceTarget === 'iLoad' && (
                            <Bar
                              dataKey={getDataKey('iLoad')}
                              name={getDataKey('iLoad')}
                              fill="#10B981"
                              radius={[2, 2, 0, 0]}
                              isAnimationActive={false}
                            />
                          )}
                          {showPeakMarkers &&
                            detectedPeaks
                              .filter((peak) => !(showFundamentalHarmonics && peak.order <= 4))
                              .map((peak) => {
                                const isSelected = selectedOrder === peak.order;
                                const isAlertPeak =
                                  peak.rank === 1 || (peak.order === 3 && peak.magnitudePct > 1);
                                const markerColor = isAlertPeak
                                  ? '#EF4444'
                                  : peak.channel === 'vInv'
                                    ? '#D97706'
                                    : peak.channel === 'iLoad'
                                      ? '#059669'
                                      : '#0284C7';
                                return (
                                  <React.Fragment key={`peak-${peak.order}`}>
                                    <ReferenceLine
                                      x={peak.order}
                                      stroke={markerColor}
                                      strokeOpacity={isSelected ? 0.85 : 0.35}
                                      strokeDasharray="2 3"
                                    />
                                    <ReferenceDot
                                      x={peak.order}
                                      y={peak.chartY}
                                      r={isSelected ? 5 : 3.75}
                                      fill={markerColor}
                                      stroke="var(--fs-surface)"
                                      strokeWidth={1.5}
                                      ifOverflow="extendDomain"
                                      label={{
                                        value: `H${peak.order} · ${peak.freqLabel}`,
                                        position: 'top',
                                        offset: peak.labelOffset,
                                        fill: markerColor,
                                        fontSize: 9.5,
                                        fontWeight: 600,
                                        fontFamily: 'IBM Plex Mono, monospace',
                                      }}
                                    />
                                  </React.Fragment>
                                );
                              })}
                          {showFundamentalHarmonics &&
                            fundamentalHarmonicMarkers
                              .filter((hm) => hm.visibleOnChart)
                              .map((hm) => {
                                const isSelected = selectedOrder === hm.order;
                                const harmonicColor = 'var(--fs-accent)';
                                return (
                                  <React.Fragment key={`harm-${hm.order}`}>
                                    <ReferenceLine
                                      x={hm.order}
                                      stroke={harmonicColor}
                                      strokeOpacity={isSelected ? 0.9 : 0.5}
                                      strokeDasharray="3 2"
                                    />
                                    <ReferenceDot
                                      x={hm.order}
                                      y={hm.chartY}
                                      r={isSelected ? 5.5 : 4.25}
                                      fill={harmonicColor}
                                      stroke="var(--fs-surface)"
                                      strokeWidth={1.5}
                                      ifOverflow="extendDomain"
                                      label={{
                                        value: `${hm.harmonicLabel} · ${hm.freqLabel}`,
                                        position: 'top',
                                        offset: hm.labelOffset,
                                        fill: harmonicColor,
                                        fontSize: 9.5,
                                        fontWeight: 700,
                                        fontFamily: 'IBM Plex Mono, monospace',
                                      }}
                                    />
                                  </React.Fragment>
                                );
                              })}
                        </BarChart>
                      </ResponsiveContainer>
                    ) : chartView === 'gates' ? (
                      <ResponsiveContainer width="100%" height="100%">
                        <ComposedChart
                          data={stackedGateData}
                          margin={{ top: 10, right: 20, left: 10, bottom: 22 }}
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
                              offset: -14,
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
                            stroke="#0EA5E9"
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
                          <Line yAxisId="gate" type="stepAfter" dataKey="g1Trace" stroke="#0EA5E9" strokeWidth={1.6} dot={false} isAnimationActive={false} />
                          <Line yAxisId="gate" type="stepAfter" dataKey="g4Trace" stroke="#8B5CF6" strokeWidth={1.6} dot={false} isAnimationActive={false} />
                          <Line yAxisId="gate" type="stepAfter" dataKey="g3Trace" stroke="#10B981" strokeWidth={1.6} dot={false} isAnimationActive={false} />
                          <Line yAxisId="gate" type="stepAfter" dataKey="g2Trace" stroke="#EC4899" strokeWidth={1.6} dot={false} isAnimationActive={false} />
                          <Line yAxisId="vinv" type="stepAfter" dataKey="vInv" stroke="#F59E0B" strokeWidth={1.5} dot={false} isAnimationActive={false} />
                        </ComposedChart>
                      </ResponsiveContainer>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <ComposedChart
                          data={report.waveformPreview}
                          margin={{ top: 10, right: 20, left: 10, bottom: 22 }}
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
                              offset: -14,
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

                  {/* Fundamental & First 3 Harmonics (f1–4f1) Telemetry Strip */}
                  {chartView === 'spectrum' &&
                    showFundamentalHarmonics &&
                    fundamentalHarmonicMarkers.length > 0 && (
                      <div
                        data-testid="power-fundamental-harmonics-bar"
                        className="px-3.5 py-2 border-t border-[var(--fs-border)] bg-[var(--fs-surface-alt)] flex flex-wrap items-center gap-1.5 text-[11px] font-mono tabular-nums"
                      >
                        <span className="text-[10.5px] font-sans font-semibold text-[var(--fs-text-3)] mr-1 whitespace-nowrap flex items-center gap-1">
                          <Layers className="w-3 h-3 text-[var(--fs-accent-text)] shrink-0" />
                          <span>Fundamental &amp; Harmonics</span>
                        </span>
                        {fundamentalHarmonicMarkers.map((hm) => {
                          const isSelected = selectedOrder === hm.order;
                          return (
                            <button
                              key={`harm-chip-${hm.order}`}
                              type="button"
                              data-testid={`power-harmonic-marker-${hm.order}`}
                              onClick={() =>
                                setSelectedOrder((prev) => (prev === hm.order ? null : hm.order))
                              }
                              title={
                                hm.visibleOnChart
                                  ? `Inspect ${hm.harmonicLabel} (H${hm.order} · ${hm.freqLabel})`
                                  : `${hm.harmonicLabel} (${hm.freqLabel}) is outside the current chart filter`
                              }
                              className={`flex items-center gap-1.5 px-2 py-0.5 rounded border text-[10.5px] transition-colors cursor-pointer whitespace-nowrap ${
                                isSelected
                                  ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)] font-semibold'
                                  : 'bg-[var(--fs-surface)] border-[var(--fs-border)] text-[var(--fs-text-2)] hover:border-[var(--fs-border-strong)] hover:text-[var(--fs-text-1)]'
                              } ${hm.visibleOnChart ? '' : 'opacity-60'}`}
                            >
                              <span className="w-1.5 h-1.5 rounded-full shrink-0 bg-[var(--fs-accent)]" />
                              <span className="font-semibold text-[var(--fs-accent-text)]">
                                {hm.harmonicLabel}
                              </span>
                              <span className="text-[var(--fs-text-3)]">H{hm.order}</span>
                              <span>{hm.freqLabel}</span>
                              <span className="text-[var(--fs-text-3)]">{hm.valueText}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                  {/* Detected Peak Frequencies Telemetry Strip */}
                  {chartView === 'spectrum' && showPeakMarkers && detectedPeaks.length > 0 && (
                    <div
                      data-testid="power-peak-markers-bar"
                      className="px-3.5 py-2 border-t border-[var(--fs-border)] bg-[var(--fs-surface-alt)] flex flex-wrap items-center gap-1.5 text-[11px] font-mono tabular-nums"
                    >
                      <span className="text-[10.5px] font-sans font-semibold text-[var(--fs-text-3)] mr-1 whitespace-nowrap flex items-center gap-1">
                        <Crosshair className="w-3 h-3 text-[#EF4444] shrink-0" />
                        <span>Detected Peaks</span>
                      </span>
                      {detectedPeaks.map((peak) => {
                        const isSelected = selectedOrder === peak.order;
                        const isPrimary = peak.rank === 1;
                        return (
                          <button
                            key={`peak-chip-${peak.order}`}
                            type="button"
                            data-testid={`power-peak-marker-${peak.order}`}
                            onClick={() =>
                              setSelectedOrder((prev) => (prev === peak.order ? null : peak.order))
                            }
                            className={`flex items-center gap-1.5 px-2 py-0.5 rounded border text-[10.5px] transition-colors cursor-pointer whitespace-nowrap ${
                              isSelected
                                ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)] font-semibold'
                                : 'bg-[var(--fs-surface)] border-[var(--fs-border)] text-[var(--fs-text-2)] hover:border-[var(--fs-border-strong)] hover:text-[var(--fs-text-1)]'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                isPrimary
                                  ? 'bg-[#EF4444]'
                                  : peak.channel === 'vInv'
                                    ? 'bg-[#D97706]'
                                    : peak.channel === 'iLoad'
                                      ? 'bg-[#059669]'
                                      : 'bg-[#0284C7]'
                              }`}
                            />
                            <span className="font-semibold text-[var(--fs-text-1)]">
                              P{peak.rank}
                            </span>
                            <span className="text-[var(--fs-accent-text)]">H{peak.order}</span>
                            <span>{peak.freqLabel}</span>
                            <span className="text-[var(--fs-text-3)]">{peak.valueText}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Pinned Harmonic Inspection Bar (when user clicks a bar or table row) */}
                  {pinnedHarmonic && (
                    <div
                      data-testid="power-pinned-harmonic"
                      className="px-3.5 py-2 border-t border-[var(--fs-border)] bg-[var(--fs-accent-soft)] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums"
                    >
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[var(--fs-text-1)]">
                        <span className="font-semibold text-[var(--fs-accent-text)]">
                          Inspecting H{pinnedHarmonic.order} ({pinnedHarmonic.freqHz.toFixed(0)} Hz)
                        </span>
                        <span>Vo = {pinnedHarmonic.vOutRms.toFixed(2)} V ({pinnedHarmonic.vOutPct.toFixed(2)}% · {pctToDb(pinnedHarmonic.vOutPct).toFixed(1)} dBc)</span>
                        <span>Vinv = {pinnedHarmonic.vInvRms.toFixed(2)} V</span>
                        <span>Filter Atten = {computeFilterAttenDb(pinnedHarmonic.vInvRms, pinnedHarmonic.vOutRms)}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedOrder(null)}
                        className="text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                  )}
                </section>

                {/* Tier 2.5: Total Harmonic Distortion (THD) Summary Table */}
                {thdSummary.rows.length > 0 && (
                  <section
                    data-testid="power-thd-summary-section"
                    className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] overflow-hidden shrink-0"
                  >
                    <div className="px-3.5 py-2 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold tracking-tight text-[var(--fs-text-1)]">
                        Total Harmonic Distortion (THD) Summary
                      </span>
                      <span className="text-[10.5px] font-mono tabular-nums text-[var(--fs-text-3)]">
                        THD-F = √(Σ H2..H{thdSummary.maxOrderEvaluated}²) / H1 × 100% · f1 ={' '}
                        {thdSummary.fundamentalHz.toFixed(0)} Hz ({thdSummary.harmonicCount}{' '}
                        harmonics)
                      </span>
                    </div>
                    <div className="overflow-x-auto">
                      <table
                        data-testid="power-thd-summary-table"
                        className="w-full min-w-[740px] text-right border-collapse text-[11px] font-mono tabular-nums"
                      >
                        <thead className="bg-[var(--fs-surface-muted)] text-[var(--fs-text-3)] border-b border-[var(--fs-border)]">
                          <tr>
                            <th className="px-3 py-1.5 text-left font-medium font-sans">
                              Signal Channel
                            </th>
                            <th className="px-3 py-1.5 font-medium">Fundamental (H1)</th>
                            <th className="px-3 py-1.5 font-medium">Harmonic RMS</th>
                            <th className="px-3 py-1.5 font-medium">THD-F (%)</th>
                            <th className="px-3 py-1.5 font-medium">THD-R (%)</th>
                            <th className="px-3 py-1.5 font-medium">THD ≤50th</th>
                            <th className="px-3 py-1.5 font-medium">Dist. Factor</th>
                            <th className="px-3 py-1.5 text-right font-medium">
                              Dominant Harmonic
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--fs-border)]">
                          {thdSummary.rows.map((row) => {
                            const isActiveTrace =
                              traceTarget === row.channel ||
                              (traceTarget === 'compare' &&
                                (row.channel === 'vOut' || row.channel === 'vInv'));
                            const targetFailed = row.isComplianceTarget && row.thdFPct > 5;
                            const thdToneClass = row.isComplianceTarget
                              ? targetFailed
                                ? 'text-[var(--fs-err-text)] font-bold'
                                : 'text-[var(--fs-ok-text)] font-bold'
                              : row.channel === 'vInv'
                                ? 'text-[var(--fs-warn-text)] font-semibold'
                                : 'text-[var(--fs-text-1)] font-semibold';
                            const dotColor =
                              row.channel === 'vOut'
                                ? 'bg-[#0EA5E9]'
                                : row.channel === 'vInv'
                                  ? 'bg-[#F59E0B]'
                                  : 'bg-[#10B981]';
                            const digits = row.unit === 'A' ? 3 : 2;
                            return (
                              <tr
                                key={row.channel}
                                data-testid={`power-thd-row-${row.channel}`}
                                onClick={() => setTraceTarget(row.channel)}
                                className={`cursor-pointer transition-colors ${
                                  isActiveTrace
                                    ? 'bg-[var(--fs-accent-soft)]/45'
                                    : 'hover:bg-[var(--fs-elevated)]/60'
                                }`}
                              >
                                <td className="px-3 py-1.5 text-left font-sans font-medium text-[var(--fs-text-1)] whitespace-nowrap">
                                  <span className="inline-flex items-center gap-2">
                                    <span className={`w-2 h-2 rounded-xs ${dotColor} shrink-0`} />
                                    <span>{row.label}</span>
                                  </span>
                                </td>
                                <td className="px-3 py-1.5 text-[var(--fs-text-1)]">
                                  {row.fundamentalRms.toFixed(digits)} {row.unit}
                                </td>
                                <td className="px-3 py-1.5 text-[var(--fs-text-2)]">
                                  {row.harmonicRms.toFixed(digits)} {row.unit}
                                </td>
                                <td
                                  data-testid={`power-thd-f-${row.channel}`}
                                  className={`px-3 py-1.5 ${thdToneClass}`}
                                >
                                  {row.thdFPct.toFixed(2)}%
                                </td>
                                <td className="px-3 py-1.5 text-[var(--fs-text-2)]">
                                  {row.thdRPct.toFixed(2)}%
                                </td>
                                <td className="px-3 py-1.5 text-[var(--fs-text-2)]">
                                  {row.thd50Pct.toFixed(2)}%
                                </td>
                                <td className="px-3 py-1.5 text-[var(--fs-text-3)]">
                                  {row.distortionFactor.toFixed(4)}
                                </td>
                                <td className="px-3 py-1.5 text-right whitespace-nowrap">
                                  {row.dominantOrder !== null ? (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setSelectedOrder((prev) =>
                                          prev === row.dominantOrder ? null : row.dominantOrder
                                        );
                                      }}
                                      className="text-[var(--fs-accent-text)] hover:underline cursor-pointer"
                                    >
                                      H{row.dominantOrder} · {row.dominantFreqLabel} (
                                      {row.dominantPct.toFixed(2)}%)
                                    </button>
                                  ) : (
                                    <span className="text-[var(--fs-text-4)]">—</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </section>
                )}

                {/* Tier 3: Tabbed Harmonic Breakdown & Diagnostics Tray */}
                <section className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] overflow-hidden shrink-0">
                  <div className="px-3.5 py-2 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex flex-wrap items-center justify-between gap-2">
                    <div
                      role="tablist"
                      aria-label="Harmonic detail panels"
                      onKeyDown={handlePowerTabKeyDown}
                      className="flex items-center gap-1"
                    >
                      <button
                        type="button"
                        id="power-tray-table-tab"
                        role="tab"
                        tabIndex={bottomTab === 'table' ? 0 : -1}
                        aria-selected={bottomTab === 'table'}
                        aria-controls="power-tray-table-panel"
                        data-testid="power-tray-table-tab"
                        onClick={() => setBottomTab('table')}
                        className={`px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                          bottomTab === 'table'
                            ? 'bg-[var(--fs-elevated)] text-[var(--fs-text-1)] font-semibold'
                            : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                        }`}
                      >
                        Harmonic Component Breakdown
                      </button>
                      <button
                        type="button"
                        id="power-tray-diagnostics-tab"
                        role="tab"
                        tabIndex={bottomTab === 'diagnostics' ? 0 : -1}
                        aria-selected={bottomTab === 'diagnostics'}
                        aria-controls="power-tray-diagnostics-panel"
                        data-testid="power-tray-diag-tab"
                        onClick={() => setBottomTab('diagnostics')}
                        className={`px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                          bottomTab === 'diagnostics'
                            ? 'bg-[var(--fs-elevated)] text-[var(--fs-text-1)] font-semibold'
                            : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                        }`}
                      >
                        Compliance &amp; Filter Diagnostics
                      </button>
                    </div>

                    {bottomTab === 'table' ? (
                      <div className="flex items-center gap-2">
                        <div className="flex items-center p-0.5 rounded bg-[var(--fs-input)] border border-[var(--fs-border)]">
                          {(
                            [
                              { id: 'key', label: 'Key Orders' },
                              { id: 'odd', label: 'Odd H1–H49' },
                              { id: 'over1', label: 'Dominant' },
                            ] as const
                          ).map((f) => (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() => setTableFilter(f.id)}
                              className={`px-2 py-0.5 rounded text-[10.5px] whitespace-nowrap cursor-pointer transition-colors ${
                                tableFilter === f.id
                                  ? 'bg-[var(--fs-elevated)] text-[var(--fs-text-1)] font-semibold'
                                  : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                              }`}
                            >
                              {f.label}
                            </button>
                          ))}
                        </div>
                        <span className="font-mono text-[11px] text-[var(--fs-text-3)] whitespace-nowrap">
                          {tableHarmonicRows.length} rows
                        </span>
                      </div>
                    ) : (
                      <span className="font-mono text-[11px] text-[var(--fs-text-3)]">
                        IEEE 519 / MTE 3201 Verification
                      </span>
                    )}
                  </div>

                  {bottomTab === 'table' ? (
                    <div
                      id="power-tray-table-panel"
                      role="tabpanel"
                      tabIndex={0}
                      aria-labelledby="power-tray-table-tab"
                      className="max-h-56 overflow-x-auto overflow-y-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fs-accent)]"
                    >
                      <table className="w-full min-w-[700px] text-right border-collapse text-[11px] font-mono tabular-nums">
                        <thead className="sticky top-0 bg-[var(--fs-surface-alt)] text-[var(--fs-text-3)] border-b border-[var(--fs-border)]">
                          <tr>
                            <th className="px-3 py-1.5 text-left font-medium">Order</th>
                            <th className="px-3 py-1.5 font-medium">Freq (Hz)</th>
                            <th className="px-3 py-1.5 font-medium">Vinv (Vrms)</th>
                            <th className="px-3 py-1.5 font-medium">Vinv (%)</th>
                            <th className="px-3 py-1.5 font-medium">Vo (Vrms)</th>
                            <th className="px-3 py-1.5 font-medium">Vo (% Fund)</th>
                            <th className="px-3 py-1.5 font-medium">Filter Atten</th>
                            <th className="px-3 py-1.5 font-medium">Iload (Arms)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--fs-border)]">
                          {tableHarmonicRows.map((row) => {
                            const isH3OverLimit = row.order === 3 && row.vOutPct > 1;
                            const isSelected = selectedOrder === row.order;
                            const barWidth = Math.min(100, Math.max(0, row.vOutPct));
                            return (
                              <tr
                                key={row.order}
                                onClick={() => setSelectedOrder((prev) => (prev === row.order ? null : row.order))}
                                className={`cursor-pointer transition-colors ${
                                  isSelected
                                    ? 'bg-[var(--fs-accent-soft)]'
                                    : 'hover:bg-[var(--fs-elevated)]/60'
                                }`}
                              >
                                <td className={`px-3 py-1.5 text-left font-semibold ${isH3OverLimit ? 'text-[var(--fs-err-text)]' : 'text-[var(--fs-accent-text)]'}`}>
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
                                <td className="px-3 py-1.5">
                                  <div className="flex items-center justify-end gap-2">
                                    <div className="w-12 h-1.5 rounded-xs bg-[var(--fs-elevated)] overflow-hidden hidden sm:block">
                                      <div
                                        className={`h-full ${isH3OverLimit ? 'bg-rose-500' : 'bg-sky-500'}`}
                                        style={{ width: `${Math.max(barWidth > 0 ? 4 : 0, barWidth)}%` }}
                                      />
                                    </div>
                                    <span className={isH3OverLimit ? 'text-[var(--fs-err-text)] font-semibold' : 'text-[var(--fs-accent-text)]'}>
                                      {row.vOutPct.toFixed(2)}%
                                    </span>
                                  </div>
                                </td>
                                <td className="px-3 py-1.5 text-[var(--fs-text-3)]">
                                  {computeFilterAttenDb(row.vInvRms, row.vOutRms)}
                                </td>
                                <td className="px-3 py-1.5 text-[var(--fs-ok-text)]">{row.iLoadRms.toFixed(3)}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div
                      id="power-tray-diagnostics-panel"
                      role="tabpanel"
                      tabIndex={0}
                      aria-labelledby="power-tray-diagnostics-tab"
                      className="p-3.5 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fs-accent)]"
                    >
                      <div className="space-y-2">
                        <div className="font-semibold text-[var(--fs-text-2)]">Compliance Verification</div>
                        <div className="space-y-1.5 font-mono tabular-nums text-[11px]">
                          <div className="flex items-center justify-between py-1 border-b border-[var(--fs-border)]">
                            <span className="text-[var(--fs-text-3)]">Total Harmonic Distortion (≤ 5%)</span>
                            <span className={thdExceedsTarget ? 'text-[var(--fs-err-text)] font-semibold' : 'text-[var(--fs-ok-text)] font-semibold'}>
                              {thdValuePct.toFixed(2)}% · {thdExceedsTarget ? 'FAIL' : 'PASS'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between py-1 border-b border-[var(--fs-border)]">
                            <span className="text-[var(--fs-text-3)]">3rd Harmonic Ratio V3/V1 (≤ 1%)</span>
                            <span className={v3ExceedsTarget ? 'text-[var(--fs-err-text)] font-semibold' : 'text-[var(--fs-ok-text)] font-semibold'}>
                              {report.summary.h3Pct.toFixed(2)}% · {v3ExceedsTarget ? 'FAIL' : 'PASS'}
                            </span>
                          </div>
                          {m && (
                            <div className="flex items-center justify-between py-1 border-b border-[var(--fs-border)]">
                              <span className="text-[var(--fs-text-3)]">Output Voltage Band (230V ± 5%)</span>
                              <span className={m.targetVoltageOk ? 'text-[var(--fs-ok-text)] font-semibold' : 'text-[var(--fs-warn-text)] font-semibold'}>
                                {report.summary.vSecondaryRms.toFixed(2)} V · {m.targetVoltageOk ? 'PASS' : 'ADJUST ma'}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="space-y-2">
                        <div className="font-semibold text-[var(--fs-text-2)]">Solver &amp; Filter Notes</div>
                        <p className="text-[11px] text-[var(--fs-text-3)] leading-relaxed">
                          {report.note || `Coherent ${report.fftSettings.fftWindowCycles}-cycle Bluestein DFT (${activeWindowMeta.label} window, sidelobe ${activeWindowMeta.sidelobeDb.toFixed(1)} dB, ENBW ${activeWindowMeta.enbwBins.toFixed(2)} bins) from ${report.fftSettings.tWinStartSec.toFixed(3)}s to ${report.fftSettings.tWinEndSec.toFixed(3)}s with ${report.fftSettings.freqResolutionHz} Hz bin spacing and ${report.fftSettings.solverStepUs} µs solver step.`}
                        </p>
                        {isPv && (
                          <div className="text-[11px] font-mono tabular-nums text-[var(--fs-text-2)]">
                            LC Cutoff fc = {lcCutoffHz.toFixed(1)} Hz · Carrier Ratio mf = {Math.round(effectivePv.fsHz / Math.max(1, effectivePv.f1Hz))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </section>
              </>
            )}
          </main>
        </div>
      </div>
    </div>
  );
};
