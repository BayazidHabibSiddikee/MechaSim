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
} from 'lucide-react';
import { CircuitComponent, SimulationSnapshot } from '../types/circuit';
import {
  ChannelStats,
  ScopeChannelOption,
  ScopeSampleFrame,
  ScopeTriggerEdge,
  ScopeTriggerMode,
  computeChannelStats,
  discoverScopeChannels,
  findTriggerIndex,
} from '../engine/scopeStream';

export interface SimulationScopeProps {
  open: boolean;
  onClose: () => void;
  components: CircuitComponent[];
  simSnapshot: SimulationSnapshot | null;
  simRunning: boolean;
  getScopeFrames: () => ScopeSampleFrame[];
  subscribeScope: (cb: () => void) => () => void;
  onClearScope: () => void;
}

interface ChannelSlotConfig {
  enabled: boolean;
  channelId: string;
  autoScale: boolean;
  scalePerDiv: number; // used when autoScale is false
  offsetDiv: number; // -3..+3 divisions vertical shift
}

const TRACE_COLORS = ['#22c55e', '#38bdf8', '#f59e0b', '#f43f5e'] as const;
const TRACE_NAMES = ['CH1', 'CH2', 'CH3', 'CH4'] as const;

const TIMEBASE_OPTIONS: Array<{ label: string; secPerDiv: number }> = [
  { label: '10 ms/div', secPerDiv: 0.01 },
  { label: '20 ms/div', secPerDiv: 0.02 },
  { label: '50 ms/div', secPerDiv: 0.05 },
  { label: '100 ms/div', secPerDiv: 0.1 },
  { label: '250 ms/div', secPerDiv: 0.25 },
  { label: '500 ms/div', secPerDiv: 0.5 },
  { label: '1 s/div', secPerDiv: 1.0 },
];

const SCALE_PER_DIV_OPTIONS = [0.2, 0.5, 1, 2, 5, 10, 20, 50, 100];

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
  const target = Math.max(0.1, span / 6.2);
  for (const opt of SCALE_PER_DIV_OPTIONS) {
    if (opt >= target) return opt;
  }
  return SCALE_PER_DIV_OPTIONS[SCALE_PER_DIV_OPTIONS.length - 1];
}

function formatEngineering(v: number, unit: string): string {
  if (!Number.isFinite(v)) return `— ${unit}`;
  const abs = Math.abs(v);
  if (unit === 'A' && abs > 0 && abs < 0.2) {
    return `${(v * 1000).toFixed(1)} mA`;
  }
  if (abs >= 100) return `${v.toFixed(1)} ${unit}`;
  if (abs >= 10) return `${v.toFixed(2)} ${unit}`;
  return `${v.toFixed(2)} ${unit}`;
}

