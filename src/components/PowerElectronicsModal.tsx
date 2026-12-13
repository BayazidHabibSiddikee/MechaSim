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
  Cell,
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
  FFT_SIGNAL_AVERAGING_OPTIONS,
  FFT_SIGNAL_AVERAGING_SAMPLE_PRESETS,
  FFT_WINDOW_OPTIONS,
  FftHarmonicCursorMeasurement,
  FftHarmonicCursorPoint,
  FftHarmonicCursorSnapFilter,
  FftPeakHoldSummary,
  FftSignalAveragingMode,
  FftWindowFunction,
  FundamentalHarmonicMarker,
  HarmonicMultipleHighlightMode,
  HighlightedHarmonicMultiple,
  PowerFftSettings,
  PowerSpectrogramResult,
  PvInverterConfig,
  SpectrogramCursorMeasurement,
  SpectrogramDisplayMode,
  SpectrogramTransientProfile,
  SpwmScheme,
  analyzeCircuitPowerHarmonics,
  buildPowerFftCsv,
  buildPowerFftCsvFilename,
  clampSignalAveragingCount,
  computeFftPeakHoldEnvelope,
  computeLcCutoffHz,
  computePeakBasedThd,
  computePowerSpectrogram,
  computeSpectrumThdSummary,
  detectSpectrumPeaks,
  extractFundamentalHarmonicMarkers,
  extractHighlightedHarmonicMultiples,
  extractPrimaryAndSecondaryPeaks,
  formatFrequencyCompact,
  getFftSignalAveragingMetadata,
  getFftWindowMetadata,
  measureFftHarmonicCursors,
  measureSpectrogramCursors,
  mergeFftPeakHoldSpectra,
  snapToNearestIntegerHarmonic,
  stepHarmonicCursorOrder,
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

export type ChartViewMode = 'spectrum' | 'spectrogram' | 'waveform' | 'gates';
type TraceTarget = 'vOut' | 'vInv' | 'compare' | 'iLoad';
type SpectrumUnit = 'pct' | 'rms' | 'db';
type HarmonicBandFilter = 'low50' | 'all' | 'carrier';
type TableFilterMode = 'key' | 'odd' | 'over1';
type BottomTrayTab = 'table' | 'diagnostics';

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
  defaultShowPeakMarkers?: boolean;
  defaultHighlightMultiplesMode?: HarmonicMultipleHighlightMode;
  defaultCustomMultiplesSpec?: string;
  defaultAveragingMode?: FftSignalAveragingMode;
  defaultAveragingCount?: number;
  defaultShowFftHarmonicCursors?: boolean;
  defaultFftCursor1Order?: number;
  defaultFftCursor2Order?: number;
  defaultFftCursorSnapFilter?: FftHarmonicCursorSnapFilter;
  defaultShowPeakHold?: boolean;
  defaultChartView?: ChartViewMode;
  defaultSpectrogramMode?: SpectrogramDisplayMode;
  embedded?: boolean;
  onSwitchToSpicePcb?: (tab?: 'spice' | 'montecarlo' | 'pcb' | 'inverter' | 'validation') => void;
  onSwitchToSchematic?: () => void;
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

