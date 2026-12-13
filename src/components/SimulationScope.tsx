import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  X,
  Crosshair,
  GripHorizontal,
  Download,
  LocateFixed,
  Layers,
  Rows3,
  BarChart3,
  TrendingUp,
  Sigma,
} from 'lucide-react';
import {
  CircuitComponent,
  CircuitConnection,
  ScopeProbeMarker,
  ScopeProbeMetric,
  SimulationSnapshot,
} from '../types/circuit';
import {
  ChannelPeakHold,
  ChannelStats,
  FftPeakHoldBin,
  MATH_CHANNEL_KEY,
  ScopeChannelOption,
  ScopeFftResult,
  ScopeLayoutMode,
  ScopeMathConfig,
  ScopeMathOp,
  ScopeSampleFrame,
  ScopeTriggerEdge,
  ScopeTriggerMode,
  buildMathAugmentedFrames,
  buildScopeChannelCsv,
  computeChannelStats,
  computeScopeFft,
  computeScopePlotLanes,
  discoverScopeChannels,
  findTriggerIndex,
  formatScopeMathExpr,
  pickNiceScalePerDiv,
  resolveScopeMathUnit,
  resolveScopeSlotYRanges,
  resolveStabilizedTriggerWindow,
  updateChannelPeakHold,
  updateFftPeakHold,
  valueToScopeLaneY,
} from '../engine/scopeStream';
import {
  ScopeExportChannelDescriptor,
  buildOscilloscopeSvg,
  downloadTextArtifact,
  exportCanvasGraphToPng,
  exportSvgStringToPng,
  sanitizeExportSlug,
} from '../utils/graphExport';

export interface SimulationScopeProps {
  open: boolean;
  onClose: () => void;
  components: CircuitComponent[];
  connections?: CircuitConnection[];
  scopeProbes?: ScopeProbeMarker[];
  lastSnappedProbeEvent?: { probeId: string; channelSlot: number; token: number } | null;
  focusedComponentEvent?: { compId: string; layoutMode?: ScopeLayoutMode; token: number } | null;
  simSnapshot: SimulationSnapshot | null;
  simRunning: boolean;
  getScopeFrames: () => ScopeSampleFrame[];
  subscribeScope: (cb: () => void) => () => void;
  onClearScope: () => void;
  onPlaceWireProbe?: (slotIdx: 0 | 1 | 2 | 3) => void;
  onChangeProbeMetric?: (probeId: string, metric: ScopeProbeMetric) => void;
  onRemoveProbe?: (probeId: string) => void;
}

interface ChannelSlotConfig {
  enabled: boolean;
  channelId: string;
  autoScale: boolean;
  scalePerDiv: number; // used when autoScale is false
  offsetDiv: number; // -3..+3 divisions vertical shift
}

const MATH_SLOT_IDX = 4;
const TRACE_COLORS = ['#22c55e', '#38bdf8', '#f59e0b', '#f43f5e', '#c084fc'] as const;
const TRACE_NAMES = ['CH1', 'CH2', 'CH3', 'CH4', 'MATH'] as const;

const TIMEBASE_OPTIONS: Array<{ label: string; secPerDiv: number }> = [
  { label: '10 ms/div', secPerDiv: 0.01 },
  { label: '20 ms/div', secPerDiv: 0.02 },
  { label: '50 ms/div', secPerDiv: 0.05 },
  { label: '100 ms/div', secPerDiv: 0.1 },
  { label: '250 ms/div', secPerDiv: 0.25 },
  { label: '500 ms/div', secPerDiv: 0.5 },
  { label: '1 s/div', secPerDiv: 1.0 },
];

const SCALE_PER_DIV_OPTIONS = [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000];

const DEFAULT_SLOTS: ChannelSlotConfig[] = [
  { enabled: true, channelId: '', autoScale: true, scalePerDiv: 10, offsetDiv: 0 },
  { enabled: true, channelId: '', autoScale: true, scalePerDiv: 10, offsetDiv: 0 },
  { enabled: false, channelId: '', autoScale: true, scalePerDiv: 10, offsetDiv: 0 },
  { enabled: false, channelId: '', autoScale: true, scalePerDiv: 10, offsetDiv: 0 },
];

function scorePreferredChannel(ch: ScopeChannelOption): number {
  if (ch.field === 'instantV') return 100;
  if (ch.field === 'phase_L1') return 95;
  if (ch.field === 'rectVoltage') return 90;
  if (ch.field === 'capVoltage') return 86;
  if (ch.field === 'measuredValue') return 82;
  if (ch.field === 'voltage') return 75;
  if (ch.field === 'positionPct') return 70;
  if (ch.field === 'speed') return 65;
  if (ch.field === 'pressureA') return 60;
  if (ch.field === 'signalV') return 55;
  if (ch.field === 'currentA') return 50;
  return 20;
}

function niceScalePerDiv(span: number): number {
  return pickNiceScalePerDiv(span, SCALE_PER_DIV_OPTIONS);
}

function formatEngineering(v: number, unit: string): string {
  if (!Number.isFinite(v)) return `— ${unit}`;
  const abs = Math.abs(v);
  if (unit === 'A' && abs > 0 && abs < 0.2) {
    return `${(v * 1000).toFixed(1)} mA`;
  }
  if (unit === 'W' && abs > 0 && abs < 0.2) {
    return `${(v * 1000).toFixed(1)} mW`;
  }
  if (unit === 'W' && abs >= 1000) {
    return `${(v / 1000).toFixed(2)} kW`;
  }
  if (abs >= 100) return `${v.toFixed(1)} ${unit}`;
  if (abs >= 10) return `${v.toFixed(2)} ${unit}`;
  return `${v.toFixed(2)} ${unit}`;
}