export const SimulationScope: React.FC<SimulationScopeProps> = ({
  open,
  onClose,
  components,
  simSnapshot,
  simRunning,
  getScopeFrames,
  subscribeScope,
  onClearScope,
}) => {
  const [panelHeight, setPanelHeight] = useState(275);
  const [resizing, setResizing] = useState(false);
  const resizeRef = useRef<{ startY: number; startH: number } | null>(null);

  const [slots, setSlots] = useState<ChannelSlotConfig[]>(DEFAULT_SLOTS);
  const [selectedSlotIdx, setSelectedSlotIdx] = useState<number>(0);
  const [timebaseIdx, setTimebaseIdx] = useState<number>(1); // 20 ms/div -> 200 ms full screen
  const [triggerSlot, setTriggerSlot] = useState<number>(0);
  const [triggerMode, setTriggerMode] = useState<ScopeTriggerMode>('auto');
  const [triggerEdge, setTriggerEdge] = useState<ScopeTriggerEdge>('rising');
  const [triggerLevel, setTriggerLevel] = useState<number>(5.0);
  const [holding, setHolding] = useState<boolean>(false);
  const [singleArmed, setSingleArmed] = useState<boolean>(true);
  const [frozenFrames, setFrozenFrames] = useState<ScopeSampleFrame[] | null>(null);
  const [hoverInfo, setHoverInfo] = useState<{
    xPx: number;
    t: number;
    rows: Array<{ name: string; color: string; text: string }>;
  } | null>(null);
  const [statsBySlot, setStatsBySlot] = useState<Array<ChannelStats | null>>([
    null,
    null,
    null,
    null,
  ]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawScheduledRef = useRef<number>(0);

  const discoveredChannels = useMemo(
    () => discoverScopeChannels(components, simSnapshot),
    [components, simSnapshot]
  );

  const channelMap = useMemo(() => {
    const map = new Map<string, ScopeChannelOption>();
    for (const c of discoveredChannels) map.set(c.id, c);
    return map;
  }, [discoveredChannels]);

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

  const timebase = TIMEBASE_OPTIONS[timebaseIdx] ?? TIMEBASE_OPTIONS[1];
  const windowSec = timebase.secPerDiv * 10;

  const getActiveWindowData = useCallback(() => {
    const rawFrames = holding && frozenFrames ? frozenFrames : getScopeFrames();
    if (rawFrames.length === 0) {
      return { windowFrames: [] as ScopeSampleFrame[], tMin: 0, tMax: windowSec, trigT: null as number | null };
    }

    const trigChanId = slots[triggerSlot]?.channelId;
    const latestT = rawFrames[rawFrames.length - 1].t;
    const approxWindowCount = Math.max(16, Math.round(windowSec / 0.0025));

    let endIdx = rawFrames.length - 1;
    let trigT: number | null = null;

    if (trigChanId && (triggerMode === 'auto' || triggerMode === 'normal' || (triggerMode === 'single' && singleArmed))) {
      const trigIdx = findTriggerIndex(
        rawFrames,
        trigChanId,
        triggerLevel,
        triggerEdge,
        approxWindowCount
      );
      if (trigIdx !== null) {
        trigT = rawFrames[trigIdx].t;
        // Center or place trigger at 30% horizontal division when enough trailing data exists
        const desiredTail = Math.floor(approxWindowCount * 0.7);
        if (trigIdx + desiredTail < rawFrames.length) {
          endIdx = trigIdx + desiredTail;
        }
      } else if (triggerMode === 'normal') {
        return { windowFrames: [] as ScopeSampleFrame[], tMin: latestT - windowSec, tMax: latestT, trigT: null };
      }
    }

    const tMax = rawFrames[endIdx].t;
    const tMin = tMax - windowSec;
    const windowFrames = rawFrames.filter((f) => f.t >= tMin - 0.005 && f.t <= tMax + 0.0001);
    return { windowFrames, tMin, tMax, trigT };
  }, [holding, frozenFrames, getScopeFrames, slots, triggerSlot, triggerMode, singleArmed, triggerLevel, triggerEdge, windowSec]);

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

  const computeYRangeForSlot = useCallback(
    (slot: ChannelSlotConfig, stats: ChannelStats | null) => {
      const chMeta = channelMap.get(slot.channelId);
      if (slot.autoScale) {
        if (stats && stats.count > 0) {
          const center = (stats.max + stats.min) / 2;
          const span = Math.max(2, stats.vpp * 1.35);
          const scale = niceScalePerDiv(span);
          return {
            scalePerDiv: scale,
            centerVal: Math.abs(stats.min) < 0.05 && stats.min >= 0 ? scale * 3 : center,
          };
        }
        if (chMeta) {
          const span = Math.max(2, chMeta.maxRange - chMeta.minRange);
          return {
            scalePerDiv: niceScalePerDiv(span),
            centerVal: (chMeta.maxRange + chMeta.minRange) / 2,
          };
        }
      }
      return {
        scalePerDiv: slot.scalePerDiv,
        centerVal: 0,
      };
    },
    [channelMap]
  );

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

    // 1. Deep CRT phosphor background
    ctx.fillStyle = '#060c11';
    ctx.fillRect(0, 0, w, h);

    // 2. Classic 10 x 8 graticule divisions
    const cols = 10;
    const rows = 8;
    ctx.lineWidth = 1;
    for (let c = 0; c <= cols; c++) {
      const x = (c / cols) * w;
      ctx.strokeStyle = c === cols / 2 ? '#1e3a46' : '#0f222b';
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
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
    const midX = w / 2;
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

    const { windowFrames, tMin, tMax, trigT } = getActiveWindowData();
    const spanT = Math.max(1e-5, tMax - tMin);

    const nextStats: Array<ChannelStats | null> = slots.map((slot) =>
      slot.enabled && slot.channelId ? computeChannelStats(windowFrames, slot.channelId) : null
    );
    setStatsBySlot(nextStats);

    // 3. Trigger marker & horizontal level guide
    const trigCfg = slots[triggerSlot];
    if (trigCfg?.enabled && trigCfg.channelId) {
      const trigRange = computeYRangeForSlot(trigCfg, nextStats[triggerSlot]);
      const yTrig =
        h / 2 -
        ((triggerLevel - trigRange.centerVal) / trigRange.scalePerDiv + trigCfg.offsetDiv) *
          (h / rows);
      if (yTrig >= 0 && yTrig <= h) {
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = TRACE_COLORS[triggerSlot] + '88';
        ctx.beginPath();
        ctx.moveTo(0, yTrig);
        ctx.lineTo(w, yTrig);
        ctx.stroke();
        ctx.restore();

        // Trigger arrow on left edge
        ctx.fillStyle = TRACE_COLORS[triggerSlot];
        ctx.beginPath();
        ctx.moveTo(0, yTrig - 4);
        ctx.lineTo(8, yTrig);
        ctx.lineTo(0, yTrig + 4);
        ctx.closePath();
        ctx.fill();
      }
    }

    if (trigT !== null && trigT >= tMin && trigT <= tMax) {
      const xTrig = ((trigT - tMin) / spanT) * w;
      ctx.save();
      ctx.setLineDash([3, 4]);
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.25)';
      ctx.beginPath();
      ctx.moveTo(xTrig, 0);
      ctx.lineTo(xTrig, h);
      ctx.stroke();
      ctx.restore();
    }

    // 4. Waveforms (CH1..CH4)
    if (windowFrames.length > 0) {
      slots.forEach((slot, idx) => {
        if (!slot.enabled || !slot.channelId) return;
        const { scalePerDiv, centerVal } = computeYRangeForSlot(slot, nextStats[idx]);
        const color = TRACE_COLORS[idx];

        ctx.save();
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
          const divFromCenter = (val - centerVal) / scalePerDiv + slot.offsetDiv;
          const y = h / 2 - divFromCenter * (h / rows);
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

    // 5. Hover vertical crosshair line
    if (hoverInfo) {
      ctx.save();
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.45)';
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(hoverInfo.xPx, 0);
      ctx.lineTo(hoverInfo.xPx, h);
      ctx.stroke();
      ctx.restore();
    }
  }, [
    getActiveWindowData,
    slots,
    triggerSlot,
    triggerLevel,
    triggerMode,
    computeYRangeForSlot,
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
    const rows: Array<{ name: string; color: string; text: string }> = [];
    slots.forEach((slot, idx) => {
      if (!slot.enabled || !slot.channelId) return;
      const v = nearest.values[slot.channelId];
      const ch = channelMap.get(slot.channelId);
      if (v !== undefined) {
        rows.push({
          name: TRACE_NAMES[idx],
          color: TRACE_COLORS[idx],
          text: formatEngineering(v, ch?.unit ?? ''),
        });
      }
    });
    setHoverInfo({ xPx, t: nearest.t, rows });
  };

  if (!open) return null;

  const activeSlot = slots[selectedSlotIdx] ?? slots[0];
  const activeChannelMeta = channelMap.get(activeSlot.channelId);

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

          {/* Channel Enable Tabs CH1-CH4 */}
          <div className="flex items-center gap-1 ml-1">
            {TRACE_NAMES.map((name, idx) => {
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
          </div>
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
            <Crosshair className="w-3 h-3" />
            <select
              aria-label="Trigger source"
              value={triggerSlot}
              onChange={(e) => setTriggerSlot(Number(e.target.value))}
              className="bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1 py-0.5 text-[11px] font-mono text-[var(--fs-text-1)] cursor-pointer"
            >
              {TRACE_NAMES.map((n, i) => (
                <option key={n} value={i}>
                  Trig {n}
                </option>
              ))}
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

          <button
            type="button"
            onClick={() => setTriggerEdge((e) => (e === 'rising' ? 'falling' : 'rising'))}
            title="Toggle trigger slope (Rising / Falling)"
            className="px-1.5 py-0.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-input)] hover:bg-[var(--fs-elevated)] text-[11px] font-mono text-[var(--fs-text-1)] cursor-pointer"
          >
            {triggerEdge === 'rising' ? '↗ Rise' : '↘ Fall'}
          </button>

          <input
            type="number"
            step={0.5}
            aria-label="Trigger level"
            title="Trigger level"
            value={triggerLevel}
            onChange={(e) => setTriggerLevel(Number(e.target.value) || 0)}
            className="w-14 bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 text-[11px] font-mono text-right text-[var(--fs-text-1)]"
          />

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
            onClick={() => {
              setFrozenFrames(null);
              setHolding(false);
              setSingleArmed(true);
              onClearScope();
            }}
            title="Clear oscilloscope buffer"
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
          {hoverInfo && hoverInfo.rows.length > 0 && (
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
        </div>

        {/* Right Side Active-Channel Inspector */}
        <div className="w-64 shrink-0 border-l border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-2 flex flex-col justify-between gap-2 text-[11px] overflow-y-auto">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span
                className="font-mono font-semibold text-xs"
                style={{ color: TRACE_COLORS[selectedSlotIdx] }}
              >
                {TRACE_NAMES[selectedSlotIdx]} Probe
              </span>
              <label className="flex items-center gap-1 text-[10px] text-[var(--fs-text-2)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={activeSlot.autoScale}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setSlots((prev) =>
                      prev.map((s, i) => (i === selectedSlotIdx ? { ...s, autoScale: checked } : s))
                    );
                  }}
                />
                <span>Auto Y</span>
              </label>
            </div>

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
                    setSlots((prev) =>
                      prev.map((s, i) => (i === selectedSlotIdx ? { ...s, scalePerDiv: val } : s))
                    );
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
                      setSlots((prev) =>
                        prev.map((s, i) => (i === selectedSlotIdx ? { ...s, offsetDiv: val } : s))
                      );
                    }}
                    className="w-full accent-[var(--fs-accent)]"
                  />
                  <button
                    type="button"
                    title="Zero vertical offset"
                    onClick={() =>
                      setSlots((prev) =>
                        prev.map((s, i) => (i === selectedSlotIdx ? { ...s, offsetDiv: 0 } : s))
                      )
                    }
                    className="p-0.5 text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                  </button>
                </div>
              </label>
            </div>
          </div>

          {/* Active Channel Live Stats */}
          {(() => {
            const st = statsBySlot[selectedSlotIdx];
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
                  <span className="text-[var(--fs-text-4)] block">Min</span>
                  <span className="text-[var(--fs-text-1)]">{st ? formatEngineering(st.min, unit) : '—'}</span>
                </div>
                <div>
                  <span className="text-[var(--fs-text-4)] block">Max</span>
                  <span className="text-[var(--fs-text-1)]">{st ? formatEngineering(st.max, unit) : '—'}</span>
                </div>
              </div>
            );
          })()}
        </div>
      </div>

      {/* Bottom Compact Multi-Channel Measurement Strip */}
      <div className="px-3 py-1 bg-[var(--fs-surface)] border-t border-[var(--fs-border)] flex items-center gap-4 overflow-x-auto text-[10.5px] font-mono tabular-nums shrink-0">
        {slots.map((slot, idx) => {
          if (!slot.enabled || !slot.channelId) return null;
          const st = statsBySlot[idx];
          const ch = channelMap.get(slot.channelId);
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
                {st ? `Vpp ${formatEngineering(st.vpp, unit)}` : ''}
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