function spectrogramHeatColor(norm01: number): string {
  const t = Math.max(0, Math.min(1, Number.isFinite(norm01) ? norm01 : 0));
  const stops: Array<{ p: number; r: number; g: number; b: number }> = [
    { p: 0.0, r: 15, g: 23, b: 42 },     // #0F172A deep slate
    { p: 0.18, r: 30, g: 58, b: 138 },   // #1E3A8A royal indigo
    { p: 0.4, r: 2, g: 132, b: 199 },    // #0284C7 electric cyan
    { p: 0.62, r: 16, g: 185, b: 129 },  // #10B981 emerald
    { p: 0.82, r: 245, g: 158, b: 11 },  // #F59E0B amber
    { p: 1.0, r: 239, g: 68, b: 68 },    // #EF4444 crimson peak
  ];
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    if (t >= a.p && t <= b.p) {
      const u = (t - a.p) / Math.max(1e-6, b.p - a.p);
      const r = Math.round(a.r + u * (b.r - a.r));
      const g = Math.round(a.g + u * (b.g - a.g));
      const bl = Math.round(a.b + u * (b.b - a.b));
      return `rgb(${r}, ${g}, ${bl})`;
    }
  }
  return 'rgb(239, 68, 68)';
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
  defaultShowPeakMarkers = false,
  defaultHighlightMultiplesMode = 'off',
  defaultCustomMultiplesSpec = '3, 5, 7, 9, 11',
  defaultAveragingMode = 'off',
  defaultAveragingCount = 8,
  defaultShowFftHarmonicCursors = false,
  defaultFftCursor1Order = 1,
  defaultFftCursor2Order = 3,
  defaultFftCursorSnapFilter = 'all',
  defaultShowPeakHold = false,
  defaultChartView = 'spectrum',
  defaultSpectrogramMode = 'heatmap',
  embedded = false,
  onSwitchToSpicePcb,
  onSwitchToSchematic,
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
    averagingMode: defaultAveragingMode,
    averagingCount: clampSignalAveragingCount(defaultAveragingCount, 8),
    switchingFrequencyHz: undefined,
  });

  const [pvOverride, setPvOverride] = useState<Partial<PvInverterConfig>>({});
  const [chartView, setChartView] = useState<ChartViewMode>(defaultChartView);
  const [showAdvancedAnalysis, setShowAdvancedAnalysis] = useState<boolean>(false);
  const [spectrogramMode, setSpectrogramMode] =
    useState<SpectrogramDisplayMode>(defaultSpectrogramMode);
  const [transientProfile, setTransientProfile] =
    useState<SpectrogramTransientProfile>('startup_inrush');
  const [cursorTimeIdx, setCursorTimeIdx] = useState<number>(3);
  const [cursorOrder, setCursorOrder] = useState<number>(3);
  const [enableDeltaCursor, setEnableDeltaCursor] = useState<boolean>(true);
  const [deltaTimeIdx, setDeltaTimeIdx] = useState<number>(18);
  const [deltaOrder, setDeltaOrder] = useState<number>(3);
  const [traceTarget, setTraceTarget] = useState<TraceTarget>('vOut');
  const [spectrumUnit, setSpectrumUnit] = useState<SpectrumUnit>('pct');
  const [bandFilter, setBandFilter] = useState<HarmonicBandFilter>('low50');
  const [excludeFundamental, setExcludeFundamental] = useState<boolean>(false);
  const [showPeakMarkers, setShowPeakMarkers] = useState<boolean>(defaultShowPeakMarkers);
  const [showFundamentalHarmonics, setShowFundamentalHarmonics] = useState<boolean>(
    defaultShowHarmonicMarkers
  );
  const [highlightMultiplesMode, setHighlightMultiplesMode] =
    useState<HarmonicMultipleHighlightMode>(defaultHighlightMultiplesMode);
  const [customMultiplesSpec, setCustomMultiplesSpec] = useState<string>(
    defaultCustomMultiplesSpec
  );
  const [showUnaveragedOverlay, setShowUnaveragedOverlay] = useState<boolean>(true);
  const [showFftHarmonicCursors, setShowFftHarmonicCursors] = useState<boolean>(
    defaultShowFftHarmonicCursors
  );
  const [fftCursor1Order, setFftCursor1Order] = useState<number>(defaultFftCursor1Order);
  const [fftCursor2Order, setFftCursor2Order] = useState<number>(defaultFftCursor2Order);
  const [enableFftCursor2, setEnableFftCursor2] = useState<boolean>(true);
  const [fftCursorSnapFilter, setFftCursorSnapFilter] =
    useState<FftHarmonicCursorSnapFilter>(defaultFftCursorSnapFilter);
  const [activeClickTargetCursor, setActiveClickTargetCursor] = useState<'c1' | 'c2'>('c2');
  const [showPeakHold, setShowPeakHold] = useState<boolean>(defaultShowPeakHold);
  const [peakHoldLatchedSpectrum, setPeakHoldLatchedSpectrum] = useState<HarmonicSpectrumPoint[]>(
    []
  );
  const [peakHoldIncludeRunTransients, setPeakHoldIncludeRunTransients] = useState<boolean>(true);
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
      open
        ? analyzeCircuitPowerHarmonics(
            targetCircuit.components,
            targetCircuit.connections,
            fftSettings,
            pvOverride
          )
        : analyzeCircuitPowerHarmonics([], [], fftSettings, pvOverride),
    [open, targetCircuit.components, targetCircuit.connections, fftSettings, pvOverride]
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
    report.fftSettings.effectiveSampleRateHz /
      (2 * Math.max(1, report.fftSettings.f1Hz))
  );

  // Continuously latch maximum bin magnitudes into Peak Hold across parameter updates during the active run
  useEffect(() => {
    if (!open || report.harmonicSpectrum.length === 0) return;
    setPeakHoldLatchedSpectrum((prev) => {
      if (prev.length === report.harmonicSpectrum.length) {
        let changed = false;
        for (let i = 0; i < prev.length; i++) {
          const p = prev[i];
          const c = report.harmonicSpectrum[i];
          if (
            !p ||
            !c ||
            p.order !== c.order ||
            c.vOutRms > p.vOutRms ||
            c.vOutPct > p.vOutPct ||
            c.vInvRms > p.vInvRms ||
            c.vInvPct > p.vInvPct ||
            c.iLoadRms > p.iLoadRms ||
            c.iLoadPct > p.iLoadPct
          ) {
            changed = true;
            break;
          }
        }
        if (!changed) return prev;
      }
      return mergeFftPeakHoldSpectra(prev, report.harmonicSpectrum);
    });
  }, [open, report.harmonicSpectrum]);

  const handleResetPeakHold = () => {
    setPeakHoldLatchedSpectrum(report.harmonicSpectrum.map((pt) => ({ ...pt })));
    onStatus?.('Reset FFT Peak Hold envelope to current simulation run');
  };

  const peakHoldSummary = useMemo<FftPeakHoldSummary>(
    () =>
      open
        ? computeFftPeakHoldEnvelope(report.harmonicSpectrum, {
            timeSeries: peakHoldIncludeRunTransients ? report.stftTimeSeries : undefined,
            historySpectra:
              peakHoldLatchedSpectrum.length > 0 ? [peakHoldLatchedSpectrum] : undefined,
            channel: traceTarget,
            windowFunction: report.fftSettings.windowFunction,
            windowCycles: 2,
            frameCount: 18,
            f1Hz: report.fftSettings.f1Hz,
            tSimSec: report.fftSettings.tSimSec,
            includeStartupTransient: peakHoldIncludeRunTransients,
            dbFloor: DB_FLOOR,
          })
        : computeFftPeakHoldEnvelope([], {
            channel: traceTarget,
            f1Hz: report.fftSettings.f1Hz,
            tSimSec: report.fftSettings.tSimSec,
            includeStartupTransient: false,
            dbFloor: DB_FLOOR,
          }),
    [
      open,
      report.harmonicSpectrum,
      report.stftTimeSeries,
      report.fftSettings.windowFunction,
      report.fftSettings.f1Hz,
      report.fftSettings.tSimSec,
      peakHoldLatchedSpectrum,
      peakHoldIncludeRunTransients,
      traceTarget,
    ]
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

    const unavgByOrder = new Map<number, HarmonicSpectrumPoint>();
    for (const pt of report.signalAveraging?.unaveragedSpectrum ?? []) {
      unavgByOrder.set(pt.order, pt);
    }

    return rows.map((r) => {
      const u = unavgByOrder.get(r.order) ?? r;
      const ph = peakHoldSummary.byOrder[r.order];
      const maxVOutPct = ph?.maxVOutPct ?? r.vOutPct;
      const maxVOutRms = ph?.maxVOutRms ?? r.vOutRms;
      const maxVOutDb = Number(((ph?.maxVOutDb ?? pctToDb(r.vOutPct)) - DB_FLOOR).toFixed(2));
      const maxVInvPct = ph?.maxVInvPct ?? r.vInvPct;
      const maxVInvRms = ph?.maxVInvRms ?? r.vInvRms;
      const maxVInvDb = Number(((ph?.maxVInvDb ?? pctToDb(r.vInvPct)) - DB_FLOOR).toFixed(2));
      const maxILoadPct = ph?.maxILoadPct ?? r.iLoadPct;
      const maxILoadRms = ph?.maxILoadRms ?? r.iLoadRms;
      const maxILoadDb = Number(((ph?.maxILoadDb ?? pctToDb(r.iLoadPct)) - DB_FLOOR).toFixed(2));

      return {
        ...r,
        vOutDb: Number((pctToDb(r.vOutPct) - DB_FLOOR).toFixed(2)),
        vInvDb: Number((pctToDb(r.vInvPct) - DB_FLOOR).toFixed(2)),
        iLoadDb: Number((pctToDb(r.iLoadPct) - DB_FLOOR).toFixed(2)),
        unavgVOutPct: u.vOutPct,
        unavgVOutRms: u.vOutRms,
        unavgVOutDb: Number((pctToDb(u.vOutPct) - DB_FLOOR).toFixed(2)),
        unavgVInvPct: u.vInvPct,
        unavgVInvRms: u.vInvRms,
        unavgVInvDb: Number((pctToDb(u.vInvPct) - DB_FLOOR).toFixed(2)),
        unavgILoadPct: u.iLoadPct,
        unavgILoadRms: u.iLoadRms,
        unavgILoadDb: Number((pctToDb(u.iLoadPct) - DB_FLOOR).toFixed(2)),
        peakHoldVOutPct: maxVOutPct,
        peakHoldVOutRms: maxVOutRms,
        peakHoldVOutDb: maxVOutDb,
        peakHoldVInvPct: maxVInvPct,
        peakHoldVInvRms: maxVInvRms,
        peakHoldVInvDb: maxVInvDb,
        peakHoldILoadPct: maxILoadPct,
        peakHoldILoadRms: maxILoadRms,
        peakHoldILoadDb: maxILoadDb,
        peakHoldMaxPct: ph?.maxPct ?? maxVOutPct,
        peakHoldMaxRms: ph?.maxRms ?? maxVOutRms,
        peakHoldMaxDb: ph?.maxDb ?? pctToDb(maxVOutPct),
        peakHoldDeltaPct: ph?.deltaPct ?? 0,
        peakHoldDeltaDb: ph?.deltaDb ?? 0,
        peakHoldOvershootRatio: ph?.overshootRatio ?? 1,
        peakHoldTimeMs: ph?.peakTimeMs ?? Number((report.fftSettings.tSimSec * 1000).toFixed(1)),
      };
    });
  }, [
    report.harmonicSpectrum,
    report.signalAveraging,
    report.metrics,
    report.fftSettings.tSimSec,
    peakHoldSummary.byOrder,
    bandFilter,
    excludeFundamental,
    fftSettings.f1Hz,
  ]);

  const peakSummary = useMemo(() => {
    const summary = extractPrimaryAndSecondaryPeaks(chartSpectrumData, {
      channel: traceTarget,
      maxPeaks: 5,
      minOrderSpacing: bandFilter === 'all' ? 4 : 2,
      dbFloor: DB_FLOOR,
    });
    if (summary.peaks.length === 0) {
      return {
        primary: null,
        secondary: null,
        peaks: [] as Array<
          DetectedSpectrumPeak & { chartY: number; labelOffset: number; valueText: string; isEdgeLeft: boolean }
        >,
      };
    }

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
      ...summary.peaks.map(getY),
      spectrumUnit === 'db' ? -DB_FLOOR : 0
    );
    const minIdxGap = Math.max(3, Math.round(chartSpectrumData.length * 0.11));

    const placed: Array<{ idx: number; yNorm: number; labelOffset: number }> = [];
    const enriched = summary.peaks.map((peak) => {
      const idx = orderToIdx.get(peak.order) ?? 0;
      const yVal = getY(peak);
      const yNorm = yVal / maxY;
      let labelOffset = peak.tier === 'primary' ? 10 : peak.tier === 'secondary' ? 8 : 7;
      for (const prev of placed) {
        if (Math.abs(prev.idx - idx) < minIdxGap && Math.abs(prev.yNorm - yNorm) < 0.22) {
          labelOffset = Math.max(labelOffset, prev.labelOffset + 14);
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
        isEdgeLeft: idx <= 1,
      };
    });

    return {
      primary: enriched.find((p) => p.tier === 'primary') ?? null,
      secondary: enriched.find((p) => p.tier === 'secondary') ?? null,
      peaks: enriched,
    };
  }, [chartSpectrumData, traceTarget, bandFilter, spectrumUnit]);

  const detectedPeaks = peakSummary.peaks;
  const primaryPeak = peakSummary.primary;
  const secondaryPeak = peakSummary.secondary;

  const peakThd = useMemo(() => {
    const h1 = report.harmonicSpectrum.find((pt) => pt.order === 1) ?? report.harmonicSpectrum[0];
    const h1Override = h1
      ? traceTarget === 'vInv'
        ? h1.vInvRms
        : traceTarget === 'iLoad'
          ? h1.iLoadRms
          : h1.vOutRms
      : undefined;
    return computePeakBasedThd(detectedPeaks, {
      fundamentalRmsOverride: h1Override,
    });
  }, [detectedPeaks, report.harmonicSpectrum, traceTarget]);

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

  const highlightedMultiplesSummary = useMemo(
    () =>
      extractHighlightedHarmonicMultiples(report.harmonicSpectrum, {
        channel: traceTarget,
        mode: highlightMultiplesMode,
        customSpec: customMultiplesSpec,
        maxOrder: bandFilter === 'low50' ? 50 : report.fftSettings.maxOrderEvaluated,
        dbFloor: DB_FLOOR,
      }),
    [
      report.harmonicSpectrum,
      traceTarget,
      highlightMultiplesMode,
      customMultiplesSpec,
      bandFilter,
      report.fftSettings.maxOrderEvaluated,
    ]
  );

  const highlightedOrderSet = useMemo(
    () => new Set<number>(highlightedMultiplesSummary.orders),
    [highlightedMultiplesSummary.orders]
  );

  const highlightedMultiplesOnChart = useMemo(() => {
    if (highlightedMultiplesSummary.items.length === 0) return [];

    const visibleOrders = new Set<number>(chartSpectrumData.map((r) => r.order));
    const orderToIdx = new Map<number, number>();
    chartSpectrumData.forEach((row, idx) => orderToIdx.set(row.order, idx));

    const getY = (m: HighlightedHarmonicMultiple) =>
      spectrumUnit === 'pct'
        ? m.magnitudePct
        : spectrumUnit === 'db'
          ? Number((m.magnitudeDb - DB_FLOOR).toFixed(2))
          : m.magnitudeRms;

    const maxY = Math.max(
      1e-6,
      ...chartSpectrumData.map((row) => {
        if (traceTarget === 'vInv') {
          return spectrumUnit === 'pct'
            ? row.vInvPct
            : spectrumUnit === 'db'
              ? row.vInvDb
              : row.vInvRms;
        }
        if (traceTarget === 'iLoad') {
          return spectrumUnit === 'pct'
            ? row.iLoadPct
            : spectrumUnit === 'db'
              ? row.iLoadDb
              : row.iLoadRms;
        }
        return spectrumUnit === 'pct'
          ? row.vOutPct
          : spectrumUnit === 'db'
            ? row.vOutDb
            : row.vOutRms;
      }),
      spectrumUnit === 'db' ? -DB_FLOOR : 0
    );

    const minIdxGap = Math.max(2, Math.round(chartSpectrumData.length * 0.08));
    const placed: Array<{ idx: number; yNorm: number; labelOffset: number }> = [];

    return highlightedMultiplesSummary.items.map((item) => {
      const visibleOnChart = visibleOrders.has(item.order);
      const idx = orderToIdx.get(item.order) ?? -1;
      const chartY = getY(item);
      const yNorm = chartY / maxY;
      let labelOffset = 9;
      if (visibleOnChart) {
        for (const prev of placed) {
          if (Math.abs(prev.idx - idx) < minIdxGap && Math.abs(prev.yNorm - yNorm) < 0.2) {
            labelOffset = Math.max(labelOffset, prev.labelOffset + 13);
          }
        }
        placed.push({ idx, yNorm, labelOffset });
      }
      const valueText =
        spectrumUnit === 'pct'
          ? `${item.magnitudePct.toFixed(item.magnitudePct >= 10 ? 1 : 2)}%`
          : spectrumUnit === 'db'
            ? `${item.magnitudeDb.toFixed(1)} dBc`
            : `${item.magnitudeRms.toFixed(item.channel === 'iLoad' ? 2 : 1)}${item.channel === 'iLoad' ? ' A' : ' V'}`;
      return {
        ...item,
        visibleOnChart,
        chartY,
        labelOffset,
        valueText,
      };
    });
  }, [highlightedMultiplesSummary.items, chartSpectrumData, traceTarget, spectrumUnit]);

  const thdSummary = useMemo(
    () => computeSpectrumThdSummary(report.harmonicSpectrum, report.topologyKind),
    [report.harmonicSpectrum, report.topologyKind]
  );

  const fftCursorMeasurement = useMemo<FftHarmonicCursorMeasurement>(() => {
    const h1True =
      report.harmonicSpectrum.find((pt) => pt.order === 1) ?? report.harmonicSpectrum[0];
    const h1RmsOverride = h1True
      ? traceTarget === 'vInv'
        ? h1True.vInvRms
        : traceTarget === 'iLoad'
          ? h1True.iLoadRms
          : traceTarget === 'compare'
            ? Math.max(h1True.vInvRms, h1True.vOutRms)
            : h1True.vOutRms
      : undefined;

    return measureFftHarmonicCursors(chartSpectrumData, {
      cursor1Order: fftCursor1Order,
      cursor2Order: enableFftCursor2 ? fftCursor2Order : null,
      channel: traceTarget,
      snapFilter: fftCursorSnapFilter,
      dbFloor: DB_FLOOR,
      fundamentalHzOverride: report.fftSettings.f1Hz,
      fundamentalRmsOverride: h1RmsOverride,
    });
  }, [
    chartSpectrumData,
    report.harmonicSpectrum,
    report.fftSettings.f1Hz,
    fftCursor1Order,
    fftCursor2Order,
    enableFftCursor2,
    traceTarget,
    fftCursorSnapFilter,
  ]);

  const getCursorChartY = (cp: FftHarmonicCursorPoint | null): number => {
    if (!cp) return 0;
    if (spectrumUnit === 'pct') return cp.magnitudePct;
    if (spectrumUnit === 'db') return Number((cp.magnitudeDb - DB_FLOOR).toFixed(2));
    return cp.magnitudeRms;
  };

  const formatCursorMagText = (cp: FftHarmonicCursorPoint): string => {
    if (spectrumUnit === 'pct') {
      return `${cp.magnitudePct.toFixed(cp.magnitudePct >= 10 ? 1 : 2)}%`;
    }
    if (spectrumUnit === 'db') {
      return `${cp.magnitudeDb.toFixed(1)} dBc`;
    }
    return `${cp.magnitudeRms.toFixed(cp.unit === 'A' ? 2 : 1)} ${cp.unit}`;
  };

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

  const spectrogramMaxOrder = useMemo(() => {
    if (bandFilter === 'low50') return 25;
    return Math.min(45, report.fftSettings.maxOrderEvaluated);
  }, [bandFilter, report.fftSettings.maxOrderEvaluated]);

  const spectrogram = useMemo<PowerSpectrogramResult>(
    () =>
      open
        ? computePowerSpectrogram(report, {
            channel: traceTarget,
            windowFunction: fftSettings.windowFunction ?? 'hanning',
            windowCycles: 2,
            frameCount: 24,
            maxHarmonicOrder: spectrogramMaxOrder,
            excludeFundamental,
            transientProfile,
            dbFloor: DB_FLOOR,
          })
        : computePowerSpectrogram(
            {
              f1Hz: fftSettings.f1Hz,
              sampleRateHz: 6400,
              samplesPerCycle: 128,
              totalDurationSec: 0.1,
              vOut: [],
              vInv: [],
              iLoad: [],
            },
            {
              channel: traceTarget,
              windowFunction: fftSettings.windowFunction ?? 'hanning',
              windowCycles: 2,
              frameCount: 4,
              maxHarmonicOrder: 5,
              excludeFundamental,
              transientProfile,
              dbFloor: DB_FLOOR,
            }
          ),
    [
      open,
      report,
      traceTarget,
      fftSettings.f1Hz,
      fftSettings.windowFunction,
      spectrogramMaxOrder,
      excludeFundamental,
      transientProfile,
    ]
  );

  const cursorMeasurement = useMemo<SpectrogramCursorMeasurement>(
    () =>
      measureSpectrogramCursors(spectrogram, {
        timeFrameIndex: cursorTimeIdx,
        harmonicOrder: cursorOrder,
        deltaTimeFrameIndex: enableDeltaCursor ? deltaTimeIdx : null,
        deltaHarmonicOrder: enableDeltaCursor ? deltaOrder : null,
      }),
    [spectrogram, cursorTimeIdx, cursorOrder, enableDeltaCursor, deltaTimeIdx, deltaOrder]
  );

  const handleSnapToTransient = () => {
    const evt = spectrogram.transientEvent;
    if (!evt) return;
    setCursorTimeIdx(evt.frameIndex);
    setCursorOrder(evt.order);
    if (enableDeltaCursor && spectrogram.frames.length > 2) {
      const steadyIdx =
        evt.frameIndex < spectrogram.frames.length - 4 ? spectrogram.frames.length - 2 : 1;
      setDeltaTimeIdx(steadyIdx);
      setDeltaOrder(evt.order);
    }
  };

  useEffect(() => {
    if (chartView === 'gates' && (!report.gatePulsePreview || report.gatePulsePreview.length === 0)) {
      setChartView('spectrum');
    }
  }, [chartView, report.gatePulsePreview]);

  if (!open) return null;

  const isPv = report.topologyKind === 'pv_inverter';
  const isThreePhase = report.topologyKind === 'three_phase';
  const threePhaseAnalysis = report.threePhaseAnalysis;
  const m = report.metrics;
  const thdValuePct = isThreePhase
    ? report.summary.thdPrimaryPct
    : report.topologyKind === 'diode_rectifier'
      ? report.summary.thdCurrentPct
      : report.summary.thdSecondaryPct;
  const phaseWaveformPath = (phase: 'L1' | 'L2' | 'L3') => {
    const points = threePhaseAnalysis?.waveformPreview ?? [];
    const maxAbs = Math.max(1, ...points.flatMap((point) => [Math.abs(point.L1), Math.abs(point.L2), Math.abs(point.L3)]));
    return points.map((point, index) => {
      const x = 12 + (index / Math.max(1, points.length - 1)) * 596;
      const y = 88 - (point[phase] / maxAbs) * 72;
      return `${index === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`;
    }).join(' ');
  };
  // The 5% THD and 1% V3/V1 limits are assignment targets for the PV inverter lab only.
  const thdExceedsTarget = isPv && thdValuePct > 5;
  const v3ExceedsTarget = isPv && report.summary.h3Pct > 1;
  const specLimitFailed = isPv && (thdExceedsTarget || v3ExceedsTarget);
  const complianceTitle = !isPv ? 'Measured results:' : specLimitFailed ? 'Spec Limit Exceeded:' : 'Assignment Spec Targets Met:';
  const complianceSummary = !isPv
    ? report.topologyLabel + ' · THD ' + thdValuePct.toFixed(2) + '% · V3/V1 ' + report.summary.h3Pct.toFixed(2) + '%'
    : specLimitFailed
      ? [
          thdExceedsTarget ? (report.topologyKind === 'diode_rectifier' ? 'THDi' : 'THDv') + ' ' + thdValuePct.toFixed(2) + '% > 5%' : null,
          v3ExceedsTarget ? 'V3/V1 ' + report.summary.h3Pct.toFixed(2) + '% > 1%' : null,
        ].filter(Boolean).join(' · ')
      : 'THD ' + thdValuePct.toFixed(2) + '% ≤ 5% · V3/V1 ' + report.summary.h3Pct.toFixed(2) + '% ≤ 1%';
  const lcCutoffHz = computeLcCutoffHz(effectivePv.filterL_mH, effectivePv.filterC_uF);
  const activeWindowMeta = getFftWindowMetadata(report.fftSettings.windowFunction);
  const activeAveragingMode = report.fftSettings.averagingMode ?? 'off';
  const activeAveragingCount = report.fftSettings.averagingCount ?? 8;
  const activeAveragingMeta = getFftSignalAveragingMetadata(activeAveragingMode);
  const averagingMetrics = report.signalAveraging?.metrics ?? {
    mode: activeAveragingMode,
    averagingCount: activeAveragingCount,
    effectiveFrames: activeAveragingMode === 'off' ? 1 : activeAveragingCount,
    snrGainDb: 0,
    varianceReductionPct: 0,
    noiseFloorBeforePct: 0,
    noiseFloorAfterPct: 0,
    noiseSuppressionDb: 0,
    exponentialAlpha: 1,
  };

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
      `${report.topologyKind === 'diode_rectifier' ? 'AC Line THDi' : 'Output THDv'}: ${thdValuePct.toFixed(2)}%${isPv ? (thdExceedsTarget ? ' (FAIL >5%)' : ' (PASS ≤5%)') : ' (measured; no universal limit applied)'}`,
      `Low-Order Harmonics: V3/V1 = ${report.summary.h3Pct.toFixed(2)}%${isPv ? (v3ExceedsTarget ? ' (FAIL >1%)' : ' (OK ≤1%)') : ''}, V5/V1 = ${report.summary.h5Pct.toFixed(2)}%`,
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
      className={
        embedded
          ? 'w-full h-full flex-1 min-h-0 flex flex-col bg-[var(--fs-surface)] overflow-hidden'
          : 'fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-2.5 sm:p-4 backdrop-blur-xs'
      }
      role={embedded ? 'region' : 'dialog'}
      aria-modal={embedded ? undefined : 'true'}
      aria-label="Power FFT Workbench and Harmonic Spectrum"
      data-testid="power-electronics-modal"
      data-embedded={embedded ? 'true' : 'false'}
      onClick={(e) => {
        if (!embedded && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={
          embedded
            ? 'w-full h-full flex-1 min-h-0 flex flex-col bg-[var(--fs-surface)] overflow-hidden text-[var(--fs-text-1)]'
            : 'w-full max-w-[1680px] h-[96vh] max-h-[1080px] flex flex-col rounded-xl bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] shadow-2xl overflow-hidden text-[var(--fs-text-1)]'
        }
      >
        {/* Top Instrument Header Bar */}
        <div
          role="banner"
          className="min-h-12 shrink-0 px-4 py-2 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <BarChart3 className="w-4 h-4 text-[var(--fs-accent-text)] shrink-0" />
            <h2 className="text-sm font-semibold tracking-tight whitespace-nowrap shrink-0">
              Power FFT Workbench
            </h2>
            <span className="hidden xl:inline text-xs text-[var(--fs-text-3)] truncate">
              <span aria-hidden="true">· </span>
              {report.topologyLabel}
              <span aria-hidden="true"> · </span>
              Frequency spectrum · harmonic analysis · {fftSettings.fftWindowCycles}-cycle window
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onSwitchToSpicePcb && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="power-fft-switch-to-pcb-btn"
                  onClick={() => onSwitchToSpicePcb('pcb')}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-xs font-semibold text-[var(--fs-ok-text)] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                  title="Switch to Ultiboard 2-Layer PCB Layout & Gerber Inspector"
                >
                  <Layers className="w-3.5 h-3.5 shrink-0" />
                  <span>Open PCB &amp; Gerber</span>
                </button>
                <button
                  type="button"
                  data-testid="power-fft-switch-to-spice-btn"
                  onClick={() => onSwitchToSpicePcb('spice')}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[var(--fs-accent-border)] bg-[var(--fs-accent-soft)] hover:opacity-90 text-xs font-semibold text-[var(--fs-accent-text)] whitespace-nowrap shrink-0 cursor-pointer transition-opacity"
                  title="Switch to SPICE3f5 Analog/RF Sweeps & Monte Carlo Workbench"
                >
                  <Activity className="w-3.5 h-3.5 shrink-0" />
                  <span>Open SPICE Workbench</span>
                </button>
              </div>
            )}

            <div className="flex items-center gap-1.5">
              <select
                data-testid="power-circuit-select"
                aria-label="Select circuit for power electronics analysis"
                value={selectedSourceId}
                onChange={(e) => {
                  setSelectedSourceId(e.target.value);
                  setPvOverride({});
                  setPeakHoldLatchedSpectrum([]);
                  setSelectedOrder(null);
                }}
                className="bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md px-2.5 py-1.5 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)] cursor-pointer max-w-[230px]"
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

            {embedded && onSwitchToSchematic ? (
              <button
                type="button"
                data-testid="power-modal-close-btn"
                onClick={onSwitchToSchematic}
                aria-label="Switch to 2D Schematic Canvas"
                title="Switch to 2D Schematic Canvas"
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-xs font-medium text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] cursor-pointer transition-colors shrink-0"
              >
                <span>2D Canvas</span>
              </button>
            ) : (
              <button
                type="button"
                data-testid="power-modal-close-btn"
                onClick={onClose}
                aria-label="Close Power FFT Workbench"
                title="Close (Esc)"
                className="p-1.5 rounded-md text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Main 2-Column Analytical Split Console */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          {/* Left Parameter Console */}
          <aside className="w-full lg:w-[316px] shrink-0 bg-[var(--fs-surface-alt)] border-b lg:border-b-0 lg:border-r border-[var(--fs-border)] p-4 overflow-y-auto space-y-5 max-h-[36vh] lg:max-h-none">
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
                      averagingMode: 'off',
                      averagingCount: 8,
                      switchingFrequencyHz: undefined,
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

              {/* FFT Signal Averaging (RMS / Vector / EMA / Peak-Hold) & Adjustable Sample Count N */}
              <div className={showAdvancedAnalysis ? 'space-y-1.5 pt-1.5 border-t border-[var(--fs-border)]' : 'hidden'} data-testid="fft-advanced-averaging">
                <div className="flex items-center justify-between gap-1">
                  <label htmlFor="fft-averaging-mode-field" className="text-[11px] text-[var(--fs-text-3)]">
                    Signal Averaging
                  </label>
                  <span className="text-[10px] font-mono tabular-nums text-[#06B6D4]">
                    {activeAveragingMode === 'off'
                      ? 'N = 1 (Instant)'
                      : `N = ${activeAveragingCount} · +${averagingMetrics.snrGainDb.toFixed(1)} dB`}
                  </span>
                </div>
                <select
                  id="fft-averaging-mode-field"
                  data-testid="fft-averaging-mode-select"
                  aria-label="FFT signal averaging mode"
                  value={fftSettings.averagingMode ?? 'off'}
                  onChange={(e) =>
                    setFftSettings((s) => ({
                      ...s,
                      averagingMode: e.target.value as FftSignalAveragingMode,
                    }))
                  }
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md px-2.5 py-1.5 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[#06B6D4] cursor-pointer"
                >
                  {FFT_SIGNAL_AVERAGING_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>

                <div className="space-y-1 pt-0.5">
                  <div className="flex items-center justify-between gap-1">
                    <label
                      htmlFor="fft-averaging-count-field"
                      className="text-[11px] text-[var(--fs-text-3)]"
                    >
                      Averaging Samples (N)
                    </label>
                    <div className="flex items-center gap-1 font-mono text-[10px]">
                      {FFT_SIGNAL_AVERAGING_SAMPLE_PRESETS.map((n) => (
                        <button
                          key={n}
                          type="button"
                          data-testid={`fft-averaging-preset-${n}`}
                          onClick={() =>
                            setFftSettings((s) => ({
                              ...s,
                              averagingMode:
                                n > 1 && (s.averagingMode ?? 'off') === 'off'
                                  ? 'rms'
                                  : s.averagingMode,
                              averagingCount: n,
                            }))
                          }
                          className={`px-1 rounded cursor-pointer ${
                            (fftSettings.averagingCount ?? 8) === n
                              ? 'text-[#06B6D4] font-semibold underline'
                              : 'text-[var(--fs-text-4)] hover:text-[var(--fs-text-1)]'
                          }`}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      data-testid="fft-averaging-count-slider"
                      aria-label="Averaging sample count slider"
                      min={1}
                      max={64}
                      step={1}
                      value={fftSettings.averagingCount ?? 8}
                      onChange={(e) => {
                        const val = clampSignalAveragingCount(e.target.value, 8);
                        setFftSettings((s) => ({
                          ...s,
                          averagingMode:
                            val > 1 && (s.averagingMode ?? 'off') === 'off'
                              ? 'rms'
                              : s.averagingMode,
                          averagingCount: val,
                        }));
                      }}
                      className="flex-1 accent-[#06B6D4] cursor-pointer"
                    />
                    <input
                      id="fft-averaging-count-field"
                      type="number"
                      data-testid="fft-averaging-count-input"
                      aria-label="Averaging sample count N"
                      min={1}
                      max={64}
                      step={1}
                      value={fftSettings.averagingCount ?? 8}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (Number.isFinite(val) && val >= 1) {
                          const clamped = clampSignalAveragingCount(val, 8);
                          setFftSettings((s) => ({
                            ...s,
                            averagingCount: clamped,
                          }));
                        }
                      }}
                      className="w-14 bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md px-2 py-1 text-xs font-mono tabular-nums text-[var(--fs-text-1)] focus:outline-none focus:border-[#06B6D4]"
                    />
                  </div>
                </div>

                <p className="text-[10.5px] text-[var(--fs-text-4)] leading-snug">
                  <span className="font-mono text-[var(--fs-text-2)]">{activeAveragingMeta.formula}</span> —{' '}
                  {activeAveragingMeta.summary}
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

              <div className={showAdvancedAnalysis ? 'space-y-1' : 'hidden'} data-testid="fft-advanced-sampling">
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

              <div className={showAdvancedAnalysis ? 'grid grid-cols-2 gap-2.5' : 'hidden'} data-testid="fft-advanced-range">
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
                <label className="block space-y-1">
                  <span className="text-[11px] text-[var(--fs-text-3)]">Switching frequency (Hz, optional)</span>
                  <input
                    type="number"
                    data-testid="fft-switching-frequency-input"
                    aria-label="Switching frequency hertz"
                    min={0}
                    max={100000}
                    step={100}
                    value={fftSettings.switchingFrequencyHz ?? ''}
                    onChange={(e) => {
                      const value = e.target.value.trim() === '' ? undefined : Number(e.target.value);
                      if (value === undefined || (Number.isFinite(value) && value >= 0 && value <= 100000)) {
                        setFftSettings((settings) => ({ ...settings, switchingFrequencyHz: value }));
                      }
                    }}
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md px-2.5 py-1.5 text-xs font-mono tabular-nums text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                  />
                </label>
              </div>

              {fftSettings.maxHarmonicOrder > nyquistOrderLimit && (
                <div className="rounded-md border border-[var(--fs-warn-border)] bg-[var(--fs-warn-soft)] px-2.5 py-2 text-[11px] text-[var(--fs-warn-text)] leading-snug">
                  Effective sample rate {report.fftSettings.effectiveSampleRateHz.toLocaleString()} Hz limits resolvable harmonics to H{nyquistOrderLimit}. Raise the effective sample rate to inspect higher orders.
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
                {/* Tier 1: Unified Spec Compliance & KPI Telemetry Panel (Single flat surface, hairline dividers) */}
                <section className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] overflow-hidden shrink-0">
                  {/* Compliance Header Strip */}
                  <div
                    data-testid="power-spec-compliance-indicator"
                    role="status"
                    className={`px-3.5 py-2 border-b flex flex-wrap items-center justify-between gap-2 text-xs ${
                      !isPv
                        ? 'border-[var(--fs-border)] bg-[var(--fs-surface-alt)] text-[var(--fs-text-2)]'
                        : specLimitFailed
                          ? 'border-[var(--fs-err-border)] bg-[var(--fs-err-soft)] text-[var(--fs-err-text)]'
                          : 'border-[var(--fs-ok-border)] bg-[var(--fs-ok-soft)] text-[var(--fs-ok-text)]'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {!isPv ? (
                        <Activity className="w-4 h-4 shrink-0" />
                      ) : specLimitFailed ? (
                        <AlertCircle className="w-4 h-4 shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                      )}
                      <span className="font-semibold whitespace-nowrap">
                        {complianceTitle}
                      </span>
                      <span className="font-mono tabular-nums text-[11px] text-[var(--fs-text-1)] truncate">
                        {complianceSummary}
                      </span>
                    </div>
                    <div className="flex items-center gap-2.5 font-mono tabular-nums text-[11px] shrink-0">
                      {isPv ? (
                        <>
                          <span className={thdExceedsTarget ? 'text-[var(--fs-err-text)] font-semibold' : 'text-[var(--fs-ok-text)] font-medium'}>
                            THD {thdExceedsTarget ? 'FAIL (>5%)' : 'OK (≤5%)'}
                          </span>
                          <span className="text-[var(--fs-text-4)]" aria-hidden="true">·</span>
                          <span className={v3ExceedsTarget ? 'text-[var(--fs-err-text)] font-semibold' : 'text-[var(--fs-ok-text)] font-medium'}>
                            V3/V1 {v3ExceedsTarget ? 'FAIL (>1%)' : 'OK (≤1%)'}
                          </span>
                        </>
                      ) : (
                        <span className="text-[var(--fs-text-3)]">Measurement only · no assignment limits</span>
                      )}
                    </div>
                  </div>

                  {/* Unified Hairline KPI Strip */}
                  <div className={`grid grid-cols-2 sm:grid-cols-3 ${m ? 'xl:grid-cols-5' : 'xl:grid-cols-4'} divide-y sm:divide-y-0 sm:divide-x divide-[var(--fs-border)]`}>
                    <div className="px-3.5 py-2.5">
                      <div className="text-[11px] text-[var(--fs-text-3)] truncate">
                        {isPv ? 'Output Voltage Vo,rms' : isThreePhase ? 'Line-to-line RMS' : 'Secondary RMS'}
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
                        {report.topologyKind === 'diode_rectifier' ? 'AC Line Current THDi' : isThreePhase ? 'Phase Voltage THDv' : 'Output Voltage THDv'}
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
                          {isPv ? (thdExceedsTarget ? '> 5% FAIL' : '≤ 5% PASS') : 'Measured'}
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
                        {isThreePhase ? 'Low-Order Phase Harmonics (H3 / H5)' : 'Low-Order (V3 / V5)'}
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
                          {isPv ? (v3ExceedsTarget ? 'V3 > 1% FAIL' : 'V3 ≤ 1% OK') : 'Measured'}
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
                        P = {report.summary.pLoadW.toFixed(1)} W · {report.summary.loadLabel}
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

                {isThreePhase && threePhaseAnalysis && (
                  <section
                    data-testid="fft-three-phase-analysis"
                    className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] p-3.5 space-y-3 shrink-0"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-[var(--fs-text-1)]">Three-phase balanced analysis</h3>
                        <p className="text-[11px] text-[var(--fs-text-3)]">
                          {threePhaseAnalysis.phaseSequence} sequence · {threePhaseAnalysis.frequencyHz} Hz · ideal source / supported star-load model
                        </p>
                      </div>
                      <div className="text-right font-mono tabular-nums">
                        <div className="text-lg font-bold text-[var(--fs-text-1)]">{threePhaseAnalysis.lineToLineRatedRmsV.toFixed(1)} V</div>
                        <div className="text-[10px] text-[var(--fs-text-3)]">rated line-to-line RMS</div>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <div className="rounded-md bg-[var(--fs-surface-alt)] p-2">
                        <div className="text-[10px] text-[var(--fs-text-3)]">Phase RMS (L-N)</div>
                        <div className="font-mono text-sm font-semibold">{threePhaseAnalysis.phaseToNeutralRatedRmsV.toFixed(2)} V</div>
                      </div>
                      <div className="rounded-md bg-[var(--fs-surface-alt)] p-2">
                        <div className="text-[10px] text-[var(--fs-text-3)]">Line RMS (L-L)</div>
                        <div className="font-mono text-sm font-semibold">{threePhaseAnalysis.lineVoltages['L1-L2'].rms.toFixed(2)} V</div>
                      </div>
                      <div className="rounded-md bg-[var(--fs-surface-alt)] p-2">
                        <div className="text-[10px] text-[var(--fs-text-3)]">Active power</div>
                        <div className="font-mono text-sm font-semibold">{threePhaseAnalysis.totalActivePowerW.toFixed(2)} W</div>
                      </div>
                      <div className="rounded-md bg-[var(--fs-surface-alt)] p-2">
                        <div className="text-[10px] text-[var(--fs-text-3)]">Power factor</div>
                        <div className="font-mono text-sm font-semibold">{threePhaseAnalysis.powerFactor.toFixed(3)}</div>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.5fr)_minmax(280px,1fr)] gap-3">
                      <div className="rounded-md border border-[var(--fs-border)] bg-[var(--fs-bg)] p-2">
                        <div className="flex items-center justify-between text-[10px] text-[var(--fs-text-3)] mb-1">
                          <span>Phase-to-neutral waveforms</span>
                          <span>V · {threePhaseAnalysis.frequencyHz} Hz</span>
                        </div>
                        <svg viewBox="0 0 620 104" className="w-full h-[116px]" role="img" aria-label="Balanced three-phase voltage waveforms with 120 degree separation">
                          {[16, 52, 88].map((y) => <line key={y} x1="12" y1={y} x2="608" y2={y} stroke="currentColor" opacity="0.12" strokeDasharray="3 4" />)}
                          <path d={phaseWaveformPath('L1')} fill="none" stroke="#38bdf8" strokeWidth="1.8" />
                          <path d={phaseWaveformPath('L2')} fill="none" stroke="#f59e0b" strokeWidth="1.8" />
                          <path d={phaseWaveformPath('L3')} fill="none" stroke="#34d399" strokeWidth="1.8" />
                        </svg>
                        <div className="flex flex-wrap gap-3 text-[10px] text-[var(--fs-text-3)]">
                          <span className="text-sky-400">● L1 · 0°</span>
                          <span className="text-amber-400">● L2 · −120°</span>
                          <span className="text-emerald-400">● L3 · −240°</span>
                        </div>
                      </div>
                      <div className="rounded-md border border-[var(--fs-border)] overflow-hidden">
                        <div className="grid grid-cols-4 gap-1 px-2 py-1.5 bg-[var(--fs-surface-alt)] text-[10px] text-[var(--fs-text-3)]">
                          <span>Phase</span><span className="text-right">V RMS</span><span className="text-right">I RMS</span><span className="text-right">Angle</span>
                        </div>
                        {(['L1', 'L2', 'L3'] as const).map((phase) => {
                          const metrics = threePhaseAnalysis.phases[phase];
                          return (
                            <div key={phase} className="grid grid-cols-4 gap-1 px-2 py-2 border-t border-[var(--fs-border)] text-[11px] font-mono tabular-nums">
                              <span className="font-semibold">{phase}</span>
                              <span className="text-right">{metrics.voltage.rms.toFixed(2)}</span>
                              <span className="text-right">{metrics.current.rms.toFixed(3)}</span>
                              <span className="text-right">{metrics.phaseAngleDeg}°</span>
                            </div>
                          );
                        })}
                        <div className="px-2 py-2 border-t border-[var(--fs-border)] text-[10px] text-[var(--fs-text-3)]">
                          V12 {threePhaseAnalysis.lineVoltages['L1-L2'].rms.toFixed(1)} V ·
                          V23 {threePhaseAnalysis.lineVoltages['L2-L3'].rms.toFixed(1)} V ·
                          V31 {threePhaseAnalysis.lineVoltages['L3-L1'].rms.toFixed(1)} V
                        </div>
                        <div className="px-2 py-1.5 border-t border-[var(--fs-border)] text-[10px] text-[var(--fs-text-3)]">
                          Neutral current {threePhaseAnalysis.neutralCurrent.rms.toFixed(4)} A ·
                          Apparent power {threePhaseAnalysis.totalApparentPowerVA.toFixed(2)} VA
                        </div>
                      </div>
                    </div>
                    <p className="text-[10px] leading-relaxed text-[var(--fs-text-3)]">
                      Model: {threePhaseAnalysis.loadDescription} This three-phase instrument currently analyses an ideal balanced source and explicit star-connected resistors; it does not claim a full motor, delta-load or transient network solve.
                    </p>
                  </section>
                )}

                {report.spectralPeaks && report.spectralPeaks.some((set) => set.peaks.length > 0) && (
                  <details data-testid="fft-classified-spectral-peaks" className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] shrink-0">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3.5 py-3 text-xs font-semibold text-[var(--fs-text-1)] hover:bg-[var(--fs-surface-alt)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fs-accent)]">
                      <span>Detailed spectral peak classification</span>
                      <span className="text-[10px] font-normal text-[var(--fs-text-3)]">{report.spectralPeaks.reduce((sum, set) => sum + set.peaks.length, 0)} peaks · harmonics · switching · sidebands · interharmonics</span>
                    </summary>
                    <div className="space-y-2 border-t border-[var(--fs-border)] p-3.5">
                    <div className="grid grid-cols-1 xl:grid-cols-3 gap-2">
                      {report.spectralPeaks.map((set) => (
                        <div key={set.signalLabel} className="min-w-0 rounded-md border border-[var(--fs-border)] overflow-hidden">
                          <div className="px-2.5 py-1.5 bg-[var(--fs-surface-alt)] text-[10px] font-medium truncate">{set.signalLabel}</div>
                          {set.peaks.slice(0, 8).map((peak, index) => (
                            <div key={`${peak.frequencyHz}_${index}`} className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-2 px-2.5 py-1.5 border-t border-[var(--fs-border)] text-[10px] font-mono tabular-nums">
                              <span>{peak.frequencyHz.toFixed(1)} Hz</span>
                              <span className="text-[var(--fs-text-3)]">{peak.harmonicType}</span>
                              <span className="text-right">{peak.magnitudePct.toFixed(2)}%</span>
                            </div>
                          ))}
                          {set.peaks.length === 0 && <div className="px-2.5 py-2 text-[10px] text-[var(--fs-text-3)]">No peaks above the detection floor.</div>}
                        </div>
                      ))}
                    </div>
                    </div>
                  </details>
                )}

                {report.waveformMeasurements && showAdvancedAnalysis && (
                  <section data-testid="fft-waveform-metrology" className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] p-3.5 space-y-2 shrink-0">
                    <h3 className="text-xs font-semibold text-[var(--fs-text-1)]">Waveform metrology</h3>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                      {([
                        ['Primary', report.waveformMeasurements.primary],
                        ['Secondary', report.waveformMeasurements.secondary],
                        ['Current', report.waveformMeasurements.current],
                      ] as const).map(([label, measurement]) => (
                        <div key={label} className="rounded-md bg-[var(--fs-surface-alt)] p-2.5 text-[10px] space-y-1">
                          <div className="font-semibold text-[var(--fs-text-1)]">{label}</div>
                          <div className="flex justify-between"><span>Mean</span><span className="font-mono">{measurement.mean.toFixed(4)}</span></div>
                          <div className="flex justify-between"><span>True RMS</span><span className="font-mono">{measurement.rms.toFixed(4)}</span></div>
                          <div className="flex justify-between"><span>AC RMS</span><span className="font-mono">{measurement.acRms.toFixed(4)}</span></div>
                          <div className="flex justify-between"><span>Peak-to-peak</span><span className="font-mono">{measurement.peakToPeak.toFixed(4)}</span></div>
                          <div className="flex justify-between"><span>Form / crest</span><span className="font-mono">{measurement.formFactor.toFixed(3)} / {measurement.crestFactor.toFixed(3)}</span></div>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {/* Tier 2: Dominant Primary Spectrum / Waveform / Gate Stage */}
                <section className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] overflow-hidden shrink-0">
                  {chartView === 'spectrum' && (
                    <div
                      data-testid="power-fft-readout-strip"
                      aria-label="FFT frequency analysis summary"
                      className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-2 p-3 border-b border-[var(--fs-border)] bg-[var(--fs-bg)]"
                    >
                      {[
                        { label: 'Fundamental reference', value: formatFrequencyCompact(report.fftSettings.f1Hz), help: 'Reference frequency used to classify harmonic orders.' },
                        { label: 'Record resolution', value: `${report.fftSettings.freqResolutionHz.toFixed(3)} Hz`, help: 'Physical resolving power is set by the captured record duration (approximately 1/T).' },
                        { label: 'FFT bin spacing', value: `${(report.fftSettings.effectiveSampleRateHz / report.fftSettings.fftSize).toFixed(3)} Hz`, help: 'Displayed frequency step is fs/N. Zero-padding can make bins closer together, but does not improve the record’s ability to separate nearby tones.' },
                        { label: 'Effective sample rate', value: `${formatFrequencyCompact(report.fftSettings.effectiveSampleRateHz)} sample/s`, help: 'Rate used to resample the captured waveform for this FFT.' },
                        { label: 'Nyquist limit', value: formatFrequencyCompact(report.fftSettings.effectiveSampleRateHz / 2), help: 'Highest frequency represented without aliasing at this effective sample rate.' },
                      ].map(({ label, value, help }) => (
                        <div key={label} title={help} aria-label={`${label}: ${value}. ${help}`} className="min-w-0 rounded-md border border-[var(--fs-border)] bg-[var(--fs-surface)] px-2.5 py-2">
                          <div className="text-[10px] uppercase tracking-wide text-[var(--fs-text-4)]">{label}</div>
                          <div className="mt-0.5 truncate font-mono text-xs font-semibold tabular-nums text-[var(--fs-text-1)]">{value}</div>
                        </div>
                      ))}
                    </div>
                  )}
                  {/* Chart Controls Header */}
                  <div className="px-3.5 py-2.5 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex items-center p-0.5 rounded-md bg-[var(--fs-input)] border border-[var(--fs-border)]">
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
                          data-testid="power-view-spectrogram-btn"
                          onClick={() => setChartView('spectrogram')}
                          className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                            chartView === 'spectrogram'
                              ? 'bg-[var(--fs-accent)] text-white'
                              : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                          }`}
                        >
                          <Layers className="w-3.5 h-3.5 shrink-0" />
                          <span>Spectrogram</span>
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
                      <button
                        type="button"
                        data-testid="power-fft-advanced-toggle"
                        aria-expanded={showAdvancedAnalysis}
                        onClick={() => setShowAdvancedAnalysis((value) => !value)}
                        className={showAdvancedAnalysis
                          ? 'inline-flex items-center gap-1.5 rounded-md border border-[var(--fs-accent-border)] bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] px-2.5 py-1 text-xs font-medium whitespace-nowrap cursor-pointer transition-colors'
                          : 'inline-flex items-center gap-1.5 rounded-md border border-[var(--fs-border)] bg-[var(--fs-surface)] text-[var(--fs-text-3)] px-2.5 py-1 text-xs font-medium whitespace-nowrap cursor-pointer transition-colors hover:text-[var(--fs-text-1)]'}
                      >
                        <Sliders className="w-3.5 h-3.5" />
                        {showAdvancedAnalysis ? 'Hide advanced' : 'Advanced'}
                      </button>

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

                        <div data-testid="power-fft-advanced-window-toolbar" className={showAdvancedAnalysis ? 'block' : 'hidden'}>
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
                        </div>

                        <div data-testid="power-fft-advanced-spectrum-controls" className={showAdvancedAnalysis ? 'contents' : 'hidden'}>
                        <div className="inline-flex items-center gap-1">
                          <select
                            data-testid="power-spectrum-averaging-mode-select"
                            aria-label="Spectrum signal averaging mode"
                            title={`${activeAveragingMeta.label} (${activeAveragingMeta.formula}) — ${activeAveragingMeta.summary}`}
                            value={fftSettings.averagingMode ?? 'off'}
                            onChange={(e) =>
                              setFftSettings((s) => ({
                                ...s,
                                averagingMode: e.target.value as FftSignalAveragingMode,
                              }))
                            }
                            className={`rounded-md border px-2 py-1 text-xs cursor-pointer focus:outline-none focus:border-[#06B6D4] transition-colors ${
                              activeAveragingMode !== 'off'
                                ? 'bg-[#06B6D4]/12 border-[#06B6D4]/55 text-[#06B6D4] font-semibold'
                                : 'bg-[var(--fs-input)] border-[var(--fs-border-strong)] text-[var(--fs-text-1)]'
                            }`}
                          >
                            {FFT_SIGNAL_AVERAGING_OPTIONS.map((opt) => (
                              <option key={opt.id} value={opt.id}>
                                Avg: {opt.shortLabel}
                              </option>
                            ))}
                          </select>

                          <label
                            className="inline-flex items-center gap-1 rounded-md border border-[var(--fs-border-strong)] bg-[var(--fs-input)] px-1.5 py-0.5 text-[11px] font-mono text-[var(--fs-text-2)]"
                            title="Number of spectral samples (N) used for signal averaging"
                          >
                            <span className="text-[10px] text-[var(--fs-text-3)]">N=</span>
                            <input
                              type="number"
                              data-testid="power-spectrum-averaging-count-input"
                              aria-label="Spectrum averaging sample count N"
                              min={1}
                              max={64}
                              step={1}
                              value={fftSettings.averagingCount ?? 8}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                if (Number.isFinite(val) && val >= 1) {
                                  const clamped = clampSignalAveragingCount(val, 8);
                                  setFftSettings((s) => ({
                                    ...s,
                                    averagingCount: clamped,
                                  }));
                                }
                              }}
                              className="w-10 bg-transparent text-xs font-mono tabular-nums text-[var(--fs-text-1)] focus:outline-none"
                            />
                          </label>
                        </div>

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
                              ? 'bg-[#7C3AED]/15 border-[#7C3AED]/50 text-[#7C3AED] font-semibold'
                              : 'bg-[var(--fs-input)] border-[var(--fs-border-strong)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
                          }`}
                        >
                          <Layers className="w-3 h-3 shrink-0" />
                          <span>f1–4f1</span>
                        </button>

                        <button
                          type="button"
                          data-testid="power-fft-cursors-toggle-btn"
                          aria-pressed={showFftHarmonicCursors}
                          onClick={() => setShowFftHarmonicCursors((v) => !v)}
                          title="Interactive FFT harmonic cursors (C1 & C2) that snap to integer harmonics of the fundamental frequency"
                          className={`flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                            showFftHarmonicCursors
                              ? 'bg-[#0284C7]/15 border-[#0284C7]/55 text-[#38BDF8] font-semibold'
                              : 'bg-[var(--fs-input)] border-[var(--fs-border-strong)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
                          }`}
                        >
                          <Crosshair className="w-3 h-3 shrink-0" />
                          <span>Harmonic Cursors</span>
                        </button>

                        <button
                          type="button"
                          data-testid="power-fft-peak-hold-toggle-btn"
                          aria-pressed={showPeakHold}
                          onClick={() => setShowPeakHold((v) => !v)}
                          title="Peak Hold: track and display the maximum magnitude reached for every frequency bin over the duration of the current simulation run"
                          className={`flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                            showPeakHold
                              ? 'bg-[#F59E0B]/15 border-[#F59E0B]/55 text-[#FBBF24] font-semibold'
                              : 'bg-[var(--fs-input)] border-[var(--fs-border-strong)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
                          }`}
                        >
                          <Activity className="w-3 h-3 shrink-0" />
                          <span>Peak Hold</span>
                        </button>

                        {showPeakHold && (
                          <button
                            type="button"
                            data-testid="power-fft-peak-hold-reset-btn"
                            onClick={handleResetPeakHold}
                            title="Reset Peak Hold envelope to the current simulation run"
                            className="flex items-center gap-1 px-2 py-1 rounded-md border border-[var(--fs-border-strong)] bg-[var(--fs-input)] hover:bg-[var(--fs-elevated)] text-[11px] font-medium text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] whitespace-nowrap cursor-pointer transition-colors"
                          >
                            <RefreshCw className="w-3 h-3 shrink-0" />
                            <span>Reset Peak</span>
                          </button>
                        )}

                        <select
                          data-testid="power-harmonic-multiples-select"
                          aria-label="Highlight integer multiples of fundamental frequency"
                          title="Highlight specific integer multiples (k·f1) of the fundamental frequency on the FFT graph"
                          value={highlightMultiplesMode}
                          onChange={(e) =>
                            setHighlightMultiplesMode(
                              e.target.value as HarmonicMultipleHighlightMode
                            )
                          }
                          className={`rounded-md border px-2 py-1 text-xs cursor-pointer focus:outline-none focus:border-[#EC4899] transition-colors ${
                            highlightMultiplesMode !== 'off'
                              ? 'bg-[#EC4899]/12 border-[#EC4899]/50 text-[#EC4899] font-semibold'
                              : 'bg-[var(--fs-input)] border-[var(--fs-border-strong)] text-[var(--fs-text-1)]'
                          }`}
                        >
                          <option value="odd">Multiples: Odd (3f1–15f1)</option>
                          <option value="even">Multiples: Even (2f1–12f1)</option>
                          <option value="triplen">Multiples: Triplen (3k·f1)</option>
                          <option value="first10">Multiples: Low-Order (2f1–10f1)</option>
                          <option value="custom">Multiples: Custom (k·f1)</option>
                          <option value="off">Multiples: Off</option>
                        </select>

                        {highlightMultiplesMode === 'custom' && (
                          <input
                            type="text"
                            data-testid="power-harmonic-multiples-custom-input"
                            aria-label="Custom harmonic integer multiples"
                            value={customMultiplesSpec}
                            onChange={(e) => setCustomMultiplesSpec(e.target.value)}
                            placeholder="e.g. 3, 5, 7, 9-13"
                            className="w-32 bg-[var(--fs-input)] border border-[#EC4899]/60 rounded-md px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[#EC4899]"
                          />
                        )}
                        </div>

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

                    {chartView === 'spectrogram' && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <div
                          data-testid="power-spectrogram-mode-toggle"
                          className="flex items-center p-0.5 rounded-md bg-[var(--fs-input)] border border-[var(--fs-border)]"
                        >
                          <button
                            type="button"
                            data-testid="power-spectrogram-mode-heatmap"
                            onClick={() => setSpectrogramMode('heatmap')}
                            className={`px-2 py-0.5 rounded text-[11px] font-mono whitespace-nowrap cursor-pointer transition-colors ${
                              spectrogramMode === 'heatmap'
                                ? 'bg-[var(--fs-elevated)] text-[var(--fs-text-1)] font-semibold'
                                : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                            }`}
                          >
                            2D Spectrogram
                          </button>
                          <button
                            type="button"
                            data-testid="power-spectrogram-mode-waterfall"
                            onClick={() => setSpectrogramMode('waterfall')}
                            className={`px-2 py-0.5 rounded text-[11px] font-mono whitespace-nowrap cursor-pointer transition-colors ${
                              spectrogramMode === 'waterfall'
                                ? 'bg-[var(--fs-elevated)] text-[var(--fs-text-1)] font-semibold'
                                : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                            }`}
                          >
                            3D Waterfall
                          </button>
                        </div>

                        <select
                          data-testid="power-spectrogram-transient-select"
                          aria-label="Transient harmonic phenomenon profile"
                          value={transientProfile}
                          onChange={(e) =>
                            setTransientProfile(e.target.value as SpectrogramTransientProfile)
                          }
                          className="bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md px-2 py-1 text-xs text-[var(--fs-text-1)] cursor-pointer focus:outline-none focus:border-[var(--fs-accent)]"
                        >
                          <option value="startup_inrush">Phenomenon: Startup Inrush &amp; LC Ring</option>
                          <option value="harmonic_burst">Phenomenon: Mid-Window Harmonic Burst</option>
                          <option value="load_step_sag">Phenomenon: Load Step &amp; Odd-Order Sag</option>
                          <option value="raw_stft">Phenomenon: Unmodified Raw STFT</option>
                        </select>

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
                          data-testid="power-spectrum-window-select"
                          aria-label="Spectrum window function"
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
                          data-testid="power-spectrogram-delta-cursor-btn"
                          aria-pressed={enableDeltaCursor}
                          onClick={() => setEnableDeltaCursor((v) => !v)}
                          title="Enable secondary reference cursor C2 (T2, F2) for differential Δt, Δf, and ΔMagnitude measurement"
                          className={`flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                            enableDeltaCursor
                              ? 'bg-[#F59E0B]/15 border-[#F59E0B]/50 text-[var(--fs-warn-text)] font-semibold'
                              : 'bg-[var(--fs-input)] border-[var(--fs-border-strong)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
                          }`}
                        >
                          <Crosshair className="w-3 h-3 shrink-0" />
                          <span>Dual Cursor ΔC2</span>
                        </button>

                        {spectrogram.transientEvent && (
                          <button
                            type="button"
                            data-testid="power-spectrogram-snap-transient-btn"
                            onClick={handleSnapToTransient}
                            title={`Snap T1 & F1 cursors to peak transient harmonic event (${spectrogram.transientEvent.label})`}
                            className="flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--fs-accent-border)] bg-[var(--fs-accent-soft)] text-[11px] font-semibold text-[var(--fs-accent-text)] hover:opacity-90 whitespace-nowrap cursor-pointer transition-opacity"
                          >
                            <Crosshair className="w-3 h-3 shrink-0" />
                            <span>Snap Transient Peak</span>
                          </button>
                        )}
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
                      ) : chartView === 'spectrogram' ? (
                        <>
                          <span className="flex items-center gap-1.5">
                            <span
                              className="w-14 h-2 rounded-xs inline-block border border-white/15"
                              style={{
                                background:
                                  'linear-gradient(90deg, #0F172A 0%, #1E3A8A 22%, #0284C7 45%, #10B981 65%, #F59E0B 82%, #EF4444 100%)',
                              }}
                            />
                            <span>STFT Magnitude ({DB_FLOOR} to 0 dBc)</span>
                          </span>
                          <span className="flex items-center gap-1.5">
                            <span className="w-2.5 h-0.5 bg-[#38BDF8] inline-block" />
                            <span>Time Cursor T1</span>
                          </span>
                          <span className="flex items-center gap-1.5">
                            <span className="w-2.5 h-0.5 bg-[#F43F5E] inline-block" />
                            <span>Freq Cursor F1</span>
                          </span>
                          {enableDeltaCursor && (
                            <span className="flex items-center gap-1.5">
                              <span className="w-2.5 h-0.5 bg-[#F59E0B] inline-block" />
                              <span>Ref Cursor C2 (T2/F2)</span>
                            </span>
                          )}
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
                            <>
                              {primaryPeak && (
                                <span className="flex items-center gap-1.5">
                                  <span className="w-2 h-2 rounded-full bg-[#EF4444] inline-block" />
                                  <span>1° Primary</span>
                                </span>
                              )}
                              {secondaryPeak && (
                                <span className="flex items-center gap-1.5">
                                  <span className="w-2 h-2 rounded-full bg-[#EA580C] inline-block" />
                                  <span>2° Secondary</span>
                                </span>
                              )}
                              {detectedPeaks.length > 2 && (
                                <span className="flex items-center gap-1.5">
                                  <span className="w-2 h-2 rounded-full bg-[#0284C7] inline-block" />
                                  <span>Peaks ({detectedPeaks.length})</span>
                                </span>
                              )}
                            </>
                          )}
                          {chartView === 'spectrum' &&
                            showFundamentalHarmonics &&
                            fundamentalHarmonicMarkers.length > 0 && (
                              <span className="flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full bg-[#7C3AED] inline-block" />
                                <span>Harmonics (f1–4f1)</span>
                              </span>
                            )}
                          {chartView === 'spectrum' &&
                            highlightMultiplesMode !== 'off' &&
                            highlightedMultiplesSummary.items.length > 0 && (
                              <span
                                data-testid="power-legend-harmonic-multiples"
                                className="flex items-center gap-1.5"
                              >
                                <span className="w-2.5 h-2.5 rounded-xs bg-[#EC4899] inline-block" />
                                <span>
                                  Highlighted k·f1 Multiples ({highlightedMultiplesSummary.orders.length})
                                </span>
                              </span>
                            )}
                          {chartView === 'spectrum' && activeAveragingMode !== 'off' && (
                            <span
                              data-testid="power-legend-signal-averaging"
                              className="flex items-center gap-1.5 text-[#06B6D4]"
                            >
                              <span className="w-2 h-2 rounded-full bg-[#06B6D4] inline-block" />
                              <span>
                                {activeAveragingMeta.shortLabel} Averaged (N={activeAveragingCount})
                              </span>
                            </span>
                          )}
                          {chartView === 'spectrum' &&
                            showFftHarmonicCursors &&
                            fftCursorMeasurement.cursor1 && (
                              <span
                                data-testid="power-legend-fft-cursors"
                                className="flex items-center gap-1.5 text-[#38BDF8]"
                              >
                                <span className="w-2.5 h-0.5 bg-[#38BDF8] inline-block" />
                                <span>
                                  Snapped Cursors C1 (H{fftCursorMeasurement.cursor1.order})
                                  {fftCursorMeasurement.cursor2
                                    ? ` / C2 (H${fftCursorMeasurement.cursor2.order})`
                                    : ''}
                                </span>
                              </span>
                            )}
                          {chartView === 'spectrum' && showPeakHold && (
                            <span
                              data-testid="power-legend-peak-hold"
                              className="flex items-center gap-1.5 text-[#FBBF24]"
                            >
                              <span className="w-2.5 h-1 rounded-xs bg-[#F59E0B] border border-[#FDE68A] inline-block" />
                              <span>
                                Peak Hold Max (0–{peakHoldSummary.runDurationMs.toFixed(0)}ms ·{' '}
                                {peakHoldSummary.framesEvaluated} frames)
                              </span>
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
                      <span>
                        Avg={activeAveragingMeta.shortLabel}
                        {activeAveragingMode !== 'off' ? `(N=${activeAveragingCount})` : ''}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>f1={report.fftSettings.f1Hz}Hz</span>
                      <span aria-hidden="true">·</span>
                      {chartView === 'spectrogram' ? (
                        <>
                          <span>STFT={spectrogram.frames.length} frames × {spectrogram.windowCycles}cyc ({spectrogram.windowDurationMs.toFixed(0)}ms)</span>
                          <span aria-hidden="true">·</span>
                          <span>Step={spectrogram.hopDurationMs.toFixed(1)}ms</span>
                          <span aria-hidden="true">·</span>
                          <span>Span=0–{spectrogram.totalDurationMs.toFixed(0)}ms</span>
                        </>
                      ) : (
                        <>
                          <span>{report.fftSettings.fftWindowCycles}cyc [{report.fftSettings.tWinStartSec.toFixed(2)}–{report.fftSettings.tWinEndSec.toFixed(2)}s]</span>
                          <span aria-hidden="true">·</span>
                          <span>fs={report.fftSettings.effectiveSampleRateHz.toLocaleString()}Hz</span>
                          <span aria-hidden="true">·</span>
                          <span>N={report.fftSettings.fftSize.toLocaleString()}</span>
                          <span aria-hidden="true">·</span>
                          <span title="FFT bin spacing (fs/N). Record duration, not bin spacing alone, determines the ability to resolve nearby tones.">Bin Δf={report.fftSettings.effectiveSampleRateHz / report.fftSettings.fftSize}Hz</span>
                          <span aria-hidden="true">·</span>
                          <span>H1–H{report.fftSettings.maxOrderEvaluated}</span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Interactive Spectrogram Frequency & Time Cursors Control + Readout Bar */}
                  {chartView === 'spectrogram' && (
                    <div
                      data-testid="power-spectrogram-cursor-bar"
                      className="px-3.5 py-2 border-b border-[var(--fs-border)] bg-[var(--fs-surface-alt)] space-y-2 text-[11px] font-mono tabular-nums"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {/* Primary Cursor C1 (T1 × F1) Interactive Controls */}
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#38BDF8]/15 border border-[#38BDF8]/40 text-[#38BDF8] font-sans font-semibold text-[10.5px]">
                            <Crosshair className="w-3 h-3 shrink-0" />
                            <span>Cursor C1</span>
                          </span>

                          <label className="inline-flex items-center gap-1.5 text-[var(--fs-text-2)]">
                            <span className="font-sans font-medium text-[#38BDF8]">Time T1:</span>
                            <input
                              type="range"
                              data-testid="power-spectrogram-time-cursor-input"
                              aria-label="Spectrogram time cursor T1"
                              min={0}
                              max={Math.max(0, spectrogram.frames.length - 1)}
                              step={1}
                              value={cursorMeasurement.timeFrameIndex}
                              onChange={(e) => setCursorTimeIdx(Number(e.target.value))}
                              className="w-24 accent-[#38BDF8] cursor-pointer"
                            />
                            <span
                              data-testid="power-spectrogram-t1-value"
                              className="px-1.5 py-0.5 rounded bg-[var(--fs-surface)] border border-[var(--fs-border)] text-[var(--fs-text-1)] font-semibold"
                            >
                              {cursorMeasurement.tMs.toFixed(1)} ms
                            </span>
                          </label>

                          <label className="inline-flex items-center gap-1.5 text-[var(--fs-text-2)]">
                            <span className="font-sans font-medium text-[#F43F5E]">Freq F1:</span>
                            <select
                              data-testid="power-spectrogram-freq-cursor-select"
                              aria-label="Spectrogram frequency cursor F1"
                              value={cursorMeasurement.order}
                              onChange={(e) => setCursorOrder(Number(e.target.value))}
                              className="bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded px-2 py-0.5 text-[11px] text-[var(--fs-text-1)] font-semibold cursor-pointer focus:outline-none focus:border-[#F43F5E]"
                            >
                              {spectrogram.orders.map((ord, idx) => (
                                <option key={ord} value={ord}>
                                  H{ord} · {formatFrequencyCompact(spectrogram.frequenciesHz[idx])}
                                </option>
                              ))}
                            </select>
                          </label>

                          {/* C1 Measured Magnitude & Instantaneous THD Readout */}
                          <div
                            data-testid="power-spectrogram-c1-readout"
                            className="inline-flex flex-wrap items-center gap-2 px-2.5 py-0.5 rounded bg-[var(--fs-surface)] border border-[var(--fs-border-strong)]"
                          >
                            <span className="text-[var(--fs-text-3)]">
                              |X(H{cursorMeasurement.order}, {cursorMeasurement.tMs.toFixed(1)}ms)| =
                            </span>
                            <span
                              data-testid="power-spectrogram-c1-magnitude"
                              className="font-bold text-[var(--fs-text-1)]"
                            >
                              { cursorMeasurement.magnitudePct.toFixed(2)}% ({cursorMeasurement.magnitudeRms.toFixed(2)} {spectrogram.unit})
                            </span>
                            <span className="text-[var(--fs-text-3)]">
                              {cursorMeasurement.magnitudeDb.toFixed(1)} dBc
                            </span>
                            <span aria-hidden="true" className="text-[var(--fs-text-4)]">·</span>
                            <span className="text-[var(--fs-text-2)]">
                              THD(T1):{' '}
                              <strong className="text-[var(--fs-accent-text)]">
                                {cursorMeasurement.frameThdPct.toFixed(2)}%
                              </strong>
                            </span>
                          </div>
                        </div>

                        {/* Auto-detected Transient Harmonic Event Badge */}
                        {spectrogram.transientEvent && (
                          <div
                            data-testid="power-spectrogram-transient-badge"
                            className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded border border-[#F59E0B]/45 bg-[#F59E0B]/10 text-[var(--fs-warn-text)]"
                          >
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            <span className="font-sans font-semibold text-[10.5px]">
                              Transient Peak:
                            </span>
                            <span>
                              H{spectrogram.transientEvent.order} ({spectrogram.transientEvent.freqLabel}) @{' '}
                              {spectrogram.transientEvent.tMs.toFixed(1)} ms ·{' '}
                              {spectrogram.transientEvent.burstRatio.toFixed(2)}× steady ({spectrogram.transientEvent.peakPct.toFixed(2)}%)
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Secondary Reference Cursor C2 (T2 × F2) + Differential Δ Readout + F1 Temporal Stats */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--fs-border)]">
                        {enableDeltaCursor && cursorMeasurement.deltaReadout ? (
                          <div className="flex flex-wrap items-center gap-2.5">
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#F59E0B]/15 border border-[#F59E0B]/40 text-[var(--fs-warn-text)] font-sans font-semibold text-[10.5px]">
                              <span>Ref C2</span>
                            </span>

                            <label className="inline-flex items-center gap-1.5 text-[var(--fs-text-2)]">
                              <span className="font-sans font-medium text-[var(--fs-warn-text)]">T2:</span>
                              <input
                                type="range"
                                data-testid="power-spectrogram-time2-cursor-input"
                                aria-label="Spectrogram reference time cursor T2"
                                min={0}
                                max={Math.max(0, spectrogram.frames.length - 1)}
                                step={1}
                                value={cursorMeasurement.deltaReadout.timeFrameIndex2}
                                onChange={(e) => setDeltaTimeIdx(Number(e.target.value))}
                                className="w-20 accent-[#F59E0B] cursor-pointer"
                              />
                              <span className="px-1.5 py-0.5 rounded bg-[var(--fs-surface)] border border-[var(--fs-border)] text-[var(--fs-text-1)]">
                                {cursorMeasurement.deltaReadout.t2Ms.toFixed(1)} ms
                              </span>
                            </label>

                            <label className="inline-flex items-center gap-1.5 text-[var(--fs-text-2)]">
                              <span className="font-sans font-medium text-[var(--fs-warn-text)]">F2:</span>
                              <select
                                data-testid="power-spectrogram-freq2-cursor-select"
                                aria-label="Spectrogram reference frequency cursor F2"
                                value={cursorMeasurement.deltaReadout.order2}
                                onChange={(e) => setDeltaOrder(Number(e.target.value))}
                                className="bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded px-2 py-0.5 text-[11px] text-[var(--fs-text-1)] cursor-pointer focus:outline-none focus:border-[#F59E0B]"
                              >
                                {spectrogram.orders.map((ord, idx) => (
                                  <option key={ord} value={ord}>
                                    H{ord} · {formatFrequencyCompact(spectrogram.frequenciesHz[idx])}
                                  </option>
                                ))}
                              </select>
                            </label>

                            <div
                              data-testid="power-spectrogram-delta-readout"
                              className="inline-flex flex-wrap items-center gap-2 px-2.5 py-0.5 rounded bg-[var(--fs-surface)] border border-[var(--fs-border)] text-[var(--fs-text-2)]"
                            >
                              <span className="font-sans font-semibold text-[var(--fs-warn-text)]">
                                Δ(C2−C1):
                              </span>
                              <span>
                                Δt = {cursorMeasurement.deltaReadout.deltaTimeMs >= 0 ? '+' : ''}
                                {cursorMeasurement.deltaReadout.deltaTimeMs.toFixed(1)} ms
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>
                                Δf = {cursorMeasurement.deltaReadout.deltaFreqHz >= 0 ? '+' : ''}
                                {cursorMeasurement.deltaReadout.deltaFreqHz.toFixed(0)} Hz
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>
                                ΔMag = {cursorMeasurement.deltaReadout.deltaPct >= 0 ? '+' : ''}
                                {cursorMeasurement.deltaReadout.deltaPct.toFixed(2)}% ({cursorMeasurement.deltaReadout.deltaDb >= 0 ? '+' : ''}
                                {cursorMeasurement.deltaReadout.deltaDb.toFixed(1)} dB)
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>
                                ΔTHD = {cursorMeasurement.deltaReadout.deltaFrameThdPct >= 0 ? '+' : ''}
                                {cursorMeasurement.deltaReadout.deltaFrameThdPct.toFixed(2)}%
                              </span>
                            </div>
                          </div>
                        ) : (
                          <span className="text-[10.5px] text-[var(--fs-text-3)]">
                            Click any cell/ridge on the spectrogram or drag T1 / F1 cursors to inspect transient harmonics over time.
                          </span>
                        )}

                        <div
                          data-testid="power-spectrogram-temporal-stats"
                          className="inline-flex flex-wrap items-center gap-2 text-[10.5px] text-[var(--fs-text-3)]"
                        >
                          <span className="font-sans font-semibold text-[#F43F5E]">
                            H{cursorMeasurement.order} Temporal Envelope:
                          </span>
                          <span>
                            Peak {cursorMeasurement.freqTemporalStats.peakPct.toFixed(2)}% @{' '}
                            {cursorMeasurement.freqTemporalStats.peakTimeMs.toFixed(1)} ms
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>Mean {cursorMeasurement.freqTemporalStats.meanPct.toFixed(2)}%</span>
                          <span aria-hidden="true">·</span>
                          <span>Crest {cursorMeasurement.freqTemporalStats.transientCrestFactor.toFixed(2)}×</span>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Interactive Integer-Harmonic Snapping FFT Cursors (C1 & C2) + Relative Magnitude Difference Bar */}
                  {chartView === 'spectrum' &&
                    showFftHarmonicCursors &&
                    fftCursorMeasurement.cursor1 && (
                      <div
                        data-testid="power-fft-harmonic-cursor-bar"
                        className="px-3.5 py-2 border-b border-[var(--fs-border)] bg-[var(--fs-surface-alt)] space-y-2 text-[11px] font-mono tabular-nums"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          {/* Primary Harmonic Cursor C1 (Auto-Snapped to k1·f1) */}
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#0284C7]/15 border border-[#0284C7]/45 text-[#38BDF8] font-sans font-semibold text-[10.5px]">
                              <Crosshair className="w-3 h-3 shrink-0" />
                              <span>Cursor C1 (Ref)</span>
                            </span>

                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                data-testid="power-fft-cursor-c1-prev"
                                aria-label="Step Cursor C1 to previous integer harmonic"
                                onClick={() =>
                                  setFftCursor1Order((ord) =>
                                    stepHarmonicCursorOrder(
                                      chartSpectrumData,
                                      ord,
                                      -1,
                                      fftCursorSnapFilter
                                    )
                                  )
                                }
                                className="px-1.5 py-0.5 rounded bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] text-[10px] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] cursor-pointer"
                              >
                                ◀
                              </button>

                              <select
                                data-testid="power-fft-cursor-c1-select"
                                aria-label="FFT harmonic cursor C1 order"
                                value={fftCursorMeasurement.cursor1.order}
                                onChange={(e) => setFftCursor1Order(Number(e.target.value))}
                                className="bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded px-2 py-0.5 text-[11px] text-[var(--fs-text-1)] font-semibold cursor-pointer focus:outline-none focus:border-[#38BDF8]"
                              >
                                {chartSpectrumData
                                  .filter((pt) =>
                                    fftCursorSnapFilter === 'odd'
                                      ? pt.order % 2 === 1
                                      : fftCursorSnapFilter === 'even'
                                        ? pt.order === 1 || pt.order % 2 === 0
                                        : true
                                  )
                                  .map((pt) => (
                                    <option key={`c1-opt-${pt.order}`} value={pt.order}>
                                      H{pt.order} ({pt.order}×f1 = {formatFrequencyCompact(pt.order * fftCursorMeasurement.fundamentalHz)})
                                    </option>
                                  ))}
                              </select>

                              <button
                                type="button"
                                data-testid="power-fft-cursor-c1-next"
                                aria-label="Step Cursor C1 to next integer harmonic"
                                onClick={() =>
                                  setFftCursor1Order((ord) =>
                                    stepHarmonicCursorOrder(
                                      chartSpectrumData,
                                      ord,
                                      1,
                                      fftCursorSnapFilter
                                    )
                                  )
                                }
                                className="px-1.5 py-0.5 rounded bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] text-[10px] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] cursor-pointer"
                              >
                                ▶
                              </button>
                            </div>

                            <label
                              className="inline-flex items-center gap-1.5 text-[var(--fs-text-2)]"
                              title="Drag continuous frequency (Hz) — automatically snaps to nearest integer harmonic k·f1"
                            >
                              <input
                                type="range"
                                data-testid="power-fft-cursor-c1-slider"
                                aria-label="FFT cursor C1 frequency snap slider"
                                min={chartSpectrumData[0]?.freqHz ?? fftCursorMeasurement.fundamentalHz}
                                max={
                                  chartSpectrumData[chartSpectrumData.length - 1]?.freqHz ??
                                  50 * fftCursorMeasurement.fundamentalHz
                                }
                                step={1}
                                value={fftCursorMeasurement.cursor1.freqHz}
                                onChange={(e) => {
                                  const snapped = snapToNearestIntegerHarmonic(chartSpectrumData, {
                                    targetFreqHz: Number(e.target.value),
                                    fundamentalHz: fftCursorMeasurement.fundamentalHz,
                                    snapFilter: fftCursorSnapFilter,
                                  });
                                  if (snapped) setFftCursor1Order(snapped.order);
                                }}
                                className="w-20 accent-[#38BDF8] cursor-pointer"
                              />
                            </label>

                            <div
                              data-testid="power-fft-cursor-c1-readout"
                              className="inline-flex flex-wrap items-center gap-1.5 px-2.5 py-0.5 rounded bg-[var(--fs-surface)] border border-[var(--fs-border-strong)]"
                            >
                              <span
                                data-testid="power-fft-cursor-c1-freq"
                                className="font-semibold text-[#38BDF8]"
                              >
                                f(H{fftCursorMeasurement.cursor1.order}) ={' '}
                                {fftCursorMeasurement.cursor1.freqHz.toFixed(2)} Hz (
                                {fftCursorMeasurement.cursor1.multipleLabel})
                              </span>
                              <span aria-hidden="true" className="text-[var(--fs-text-4)]">·</span>
                              <span
                                data-testid="power-fft-cursor-c1-magnitude"
                                className="font-bold text-[var(--fs-text-1)]"
                              >
                                {fftCursorMeasurement.cursor1.magnitudePct.toFixed(2)}% (
                                {fftCursorMeasurement.cursor1.magnitudeRms.toFixed(2)}{' '}
                                {fftCursorMeasurement.unit},{' '}
                                {fftCursorMeasurement.cursor1.magnitudeDb.toFixed(1)} dBc)
                              </span>
                              <span aria-hidden="true" className="text-[var(--fs-text-4)]">·</span>
                              <span className="text-[10.5px] text-[var(--fs-text-3)]">
                                Δ vs f1:{' '}
                                {fftCursorMeasurement.cursor1.diffFromFundamentalPct >= 0 ? '+' : ''}
                                {fftCursorMeasurement.cursor1.diffFromFundamentalPct.toFixed(2)}% (
                                {fftCursorMeasurement.cursor1.diffFromFundamentalDb.toFixed(1)} dB)
                              </span>
                            </div>
                          </div>

                          {/* Snap Mode Selector & Chart Click Target Controls */}
                          <div className="flex flex-wrap items-center gap-1.5">
                            <select
                              data-testid="power-fft-cursor-snap-filter"
                              aria-label="Harmonic cursor snap mode"
                              value={fftCursorSnapFilter}
                              onChange={(e) => {
                                const nextFilter = e.target.value as FftHarmonicCursorSnapFilter;
                                setFftCursorSnapFilter(nextFilter);
                                const s1 = snapToNearestIntegerHarmonic(chartSpectrumData, {
                                  targetOrder: fftCursor1Order,
                                  snapFilter: nextFilter,
                                });
                                if (s1) setFftCursor1Order(s1.order);
                                const s2 = snapToNearestIntegerHarmonic(chartSpectrumData, {
                                  targetOrder: fftCursor2Order,
                                  snapFilter: nextFilter,
                                });
                                if (s2) setFftCursor2Order(s2.order);
                              }}
                              className="bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded px-2 py-0.5 text-[10.5px] font-sans text-[var(--fs-text-2)] cursor-pointer focus:outline-none focus:border-[#38BDF8]"
                            >
                              <option value="all">Snap: All Integer Harmonics (k·f1)</option>
                              <option value="odd">Snap: Odd Harmonics ((2k−1)·f1)</option>
                              <option value="even">Snap: Even Harmonics (2k·f1)</option>
                            </select>

                            <div className="inline-flex items-center p-0.5 rounded bg-[var(--fs-surface)] border border-[var(--fs-border)] text-[10px] font-sans">
                              <button
                                type="button"
                                data-testid="power-fft-cursor-target-c1"
                                onClick={() => setActiveClickTargetCursor('c1')}
                                className={`px-1.5 py-0.5 rounded cursor-pointer ${
                                  activeClickTargetCursor === 'c1'
                                    ? 'bg-[#0284C7]/20 text-[#38BDF8] font-semibold'
                                    : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                                }`}
                              >
                                Click→C1
                              </button>
                              <button
                                type="button"
                                data-testid="power-fft-cursor-target-c2"
                                onClick={() => setActiveClickTargetCursor('c2')}
                                className={`px-1.5 py-0.5 rounded cursor-pointer ${
                                  activeClickTargetCursor === 'c2'
                                    ? 'bg-[#9333EA]/20 text-[#C084FC] font-semibold'
                                    : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                                }`}
                              >
                                Click→C2
                              </button>
                            </div>

                            <button
                              type="button"
                              data-testid="power-fft-cursor-c2-toggle"
                              aria-pressed={enableFftCursor2}
                              onClick={() => setEnableFftCursor2((v) => !v)}
                              className={`px-2 py-0.5 rounded border text-[10.5px] font-sans font-medium cursor-pointer transition-colors ${
                                enableFftCursor2
                                  ? 'bg-[#9333EA]/15 border-[#9333EA]/50 text-[#C084FC]'
                                  : 'bg-[var(--fs-surface)] border-[var(--fs-border)] text-[var(--fs-text-3)]'
                              }`}
                            >
                              {enableFftCursor2 ? 'Cursor C2: On' : 'Cursor C2: Off'}
                            </button>
                          </div>
                        </div>

                        {/* Secondary Harmonic Cursor C2 (Auto-Snapped to k2·f1) + Relative Magnitude Difference Δ(C2 vs C1) */}
                        {enableFftCursor2 &&
                          fftCursorMeasurement.cursor2 &&
                          fftCursorMeasurement.delta && (
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[var(--fs-border)]">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#9333EA]/15 border border-[#9333EA]/45 text-[#C084FC] font-sans font-semibold text-[10.5px]">
                                  <Crosshair className="w-3 h-3 shrink-0" />
                                  <span>Cursor C2</span>
                                </span>

                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    data-testid="power-fft-cursor-c2-prev"
                                    aria-label="Step Cursor C2 to previous integer harmonic"
                                    onClick={() =>
                                      setFftCursor2Order((ord) =>
                                        stepHarmonicCursorOrder(
                                          chartSpectrumData,
                                          ord,
                                          -1,
                                          fftCursorSnapFilter
                                        )
                                      )
                                    }
                                    className="px-1.5 py-0.5 rounded bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] text-[10px] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] cursor-pointer"
                                  >
                                    ◀
                                  </button>

                                  <select
                                    data-testid="power-fft-cursor-c2-select"
                                    aria-label="FFT harmonic cursor C2 order"
                                    value={fftCursorMeasurement.cursor2.order}
                                    onChange={(e) => setFftCursor2Order(Number(e.target.value))}
                                    className="bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded px-2 py-0.5 text-[11px] text-[var(--fs-text-1)] font-semibold cursor-pointer focus:outline-none focus:border-[#C084FC]"
                                  >
                                    {chartSpectrumData
                                      .filter((pt) =>
                                        fftCursorSnapFilter === 'odd'
                                          ? pt.order % 2 === 1
                                          : fftCursorSnapFilter === 'even'
                                            ? pt.order === 1 || pt.order % 2 === 0
                                            : true
                                      )
                                      .map((pt) => (
                                        <option key={`c2-opt-${pt.order}`} value={pt.order}>
                                          H{pt.order} ({pt.order}×f1 = {formatFrequencyCompact(pt.order * fftCursorMeasurement.fundamentalHz)})
                                        </option>
                                      ))}
                                  </select>

                                  <button
                                    type="button"
                                    data-testid="power-fft-cursor-c2-next"
                                    aria-label="Step Cursor C2 to next integer harmonic"
                                    onClick={() =>
                                      setFftCursor2Order((ord) =>
                                        stepHarmonicCursorOrder(
                                          chartSpectrumData,
                                          ord,
                                          1,
                                          fftCursorSnapFilter
                                        )
                                      )
                                    }
                                    className="px-1.5 py-0.5 rounded bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] text-[10px] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] cursor-pointer"
                                  >
                                    ▶
                                  </button>
                                </div>

                                <label
                                  className="inline-flex items-center gap-1.5 text-[var(--fs-text-2)]"
                                  title="Drag continuous frequency (Hz) — automatically snaps to nearest integer harmonic k·f1"
                                >
                                  <input
                                    type="range"
                                    data-testid="power-fft-cursor-c2-slider"
                                    aria-label="FFT cursor C2 frequency snap slider"
                                    min={chartSpectrumData[0]?.freqHz ?? fftCursorMeasurement.fundamentalHz}
                                    max={
                                      chartSpectrumData[chartSpectrumData.length - 1]?.freqHz ??
                                      50 * fftCursorMeasurement.fundamentalHz
                                    }
                                    step={1}
                                    value={fftCursorMeasurement.cursor2.freqHz}
                                    onChange={(e) => {
                                      const snapped = snapToNearestIntegerHarmonic(chartSpectrumData, {
                                        targetFreqHz: Number(e.target.value),
                                        fundamentalHz: fftCursorMeasurement.fundamentalHz,
                                        snapFilter: fftCursorSnapFilter,
                                      });
                                      if (snapped) setFftCursor2Order(snapped.order);
                                    }}
                                    className="w-20 accent-[#C084FC] cursor-pointer"
                                  />
                                </label>

                                <div
                                  data-testid="power-fft-cursor-c2-readout"
                                  className="inline-flex flex-wrap items-center gap-1.5 px-2.5 py-0.5 rounded bg-[var(--fs-surface)] border border-[var(--fs-border-strong)]"
                                >
                                  <span
                                    data-testid="power-fft-cursor-c2-freq"
                                    className="font-semibold text-[#C084FC]"
                                  >
                                    f(H{fftCursorMeasurement.cursor2.order}) ={' '}
                                    {fftCursorMeasurement.cursor2.freqHz.toFixed(2)} Hz (
                                    {fftCursorMeasurement.cursor2.multipleLabel})
                                  </span>
                                  <span aria-hidden="true" className="text-[var(--fs-text-4)]">·</span>
                                  <span
                                    data-testid="power-fft-cursor-c2-magnitude"
                                    className="font-bold text-[var(--fs-text-1)]"
                                  >
                                    {fftCursorMeasurement.cursor2.magnitudePct.toFixed(2)}% (
                                    {fftCursorMeasurement.cursor2.magnitudeRms.toFixed(2)}{' '}
                                    {fftCursorMeasurement.unit},{' '}
                                    {fftCursorMeasurement.cursor2.magnitudeDb.toFixed(1)} dBc)
                                  </span>
                                </div>
                              </div>

                              {/* Relative Magnitude Difference & Frequency Delta Readout Δ(C2 − C1) */}
                              <div
                                data-testid="power-fft-cursor-delta-readout"
                                className="inline-flex flex-wrap items-center gap-2 px-2.5 py-0.5 rounded bg-[var(--fs-surface)] border border-[#9333EA]/45 text-[var(--fs-text-2)]"
                              >
                                <span className="font-sans font-semibold text-[#C084FC]">
                                  Δ(C2 vs C1):
                                </span>
                                <span data-testid="power-fft-cursor-delta-freq">
                                  Δf = {fftCursorMeasurement.delta.deltaFreqHz >= 0 ? '+' : ''}
                                  {fftCursorMeasurement.delta.deltaFreqHz.toFixed(2)} Hz (
                                  {fftCursorMeasurement.cursor2.order}/
                                  {fftCursorMeasurement.cursor1.order} ={' '}
                                  {fftCursorMeasurement.delta.freqRatio.toFixed(2)}×)
                                </span>
                                <span aria-hidden="true">·</span>
                                <span
                                  data-testid="power-fft-cursor-delta-mag"
                                  className="font-semibold text-[var(--fs-text-1)]"
                                >
                                  ΔMag = {fftCursorMeasurement.delta.deltaDb >= 0 ? '+' : ''}
                                  {fftCursorMeasurement.delta.deltaDb.toFixed(2)} dB (
                                  {fftCursorMeasurement.delta.deltaPctPoints >= 0 ? '+' : ''}
                                  {fftCursorMeasurement.delta.deltaPctPoints.toFixed(2)}% fund ·{' '}
                                  {fftCursorMeasurement.delta.deltaRms >= 0 ? '+' : ''}
                                  {fftCursorMeasurement.delta.deltaRms.toFixed(2)}{' '}
                                  {fftCursorMeasurement.unit})
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="text-[10.5px] text-[var(--fs-text-3)]">
                                  Rel:{' '}
                                  {fftCursorMeasurement.delta.relativeDiffPctOfC1 >= 0 ? '+' : ''}
                                  {fftCursorMeasurement.delta.relativeDiffPctOfC1.toFixed(1)}% of C1 (
                                  {fftCursorMeasurement.delta.magnitudeRatioC2ToC1.toFixed(3)}×)
                                </span>
                              </div>
                            </div>
                          )}

                        {/* Per-Harmonic Snapped Exact Frequency & Relative Magnitude Difference Strip */}
                        <div
                          data-testid="power-fft-harmonic-diff-strip"
                          className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-[var(--fs-border)]"
                        >
                          <span className="font-sans text-[10.5px] font-semibold text-[var(--fs-text-3)] mr-0.5 whitespace-nowrap">
                            Per-Harmonic Δ vs C1 (H{fftCursorMeasurement.cursor1.order} @{' '}
                            {fftCursorMeasurement.cursor1.freqHz.toFixed(0)} Hz):
                          </span>
                          {fftCursorMeasurement.harmonicRows
                            .filter((r) =>
                              fftCursorSnapFilter === 'odd'
                                ? r.order % 2 === 1
                                : fftCursorSnapFilter === 'even'
                                  ? r.order === 1 || r.order % 2 === 0
                                  : true
                            )
                            .slice(0, 10)
                            .map((row) => {
                              const isC1 = fftCursorMeasurement.cursor1?.order === row.order;
                              const isC2 =
                                enableFftCursor2 &&
                                fftCursorMeasurement.cursor2?.order === row.order;
                              return (
                                <button
                                  key={`harm-diff-chip-${row.order}`}
                                  type="button"
                                  data-testid={`power-fft-cursor-harmonic-chip-${row.order}`}
                                  onClick={() => {
                                    if (activeClickTargetCursor === 'c1') {
                                      setFftCursor1Order(row.order);
                                    } else {
                                      setEnableFftCursor2(true);
                                      setFftCursor2Order(row.order);
                                    }
                                    setSelectedOrder(row.order);
                                  }}
                                  title={`H${row.order} (${row.multipleLabel}) · Exact Frequency: ${row.freqHz.toFixed(2)} Hz · Magnitude: ${row.magnitudePct.toFixed(2)}% (${row.magnitudeRms.toFixed(2)} ${fftCursorMeasurement.unit}, ${row.magnitudeDb.toFixed(1)} dBc) · Relative to C1: ${row.deltaVsC1Db >= 0 ? '+' : ''}${row.deltaVsC1Db.toFixed(2)} dB (${row.deltaVsC1PctPoints >= 0 ? '+' : ''}${row.deltaVsC1PctPoints.toFixed(2)}% fund)`}
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10.5px] transition-colors cursor-pointer whitespace-nowrap ${
                                    isC1
                                      ? 'bg-[#0284C7]/18 border-[#38BDF8] text-[#38BDF8] font-semibold'
                                      : isC2
                                        ? 'bg-[#9333EA]/18 border-[#C084FC] text-[#C084FC] font-semibold'
                                        : 'bg-[var(--fs-surface)] border-[var(--fs-border)] text-[var(--fs-text-2)] hover:border-[var(--fs-border-strong)] hover:text-[var(--fs-text-1)]'
                                  }`}
                                >
                                  <span className="font-semibold">
                                    {isC1 ? '[C1] ' : isC2 ? '[C2] ' : ''}H{row.order}
                                  </span>
                                  <span className="text-[var(--fs-text-3)]">
                                    ({row.freqHz.toFixed(0)}Hz)
                                  </span>
                                  <span className="text-[var(--fs-text-1)]">
                                    {row.magnitudePct.toFixed(row.magnitudePct >= 10 ? 1 : 2)}%
                                  </span>
                                  <span
                                    className={
                                      isC1
                                        ? 'text-[#38BDF8]'
                                        : row.deltaVsC1Db < 0
                                          ? 'text-[var(--fs-ok-text)]'
                                          : 'text-[var(--fs-warn-text)]'
                                    }
                                  >
                                    {isC1
                                      ? '0.0dB'
                                      : `${row.deltaVsC1Db >= 0 ? '+' : ''}${row.deltaVsC1Db.toFixed(1)}dB`}
                                  </span>
                                </button>
                              );
                            })}
                        </div>
                      </div>
                    )}

                  {/* Real-Time Identified Frequency Peaks & Peak-Based THD Display */}
                  {chartView === 'spectrum' && showPeakMarkers && detectedPeaks.length > 0 && (
                    <div
                      data-testid="power-primary-secondary-peaks"
                      className="px-3.5 py-1.5 border-b border-[var(--fs-border)] bg-[var(--fs-surface-alt)] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        {showPeakMarkers && primaryPeak && (
                          <button
                            type="button"
                            data-testid="power-primary-peak-readout"
                            onClick={() =>
                              setSelectedOrder((prev) =>
                                prev === primaryPeak.order ? null : primaryPeak.order
                              )
                            }
                            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border transition-colors cursor-pointer whitespace-nowrap ${
                              selectedOrder === primaryPeak.order
                                ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-text-1)] font-semibold'
                                : 'bg-[var(--fs-surface)] border-[var(--fs-border)] text-[var(--fs-text-1)] hover:border-[var(--fs-border-strong)]'
                            }`}
                          >
                            <span className="w-2 h-2 rounded-full bg-[#EF4444] shrink-0" />
                            <span className="font-sans font-semibold text-[#EF4444]">
                              Primary (1°)
                            </span>
                            <span className="text-[var(--fs-accent-text)]">
                              H{primaryPeak.order}
                            </span>
                            <span className="font-semibold">{primaryPeak.freqLabel}</span>
                            <span className="text-[var(--fs-text-3)]">
                              {primaryPeak.valueText}
                            </span>
                          </button>
                        )}
                        {showPeakMarkers && secondaryPeak && (
                          <button
                            type="button"
                            data-testid="power-secondary-peak-readout"
                            onClick={() =>
                              setSelectedOrder((prev) =>
                                prev === secondaryPeak.order ? null : secondaryPeak.order
                              )
                            }
                            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border transition-colors cursor-pointer whitespace-nowrap ${
                              selectedOrder === secondaryPeak.order
                                ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-text-1)] font-semibold'
                                : 'bg-[var(--fs-surface)] border-[var(--fs-border)] text-[var(--fs-text-1)] hover:border-[var(--fs-border-strong)]'
                            }`}
                          >
                            <span className="w-2 h-2 rounded-full bg-[#EA580C] shrink-0" />
                            <span className="font-sans font-semibold text-[#EA580C]">
                              Secondary (2°)
                            </span>
                            <span className="text-[var(--fs-accent-text)]">
                              H{secondaryPeak.order}
                            </span>
                            <span className="font-semibold">{secondaryPeak.freqLabel}</span>
                            <span className="text-[var(--fs-text-3)]">
                              {secondaryPeak.valueText}
                              {primaryPeak
                                ? ` (${(secondaryPeak.magnitudeDb - primaryPeak.magnitudeDb).toFixed(1)} dBc)`
                                : ''}
                            </span>
                          </button>
                        )}
                        {showPeakMarkers && primaryPeak && secondaryPeak && (
                          <span className="text-[10.5px] text-[var(--fs-text-3)] whitespace-nowrap">
                            Δf = {formatFrequencyCompact(Math.abs(secondaryPeak.freqHz - primaryPeak.freqHz))}
                          </span>
                        )}
                      </div>

                      <div
                        data-testid="power-peak-thd-display"
                        title={`Peak-Based THD-F = √(Σ ${peakThd.harmonicPeaks.map((p) => `H${p.order}`).join(', ') || '0'}²) / ${peakThd.usingTrueFundamentalRef ? 'H1' : `H${peakThd.primaryPeak?.order ?? 1}`} × 100% · Harmonic Peaks RMS: ${peakThd.harmonicPeaksRms.toFixed(2)} ${peakThd.unit} · Ref: ${peakThd.fundamentalRms.toFixed(2)} ${peakThd.unit}`}
                        className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] whitespace-nowrap"
                      >
                        <span className="font-sans text-[10.5px] font-medium text-[var(--fs-text-3)]">
                          Peak THD:
                        </span>
                        <span
                          data-testid="power-peak-thd-value"
                          className={`font-bold ${
                            traceTarget === 'vOut' && report.topologyKind !== 'diode_rectifier'
                              ? peakThd.thdPct > 5
                                ? 'text-[var(--fs-err-text)]'
                                : 'text-[var(--fs-ok-text)]'
                              : 'text-[var(--fs-text-1)]'
                          }`}
                        >
                          {peakThd.thdPct.toFixed(2)}%
                        </span>
                        <span className="text-[10px] text-[var(--fs-text-3)]">
                          ({peakThd.harmonicPeaks.length} harm. {peakThd.harmonicPeaks.length === 1 ? 'peak' : 'peaks'} · THD-R {peakThd.thdRPct.toFixed(2)}%)
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Chart Stage */}
                  <div
                    data-testid="power-recharts-container"
                    className={
                      chartView === 'spectrogram'
                        ? 'w-full px-3 pt-2.5 pb-3 space-y-2.5'
                        : 'h-[320px] xl:h-[360px] w-full px-2 pt-3 pb-2'
                    }
                  >
                    {chartView === 'spectrogram' ? (
                      <div data-testid="power-spectrogram-stage" className="space-y-2.5">
                        {/* Main 2D Time-Frequency Spectrogram or 3D Isometric Waterfall Plot */}
                        <div className="rounded-md border border-[var(--fs-border-strong)] bg-[#0B1120] p-2">
                          {(() => {
                            const frames = spectrogram.frames;
                            const orders = spectrogram.orders;
                            const nF = Math.max(1, frames.length);
                            const nO = Math.max(1, orders.length);
                            const c1FrameIdx = cursorMeasurement.timeFrameIndex;
                            const c1FreqIdx = cursorMeasurement.freqIndex;
                            const c2 = cursorMeasurement.deltaReadout;

                            const getBinNorm01 = (fIdx: number, oIdx: number): number => {
                              const frame = frames[fIdx];
                              if (!frame) return 0;
                              if (spectrumUnit === 'db') {
                                const db = frame.magnitudesDb[oIdx] ?? DB_FLOOR;
                                return Math.max(0, Math.min(1, (db - DB_FLOOR) / Math.max(1, -DB_FLOOR)));
                              }
                              if (spectrumUnit === 'rms') {
                                const rms = frame.magnitudesRms[oIdx] ?? 0;
                                return Math.max(
                                  0,
                                  Math.min(1, Math.pow(rms / Math.max(1e-6, spectrogram.maxMagnitudeRms), 0.55))
                                );
                              }
                              const pct = frame.magnitudesPct[oIdx] ?? 0;
                              return Math.max(
                                0,
                                Math.min(1, Math.pow(pct / Math.max(1e-6, spectrogram.maxMagnitudePct), 0.55))
                              );
                            };

                            if (spectrogramMode === 'waterfall') {
                              // 3D Isometric Waterfall Plot (Frequency on X, Magnitude on Z, Time on diagonal Y/X depth)
                              const svgW = 860;
                              const svgH = 260;
                              const baseLeft = 58;
                              const baseBottom = 216;
                              const freqSpanW = 590;
                              const depthSpanX = 165;
                              const depthSpanY = 108;
                              const maxBarZ = 76;

                              const getWaterfallPt = (fIdx: number, oIdx: number, zNorm: number) => {
                                const uFreq = nO > 1 ? oIdx / (nO - 1) : 0;
                                const uTime = nF > 1 ? fIdx / (nF - 1) : 0;
                                const x = baseLeft + uFreq * freqSpanW + uTime * depthSpanX;
                                const y = baseBottom - uTime * depthSpanY - zNorm * maxBarZ;
                                return { x, y };
                              };

                              return (
                                <svg
                                  data-testid="power-spectrogram-svg"
                                  data-mode="waterfall"
                                  viewBox={`0 0 ${svgW} ${svgH}`}
                                  className="w-full h-[235px] xl:h-[260px] select-none"
                                >
                                  {/* Isometric Floor Grid */}
                                  {[0, 0.25, 0.5, 0.75, 1].map((uT, idx) => {
                                    const x0 = baseLeft + uT * depthSpanX;
                                    const y0 = baseBottom - uT * depthSpanY;
                                    const tLabelMs =
                                      frames[Math.min(nF - 1, Math.round(uT * (nF - 1)))]?.tCenterMs ?? 0;
                                    return (
                                      <g key={`wf-grid-t-${idx}`}>
                                        <line
                                          x1={x0}
                                          y1={y0}
                                          x2={x0 + freqSpanW}
                                          y2={y0}
                                          stroke="#1E293B"
                                          strokeWidth={1}
                                          strokeDasharray="3 3"
                                        />
                                        <text
                                          x={x0 + freqSpanW + 8}
                                          y={y0 + 3}
                                          fill="#94A3B8"
                                          fontSize={9.5}
                                          fontFamily="IBM Plex Mono, monospace"
                                        >
                                          {tLabelMs.toFixed(0)}ms
                                        </text>
                                      </g>
                                    );
                                  })}

                                  {/* Back-to-Front Waterfall Time Ridges */}
                                  {frames
                                    .slice()
                                    .map((frame, fIdx) => ({ frame, fIdx }))
                                    .reverse()
                                    .map(({ frame, fIdx }) => {
                                      const isC1Slice = fIdx === c1FrameIdx;
                                      const isC2Slice = enableDeltaCursor && c2?.timeFrameIndex2 === fIdx;
                                      const baseStart = getWaterfallPt(fIdx, 0, 0);
                                      const baseEnd = getWaterfallPt(fIdx, nO - 1, 0);
                                      const ridgePts = orders.map((_, oIdx) => {
                                        const zNorm = getBinNorm01(fIdx, oIdx);
                                        return getWaterfallPt(fIdx, oIdx, zNorm);
                                      });
                                      const polyPoints = [
                                        `${baseStart.x.toFixed(1)},${baseStart.y.toFixed(1)}`,
                                        ...ridgePts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`),
                                        `${baseEnd.x.toFixed(1)},${baseEnd.y.toFixed(1)}`,
                                      ].join(' ');
                                      const linePoints = ridgePts
                                        .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
                                        .join(' ');
                                      return (
                                        <g
                                          key={`wf-ridge-${frame.frameIndex}`}
                                          data-testid={
                                            isC1Slice ? 'spectrogram-waterfall-active-ridge' : 'spectrogram-waterfall-ridge'
                                          }
                                          onClick={() => setCursorTimeIdx(fIdx)}
                                          className="cursor-pointer"
                                        >
                                          <polygon
                                            points={polyPoints}
                                            fill={
                                              isC1Slice
                                                ? 'rgba(56, 189, 248, 0.26)'
                                                : isC2Slice
                                                  ? 'rgba(245, 158, 11, 0.22)'
                                                  : 'rgba(15, 23, 42, 0.72)'
                                            }
                                          />
                                          <polyline
                                            points={linePoints}
                                            fill="none"
                                            stroke={
                                              isC1Slice
                                                ? '#38BDF8'
                                                : isC2Slice
                                                  ? '#F59E0B'
                                                  : spectrogramHeatColor(
                                                      Math.min(1, frame.frameThdPct / 12 + 0.28)
                                                    )
                                            }
                                            strokeWidth={isC1Slice ? 2.4 : isC2Slice ? 1.8 : 1.15}
                                          />
                                        </g>
                                      );
                                    })}

                                  {/* Frequency Cursor F1 Trajectory Ribbon across Time */}
                                  {(() => {
                                    const f1TrackPts = frames.map((_, fIdx) =>
                                      getWaterfallPt(fIdx, c1FreqIdx, getBinNorm01(fIdx, c1FreqIdx))
                                    );
                                    const f1Polyline = f1TrackPts
                                      .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
                                      .join(' ');
                                    const c1Pt = getWaterfallPt(
                                      c1FrameIdx,
                                      c1FreqIdx,
                                      getBinNorm01(c1FrameIdx, c1FreqIdx)
                                    );
                                    const c1Floor = getWaterfallPt(c1FrameIdx, c1FreqIdx, 0);
                                    return (
                                      <g>
                                        <polyline
                                          data-testid="spectrogram-freq-cursor-line"
                                          points={f1Polyline}
                                          fill="none"
                                          stroke="#F43F5E"
                                          strokeWidth={2.2}
                                          strokeDasharray="4 2"
                                        />
                                        <line
                                          data-testid="spectrogram-time-cursor-line"
                                          x1={c1Floor.x}
                                          y1={c1Floor.y}
                                          x2={c1Pt.x}
                                          y2={c1Pt.y - 12}
                                          stroke="#38BDF8"
                                          strokeWidth={2}
                                        />
                                        <circle
                                          data-testid="spectrogram-cursor-crosshair"
                                          cx={c1Pt.x}
                                          cy={c1Pt.y}
                                          r={5.5}
                                          fill="#F43F5E"
                                          stroke="#FFFFFF"
                                          strokeWidth={1.75}
                                        />
                                        <text
                                          x={Math.min(svgW - 155, c1Pt.x + 8)}
                                          y={Math.max(18, c1Pt.y - 8)}
                                          fill="#F8FAFC"
                                          fontSize={10}
                                          fontWeight={700}
                                          fontFamily="IBM Plex Mono, monospace"
                                        >
                                          C1: H{cursorMeasurement.order} @ {cursorMeasurement.tMs.toFixed(1)}ms ({cursorMeasurement.magnitudePct.toFixed(2)}%)
                                        </text>
                                      </g>
                                    );
                                  })()}

                                  {/* Frequency Axis Labels along Front Edge */}
                                  {orders.map((ord, oIdx) => {
                                    if (oIdx % Math.max(1, Math.floor(nO / 10)) !== 0 && oIdx !== c1FreqIdx) {
                                      return null;
                                    }
                                    const pt = getWaterfallPt(0, oIdx, 0);
                                    const isF1 = oIdx === c1FreqIdx;
                                    return (
                                      <g
                                        key={`wf-xlab-${ord}`}
                                        onClick={() => setCursorOrder(ord)}
                                        className="cursor-pointer"
                                      >
                                        <text
                                          x={pt.x}
                                          y={baseBottom + 16}
                                          textAnchor="middle"
                                          fill={isF1 ? '#F43F5E' : '#94A3B8'}
                                          fontSize={isF1 ? 10.5 : 9.5}
                                          fontWeight={isF1 ? 700 : 400}
                                          fontFamily="IBM Plex Mono, monospace"
                                        >
                                          H{ord}
                                        </text>
                                      </g>
                                    );
                                  })}

                                  <text
                                    x={baseLeft + freqSpanW / 2}
                                    y={svgH - 6}
                                    textAnchor="middle"
                                    fill="#64748B"
                                    fontSize={10}
                                    fontFamily="IBM Plex Mono, monospace"
                                  >
                                    3D Waterfall STFT · Harmonic Order (Click ridge for T1, harmonic label for F1)
                                  </text>
                                </svg>
                              );
                            }

                            // 2D Time-Frequency Spectrogram Heatmap (Time on X, Harmonic Frequency on Y, Color = Magnitude)
                            const svgW = 860;
                            const svgH = 250;
                            const padL = 64;
                            const padR = 26;
                            const padT = 22;
                            const padB = 34;
                            const plotW = svgW - padL - padR;
                            const plotH = svgH - padT - padB;
                            const cellW = plotW / nF;
                            const cellH = plotH / nO;

                            const c1X = padL + (c1FrameIdx + 0.5) * cellW;
                            // Y axis: lowest order at bottom, highest order at top
                            const orderToRowY = (oIdx: number) => padT + (nO - 1 - oIdx) * cellH;
                            const c1Y = orderToRowY(c1FreqIdx) + cellH * 0.5;

                            return (
                              <svg
                                data-testid="power-spectrogram-svg"
                                data-mode="heatmap"
                                viewBox={`0 0 ${svgW} ${svgH}`}
                                className="w-full h-[230px] xl:h-[250px] select-none"
                              >
                                {/* Spectrogram Heatmap Matrix Cells */}
                                {frames.map((frame, fIdx) =>
                                  orders.map((ord, oIdx) => {
                                    const norm01 = getBinNorm01(fIdx, oIdx);
                                    const x = padL + fIdx * cellW;
                                    const y = orderToRowY(oIdx);
                                    return (
                                      <rect
                                        key={`cell-${fIdx}-${ord}`}
                                        data-testid={
                                          fIdx === c1FrameIdx && oIdx === c1FreqIdx
                                            ? 'spectrogram-active-cell'
                                            : undefined
                                        }
                                        x={x}
                                        y={y}
                                        width={Math.max(1, cellW + 0.4)}
                                        height={Math.max(1, cellH + 0.4)}
                                        fill={spectrogramHeatColor(norm01)}
                                        onClick={() => {
                                          setCursorTimeIdx(fIdx);
                                          setCursorOrder(ord);
                                        }}
                                        className="cursor-crosshair"
                                      >
                                        <title>
                                          {`t=${frame.tCenterMs.toFixed(1)}ms · H${ord} (${spectrogram.frequenciesHz[oIdx]}Hz) · ${(frame.magnitudesPct[oIdx] ?? 0).toFixed(2)}% (${(frame.magnitudesRms[oIdx] ?? 0).toFixed(2)} ${spectrogram.unit}, ${(frame.magnitudesDb[oIdx] ?? DB_FLOOR).toFixed(1)} dBc)`}
                                        </title>
                                      </rect>
                                    );
                                  })
                                )}

                                {/* Auto-Detected Transient Harmonic Event Marker */}
                                {spectrogram.transientEvent &&
                                  (() => {
                                    const tEvt = spectrogram.transientEvent;
                                    const evtOIdx = orders.indexOf(tEvt.order);
                                    if (evtOIdx < 0) return null;
                                    const ex = padL + (tEvt.frameIndex + 0.5) * cellW;
                                    const ey = orderToRowY(evtOIdx) + cellH * 0.5;
                                    return (
                                      <g data-testid="spectrogram-transient-marker">
                                        <circle
                                          cx={ex}
                                          cy={ey}
                                          r={7.5}
                                          fill="none"
                                          stroke="#FACC15"
                                          strokeWidth={1.6}
                                          strokeDasharray="2 2"
                                        />
                                      </g>
                                    );
                                  })()}

                                {/* Secondary Reference Cursor C2 (T2 × F2) */}
                                {enableDeltaCursor &&
                                  c2 &&
                                  (() => {
                                    const c2FreqIdx = Math.max(0, orders.indexOf(c2.order2));
                                    const c2X = padL + (c2.timeFrameIndex2 + 0.5) * cellW;
                                    const c2Y = orderToRowY(c2FreqIdx) + cellH * 0.5;
                                    return (
                                      <g data-testid="spectrogram-c2-crosshair">
                                        <line
                                          x1={c2X}
                                          y1={padT}
                                          x2={c2X}
                                          y2={padT + plotH}
                                          stroke="#F59E0B"
                                          strokeWidth={1.4}
                                          strokeDasharray="3 3"
                                        />
                                        <line
                                          x1={padL}
                                          y1={c2Y}
                                          x2={padL + plotW}
                                          y2={c2Y}
                                          stroke="#F59E0B"
                                          strokeWidth={1.4}
                                          strokeDasharray="3 3"
                                        />
                                        <circle
                                          cx={c2X}
                                          cy={c2Y}
                                          r={4.5}
                                          fill="#F59E0B"
                                          stroke="#0B1120"
                                          strokeWidth={1.5}
                                        />
                                        <text
                                          x={Math.min(padL + plotW - 72, c2X + 6)}
                                          y={Math.min(padT + plotH - 6, c2Y + 12)}
                                          fill="#FBBF24"
                                          fontSize={9.5}
                                          fontWeight={700}
                                          fontFamily="IBM Plex Mono, monospace"
                                        >
                                          C2 ({c2.t2Ms.toFixed(0)}ms, H{c2.order2})
                                        </text>
                                      </g>
                                    );
                                  })()}

                                {/* Primary Interactive Time Cursor T1 (Vertical Line) */}
                                <line
                                  data-testid="spectrogram-time-cursor-line"
                                  x1={c1X}
                                  y1={padT}
                                  x2={c1X}
                                  y2={padT + plotH}
                                  stroke="#38BDF8"
                                  strokeWidth={2}
                                />

                                {/* Primary Interactive Frequency Cursor F1 (Horizontal Line) */}
                                <line
                                  data-testid="spectrogram-freq-cursor-line"
                                  x1={padL}
                                  y1={c1Y}
                                  x2={padL + plotW}
                                  y2={c1Y}
                                  stroke="#F43F5E"
                                  strokeWidth={2}
                                />

                                {/* Primary Cursor Intersection Crosshair Beacon C1 */}
                                <g data-testid="spectrogram-cursor-crosshair">
                                  <circle
                                    cx={c1X}
                                    cy={c1Y}
                                    r={6}
                                    fill="none"
                                    stroke="#FFFFFF"
                                    strokeWidth={2}
                                  />
                                  <circle cx={c1X} cy={c1Y} r={3} fill="#38BDF8" />
                                  <rect
                                    x={Math.min(padL + plotW - 195, Math.max(padL + 4, c1X + 8))}
                                    y={Math.max(padT + 2, c1Y - 18)}
                                    width={188}
                                    height={16}
                                    rx={3}
                                    fill="rgba(15, 23, 42, 0.9)"
                                    stroke="#38BDF8"
                                    strokeWidth={1}
                                  />
                                  <text
                                    x={Math.min(padL + plotW - 189, Math.max(padL + 10, c1X + 14))}
                                    y={Math.max(padT + 13, c1Y - 7)}
                                    fill="#F8FAFC"
                                    fontSize={9.5}
                                    fontWeight={700}
                                    fontFamily="IBM Plex Mono, monospace"
                                  >
                                    C1: {cursorMeasurement.tMs.toFixed(1)}ms · H{cursorMeasurement.order} · {cursorMeasurement.magnitudePct.toFixed(2)}%
                                  </text>
                                </g>

                                {/* Y-Axis Harmonic Order & Frequency Labels */}
                                {orders.map((ord, oIdx) => {
                                  const step = Math.max(1, Math.floor(nO / 7));
                                  const isF1 = oIdx === c1FreqIdx;
                                  if (oIdx % step !== 0 && !isF1 && oIdx !== nO - 1) return null;
                                  const y = orderToRowY(oIdx) + cellH * 0.5;
                                  return (
                                    <text
                                      key={`hm-ylab-${ord}`}
                                      x={padL - 6}
                                      y={y + 3}
                                      textAnchor="end"
                                      fill={isF1 ? '#F43F5E' : '#94A3B8'}
                                      fontSize={isF1 ? 10 : 9}
                                      fontWeight={isF1 ? 700 : 400}
                                      fontFamily="IBM Plex Mono, monospace"
                                    >
                                      H{ord} ({spectrogram.frequenciesHz[oIdx]}Hz)
                                    </text>
                                  );
                                })}

                                {/* X-Axis Time Frame Labels */}
                                {frames.map((frame, fIdx) => {
                                  const step = Math.max(1, Math.floor(nF / 8));
                                  const isT1 = fIdx === c1FrameIdx;
                                  if (fIdx % step !== 0 && !isT1 && fIdx !== nF - 1) return null;
                                  const x = padL + (fIdx + 0.5) * cellW;
                                  return (
                                    <text
                                      key={`hm-xlab-${fIdx}`}
                                      x={x}
                                      y={padT + plotH + 14}
                                      textAnchor="middle"
                                      fill={isT1 ? '#38BDF8' : '#94A3B8'}
                                      fontSize={isT1 ? 10 : 9}
                                      fontWeight={isT1 ? 700 : 400}
                                      fontFamily="IBM Plex Mono, monospace"
                                    >
                                      {frame.tCenterMs.toFixed(0)}ms
                                    </text>
                                  );
                                })}

                                <text
                                  x={padL + plotW / 2}
                                  y={svgH - 4}
                                  textAnchor="middle"
                                  fill="#64748B"
                                  fontSize={9.5}
                                  fontFamily="IBM Plex Mono, monospace"
                                >
                                  STFT Window Center Time (ms) — Click any time-frequency cell to snap T1 &amp; F1 cursors
                                </text>
                              </svg>
                            );
                          })()}
                        </div>

                        {/* Synchronized Cursor Cross-Section Sub-Plots: |X(F1, t)| vs Time & |X(f, T1)| Spectrum Slice */}
                        <div
                          data-testid="power-spectrogram-cursor-profiles"
                          className="grid grid-cols-1 lg:grid-cols-2 gap-2.5"
                        >
                          {/* Left Cross-Section: Frequency Cursor F1 Magnitude & Frame THD Over Time */}
                          <div className="rounded-md border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-2">
                            <div className="flex items-center justify-between gap-2 mb-1 text-[11px] font-mono tabular-nums">
                              <span className="font-sans font-semibold text-[var(--fs-text-1)] flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full bg-[#F43F5E] inline-block" />
                                <span>
                                  Freq Cursor F1 Cross-Section: H{cursorMeasurement.order} ({cursorMeasurement.freqLabel}) vs. Time
                                </span>
                              </span>
                              <span className="text-[10.5px] text-[var(--fs-text-3)]">
                                Peak {cursorMeasurement.freqTemporalStats.peakPct.toFixed(2)}% · Crest{' '}
                                {cursorMeasurement.freqTemporalStats.transientCrestFactor.toFixed(2)}×
                              </span>
                            </div>
                            {(() => {
                              const pts = cursorMeasurement.timeProfileAtFreq;
                              const w = 420;
                              const h = 112;
                              const pL = 38;
                              const pR = 14;
                              const pT = 12;
                              const pB = 22;
                              const pw = w - pL - pR;
                              const ph = h - pT - pB;
                              const n = Math.max(1, pts.length);
                              const getVal = (p: (typeof pts)[number]) =>
                                spectrumUnit === 'db'
                                  ? Math.max(0, p.magnitudeDb - DB_FLOOR)
                                  : spectrumUnit === 'rms'
                                    ? p.magnitudeRms
                                    : p.magnitudePct;
                              const maxV = Math.max(1e-6, ...pts.map(getVal));
                              const maxThd = Math.max(1e-6, ...pts.map((p) => p.frameThdPct));

                              const poly = pts
                                .map((p, idx) => {
                                  const x = pL + (n > 1 ? (idx / (n - 1)) * pw : pw / 2);
                                  const y = pT + ph - (getVal(p) / maxV) * ph;
                                  return `${x.toFixed(1)},${y.toFixed(1)}`;
                                })
                                .join(' ');

                              const thdPoly = pts
                                .map((p, idx) => {
                                  const x = pL + (n > 1 ? (idx / (n - 1)) * pw : pw / 2);
                                  const y = pT + ph - (p.frameThdPct / maxThd) * ph;
                                  return `${x.toFixed(1)},${y.toFixed(1)}`;
                                })
                                .join(' ');

                              const t1X =
                                pL +
                                (n > 1
                                  ? (cursorMeasurement.timeFrameIndex / (n - 1)) * pw
                                  : pw / 2);
                              const activePt = pts[cursorMeasurement.timeFrameIndex] ?? pts[0];
                              const t1Y = activePt
                                ? pT + ph - (getVal(activePt) / maxV) * ph
                                : pT + ph;

                              return (
                                <svg
                                  data-testid="power-spectrogram-time-profile-svg"
                                  viewBox={`0 0 ${w} ${h}`}
                                  className="w-full h-[108px] select-none"
                                >
                                  <line
                                    x1={pL}
                                    y1={pT + ph}
                                    x2={pL + pw}
                                    y2={pT + ph}
                                    stroke="var(--fs-border-strong)"
                                    strokeWidth={1}
                                  />
                                  <polyline
                                    points={thdPoly}
                                    fill="none"
                                    stroke="#38BDF8"
                                    strokeOpacity={0.45}
                                    strokeWidth={1.3}
                                    strokeDasharray="3 2"
                                  />
                                  <polyline
                                    points={poly}
                                    fill="none"
                                    stroke="#F43F5E"
                                    strokeWidth={2}
                                  />
                                  {enableDeltaCursor && cursorMeasurement.deltaReadout && (
                                    <line
                                      x1={
                                        pL +
                                        (n > 1
                                          ? (cursorMeasurement.deltaReadout.timeFrameIndex2 /
                                              (n - 1)) *
                                            pw
                                          : pw / 2)
                                      }
                                      y1={pT}
                                      x2={
                                        pL +
                                        (n > 1
                                          ? (cursorMeasurement.deltaReadout.timeFrameIndex2 /
                                              (n - 1)) *
                                            pw
                                          : pw / 2)
                                      }
                                      y2={pT + ph}
                                      stroke="#F59E0B"
                                      strokeWidth={1.4}
                                      strokeDasharray="3 2"
                                    />
                                  )}
                                  <line
                                    x1={t1X}
                                    y1={pT}
                                    x2={t1X}
                                    y2={pT + ph}
                                    stroke="#38BDF8"
                                    strokeWidth={1.6}
                                  />
                                  <circle
                                    cx={t1X}
                                    cy={t1Y}
                                    r={4}
                                    fill="#F43F5E"
                                    stroke="var(--fs-surface)"
                                    strokeWidth={1.5}
                                  />
                                  {pts.map((p, idx) => (
                                    <rect
                                      key={`tp-hit-${p.frameIndex}`}
                                      x={pL + (idx / n) * pw}
                                      y={pT}
                                      width={pw / n + 1}
                                      height={ph}
                                      fill="transparent"
                                      onClick={() => setCursorTimeIdx(idx)}
                                      className="cursor-pointer"
                                    />
                                  ))}
                                  <text
                                    x={pL - 4}
                                    y={pT + 8}
                                    textAnchor="end"
                                    fill="var(--fs-text-3)"
                                    fontSize={8.5}
                                    fontFamily="IBM Plex Mono, monospace"
                                  >
                                    {spectrumUnit === 'pct'
                                      ? `${maxV.toFixed(1)}%`
                                      : spectrumUnit === 'db'
                                        ? `${(maxV + DB_FLOOR).toFixed(0)}dB`
                                        : `${maxV.toFixed(1)}`}
                                  </text>
                                  <text
                                    x={pL + pw / 2}
                                    y={h - 4}
                                    textAnchor="middle"
                                    fill="var(--fs-text-3)"
                                    fontSize={9}
                                    fontFamily="IBM Plex Mono, monospace"
                                  >
                                    Time (0–{spectrogram.totalDurationMs.toFixed(0)} ms) · Solid: H{cursorMeasurement.order} · Dashed: Frame THD(t)
                                  </text>
                                </svg>
                              );
                            })()}
                          </div>

                          {/* Right Cross-Section: Instantaneous Spectrum Slice at Time Cursor T1 */}
                          <div className="rounded-md border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-2">
                            <div className="flex items-center justify-between gap-2 mb-1 text-[11px] font-mono tabular-nums">
                              <span className="font-sans font-semibold text-[var(--fs-text-1)] flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full bg-[#38BDF8] inline-block" />
                                <span>
                                  Time Cursor T1 Spectrum Slice @ t = {cursorMeasurement.tMs.toFixed(1)} ms
                                </span>
                              </span>
                              <span className="text-[10.5px] text-[var(--fs-text-3)]">
                                Frame THD = {cursorMeasurement.frameThdPct.toFixed(2)}%
                              </span>
                            </div>
                            {(() => {
                              const slice = cursorMeasurement.spectrumSliceAtTime;
                              const w = 420;
                              const h = 112;
                              const pL = 38;
                              const pR = 14;
                              const pT = 12;
                              const pB = 22;
                              const pw = w - pL - pR;
                              const ph = h - pT - pB;
                              const n = Math.max(1, slice.length);
                              const barStep = pw / n;
                              const getVal = (p: (typeof slice)[number]) =>
                                spectrumUnit === 'db'
                                  ? Math.max(0, p.magnitudeDb - DB_FLOOR)
                                  : spectrumUnit === 'rms'
                                    ? p.magnitudeRms
                                    : p.magnitudePct;
                              const maxV = Math.max(1e-6, ...slice.map(getVal));

                              return (
                                <svg
                                  data-testid="power-spectrogram-freq-slice-svg"
                                  viewBox={`0 0 ${w} ${h}`}
                                  className="w-full h-[108px] select-none"
                                >
                                  <line
                                    x1={pL}
                                    y1={pT + ph}
                                    x2={pL + pw}
                                    y2={pT + ph}
                                    stroke="var(--fs-border-strong)"
                                    strokeWidth={1}
                                  />
                                  {slice.map((bin, idx) => {
                                    const bh = (getVal(bin) / maxV) * ph;
                                    const bx = pL + idx * barStep + 1;
                                    const by = pT + ph - bh;
                                    const isF1 = bin.order === cursorMeasurement.order;
                                    return (
                                      <g
                                        key={`slice-bin-${bin.order}`}
                                        onClick={() => setCursorOrder(bin.order)}
                                        className="cursor-pointer"
                                      >
                                        <rect
                                          x={bx}
                                          y={by}
                                          width={Math.max(2, barStep - 2)}
                                          height={Math.max(1, bh)}
                                          rx={1}
                                          fill={isF1 ? '#F43F5E' : '#38BDF8'}
                                          fillOpacity={isF1 ? 1 : 0.78}
                                        />
                                      </g>
                                    );
                                  })}
                                  <text
                                    x={pL - 4}
                                    y={pT + 8}
                                    textAnchor="end"
                                    fill="var(--fs-text-3)"
                                    fontSize={8.5}
                                    fontFamily="IBM Plex Mono, monospace"
                                  >
                                    {spectrumUnit === 'pct'
                                      ? `${maxV.toFixed(1)}%`
                                      : spectrumUnit === 'db'
                                        ? `${(maxV + DB_FLOOR).toFixed(0)}dB`
                                        : `${maxV.toFixed(1)}`}
                                  </text>
                                  <text
                                    x={pL + pw / 2}
                                    y={h - 4}
                                    textAnchor="middle"
                                    fill="var(--fs-text-3)"
                                    fontSize={9}
                                    fontFamily="IBM Plex Mono, monospace"
                                  >
                                    Harmonic Spectrum |X(f, T1)| — Click any bar to move Frequency Cursor F1
                                  </text>
                                </svg>
                              );
                            })()}
                          </div>
                        </div>
                      </div>
                    ) : chartView === 'spectrum' ? (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={chartSpectrumData}
                          margin={{
                            top:
                              showFundamentalHarmonics || highlightMultiplesMode !== 'off'
                                ? 46
                                : showPeakMarkers
                                  ? 34
                                  : 12,
                            right: 28,
                            left: 10,
                            bottom: 22,
                          }}
                          onClick={(state) => {
                            const activeFrequencyHz = Number(state?.activeLabel);
                            const ord = Math.round(activeFrequencyHz / Math.max(1, report.fftSettings.f1Hz));
                            if (Number.isFinite(ord) && ord >= 1) {
                              if (showFftHarmonicCursors) {
                                const snapped = snapToNearestIntegerHarmonic(chartSpectrumData, {
                                  targetOrder: ord,
                                  fundamentalHz: report.fftSettings.f1Hz,
                                  snapFilter: fftCursorSnapFilter,
                                });
                                const targetOrd = snapped ? snapped.order : ord;
                                if (activeClickTargetCursor === 'c1') {
                                  setFftCursor1Order(targetOrd);
                                } else {
                                  setEnableFftCursor2(true);
                                  setFftCursor2Order(targetOrd);
                                }
                              }
                              setSelectedOrder((prev) => (prev === ord ? null : ord));
                            }
                          }}
                        >
                          <CartesianGrid stroke="var(--fs-grid-stroke)" strokeDasharray="3 3" vertical={false} />
                          <XAxis
                            type="number"
                            dataKey="freqHz"
                            domain={[0, 'dataMax']}
                            tickFormatter={(frequencyHz: number) => formatFrequencyCompact(frequencyHz)}
                            stroke="#64748B"
                            tick={{ fontSize: 10, fontFamily: 'IBM Plex Mono, monospace', fill: 'var(--fs-text-3)' }}
                            tickCount={8}
                            minTickGap={30}
                            label={{
                              value: 'Frequency (Hz)',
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
                            labelFormatter={(frequency, payload) => {
                              const firstPayload = Array.isArray(payload) ? payload[0] : undefined;
                              const point = firstPayload && typeof firstPayload === 'object' && 'payload' in firstPayload
                                ? (firstPayload as { payload?: { order?: number; freqHz?: number } }).payload
                                : undefined;
                              const frequencyHz = Number(point?.freqHz ?? frequency ?? 0);
                              const h = Number(point?.order ?? Math.round(frequencyHz / Math.max(1, report.fftSettings.f1Hz)));
                              const peakTag =
                                primaryPeak?.order === h
                                  ? ' · 1° PRIMARY PEAK'
                                  : secondaryPeak?.order === h
                                    ? ' · 2° SECONDARY PEAK'
                                    : '';
                              const multipleTag =
                                highlightMultiplesMode !== 'off' && highlightedOrderSet.has(h)
                                  ? ` · [${h}×f1 HIGHLIGHTED MULTIPLE]`
                                  : '';
                              const phBin = peakHoldSummary.byOrder[h];
                              const phTag =
                                showPeakHold && phBin
                                  ? ` · Peak Hold Max: ${
                                      spectrumUnit === 'pct'
                                        ? `${phBin.maxPct.toFixed(2)}%`
                                        : spectrumUnit === 'db'
                                          ? `${phBin.maxDb.toFixed(1)} dBc`
                                          : `${phBin.maxRms.toFixed(2)} ${peakHoldSummary.unit}`
                                    } (+${phBin.deltaDb.toFixed(1)} dB @ ${phBin.peakTimeMs.toFixed(1)} ms)`
                                  : '';
                              return `Harmonic H${h} · ${formatFrequencyCompact(frequencyHz)}${peakTag}${multipleTag}${phTag}`;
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
                          {isPv && spectrumUnit === 'pct' && excludeFundamental && (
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
                            >
                              {chartSpectrumData.map((entry) => {
                                const isMultiple =
                                  highlightMultiplesMode !== 'off' &&
                                  highlightedOrderSet.has(entry.order);
                                const isPinned = selectedOrder === entry.order;
                                return (
                                  <Cell
                                    key={`cell-vinv-${entry.order}`}
                                    fill={isMultiple ? '#EC4899' : '#F59E0B'}
                                    fillOpacity={
                                      highlightMultiplesMode === 'off' ||
                                      isMultiple ||
                                      isPinned ||
                                      entry.order === 1
                                        ? 1
                                        : 0.36
                                    }
                                    stroke={isMultiple || isPinned ? '#BE185D' : undefined}
                                    strokeWidth={isMultiple || isPinned ? 1.25 : 0}
                                  />
                                );
                              })}
                            </Bar>
                          )}
                          {(traceTarget === 'vOut' || traceTarget === 'compare') && (
                            <Bar
                              dataKey={getDataKey('vOut')}
                              name={getDataKey('vOut')}
                              fill="#0EA5E9"
                              radius={[2, 2, 0, 0]}
                              isAnimationActive={false}
                            >
                              {chartSpectrumData.map((entry) => {
                                const isMultiple =
                                  highlightMultiplesMode !== 'off' &&
                                  highlightedOrderSet.has(entry.order);
                                const isPinned = selectedOrder === entry.order;
                                return (
                                  <Cell
                                    key={`cell-vout-${entry.order}`}
                                    fill={isMultiple ? '#EC4899' : '#0EA5E9'}
                                    fillOpacity={
                                      highlightMultiplesMode === 'off' ||
                                      isMultiple ||
                                      isPinned ||
                                      entry.order === 1
                                        ? 1
                                        : 0.36
                                    }
                                    stroke={isMultiple || isPinned ? '#BE185D' : undefined}
                                    strokeWidth={isMultiple || isPinned ? 1.25 : 0}
                                  />
                                );
                              })}
                            </Bar>
                          )}
                          {traceTarget === 'iLoad' && (
                            <Bar
                              dataKey={getDataKey('iLoad')}
                              name={getDataKey('iLoad')}
                              fill="#10B981"
                              radius={[2, 2, 0, 0]}
                              isAnimationActive={false}
                            >
                              {chartSpectrumData.map((entry) => {
                                const isMultiple =
                                  highlightMultiplesMode !== 'off' &&
                                  highlightedOrderSet.has(entry.order);
                                const isPinned = selectedOrder === entry.order;
                                return (
                                  <Cell
                                    key={`cell-iload-${entry.order}`}
                                    fill={isMultiple ? '#EC4899' : '#10B981'}
                                    fillOpacity={
                                      highlightMultiplesMode === 'off' ||
                                      isMultiple ||
                                      isPinned ||
                                      entry.order === 1
                                        ? 1
                                        : 0.36
                                    }
                                    stroke={isMultiple || isPinned ? '#BE185D' : undefined}
                                    strokeWidth={isMultiple || isPinned ? 1.25 : 0}
                                  />
                                );
                              })}
                            </Bar>
                          )}
                          {highlightMultiplesMode !== 'off' &&
                            highlightedMultiplesOnChart
                              .filter((hm) => hm.visibleOnChart)
                              .map((hm) => {
                                const isSelected = selectedOrder === hm.order;
                                const multipleColor = hm.exceedsLimit ? '#E11D48' : '#DB2777';
                                return (
                                  <React.Fragment key={`mult-${hm.order}`}>
                                    <ReferenceLine
                                      x={hm.freqHz}
                                      stroke={multipleColor}
                                      strokeWidth={isSelected ? 1.75 : 1.15}
                                      strokeOpacity={isSelected ? 0.92 : 0.48}
                                      strokeDasharray="3 3"
                                    />
                                    <ReferenceDot
                                      x={hm.freqHz}
                                      y={hm.chartY}
                                      r={isSelected ? 5.25 : 3.75}
                                      fill={multipleColor}
                                      stroke="var(--fs-surface)"
                                      strokeWidth={1.4}
                                      ifOverflow="extendDomain"
                                      label={{
                                        value: `${hm.multipleLabel} (${hm.freqLabel}) · ${hm.valueText}`,
                                        position: 'top',
                                        offset: hm.labelOffset,
                                        fill: multipleColor,
                                        fontSize: 9.25,
                                        fontWeight: 700,
                                        fontFamily: 'IBM Plex Mono, monospace',
                                      }}
                                    />
                                  </React.Fragment>
                                );
                              })}
                          {showPeakMarkers &&
                            detectedPeaks
                              .filter(
                                (peak) =>
                                  !(showFundamentalHarmonics && peak.order <= 4) &&
                                  !(
                                    highlightMultiplesMode !== 'off' &&
                                    highlightedOrderSet.has(peak.order)
                                  )
                              )
                              .map((peak) => {
                                const isSelected = selectedOrder === peak.order;
                                const isPrimary = peak.tier === 'primary';
                                const isSecondary = peak.tier === 'secondary';
                                const markerColor = isPrimary
                                  ? '#EF4444'
                                  : isSecondary
                                    ? '#EA580C'
                                    : peak.channel === 'vInv'
                                      ? '#D97706'
                                      : peak.channel === 'iLoad'
                                        ? '#059669'
                                        : '#0284C7';
                                const dotLabel = isPrimary
                                  ? `1° ${peak.freqLabel} · ${peak.valueText}`
                                  : isSecondary
                                    ? `2° ${peak.freqLabel} · ${peak.valueText}`
                                    : `H${peak.order} · ${peak.freqLabel}`;
                                return (
                                  <React.Fragment key={`peak-${peak.order}`}>
                                    <ReferenceLine
                                      x={peak.freqHz}
                                      stroke={markerColor}
                                      strokeWidth={isPrimary || isSecondary ? 1.5 : 1}
                                      strokeOpacity={
                                        isSelected ? 0.9 : isPrimary || isSecondary ? 0.55 : 0.32
                                      }
                                      strokeDasharray={isPrimary ? '4 2' : '2 3'}
                                    />
                                    <ReferenceDot
                                      x={peak.freqHz}
                                      y={peak.chartY}
                                      r={
                                        isSelected
                                          ? 5.5
                                          : isPrimary
                                            ? 4.75
                                            : isSecondary
                                              ? 4.25
                                              : 3.5
                                      }
                                      fill={markerColor}
                                      stroke="var(--fs-surface)"
                                      strokeWidth={1.5}
                                      ifOverflow="extendDomain"
                                      label={{
                                        value: dotLabel,
                                        position: 'top',
                                        offset: peak.labelOffset,
                                        dx: peak.isEdgeLeft ? 16 : 0,
                                        fill: markerColor,
                                        fontSize: isPrimary || isSecondary ? 10 : 9.25,
                                        fontWeight: isPrimary || isSecondary ? 700 : 600,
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
                                const isPrimary =
                                  showPeakMarkers && primaryPeak?.order === hm.order;
                                const isSecondary =
                                  showPeakMarkers && secondaryPeak?.order === hm.order;
                                const harmonicColor = isPrimary
                                  ? '#EF4444'
                                  : isSecondary
                                    ? '#EA580C'
                                    : hm.order === 1
                                      ? '#6D28D9'
                                      : '#7C3AED';
                                const tierSuffix = isPrimary
                                  ? ' [1°]'
                                  : isSecondary
                                    ? ' [2°]'
                                    : '';
                                return (
                                  <React.Fragment key={`harm-${hm.order}`}>
                                    <ReferenceLine
                                      x={hm.freqHz}
                                      stroke={harmonicColor}
                                      strokeOpacity={isSelected ? 0.9 : 0.55}
                                      strokeDasharray="3 2"
                                    />
                                    <ReferenceDot
                                      x={hm.freqHz}
                                      y={hm.chartY}
                                      r={isSelected ? 5.5 : isPrimary || isSecondary ? 4.75 : 4.25}
                                      fill={harmonicColor}
                                      stroke="var(--fs-surface)"
                                      strokeWidth={1.5}
                                      ifOverflow="extendDomain"
                                      label={{
                                        value: `${hm.harmonicLabel}${tierSuffix} · ${hm.freqLabel}`,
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
                          {activeAveragingMode !== 'off' &&
                            showUnaveragedOverlay &&
                            chartSpectrumData
                              .filter((pt) => pt.order >= 2 && pt.order <= 35)
                              .map((pt) => {
                                const unavgY =
                                  traceTarget === 'vInv'
                                    ? spectrumUnit === 'pct'
                                      ? pt.unavgVInvPct
                                      : spectrumUnit === 'db'
                                        ? pt.unavgVInvDb
                                        : pt.unavgVInvRms
                                    : traceTarget === 'iLoad'
                                      ? spectrumUnit === 'pct'
                                        ? pt.unavgILoadPct
                                        : spectrumUnit === 'db'
                                          ? pt.unavgILoadDb
                                          : pt.unavgILoadRms
                                      : spectrumUnit === 'pct'
                                        ? pt.unavgVOutPct
                                        : spectrumUnit === 'db'
                                          ? pt.unavgVOutDb
                                          : pt.unavgVOutRms;
                                return (
                                  <ReferenceDot
                                    key={`unavg-ref-${pt.order}`}
                                    x={pt.freqHz}
                                    y={unavgY}
                                    r={2.4}
                                    fill="none"
                                    stroke="#94A3B8"
                                    strokeWidth={1.3}
                                    strokeDasharray="1 1"
                                    ifOverflow="extendDomain"
                                  />
                                );
                              })}
                          {showPeakHold &&
                            chartSpectrumData.map((pt) => {
                              const peakY =
                                traceTarget === 'vInv'
                                  ? spectrumUnit === 'pct'
                                    ? pt.peakHoldVInvPct
                                    : spectrumUnit === 'db'
                                      ? pt.peakHoldVInvDb
                                      : pt.peakHoldVInvRms
                                  : traceTarget === 'iLoad'
                                    ? spectrumUnit === 'pct'
                                      ? pt.peakHoldILoadPct
                                      : spectrumUnit === 'db'
                                        ? pt.peakHoldILoadDb
                                        : pt.peakHoldILoadRms
                                    : traceTarget === 'compare'
                                      ? spectrumUnit === 'pct'
                                        ? Math.max(pt.peakHoldVInvPct, pt.peakHoldVOutPct)
                                        : spectrumUnit === 'db'
                                          ? Math.max(pt.peakHoldVInvDb, pt.peakHoldVOutDb)
                                          : Math.max(pt.peakHoldVInvRms, pt.peakHoldVOutRms)
                                      : spectrumUnit === 'pct'
                                        ? pt.peakHoldVOutPct
                                        : spectrumUnit === 'db'
                                          ? pt.peakHoldVOutDb
                                          : pt.peakHoldVOutRms;
                              const isDominantTransient =
                                peakHoldSummary.dominantTransientBin?.order === pt.order;
                              return (
                                <ReferenceDot
                                  key={`peak-hold-dot-${pt.order}`}
                                  x={pt.freqHz}
                                  y={peakY}
                                  r={isDominantTransient ? 3.8 : 2.8}
                                  fill={isDominantTransient ? '#F59E0B' : '#FBBF24'}
                                  stroke="#0F172A"
                                  strokeWidth={1.1}
                                  ifOverflow="extendDomain"
                                />
                              );
                            })}
                          {showFftHarmonicCursors && fftCursorMeasurement.cursor1 && (
                            <React.Fragment key="fft-cursor-c1">
                              <ReferenceLine
                                x={fftCursorMeasurement.cursor1.freqHz}
                                stroke="#38BDF8"
                                strokeWidth={2}
                                strokeDasharray="5 2"
                              />
                              <ReferenceDot
                                x={fftCursorMeasurement.cursor1.freqHz}
                                y={getCursorChartY(fftCursorMeasurement.cursor1)}
                                r={5.75}
                                fill="#0284C7"
                                stroke="#E0F2FE"
                                strokeWidth={1.75}
                                ifOverflow="extendDomain"
                                label={{
                                  value: `C1: H${fftCursorMeasurement.cursor1.order} (${fftCursorMeasurement.cursor1.freqHz.toFixed(0)} Hz) · ${formatCursorMagText(fftCursorMeasurement.cursor1)}`,
                                  position: 'top',
                                  offset: 22,
                                  fill: '#38BDF8',
                                  fontSize: 9.75,
                                  fontWeight: 700,
                                  fontFamily: 'IBM Plex Mono, monospace',
                                }}
                              />
                            </React.Fragment>
                          )}
                          {showFftHarmonicCursors &&
                            enableFftCursor2 &&
                            fftCursorMeasurement.cursor2 &&
                            fftCursorMeasurement.delta && (
                              <React.Fragment key="fft-cursor-c2">
                                <ReferenceLine
                                  x={fftCursorMeasurement.cursor2.freqHz}
                                  stroke="#C084FC"
                                  strokeWidth={2}
                                  strokeDasharray="5 2"
                                />
                                <ReferenceDot
                                  x={fftCursorMeasurement.cursor2.freqHz}
                                  y={getCursorChartY(fftCursorMeasurement.cursor2)}
                                  r={5.75}
                                  fill="#9333EA"
                                  stroke="#F3E8FF"
                                  strokeWidth={1.75}
                                  ifOverflow="extendDomain"
                                  label={{
                                    value: `C2: H${fftCursorMeasurement.cursor2.order} (${fftCursorMeasurement.cursor2.freqHz.toFixed(0)} Hz) · Δ=${fftCursorMeasurement.delta.deltaDb >= 0 ? '+' : ''}${fftCursorMeasurement.delta.deltaDb.toFixed(1)}dB`,
                                    position: 'top',
                                    offset:
                                      Math.abs(
                                        fftCursorMeasurement.cursor2.order -
                                          (fftCursorMeasurement.cursor1?.order ?? -10)
                                      ) <= 3
                                        ? 36
                                        : 22,
                                    fill: '#C084FC',
                                    fontSize: 9.75,
                                    fontWeight: 700,
                                    fontFamily: 'IBM Plex Mono, monospace',
                                  }}
                                />
                              </React.Fragment>
                            )}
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

                  {/* Signal Averaging (RMS / Vector / EMA / Peak-Hold) Telemetry & Noise Smoothing Strip */}
                  {chartView === 'spectrum' && activeAveragingMode !== 'off' && (
                    <div
                      data-testid="power-signal-averaging-bar"
                      className={showAdvancedAnalysis ? 'px-3.5 py-2 border-t border-[var(--fs-border)] bg-[var(--fs-surface-alt)] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums' : 'hidden'}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          data-testid="power-signal-averaging-mode-badge"
                          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#06B6D4]/14 border border-[#06B6D4]/45 text-[#06B6D4] font-semibold whitespace-nowrap"
                        >
                          <Activity className="w-3 h-3 shrink-0" />
                          <span>
                            {activeAveragingMeta.label} · N = {activeAveragingCount} Samples
                          </span>
                        </span>

                        <span className="px-2 py-0.5 rounded bg-[var(--fs-surface)] border border-[var(--fs-border)] text-[10.5px] text-[var(--fs-text-2)] whitespace-nowrap">
                          {activeAveragingMeta.formula}
                        </span>

                        <div className="inline-flex items-center gap-1">
                          <span className="font-sans text-[10.5px] text-[var(--fs-text-3)]">
                            Samples:
                          </span>
                          {FFT_SIGNAL_AVERAGING_SAMPLE_PRESETS.filter((n) => n >= 2).map((n) => (
                            <button
                              key={`avg-pill-${n}`}
                              type="button"
                              data-testid={`power-averaging-sample-pill-${n}`}
                              onClick={() =>
                                setFftSettings((s) => ({
                                  ...s,
                                  averagingCount: n,
                                }))
                              }
                              className={`px-1.5 py-0.5 rounded border text-[10.5px] cursor-pointer transition-colors ${
                                activeAveragingCount === n
                                  ? 'bg-[#06B6D4]/18 border-[#06B6D4] text-[#06B6D4] font-bold'
                                  : 'bg-[var(--fs-surface)] border-[var(--fs-border)] text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                              }`}
                            >
                              {n}×
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <div
                          data-testid="power-signal-averaging-snr-gain"
                          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[var(--fs-surface)] border border-[var(--fs-border)] whitespace-nowrap"
                        >
                          <span className="font-sans text-[10.5px] text-[var(--fs-text-3)]">
                            SNR Gain:
                          </span>
                          <span className="font-bold text-[#06B6D4]">
                            +{averagingMetrics.snrGainDb.toFixed(2)} dB
                          </span>
                        </div>

                        <div
                          data-testid="power-signal-averaging-variance-reduction"
                          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[var(--fs-surface)] border border-[var(--fs-border)] whitespace-nowrap"
                        >
                          <span className="font-sans text-[10.5px] text-[var(--fs-text-3)]">
                            Noise Variance:
                          </span>
                          <span className="font-bold text-[var(--fs-ok-text)]">
                            −{averagingMetrics.varianceReductionPct.toFixed(1)}%
                          </span>
                        </div>

                        <div
                          data-testid="power-signal-averaging-noise-floor"
                          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[var(--fs-surface)] border border-[var(--fs-border)] whitespace-nowrap text-[10.5px]"
                        >
                          <span className="font-sans text-[var(--fs-text-3)]">Noise Floor:</span>
                          <span className="text-[var(--fs-text-2)]">
                            {averagingMetrics.noiseFloorBeforePct.toFixed(2)}% →{' '}
                            <strong className="text-[var(--fs-text-1)]">
                              {averagingMetrics.noiseFloorAfterPct.toFixed(2)}%
                            </strong>
                          </span>
                        </div>

                        <button
                          type="button"
                          data-testid="power-averaging-overlay-toggle"
                          aria-pressed={showUnaveragedOverlay}
                          onClick={() => setShowUnaveragedOverlay((v) => !v)}
                          title="Overlay single-shot unaveraged spectral markers (N=1) for visual noise smoothing comparison"
                          className={`px-2 py-0.5 rounded border text-[10.5px] font-sans font-medium cursor-pointer transition-colors whitespace-nowrap ${
                            showUnaveragedOverlay
                              ? 'bg-[#06B6D4]/14 border-[#06B6D4]/55 text-[#06B6D4]'
                              : 'bg-[var(--fs-surface)] border-[var(--fs-border)] text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                          }`}
                        >
                          {showUnaveragedOverlay ? '1-Frame Ref: On' : '1-Frame Ref: Off'}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Peak Hold Maximum Envelope Telemetry & Per-Bin Strip (Full Simulation Run Duration) */}
                  {chartView === 'spectrum' && showPeakHold && peakHoldSummary.bins.length > 0 && (
                    <div
                      data-testid="power-fft-peak-hold-bar"
                      className={showAdvancedAnalysis ? 'px-3.5 py-2 border-t border-[var(--fs-border)] bg-[var(--fs-surface-alt)] space-y-1.5 text-[11px] font-mono tabular-nums' : 'hidden'}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            data-testid="power-fft-peak-hold-badge"
                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#F59E0B]/15 border border-[#F59E0B]/50 text-[#FBBF24] font-semibold whitespace-nowrap"
                          >
                            <Activity className="w-3 h-3 shrink-0" />
                            <span>
                              Peak Hold Max Envelope · 0–{peakHoldSummary.runDurationMs.toFixed(0)} ms (
                              {peakHoldSummary.framesEvaluated} DFT frames)
                            </span>
                          </span>

                          <div
                            data-testid="power-fft-peak-hold-thd"
                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[var(--fs-surface)] border border-[var(--fs-border)] whitespace-nowrap"
                          >
                            <span className="font-sans text-[10.5px] text-[var(--fs-text-3)]">
                              Peak-Hold THD:
                            </span>
                            <span className="font-bold text-[#FBBF24]">
                              {peakHoldSummary.peakHoldThdPct.toFixed(2)}%
                            </span>
                            <span className="text-[10.5px] text-[var(--fs-text-3)]">
                              (Current {peakHoldSummary.currentThdPct.toFixed(2)}% · +
                              {peakHoldSummary.thdOvershootPct.toFixed(2)}%)
                            </span>
                          </div>

                          {peakHoldSummary.dominantTransientBin && (
                            <div
                              data-testid="power-fft-peak-hold-max-transient"
                              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[var(--fs-surface)] border border-[#F59E0B]/40 whitespace-nowrap"
                            >
                              <span className="font-sans text-[10.5px] text-[#FBBF24] font-medium">
                                Max Excursion:
                              </span>
                              <span className="font-semibold text-[var(--fs-text-1)]">
                                H{peakHoldSummary.dominantTransientBin.order} (
                                {peakHoldSummary.dominantTransientBin.freqLabel})
                              </span>
                              <span className="text-[#FBBF24] font-bold">
                                Max {peakHoldSummary.dominantTransientBin.maxPct.toFixed(2)}% (
                                {peakHoldSummary.dominantTransientBin.maxRms.toFixed(2)}{' '}
                                {peakHoldSummary.unit})
                              </span>
                              <span className="text-[10.5px] text-[var(--fs-text-3)]">
                                vs Curr {peakHoldSummary.dominantTransientBin.currentPct.toFixed(2)}% (+
                                {peakHoldSummary.dominantTransientBin.deltaDb.toFixed(1)} dB @{' '}
                                {peakHoldSummary.dominantTransientBin.peakTimeMs.toFixed(1)} ms)
                              </span>
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            data-testid="power-fft-peak-hold-transient-toggle"
                            aria-pressed={peakHoldIncludeRunTransients}
                            onClick={() => setPeakHoldIncludeRunTransients((v) => !v)}
                            title="Include sliding-window STFT & startup transient overshoot across the full simulation run duration (0–tSim)"
                            className={`px-2 py-0.5 rounded border text-[10.5px] font-sans font-medium cursor-pointer transition-colors whitespace-nowrap ${
                              peakHoldIncludeRunTransients
                                ? 'bg-[#F59E0B]/15 border-[#F59E0B]/55 text-[#FBBF24]'
                                : 'bg-[var(--fs-surface)] border-[var(--fs-border)] text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                            }`}
                          >
                            {peakHoldIncludeRunTransients
                              ? 'Full Run (0–tSim): On'
                              : 'Steady Latch Only'}
                          </button>

                          <button
                            type="button"
                            data-testid="power-fft-peak-hold-clear-btn"
                            onClick={handleResetPeakHold}
                            title="Clear latched session peaks and reset Peak Hold to the current simulation run"
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[10.5px] font-sans font-medium text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] cursor-pointer transition-colors whitespace-nowrap"
                          >
                            <RefreshCw className="w-2.5 h-2.5 shrink-0" />
                            <span>Clear / Re-Latch</span>
                          </button>
                        </div>
                      </div>

                      {/* Per-Frequency-Bin Peak Hold Maximum Magnitude Readout Chips */}
                      <div
                        data-testid="power-fft-peak-hold-bins-strip"
                        className="flex items-center gap-1.5 overflow-x-auto pt-1 border-t border-[var(--fs-border)]"
                      >
                        <span className="font-sans font-semibold text-[10px] text-[var(--fs-text-3)] shrink-0">
                          Per-Bin Max (Peak Hold vs Current):
                        </span>
                        {chartSpectrumData.slice(0, 14).map((row) => {
                          const ph = peakHoldSummary.byOrder[row.order];
                          if (!ph) return null;
                          const isSelected = selectedOrder === row.order;
                          const maxText =
                            spectrumUnit === 'pct'
                              ? `${ph.maxPct.toFixed(ph.maxPct >= 10 ? 1 : 2)}%`
                              : spectrumUnit === 'db'
                                ? `${ph.maxDb.toFixed(1)}dB`
                                : `${ph.maxRms.toFixed(peakHoldSummary.unit === 'A' ? 2 : 1)}${peakHoldSummary.unit}`;
                          const currText =
                            spectrumUnit === 'pct'
                              ? `${ph.currentPct.toFixed(ph.currentPct >= 10 ? 1 : 2)}%`
                              : spectrumUnit === 'db'
                                ? `${ph.currentDb.toFixed(1)}dB`
                                : `${ph.currentRms.toFixed(peakHoldSummary.unit === 'A' ? 2 : 1)}${peakHoldSummary.unit}`;
                          return (
                            <button
                              key={`ph-chip-${row.order}`}
                              type="button"
                              data-testid={`power-fft-peak-hold-bin-chip-${row.order}`}
                              onClick={() => {
                                setSelectedOrder((prev) => (prev === row.order ? null : row.order));
                                if (showFftHarmonicCursors) {
                                  if (activeClickTargetCursor === 'c1') {
                                    setFftCursor1Order(row.order);
                                  } else {
                                    setEnableFftCursor2(true);
                                    setFftCursor2Order(row.order);
                                  }
                                }
                              }}
                              title={`Bin H${row.order} (${ph.freqLabel}) — Peak Hold Max: ${ph.maxPct.toFixed(2)}% (${ph.maxRms.toFixed(2)} ${peakHoldSummary.unit}, ${ph.maxDb.toFixed(1)} dBc) reached @ t = ${ph.peakTimeMs.toFixed(1)} ms · Current: ${ph.currentPct.toFixed(2)}% (+${ph.deltaDb.toFixed(1)} dB, ${ph.overshootRatio.toFixed(2)}×)`}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] shrink-0 cursor-pointer transition-colors ${
                                isSelected
                                  ? 'bg-[#F59E0B]/20 border-[#F59E0B] text-[#FBBF24] font-bold'
                                  : 'bg-[var(--fs-surface)] border-[var(--fs-border)] text-[var(--fs-text-2)] hover:border-[#F59E0B]/60 hover:text-[var(--fs-text-1)]'
                              }`}
                            >
                              <span className="font-bold text-[#FBBF24]">H{row.order}</span>
                              <span className="text-[var(--fs-text-3)]">({ph.freqLabel})</span>
                              <span className="font-semibold text-[var(--fs-text-1)]">
                                Max {maxText}
                              </span>
                              <span className="text-[var(--fs-text-3)]">[{currText}]</span>
                              {ph.deltaDb > 0.05 && (
                                <span className="text-[#F59E0B] font-semibold">
                                  +{ph.deltaDb.toFixed(1)}dB
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Highlighted Integer Multiples (k·f1) Distortion Level Strip */}
                  {chartView === 'spectrum' &&
                    highlightMultiplesMode !== 'off' &&
                    highlightedMultiplesOnChart.length > 0 && (
                      <div
                        data-testid="power-highlighted-multiples-bar"
                        className={showAdvancedAnalysis ? 'px-3.5 py-2 border-t border-[var(--fs-border)] bg-[var(--fs-surface-alt)] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums' : 'hidden'}
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10.5px] font-sans font-semibold text-[#EC4899] mr-1 whitespace-nowrap flex items-center gap-1">
                            <Layers className="w-3 h-3 text-[#EC4899] shrink-0" />
                            <span>
                              Highlighted Integer Multiples (k·f1 = k×{report.fftSettings.f1Hz} Hz)
                            </span>
                          </span>
                          {highlightedMultiplesOnChart.map((hm) => {
                            const isSelected = selectedOrder === hm.order;
                            return (
                              <button
                                key={`mult-chip-${hm.order}`}
                                type="button"
                                data-testid={`power-harmonic-multiple-chip-${hm.order}`}
                                onClick={() =>
                                  setSelectedOrder((prev) =>
                                    prev === hm.order ? null : hm.order
                                  )
                                }
                                title={`Integer Multiple ${hm.multipleLabel} (H${hm.order} · ${hm.freqLabel}) — Distortion Level: ${hm.magnitudePct.toFixed(2)}% (${hm.magnitudeRms.toFixed(2)} ${highlightedMultiplesSummary.unit}, ${hm.magnitudeDb.toFixed(1)} dBc) · Contributes ${hm.distortionSharePct.toFixed(1)}% of total harmonic distortion power`}
                                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[10.5px] transition-colors cursor-pointer whitespace-nowrap ${
                                  isSelected
                                    ? 'bg-[#EC4899]/18 border-[#EC4899] text-[#EC4899] font-semibold'
                                    : hm.exceedsLimit
                                      ? 'bg-[var(--fs-surface)] border-[#E11D48]/50 text-[var(--fs-text-1)] hover:border-[#E11D48]'
                                      : 'bg-[var(--fs-surface)] border-[var(--fs-border)] text-[var(--fs-text-2)] hover:border-[#EC4899]/60 hover:text-[var(--fs-text-1)]'
                                } ${hm.visibleOnChart ? '' : 'opacity-60'}`}
                              >
                                <span
                                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                    hm.exceedsLimit ? 'bg-[#E11D48]' : 'bg-[#EC4899]'
                                  }`}
                                />
                                <span className="font-semibold text-[#EC4899]">
                                  {hm.multipleLabel}
                                </span>
                                <span className="text-[var(--fs-text-3)]">({hm.freqLabel})</span>
                                <span className="font-semibold text-[var(--fs-text-1)]">
                                  {hm.valueText}
                                </span>
                                {hm.order >= 2 && hm.distortionSharePct >= 0.5 && (
                                  <span className="text-[10px] text-[var(--fs-text-3)]">
                                    [{hm.distortionSharePct.toFixed(0)}% THD]
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>

                        <div
                          data-testid="power-highlighted-multiples-thd"
                          className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded border border-[#EC4899]/40 bg-[var(--fs-surface)] whitespace-nowrap"
                        >
                          <span className="font-sans text-[10.5px] font-medium text-[var(--fs-text-3)]">
                            Multiples THD:
                          </span>
                          <span
                            data-testid="power-highlighted-multiples-thd-value"
                            className="font-bold text-[#EC4899]"
                          >
                            {highlightedMultiplesSummary.groupThdPct.toFixed(2)}%
                          </span>
                          <span className="text-[10px] text-[var(--fs-text-3)]">
                            ({highlightedMultiplesSummary.groupShareOfTotalThdPct.toFixed(1)}% of total THD ·{' '}
                            {highlightedMultiplesSummary.groupHarmonicRms.toFixed(2)}{' '}
                            {highlightedMultiplesSummary.unit}rms)
                          </span>
                        </div>
                      </div>
                    )}

                  {/* Fundamental & First 3 Harmonics (f1–4f1) Telemetry Strip */}
                  {chartView === 'spectrum' &&
                    showFundamentalHarmonics &&
                    fundamentalHarmonicMarkers.length > 0 && (
                      <div
                        data-testid="power-fundamental-harmonics-bar"
                        className={showAdvancedAnalysis ? 'px-3.5 py-2 border-t border-[var(--fs-border)] bg-[var(--fs-surface-alt)] flex flex-wrap items-center gap-1.5 text-[11px] font-mono tabular-nums' : 'hidden'}
                      >
                        <span className="text-[10.5px] font-sans font-semibold text-[var(--fs-text-3)] mr-1 whitespace-nowrap flex items-center gap-1">
                          <Layers className="w-3 h-3 text-[#7C3AED] shrink-0" />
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
                                  ? 'bg-[#7C3AED]/15 border-[#7C3AED]/60 text-[#7C3AED] font-semibold'
                                  : 'bg-[var(--fs-surface)] border-[var(--fs-border)] text-[var(--fs-text-2)] hover:border-[var(--fs-border-strong)] hover:text-[var(--fs-text-1)]'
                              } ${hm.visibleOnChart ? '' : 'opacity-60'}`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                  hm.order === 1 ? 'bg-[#6D28D9]' : 'bg-[#7C3AED]'
                                }`}
                              />
                              <span className="font-semibold text-[#7C3AED]">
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
                      className={showAdvancedAnalysis ? 'px-3.5 py-2 border-t border-[var(--fs-border)] bg-[var(--fs-surface-alt)] flex flex-wrap items-center gap-1.5 text-[11px] font-mono tabular-nums' : 'hidden'}
                    >
                      <span className="text-[10.5px] font-sans font-semibold text-[var(--fs-text-3)] mr-1 whitespace-nowrap flex items-center gap-1">
                        <Crosshair className="w-3 h-3 text-[#EF4444] shrink-0" />
                        <span>Detected Peaks</span>
                      </span>
                      {detectedPeaks.map((peak) => {
                        const isSelected = selectedOrder === peak.order;
                        const isPrimary = peak.tier === 'primary';
                        const isSecondary = peak.tier === 'secondary';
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
                                  : isSecondary
                                    ? 'bg-[#EA580C]'
                                    : peak.channel === 'vInv'
                                      ? 'bg-[#D97706]'
                                      : peak.channel === 'iLoad'
                                        ? 'bg-[#059669]'
                                        : 'bg-[#0284C7]'
                              }`}
                            />
                            <span
                              className={`font-semibold ${
                                isPrimary
                                  ? 'text-[#EF4444]'
                                  : isSecondary
                                    ? 'text-[#EA580C]'
                                    : 'text-[var(--fs-text-1)]'
                              }`}
                            >
                              {isPrimary ? '1° Primary' : isSecondary ? '2° Secondary' : `P${peak.rank}`}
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
                    className={showAdvancedAnalysis ? 'rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] overflow-hidden shrink-0' : 'hidden'}
                  >
                    <div className="px-3.5 py-2 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold tracking-tight text-[var(--fs-text-1)]">
                        Total Harmonic Distortion (THD) Summary
                      </span>
                      <span className="text-[10.5px] font-mono tabular-nums text-[var(--fs-text-3)]">
                        Peak-Est. THD = {peakThd.thdPct.toFixed(2)}% ({peakThd.peakCount} peaks) ·
                        Full THD-F = √(Σ H2..H{thdSummary.maxOrderEvaluated}²) / H1 × 100% · f1 ={' '}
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
                <section className={showAdvancedAnalysis ? 'rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] overflow-hidden shrink-0' : 'hidden'}>
                  <div className="px-3.5 py-2 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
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
                    <div className="max-h-56 overflow-x-auto overflow-y-auto">
                      <table className="w-full min-w-[700px] text-right border-collapse text-[11px] font-mono tabular-nums">
                        <thead className="sticky top-0 bg-[var(--fs-surface-alt)] text-[var(--fs-text-3)] border-b border-[var(--fs-border)]">
                          <tr>
                            <th className="px-3 py-1.5 text-left font-medium">Order</th>
                            <th className="px-3 py-1.5 font-medium">Freq (Hz)</th>
                            <th className="px-3 py-1.5 font-medium">Vinv (Vrms)</th>
                            <th className="px-3 py-1.5 font-medium">Vinv (%)</th>
                            <th className="px-3 py-1.5 font-medium">Vo (Vrms)</th>
                            <th className="px-3 py-1.5 font-medium">Vo (% Fund)</th>
                            <th
                              data-testid="power-table-col-peak-hold"
                              className="px-3 py-1.5 font-medium text-[#FBBF24]"
                            >
                              Peak Hold Max (Run)
                            </th>
                            <th className="px-3 py-1.5 font-medium">Filter Atten</th>
                            <th className="px-3 py-1.5 font-medium">Iload (Arms)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--fs-border)]">
                          {tableHarmonicRows.map((row) => {
                            const isH3OverLimit = row.order === 3 && row.vOutPct > 1;
                            const isSelected = selectedOrder === row.order;
                            const barWidth = Math.min(100, Math.max(0, row.vOutPct));
                            const phRow = peakHoldSummary.byOrder[row.order];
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
                                <td
                                  data-testid={`power-table-cell-peak-hold-${row.order}`}
                                  className="px-3 py-1.5 text-[#FBBF24] whitespace-nowrap"
                                >
                                  {phRow ? (
                                    <span>
                                      {phRow.maxVOutRms.toFixed(2)} V ({phRow.maxVOutPct.toFixed(2)}%)
                                      {phRow.deltaDb > 0.05 ? ` · +${phRow.deltaDb.toFixed(1)}dB` : ''}
                                    </span>
                                  ) : (
                                    <span>
                                      {row.vOutRms.toFixed(2)} V ({row.vOutPct.toFixed(2)}%)
                                    </span>
                                  )}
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
                    <div className="p-3.5 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                      <div className="space-y-2">
                        <div className="font-semibold text-[var(--fs-text-2)]">{isPv ? 'Compliance Verification' : 'FFT Measurements'}</div>
                        <div className="space-y-1.5 font-mono tabular-nums text-[11px]">
                          <div className="flex items-center justify-between py-1 border-b border-[var(--fs-border)]">
                            <span className="text-[var(--fs-text-3)]">{isPv ? 'Total Harmonic Distortion (≤ 5%)' : 'Total Harmonic Distortion (measured)'}</span>
                            <span className={!isPv ? 'text-[var(--fs-text-3)] font-semibold' : thdExceedsTarget ? 'text-[var(--fs-err-text)] font-semibold' : 'text-[var(--fs-ok-text)] font-semibold'}>
                              {thdValuePct.toFixed(2)}% · {isPv ? (thdExceedsTarget ? 'FAIL' : 'PASS') : 'MEASURED'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between py-1 border-b border-[var(--fs-border)]">
                            <span className="text-[var(--fs-text-3)]">{isPv ? '3rd Harmonic Ratio V3/V1 (≤ 1%)' : '3rd Harmonic Ratio V3/V1 (measured)'}</span>
                            <span className={!isPv ? 'text-[var(--fs-text-3)] font-semibold' : v3ExceedsTarget ? 'text-[var(--fs-err-text)] font-semibold' : 'text-[var(--fs-ok-text)] font-semibold'}>
                              {report.summary.h3Pct.toFixed(2)}% · {isPv ? (v3ExceedsTarget ? 'FAIL' : 'PASS') : 'MEASURED'}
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
