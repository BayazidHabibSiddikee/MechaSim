import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Check,
  Copy,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  FileText,
  Gauge,
  Maximize2,
  PanelBottom,
  PanelRight,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Ruler,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  SpiceSimulationRunResult,
  SpiceSweepTraceSeries,
  computeExtendedTraceMeasurements,
  computeTraceMeasurements,
  formatSiUnit,
  inspectSpiceDeckDirectives,
} from '../engine/spiceAdapter';
import {
  SpiceFftWindowType,
  SpiceTraceFftResult,
  computeSpiceTraceFft,
  mapThdToGaugeFraction,
} from '../engine/spiceFft';

export const TRACE_COLORS = [
  '#38bdf8', // sky
  '#34d399', // emerald
  '#f59e0b', // amber
  '#f472b6', // pink
  '#a78bfa', // violet
  '#fb7185', // rose
  '#2dd4bf', // teal
  '#facc15', // yellow
];

export const TRACE_SCALE_OPTIONS = [0.1, 0.5, 1, 2, 5, 10] as const;

export interface TraceVisualStyle {
  color?: string;
  scale?: number;
}

export type WaveformWindowTab = 'waveforms' | 'netlist' | 'measurements';
export type WaveformDockMode = 'float' | 'right' | 'bottom';

export interface WaveformProbeWindowProps {
  open: boolean;
  circuitName: string;
  currentCircuitHash: string;
  lastRun: SpiceSimulationRunResult | null;
  isRunning: boolean;
  probeMode: boolean;
  probedTraceIds: string[];
  hiddenTraceIds: string[];
  onToggleProbeMode: () => void;
  onAddTraceId: (traceId: string) => void;
  onRemoveTraceId: (traceId: string) => void;
  onToggleHideTraceId: (traceId: string) => void;
  onClearProbes: () => void;
  onRunSpice: () => void;
  onClose: () => void;
  onStatus?: (msg: string) => void;
  initialViewMode?: 'waveform' | 'fft';
  initialTab?: WaveformWindowTab;
}

export interface WaveformHoverState {
  index: number;
  svgX: number;
  svgY: number;
}