export const SimulationScope: React.FC<SimulationScopeProps> = ({
  open,
  onClose,
  components,
  connections = [],
  scopeProbes = [],
  lastSnappedProbeEvent = null,
  focusedComponentEvent = null,
  simSnapshot,
  simRunning,
  getScopeFrames,
  subscribeScope,
  onClearScope,
  onPlaceWireProbe,
  onChangeProbeMetric,
  onRemoveProbe,
}) => {
  const [panelHeight, setPanelHeight] = useState(275);
  const [resizing, setResizing] = useState(false);
  const resizeRef = useRef<{ startY: number; startH: number } | null>(null);

  const [slots, setSlots] = useState<ChannelSlotConfig[]>(DEFAULT_SLOTS);
  const [mathCfg, setMathCfg] = useState<ScopeMathConfig>({
    enabled: false,
    op: 'sub',
    slotA: 0,
    slotB: 1,
    autoScale: true,
    scalePerDiv: 10,
    offsetDiv: 0,
  });
  const [selectedSlotIdx, setSelectedSlotIdx] = useState<number>(0);
  const [layoutMode, setLayoutMode] = useState<ScopeLayoutMode>('overlay');
  const [peakHold, setPeakHold] = useState<boolean>(false);
  const [fftYScale, setFftYScale] = useState<'db' | 'linear'>('db');
  const [fftResult, setFftResult] = useState<ScopeFftResult | null>(null);
  const fftResultRef = useRef<ScopeFftResult | null>(null);
  const peakHoldMapRef = useRef<Map<string, ChannelPeakHold>>(new Map());
  const fftPeakHoldRef = useRef<{ channelId: string; bins: FftPeakHoldBin[] } | null>(null);
  const [peakHoldBySlot, setPeakHoldBySlot] = useState<Array<ChannelPeakHold | null>>([
    null,
    null,
    null,
    null,
    null,
  ]);
  const [timebaseIdx, setTimebaseIdx] = useState<number>(1); // 20 ms/div -> 200 ms full screen
  const [triggerSlot, setTriggerSlot] = useState<number>(0);
  const [triggerMode, setTriggerMode] = useState<ScopeTriggerMode>('auto');
  const [triggerEdge, setTriggerEdge] = useState<ScopeTriggerEdge>('rising');
  const [triggerLevel, setTriggerLevel] = useState<number>(5.0);
  const [holding, setHolding] = useState<boolean>(false);
  const [singleArmed, setSingleArmed] = useState<boolean>(true);
  const [frozenFrames, setFrozenFrames] = useState<ScopeSampleFrame[] | null>(null);
  const [hoverInfo, setHoverInfo] = useState<
    | {
        kind: 'time';
        xPx: number;
        t: number;
        rows: Array<{ slotIdx: number; name: string; color: string; value: number; text: string }>;
      }
    | {
        kind: 'fft';
        xPx: number;
        yPx: number;
        freqHz: number;
        magnitude: number;
        db: number;
        harmonicOrder: number | null;
        unit: string;
      }
    | null
  >(null);
  const [statsBySlot, setStatsBySlot] = useState<Array<ChannelStats | null>>([
    null,
    null,
    null,
    null,
    null,
  ]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawScheduledRef = useRef<number>(0);

  const discoveredChannels = useMemo(
    () => discoverScopeChannels(components, simSnapshot, connections, scopeProbes),
    [components, simSnapshot, connections, scopeProbes]
  );

  const channelMap = useMemo(() => {
    const map = new Map<string, ScopeChannelOption>();
    for (const c of discoveredChannels) map.set(c.id, c);
    return map;
  }, [discoveredChannels]);

  const mathKeyA = slots[mathCfg.slotA]?.channelId ?? '';
  const mathKeyB = slots[mathCfg.slotB]?.channelId ?? '';
  const mathReady = Boolean(mathCfg.enabled && mathKeyA && mathKeyB);

  const mathChannelMeta = useMemo<ScopeChannelOption | null>(() => {
    if (!mathKeyA || !mathKeyB) return null;
    const chA = channelMap.get(mathKeyA);
    const chB = channelMap.get(mathKeyB);
    const unit = resolveScopeMathUnit(mathCfg.op, chA?.unit ?? '', chB?.unit ?? '');
    const expr = formatScopeMathExpr(mathCfg.slotA, mathCfg.slotB, mathCfg.op);
    return {
      id: MATH_CHANNEL_KEY,
      compId: 'math',
      compName: expr,
      field: `math_${mathCfg.op}`,
      label: `MATH · ${expr} (${unit})`,
      unit,
      minRange: -50,
      maxRange: 50,
    };
  }, [mathKeyA, mathKeyB, mathCfg.op, mathCfg.slotA, mathCfg.slotB, channelMap]);

  const effectiveChannelMap = useMemo(() => {
    const map = new Map<string, ScopeChannelOption>(channelMap);
    if (mathChannelMeta) {
      map.set(MATH_CHANNEL_KEY, mathChannelMeta);
    }
    return map;
  }, [channelMap, mathChannelMeta]);

  const effectiveSlots = useMemo<ChannelSlotConfig[]>(() => {
    const mathSlot: ChannelSlotConfig = {
      enabled: mathReady,
      channelId: mathReady ? MATH_CHANNEL_KEY : '',
      autoScale: mathCfg.autoScale,
      scalePerDiv: mathCfg.scalePerDiv,
      offsetDiv: mathCfg.offsetDiv,
    };
    return [...slots, mathSlot];
  }, [slots, mathReady, mathCfg.autoScale, mathCfg.scalePerDiv, mathCfg.offsetDiv]);

  const maybeAugmentMathFrames = useCallback(
    (frames: ScopeSampleFrame[]): ScopeSampleFrame[] => {
      if (!mathReady) return frames;
      return buildMathAugmentedFrames(frames, mathKeyA, mathKeyB, mathCfg.op, MATH_CHANNEL_KEY);
    },
    [mathReady, mathKeyA, mathKeyB, mathCfg.op]
  );

  // Clear latched Math peak hold when formula operands or operator change
  useEffect(() => {
    peakHoldMapRef.current.delete(MATH_CHANNEL_KEY);
    if (fftPeakHoldRef.current?.channelId === MATH_CHANNEL_KEY) {
      fftPeakHoldRef.current = null;
    }
  }, [mathCfg.op, mathCfg.slotA, mathCfg.slotB, mathKeyA, mathKeyB]);

  // Auto-bind slot when user places or snaps a wire probe onto a schematic wire
  useEffect(() => {
    if (!lastSnappedProbeEvent) return;
    const { probeId, channelSlot } = lastSnappedProbeEvent;
    const nextChannelId = `probe::${probeId}`;
    setSelectedSlotIdx(channelSlot);
    setSlots((prev) =>
      prev.map((s, idx) =>
        idx === channelSlot
          ? { ...s, enabled: true, channelId: nextChannelId }
          : s
      )
    );
  }, [lastSnappedProbeEvent]);

  // Auto-bind CH1 (and CH2 for dual-channel instruments) when user requests "View Graph / FFT in Scope" for any component
  useEffect(() => {
    if (!focusedComponentEvent) return;
    const { compId, layoutMode: targetLayout } = focusedComponentEvent;
    if (targetLayout) {
      setLayoutMode(targetLayout);
    }
    const compChannels = discoveredChannels.filter((c) => c.compId === compId);
    if (compChannels.length === 0) return;
    setSelectedSlotIdx(0);
    setSlots((prev) =>
      prev.map((slot, idx) => {
        if (idx === 0) {
          const ch = compChannels[0];
          return {
            ...slot,
            enabled: true,
            channelId: ch.id,
            autoScale: true,
            scalePerDiv: niceScalePerDiv(ch.maxRange - ch.minRange),
          };
        }
        if (idx === 1 && compChannels.length > 1) {
          const ch2 = compChannels[1];
          return {
            ...slot,
            enabled: true,
            channelId: ch2.id,
            autoScale: true,
            scalePerDiv: niceScalePerDiv(ch2.maxRange - ch2.minRange),
          };
        }
        return slot;
      })
    );
  }, [focusedComponentEvent, discoveredChannels]);

  // Auto-assign sensible default channels whenever circuit signals change and a slot has no valid selection
  useEffect(() => {
    if (discoveredChannels.length === 0) return;
    const ranked = [...discoveredChannels].sort(
      (a, b) => scorePreferredChannel(b) - scorePreferredChannel(a)
    );
    setSlots((prev) => {
      let changed = false;
      const used = new Set<string>();
      for (const s of prev) {
        if (s.channelId && channelMap.has(s.channelId)) used.add(s.channelId);
      }
      const next = prev.map((slot, idx) => {
        if (slot.channelId && channelMap.has(slot.channelId)) return slot;
        const pick =
          ranked.find((c) => !used.has(c.id)) ?? ranked[idx % ranked.length];
        if (!pick) return slot;
        used.add(pick.id);
        changed = true;
        return {
          ...slot,
          channelId: pick.id,
          scalePerDiv: niceScalePerDiv(pick.maxRange - pick.minRange),
        };
      });
      return changed ? next : prev;
    });
  }, [discoveredChannels, channelMap]);

  // Vertical resize dragging
  useEffect(() => {
    if (!resizing) return;
    document.body.style.cursor = 'row-resize';
    document.body.style.userSelect = 'none';
    const onMove = (e: PointerEvent) => {
      const drag = resizeRef.current;
      if (!drag) return;
      const delta = drag.startY - e.clientY;
      setPanelHeight(Math.max(195, Math.min(480, Math.round(drag.startH + delta))));
    };
    const stop = () => {
      resizeRef.current = null;
      setResizing(false);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    return () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
  }, [resizing]);

  // Keep trigger source pointing to an active (enabled) channel whenever available
  useEffect(() => {
    const cur = slots[triggerSlot];
    if (cur?.enabled && cur.channelId) return;
    const firstActiveIdx = slots.findIndex((s) => s.enabled && s.channelId);
    if (firstActiveIdx !== -1 && firstActiveIdx !== triggerSlot) {
      setTriggerSlot(firstActiveIdx);
    }
  }, [slots, triggerSlot]);

  const timebase = TIMEBASE_OPTIONS[timebaseIdx] ?? TIMEBASE_OPTIONS[1];
  const windowSec = timebase.secPerDiv * 10;

  const getActiveWindowData = useCallback(() => {
    const rawFrames = holding && frozenFrames ? frozenFrames : getScopeFrames();
    if (rawFrames.length === 0) {
      return {
        windowFrames: [] as ScopeSampleFrame[],
        tMin: 0,
        tMax: windowSec,
        trigT: null as number | null,
        triggered: false,
      };
    }

    const trigCfg = slots[triggerSlot];
    const trigChanId = trigCfg?.enabled ? trigCfg.channelId : '';
    const latestT = rawFrames[rawFrames.length - 1].t;

    if (
      trigChanId &&
      (triggerMode === 'auto' || triggerMode === 'normal' || (triggerMode === 'single' && singleArmed))
    ) {
      const res = resolveStabilizedTriggerWindow(
        rawFrames,
        trigChanId,
        triggerLevel,
        triggerEdge,
        windowSec,
        triggerMode
      );
      if (!res.triggered && triggerMode === 'normal') {
        return {
          windowFrames: [] as ScopeSampleFrame[],
          tMin: res.tMin,
          tMax: res.tMax,
          trigT: null,
          triggered: false,
        };
      }
      const filtered = rawFrames.filter(
        (f) => f.t >= res.tMin - 0.005 && f.t <= res.tMax + 0.0005
      );
      return {
        windowFrames: maybeAugmentMathFrames(filtered),
        tMin: res.tMin,
        tMax: res.tMax,
        trigT: res.trigT,
        triggered: res.triggered,
      };
    }

    const tMax = latestT;
    const tMin = tMax - windowSec;
    const filtered = rawFrames.filter((f) => f.t >= tMin - 0.005 && f.t <= tMax + 0.0005);
    return {
      windowFrames: maybeAugmentMathFrames(filtered),
      tMin,
      tMax,
      trigT: null as number | null,
      triggered: false,
    };
  }, [holding, frozenFrames, getScopeFrames, slots, triggerSlot, triggerMode, singleArmed, triggerLevel, triggerEdge, windowSec, maybeAugmentMathFrames]);

  // Trigger Single-Shot freeze cleanly outside render
  useEffect(() => {
    if (!open || holding || triggerMode !== 'single' || !singleArmed) return;
    const checkSingle = () => {
      const raw = getScopeFrames();
      const chId = slots[triggerSlot]?.channelId;
      if (!chId || raw.length < 10) return;
      const approxWindowCount = Math.max(16, Math.round(windowSec / 0.0025));
      const idx = findTriggerIndex(raw, chId, triggerLevel, triggerEdge, approxWindowCount);
      if (idx !== null) {
        setFrozenFrames([...raw]);
        setHolding(true);
        setSingleArmed(false);
      }
    };
    const unsub = subscribeScope(checkSingle);
    return unsub;
  }, [open, holding, triggerMode, singleArmed, getScopeFrames, subscribeScope, slots, triggerSlot, triggerLevel, triggerEdge, windowSec]);

  const renderScopeCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 10 || rect.height <= 10) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const targetW = Math.round(rect.width * dpr);
    const targetH = Math.round(rect.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const w = rect.width;
    const h = rect.height;

    const { windowFrames, tMin, tMax, trigT } = getActiveWindowData();
    const spanT = Math.max(1e-5, tMax - tMin);

    const nextStats: Array<ChannelStats | null> = effectiveSlots.map((slot) =>
      slot.enabled && slot.channelId ? computeChannelStats(windowFrames, slot.channelId) : null
    );
    setStatsBySlot(nextStats);

    // 1. Deep CRT phosphor background
    ctx.fillStyle = '#060c11';
    ctx.fillRect(0, 0, w, h);

    // 1b. Frequency-domain FFT Analysis rendering mode
    if (layoutMode === 'fft') {
      const targetSlot = effectiveSlots[selectedSlotIdx] ?? effectiveSlots[0];
      const baseFrames = holding && frozenFrames ? frozenFrames : getScopeFrames();
      const rawFrames =
        targetSlot?.channelId === MATH_CHANNEL_KEY
          ? maybeAugmentMathFrames(baseFrames)
          : baseFrames;
      const fft =
        targetSlot?.enabled && targetSlot?.channelId && rawFrames.length >= 16
          ? computeScopeFft(rawFrames, targetSlot.channelId)
          : null;

      const prevFft = fftResultRef.current;
      fftResultRef.current = fft;
      if (
        (prevFft === null) !== (fft === null) ||
        (fft &&
          prevFft &&
          (prevFft.channelId !== fft.channelId ||
            prevFft.sampleCount !== fft.sampleCount ||
            Math.abs(prevFft.fundamentalHz - fft.fundamentalHz) > 0.05 ||
            Math.abs(prevFft.fundamentalMag - fft.fundamentalMag) > 0.01))
      ) {
        setFftResult(fft);
      }

      const padL = 44;
      const padR = 14;
      const padT = 22;
      const padB = 22;
      const plotW = Math.max(40, w - padL - padR);
      const plotH = Math.max(40, h - padT - padB);
      const traceColor = TRACE_COLORS[selectedSlotIdx] ?? TRACE_COLORS[0];
      const chMeta = effectiveChannelMap.get(targetSlot?.channelId ?? '');
      const unit = chMeta?.unit ?? '';

      // Frequency grid (vertical) & amplitude grid (horizontal)
      ctx.lineWidth = 1;
      const freqDivs = 8;
      const nyq = fft?.nyquistHz ?? 200;
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      for (let i = 0; i <= freqDivs; i++) {
        const x = padL + (i / freqDivs) * plotW;
        ctx.strokeStyle = i === 0 ? '#284c5c' : '#0f222b';
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, padT + plotH);
        ctx.stroke();

        const fTick = (i / freqDivs) * nyq;
        ctx.fillStyle = '#64748b';
        ctx.textAlign = i === 0 ? 'left' : i === freqDivs ? 'right' : 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(`${fTick >= 10 ? fTick.toFixed(0) : fTick.toFixed(1)}Hz`, x, padT + plotH + 5);
      }

      // Compute Linear Y scale max across AC bins (k >= 1) when AC is present, else DC fallback
      let linearMax = 1;
      if (fft) {
        let acMax = 0;
        for (let k = 1; k < fft.bins.length; k++) {
          if (fft.bins[k].magnitude > acMax) acMax = fft.bins[k].magnitude;
        }
        linearMax = Math.max(1e-4, (acMax > 1e-5 ? acMax : fft.dcMagnitude) * 1.15);
      }

      const yTicks = fftYScale === 'db' ? [0, -20, -40, -60, -80] : [1, 0.75, 0.5, 0.25, 0];
      for (const tick of yTicks) {
        const norm = fftYScale === 'db' ? (tick - -90) / 90 : tick;
        const y = padT + (1 - norm) * plotH;
        ctx.strokeStyle = tick === 0 && fftYScale === 'linear' ? '#284c5c' : '#0f222b';
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();

        ctx.fillStyle = '#64748b';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        const lbl =
          fftYScale === 'db'
            ? `${tick}dB`
            : `${(tick * linearMax) >= 10 ? (tick * linearMax).toFixed(0) : (tick * linearMax).toFixed(1)}`;
        ctx.fillText(lbl, padL - 5, y);
      }

      if (fft && fft.bins.length > 2) {
        const startIdx = fftYScale === 'linear' && fft.fundamentalMag > 1e-5 ? 1 : 0;
        const binToY = (b: { magnitude: number; db: number }) => {
          const norm =
            fftYScale === 'db'
              ? Math.max(0, Math.min(1, (b.db + 90) / 90))
              : Math.max(0, Math.min(1, b.magnitude / linearMax));
          return padT + (1 - norm) * plotH;
        };

        // Spectral bin stems / translucent fill
        ctx.save();
        ctx.beginPath();
        ctx.rect(padL, padT, plotW, plotH);
        ctx.clip();

        ctx.fillStyle = traceColor + '2a';
        const barW = Math.max(1.2, plotW / fft.bins.length);
        for (let k = startIdx; k < fft.bins.length; k++) {
          const b = fft.bins[k];
          const x = padL + (b.freqHz / nyq) * plotW;
          const y = binToY(b);
          ctx.fillRect(x - barW * 0.4, y, barW * 0.8, padT + plotH - y);
        }

        // Translucent area under spectrum curve
        ctx.beginPath();
        ctx.moveTo(padL + (fft.bins[startIdx].freqHz / nyq) * plotW, padT + plotH);
        for (let k = startIdx; k < fft.bins.length; k++) {
          const b = fft.bins[k];
          ctx.lineTo(padL + (b.freqHz / nyq) * plotW, binToY(b));
        }
        ctx.lineTo(padL + plotW, padT + plotH);
        ctx.closePath();
        ctx.fillStyle = traceColor + '18';
        ctx.fill();

        // Spectrum envelope polyline
        ctx.strokeStyle = traceColor;
        ctx.lineWidth = 1.8;
        ctx.shadowColor = traceColor;
        ctx.shadowBlur = 4;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        for (let k = startIdx; k < fft.bins.length; k++) {
          const b = fft.bins[k];
          const x = padL + (b.freqHz / nyq) * plotW;
          const y = binToY(b);
          if (k === startIdx) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();

        // FFT Peak Hold faint upper spectral envelope
        if (peakHold) {
          const prevHold =
            fftPeakHoldRef.current && fftPeakHoldRef.current.channelId === fft.channelId
              ? fftPeakHoldRef.current.bins
              : null;
          const nextHold = updateFftPeakHold(prevHold, fft);
          fftPeakHoldRef.current = { channelId: fft.channelId, bins: nextHold };

          ctx.save();
          ctx.shadowBlur = 0;
          ctx.strokeStyle = traceColor + '77';
          ctx.lineWidth = 1.15;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          for (let k = startIdx; k < nextHold.length; k++) {
            const hb = nextHold[k];
            const x = padL + (hb.freqHz / nyq) * plotW;
            const y = binToY({ magnitude: hb.maxMagnitude, db: hb.maxDb });
            if (k === startIdx) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
          ctx.restore();
        } else {
          fftPeakHoldRef.current = null;
        }
        ctx.restore();

        // Harmonic & noise spur peak markers
        ctx.save();
        ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
        fft.peaks.slice(0, 6).forEach((p) => {
          const px = padL + (p.freqHz / nyq) * plotW;
          const py = binToY(p);
          const isFund = p.harmonicOrder === 1;
          const isHarm = p.harmonicOrder !== null && p.harmonicOrder >= 2;
          const markerColor = isFund ? '#f8fafc' : isHarm ? '#38bdf8' : '#fb7185';
          const label = isFund
            ? `f1 ${p.freqHz.toFixed(1)}Hz`
            : isHarm
              ? `H${p.harmonicOrder} ${p.freqHz.toFixed(0)}Hz`
              : `N ${p.freqHz.toFixed(0)}Hz`;

          ctx.fillStyle = markerColor;
          ctx.strokeStyle = '#060c11';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(px, py, isFund ? 4 : 3.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          const tw = ctx.measureText(label).width + 6;
          const lx = Math.max(padL + 2, Math.min(padL + plotW - tw - 2, px - tw / 2));
          const ly = Math.max(padT + 2, py - 18);
          ctx.fillStyle = 'rgba(6, 12, 17, 0.85)';
          ctx.fillRect(lx, ly, tw, 13);
          ctx.fillStyle = markerColor;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(label, lx + 3, ly + 6.5);
        });
        ctx.restore();

        // Top header summary inside CRT
        ctx.save();
        ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        const headerText = `${TRACE_NAMES[selectedSlotIdx]} FFT · ${chMeta?.compName ?? ''} · Fs ${fft.sampleRateHz.toFixed(0)}Hz · Δf ${fft.binResolutionHz.toFixed(2)}Hz · THD ${fft.thdPct.toFixed(1)}% · DC ${formatEngineering(fft.dcSigned, unit)}`;
        ctx.fillStyle = traceColor;
        ctx.fillText(headerText, padL + 4, 11, plotW - 8);
        ctx.restore();
      } else {
        ctx.fillStyle = '#64748b';
        ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(
          'Run simulation (Start F5 or Step F6) to collect ≥16 samples for FFT Analysis',
          padL + plotW / 2,
          padT + plotH / 2
        );
      }

      if (hoverInfo && hoverInfo.kind === 'fft') {
        ctx.save();
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.45)';
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.moveTo(hoverInfo.xPx, padT);
        ctx.lineTo(hoverInfo.xPx, padT + plotH);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = traceColor;
        ctx.strokeStyle = '#f8fafc';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(hoverInfo.xPx, hoverInfo.yPx, 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      return;
    }

    const enabledIndices = effectiveSlots
      .map((slot, idx) => (slot.enabled && slot.channelId ? idx : -1))
      .filter((idx) => idx >= 0);

    const effectiveLayout: ScopeLayoutMode =
      layoutMode === 'stacked' && enabledIndices.length > 0 ? 'stacked' : 'overlay';

    const lanes = computeScopePlotLanes(enabledIndices, h, effectiveLayout);
    const laneBySlot = new Map(lanes.map((lane) => [lane.slotIdx, lane]));
    const yRanges = resolveScopeSlotYRanges(
      effectiveSlots,
      nextStats,
      effectiveChannelMap,
      effectiveLayout,
      SCALE_PER_DIV_OPTIONS
    );

    // 2. Vertical 10-column time grid (shared across both stacked swimlanes and unified overlay)
    const cols = 10;
    const rows = 8;
    const midX = w / 2;
    ctx.lineWidth = 1;
    for (let c = 0; c <= cols; c++) {
      const x = (c / cols) * w;
      ctx.strokeStyle = c === cols / 2 ? '#1e3a46' : '#0f222b';
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }

    if (effectiveLayout === 'stacked' && lanes.length > 0) {
      for (const lane of lanes) {
        if (lane.laneIndex % 2 === 1) {
          ctx.fillStyle = 'rgba(15, 34, 43, 0.28)';
          ctx.fillRect(0, lane.top, w, lane.height);
        }

        // 4 clean horizontal divisions inside each swimlane (center baseline emphasized)
        const laneSubRows = 4;
        for (let r = 1; r < laneSubRows; r++) {
          const y = lane.top + (r / laneSubRows) * lane.height;
          ctx.strokeStyle = r === 2 ? '#1e3a46' : '#0f222b';
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(w, y);
          ctx.stroke();
        }

        // Center baseline ticks
        ctx.strokeStyle = '#284c5c';
        for (let s = 0; s <= 50; s++) {
          const x = (s / 50) * w;
          ctx.beginPath();
          ctx.moveTo(x, lane.centerY - 2);
          ctx.lineTo(x, lane.centerY + 2);
          ctx.stroke();
        }

        // Lane divider line between stacked channels
        if (lane.laneIndex > 0) {
          ctx.strokeStyle = '#2b5263';
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.moveTo(0, lane.top);
          ctx.lineTo(w, lane.top);
          ctx.stroke();
          ctx.lineWidth = 1;
        }
      }
    } else {
      // Classic unified 10 x 8 graticule divisions
      for (let r = 0; r <= rows; r++) {
        const y = (r / rows) * h;
        ctx.strokeStyle = r === rows / 2 ? '#1e3a46' : '#0f222b';
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      // Center sub-ticks
      ctx.strokeStyle = '#284c5c';
      const midY = h / 2;
      for (let s = 0; s <= 50; s++) {
        const x = (s / 50) * w;
        ctx.beginPath();
        ctx.moveTo(x, midY - 2.5);
        ctx.lineTo(x, midY + 2.5);
        ctx.stroke();
      }
      for (let s = 0; s <= 40; s++) {
        const y = (s / 40) * h;
        ctx.beginPath();
        ctx.moveTo(midX - 2.5, y);
        ctx.lineTo(midX + 2.5, y);
        ctx.stroke();
      }
    }

    // 3. Trigger marker & horizontal threshold level guide
    const trigCfg = slots[triggerSlot];
    const trigLane = laneBySlot.get(triggerSlot);
    let yTrigCached: number | null = null;
    if (trigCfg?.enabled && trigCfg.channelId && trigLane) {
      const trigRange = yRanges[triggerSlot];
      const yTrig = valueToScopeLaneY(
        triggerLevel,
        trigRange.centerVal,
        trigRange.scalePerDiv,
        trigCfg.offsetDiv,
        trigLane
      );
      const laneTop = trigLane.top;
      const laneBottom = trigLane.top + trigLane.height;
      yTrigCached = yTrig;

      if (yTrig >= laneTop && yTrig <= laneBottom) {
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = TRACE_COLORS[triggerSlot] + '99';
        ctx.beginPath();
        ctx.moveTo(0, yTrig);
        ctx.lineTo(w, yTrig);
        ctx.stroke();
        ctx.restore();

        // Trigger threshold arrow on left edge
        ctx.fillStyle = TRACE_COLORS[triggerSlot];
        ctx.beginPath();
        ctx.moveTo(0, yTrig - 4.5);
        ctx.lineTo(9, yTrig);
        ctx.lineTo(0, yTrig + 4.5);
        ctx.closePath();
        ctx.fill();

        // Threshold badge on right edge within trigger lane
        const trigUnit = channelMap.get(trigCfg.channelId)?.unit ?? '';
        const badgeText = `${TRACE_NAMES[triggerSlot]} ${triggerEdge === 'rising' ? '↗' : '↘'} ${triggerLevel.toFixed(1)}${trigUnit}`;
        ctx.save();
        ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
        const textW = ctx.measureText(badgeText).width + 10;
        const badgeY = Math.max(laneTop + 3, Math.min(laneBottom - 18, yTrig - 7.5));
        ctx.fillStyle = 'rgba(6, 12, 17, 0.88)';
        ctx.strokeStyle = TRACE_COLORS[triggerSlot];
        ctx.lineWidth = 1;
        ctx.fillRect(w - textW - 6, badgeY, textW, 15);
        ctx.strokeRect(w - textW - 6, badgeY, textW, 15);
        ctx.fillStyle = TRACE_COLORS[triggerSlot];
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText(badgeText, w - 11, badgeY + 7.5);
        ctx.restore();
      }
    }

    if (trigT !== null && trigT >= tMin && trigT <= tMax) {
      const xTrig = ((trigT - tMin) / spanT) * w;
      ctx.save();
      ctx.setLineDash([3, 4]);
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.28)';
      ctx.beginPath();
      ctx.moveTo(xTrig, 0);
      ctx.lineTo(xTrig, h);
      ctx.stroke();
      if (
        yTrigCached !== null &&
        trigLane &&
        yTrigCached >= trigLane.top &&
        yTrigCached <= trigLane.top + trigLane.height
      ) {
        ctx.setLineDash([]);
        ctx.fillStyle = TRACE_COLORS[triggerSlot];
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(xTrig, yTrigCached, 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    // 3b. Update & Render Peak Hold historical min/max lines per active channel (including MATH)
    const rawBaseFrames = holding && frozenFrames ? frozenFrames : getScopeFrames();
    const rawSourceFrames = peakHold ? maybeAugmentMathFrames(rawBaseFrames) : rawBaseFrames;
    const nextPeakList: Array<ChannelPeakHold | null> = effectiveSlots.map((slot) => {
      if (!peakHold || !slot.enabled || !slot.channelId) return null;
      const existing = peakHoldMapRef.current.get(slot.channelId);
      const updated = updateChannelPeakHold(existing, rawSourceFrames, slot.channelId);
      if (updated) {
        peakHoldMapRef.current.set(slot.channelId, updated);
      }
      return updated;
    });
    setPeakHoldBySlot((prev) => {
      const same =
        prev.length === nextPeakList.length &&
        prev.every(
          (p, i) =>
            p?.min === nextPeakList[i]?.min &&
            p?.max === nextPeakList[i]?.max &&
            p?.count === nextPeakList[i]?.count
        );
      return same ? prev : nextPeakList;
    });

    if (peakHold && lanes.length > 0) {
      effectiveSlots.forEach((slot, idx) => {
        if (!slot.enabled || !slot.channelId) return;
        const pk = nextPeakList[idx];
        const lane = laneBySlot.get(idx);
        const range = yRanges[idx];
        if (!pk || !lane || !range) return;
        const color = TRACE_COLORS[idx];
        const unit = effectiveChannelMap.get(slot.channelId)?.unit ?? '';
        const yMax = valueToScopeLaneY(pk.max, range.centerVal, range.scalePerDiv, slot.offsetDiv, lane);
        const yMin = valueToScopeLaneY(pk.min, range.centerVal, range.scalePerDiv, slot.offsetDiv, lane);
        const laneTop = effectiveLayout === 'stacked' ? lane.top + 1 : 0;
        const laneBottom = effectiveLayout === 'stacked' ? lane.top + lane.height - 1 : h;

        ctx.save();
        if (effectiveLayout === 'stacked') {
          ctx.beginPath();
          ctx.rect(0, laneTop, w, Math.max(1, laneBottom - laneTop));
          ctx.clip();
        }
        ctx.strokeStyle = color + '66';
        ctx.lineWidth = 1.1;
        ctx.setLineDash([5, 4]);
        ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'left';

        if (yMax >= laneTop && yMax <= laneBottom) {
          ctx.beginPath();
          ctx.moveTo(0, yMax);
          ctx.lineTo(w, yMax);
          ctx.stroke();
          ctx.fillStyle = color + '99';
          ctx.textBaseline = yMax - laneTop < 12 ? 'top' : 'bottom';
          ctx.fillText(
            `${TRACE_NAMES[idx]} MAX ${formatEngineering(pk.max, unit)}`,
            10,
            yMax - laneTop < 12 ? yMax + 2 : yMax - 2
          );
        }

        if (yMin >= laneTop && yMin <= laneBottom && Math.abs(yMin - yMax) > 10) {
          ctx.beginPath();
          ctx.moveTo(0, yMin);
          ctx.lineTo(w, yMin);
          ctx.stroke();
          ctx.fillStyle = color + '88';
          ctx.textBaseline = laneBottom - yMin < 12 ? 'bottom' : 'top';
          ctx.fillText(
            `${TRACE_NAMES[idx]} MIN ${formatEngineering(pk.min, unit)}`,
            10,
            laneBottom - yMin < 12 ? yMin - 2 : yMin + 2
          );
        }
        ctx.restore();
      });
    }

    // 4. Waveforms (CH1..CH4 + MATH)
    if (windowFrames.length > 0) {
      effectiveSlots.forEach((slot, idx) => {
        if (!slot.enabled || !slot.channelId) return;
        const lane = laneBySlot.get(idx);
        if (!lane) return;
        const range = yRanges[idx];
        const color = TRACE_COLORS[idx];

        ctx.save();
        if (effectiveLayout === 'stacked') {
          ctx.beginPath();
          ctx.rect(0, lane.top + 1, w, Math.max(1, lane.height - 1));
          ctx.clip();
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = idx === selectedSlotIdx ? 2 : 1.5;
        ctx.shadowColor = color;
        ctx.shadowBlur = idx === selectedSlotIdx ? 5 : 2;
        ctx.lineJoin = 'round';
        ctx.beginPath();

        let started = false;
        for (const frame of windowFrames) {
          const val = frame.values[slot.channelId];
          if (val === undefined || !Number.isFinite(val)) {
            started = false;
            continue;
          }
          const x = ((frame.t - tMin) / spanT) * w;
          const y = valueToScopeLaneY(
            val,
            range.centerVal,
            range.scalePerDiv,
            slot.offsetDiv,
            lane
          );
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
        }
        ctx.stroke();
        ctx.restore();
      });
    } else {
      ctx.fillStyle = '#64748b';
      ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        simSnapshot
          ? triggerMode === 'normal'
            ? 'Waiting for trigger...'
            : 'No waveform samples in window'
          : 'Press Start (F5) or Step (F6) to stream live waveforms',
        w / 2,
        h / 2 - 6
      );
    }

    // 4b. Mode-specific inline channel & scale annotations
    if (effectiveLayout === 'stacked' && lanes.length > 0) {
      ctx.save();
      ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textBaseline = 'middle';
      for (const lane of lanes) {
        const slot = effectiveSlots[lane.slotIdx];
        const ch = effectiveChannelMap.get(slot.channelId);
        const range = yRanges[lane.slotIdx];
        const unit = ch?.unit ?? '';
        const namePart = ch ? `${TRACE_NAMES[lane.slotIdx]} · ${ch.compName}` : TRACE_NAMES[lane.slotIdx];
        const scalePart = `${range.scalePerDiv}${unit}/div`;
        const tag = `${namePart} · ${scalePart}`;
        const tagW = Math.min(w - 24, ctx.measureText(tag).width + 10);
        const yTag = lane.top + 4;
        ctx.fillStyle = 'rgba(6, 12, 17, 0.82)';
        ctx.fillRect(10, yTag, tagW, 14);
        ctx.fillStyle = TRACE_COLORS[lane.slotIdx];
        ctx.textAlign = 'left';
        ctx.fillText(tag, 15, yTag + 7, w - 34);
      }
      ctx.restore();
    } else if (effectiveLayout === 'overlay' && lanes.length > 0) {
      const items = lanes.map((lane) => {
        const ch = effectiveChannelMap.get(effectiveSlots[lane.slotIdx].channelId);
        const range = yRanges[lane.slotIdx];
        const unit = ch?.unit ?? '';
        return {
          slotIdx: lane.slotIdx,
          text: `${TRACE_NAMES[lane.slotIdx]} ${range.scalePerDiv}${unit}/d${range.sharedGroup ? ' =' : ''}`,
        };
      });
      ctx.save();
      ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textBaseline = 'middle';
      let cursorX = w - 10;
      for (let i = items.length - 1; i >= 0; i--) {
        const item = items[i];
        const itemW = ctx.measureText(item.text).width + 8;
        cursorX -= itemW;
        if (cursorX < 140) break;
        ctx.fillStyle = 'rgba(6, 12, 17, 0.78)';
        ctx.fillRect(cursorX, 4, itemW, 14);
        ctx.fillStyle = TRACE_COLORS[item.slotIdx];
        ctx.textAlign = 'left';
        ctx.fillText(item.text, cursorX + 4, 11);
        cursorX -= 4;
      }
      ctx.restore();
    }

    // 5. Hover vertical crosshair line & per-trace sample dots
    if (hoverInfo && hoverInfo.kind === 'time') {
      ctx.save();
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.45)';
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(hoverInfo.xPx, 0);
      ctx.lineTo(hoverInfo.xPx, h);
      ctx.stroke();

      ctx.setLineDash([]);
      for (const row of hoverInfo.rows) {
        const lane = laneBySlot.get(row.slotIdx);
        const slot = effectiveSlots[row.slotIdx];
        const range = yRanges[row.slotIdx];
        if (!lane || !slot || !range) continue;
        const yVal = valueToScopeLaneY(
          row.value,
          range.centerVal,
          range.scalePerDiv,
          slot.offsetDiv,
          lane
        );
        if (yVal >= lane.top && yVal <= lane.top + lane.height) {
          ctx.fillStyle = row.color;
          ctx.strokeStyle = '#060c11';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(hoverInfo.xPx, yVal, 3.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }, [
    getActiveWindowData,
    getScopeFrames,
    holding,
    frozenFrames,
    slots,
    effectiveSlots,
    effectiveChannelMap,
    maybeAugmentMathFrames,
    layoutMode,
    peakHold,
    fftYScale,
    channelMap,
    triggerSlot,
    triggerLevel,
    triggerEdge,
    triggerMode,
    selectedSlotIdx,
    simSnapshot,
    hoverInfo,
  ]);

  // Repaint on simulation updates, control edits, or resize
  useEffect(() => {
    if (!open) return;
    const scheduleDraw = () => {
      if (drawScheduledRef.current) return;
      drawScheduledRef.current = window.requestAnimationFrame(() => {
        drawScheduledRef.current = 0;
        renderScopeCanvas();
      });
    };
    scheduleDraw();
    const unsub = subscribeScope(scheduleDraw);
    return () => {
      unsub();
      if (drawScheduledRef.current) {
        window.cancelAnimationFrame(drawScheduledRef.current);
        drawScheduledRef.current = 0;
      }
    };
  }, [open, subscribeScope, renderScopeCanvas, panelHeight]);

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const xPx = Math.max(0, Math.min(rect.width, e.clientX - rect.left));

    if (layoutMode === 'fft') {
      const fft = fftResultRef.current;
      if (!fft || fft.bins.length < 2 || rect.width <= 60) {
        setHoverInfo(null);
        return;
      }
      const padL = 44;
      const padR = 14;
      const padT = 22;
      const padB = 22;
      const plotW = Math.max(40, rect.width - padL - padR);
      const plotH = Math.max(40, rect.height - padT - padB);
      const clampedX = Math.max(padL, Math.min(padL + plotW, xPx));
      const targetFreq = ((clampedX - padL) / plotW) * fft.nyquistHz;
      let nearestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < fft.bins.length; i++) {
        const d = Math.abs(fft.bins[i].freqHz - targetFreq);
        if (d < bestDist) {
          bestDist = d;
          nearestIdx = i;
        }
      }
      const bin = fft.bins[nearestIdx];
      let acMax = 0;
      for (let k = 1; k < fft.bins.length; k++) {
        if (fft.bins[k].magnitude > acMax) acMax = fft.bins[k].magnitude;
      }
      const linearMax = Math.max(1e-4, (acMax > 1e-5 ? acMax : fft.dcMagnitude) * 1.15);
      const norm =
        fftYScale === 'db'
          ? Math.max(0, Math.min(1, (bin.db + 90) / 90))
          : Math.max(0, Math.min(1, bin.magnitude / linearMax));
      const yPx = padT + (1 - norm) * plotH;
      const snappedX = padL + (bin.freqHz / fft.nyquistHz) * plotW;

      let harmonicOrder: number | null = null;
      if (fft.fundamentalHz > 1e-3 && bin.freqHz > fft.binResolutionHz * 1.5) {
        const nearH = Math.round(bin.freqHz / fft.fundamentalHz);
        if (
          nearH >= 1 &&
          nearH <= 16 &&
          Math.abs(bin.freqHz - nearH * fft.fundamentalHz) <=
            Math.max(fft.binResolutionHz * 1.6, fft.fundamentalHz * 0.045)
        ) {
          harmonicOrder = nearH;
        }
      }

      const ch = effectiveChannelMap.get(fft.channelId);
      setHoverInfo({
        kind: 'fft',
        xPx: snappedX,
        yPx,
        freqHz: bin.freqHz,
        magnitude: bin.magnitude,
        db: bin.db,
        harmonicOrder,
        unit: ch?.unit ?? '',
      });
      return;
    }

    const { windowFrames, tMin, tMax } = getActiveWindowData();
    if (windowFrames.length === 0 || rect.width <= 0) {
      setHoverInfo(null);
      return;
    }
    const targetT = tMin + (xPx / rect.width) * (tMax - tMin);
    let nearest = windowFrames[0];
    let bestDist = Math.abs(nearest.t - targetT);
    for (const f of windowFrames) {
      const d = Math.abs(f.t - targetT);
      if (d < bestDist) {
        bestDist = d;
        nearest = f;
      }
    }
    const rows: Array<{ slotIdx: number; name: string; color: string; value: number; text: string }> = [];
    effectiveSlots.forEach((slot, idx) => {
      if (!slot.enabled || !slot.channelId) return;
      const v = nearest.values[slot.channelId];
      const ch = effectiveChannelMap.get(slot.channelId);
      if (v !== undefined) {
        rows.push({
          slotIdx: idx,
          name: idx === MATH_SLOT_IDX && mathChannelMeta ? `MATH (${mathChannelMeta.compName})` : TRACE_NAMES[idx],
          color: TRACE_COLORS[idx],
          value: v,
          text: formatEngineering(v, ch?.unit ?? ''),
        });
      }
    });
    setHoverInfo({ kind: 'time', xPx, t: nearest.t, rows });
  };

  const isMathSelected = selectedSlotIdx === MATH_SLOT_IDX;
  const activeSlot = effectiveSlots[selectedSlotIdx] ?? effectiveSlots[0];
  const activeChannelMeta = effectiveChannelMap.get(activeSlot.channelId);
  const activeProbeForSlot = isMathSelected
    ? null
    : scopeProbes.find((p) => p.channelSlot === selectedSlotIdx) ?? null;
  const activeChannelHasSamples = (() => {
    if (!activeSlot.channelId) return false;
    const base = holding && frozenFrames ? frozenFrames : getScopeFrames();
    const frames = isMathSelected ? maybeAugmentMathFrames(base) : base;
    return frames.some((f) => f.values[activeSlot.channelId] !== undefined);
  })();

  const handleExportCsv = () => {
    if (!activeSlot.channelId) return;
    const base = holding && frozenFrames ? frozenFrames : getScopeFrames();
    const frames = isMathSelected ? maybeAugmentMathFrames(base) : base;
    if (frames.length === 0) return;
    const csvText = buildScopeChannelCsv(
      frames,
      activeSlot.channelId,
      activeChannelMeta?.label ?? TRACE_NAMES[selectedSlotIdx],
      activeChannelMeta?.unit
    );
    const safeSlug = (activeChannelMeta?.label || TRACE_NAMES[selectedSlotIdx])
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `scope-${TRACE_NAMES[selectedSlotIdx].toLowerCase()}-${safeSlug || 'trace'}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const buildActiveScopeSvgMarkup = (): { svg: string; slug: string } | null => {
    const base = holding && frozenFrames ? frozenFrames : getScopeFrames();
    const frames = maybeAugmentMathFrames(base);
    if (frames.length === 0) return null;

    const descriptors: ScopeExportChannelDescriptor[] = [];
    effectiveSlots.forEach((slot, idx) => {
      if (!slot.enabled || !slot.channelId) return;
      const meta = effectiveChannelMap.get(slot.channelId);
      descriptors.push({
        slotName: TRACE_NAMES[idx],
        channelId: slot.channelId,
        label: meta?.label ?? TRACE_NAMES[idx],
        unit: meta?.unit ?? '',
        color: TRACE_COLORS[idx],
      });
    });

    if (descriptors.length === 0) return null;
    const tEnd = frames[frames.length - 1].t;
    const tStart = Math.max(frames[0].t, tEnd - windowSec);
    const windowSlice = frames.filter((f) => f.t >= tStart - 0.005);
    const svg = buildOscilloscopeSvg({
      title: `MechaSim 4-Channel Oscilloscope (${timebase.label} · ${layoutMode.toUpperCase()})`,
      layoutMode,
      frames: windowSlice.length > 0 ? windowSlice : frames,
      channels: descriptors,
      fftResult,
      fftYScale,
    });
    const slug = sanitizeExportSlug(
      activeChannelMeta?.label ?? TRACE_NAMES[selectedSlotIdx] ?? 'waveform'
    );
    return { svg, slug };
  };

  const handleExportSvg = () => {
    const built = buildActiveScopeSvgMarkup();
    if (!built) return;
    downloadTextArtifact(
      built.svg,
      `mechasim-oscilloscope-${built.slug}.svg`,
      'image/svg+xml;charset=utf-8'
    );
  };

  const handleExportPng = () => {
    const slug = sanitizeExportSlug(
      activeChannelMeta?.label ?? TRACE_NAMES[selectedSlotIdx] ?? 'waveform'
    );
    if (canvasRef.current && canvasRef.current.width > 0 && canvasRef.current.height > 0) {
      exportCanvasGraphToPng(
        canvasRef.current,
        `mechasim-oscilloscope-${slug}.png`,
        `MechaSim 4-Channel Oscilloscope (${timebase.label})`,
        `${TRACE_NAMES[selectedSlotIdx]} · ${activeChannelMeta?.label ?? 'Waveform Capture'}`
      );
      return;
    }
    const built = buildActiveScopeSvgMarkup();
    if (built) {
      exportSvgStringToPng(built.svg, `mechasim-oscilloscope-${built.slug}.png`);
    }
  };

  if (!open) return null;

  return (
    <section
      aria-label="Simulation Scope Oscilloscope"
      style={{ height: panelHeight }}
      className="shrink-0 border-t border-[var(--fs-border-strong)] bg-[var(--fs-surface)] flex flex-col select-none relative z-20"
    >
      {/* Drag-to-resize top handle */}
      <div
        role="separator"
        aria-orientation="horizontal"
        title="Drag to resize oscilloscope height"
        onPointerDown={(e) => {
          e.preventDefault();
          resizeRef.current = { startY: e.clientY, startH: panelHeight };
          setResizing(true);
        }}
        className={`h-1.5 w-full cursor-row-resize flex items-center justify-center transition-colors ${
          resizing ? 'bg-[var(--fs-accent)]' : 'bg-[var(--fs-surface-alt)] hover:bg-[var(--fs-accent)]/60'
        }`}
      >
        <GripHorizontal className="w-3.5 h-3.5 text-[var(--fs-text-4)]" />
      </div>

      {/* Top Instrument Control Bar */}
      <div className="px-3 py-1.5 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <Activity className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="font-semibold text-[var(--fs-text-1)] whitespace-nowrap">
            Simulation Scope
          </span>
          <span
            className={`px-1.5 py-0.5 rounded text-[10px] font-mono uppercase border ${
              holding
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                : simRunning
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-[var(--fs-input)] border-[var(--fs-border)] text-[var(--fs-text-3)]'
            }`}
          >
            {holding ? 'HOLD' : simRunning ? '400 Hz LIVE' : 'IDLE'}
          </span>

          {/* Channel Enable Tabs CH1-CH4 + MATH */}
          <div className="flex items-center gap-1 ml-1">
            {([0, 1, 2, 3] as const).map((idx) => {
              const name = TRACE_NAMES[idx];
              const slot = slots[idx];
              const active = selectedSlotIdx === idx;
              const color = TRACE_COLORS[idx];
              return (
                <div
                  key={name}
                  className={`flex items-center rounded border text-[10.5px] font-mono transition-colors ${
                    active
                      ? 'bg-[var(--fs-elevated)] border-[var(--fs-border-strong)]'
                      : 'bg-[var(--fs-input)] border-[var(--fs-border)] opacity-85'
                  }`}
                >
                  <input
                    type="checkbox"
                    aria-label={`Enable ${name}`}
                    checked={slot.enabled}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setSlots((prev) =>
                        prev.map((s, i) => (i === idx ? { ...s, enabled: checked } : s))
                      );
                    }}
                    className="ml-1.5 w-3 h-3 cursor-pointer"
                    style={{ accentColor: color }}
                  />
                  <button
                    type="button"
                    onClick={() => setSelectedSlotIdx(idx)}
                    className="px-1.5 py-0.5 font-semibold cursor-pointer"
                    style={{ color: slot.enabled ? color : 'var(--fs-text-4)' }}
                  >
                    {name}
                  </button>
                </div>
              );
            })}

            <div
              className={`flex items-center rounded border text-[10.5px] font-mono transition-colors ${
                selectedSlotIdx === MATH_SLOT_IDX
                  ? 'bg-[var(--fs-elevated)] border-purple-400/70'
                  : mathCfg.enabled
                    ? 'bg-purple-500/15 border-purple-500/45'
                    : 'bg-[var(--fs-input)] border-[var(--fs-border)] opacity-85'
              }`}
            >
              <input
                type="checkbox"
                aria-label="Enable MATH"
                checked={mathCfg.enabled}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setMathCfg((prev) => ({ ...prev, enabled: checked }));
                  if (!checked && selectedSlotIdx === MATH_SLOT_IDX) {
                    setSelectedSlotIdx(0);
                  }
                }}
                className="ml-1.5 w-3 h-3 cursor-pointer"
                style={{ accentColor: TRACE_COLORS[MATH_SLOT_IDX] }}
              />
              <button
                type="button"
                onClick={() => {
                  setMathCfg((prev) => ({ ...prev, enabled: true }));
                  setSelectedSlotIdx(MATH_SLOT_IDX);
                }}
                title="Mathematical Operations trace (A + B, A − B, A × B)"
                className="flex items-center gap-0.5 px-1.5 py-0.5 font-semibold cursor-pointer"
                style={{
                  color: mathCfg.enabled ? TRACE_COLORS[MATH_SLOT_IDX] : 'var(--fs-text-4)',
                }}
              >
                <Sigma className="w-3 h-3" />
                <span>MATH</span>
              </button>
            </div>
          </div>

          {/* Layout Mode Toggle: Stacked Channels, Unified Overlay, and FFT Analysis */}
          <div
            role="group"
            aria-label="Waveform layout mode"
            className="inline-flex rounded border border-[var(--fs-border-strong)] bg-[var(--fs-input)] overflow-hidden ml-1 shrink-0"
          >
            <button
              type="button"
              aria-pressed={layoutMode === 'stacked'}
              onClick={() => {
                setHoverInfo(null);
                setLayoutMode('stacked');
              }}
              title="Stacked channel view (separate vertical lane per active channel)"
              className={`flex items-center gap-1 px-1.5 py-0.5 text-[10.5px] font-mono cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                layoutMode === 'stacked'
                  ? 'bg-[var(--fs-accent)] text-white font-semibold'
                  : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
              }`}
            >
              <Rows3 className="w-3 h-3" />
              <span>Stacked</span>
            </button>
            <button
              type="button"
              aria-pressed={layoutMode === 'overlay'}
              onClick={() => {
                setHoverInfo(null);
                setLayoutMode('overlay');
              }}
              title="Unified single-plot overlay (compare signals on one shared grid)"
              className={`flex items-center gap-1 px-1.5 py-0.5 text-[10.5px] font-mono cursor-pointer whitespace-nowrap shrink-0 border-l border-[var(--fs-border-strong)] transition-colors ${
                layoutMode === 'overlay'
                  ? 'bg-[var(--fs-accent)] text-white font-semibold'
                  : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
              }`}
            >
              <Layers className="w-3 h-3" />
              <span>Overlay</span>
            </button>
            <button
              type="button"
              aria-pressed={layoutMode === 'fft'}
              onClick={() => {
                setHoverInfo(null);
                setLayoutMode('fft');
              }}
              title="FFT Analysis (frequency-domain spectrum for harmonics & noise)"
              className={`flex items-center gap-1 px-1.5 py-0.5 text-[10.5px] font-mono cursor-pointer whitespace-nowrap shrink-0 border-l border-[var(--fs-border-strong)] transition-colors ${
                layoutMode === 'fft'
                  ? 'bg-[var(--fs-accent)] text-white font-semibold'
                  : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
              }`}
            >
              <BarChart3 className="w-3 h-3" />
              <span>FFT Analysis</span>
            </button>
          </div>

          <button
            type="button"
            aria-pressed={peakHold}
            onClick={() => {
              setPeakHold((prev) => {
                if (prev) {
                  peakHoldMapRef.current.clear();
                  fftPeakHoldRef.current = null;
                  setPeakHoldBySlot([null, null, null, null, null]);
                }
                return !prev;
              });
            }}
            title="Peak Hold: draw faint lines showing historical maximum & minimum signal levels per channel"
            className={`flex items-center gap-1 px-2 py-0.5 rounded border text-[10.5px] font-mono cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
              peakHold
                ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300 font-semibold'
                : 'bg-[var(--fs-input)] border-[var(--fs-border-strong)] text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
            }`}
          >
            <TrendingUp className="w-3 h-3" />
            <span>Peak Hold</span>
          </button>
        </div>

        {/* Timebase + Trigger + Transport Controls */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <label className="flex items-center gap-1 text-[10.5px] text-[var(--fs-text-3)]">
            <span>Time:</span>
            <select
              aria-label="Oscilloscope timebase"
              value={timebaseIdx}
              onChange={(e) => setTimebaseIdx(Number(e.target.value))}
              className="bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 text-[11px] font-mono text-[var(--fs-text-1)] cursor-pointer"
            >
              {TIMEBASE_OPTIONS.map((opt, idx) => (
                <option key={opt.label} value={idx}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-1 text-[10.5px] text-[var(--fs-text-3)]">
            <Crosshair className="w-3 h-3 shrink-0" style={{ color: TRACE_COLORS[triggerSlot] }} />
            <select
              aria-label="Trigger source"
              value={triggerSlot}
              onChange={(e) => setTriggerSlot(Number(e.target.value))}
              className="bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 text-[11px] font-mono text-[var(--fs-text-1)] cursor-pointer max-w-[130px]"
            >
              {([0, 1, 2, 3] as const).map((i) => {
                const n = TRACE_NAMES[i];
                const slot = slots[i];
                if (!slot.enabled) return null;
                const ch = channelMap.get(slot.channelId);
                return (
                  <option key={n} value={i}>
                    {ch ? `${n} · ${ch.compName}` : `Trig ${n}`}
                  </option>
                );
              })}
              {slots.every((s) => !s.enabled) && (
                <option value={triggerSlot}>No active channel</option>
              )}
            </select>
          </label>

          <select
            aria-label="Trigger mode"
            value={triggerMode}
            onChange={(e) => {
              const mode = e.target.value as ScopeTriggerMode;
              setTriggerMode(mode);
              if (mode === 'single') {
                setHolding(false);
                setFrozenFrames(null);
                setSingleArmed(true);
              }
            }}
            className="bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1 py-0.5 text-[11px] font-mono text-[var(--fs-text-1)] cursor-pointer"
          >
            <option value="auto">Auto</option>
            <option value="normal">Normal</option>
            <option value="single">Single</option>
          </select>

          <div
            role="group"
            aria-label="Trigger edge slope"
            className="inline-flex rounded border border-[var(--fs-border-strong)] bg-[var(--fs-input)] overflow-hidden"
          >
            <button
              type="button"
              aria-pressed={triggerEdge === 'rising'}
              onClick={() => setTriggerEdge('rising')}
              title="Trigger on rising edge crossing threshold"
              className={`px-1.5 py-0.5 text-[10.5px] font-mono cursor-pointer whitespace-nowrap ${
                triggerEdge === 'rising'
                  ? 'bg-[var(--fs-accent)] text-white font-semibold'
                  : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
              }`}
            >
              ↗ Rise
            </button>
            <button
              type="button"
              aria-pressed={triggerEdge === 'falling'}
              onClick={() => setTriggerEdge('falling')}
              title="Trigger on falling edge crossing threshold"
              className={`px-1.5 py-0.5 text-[10.5px] font-mono cursor-pointer whitespace-nowrap border-l border-[var(--fs-border-strong)] ${
                triggerEdge === 'falling'
                  ? 'bg-[var(--fs-accent)] text-white font-semibold'
                  : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
              }`}
            >
              ↘ Fall
            </button>
          </div>

          <div className="flex items-center gap-0.5">
            <input
              type="number"
              step={0.5}
              aria-label="Trigger level"
              title="Trigger threshold level"
              value={triggerLevel}
              onChange={(e) => {
                const parsed = Number(e.target.value);
                setTriggerLevel(Number.isFinite(parsed) ? parsed : 0);
              }}
              className="w-14 bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 text-[11px] font-mono text-right text-[var(--fs-text-1)]"
            />
            <button
              type="button"
              onClick={() => {
                const st = statsBySlot[triggerSlot];
                if (st && st.count > 0) {
                  setTriggerLevel(Number(((st.min + st.max) / 2).toFixed(2)));
                } else {
                  const ch = channelMap.get(slots[triggerSlot]?.channelId ?? '');
                  if (ch) {
                    setTriggerLevel(Number(((ch.minRange + ch.maxRange) / 2).toFixed(2)));
                  }
                }
              }}
              title="Snap trigger threshold to active channel midpoint"
              className="px-1.5 py-0.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-input)] hover:bg-[var(--fs-elevated)] text-[10px] font-mono text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] cursor-pointer whitespace-nowrap"
            >
              Mid
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              if (holding) {
                setHolding(false);
                setFrozenFrames(null);
                setSingleArmed(true);
              } else {
                setFrozenFrames([...getScopeFrames()]);
                setHolding(true);
              }
            }}
            className={`flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium cursor-pointer ${
              holding
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                : 'bg-[var(--fs-elevated)] border-[var(--fs-border-strong)] text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated-hover)]'
            }`}
          >
            {holding ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
            <span>{holding ? (triggerMode === 'single' ? 'Arm' : 'Run') : 'Hold'}</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!activeChannelHasSamples}
            aria-label="Export to CSV"
            title={`Export ${TRACE_NAMES[selectedSlotIdx]} time-series telemetry to CSV`}
            className="flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-1)] text-[11px] font-medium whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
          >
            <Download className="w-3 h-3" />
            <span>Export to CSV</span>
          </button>

          <button
            type="button"
            data-testid="scope-export-svg-btn"
            onClick={handleExportSvg}
            disabled={!activeChannelHasSamples}
            aria-label="Export oscilloscope graph to SVG"
            title="Export oscilloscope waveform graph as publication-ready vector SVG"
            className="flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-1)] text-[11px] font-medium whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
          >
            <Download className="w-3 h-3 text-sky-400" />
            <span>SVG</span>
          </button>

          <button
            type="button"
            data-testid="scope-export-png-btn"
            onClick={handleExportPng}
            disabled={!activeChannelHasSamples}
            aria-label="Export oscilloscope graph to PNG"
            title="Export oscilloscope screen capture as high-DPI PNG image"
            className="flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-1)] text-[11px] font-medium whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
          >
            <Download className="w-3 h-3 text-emerald-400" />
            <span>PNG</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setFrozenFrames(null);
              setHolding(false);
              setSingleArmed(true);
              peakHoldMapRef.current.clear();
              fftPeakHoldRef.current = null;
              setPeakHoldBySlot([null, null, null, null, null]);
              onClearScope();
            }}
            title="Clear oscilloscope buffer & peak history"
            className="p-1 rounded border border-[var(--fs-border)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close oscilloscope"
            className="p-1 rounded text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Mathematical Operations Expression Strip (visible when MATH trace is enabled) */}
      {mathCfg.enabled && (
        <div
          aria-label="Oscilloscope Math Channel Formula"
          className="px-3 py-1 bg-[var(--fs-surface)] border-b border-[var(--fs-border)] flex flex-wrap items-center justify-between gap-2 text-[11px]"
        >
          <div className="flex items-center gap-2 flex-wrap">
            <span
              className="font-mono font-semibold flex items-center gap-1"
              style={{ color: TRACE_COLORS[MATH_SLOT_IDX] }}
            >
              <Sigma className="w-3 h-3" />
              <span>MATH =</span>
            </span>

            <select
              aria-label="Math operand A"
              value={mathCfg.slotA}
              onChange={(e) =>
                setMathCfg((prev) => ({
                  ...prev,
                  slotA: Number(e.target.value) as 0 | 1 | 2 | 3,
                }))
              }
              className="bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 text-[10.5px] font-mono text-[var(--fs-text-1)] cursor-pointer max-w-[165px]"
            >
              {([0, 1, 2, 3] as const).map((i) => {
                const ch = channelMap.get(slots[i].channelId);
                return (
                  <option key={i} value={i}>
                    {TRACE_NAMES[i]}
                    {ch ? ` · ${ch.compName} (${ch.unit})` : ' (Unassigned)'}
                    {!slots[i].enabled ? ' [Hidden]' : ''}
                  </option>
                );
              })}
            </select>

            <div
              role="group"
              aria-label="Math operation"
              className="inline-flex rounded border border-[var(--fs-border-strong)] bg-[var(--fs-input)] overflow-hidden"
            >
              {(
                [
                  { op: 'add' as ScopeMathOp, lbl: '+ Add', hint: 'Addition (A + B)' },
                  { op: 'sub' as ScopeMathOp, lbl: '− Diff', hint: 'Relative difference (A − B)' },
                  { op: 'mul' as ScopeMathOp, lbl: '× Mul', hint: 'Product / Instantaneous power (A × B)' },
                ] as const
              ).map((item, idx) => (
                <button
                  key={item.op}
                  type="button"
                  aria-pressed={mathCfg.op === item.op}
                  onClick={() => setMathCfg((prev) => ({ ...prev, op: item.op }))}
                  title={item.hint}
                  className={`px-2 py-0.5 text-[10.5px] font-mono cursor-pointer whitespace-nowrap ${
                    idx > 0 ? 'border-l border-[var(--fs-border-strong)]' : ''
                  } ${
                    mathCfg.op === item.op
                      ? 'bg-purple-600 text-white font-semibold'
                      : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                  }`}
                >
                  {item.lbl}
                </button>
              ))}
            </div>

            <select
              aria-label="Math operand B"
              value={mathCfg.slotB}
              onChange={(e) =>
                setMathCfg((prev) => ({
                  ...prev,
                  slotB: Number(e.target.value) as 0 | 1 | 2 | 3,
                }))
              }
              className="bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 text-[10.5px] font-mono text-[var(--fs-text-1)] cursor-pointer max-w-[165px]"
            >
              {([0, 1, 2, 3] as const).map((i) => {
                const ch = channelMap.get(slots[i].channelId);
                return (
                  <option key={i} value={i}>
                    {TRACE_NAMES[i]}
                    {ch ? ` · ${ch.compName} (${ch.unit})` : ' (Unassigned)'}
                    {!slots[i].enabled ? ' [Hidden]' : ''}
                  </option>
                );
              })}
            </select>
          </div>

          <div className="flex items-center gap-3 font-mono tabular-nums text-[10.5px] text-[var(--fs-text-3)]">
            {mathChannelMeta && (
              <>
                <span>
                  Unit: <strong className="text-[var(--fs-text-1)]">{mathChannelMeta.unit}</strong>
                </span>
                {statsBySlot[MATH_SLOT_IDX] && (
                  <>
                    <span>
                      Avg{' '}
                      <strong className="text-purple-300">
                        {formatEngineering(statsBySlot[MATH_SLOT_IDX]!.avg, mathChannelMeta.unit)}
                      </strong>
                    </span>
                    <span>
                      Now{' '}
                      <strong className="text-[var(--fs-text-1)]">
                        {formatEngineering(statsBySlot[MATH_SLOT_IDX]!.latest, mathChannelMeta.unit)}
                      </strong>
                    </span>
                  </>
                )}
              </>
            )}
            <button
              type="button"
              onClick={() => {
                setMathCfg((prev) => ({ ...prev, enabled: false }));
                if (selectedSlotIdx === MATH_SLOT_IDX) setSelectedSlotIdx(0);
              }}
              title="Disable MATH trace"
              className="text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main CRT Canvas + Active Channel Vertical Controls */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <div className="flex-1 min-w-0 relative bg-[#060c11]">
          <canvas
            ref={canvasRef}
            onMouseMove={handleMouseMove}
            onMouseLeave={() => setHoverInfo(null)}
            className="w-full h-full block cursor-crosshair"
          />

          {/* Floating Crosshair Sample HUD */}
          {hoverInfo && hoverInfo.kind === 'time' && hoverInfo.rows.length > 0 && (
            <div className="pointer-events-none absolute top-2 left-2 px-2.5 py-1.5 rounded bg-slate-950/90 border border-slate-700/80 text-[10.5px] font-mono tabular-nums text-slate-200 space-y-0.5 shadow-lg">
              <div className="text-slate-400">t = {hoverInfo.t.toFixed(4)} s</div>
              {hoverInfo.rows.map((r) => (
                <div key={r.name} className="flex items-center justify-between gap-3">
                  <span style={{ color: r.color }}>{r.name}</span>
                  <span>{r.text}</span>
                </div>
              ))}
            </div>
          )}
          {hoverInfo && hoverInfo.kind === 'fft' && (
            <div className="pointer-events-none absolute top-6 right-4 px-2.5 py-1.5 rounded bg-slate-950/92 border border-slate-700/80 text-[10.5px] font-mono tabular-nums text-slate-200 space-y-0.5 shadow-lg">
              <div className="flex items-center justify-between gap-3">
                <span className="text-slate-400">Freq</span>
                <span>
                  {hoverInfo.freqHz.toFixed(2)} Hz
                  {hoverInfo.harmonicOrder === 1
                    ? ' (f1)'
                    : hoverInfo.harmonicOrder !== null
                      ? ` (H${hoverInfo.harmonicOrder})`
                      : ''}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-slate-400">Mag</span>
                <span>{formatEngineering(hoverInfo.magnitude, hoverInfo.unit)}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-slate-400">Level</span>
                <span>{hoverInfo.db.toFixed(1)} dB</span>
              </div>
            </div>
          )}
        </div>

        {/* Right Side Active-Channel Inspector */}
        <div className="w-64 shrink-0 border-l border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-2 flex flex-col justify-between gap-2 text-[11px] overflow-y-auto">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span
                className="font-mono font-semibold text-xs"
                style={{ color: TRACE_COLORS[selectedSlotIdx] }}
              >
                {TRACE_NAMES[selectedSlotIdx]} {layoutMode === 'fft' ? 'Spectrum' : 'Probe'}
              </span>
              {layoutMode === 'fft' ? (
                <div
                  role="group"
                  aria-label="FFT magnitude scale"
                  className="inline-flex rounded border border-[var(--fs-border-strong)] bg-[var(--fs-input)] overflow-hidden"
                >
                  <button
                    type="button"
                    aria-pressed={fftYScale === 'db'}
                    onClick={() => setFftYScale('db')}
                    className={`px-1.5 py-0.5 text-[10px] font-mono cursor-pointer ${
                      fftYScale === 'db'
                        ? 'bg-[var(--fs-accent)] text-white font-semibold'
                        : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                    }`}
                  >
                    dB
                  </button>
                  <button
                    type="button"
                    aria-pressed={fftYScale === 'linear'}
                    onClick={() => setFftYScale('linear')}
                    className={`px-1.5 py-0.5 text-[10px] font-mono cursor-pointer border-l border-[var(--fs-border-strong)] ${
                      fftYScale === 'linear'
                        ? 'bg-[var(--fs-accent)] text-white font-semibold'
                        : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                    }`}
                  >
                    Linear
                  </button>
                </div>
              ) : (
                <label className="flex items-center gap-1 text-[10px] text-[var(--fs-text-2)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={activeSlot.autoScale}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      if (isMathSelected) {
                        setMathCfg((prev) => ({ ...prev, autoScale: checked }));
                      } else {
                        setSlots((prev) =>
                          prev.map((s, i) => (i === selectedSlotIdx ? { ...s, autoScale: checked } : s))
                        );
                      }
                    }}
                  />
                  <span>Auto Y</span>
                </label>
              )}
            </div>

            {isMathSelected ? (
              <div className="rounded border border-purple-500/35 bg-[var(--fs-input)] px-2 py-1.5 text-[10.5px] font-mono text-purple-200 flex items-center justify-between">
                <span>
                  {mathChannelMeta ? mathChannelMeta.compName : 'Select CH1–CH4 operands'}
                </span>
                <span className="text-[var(--fs-text-3)]">
                  {mathChannelMeta?.unit ?? '—'}
                </span>
              </div>
            ) : (
              <select
                aria-label={`Select signal for ${TRACE_NAMES[selectedSlotIdx]}`}
                value={activeSlot.channelId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  const meta = channelMap.get(nextId);
                  setSlots((prev) =>
                    prev.map((s, i) =>
                      i === selectedSlotIdx
                        ? {
                            ...s,
                            enabled: true,
                            channelId: nextId,
                            scalePerDiv: meta
                              ? niceScalePerDiv(meta.maxRange - meta.minRange)
                              : s.scalePerDiv,
                          }
                        : s
                    )
                  );
                }}
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-1 text-[11px] text-[var(--fs-text-1)]"
              >
                {discoveredChannels.length === 0 ? (
                  <option value="">No signals in circuit</option>
                ) : (
                  discoveredChannels.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      {ch.label}
                    </option>
                  ))
                )}
              </select>
            )}

            {/* User Wire Probe Controls (CH1..CH4 only) */}
            {!isMathSelected && (onPlaceWireProbe || activeProbeForSlot) && (
              <div className="flex items-center justify-between gap-1 rounded border border-[var(--fs-border)] bg-[var(--fs-input)] px-1.5 py-1">
                {activeProbeForSlot ? (
                  <>
                    <div className="flex items-center gap-1 min-w-0">
                      <LocateFixed
                        className="w-3 h-3 shrink-0"
                        style={{ color: TRACE_COLORS[selectedSlotIdx] }}
                      />
                      <span className="text-[10px] font-mono text-[var(--fs-text-2)] truncate">
                        {activeProbeForSlot.connId ? 'Wire Clipped' : 'Drag Pin to Wire'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {onChangeProbeMetric && (() => {
                        const snappedConnDomain = activeProbeForSlot.connId
                          ? simSnapshot?.connectionStates[activeProbeForSlot.connId]?.domain
                          : undefined;
                        const metricChoices: Array<{ m: ScopeProbeMetric; lbl: string }> =
                          snappedConnDomain === 'fluid'
                            ? [
                                { m: 'pressure', lbl: 'bar' },
                                { m: 'flow', lbl: 'L/m' },
                              ]
                            : [
                                { m: 'voltage', lbl: 'V' },
                                { m: 'current', lbl: 'A' },
                              ];
                        return metricChoices.map((opt) => (
                          <button
                            key={opt.m}
                            type="button"
                            onClick={() => onChangeProbeMetric(activeProbeForSlot.id, opt.m)}
                            className={`px-1 py-0.5 rounded text-[9.5px] font-mono cursor-pointer ${
                              activeProbeForSlot.metric === opt.m
                                ? 'bg-[var(--fs-accent)] text-white font-semibold'
                                : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                            }`}
                          >
                            {opt.lbl}
                          </button>
                        ));
                      })()}
                      {onRemoveProbe && (
                        <button
                          type="button"
                          title={`Remove ${TRACE_NAMES[selectedSlotIdx]} wire probe`}
                          onClick={() => onRemoveProbe(activeProbeForSlot.id)}
                          className="p-0.5 text-[var(--fs-text-3)] hover:text-rose-400 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => onPlaceWireProbe?.(selectedSlotIdx as 0 | 1 | 2 | 3)}
                    className="w-full flex items-center justify-center gap-1.5 py-0.5 text-[10.5px] font-medium text-[var(--fs-accent-text)] hover:text-white cursor-pointer whitespace-nowrap"
                  >
                    <LocateFixed className="w-3 h-3" />
                    <span>Place {TRACE_NAMES[selectedSlotIdx]} Wire Probe</span>
                  </button>
                )}
              </div>
            )}

            {layoutMode !== 'fft' ? (
              <div className="grid grid-cols-2 gap-1.5">
                <label className="space-y-0.5">
                  <span className="text-[10px] text-[var(--fs-text-3)]">
                    Scale ({activeChannelMeta?.unit ?? 'u'}/div)
                  </span>
                  <select
                    disabled={activeSlot.autoScale}
                    value={activeSlot.scalePerDiv}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (isMathSelected) {
                        setMathCfg((prev) => ({ ...prev, scalePerDiv: val }));
                      } else {
                        setSlots((prev) =>
                          prev.map((s, i) => (i === selectedSlotIdx ? { ...s, scalePerDiv: val } : s))
                        );
                      }
                    }}
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 text-[11px] font-mono text-[var(--fs-text-1)] disabled:opacity-50"
                  >
                    {SCALE_PER_DIV_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-0.5">
                  <span className="text-[10px] text-[var(--fs-text-3)] flex items-center justify-between">
                    <span>Y Offset</span>
                    <span className="font-mono">{activeSlot.offsetDiv.toFixed(1)}d</span>
                  </span>
                  <div className="flex items-center gap-1 pt-0.5">
                    <input
                      type="range"
                      min={-3}
                      max={3}
                      step={0.25}
                      value={activeSlot.offsetDiv}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (isMathSelected) {
                          setMathCfg((prev) => ({ ...prev, offsetDiv: val }));
                        } else {
                          setSlots((prev) =>
                            prev.map((s, i) => (i === selectedSlotIdx ? { ...s, offsetDiv: val } : s))
                          );
                        }
                      }}
                      className="w-full accent-[var(--fs-accent)]"
                    />
                    <button
                      type="button"
                      title="Zero vertical offset"
                      onClick={() => {
                        if (isMathSelected) {
                          setMathCfg((prev) => ({ ...prev, offsetDiv: 0 }));
                        } else {
                          setSlots((prev) =>
                            prev.map((s, i) => (i === selectedSlotIdx ? { ...s, offsetDiv: 0 } : s))
                          );
                        }
                      }}
                      className="p-0.5 text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                    </button>
                  </div>
                </label>
              </div>
            ) : (
              fftResult &&
              fftResult.peaks.length > 0 && (
                <div className="rounded border border-[var(--fs-border)] bg-[var(--fs-input)] p-1.5 space-y-1 font-mono tabular-nums text-[10px]">
                  <div className="text-[var(--fs-text-3)] flex items-center justify-between">
                    <span>Harmonics & Noise Peaks</span>
                    <span>{fftResult.fftSize}pt</span>
                  </div>
                  <div className="space-y-0.5 max-h-16 overflow-y-auto">
                    {fftResult.peaks.slice(0, 4).map((p, idx) => (
                      <div key={idx} className="flex items-center justify-between gap-2">
                        <span
                          className={
                            p.harmonicOrder === 1
                              ? 'text-slate-100 font-semibold'
                              : p.harmonicOrder !== null
                                ? 'text-sky-400'
                                : 'text-rose-400'
                          }
                        >
                          {p.harmonicOrder === 1
                            ? 'f1'
                            : p.harmonicOrder !== null
                              ? `H${p.harmonicOrder}`
                              : 'Noise'}
                        </span>
                        <span className="text-[var(--fs-text-1)]">{p.freqHz.toFixed(1)} Hz</span>
                        <span className="text-[var(--fs-text-3)]">
                          {formatEngineering(p.magnitude, activeChannelMeta?.unit ?? '')}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )
            )}
          </div>

          {/* Active Channel Live Stats (Time-Domain vs FFT Spectrum Metrics) */}
          {layoutMode === 'fft' ? (
            (() => {
              const unit = activeChannelMeta?.unit ?? '';
              return (
                <div className="rounded border border-[var(--fs-border)] bg-[var(--fs-input)] p-1.5 grid grid-cols-3 gap-x-1.5 gap-y-1 font-mono tabular-nums text-[10px]">
                  <div>
                    <span className="text-[var(--fs-text-4)] block">Fund f1</span>
                    <span className="text-[var(--fs-text-1)]">
                      {fftResult && fftResult.fundamentalHz > 0.05
                        ? `${fftResult.fundamentalHz.toFixed(1)} Hz`
                        : 'DC'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--fs-text-4)] block">Peak</span>
                    <span className="text-[var(--fs-text-1)]">
                      {fftResult ? formatEngineering(fftResult.fundamentalMag, unit) : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--fs-text-4)] block">THD</span>
                    <span className="text-[var(--fs-text-1)]">
                      {fftResult ? `${fftResult.thdPct.toFixed(1)}%` : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--fs-text-4)] block">DC</span>
                    <span className="text-[var(--fs-text-1)]">
                      {fftResult ? formatEngineering(fftResult.dcSigned, unit) : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--fs-text-4)] block">Floor</span>
                    <span className="text-[var(--fs-text-1)]">
                      {fftResult ? `${fftResult.noiseFloorDb.toFixed(0)} dB` : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--fs-text-4)] block">Span</span>
                    <span className="text-[var(--fs-text-1)]">
                      {fftResult ? `${fftResult.nyquistHz.toFixed(0)} Hz` : '—'}
                    </span>
                  </div>
                </div>
              );
            })()
          ) : (
            (() => {
              const st = statsBySlot[selectedSlotIdx];
              const pk = peakHold ? peakHoldBySlot[selectedSlotIdx] : null;
              const unit = activeChannelMeta?.unit ?? '';
              return (
                <div className="rounded border border-[var(--fs-border)] bg-[var(--fs-input)] p-1.5 grid grid-cols-3 gap-x-1.5 gap-y-1 font-mono tabular-nums text-[10px]">
                  <div>
                    <span className="text-[var(--fs-text-4)] block">Vpp</span>
                    <span className="text-[var(--fs-text-1)]">{st ? formatEngineering(st.vpp, unit) : '—'}</span>
                  </div>
                  <div>
                    <span className="text-[var(--fs-text-4)] block">RMS</span>
                    <span className="text-[var(--fs-text-1)]">{st ? formatEngineering(st.rms, unit) : '—'}</span>
                  </div>
                  <div>
                    <span className="text-[var(--fs-text-4)] block">Freq</span>
                    <span className="text-[var(--fs-text-1)]">
                      {st && st.freqHz > 0.05 ? `${st.freqHz.toFixed(1)} Hz` : 'DC'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--fs-text-4)] block">Avg</span>
                    <span className="text-[var(--fs-text-1)]">{st ? formatEngineering(st.avg, unit) : '—'}</span>
                  </div>
                  <div>
                    <span className="text-[var(--fs-text-4)] block">{pk ? 'Pk Min' : 'Min'}</span>
                    <span className={pk ? 'text-emerald-300' : 'text-[var(--fs-text-1)]'}>
                      {pk ? formatEngineering(pk.min, unit) : st ? formatEngineering(st.min, unit) : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--fs-text-4)] block">{pk ? 'Pk Max' : 'Max'}</span>
                    <span className={pk ? 'text-emerald-300' : 'text-[var(--fs-text-1)]'}>
                      {pk ? formatEngineering(pk.max, unit) : st ? formatEngineering(st.max, unit) : '—'}
                    </span>
                  </div>
                </div>
              );
            })()
          )}
        </div>
      </div>

      {/* Bottom Compact Multi-Channel Measurement Strip */}
      <div className="px-3 py-1 bg-[var(--fs-surface)] border-t border-[var(--fs-border)] flex items-center gap-4 overflow-x-auto text-[10.5px] font-mono tabular-nums shrink-0">
        {effectiveSlots.map((slot, idx) => {
          if (!slot.enabled || !slot.channelId) return null;
          const st = statsBySlot[idx];
          const ch = effectiveChannelMap.get(slot.channelId);
          const unit = ch?.unit ?? '';
          return (
            <button
              key={TRACE_NAMES[idx]}
              type="button"
              onClick={() => setSelectedSlotIdx(idx)}
              className="flex items-center gap-2 whitespace-nowrap cursor-pointer hover:opacity-90"
            >
              <span className="font-semibold" style={{ color: TRACE_COLORS[idx] }}>
                {TRACE_NAMES[idx]}
              </span>
              <span className="text-[var(--fs-text-3)] truncate max-w-[130px]">
                {ch?.compName ?? ''}
              </span>
              <span className="text-[var(--fs-text-1)]">
                {st ? `Now ${formatEngineering(st.latest, unit)}` : '—'}
              </span>
              <span className="text-[var(--fs-text-2)]">
                {st ? `RMS ${formatEngineering(st.rms, unit)}` : ''}
              </span>
              <span className="text-[var(--fs-text-2)]">
                {st
                  ? idx === MATH_SLOT_IDX
                    ? `Avg ${formatEngineering(st.avg, unit)}`
                    : `Vpp ${formatEngineering(st.vpp, unit)}`
                  : ''}
              </span>
              <span className="text-[var(--fs-text-3)]">
                {st && st.freqHz > 0.05 ? `${st.freqHz.toFixed(1)}Hz` : ''}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
};