export function findNearestWaveformSampleIndex(
  xValues: number[],
  svgX: number,
  plotLeft: number,
  plotW: number,
  xLogScale: boolean,
  startIdx = 0,
  endIdx?: number
): number {
  const len = xValues.length;
  if (len <= 1 || plotW <= 0) return 0;
  const lo = Math.max(0, Math.min(len - 1, startIdx));
  const hi = Math.max(lo, Math.min(len - 1, endIdx ?? len - 1));
  const clamped = Math.max(plotLeft, Math.min(plotLeft + plotW, svgX));
  const frac = (clamped - plotLeft) / plotW;

  if (xLogScale && xValues[lo] > 0 && xValues[hi] > xValues[lo]) {
    const logMin = Math.log10(xValues[lo]);
    const logMax = Math.log10(xValues[hi]);
    const targetLog = logMin + frac * (logMax - logMin);
    let bestIdx = lo;
    let bestDist = Infinity;
    for (let i = lo; i <= hi; i++) {
      const d = Math.abs(Math.log10(Math.max(1e-9, xValues[i])) - targetLog);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  return Math.max(lo, Math.min(hi, Math.round(lo + frac * (hi - lo))));
}

function classifySpiceToken(token: string, tokenIndex: number): string {
  if (tokenIndex === 0) {
    if (token.startsWith('.')) return 'text-violet-300 font-semibold';
    if (/^[RCLVIDQMEGSX]/i.test(token)) return 'text-sky-300 font-semibold';
  }
  if (/^(DC|AC|SIN|PULSE|PWL|UIC|DEC|OCT|LIN|IC=.*)$/i.test(token)) {
    return 'text-emerald-300 font-semibold';
  }
  if (/^\.(MODEL|TRAN|AC|DC|OP|OPTIONS|OPT|PARAM|END)\b/i.test(token)) {
    return 'text-violet-300 font-semibold';
  }
  if (/^[+-]?(\d+(\.\d+)?([eE][+-]?\d+)?)(MEG|MIL|T|G|K|M|U|N|P|F)?[VAHZF]?$/i.test(token)) {
    return 'text-amber-300';
  }
  return 'text-slate-300';
}

export const WaveformProbeWindow: React.FC<WaveformProbeWindowProps> = ({
  open,
  circuitName,
  currentCircuitHash,
  lastRun,
  isRunning,
  probeMode,
  probedTraceIds,
  hiddenTraceIds,
  onToggleProbeMode,
  onAddTraceId,
  onRemoveTraceId,
  onToggleHideTraceId,
  onClearProbes,
  onRunSpice,
  onClose,
  onStatus,
  initialViewMode = 'waveform',
  initialTab = 'waveforms',
}) => {
  const [activeTab, setActiveTab] = useState<WaveformWindowTab>(initialTab);
  const [dockMode, setDockMode] = useState<WaveformDockMode>('float');
  const [floatWidth, setFloatWidth] = useState<number>(780);
  const [floatHeight, setFloatHeight] = useState<number>(620);
  const [dockRightWidth, setDockRightWidth] = useState<number>(560);
  const [dockBottomHeight, setDockBottomHeight] = useState<number>(380);

  const [hoverState, setHoverState] = useState<WaveformHoverState | null>(null);
  const [fftHover, setFftHover] = useState<WaveformHoverState | null>(null);
  const [viewMode, setViewMode] = useState<'waveform' | 'fft'>(initialViewMode);
  const [fftWindow, setFftWindow] = useState<SpiceFftWindowType>('hann');
  const [fftYScale, setFftYScale] = useState<'db' | 'linear'>('db');
  const [fftFreqSpan, setFftFreqSpan] = useState<'auto' | 'nyquist'>('auto');
  const [fftDetailTraceId, setFftDetailTraceId] = useState<string>('');
  const [acShowPhase, setAcShowPhase] = useState<boolean>(true);
  const [addSelectValue, setAddSelectValue] = useState<string>('');

  // Right-click trace customization (color & scale)
  const [traceStyles, setTraceStyles] = useState<Record<string, TraceVisualStyle>>({});
  const [traceContextMenu, setTraceContextMenu] = useState<{
    traceId: string;
    x: number;
    y: number;
  } | null>(null);

  // Horizontal Zoom & Pan ([0..1] fraction over xValues)
  const [zoomRange, setZoomRange] = useState<[number, number]>([0, 1]);
  const panDragRef = useRef<{
    active: boolean;
    startClientX: number;
    startRange: [number, number];
    moved: boolean;
  } | null>(null);

  // Dual Measurement Cursors (C1 & C2)
  const [cursorsEnabled, setCursorsEnabled] = useState<boolean>(false);
  const [cursor1Idx, setCursor1Idx] = useState<number | null>(null);
  const [cursor2Idx, setCursor2Idx] = useState<number | null>(null);
  const [nextCursorSlot, setNextCursorSlot] = useState<1 | 2>(1);

  // Netlist copy feedback
  const [copiedNetlist, setCopiedNetlist] = useState<boolean>(false);

  const svgRef = useRef<SVGSVGElement>(null);
  const fftSvgRef = useRef<SVGSVGElement>(null);
  const hoverIndex = hoverState?.index ?? null;

  // Close right-click trace menu when clicking anywhere outside
  useEffect(() => {
    if (!traceContextMenu) return;
    const handleDismiss = () => setTraceContextMenu(null);
    window.addEventListener('pointerdown', handleDismiss);
    return () => window.removeEventListener('pointerdown', handleDismiss);
  }, [traceContextMenu]);

  const result = lastRun?.result ?? null;
  const allTraces = useMemo(() => result?.traces ?? [], [result]);
  const hiddenSet = useMemo(() => new Set(hiddenTraceIds), [hiddenTraceIds]);
  const isStale = Boolean(lastRun && lastRun.circuitHash !== currentCircuitHash);

  // Reset zoom/cursors cleanly when dataset length changes significantly
  const xLen = result?.xValues.length ?? 0;
  useEffect(() => {
    setZoomRange([0, 1]);
    setCursor1Idx(null);
    setCursor2Idx(null);
  }, [lastRun?.circuitHash, result?.kind, xLen]);

  // Resolve probed traces (auto-fallback to first 2 node voltages if none explicitly probed yet)
  const selectedTraces = useMemo(() => {
    const byId = new Map(allTraces.map((t) => [t.id, t]));
    const picked: SpiceSweepTraceSeries[] = [];
    for (const id of probedTraceIds) {
      const tr = byId.get(id);
      if (tr) picked.push(tr);
    }
    if (picked.length === 0 && allTraces.length > 0) {
      const nodeTraces = allTraces.filter((t) => t.targetType === 'node_voltage');
      for (const t of nodeTraces.slice(0, 2)) picked.push(t);
      if (picked.length === 0) picked.push(allTraces[0]);
    }
    return picked;
  }, [allTraces, probedTraceIds]);

  const visibleTraces = useMemo(
    () => selectedTraces.filter((t) => !hiddenSet.has(t.id)),
    [selectedTraces, hiddenSet]
  );

  const getTraceColor = (traceId: string, fallbackIdx: number): string => {
    return traceStyles[traceId]?.color ?? TRACE_COLORS[(fallbackIdx >= 0 ? fallbackIdx : 0) % TRACE_COLORS.length];
  };

  const getTraceScale = (traceId: string): number => {
    return traceStyles[traceId]?.scale ?? 1;
  };

  const zoomStartIdx = useMemo(() => {
    if (xLen <= 1) return 0;
    return Math.max(0, Math.min(xLen - 2, Math.floor(zoomRange[0] * (xLen - 1))));
  }, [xLen, zoomRange]);

  const zoomEndIdx = useMemo(() => {
    if (xLen <= 1) return 0;
    return Math.max(zoomStartIdx + 1, Math.min(xLen - 1, Math.ceil(zoomRange[1] * (xLen - 1))));
  }, [xLen, zoomRange, zoomStartIdx]);

  const isZoomed = zoomRange[0] > 0.001 || zoomRange[1] < 0.999;

  // Compute y bounds for visible traces (supporting trace scales, primary Voltage/dB and secondary mA axis)
  const { voltageTraces, currentTraces, yVMin, yVMax, yIMin, yIMax } = useMemo(() => {
    const vList = visibleTraces.filter((t) => t.unit !== 'mA');
    const iList = visibleTraces.filter((t) => t.unit === 'mA');

    const computeBounds = (list: SpiceSweepTraceSeries[], useMagDb: boolean) => {
      let lo = Infinity;
      let hi = -Infinity;
      for (const tr of list) {
        const arr = useMagDb && tr.magDb ? tr.magDb : tr.values;
        const scale = useMagDb ? 1 : (traceStyles[tr.id]?.scale ?? 1);
        const start = Math.max(0, zoomStartIdx);
        const end = Math.min(arr.length - 1, zoomEndIdx);
        for (let i = start; i <= end; i++) {
          const v = arr[i] * scale;
          if (Number.isFinite(v)) {
            if (v < lo) lo = v;
            if (v > hi) hi = v;
          }
        }
      }
      if (!Number.isFinite(lo) || !Number.isFinite(hi)) return { min: 0, max: 1 };
      const span = hi - lo;
      const pad = span < 1e-6 ? Math.max(0.5, Math.abs(hi) * 0.2 || 1) : span * 0.12;
      return { min: lo - pad, max: hi + pad };
    };

    const isAc = result?.kind === 'ac';
    const vB = computeBounds(vList, isAc);
    const iB = computeBounds(iList, false);
    return {
      voltageTraces: vList,
      currentTraces: iList,
      yVMin: vB.min,
      yVMax: vB.max,
      yIMin: iB.min,
      yIMax: iB.max,
    };
  }, [visibleTraces, result?.kind, traceStyles, zoomStartIdx, zoomEndIdx]);

  const fftSeries = useMemo(() => {
    if (!result || result.kind !== 'tran' || activeTab !== 'waveforms' || viewMode !== 'fft' || visibleTraces.length === 0) {
      return [];
    }
    const out: Array<{
      trace: SpiceSweepTraceSeries;
      color: string;
      fft: SpiceTraceFftResult;
    }> = [];
    for (const tr of visibleTraces) {
      const computed = computeSpiceTraceFft(result.xValues, result.xUnit, tr, {
        windowType: fftWindow,
      });
      if (computed) {
        const colorIdx = selectedTraces.findIndex((s) => s.id === tr.id);
        const color = traceStyles[tr.id]?.color ?? TRACE_COLORS[(colorIdx >= 0 ? colorIdx : 0) % TRACE_COLORS.length];
        out.push({ trace: tr, color, fft: computed });
      }
    }
    return out;
  }, [result, activeTab, viewMode, visibleTraces, selectedTraces, fftWindow, traceStyles]);

  const fftPlotMetrics = useMemo(() => {
    if (fftSeries.length === 0) {
      return {
        maxFreqHz: 1,
        binCount: 0,
        freqValues: [] as number[],
        vMaxLin: 1,
        iMaxLin: 1,
        hasVoltage: false,
        hasCurrent: false,
      };
    }
    const nyquist = fftSeries[0].fft.nyquistHz;
    let maxFund = 0;
    for (const item of fftSeries) {
      if (item.fft.fundamentalHz > maxFund) maxFund = item.fft.fundamentalHz;
    }
    const maxFreqHz =
      fftFreqSpan === 'auto' && maxFund > 0
        ? Math.min(nyquist, Math.max(maxFund * 16, nyquist * 0.2))
        : nyquist;

    const refBins = fftSeries[0].fft.bins;
    let binCount = refBins.filter((b) => b.freqHz <= maxFreqHz + 1e-9).length;
    binCount = Math.max(Math.min(refBins.length, 2), binCount);
    const freqValues = refBins.slice(0, binCount).map((b) => b.freqHz);

    let vMaxLin = 0;
    let iMaxLin = 0;
    let hasVoltage = false;
    let hasCurrent = false;
    for (const item of fftSeries) {
      const isCur = item.trace.unit === 'mA';
      if (isCur) hasCurrent = true;
      else hasVoltage = true;
      const limit = Math.min(binCount, item.fft.bins.length);
      for (let k = 0; k < limit; k++) {
        const mag = item.fft.bins[k].magnitude;
        if (isCur) {
          if (mag > iMaxLin) iMaxLin = mag;
        } else if (mag > vMaxLin) {
          vMaxLin = mag;
        }
      }
    }
    return {
      maxFreqHz: freqValues[freqValues.length - 1] ?? maxFreqHz,
      binCount,
      freqValues,
      vMaxLin: vMaxLin > 1e-6 ? vMaxLin * 1.12 : 1,
      iMaxLin: iMaxLin > 1e-6 ? iMaxLin * 1.12 : 1,
      hasVoltage,
      hasCurrent,
    };
  }, [fftSeries, fftFreqSpan]);

  // Parsed netlist models & directives
  const netlistSummary = useMemo(
    () => (lastRun ? inspectSpiceDeckDirectives(lastRun.build.deckText) : null),
    [lastRun]
  );

  // Paired device power & energy measurements for Measurements tab
  const devicePowerRows = useMemo(() => {
    if (!result || result.kind !== 'tran') return [];
    const devVoltByKey = new Map<string, SpiceSweepTraceSeries>();
    for (const tr of allTraces) {
      if (tr.targetType === 'device_voltage') {
        devVoltByKey.set(tr.targetKey, tr);
      }
    }
    const rows: Array<{
      ref: string;
      avgPowerW: number;
      peakPowerW: number;
      energyJ: number;
      rmsCurrentMa: number;
      rmsVoltageV: number;
    }> = [];
    for (const tr of allTraces) {
      if (tr.targetType !== 'branch_current') continue;
      const pairedV = devVoltByKey.get(tr.targetKey);
      if (!pairedV) continue;
      const m = computeExtendedTraceMeasurements(result.xValues, result.xUnit, tr, pairedV, false);
      const vm = computeTraceMeasurements(result.xValues, pairedV.values, false);
      if (m.avgPowerW !== null && m.peakPowerW !== null && m.energyJ !== null) {
        rows.push({
          ref: tr.targetKey,
          avgPowerW: m.avgPowerW,
          peakPowerW: m.peakPowerW,
          energyJ: m.energyJ,
          rmsCurrentMa: m.rms,
          rmsVoltageV: vm.rms,
        });
      }
    }
    return rows;
  }, [result, allTraces]);

  const isAcMode = result?.kind === 'ac';
  const isOpMode = result?.kind === 'op';
  const isTranMode = result?.kind === 'tran';
  const isFftActive = viewMode === 'fft';
  const xValues = result?.xValues ?? [];

  const handleCopyNetlist = async () => {
    if (!lastRun) return;
    try {
      await navigator.clipboard.writeText(lastRun.build.deckText);
      setCopiedNetlist(true);
      setTimeout(() => setCopiedNetlist(false), 1800);
      onStatus?.('Copied SPICE netlist to clipboard');
    } catch {
      onStatus?.('Clipboard write unavailable in this browser context');
    }
  };

  const handleDownloadNetlist = () => {
    if (!lastRun) return;
    const blob = new Blob([lastRun.build.deckText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${circuitName.replace(/[^A-Za-z0-9_-]/g, '_')}.cir`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onStatus?.('Downloaded SPICE netlist (.cir)');
  };

  const handleDownloadSvg = () => {
    const activeSvg = isFftActive && isTranMode ? fftSvgRef.current : svgRef.current;
    if (!activeSvg) return;
    const serializer = new XMLSerializer();
    let source = serializer.serializeToString(activeSvg);
    if (!source.includes('xmlns="http://www.w3.org/2000/svg"')) {
      source = source.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
    }
    const blob = new Blob([`<?xml version="1.0" encoding="UTF-8"?>\n${source}`], {
      type: 'image/svg+xml;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${circuitName.replace(/[^A-Za-z0-9_-]/g, '_')}_${isFftActive ? 'spice_fft' : 'spice_waveforms'}.svg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onStatus?.(isFftActive ? 'Exported SPICE FFT spectrum as SVG' : 'Exported SPICE waveform plot as SVG');
  };

  const handleDownloadCsv = () => {
    if (!result || visibleTraces.length === 0) return;
    if (isFftActive && isTranMode && fftSeries.length > 0) {
      const headers = [
        'Frequency (Hz)',
        ...fftSeries.flatMap((s) => {
          const dbvUnit = s.trace.unit === 'mA' ? 'dBA' : 'dBV';
          return [
            `${s.trace.label} (${s.trace.unit})`,
            `${s.trace.label} (dB)`,
            `${s.trace.label} (${dbvUnit})`,
            `${s.trace.label} Phase (deg)`,
          ];
        }),
      ];
      const rows = [headers.join(',')];
      for (let i = 0; i < fftPlotMetrics.binCount; i++) {
        const cols = [
          String(fftPlotMetrics.freqValues[i] ?? 0),
          ...fftSeries.flatMap((s) => {
            const b = s.fft.bins[i];
            return [
              String(b?.magnitude ?? 0),
              String(b?.magDb ?? -100),
              String(b?.dbv ?? -240),
              String(b?.phaseDeg ?? 0),
            ];
          }),
        ];
        rows.push(cols.join(','));
      }
      const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${circuitName.replace(/[^A-Za-z0-9_-]/g, '_')}_spice_fft.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      onStatus?.('Exported SPICE FFT harmonic bins as CSV');
      return;
    }

    const headers = [
      `${result.xLabel} (${result.xUnit})`,
      ...visibleTraces.map((t) => `${t.label} (${isAcMode && t.magDb ? 'dB' : t.unit})`),
    ];
    const rows = [headers.join(',')];
    for (let i = 0; i < xValues.length; i++) {
      const cols = [
        String(xValues[i]),
        ...visibleTraces.map((t) =>
          String((isAcMode && t.magDb ? t.magDb[i] : t.values[i]) ?? 0)
        ),
      ];
      rows.push(cols.join(','));
    }
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${circuitName.replace(/[^A-Za-z0-9_-]/g, '_')}_spice_waveforms.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onStatus?.('Exported SPICE waveform samples as CSV');
  };

  // Zoom helpers
  const zoomBy = (factor: number, anchorFrac = 0.5) => {
    setZoomRange(([lo, hi]) => {
      const span = hi - lo;
      const newSpan = Math.max(0.03, Math.min(1, span * factor));
      const anchor = lo + anchorFrac * span;
      let nextLo = anchor - anchorFrac * newSpan;
      let nextHi = nextLo + newSpan;
      if (nextLo < 0) {
        nextLo = 0;
        nextHi = newSpan;
      }
      if (nextHi > 1) {
        nextHi = 1;
        nextLo = 1 - newSpan;
      }
      return [Math.max(0, nextLo), Math.min(1, nextHi)];
    });
  };

  // Window resize pointer drag handler
  const startWindowResize = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const initFloatW = floatWidth;
    const initFloatH = floatHeight;
    const initRightW = dockRightWidth;
    const initBottomH = dockBottomHeight;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (dockMode === 'float') {
        // Left-bottom resize handle: dragging left increases width, dragging down increases height
        setFloatWidth(Math.max(460, Math.min(1200, initFloatW - dx)));
        setFloatHeight(Math.max(360, Math.min(920, initFloatH + dy)));
      } else if (dockMode === 'right') {
        setDockRightWidth(Math.max(400, Math.min(1050, initRightW - dx)));
      } else {
        setDockBottomHeight(Math.max(260, Math.min(720, initBottomH - dy)));
      }
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Plot geometry
  const plotLeft = 64;
  const plotRight = 646;
  const plotTop = 26;
  const plotBottom = isAcMode && acShowPhase ? 215 : 275;
  const plotW = plotRight - plotLeft;
  const plotH = plotBottom - plotTop;

  const mapX = (idx: number): number => {
    if (zoomEndIdx <= zoomStartIdx) return plotLeft;
    if (
      result?.xLogScale &&
      xValues[zoomStartIdx] > 0 &&
      xValues[zoomEndIdx] > xValues[zoomStartIdx]
    ) {
      const logMin = Math.log10(xValues[zoomStartIdx]);
      const logMax = Math.log10(xValues[zoomEndIdx]);
      const logV = Math.log10(Math.max(1e-9, xValues[idx]));
      return plotLeft + ((logV - logMin) / (logMax - logMin || 1)) * plotW;
    }
    return plotLeft + ((idx - zoomStartIdx) / (zoomEndIdx - zoomStartIdx)) * plotW;
  };

  const mapYPrimary = (val: number, tr: SpiceSweepTraceSeries): number => {
    const isCurrent = tr.unit === 'mA';
    const lo = isCurrent ? yIMin : yVMin;
    const hi = isCurrent ? yIMax : yVMax;
    const norm = (val - lo) / (hi - lo || 1);
    return plotBottom - norm * plotH;
  };

  const hoveredXVal =
    hoverIndex !== null && hoverIndex >= 0 && hoverIndex < xValues.length
      ? xValues[hoverIndex]
      : null;

  const hoverSvgY = hoverState?.svgY ?? null;
  const inPhaseSubplot =
    isAcMode && acShowPhase && hoverSvgY !== null && hoverSvgY >= 248 && hoverSvgY <= 294;
  const mainHoverY =
    hoverSvgY !== null ? Math.max(plotTop, Math.min(plotBottom, hoverSvgY)) : null;

  const cursorVoltageCoord =
    mainHoverY !== null && voltageTraces.length > 0
      ? yVMax - ((mainHoverY - plotTop) / plotH) * (yVMax - yVMin)
      : null;
  const cursorCurrentCoord =
    mainHoverY !== null && currentTraces.length > 0
      ? yIMax - ((mainHoverY - plotTop) / plotH) * (yIMax - yIMin)
      : null;
  const cursorPhaseCoord =
    inPhaseSubplot && hoverSvgY !== null
      ? -180 + ((294 - hoverSvgY) / 46) * (90 - -180)
      : null;

  const nearestTraceId =
    hoverIndex !== null && mainHoverY !== null && visibleTraces.length > 0
      ? visibleTraces.reduce<{ id: string | null; dist: number }>(
          (best, tr) => {
            const arr = isAcMode && tr.magDb ? tr.magDb : tr.values;
            if (hoverIndex >= arr.length) return best;
            const scale = isAcMode && tr.magDb ? 1 : getTraceScale(tr.id);
            const yPx = mapYPrimary(arr[hoverIndex] * scale, tr);
            const dist = Math.abs(yPx - mainHoverY);
            return dist < best.dist ? { id: tr.id, dist } : best;
          },
          { id: null, dist: Infinity }
        ).id
      : null;

  // Dual cursor delta summary
  const primaryCursorTrace = visibleTraces[0] ?? null;
  const c1Valid = cursorsEnabled && cursor1Idx !== null && cursor1Idx < xValues.length;
  const c2Valid = cursorsEnabled && cursor2Idx !== null && cursor2Idx < xValues.length;
  const cursorDelta = useMemo(() => {
    if (!c1Valid || !c2Valid || cursor1Idx === null || cursor2Idx === null) return null;
    const x1 = xValues[cursor1Idx];
    const x2 = xValues[cursor2Idx];
    const dx = x2 - x1;
    let y1: number | null = null;
    let y2: number | null = null;
    if (primaryCursorTrace) {
      const arr =
        isAcMode && primaryCursorTrace.magDb
          ? primaryCursorTrace.magDb
          : primaryCursorTrace.values;
      y1 = arr[cursor1Idx] ?? null;
      y2 = arr[cursor2Idx] ?? null;
    }
    const dy = y1 !== null && y2 !== null ? y2 - y1 : null;
    return { x1, x2, dx, y1, y2, dy };
  }, [c1Valid, c2Valid, cursor1Idx, cursor2Idx, xValues, primaryCursorTrace, isAcMode]);

  if (!open) return null;

  const containerStyle: React.CSSProperties =
    dockMode === 'float'
      ? { width: `${floatWidth}px`, maxWidth: 'calc(100vw - 24px)', height: `${floatHeight}px`, maxHeight: 'calc(100vh - 76px)' }
      : dockMode === 'right'
        ? { width: `${dockRightWidth}px`, maxWidth: 'calc(100vw - 32px)' }
        : { height: `${dockBottomHeight}px`, maxHeight: 'calc(100vh - 110px)' };

  const containerClass =
    dockMode === 'float'
      ? 'fixed top-14 right-5 z-50 rounded-xl border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] text-[var(--fs-text-1)] shadow-2xl flex flex-col overflow-hidden'
      : dockMode === 'right'
        ? 'fixed top-12 bottom-2 right-0 z-50 border-l border-t border-b rounded-l-xl border-[var(--fs-border-strong)] bg-[var(--fs-surface)] text-[var(--fs-text-1)] shadow-2xl flex flex-col overflow-hidden'
        : 'fixed left-3 right-3 bottom-2 z-50 rounded-t-xl border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] text-[var(--fs-text-1)] shadow-2xl flex flex-col overflow-hidden';

  const contextMenuTrace = traceContextMenu
    ? selectedTraces.find((t) => t.id === traceContextMenu.traceId) ?? null
    : null;

  return (
    <div
      data-testid="waveform-probe-window"
      data-dock-mode={dockMode}
      style={containerStyle}
      className={containerClass}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Interactive Window Resize Handle */}
      {dockMode === 'float' && (
        <div
          data-testid="waveform-resize-handle"
          onPointerDown={startWindowResize}
          title="Drag to resize waveform window"
          className="absolute bottom-0 left-0 w-4 h-4 cursor-nesw-resize z-30 flex items-end justify-start p-0.5 text-slate-500 hover:text-sky-400"
        >
          <span className="w-2.5 h-2.5 border-l-2 border-b-2 border-current rounded-bl-xs" />
        </div>
      )}
      {dockMode === 'right' && (
        <div
          data-testid="waveform-resize-handle"
          onPointerDown={startWindowResize}
          title="Drag left edge to resize docked panel"
          className="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize z-30 hover:bg-sky-500/40"
        />
      )}
      {dockMode === 'bottom' && (
        <div
          data-testid="waveform-resize-handle"
          onPointerDown={startWindowResize}
          title="Drag top edge to resize docked panel"
          className="absolute inset-x-0 top-0 h-1.5 cursor-ns-resize z-30 hover:bg-sky-500/40"
        />
      )}

      {/* Header */}
      <div className="px-4 py-2 border-b border-[var(--fs-border)] bg-[var(--fs-surface-alt)] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded bg-[var(--fs-accent-soft)] border border-[var(--fs-accent-border)] flex items-center justify-center text-[var(--fs-accent-text)] shrink-0">
            <Activity className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold tracking-tight truncate">
              SPICE Waveform &amp; Node Probe
            </div>
            <div className="text-[11px] text-[var(--fs-text-3)] font-mono tabular-nums truncate">
              {circuitName}
              {lastRun && (
                <>
                  {' · '}
                  {lastRun.build.elementCount} SPICE elements
                  {' · '}
                  {lastRun.build.netCount} nets
                  {' · Ref 0 = 0V'}
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggleProbeMode}
            data-testid="waveform-probe-toggle-btn"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-xs font-semibold cursor-pointer ${
              probeMode
                ? 'border-sky-400 bg-sky-500/20 text-sky-300'
                : 'border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-2)]'
            }`}
          >
            <Crosshair className="w-3.5 h-3.5" />
            <span>{probeMode ? 'Probing On' : 'Probe Circuit'}</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadCsv}
            disabled={!result || visibleTraces.length === 0}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-xs font-medium cursor-pointer disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5 text-emerald-400" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadSvg}
            disabled={!result}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-xs font-medium cursor-pointer disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5 text-sky-400" />
            <span>SVG</span>
          </button>

          {/* Dock Mode Switcher (Float / Right / Bottom) */}
          <div className="inline-flex items-center rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] p-0.5">
            <button
              type="button"
              data-testid="waveform-dock-float-btn"
              onClick={() => setDockMode('float')}
              title="Floating window"
              className={`p-1 rounded cursor-pointer ${
                dockMode === 'float'
                  ? 'bg-sky-500/20 text-sky-300'
                  : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
              }`}
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              data-testid="waveform-dock-right-btn"
              onClick={() => setDockMode('right')}
              title="Dock to right side"
              className={`p-1 rounded cursor-pointer ${
                dockMode === 'right'
                  ? 'bg-sky-500/20 text-sky-300'
                  : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
              }`}
            >
              <PanelRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              data-testid="waveform-dock-bottom-btn"
              onClick={() => setDockMode('bottom')}
              title="Dock to bottom"
              className={`p-1 rounded cursor-pointer ${
                dockMode === 'bottom'
                  ? 'bg-sky-500/20 text-sky-300'
                  : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
              }`}
            >
              <PanelBottom className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            data-testid="close-waveform-window-btn"
            onClick={onClose}
            className="p-1.5 rounded border border-[var(--fs-border)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Primary 3-Tab Navigation Bar: Waveforms · Netlist · Measurements */}
      <div
        className="px-4 pt-1.5 border-b border-[var(--fs-border)] bg-[var(--fs-bg)] flex items-center justify-between gap-3 shrink-0"
        role="tablist"
        aria-label="Waveform viewer sections"
      >
        <div className="flex items-center gap-1">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'waveforms'}
            data-testid="waveform-tab-waveforms"
            onClick={() => setActiveTab('waveforms')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
              activeTab === 'waveforms'
                ? 'border-sky-400 text-sky-300 bg-[var(--fs-surface)] rounded-t'
                : 'border-transparent text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Waveforms</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'netlist'}
            data-testid="waveform-tab-netlist"
            onClick={() => setActiveTab('netlist')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
              activeTab === 'netlist'
                ? 'border-sky-400 text-sky-300 bg-[var(--fs-surface)] rounded-t'
                : 'border-transparent text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Netlist</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'measurements'}
            data-testid="waveform-tab-measurements"
            onClick={() => setActiveTab('measurements')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
              activeTab === 'measurements'
                ? 'border-sky-400 text-sky-300 bg-[var(--fs-surface)] rounded-t'
                : 'border-transparent text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
            }`}
          >
            <Gauge className="w-3.5 h-3.5" />
            <span>Measurements</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onRunSpice}
          disabled={isRunning}
          className="mb-1 inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[var(--fs-accent)] hover:opacity-90 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
        >
          <Play className="w-3 h-3" />
          <span>{isRunning ? 'Simulating...' : 'Run'}</span>
        </button>
      </div>

      {/* Stale / Error / Sampling Advisory Banners */}
      {isStale && (
        <div
          data-testid="waveform-stale-banner"
          className="px-4 py-1.5 border-b border-amber-800/70 bg-amber-950/40 text-amber-200 text-xs flex items-center justify-between gap-2 shrink-0"
        >
          <span className="font-mono">
            Circuit edited since last SPICE run — waveforms reflect previous topology/values.
          </span>
          <button
            type="button"
            onClick={onRunSpice}
            disabled={isRunning}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500 text-slate-950 font-semibold cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Re-run SPICE</span>
          </button>
        </div>
      )}

      {result && result.errors.length > 0 && (
        <div
          data-testid="waveform-error-banner"
          className="px-4 py-2 border-b border-rose-800 bg-rose-950/50 text-rose-200 text-xs font-mono shrink-0"
        >
          SPICE Error: {result.errors.join(' | ')}
        </div>
      )}

      {result?.samplingAdvisory && activeTab === 'waveforms' && (
        <div
          data-testid="waveform-sampling-advisory"
          className="px-4 py-1.5 border-b border-amber-700/60 bg-amber-950/35 text-amber-200 text-[11px] font-mono flex items-center gap-2 shrink-0"
        >
          <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span>{result.samplingAdvisory}</span>
        </div>
      )}

      {/* Trace Controls & Legend (shown on Waveforms tab) */}
      {activeTab === 'waveforms' && (
        <>
          <div className="px-4 py-2 border-b border-[var(--fs-border)] bg-[var(--fs-bg)] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
            <div className="flex items-center gap-1.5">
              <select
                value={addSelectValue}
                onChange={(e) => {
                  const id = e.target.value;
                  if (id) {
                    onAddTraceId(id);
                    setAddSelectValue('');
                  }
                }}
                aria-label="Add SPICE node or component trace"
                className="bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 font-mono text-xs text-[var(--fs-text-1)] cursor-pointer"
              >
                <option value="">+ Add node V(...) or branch I(...)...</option>
                {allTraces.map((tr) => (
                  <option key={tr.id} value={tr.id}>
                    {tr.label} ({tr.unit}) {tr.directionNote ? `[${tr.directionNote}]` : ''}
                  </option>
                ))}
              </select>
              {probedTraceIds.length > 0 && (
                <button
                  type="button"
                  onClick={onClearProbes}
                  title="Clear probed traces"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--fs-border)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Clear</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {/* Waveform vs FFT Spectrum Mode Toggle */}
              <div
                className="inline-flex items-center rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] p-0.5"
                role="tablist"
                aria-label="Plot domain mode"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={!isFftActive}
                  data-testid="waveform-mode-time-btn"
                  onClick={() => setViewMode('waveform')}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono font-semibold cursor-pointer transition-colors ${
                    !isFftActive
                      ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                      : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] border border-transparent'
                  }`}
                >
                  <Activity className="w-3 h-3" />
                  <span>Waveform</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={isFftActive}
                  data-testid="waveform-mode-fft-btn"
                  onClick={() => setViewMode('fft')}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono font-semibold cursor-pointer transition-colors ${
                    isFftActive
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                      : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] border border-transparent'
                  }`}
                >
                  <BarChart3 className="w-3 h-3" />
                  <span>FFT Spectrum</span>
                </button>
              </div>

              {!isFftActive && !isOpMode && result && (
                <>
                  {/* Zoom & Cursor Controls */}
                  <div className="inline-flex items-center rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] p-0.5">
                    <button
                      type="button"
                      data-testid="waveform-zoom-in-btn"
                      onClick={() => zoomBy(0.5)}
                      title="Zoom in time/sweep axis"
                      className="p-1 text-[var(--fs-text-2)] hover:text-sky-300 cursor-pointer"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      data-testid="waveform-zoom-out-btn"
                      onClick={() => zoomBy(2.0)}
                      disabled={!isZoomed}
                      title="Zoom out"
                      className="p-1 text-[var(--fs-text-2)] hover:text-sky-300 cursor-pointer disabled:opacity-35"
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                    </button>
                    {isZoomed && (
                      <button
                        type="button"
                        data-testid="waveform-zoom-reset-btn"
                        onClick={() => setZoomRange([0, 1])}
                        title="Reset zoom (1:1)"
                        className="p-1 text-amber-300 hover:text-amber-200 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    data-testid="waveform-cursors-toggle-btn"
                    onClick={() => {
                      setCursorsEnabled((prev) => {
                        const next = !prev;
                        if (next && cursor1Idx === null && xValues.length >= 4) {
                          setCursor1Idx(Math.round(xValues.length * 0.2));
                          setCursor2Idx(Math.round(xValues.length * 0.6));
                        }
                        return next;
                      });
                    }}
                    title="Toggle dual measurement cursors (C1 & C2) — click plot to reposition"
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border font-mono text-[11px] cursor-pointer ${
                      cursorsEnabled
                        ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                        : 'border-[var(--fs-border-strong)] bg-[var(--fs-surface)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
                    }`}
                  >
                    <Ruler className="w-3 h-3" />
                    <span>Cursors</span>
                  </button>
                </>
              )}

              {isFftActive && isTranMode && (
                <>
                  <select
                    data-testid="fft-window-select"
                    aria-label="FFT Window Function"
                    value={fftWindow}
                    onChange={(e) => setFftWindow(e.target.value as SpiceFftWindowType)}
                    className="bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 font-mono text-[11px] text-[var(--fs-text-1)] cursor-pointer"
                  >
                    <option value="hann">Hann</option>
                    <option value="hamming">Hamming</option>
                    <option value="blackman">Blackman</option>
                    <option value="rect">Rectangular</option>
                  </select>
                  <button
                    type="button"
                    data-testid="fft-scale-toggle-btn"
                    onClick={() => setFftYScale((s) => (s === 'db' ? 'linear' : 'db'))}
                    className="px-2 py-0.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] font-mono text-[11px] text-sky-300 cursor-pointer"
                    title="Toggle FFT magnitude scale between dB and linear units"
                  >
                    {fftYScale === 'db' ? 'Scale: dB' : 'Scale: Linear'}
                  </button>
                  <button
                    type="button"
                    data-testid="fft-span-toggle-btn"
                    onClick={() => setFftFreqSpan((s) => (s === 'auto' ? 'nyquist' : 'auto'))}
                    className="px-2 py-0.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] font-mono text-[11px] text-[var(--fs-text-2)] cursor-pointer"
                    title="Toggle frequency span between automatic harmonic zoom and full Nyquist"
                  >
                    {fftFreqSpan === 'auto' ? 'Span: Harmonics' : 'Span: Nyquist'}
                  </button>
                </>
              )}

              {!isFftActive && isAcMode && (
                <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px] font-mono text-[var(--fs-text-2)]">
                  <input
                    type="checkbox"
                    checked={acShowPhase}
                    onChange={(e) => setAcShowPhase(e.target.checked)}
                  />
                  <span>Show Phase (°)</span>
                </label>
              )}
            </div>
          </div>

          {/* Clickable & Right-Clickable Interactive Trace Legend */}
          {selectedTraces.length > 0 && (
            <div
              data-testid="waveform-trace-legend"
              className="px-4 py-1.5 border-b border-[var(--fs-border)] bg-[var(--fs-surface)] flex flex-wrap items-center gap-1.5 shrink-0"
            >
              {selectedTraces.map((tr, idx) => {
                const color = getTraceColor(tr.id, idx);
                const scale = getTraceScale(tr.id);
                const isHidden = hiddenSet.has(tr.id);
                return (
                  <div
                    key={tr.id}
                    data-testid={`legend-chip-${tr.id}`}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setTraceContextMenu({ traceId: tr.id, x: e.clientX, y: e.clientY });
                    }}
                    title="Click to show/hide · Right-click to customize color & scale"
                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[11px] font-mono transition-opacity ${
                      isHidden
                        ? 'border-[var(--fs-border)] bg-[var(--fs-bg)] text-[var(--fs-text-3)] opacity-55'
                        : 'border-[var(--fs-border-strong)] bg-[var(--fs-surface-alt)] text-[var(--fs-text-1)]'
                    }`}
                  >
                    <button
                      type="button"
                      data-testid={`legend-toggle-${tr.id}`}
                      onClick={() => onToggleHideTraceId(tr.id)}
                      className="inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: isHidden ? '#475569' : color }}
                      />
                      <span className="font-semibold">{tr.label}</span>
                      {scale !== 1 && (
                        <span className="text-[9.5px] px-1 rounded bg-sky-500/20 text-sky-300">
                          ×{scale}
                        </span>
                      )}
                      {tr.directionNote && (
                        <span className="text-[10px] text-[var(--fs-text-3)]">
                          ({tr.directionNote})
                        </span>
                      )}
                      {isHidden ? (
                        <EyeOff className="w-3 h-3 text-[var(--fs-text-3)]" />
                      ) : (
                        <Eye className="w-3 h-3 text-[var(--fs-text-2)]" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveTraceId(tr.id)}
                      aria-label={`Remove trace ${tr.label}`}
                      className="text-[var(--fs-text-3)] hover:text-rose-400 cursor-pointer ml-0.5"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Right-Click Trace Customization Context Menu */}
      {traceContextMenu && contextMenuTrace && (
        <div
          data-testid="trace-context-menu"
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            position: 'fixed',
            left: `${Math.min(traceContextMenu.x, typeof window !== 'undefined' ? window.innerWidth - 230 : traceContextMenu.x)}px`,
            top: `${Math.min(traceContextMenu.y, typeof window !== 'undefined' ? window.innerHeight - 230 : traceContextMenu.y)}px`,
          }}
          className="z-[70] w-56 rounded-lg border border-slate-700 bg-[#0d1526] shadow-2xl p-2.5 text-xs font-mono text-slate-100 space-y-2"
        >
          <div className="flex items-center justify-between border-b border-slate-800 pb-1">
            <span className="font-semibold text-sky-300 truncate">{contextMenuTrace.label}</span>
            <button
              type="button"
              onClick={() => setTraceContextMenu(null)}
              className="text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </div>

          <div>
            <div className="text-[10px] text-slate-400 mb-1">Trace Color</div>
            <div className="flex flex-wrap gap-1.5">
              {TRACE_COLORS.map((hex) => {
                const activeColor = getTraceColor(
                  contextMenuTrace.id,
                  selectedTraces.findIndex((s) => s.id === contextMenuTrace.id)
                );
                return (
                  <button
                    key={hex}
                    type="button"
                    data-testid={`trace-color-${hex}`}
                    onClick={() => {
                      setTraceStyles((prev) => ({
                        ...prev,
                        [contextMenuTrace.id]: { ...prev[contextMenuTrace.id], color: hex },
                      }));
                      setTraceContextMenu(null);
                    }}
                    className={`w-5 h-5 rounded-xs border cursor-pointer ${
                      activeColor === hex ? 'border-white scale-110' : 'border-slate-700'
                    }`}
                    style={{ backgroundColor: hex }}
                    aria-label={`Set trace color ${hex}`}
                  />
                );
              })}
            </div>
          </div>

          <div>
            <div className="text-[10px] text-slate-400 mb-1">Display Scale Multiplier</div>
            <div className="grid grid-cols-3 gap-1">
              {TRACE_SCALE_OPTIONS.map((sc) => {
                const currentScale = getTraceScale(contextMenuTrace.id);
                return (
                  <button
                    key={sc}
                    type="button"
                    data-testid={`trace-scale-${sc}`}
                    onClick={() => {
                      setTraceStyles((prev) => ({
                        ...prev,
                        [contextMenuTrace.id]: { ...prev[contextMenuTrace.id], scale: sc },
                      }));
                      setTraceContextMenu(null);
                    }}
                    className={`px-1.5 py-0.5 rounded border text-[10.5px] cursor-pointer ${
                      currentScale === sc
                        ? 'border-sky-400 bg-sky-500/20 text-sky-200 font-semibold'
                        : 'border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-300'
                    }`}
                  >
                    ×{sc}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-1.5 pt-1 border-t border-slate-800">
            <button
              type="button"
              onClick={() => {
                onToggleHideTraceId(contextMenuTrace.id);
                setTraceContextMenu(null);
              }}
              className="flex-1 px-2 py-1 rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 text-[10.5px] cursor-pointer"
            >
              {hiddenSet.has(contextMenuTrace.id) ? 'Show Trace' : 'Hide Trace'}
            </button>
            <button
              type="button"
              onClick={() => {
                onRemoveTraceId(contextMenuTrace.id);
                setTraceContextMenu(null);
              }}
              className="px-2 py-1 rounded border border-rose-800/70 bg-rose-950/50 hover:bg-rose-900/60 text-rose-300 text-[10.5px] cursor-pointer"
            >
              Remove
            </button>
          </div>
        </div>
      )}

      {/* Main Tab Body */}
      <div className="flex-1 min-h-0 flex flex-col overflow-y-auto bg-[#070c15]">
        {/* TAB 2: NETLIST INSPECTOR */}
        {activeTab === 'netlist' ? (
          <div data-testid="waveform-netlist-tab" className="p-4 space-y-3 font-mono text-xs">
            {!lastRun ? (
              <div className="py-10 text-center text-slate-400">
                Run SPICE once to generate and inspect the unified 2D/3D netlist, directives, and device models.
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-sky-400">
                      UNIFIED 2D/3D SPICE DECK ({lastRun.circuitHash})
                    </div>
                    <div className="text-[10.5px] text-slate-400">
                      {lastRun.build.elementCount} elements · {lastRun.build.netCount} nets ·{' '}
                      {lastRun.build.filteredFluidCount} fluid/pneumatic parts excluded
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="netlist-copy-btn"
                      onClick={() => void handleCopyNetlist()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 text-[11px] cursor-pointer"
                    >
                      {copiedNetlist ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 text-sky-400" />
                      )}
                      <span>{copiedNetlist ? 'Copied' : 'Copy Netlist'}</span>
                    </button>
                    <button
                      type="button"
                      data-testid="netlist-download-btn"
                      onClick={handleDownloadNetlist}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 text-[11px] cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Download .cir</span>
                    </button>
                  </div>
                </div>

                {/* Parsed Directives & Device Models Inspector */}
                {netlistSummary &&
                  (netlistSummary.directives.length > 0 || netlistSummary.models.length > 0) && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      <div className="rounded border border-slate-800 bg-[#0b1322] p-2.5">
                        <div className="text-[10.5px] font-semibold text-violet-300 mb-1.5">
                          ACTIVE DIRECTIVES ({netlistSummary.directives.length})
                        </div>
                        <div className="space-y-1 text-[11px] text-slate-200">
                          {netlistSummary.directives.map((d, i) => (
                            <div key={`dir-${i}`} className="px-2 py-0.5 rounded bg-[#070c15] border border-slate-800/70">
                              {d}
                            </div>
                          ))}
                        </div>
                      </div>
                      <div className="rounded border border-slate-800 bg-[#0b1322] p-2.5">
                        <div className="text-[10.5px] font-semibold text-emerald-300 mb-1.5">
                          DEVICE .MODEL CARDS ({netlistSummary.models.length})
                        </div>
                        {netlistSummary.models.length === 0 ? (
                          <div className="text-[11px] text-slate-500">
                            Only passive / ideal source elements in deck.
                          </div>
                        ) : (
                          <div className="space-y-1 text-[10.5px] text-slate-300">
                            {netlistSummary.models.map((m) => (
                              <div key={m.name} className="px-2 py-1 rounded bg-[#070c15] border border-slate-800/70">
                                <span className="text-sky-300 font-semibold">{m.name}</span>{' '}
                                <span className="text-violet-300">[{m.type}]</span>{' '}
                                <span className="text-slate-400">{m.definition}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                {/* Solver / Adapter Diagnostics & MCU Disclaimers */}
                {lastRun.result.warnings.length > 0 && (
                  <div className="rounded border border-amber-800/60 bg-amber-950/25 p-2.5 space-y-1">
                    <div className="text-[10.5px] font-semibold text-amber-300">
                      SIMULATION DIAGNOSTICS &amp; MODEL NOTES
                    </div>
                    {lastRun.result.warnings.map((w, i) => (
                      <div key={`warn-${i}`} className="text-[11px] text-amber-200/90">
                        • {w}
                      </div>
                    ))}
                  </div>
                )}

                {/* Syntax-Highlighted Netlist Source */}
                <div
                  data-testid="netlist-syntax-code"
                  className="rounded border border-slate-800 bg-[#050910] p-3 overflow-x-auto text-[11px] leading-relaxed"
                >
                  {lastRun.build.deckText.split(/\r?\n/).map((line, lineIdx) => {
                    const trimmed = line.trim();
                    if (!trimmed) return <div key={lineIdx} className="h-3" />;
                    const isComment = trimmed.startsWith('*');
                    return (
                      <div key={lineIdx} className="flex gap-3">
                        <span className="w-7 text-right text-slate-600 select-none shrink-0">
                          {lineIdx + 1}
                        </span>
                        {isComment ? (
                          <span className="text-slate-500 italic">{line}</span>
                        ) : (
                          <span className="whitespace-pre">
                            {line.split(/(\s+)/).map((tok, ti) =>
                              /^\s+$/.test(tok) ? (
                                tok
                              ) : (
                                <span key={ti} className={classifySpiceToken(tok, ti === 0 ? 0 : 1)}>
                                  {tok}
                                </span>
                              )
                            )}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        ) : activeTab === 'measurements' ? (
          /* TAB 3: DETAILED ENGINEERING MEASUREMENTS */
          <div data-testid="waveform-measurements-tab" className="p-4 space-y-4">
            {!result ? (
              <div className="py-10 text-center text-xs text-slate-400">
                Run SPICE simulation to inspect DC operating point, rise/fall timing, frequency, and device power/energy measurements.
              </div>
            ) : (
              <>
                {/* DC Operating Point Summary */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="rounded border border-slate-800 bg-[#0b1322] p-3">
                    <div className="text-xs font-mono font-semibold text-sky-400 mb-2">
                      DC OPERATING POINT — NODE VOLTAGES
                    </div>
                    <table className="w-full text-left font-mono tabular-nums text-[11px]">
                      <thead>
                        <tr className="border-b border-slate-800 text-slate-400">
                          <th className="py-1">Node</th>
                          <th className="py-1 text-right">DC Voltage</th>
                        </tr>
                      </thead>
                      <tbody>
                        {Object.entries(result.dcOp.nodeVoltages).map(([node, volts]) => (
                          <tr key={node} className="border-b border-slate-800/60">
                            <td className="py-1 text-slate-200">V({node})</td>
                            <td className="py-1 text-right text-emerald-300">
                              {formatSiUnit(volts, 'V')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="rounded border border-slate-800 bg-[#0b1322] p-3">
                    <div className="text-xs font-mono font-semibold text-amber-400 mb-2">
                      DC BRANCH CURRENTS &amp; DROPS
                    </div>
                    <table className="w-full text-left font-mono tabular-nums text-[11px]">
                      <thead>
                        <tr className="border-b border-slate-800 text-slate-400">
                          <th className="py-1">Device</th>
                          <th className="py-1 text-right">Current</th>
                          <th className="py-1 text-right">Voltage Drop</th>
                        </tr>
                      </thead>
                      <tbody>
                        {Object.entries(result.dcOp.branchCurrents).map(([ref, amps]) => (
                          <tr key={ref} className="border-b border-slate-800/60">
                            <td className="py-1 text-slate-200">{ref}</td>
                            <td className="py-1 text-right text-amber-300">
                              {formatSiUnit(amps, 'A')}
                            </td>
                            <td className="py-1 text-right text-sky-300">
                              {formatSiUnit(result.dcOp.deviceVoltages[ref] ?? 0, 'V')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Timing, Frequency & Dynamic Waveform Measurements */}
                {visibleTraces.length > 0 && !isOpMode && (
                  <div className="rounded border border-slate-800 bg-[#0b1322] p-3 overflow-x-auto">
                    <div className="text-xs font-mono font-semibold text-emerald-400 mb-2">
                      DYNAMIC TRACE METRICS (TIMING · FREQUENCY · AMPLITUDE)
                    </div>
                    <table className="w-full text-left font-mono tabular-nums text-[11px]">
                      <thead>
                        <tr className="border-b border-slate-800 text-slate-400">
                          <th className="py-1 pr-2">Trace</th>
                          <th className="py-1 pr-2 text-right">Min</th>
                          <th className="py-1 pr-2 text-right">Max</th>
                          <th className="py-1 pr-2 text-right">Avg</th>
                          <th className="py-1 pr-2 text-right">RMS</th>
                          <th className="py-1 pr-2 text-right">Pk-Pk</th>
                          <th className="py-1 pr-2 text-right">Rise (10–90%)</th>
                          <th className="py-1 pr-2 text-right">Fall (90–10%)</th>
                          <th className="py-1 text-right">{isAcMode ? '-3 dB BW' : 'Freq'}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visibleTraces.map((tr) => {
                          const unit = isAcMode && tr.magDb ? 'dB' : tr.unit;
                          const m = computeExtendedTraceMeasurements(
                            xValues,
                            result.xUnit,
                            tr,
                            undefined,
                            isAcMode
                          );
                          return (
                            <tr key={`ext-${tr.id}`} className="border-b border-slate-800/60">
                              <td className="py-1 pr-2 font-semibold text-slate-100">{tr.label}</td>
                              <td className="py-1 pr-2 text-right text-slate-300">
                                {formatSiUnit(m.min, unit)}
                              </td>
                              <td className="py-1 pr-2 text-right text-slate-300">
                                {formatSiUnit(m.max, unit)}
                              </td>
                              <td className="py-1 pr-2 text-right text-sky-300">
                                {formatSiUnit(m.avg, unit)}
                              </td>
                              <td className="py-1 pr-2 text-right text-emerald-300">
                                {formatSiUnit(m.rms, unit)}
                              </td>
                              <td className="py-1 pr-2 text-right text-amber-300">
                                {formatSiUnit(m.peakToPeak, unit)}
                              </td>
                              <td className="py-1 pr-2 text-right text-cyan-300">
                                {m.riseTimeMs !== null ? formatSiUnit(m.riseTimeMs, 'ms') : '—'}
                              </td>
                              <td className="py-1 pr-2 text-right text-cyan-300">
                                {m.fallTimeMs !== null ? formatSiUnit(m.fallTimeMs, 'ms') : '—'}
                              </td>
                              <td className="py-1 text-right text-violet-300">
                                {isAcMode
                                  ? m.bandwidth3dBHz !== null
                                    ? formatSiUnit(m.bandwidth3dBHz, 'Hz')
                                    : '—'
                                  : m.frequencyHz !== null
                                    ? formatSiUnit(m.frequencyHz, 'Hz')
                                    : '—'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Component Power & Energy Table (Transient) */}
                {devicePowerRows.length > 0 && (
                  <div
                    data-testid="waveform-power-energy-table"
                    className="rounded border border-slate-800 bg-[#0b1322] p-3 overflow-x-auto"
                  >
                    <div className="text-xs font-mono font-semibold text-rose-300 mb-2">
                      DEVICE POWER &amp; INTEGRATED ENERGY (∫ V·I dt)
                    </div>
                    <table className="w-full text-left font-mono tabular-nums text-[11px]">
                      <thead>
                        <tr className="border-b border-slate-800 text-slate-400">
                          <th className="py-1 pr-2">Element</th>
                          <th className="py-1 pr-2 text-right">RMS Voltage</th>
                          <th className="py-1 pr-2 text-right">RMS Current</th>
                          <th className="py-1 pr-2 text-right">Avg Power</th>
                          <th className="py-1 pr-2 text-right">Peak |Power|</th>
                          <th className="py-1 text-right">Energy</th>
                        </tr>
                      </thead>
                      <tbody>
                        {devicePowerRows.map((row) => (
                          <tr key={`pwr-${row.ref}`} className="border-b border-slate-800/60">
                            <td className="py-1 pr-2 font-semibold text-slate-100">{row.ref}</td>
                            <td className="py-1 pr-2 text-right text-sky-300">
                              {formatSiUnit(row.rmsVoltageV, 'V')}
                            </td>
                            <td className="py-1 pr-2 text-right text-amber-300">
                              {formatSiUnit(row.rmsCurrentMa, 'mA')}
                            </td>
                            <td className="py-1 pr-2 text-right text-emerald-300">
                              {formatSiUnit(row.avgPowerW, 'W')}
                            </td>
                            <td className="py-1 pr-2 text-right text-rose-300">
                              {formatSiUnit(row.peakPowerW, 'W')}
                            </td>
                            <td className="py-1 text-right text-violet-300">
                              {formatSiUnit(row.energyJ, 'J')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </div>
        ) : !result ? (
          /* TAB 1 EMPTY STATE */
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center gap-3 text-slate-400">
            <Activity className="w-8 h-8 text-sky-400 opacity-80" />
            <div className="text-sm font-medium text-slate-200">
              No SPICE Simulation Run Yet
            </div>
            <div className="text-xs max-w-md text-slate-400">
              Click <span className="text-sky-300 font-semibold">Run SPICE</span> to solve DC
              operating point, transient waveforms, or AC small-signal Bode plots, then click any
              wire, pin, or component on the 2D or 3D circuit in Probe mode.
            </div>
            <button
              type="button"
              onClick={onRunSpice}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[var(--fs-accent)] text-white text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Run Initial SPICE Analysis</span>
            </button>
          </div>
        ) : isFftActive && !isTranMode ? (
          <div
            data-testid="waveform-fft-unavailable"
            className="flex-1 flex flex-col items-center justify-center p-6 text-center gap-3 text-slate-400"
          >
            <BarChart3 className="w-8 h-8 text-amber-400 opacity-85" />
            <div className="text-sm font-medium text-slate-200">
              FFT Harmonic Spectrum Requires a Transient (.TRAN) Run
            </div>
            <div className="text-xs max-w-md text-slate-400">
              The active SPICE analysis is <span className="font-mono text-sky-300 uppercase">.{result.kind}</span>. Switch the SPICE toolbar to <span className="font-mono text-amber-300">.TRAN</span> and run simulation to inspect voltage/current harmonic frequencies and THD.
            </div>
            <button
              type="button"
              onClick={() => setViewMode('waveform')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 text-xs font-semibold cursor-pointer"
            >
              <Activity className="w-3.5 h-3.5 text-sky-400" />
              <span>Return to Waveform View</span>
            </button>
          </div>
        ) : isFftActive && isTranMode ? (
          /* FFT Harmonic Spectrum Plot, THD Gauge & Breakdown Table */
          (() => {
            const fftPlotBottom = 275;
            const fftPlotH = fftPlotBottom - plotTop;
            const dbMin = -100;
            const dbMax = 4;
            const binCount = fftPlotMetrics.binCount;
            const activeDetail =
              fftSeries.find((s) => s.trace.id === fftDetailTraceId) ?? fftSeries[0] ?? null;

            const mapFftX = (binIdx: number): number => {
              if (binCount <= 1) return plotLeft;
              return plotLeft + (binIdx / (binCount - 1)) * plotW;
            };

            const mapFftY = (mag: number, magDb: number, isCurrent: boolean): number => {
              if (fftYScale === 'db') {
                const norm = (Math.max(dbMin, Math.min(dbMax, magDb)) - dbMin) / (dbMax - dbMin);
                return fftPlotBottom - norm * fftPlotH;
              }
              const maxLin = isCurrent ? fftPlotMetrics.iMaxLin : fftPlotMetrics.vMaxLin;
              const norm = Math.max(0, Math.min(1, mag / (maxLin || 1)));
              return fftPlotBottom - norm * fftPlotH;
            };

            const fftHoverIdx =
              fftHover !== null && fftHover.index >= 0 && fftHover.index < binCount
                ? fftHover.index
                : null;
            const fftHoveredFreq =
              fftHoverIdx !== null ? fftPlotMetrics.freqValues[fftHoverIdx] ?? 0 : null;
            const fftHoverSvgY =
              fftHover !== null ? Math.max(plotTop, Math.min(fftPlotBottom, fftHover.svgY)) : null;

            const fftCursorDb =
              fftHoverSvgY !== null && fftYScale === 'db'
                ? dbMax - ((fftHoverSvgY - plotTop) / fftPlotH) * (dbMax - dbMin)
                : null;
            const fftCursorV =
              fftHoverSvgY !== null && fftYScale === 'linear' && fftPlotMetrics.hasVoltage
                ? fftPlotMetrics.vMaxLin * (1 - (fftHoverSvgY - plotTop) / fftPlotH)
                : null;
            const fftCursorI =
              fftHoverSvgY !== null && fftYScale === 'linear' && fftPlotMetrics.hasCurrent
                ? fftPlotMetrics.iMaxLin * (1 - (fftHoverSvgY - plotTop) / fftPlotH)
                : null;

            const nearestFftTraceId =
              fftHoverIdx !== null && fftHoverSvgY !== null
                ? fftSeries.reduce<{ id: string | null; dist: number }>(
                    (best, item) => {
                      const bin = item.fft.bins[fftHoverIdx];
                      if (!bin) return best;
                      const py = mapFftY(
                        bin.magnitude,
                        bin.magDb,
                        item.trace.unit === 'mA'
                      );
                      const d = Math.abs(py - fftHoverSvgY);
                      return d < best.dist ? { id: item.trace.id, dist: d } : best;
                    },
                    { id: null, dist: Infinity }
                  ).id
                : null;

            if (fftSeries.length === 0) {
              return (
                <div className="flex-1 flex flex-col items-center justify-center p-6 text-center gap-2 text-slate-400 text-xs">
                  <span>
                    Select or unhide at least one voltage or current trace above to compute its FFT harmonic spectrum.
                  </span>
                </div>
              );
            }

            return (
              <div className="p-3 flex flex-col gap-3" data-testid="waveform-fft-view">
                <div className="relative">
                  <svg
                    ref={fftSvgRef}
                    data-testid="waveform-fft-svg"
                    viewBox="0 0 710 310"
                    className="w-full h-[290px] select-none cursor-crosshair"
                    onMouseMove={(e) => {
                      if (binCount < 2) return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      if (rect.width <= 0 || rect.height <= 0) return;
                      const svgX = ((e.clientX - rect.left) / rect.width) * 710;
                      const svgY = ((e.clientY - rect.top) / rect.height) * 310;
                      const clampedX = Math.max(plotLeft, Math.min(plotRight, svgX));
                      const clampedY = Math.max(plotTop, Math.min(fftPlotBottom, svgY));
                      const frac = (clampedX - plotLeft) / plotW;
                      const idx = Math.max(0, Math.min(binCount - 1, Math.round(frac * (binCount - 1))));
                      setFftHover({ index: idx, svgX: clampedX, svgY: clampedY });
                    }}
                    onMouseLeave={() => setFftHover(null)}
                  >
                    <rect x={0} y={0} width={710} height={310} fill="#070c15" rx={6} />
                    <rect
                      x={plotLeft}
                      y={plotTop}
                      width={plotW}
                      height={fftPlotH}
                      fill="#0b1322"
                      stroke="#1e293b"
                    />

                    {(fftYScale === 'db'
                      ? [0, -20, -40, -60, -80, -100]
                      : [0, 0.25, 0.5, 0.75, 1]
                    ).map((tick) => {
                      const yPx =
                        fftYScale === 'db'
                          ? fftPlotBottom - ((tick - dbMin) / (dbMax - dbMin)) * fftPlotH
                          : plotTop + fftPlotH * tick;
                      const vTick = fftPlotMetrics.vMaxLin * (1 - tick);
                      const iTick = fftPlotMetrics.iMaxLin * (1 - tick);
                      return (
                        <g key={`fft-y-${tick}`}>
                          <line
                            x1={plotLeft}
                            y1={yPx}
                            x2={plotRight}
                            y2={yPx}
                            stroke="#1e293b"
                            strokeDasharray="3 3"
                          />
                          {fftYScale === 'db' ? (
                            <text
                              x={plotLeft - 6}
                              y={yPx + 3}
                              textAnchor="end"
                              fill="#94a3b8"
                              fontSize={9}
                              fontFamily="monospace"
                            >
                              {tick} dB
                            </text>
                          ) : (
                            <>
                              {fftPlotMetrics.hasVoltage && (
                                <text
                                  x={plotLeft - 6}
                                  y={yPx + 3}
                                  textAnchor="end"
                                  fill="#94a3b8"
                                  fontSize={9}
                                  fontFamily="monospace"
                                >
                                  {vTick.toFixed(2)} V
                                </text>
                              )}
                              {fftPlotMetrics.hasCurrent && (
                                <text
                                  x={plotRight + 6}
                                  y={yPx + 3}
                                  textAnchor="start"
                                  fill="#fbbf24"
                                  fontSize={9}
                                  fontFamily="monospace"
                                >
                                  {iTick.toFixed(1)}mA
                                </text>
                              )}
                            </>
                          )}
                        </g>
                      );
                    })}

                    {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                      if (binCount === 0) return null;
                      const idx = Math.round(t * (binCount - 1));
                      const xPx = mapFftX(idx);
                      const hz = fftPlotMetrics.freqValues[idx] ?? 0;
                      const label =
                        hz >= 1000
                          ? `${(hz / 1000).toFixed(hz >= 10000 ? 1 : 2)}k`
                          : hz >= 100
                            ? hz.toFixed(0)
                            : hz.toFixed(1);
                      return (
                        <g key={`fft-x-${t}`}>
                          <line
                            x1={xPx}
                            y1={plotTop}
                            x2={xPx}
                            y2={fftPlotBottom}
                            stroke="#162235"
                            strokeDasharray="2 3"
                          />
                          <text
                            x={xPx}
                            y={fftPlotBottom + 13}
                            textAnchor="middle"
                            fill="#94a3b8"
                            fontSize={9}
                            fontFamily="monospace"
                          >
                            {label}
                          </text>
                        </g>
                      );
                    })}

                    <text
                      x={(plotLeft + plotRight) / 2}
                      y={fftPlotBottom + 27}
                      textAnchor="middle"
                      fill="#64748b"
                      fontSize={10}
                      fontFamily="monospace"
                    >
                      Frequency (Hz) · Window: {fftWindow.toUpperCase()} · Record Δf={fftSeries[0].fft.recordResolutionHz.toFixed(1)} Hz · FFT bin={fftSeries[0].fft.fftBinSpacingHz.toFixed(1)} Hz
                    </text>

                    {fftSeries.map(({ trace, color, fft }) => {
                      const isCur = trace.unit === 'mA';
                      const sliceBins = fft.bins.slice(0, binCount);
                      if (sliceBins.length < 2) return null;
                      const pts = sliceBins
                        .map(
                          (b, i) =>
                            `${mapFftX(i).toFixed(1)},${mapFftY(b.magnitude, b.magDb, isCur).toFixed(1)}`
                        )
                        .join(' ');
                      const areaPts = `${plotLeft},${fftPlotBottom} ${pts} ${mapFftX(sliceBins.length - 1).toFixed(1)},${fftPlotBottom}`;
                      return (
                        <g key={`fft-trace-${trace.id}`}>
                          <polygon points={areaPts} fill={color} fillOpacity={0.08} />
                          <polyline
                            fill="none"
                            stroke={color}
                            strokeWidth={1.8}
                            points={pts}
                          />
                        </g>
                      );
                    })}

                    {activeDetail &&
                      activeDetail.fft.harmonics.slice(0, 8).map((h) => {
                        if (h.freqHz > fftPlotMetrics.maxFreqHz + 1e-6) return null;
                        const binIdx = Math.round(h.freqHz / activeDetail.fft.fftBinSpacingHz);
                        if (binIdx < 1 || binIdx >= binCount) return null;
                        const bin = activeDetail.fft.bins[binIdx];
                        if (!bin) return null;
                        const cx = mapFftX(binIdx);
                        const cy = mapFftY(
                          bin.magnitude,
                          bin.magDb,
                          activeDetail.trace.unit === 'mA'
                        );
                        return (
                          <g key={`hmark-${h.order}`} pointerEvents="none">
                            <circle
                              cx={cx}
                              cy={cy}
                              r={3}
                              fill={activeDetail.color}
                              stroke="#070c15"
                              strokeWidth={1}
                            />
                            <text
                              x={cx}
                              y={Math.max(plotTop + 9, cy - 6)}
                              textAnchor="middle"
                              fill="#fde68a"
                              fontSize={8}
                              fontFamily="monospace"
                              fontWeight={600}
                            >
                              H{h.order}
                            </text>
                          </g>
                        );
                      })}

                    {fftHoverIdx !== null && fftHoveredFreq !== null && fftHoverSvgY !== null && (
                      <g pointerEvents="none" data-testid="waveform-fft-crosshair-overlay">
                        <line
                          x1={mapFftX(fftHoverIdx)}
                          y1={plotTop}
                          x2={mapFftX(fftHoverIdx)}
                          y2={fftPlotBottom}
                          stroke="#fbbf24"
                          strokeWidth={1.1}
                          strokeDasharray="3 3"
                          strokeOpacity={0.85}
                        />
                        <line
                          x1={plotLeft}
                          y1={fftHoverSvgY}
                          x2={plotRight}
                          y2={fftHoverSvgY}
                          stroke="#94a3b8"
                          strokeWidth={1}
                          strokeDasharray="3 3"
                          strokeOpacity={0.7}
                        />
                        <circle
                          cx={mapFftX(fftHoverIdx)}
                          cy={fftHoverSvgY}
                          r={3.5}
                          fill="#070c15"
                          stroke="#fbbf24"
                          strokeWidth={1.5}
                        />
                        {fftSeries.map(({ trace, color, fft }) => {
                          const bin = fft.bins[fftHoverIdx];
                          if (!bin) return null;
                          const cy = mapFftY(bin.magnitude, bin.magDb, trace.unit === 'mA');
                          const isNearest = trace.id === nearestFftTraceId;
                          return (
                            <g key={`fft-snap-${trace.id}`}>
                              {isNearest && (
                                <circle
                                  cx={mapFftX(fftHoverIdx)}
                                  cy={cy}
                                  r={6.5}
                                  fill="none"
                                  stroke={color}
                                  strokeOpacity={0.5}
                                  strokeWidth={1.5}
                                />
                              )}
                              <circle
                                cx={mapFftX(fftHoverIdx)}
                                cy={cy}
                                r={isNearest ? 4 : 3}
                                fill={color}
                                stroke="#070c15"
                                strokeWidth={1.3}
                              />
                            </g>
                          );
                        })}

                        {(fftCursorDb !== null || fftCursorV !== null) && (
                          <g>
                            <rect
                              x={4}
                              y={Math.max(plotTop, Math.min(fftPlotBottom - 14, fftHoverSvgY - 7))}
                              width={plotLeft - 8}
                              height={14}
                              rx={2}
                              fill="#0f172a"
                              stroke="#fbbf24"
                              strokeWidth={0.8}
                            />
                            <text
                              x={plotLeft - 7}
                              y={Math.max(plotTop + 10, Math.min(fftPlotBottom - 4, fftHoverSvgY + 3))}
                              textAnchor="end"
                              fill="#fef3c7"
                              fontSize={8}
                              fontFamily="monospace"
                            >
                              {fftCursorDb !== null
                                ? `${fftCursorDb.toFixed(1)}dB`
                                : `${(fftCursorV ?? 0).toFixed(2)}V`}
                            </text>
                          </g>
                        )}
                        {fftCursorI !== null && (
                          <g>
                            <rect
                              x={plotRight + 3}
                              y={Math.max(plotTop, Math.min(fftPlotBottom - 14, fftHoverSvgY - 7))}
                              width={56}
                              height={14}
                              rx={2}
                              fill="#0f172a"
                              stroke="#fbbf24"
                              strokeWidth={0.8}
                            />
                            <text
                              x={plotRight + 6}
                              y={Math.max(plotTop + 10, Math.min(fftPlotBottom - 4, fftHoverSvgY + 3))}
                              textAnchor="start"
                              fill="#fef3c7"
                              fontSize={8.5}
                              fontFamily="monospace"
                            >
                              {fftCursorI.toFixed(1)}mA
                            </text>
                          </g>
                        )}
                        <g>
                          <rect
                            x={Math.max(plotLeft, Math.min(plotRight - 76, mapFftX(fftHoverIdx) - 38))}
                            y={fftPlotBottom + 2}
                            width={76}
                            height={14}
                            rx={2}
                            fill="#0f172a"
                            stroke="#fbbf24"
                            strokeWidth={0.8}
                          />
                          <text
                            x={Math.max(plotLeft + 38, Math.min(plotRight - 38, mapFftX(fftHoverIdx)))}
                            y={fftPlotBottom + 12}
                            textAnchor="middle"
                            fill="#fef3c7"
                            fontSize={8.5}
                            fontFamily="monospace"
                          >
                            {formatSiUnit(fftHoveredFreq, 'Hz')}
                          </text>
                        </g>
                      </g>
                    )}
                  </svg>

                  {fftHoverIdx !== null && fftHoveredFreq !== null && (
                    <div
                      data-testid="waveform-fft-tooltip"
                      className="pointer-events-none absolute z-20 rounded-md border border-slate-700 bg-[#0b1322]/95 px-2.5 py-2 shadow-xl backdrop-blur-sm text-[11px] font-mono tabular-nums text-slate-100 min-w-[225px]"
                      style={{
                        ...(mapFftX(fftHoverIdx) / 710 > 0.56
                          ? { right: `${(1 - mapFftX(fftHoverIdx) / 710) * 100 + 2}%` }
                          : { left: `${(mapFftX(fftHoverIdx) / 710) * 100 + 2}%` }),
                        top: `${Math.max(4, Math.min(54, ((fftHoverSvgY ?? plotTop + 20) / 310) * 100 - 6))}%`,
                      }}
                    >
                      <div className="flex items-center justify-between gap-3 border-b border-slate-800 pb-1 mb-1 text-[10.5px]">
                        <span className="font-semibold text-amber-300">
                          Freq: {formatSiUnit(fftHoveredFreq, 'Hz')}
                          {activeDetail?.fft.bins[fftHoverIdx]?.harmonicOrder
                            ? ` (H${activeDetail.fft.bins[fftHoverIdx].harmonicOrder})`
                            : fftHoverIdx === 0
                              ? ' (DC)'
                              : ''}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {fftCursorDb !== null
                            ? `${fftCursorDb.toFixed(1)} dB`
                            : fftCursorV !== null
                              ? `${fftCursorV.toFixed(3)} V`
                              : fftCursorI !== null
                                ? `${fftCursorI.toFixed(2)} mA`
                                : `Bin #${fftHoverIdx}`}
                        </span>
                      </div>
                      <div className="space-y-0.5">
                        {fftSeries.map(({ trace, color, fft }) => {
                          const bin = fft.bins[fftHoverIdx];
                          if (!bin) return null;
                          const pct =
                            fft.fundamentalPeakMag > 1e-9
                              ? (bin.magnitude / fft.fundamentalPeakMag) * 100
                              : 0;
                          const isNearest = trace.id === nearestFftTraceId;
                          return (
                            <div
                              key={`fft-tt-${trace.id}`}
                              className={`flex items-center justify-between gap-3 leading-tight ${
                                isNearest ? 'text-white font-semibold' : 'text-slate-300'
                              }`}
                            >
                              <span className="inline-flex items-center gap-1.5 truncate max-w-[120px]">
                                <span
                                  className="w-2 h-2 rounded-xs shrink-0"
                                  style={{ backgroundColor: color }}
                                />
                                <span className="truncate">{trace.label}</span>
                              </span>
                              <span className="font-semibold text-slate-50 shrink-0">
                                {formatSiUnit(bin.magnitude, trace.unit)} · {bin.dbv.toFixed(1)}{' '}
                                {trace.unit === 'mA' ? 'dBA' : 'dBV'} · ∠{bin.phaseDeg.toFixed(1)}°
                                {pct >= 0.1 && fftHoverIdx > 0 ? ` (${pct.toFixed(1)}%)` : ''}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Dedicated Total Harmonic Distortion (THD) Summary Gauge Widget */}
                {activeDetail && (() => {
                  const fft = activeDetail.fft;
                  const tr = activeDetail.trace;
                  const gaugeFrac = mapThdToGaugeFraction(fft.thdPct);
                  const cx = 90;
                  const cy = 84;
                  const r = 64;
                  const arcSegment = (f0: number, f1: number, rad: number) => {
                    const a0 = Math.PI * (1 - f0);
                    const a1 = Math.PI * (1 - f1);
                    const x0 = cx + rad * Math.cos(a0);
                    const y0 = cy - rad * Math.sin(a0);
                    const x1 = cx + rad * Math.cos(a1);
                    const y1 = cy - rad * Math.sin(a1);
                    const largeArc = f1 - f0 > 0.5 ? 1 : 0;
                    return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${rad} ${rad} 0 ${largeArc} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
                  };
                  const needleTheta = Math.PI * (1 - gaugeFrac);
                  const nx = cx + (r - 12) * Math.cos(needleTheta);
                  const ny = cy - (r - 12) * Math.sin(needleTheta);
                  const accentColor =
                    fft.thdRating === 'clean'
                      ? '#10b981'
                      : fft.thdRating === 'moderate'
                        ? '#f59e0b'
                        : '#f43f5e';
                  const ratingLabel =
                    fft.fundamentalHz <= 0
                      ? 'DC Signal (No AC)'
                      : fft.thdRating === 'clean'
                        ? 'Clean (< 5% IEEE 519)'
                        : fft.thdRating === 'moderate'
                          ? 'Moderate (5–15%)'
                          : 'High Distortion (> 15%)';
                  const ratingBadgeClass =
                    fft.thdRating === 'clean'
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                      : fft.thdRating === 'moderate'
                        ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                        : 'border-rose-500/40 bg-rose-500/15 text-rose-300';
                  const topHarmonics = fft.harmonics
                    .filter((h) => h.order >= 2 && h.pctOfFundamental >= 0.05)
                    .sort((a, b) => b.pctOfFundamental - a.pctOfFundamental)
                    .slice(0, 4);

                  return (
                    <div
                      data-testid="waveform-fft-thd-gauge"
                      className="rounded-lg border border-slate-800 bg-[#0b1322] p-3 flex flex-col sm:flex-row items-center gap-4"
                    >
                      <div className="flex flex-col items-center shrink-0">
                        <svg
                          data-testid="thd-gauge-arc"
                          viewBox="0 0 180 104"
                          className="w-[180px] h-[104px] select-none"
                          aria-label={`Total Harmonic Distortion ${fft.thdPct.toFixed(2)} percent`}
                        >
                          <path
                            d={arcSegment(0, 1 / 3, r)}
                            fill="none"
                            stroke="#10b981"
                            strokeOpacity={0.22}
                            strokeWidth={10}
                            strokeLinecap="butt"
                          />
                          <path
                            d={arcSegment(1 / 3, 2 / 3, r)}
                            fill="none"
                            stroke="#f59e0b"
                            strokeOpacity={0.22}
                            strokeWidth={10}
                            strokeLinecap="butt"
                          />
                          <path
                            d={arcSegment(2 / 3, 1, r)}
                            fill="none"
                            stroke="#f43f5e"
                            strokeOpacity={0.22}
                            strokeWidth={10}
                            strokeLinecap="butt"
                          />
                          {gaugeFrac > 0.002 && (
                            <path
                              d={arcSegment(0, gaugeFrac, r)}
                              fill="none"
                              stroke={accentColor}
                              strokeWidth={10}
                              strokeLinecap="round"
                            />
                          )}
                          {[
                            { frac: 0, label: '0%' },
                            { frac: 1 / 3, label: '5%' },
                            { frac: 2 / 3, label: '15%' },
                            { frac: 1, label: '100%' },
                          ].map((tk) => {
                            const ang = Math.PI * (1 - tk.frac);
                            const tx = cx + (r + 12) * Math.cos(ang);
                            const ty = cy - (r + 12) * Math.sin(ang);
                            return (
                              <text
                                key={`thd-tk-${tk.label}`}
                                x={tx}
                                y={ty + 3}
                                textAnchor="middle"
                                fill="#64748b"
                                fontSize={8}
                                fontFamily="monospace"
                              >
                                {tk.label}
                              </text>
                            );
                          })}
                          <line
                            x1={cx}
                            y1={cy}
                            x2={nx}
                            y2={ny}
                            stroke="#f8fafc"
                            strokeWidth={2}
                            strokeLinecap="round"
                          />
                          <circle cx={cx} cy={cy} r={4.5} fill={accentColor} stroke="#0b1322" strokeWidth={1.5} />
                          <text
                            x={cx}
                            y={cy - 18}
                            textAnchor="middle"
                            fill="#f8fafc"
                            fontSize={16}
                            fontWeight={700}
                            fontFamily="monospace"
                          >
                            {fft.thdPct.toFixed(2)}%
                          </text>
                          <text
                            x={cx}
                            y={cy + 15}
                            textAnchor="middle"
                            fill="#94a3b8"
                            fontSize={8.5}
                            fontFamily="monospace"
                          >
                            TOTAL HARMONIC DISTORTION
                          </text>
                        </svg>
                      </div>

                      <div className="flex-1 w-full min-w-0 font-mono tabular-nums space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-1.5">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                            <span
                              className="w-2.5 h-2.5 rounded-xs shrink-0"
                              style={{ backgroundColor: activeDetail.color }}
                            />
                            <span>THD Summary — {tr.label}</span>
                          </div>
                          <span
                            data-testid="thd-gauge-rating-badge"
                            className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${ratingBadgeClass}`}
                          >
                            {ratingLabel}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                          <div className="rounded bg-[#070c15] border border-slate-800/80 px-2 py-1.5">
                            <div className="text-[9.5px] text-slate-400">THD (dB)</div>
                            <div className="font-semibold text-amber-300">
                              {fft.thdDb.toFixed(1)} dB
                            </div>
                          </div>
                          <div className="rounded bg-[#070c15] border border-slate-800/80 px-2 py-1.5">
                            <div className="text-[9.5px] text-slate-400">Harmonics RMS</div>
                            <div className="font-semibold text-sky-300">
                              {formatSiUnit(fft.harmonicRms, tr.unit)}
                            </div>
                          </div>
                          <div className="rounded bg-[#070c15] border border-slate-800/80 px-2 py-1.5">
                            <div className="text-[9.5px] text-slate-400">Fundamental RMS</div>
                            <div className="font-semibold text-emerald-300">
                              {formatSiUnit(fft.fundamentalRms, tr.unit)}
                            </div>
                          </div>
                          <div className="rounded bg-[#070c15] border border-slate-800/80 px-2 py-1.5">
                            <div className="text-[9.5px] text-slate-400">Dominant Spur</div>
                            <div className="font-semibold text-rose-300">
                              {fft.dominantHarmonicOrder !== null
                                ? `H${fft.dominantHarmonicOrder} (${fft.dominantHarmonicPct.toFixed(1)}%)`
                                : 'None'}
                            </div>
                          </div>
                        </div>

                        {topHarmonics.length > 0 && (
                          <div className="space-y-1">
                            <div className="text-[9.5px] text-slate-400 flex items-center justify-between">
                              <span>Top Harmonic Contributors (% of H1)</span>
                              <span>f₁ = {formatSiUnit(fft.fundamentalHz, 'Hz')}</span>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {topHarmonics.map((h) => (
                                <span
                                  key={`thd-contrib-${h.order}`}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-[10px] text-slate-200"
                                >
                                  <span className="text-amber-300 font-semibold">H{h.order}</span>
                                  <span>{h.pctOfFundamental.toFixed(1)}%</span>
                                  <span className="text-slate-500">({h.dbRelative.toFixed(1)}dB)</span>
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}

                {/* Per-Trace Fundamental & THD Summary Cards */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {fftSeries.map(({ trace, color, fft }) => {
                    const isActiveDetail = activeDetail?.trace.id === trace.id;
                    return (
                      <button
                        key={`fft-card-${trace.id}`}
                        type="button"
                        onClick={() => setFftDetailTraceId(trace.id)}
                        className={`text-left rounded border p-2.5 transition-colors cursor-pointer font-mono tabular-nums ${
                          isActiveDetail
                            ? 'border-amber-500/60 bg-[#0e172a]'
                            : 'border-slate-800 bg-[#0b1322] hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                            <span
                              className="w-2.5 h-2.5 rounded-xs shrink-0"
                              style={{ backgroundColor: color }}
                            />
                            <span>{trace.label}</span>
                          </span>
                          <span className="text-[11px] font-semibold text-amber-300">
                            THD {fft.thdPct.toFixed(2)}%
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-2 text-[10.5px] text-slate-300">
                          <div>
                            <div className="text-slate-500 text-[9.5px]">Fundamental f₁</div>
                            <div className="text-sky-300 font-semibold">
                              {fft.fundamentalHz > 0 ? formatSiUnit(fft.fundamentalHz, 'Hz') : 'DC Only'}
                            </div>
                          </div>
                          <div>
                            <div className="text-slate-500 text-[9.5px]">H1 Peak / RMS</div>
                            <div className="text-emerald-300">
                              {formatSiUnit(fft.fundamentalPeakMag, trace.unit)} / {formatSiUnit(fft.fundamentalRms, trace.unit)}
                            </div>
                          </div>
                          <div>
                            <div className="text-slate-500 text-[9.5px]">DC · Δf</div>
                            <div className="text-slate-200">
                              {formatSiUnit(fft.dcSigned, trace.unit)} · Record Δf {fft.recordResolutionHz.toFixed(1)}Hz
                            </div>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Harmonic Breakdown Table */}
                {activeDetail && (
                  <div
                    data-testid="waveform-fft-harmonics-table"
                    className="rounded border border-slate-800 bg-[#0b1322] p-2.5 overflow-x-auto"
                  >
                    <div className="flex items-center justify-between mb-1.5 text-[11px] font-mono">
                      <span className="font-semibold text-amber-300">
                        Harmonic Spectrum — {activeDetail.trace.label}
                      </span>
                      <span className="text-slate-400 text-[10px]">
                        fs = {formatSiUnit(activeDetail.fft.sampleRateHz, 'Hz')} · Noise Floor ≈ {activeDetail.fft.noiseFloorDb.toFixed(1)} dB · Phase ref: cos(ωt)
                      </span>
                    </div>
                    <table className="w-full text-left font-mono tabular-nums text-[11px]">
                      <thead>
                        <tr className="border-b border-slate-800 text-slate-400">
                          <th className="py-1 pr-2">Harmonic</th>
                          <th className="py-1 pr-2 text-right">Frequency</th>
                          <th className="py-1 pr-2 text-right">Peak</th>
                          <th className="py-1 pr-2 text-right">RMS</th>
                          <th className="py-1 pr-2 text-right">
                            {activeDetail.trace.unit === 'mA' ? 'dBA' : 'dBV'}
                          </th>
                          <th className="py-1 pr-2 text-right">Phase (°)</th>
                          <th className="py-1 pr-2 text-right">% of H1</th>
                          <th className="py-1 text-right">dBc</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr className="border-b border-slate-800/60">
                          <td className="py-1 pr-2 font-semibold text-slate-300">DC (0 Hz)</td>
                          <td className="py-1 pr-2 text-right text-slate-400">0.00 Hz</td>
                          <td className="py-1 pr-2 text-right text-sky-300">
                            {formatSiUnit(activeDetail.fft.dcSigned, activeDetail.trace.unit)}
                          </td>
                          <td className="py-1 pr-2 text-right text-slate-300">
                            {formatSiUnit(activeDetail.fft.dcMagnitude, activeDetail.trace.unit)}
                          </td>
                          <td className="py-1 pr-2 text-right text-violet-300">
                            {activeDetail.fft.dcDbv.toFixed(2)}{' '}
                            {activeDetail.trace.unit === 'mA' ? 'dBA' : 'dBV'}
                          </td>
                          <td className="py-1 pr-2 text-right text-cyan-300">
                            {activeDetail.fft.dcSigned >= 0 ? '0.0°' : '180.0°'}
                          </td>
                          <td className="py-1 pr-2 text-right text-slate-400">
                            {activeDetail.fft.fundamentalPeakMag > 1e-9
                              ? `${((activeDetail.fft.dcMagnitude / activeDetail.fft.fundamentalPeakMag) * 100).toFixed(1)}%`
                              : '—'}
                          </td>
                          <td className="py-1 text-right text-slate-400">—</td>
                        </tr>
                        {activeDetail.fft.harmonics.slice(0, 16).map((h) => (
                          <tr key={`hrow-${h.order}`} className="border-b border-slate-800/60">
                            <td className="py-1 pr-2 font-semibold text-amber-200">
                              H{h.order} {h.order === 1 ? '(f₁)' : ''}
                            </td>
                            <td className="py-1 pr-2 text-right text-slate-200">
                              {formatSiUnit(h.freqHz, 'Hz')}
                            </td>
                            <td className="py-1 pr-2 text-right text-sky-300">
                              {formatSiUnit(h.magnitude, activeDetail.trace.unit)}
                            </td>
                            <td className="py-1 pr-2 text-right text-emerald-300">
                              {formatSiUnit(h.rms, activeDetail.trace.unit)}
                            </td>
                            <td className="py-1 pr-2 text-right text-violet-300">
                              {h.amplitudeDbv.toFixed(2)}{' '}
                              {activeDetail.trace.unit === 'mA' ? 'dBA' : 'dBV'}
                            </td>
                            <td
                              className="py-1 pr-2 text-right text-cyan-300"
                              title={
                                h.order === 1
                                  ? 'Fundamental reference phase'
                                  : `Relative to H1: ${h.phaseRelativeDeg >= 0 ? '+' : ''}${h.phaseRelativeDeg.toFixed(1)}°`
                              }
                            >
                              {h.phaseDeg.toFixed(1)}°
                            </td>
                            <td className="py-1 pr-2 text-right text-slate-200">
                              {h.pctOfFundamental.toFixed(2)}%
                            </td>
                            <td className="py-1 text-right text-amber-300">
                              {h.dbRelative.toFixed(1)} dB
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })()
        ) : isOpMode ? (
          /* DC Operating Point Quick Table in Waveforms Tab */
          <div className="p-4 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="rounded border border-slate-800 bg-[#0b1322] p-3">
                <div className="text-xs font-mono font-semibold text-sky-400 mb-2">
                  DC NODE VOLTAGES (REF NODE 0 = 0.000 V)
                </div>
                <table className="w-full text-left font-mono tabular-nums text-[11px]">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th className="py-1">Node</th>
                      <th className="py-1 text-right">Voltage</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(result.dcOp.nodeVoltages).map(([node, volts]) => (
                      <tr key={node} className="border-b border-slate-800/60">
                        <td className="py-1 text-slate-200">V({node})</td>
                        <td className="py-1 text-right text-emerald-300">
                          {formatSiUnit(volts, 'V')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="rounded border border-slate-800 bg-[#0b1322] p-3">
                <div className="text-xs font-mono font-semibold text-amber-400 mb-2">
                  BRANCH CURRENTS &amp; TERMINAL DROPS (+ ENTERS PIN 1)
                </div>
                <table className="w-full text-left font-mono tabular-nums text-[11px]">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th className="py-1">Device</th>
                      <th className="py-1 text-right">Current</th>
                      <th className="py-1 text-right">Drop</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(result.dcOp.branchCurrents).map(([ref, amps]) => (
                      <tr key={ref} className="border-b border-slate-800/60">
                        <td className="py-1 text-slate-200">{ref}</td>
                        <td className="py-1 text-right text-amber-300">
                          {formatSiUnit(amps, 'A')}
                        </td>
                        <td className="py-1 text-right text-sky-300">
                          {formatSiUnit(result.dcOp.deviceVoltages[ref] ?? 0, 'V')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : (
          /* Time / DC / AC Plot with Zoom, Pan, Dual Cursors & 2D Crosshair */
          <div className="p-3 flex flex-col gap-3">
            <div className="relative">
              <svg
                ref={svgRef}
                data-testid="waveform-probe-svg"
                viewBox="0 0 710 310"
                className={`w-full h-[290px] select-none ${isZoomed ? 'cursor-grab' : 'cursor-crosshair'}`}
                onWheel={(e) => {
                  if (xValues.length < 4) return;
                  e.preventDefault();
                  const rect = e.currentTarget.getBoundingClientRect();
                  const svgX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 710;
                  const anchorFrac = Math.max(0, Math.min(1, (svgX - plotLeft) / plotW));
                  zoomBy(e.deltaY < 0 ? 0.8 : 1.25, anchorFrac);
                }}
                onMouseDown={(e) => {
                  if (e.button !== 0 || xValues.length < 2) return;
                  panDragRef.current = {
                    active: true,
                    startClientX: e.clientX,
                    startRange: zoomRange,
                    moved: false,
                  };
                }}
                onMouseMove={(e) => {
                  if (xValues.length < 2) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  if (rect.width <= 0 || rect.height <= 0) return;

                  if (panDragRef.current?.active && isZoomed) {
                    const dxClient = e.clientX - panDragRef.current.startClientX;
                    if (Math.abs(dxClient) > 4) {
                      panDragRef.current.moved = true;
                      const [lo0, hi0] = panDragRef.current.startRange;
                      const span = hi0 - lo0;
                      const shift = -(dxClient / (rect.width * (plotW / 710))) * span;
                      let nLo = lo0 + shift;
                      let nHi = hi0 + shift;
                      if (nLo < 0) {
                        nLo = 0;
                        nHi = span;
                      }
                      if (nHi > 1) {
                        nHi = 1;
                        nLo = 1 - span;
                      }
                      setZoomRange([nLo, nHi]);
                    }
                  }

                  const svgX = ((e.clientX - rect.left) / rect.width) * 710;
                  const svgY = ((e.clientY - rect.top) / rect.height) * 310;
                  const clampedX = Math.max(plotLeft, Math.min(plotRight, svgX));
                  const maxY = isAcMode && acShowPhase ? 294 : plotBottom;
                  const clampedY = Math.max(plotTop, Math.min(maxY, svgY));
                  const idx = findNearestWaveformSampleIndex(
                    xValues,
                    clampedX,
                    plotLeft,
                    plotW,
                    Boolean(result.xLogScale),
                    zoomStartIdx,
                    zoomEndIdx
                  );
                  setHoverState({ index: idx, svgX: clampedX, svgY: clampedY });
                }}
                onMouseUp={(e) => {
                  const wasMoved = panDragRef.current?.moved;
                  panDragRef.current = null;
                  if (!wasMoved && cursorsEnabled && xValues.length >= 2) {
                    const rect = e.currentTarget.getBoundingClientRect();
                    if (rect.width > 0) {
                      const svgX = ((e.clientX - rect.left) / rect.width) * 710;
                      const clampedX = Math.max(plotLeft, Math.min(plotRight, svgX));
                      const idx = findNearestWaveformSampleIndex(
                        xValues,
                        clampedX,
                        plotLeft,
                        plotW,
                        Boolean(result.xLogScale),
                        zoomStartIdx,
                        zoomEndIdx
                      );
                      if (nextCursorSlot === 1) {
                        setCursor1Idx(idx);
                        setNextCursorSlot(2);
                      } else {
                        setCursor2Idx(idx);
                        setNextCursorSlot(1);
                      }
                    }
                  }
                }}
                onMouseLeave={() => {
                  panDragRef.current = null;
                  setHoverState(null);
                }}
              >
                <rect x={0} y={0} width={710} height={310} fill="#070c15" rx={6} />
                <rect
                  x={plotLeft}
                  y={plotTop}
                  width={plotW}
                  height={plotH}
                  fill="#0b1322"
                  stroke="#1e293b"
                />

                {/* Primary Y Grid + Labels */}
                {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                  const yPx = plotTop + plotH * t;
                  const vVal = yVMax - t * (yVMax - yVMin);
                  const iVal = yIMax - t * (yIMax - yIMin);
                  return (
                    <g key={t}>
                      <line
                        x1={plotLeft}
                        y1={yPx}
                        x2={plotRight}
                        y2={yPx}
                        stroke="#1e293b"
                        strokeDasharray="3 3"
                      />
                      {voltageTraces.length > 0 && (
                        <text
                          x={plotLeft - 6}
                          y={yPx + 3}
                          textAnchor="end"
                          fill="#94a3b8"
                          fontSize={9}
                          fontFamily="monospace"
                        >
                          {vVal.toFixed(2)}
                        </text>
                      )}
                      {currentTraces.length > 0 && (
                        <text
                          x={plotRight + 6}
                          y={yPx + 3}
                          textAnchor="start"
                          fill="#fbbf24"
                          fontSize={9}
                          fontFamily="monospace"
                        >
                          {iVal.toFixed(1)}mA
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* X-axis tick labels across zoomed span */}
                {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                  if (xValues.length === 0) return null;
                  const idx = Math.round(zoomStartIdx + t * (zoomEndIdx - zoomStartIdx));
                  const xPx = mapX(idx);
                  const val = xValues[idx];
                  const label =
                    result.xLogScale && val >= 1000
                      ? `${(val / 1000).toFixed(val >= 10000 ? 0 : 1)}k`
                      : val.toFixed(val >= 100 ? 0 : 2);
                  return (
                    <g key={`x-${t}`}>
                      <line
                        x1={xPx}
                        y1={plotTop}
                        x2={xPx}
                        y2={plotBottom}
                        stroke="#162235"
                        strokeDasharray="2 3"
                      />
                      <text
                        x={xPx}
                        y={plotBottom + 13}
                        textAnchor="middle"
                        fill="#94a3b8"
                        fontSize={9}
                        fontFamily="monospace"
                      >
                        {label}
                      </text>
                    </g>
                  );
                })}

                <text
                  x={(plotLeft + plotRight) / 2}
                  y={plotBottom + 27}
                  textAnchor="middle"
                  fill="#64748b"
                  fontSize={10}
                  fontFamily="monospace"
                >
                  {result.xLabel} ({result.xUnit})
                  {isZoomed ? ' · Zoomed (wheel to zoom, drag to pan)' : ''}
                </text>
                {voltageTraces.length > 0 && (
                  <text
                    x={12}
                    y={plotTop + 10}
                    fill="#38bdf8"
                    fontSize={9}
                    fontFamily="monospace"
                  >
                    {isAcMode ? 'dB' : 'V'}
                  </text>
                )}

                {/* Clipped Waveform Polylines */}
                <defs>
                  <clipPath id="waveform-plot-clip">
                    <rect x={plotLeft} y={plotTop} width={plotW} height={plotH} />
                  </clipPath>
                </defs>
                <g clipPath="url(#waveform-plot-clip)">
                  {visibleTraces.map((tr) => {
                    const colorIdx = selectedTraces.findIndex((s) => s.id === tr.id);
                    const color = getTraceColor(tr.id, colorIdx);
                    const scale = isAcMode && tr.magDb ? 1 : getTraceScale(tr.id);
                    const arr = isAcMode && tr.magDb ? tr.magDb : tr.values;
                    if (arr.length < 2) return null;
                    const pts: string[] = [];
                    for (let i = zoomStartIdx; i <= Math.min(arr.length - 1, zoomEndIdx); i++) {
                      pts.push(`${mapX(i).toFixed(1)},${mapYPrimary(arr[i] * scale, tr).toFixed(1)}`);
                    }
                    return (
                      <polyline
                        key={tr.id}
                        fill="none"
                        stroke={color}
                        strokeWidth={2}
                        points={pts.join(' ')}
                      />
                    );
                  })}
                </g>

                {/* AC Phase Subplot */}
                {isAcMode && acShowPhase && (
                  <g>
                    <rect
                      x={plotLeft}
                      y={248}
                      width={plotW}
                      height={46}
                      fill="#09101d"
                      stroke="#1e293b"
                    />
                    <text x={plotLeft - 6} y={258} textAnchor="end" fill="#64748b" fontSize={8} fontFamily="monospace">
                      +90°
                    </text>
                    <text x={plotLeft - 6} y={274} textAnchor="end" fill="#64748b" fontSize={8} fontFamily="monospace">
                      0°
                    </text>
                    <text x={plotLeft - 6} y={291} textAnchor="end" fill="#64748b" fontSize={8} fontFamily="monospace">
                      -180°
                    </text>
                    {visibleTraces.map((tr) => {
                      if (!tr.phaseDeg || tr.phaseDeg.length < 2) return null;
                      const colorIdx = selectedTraces.findIndex((s) => s.id === tr.id);
                      const color = getTraceColor(tr.id, colorIdx);
                      const pts: string[] = [];
                      for (let i = zoomStartIdx; i <= Math.min(tr.phaseDeg.length - 1, zoomEndIdx); i++) {
                        const norm = (tr.phaseDeg[i] - -180) / 270;
                        const y = 294 - Math.max(0, Math.min(1, norm)) * 46;
                        pts.push(`${mapX(i).toFixed(1)},${y.toFixed(1)}`);
                      }
                      return (
                        <polyline
                          key={`${tr.id}-phase`}
                          fill="none"
                          stroke={color}
                          strokeWidth={1.5}
                          strokeDasharray="4 2"
                          points={pts.join(' ')}
                        />
                      );
                    })}
                  </g>
                )}

                {/* Dual Cursors C1 & C2 */}
                {c1Valid && cursor1Idx !== null && cursor1Idx >= zoomStartIdx && cursor1Idx <= zoomEndIdx && (
                  <g pointerEvents="none">
                    <line
                      x1={mapX(cursor1Idx)}
                      y1={plotTop}
                      x2={mapX(cursor1Idx)}
                      y2={plotBottom}
                      stroke="#10b981"
                      strokeWidth={1.3}
                      strokeDasharray="5 3"
                    />
                    <text
                      x={mapX(cursor1Idx) + 3}
                      y={plotTop + 11}
                      fill="#10b981"
                      fontSize={9}
                      fontWeight={700}
                      fontFamily="monospace"
                    >
                      C1
                    </text>
                  </g>
                )}
                {c2Valid && cursor2Idx !== null && cursor2Idx >= zoomStartIdx && cursor2Idx <= zoomEndIdx && (
                  <g pointerEvents="none">
                    <line
                      x1={mapX(cursor2Idx)}
                      y1={plotTop}
                      x2={mapX(cursor2Idx)}
                      y2={plotBottom}
                      stroke="#f59e0b"
                      strokeWidth={1.3}
                      strokeDasharray="5 3"
                    />
                    <text
                      x={mapX(cursor2Idx) + 3}
                      y={plotTop + 11}
                      fill="#f59e0b"
                      fontSize={9}
                      fontWeight={700}
                      fontFamily="monospace"
                    >
                      C2
                    </text>
                  </g>
                )}

                {/* Interactive 2D Crosshair, Trace Snap Markers & Axis Coordinate Tags */}
                {hoverIndex !== null && hoveredXVal !== null && (
                  <g pointerEvents="none" data-testid="waveform-crosshair-overlay">
                    <line
                      x1={mapX(hoverIndex)}
                      y1={plotTop}
                      x2={mapX(hoverIndex)}
                      y2={isAcMode && acShowPhase ? 294 : plotBottom}
                      stroke="#38bdf8"
                      strokeWidth={1.1}
                      strokeDasharray="3 3"
                      strokeOpacity={0.85}
                    />
                    {hoverSvgY !== null && (
                      <line
                        x1={plotLeft}
                        y1={inPhaseSubplot ? hoverSvgY : mainHoverY!}
                        x2={plotRight}
                        y2={inPhaseSubplot ? hoverSvgY : mainHoverY!}
                        stroke="#94a3b8"
                        strokeWidth={1}
                        strokeDasharray="3 3"
                        strokeOpacity={0.7}
                      />
                    )}
                    {hoverSvgY !== null && (
                      <circle
                        cx={mapX(hoverIndex)}
                        cy={inPhaseSubplot ? hoverSvgY : mainHoverY!}
                        r={3.5}
                        fill="#070c15"
                        stroke="#38bdf8"
                        strokeWidth={1.5}
                      />
                    )}

                    {visibleTraces.map((tr) => {
                      const arr = isAcMode && tr.magDb ? tr.magDb : tr.values;
                      if (hoverIndex >= arr.length) return null;
                      const colorIdx = selectedTraces.findIndex((s) => s.id === tr.id);
                      const color = getTraceColor(tr.id, colorIdx);
                      const scale = isAcMode && tr.magDb ? 1 : getTraceScale(tr.id);
                      const cy = mapYPrimary(arr[hoverIndex] * scale, tr);
                      const isNearest = tr.id === nearestTraceId;
                      return (
                        <g key={`snap-${tr.id}`}>
                          {isNearest && (
                            <circle
                              cx={mapX(hoverIndex)}
                              cy={cy}
                              r={6.5}
                              fill="none"
                              stroke={color}
                              strokeOpacity={0.5}
                              strokeWidth={1.5}
                            />
                          )}
                          <circle
                            cx={mapX(hoverIndex)}
                            cy={cy}
                            r={isNearest ? 4 : 3}
                            fill={color}
                            stroke="#070c15"
                            strokeWidth={1.4}
                          />
                          {isAcMode && acShowPhase && tr.phaseDeg && hoverIndex < tr.phaseDeg.length && (
                            <circle
                              cx={mapX(hoverIndex)}
                              cy={
                                294 -
                                Math.max(0, Math.min(1, (tr.phaseDeg[hoverIndex] - -180) / 270)) *
                                  46
                              }
                              r={2.8}
                              fill={color}
                              stroke="#070c15"
                              strokeWidth={1.2}
                            />
                          )}
                        </g>
                      );
                    })}

                    {cursorVoltageCoord !== null && mainHoverY !== null && !inPhaseSubplot && (
                      <g>
                        <rect
                          x={4}
                          y={Math.max(plotTop, Math.min(plotBottom - 14, mainHoverY - 7))}
                          width={plotLeft - 8}
                          height={14}
                          rx={2}
                          fill="#0f172a"
                          stroke="#38bdf8"
                          strokeWidth={0.8}
                        />
                        <text
                          x={plotLeft - 7}
                          y={Math.max(plotTop + 10, Math.min(plotBottom - 4, mainHoverY + 3))}
                          textAnchor="end"
                          fill="#e0f2fe"
                          fontSize={8.5}
                          fontFamily="monospace"
                        >
                          {cursorVoltageCoord.toFixed(2)}
                        </text>
                      </g>
                    )}

                    {cursorCurrentCoord !== null && mainHoverY !== null && !inPhaseSubplot && (
                      <g>
                        <rect
                          x={plotRight + 3}
                          y={Math.max(plotTop, Math.min(plotBottom - 14, mainHoverY - 7))}
                          width={56}
                          height={14}
                          rx={2}
                          fill="#0f172a"
                          stroke="#fbbf24"
                          strokeWidth={0.8}
                        />
                        <text
                          x={plotRight + 6}
                          y={Math.max(plotTop + 10, Math.min(plotBottom - 4, mainHoverY + 3))}
                          textAnchor="start"
                          fill="#fef3c7"
                          fontSize={8.5}
                          fontFamily="monospace"
                        >
                          {cursorCurrentCoord.toFixed(1)}mA
                        </text>
                      </g>
                    )}

                    <g>
                      <rect
                        x={Math.max(plotLeft, Math.min(plotRight - 72, mapX(hoverIndex) - 36))}
                        y={plotBottom + 2}
                        width={72}
                        height={14}
                        rx={2}
                        fill="#0f172a"
                        stroke="#38bdf8"
                        strokeWidth={0.8}
                      />
                      <text
                        x={Math.max(plotLeft + 36, Math.min(plotRight - 36, mapX(hoverIndex)))}
                        y={plotBottom + 12}
                        textAnchor="middle"
                        fill="#e0f2fe"
                        fontSize={8.5}
                        fontFamily="monospace"
                      >
                        {formatSiUnit(hoveredXVal, result.xUnit)}
                      </text>
                    </g>
                  </g>
                )}
              </svg>

              {/* Floating Crosshair Tooltip Card */}
              {hoverIndex !== null && hoveredXVal !== null && visibleTraces.length > 0 && (
                <div
                  data-testid="waveform-crosshair-tooltip"
                  className="pointer-events-none absolute z-20 rounded-md border border-slate-700 bg-[#0b1322]/95 px-2.5 py-2 shadow-xl backdrop-blur-sm text-[11px] font-mono tabular-nums text-slate-100 min-w-[205px]"
                  style={{
                    ...(mapX(hoverIndex) / 710 > 0.56
                      ? { right: `${(1 - mapX(hoverIndex) / 710) * 100 + 2}%` }
                      : { left: `${(mapX(hoverIndex) / 710) * 100 + 2}%` }),
                    top: `${Math.max(4, Math.min(54, ((hoverSvgY ?? plotTop + 20) / 310) * 100 - 6))}%`,
                  }}
                >
                  <div className="flex items-center justify-between gap-3 border-b border-slate-800 pb-1 mb-1 text-[10.5px]">
                    <span className="font-semibold text-sky-300">
                      {result.xLabel}: {formatSiUnit(hoveredXVal, result.xUnit)}
                    </span>
                    <span className="text-[10px] text-slate-400">
                      {cursorPhaseCoord !== null
                        ? `∠ ${cursorPhaseCoord.toFixed(1)}°`
                        : cursorVoltageCoord !== null
                          ? `Y: ${formatSiUnit(cursorVoltageCoord, isAcMode ? 'dB' : 'V')}`
                          : cursorCurrentCoord !== null
                            ? `Y: ${cursorCurrentCoord.toFixed(2)} mA`
                            : `#${hoverIndex}`}
                    </span>
                  </div>
                  <div className="space-y-0.5">
                    {visibleTraces.map((tr) => {
                      const arr = isAcMode && tr.magDb ? tr.magDb : tr.values;
                      const unit = isAcMode && tr.magDb ? 'dB' : tr.unit;
                      const val = hoverIndex < arr.length ? arr[hoverIndex] : 0;
                      const phaseVal =
                        isAcMode && tr.phaseDeg && hoverIndex < tr.phaseDeg.length
                          ? tr.phaseDeg[hoverIndex]
                          : null;
                      const colorIdx = selectedTraces.findIndex((s) => s.id === tr.id);
                      const color = getTraceColor(tr.id, colorIdx);
                      const scale = isAcMode && tr.magDb ? 1 : getTraceScale(tr.id);
                      const isNearest = tr.id === nearestTraceId;
                      return (
                        <div
                          key={`tt-${tr.id}`}
                          className={`flex items-center justify-between gap-3 leading-tight ${
                            isNearest ? 'text-white font-semibold' : 'text-slate-300'
                          }`}
                        >
                          <span className="inline-flex items-center gap-1.5 truncate max-w-[140px]">
                            <span
                              className="w-2 h-2 rounded-xs shrink-0"
                              style={{ backgroundColor: color }}
                            />
                            <span className="truncate">{tr.label}</span>
                          </span>
                          <span className="font-semibold text-slate-50 shrink-0">
                            {formatSiUnit(val, unit)}
                            {scale !== 1 ? ` (×${scale})` : ''}
                            {phaseVal !== null ? ` ∠${phaseVal.toFixed(1)}°` : ''}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Dual Cursor C1/C2 Delta Readout Bar */}
            {cursorsEnabled && cursorDelta && (
              <div
                data-testid="waveform-cursors-readout"
                className="rounded border border-slate-800 bg-[#0b1322] px-3 py-1.5 flex flex-wrap items-center justify-between gap-3 font-mono tabular-nums text-[11px]"
              >
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-emerald-300">
                    C1: {formatSiUnit(cursorDelta.x1, result.xUnit)}
                    {cursorDelta.y1 !== null && primaryCursorTrace
                      ? ` (${formatSiUnit(cursorDelta.y1, isAcMode && primaryCursorTrace.magDb ? 'dB' : primaryCursorTrace.unit)})`
                      : ''}
                  </span>
                  <span className="text-amber-300">
                    C2: {formatSiUnit(cursorDelta.x2, result.xUnit)}
                    {cursorDelta.y2 !== null && primaryCursorTrace
                      ? ` (${formatSiUnit(cursorDelta.y2, isAcMode && primaryCursorTrace.magDb ? 'dB' : primaryCursorTrace.unit)})`
                      : ''}
                  </span>
                  <span className="text-sky-300 font-semibold">
                    ΔX = {formatSiUnit(Math.abs(cursorDelta.dx), result.xUnit)}
                  </span>
                  {result.xUnit === 'ms' && Math.abs(cursorDelta.dx) > 1e-9 && (
                    <span className="text-violet-300">
                      1/ΔX = {formatSiUnit(1000 / Math.abs(cursorDelta.dx), 'Hz')}
                    </span>
                  )}
                  {cursorDelta.dy !== null && primaryCursorTrace && (
                    <span className="text-slate-200">
                      ΔY ({primaryCursorTrace.label}) = {formatSiUnit(cursorDelta.dy, isAcMode && primaryCursorTrace.magDb ? 'dB' : primaryCursorTrace.unit)}
                    </span>
                  )}
                </div>
                <span className="text-[10px] text-slate-400">
                  Next click places C{nextCursorSlot}
                </span>
              </div>
            )}

            {/* Quick Summary Measurements Table with Min, Max, Avg, RMS, Pk-Pk */}
            {visibleTraces.length > 0 && (
              <div
                data-testid="waveform-measurements-table"
                className="rounded border border-slate-800 bg-[#0b1322] p-2.5 overflow-x-auto"
              >
                <table className="w-full text-left font-mono tabular-nums text-[11px]">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th className="py-1 pr-2">Trace</th>
                      <th className="py-1 pr-2">Convention</th>
                      <th className="py-1 pr-2 text-right">
                        {hoverIndex !== null ? 'Cursor' : 'DC / Final'}
                      </th>
                      <th className="py-1 pr-2 text-right">Min</th>
                      <th className="py-1 pr-2 text-right">Max</th>
                      <th className="py-1 pr-2 text-right">Avg</th>
                      <th className="py-1 pr-2 text-right">RMS</th>
                      <th className="py-1 text-right">{isAcMode ? '-3 dB BW' : 'Pk-Pk'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleTraces.map((tr) => {
                      const vals = isAcMode && tr.magDb ? tr.magDb : tr.values;
                      const unit = isAcMode && tr.magDb ? 'dB' : tr.unit;
                      const m = computeTraceMeasurements(xValues, vals, isAcMode);
                      const cursorVal =
                        hoverIndex !== null && hoverIndex < vals.length
                          ? vals[hoverIndex]
                          : m.endValue;
                      return (
                        <tr key={tr.id} className="border-b border-slate-800/60">
                          <td className="py-1 pr-2 font-semibold text-slate-100">{tr.label}</td>
                          <td className="py-1 pr-2 text-slate-400 text-[10px]">
                            {tr.directionNote ?? 'Ref Node 0 (GND)'}
                          </td>
                          <td className="py-1 pr-2 text-right text-sky-300">
                            {formatSiUnit(cursorVal, unit)}
                          </td>
                          <td className="py-1 pr-2 text-right text-slate-300">
                            {formatSiUnit(m.min, unit)}
                          </td>
                          <td className="py-1 pr-2 text-right text-slate-300">
                            {formatSiUnit(m.max, unit)}
                          </td>
                          <td className="py-1 pr-2 text-right text-cyan-300">
                            {formatSiUnit(m.avg, unit)}
                          </td>
                          <td className="py-1 pr-2 text-right text-emerald-300">
                            {formatSiUnit(m.rms, unit)}
                          </td>
                          <td className="py-1 text-right text-amber-300">
                            {isAcMode
                              ? m.bandwidth3dBHz !== null
                                ? formatSiUnit(m.bandwidth3dBHz, 'Hz')
                                : '—'
                              : formatSiUnit(m.peakToPeak, unit)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="px-4 py-1.5 border-t border-[var(--fs-border)] bg-[var(--fs-surface-alt)] flex items-center justify-between text-[11px] font-mono tabular-nums text-[var(--fs-text-2)] shrink-0">
        <span>
          {result
            ? `${xValues.length} samples · Method: ${result.convergenceMethod} · ${result.iterations} iters`
            : 'Click any wire, pin, or component in Probe mode'}
        </span>
        <span className={result?.converged ? 'text-[var(--fs-ok-text)] font-semibold' : 'text-[var(--fs-text-3)]'}>
          {result
            ? result.converged
              ? `CONVERGED · max |KCL| ${result.maxResidualA.toExponential(1)} A`
              : result.cancelled
                ? 'CANCELLED'
                : 'NOT CONVERGED'
            : 'Ready'}
        </span>
      </div>
    </div>
  );
};
