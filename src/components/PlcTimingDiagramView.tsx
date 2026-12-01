import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Pause,
  Play,
  RotateCcw,
  StepForward,
  Trash2,
} from 'lucide-react';
import { CircuitComponent } from '../types/circuit';
import { ForceValue, PLCProgram } from '../plc/types';
import {
  PlcTimingSample,
  TimingSequenceFault,
  TimingTrack,
  TimingTrackKind,
  analyzeTimingSequence,
  buildTimingTracks,
  extractTimingTransitions,
} from '../plc/timingDiagram';

export interface PlcTimingDiagramViewProps {
  program: PLCProgram;
  components?: CircuitComponent[];
  forces: Record<string, ForceValue>;
  plcRunning: boolean;
  timingHistory: PlcTimingSample[];
  timingRecording: boolean;
  onSetTimingRecording: (recording: boolean) => void;
  onClearTimingHistory: () => void;
  onTogglePlcRun: () => void;
  onSingleScan: () => void;
  onJumpToLadderRung: (rungId: string) => void;
}

type TrackFilter = 'all' | 'sensors_rungs' | 'io_only';
type TimeWindowOption = 'fit' | 2000 | 5000 | 10000;

const TRACK_COLORS: Record<TimingTrackKind, { stroke: string; fill: string; text: string; tag: string }> = {
  DI: {
    stroke: '#10b981',
    fill: 'rgba(16, 185, 129, 0.18)',
    text: 'text-emerald-300',
    tag: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
  },
  RUNG: {
    stroke: '#38bdf8',
    fill: 'rgba(56, 189, 248, 0.20)',
    text: 'text-sky-300',
    tag: 'bg-sky-500/15 text-sky-300 border-sky-500/40',
  },
  DO: {
    stroke: '#f59e0b',
    fill: 'rgba(245, 158, 11, 0.18)',
    text: 'text-amber-300',
    tag: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
  },
  MEM: {
    stroke: '#a78bfa',
    fill: 'rgba(167, 139, 250, 0.18)',
    text: 'text-violet-300',
    tag: 'bg-violet-500/15 text-violet-300 border-violet-500/40',
  },
};

const ROW_HEIGHT = 44;
const VIEWBOX_W = 1000;

export const PlcTimingDiagramView: React.FC<PlcTimingDiagramViewProps> = ({
  program,
  components = [],
  forces,
  plcRunning,
  timingHistory,
  timingRecording,
  onSetTimingRecording,
  onClearTimingHistory,
  onTogglePlcRun,
  onSingleScan,
  onJumpToLadderRung,
}) => {
  const [trackFilter, setTrackFilter] = useState<TrackFilter>('all');
  const [timeWindowMs, setTimeWindowMs] = useState<TimeWindowOption>('fit');
  const [hoverSampleIdx, setHoverSampleIdx] = useState<number | null>(null);
  const [pinnedSampleIdx, setPinnedSampleIdx] = useState<number | null>(null);
  const svgContainerRef = useRef<HTMLDivElement | null>(null);

  const allTracks = useMemo(
    () => buildTimingTracks(program, components, timingHistory, forces),
    [program, components, timingHistory, forces]
  );

  const visibleTracks = useMemo(() => {
    if (trackFilter === 'sensors_rungs') {
      return allTracks.filter((t) => t.kind === 'DI' || t.kind === 'RUNG');
    }
    if (trackFilter === 'io_only') {
      return allTracks.filter((t) => t.kind === 'DI' || t.kind === 'DO');
    }
    return allTracks;
  }, [allTracks, trackFilter]);

  const faults = useMemo(
    () => analyzeTimingSequence(program, components, timingHistory),
    [program, components, timingHistory]
  );

  const transitions = useMemo(
    () => extractTimingTransitions(timingHistory, visibleTracks, 60),
    [timingHistory, visibleTracks]
  );

  const { windowStartMs, windowEndMs } = useMemo(() => {
    if (timingHistory.length === 0) {
      return { windowStartMs: 0, windowEndMs: 2000 };
    }
    const firstT = timingHistory[0].timeMs;
    const lastT = timingHistory[timingHistory.length - 1].timeMs;
    if (timeWindowMs === 'fit') {
      return {
        windowStartMs: firstT,
        windowEndMs: Math.max(firstT + 500, lastT),
      };
    }
    const end = Math.max(firstT + 500, lastT);
    const start = Math.max(firstT, end - timeWindowMs);
    return { windowStartMs: start, windowEndMs: Math.max(start + 500, end) };
  }, [timingHistory, timeWindowMs]);

  const timeToX = useCallback(
    (tMs: number) => {
      const span = Math.max(1, windowEndMs - windowStartMs);
      const frac = (tMs - windowStartMs) / span;
      return Math.max(0, Math.min(VIEWBOX_W, frac * VIEWBOX_W));
    },
    [windowStartMs, windowEndMs]
  );

  const findNearestSampleIndex = useCallback(
    (clientX: number): number | null => {
      const el = svgContainerRef.current;
      if (!el || timingHistory.length === 0) return null;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return null;
      const frac = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const targetMs = windowStartMs + frac * Math.max(1, windowEndMs - windowStartMs);

      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < timingHistory.length; i++) {
        const d = Math.abs(timingHistory[i].timeMs - targetMs);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      return bestIdx;
    },
    [timingHistory, windowStartMs, windowEndMs]
  );

  const inspectedIdx =
    hoverSampleIdx !== null && timingHistory[hoverSampleIdx]
      ? hoverSampleIdx
      : pinnedSampleIdx !== null && timingHistory[pinnedSampleIdx]
        ? pinnedSampleIdx
        : timingHistory.length > 0
          ? timingHistory.length - 1
          : null;

  const inspectedSample = inspectedIdx !== null ? timingHistory[inspectedIdx] : null;
  const inspectedX = inspectedSample ? timeToX(inspectedSample.timeMs) : null;

  const timeTicks = useMemo(() => {
    const span = Math.max(1, windowEndMs - windowStartMs);
    const targetCount = 6;
    const rawStep = span / targetCount;
    const niceSteps = [100, 200, 250, 500, 1000, 2000, 5000, 10000];
    const step = niceSteps.find((s) => s >= rawStep) ?? 10000;
    const firstTick = Math.ceil(windowStartMs / step) * step;
    const ticks: number[] = [];
    for (let t = firstTick; t <= windowEndMs; t += step) {
      ticks.push(t);
    }
    return ticks;
  }, [windowStartMs, windowEndMs]);

  const handleExportCsv = () => {
    if (timingHistory.length === 0 || visibleTracks.length === 0) return;
    const headers = [
      'Scan',
      'Time_ms',
      ...visibleTracks.map((t) => `${t.address}_${t.label.replace(/[^a-zA-Z0-9_]/g, '_')}`),
    ];
    const rows = timingHistory.map((s) =>
      [
        s.scanIndex,
        s.timeMs,
        ...visibleTracks.map((t) => (t.readValue(s) ? 1 : 0)),
      ].join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `plc-timing-trace-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const buildStepPath = (track: TimingTrack): { line: string; area: string } => {
    if (timingHistory.length === 0) return { line: '', area: '' };
    const highY = 10;
    const lowY = ROW_HEIGHT - 10;
    const startIdx = Math.max(
      0,
      timingHistory.findIndex((s) => s.timeMs >= windowStartMs) - 1
    );
    const firstSample = timingHistory[startIdx >= 0 ? startIdx : 0];
    let curVal = track.readValue(firstSample);
    let curX = Math.max(0, timeToX(firstSample.timeMs));
    let curY = curVal ? highY : lowY;

    let line = `M ${curX.toFixed(1)} ${curY}`;
    const areaSegments: string[] = [];
    let highRunStartX: number | null = curVal ? curX : null;

    for (let i = (startIdx >= 0 ? startIdx : 0) + 1; i < timingHistory.length; i++) {
      const s = timingHistory[i];
      const x = timeToX(s.timeMs);
      const val = track.readValue(s);
      if (val !== curVal) {
        const nextY = val ? highY : lowY;
        line += ` H ${x.toFixed(1)} V ${nextY}`;
        if (val) {
          highRunStartX = x;
        } else if (highRunStartX !== null) {
          areaSegments.push(
            `M ${highRunStartX.toFixed(1)} ${highY} H ${x.toFixed(1)} V ${lowY} H ${highRunStartX.toFixed(1)} Z`
          );
          highRunStartX = null;
        }
        curVal = val;
      }
      curX = x;
    }

    const tailX = Math.max(curX, timeToX(timingHistory[timingHistory.length - 1].timeMs));
    line += ` H ${tailX.toFixed(1)}`;
    if (highRunStartX !== null && tailX > highRunStartX) {
      areaSegments.push(
        `M ${highRunStartX.toFixed(1)} ${highY} H ${tailX.toFixed(1)} V ${lowY} H ${highRunStartX.toFixed(1)} Z`
      );
    }

    return { line, area: areaSegments.join(' ') };
  };

  const totalDurationSec =
    timingHistory.length > 0
      ? (timingHistory[timingHistory.length - 1].timeMs / 1000).toFixed(2)
      : '0.00';

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#14171D] overflow-hidden select-none">
      {/* Top Toolbar */}
      <div className="px-4 py-2 bg-[#181C23] border-b border-[#2B313C] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="flex items-center p-0.5 bg-[#111419] border border-[#2B313C] rounded text-xs">
            {(
              [
                ['all', 'All Signals'],
                ['sensors_rungs', 'Sensors + Rungs'],
                ['io_only', 'Inputs + Outputs'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTrackFilter(id)}
                className={`px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  trackFilter === id
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center p-0.5 bg-[#111419] border border-[#2B313C] rounded text-xs font-mono">
            {(
              [
                ['fit', 'Fit'],
                [2000, '2s'],
                [5000, '5s'],
                [10000, '10s'],
              ] as const
            ).map(([win, label]) => (
              <button
                key={String(win)}
                type="button"
                onClick={() => setTimeWindowMs(win)}
                className={`px-2 py-1 rounded text-[11px] whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  timeWindowMs === win
                    ? 'bg-[#232933] text-sky-300 font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <span className="text-[11px] font-mono tabular-nums text-slate-400 whitespace-nowrap">
            {timingHistory.length} scans · {totalDurationSec}s
            {faults.length > 0 && (
              <span className="text-rose-400 font-semibold">
                {' · '}
                {faults.length} {faults.length === 1 ? 'sequence fault' : 'sequence faults'}
              </span>
            )}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {inspectedIdx !== null && timingHistory.length > 1 && (
            <div className="flex items-center gap-0.5 mr-1 bg-[#111419] border border-[#2B313C] rounded p-0.5">
              <button
                type="button"
                aria-label="Previous scan"
                disabled={inspectedIdx <= 0}
                onClick={() => setPinnedSampleIdx(Math.max(0, inspectedIdx - 1))}
                className="p-1 text-slate-300 hover:text-white disabled:opacity-30 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="px-1.5 text-[11px] font-mono tabular-nums text-sky-300">
                #
                {inspectedSample?.scanIndex ?? 0} ·{' '}
                {((inspectedSample?.timeMs ?? 0) / 1000).toFixed(2)}s
              </span>
              <button
                type="button"
                aria-label="Next scan"
                disabled={inspectedIdx >= timingHistory.length - 1}
                onClick={() =>
                  setPinnedSampleIdx(Math.min(timingHistory.length - 1, inspectedIdx + 1))
                }
                className="p-1 text-slate-300 hover:text-white disabled:opacity-30 cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
              {pinnedSampleIdx !== null && (
                <button
                  type="button"
                  onClick={() => setPinnedSampleIdx(null)}
                  title="Follow live tail"
                  className="px-1.5 py-0.5 text-[10px] font-mono text-slate-400 hover:text-white cursor-pointer"
                >
                  Live
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => onSetTimingRecording(!timingRecording)}
            className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              timingRecording
                ? 'bg-emerald-600/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-600/25'
                : 'bg-[#232933] border-[#313948] text-slate-300 hover:text-white'
            }`}
          >
            {timingRecording ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            <span>{timingRecording ? 'Capture ON' : 'Capture Hold'}</span>
          </button>

          <button
            type="button"
            disabled={timingHistory.length === 0}
            onClick={() => {
              onClearTimingHistory();
              setPinnedSampleIdx(null);
              setHoverSampleIdx(null);
            }}
            className="flex items-center gap-1 px-2.5 py-1 text-xs text-slate-300 bg-[#232933] hover:bg-[#2F3746] disabled:opacity-40 disabled:cursor-not-allowed rounded border border-[#313948] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear</span>
          </button>

          <button
            type="button"
            disabled={timingHistory.length === 0}
            onClick={handleExportCsv}
            title="Export PLC timing trace as CSV"
            className="flex items-center gap-1 px-2.5 py-1 text-xs text-slate-300 bg-[#232933] hover:bg-[#2F3746] disabled:opacity-40 disabled:cursor-not-allowed rounded border border-[#313948] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>
        </div>
      </div>

      {/* Main Logic Analyzer Grid */}
      <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
        {timingHistory.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
            <Activity className="w-8 h-8 text-sky-400/80" />
            <div className="space-y-1 max-w-md">
              <h2 className="text-sm font-semibold text-slate-200">
                No PLC Scan Sequence Recorded Yet
              </h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                Start the PLC or step scans to record sensor triggers, active Ladder rungs, and output coils over time for race condition and sequence fault inspection.
              </p>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={onTogglePlcRun}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{plcRunning ? 'PLC Running...' : 'Start PLC Capture'}</span>
              </button>
              <button
                type="button"
                onClick={onSingleScan}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded bg-[#232933] hover:bg-[#2F3746] text-slate-200 border border-[#313948] cursor-pointer"
              >
                <StepForward className="w-3.5 h-3.5 text-sky-400" />
                <span>Step 1 Scan</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="flex-1 flex flex-col min-h-0 overflow-y-auto">
            {/* Time Ruler Row */}
            <div className="flex border-b border-[#2B313C] bg-[#181C23] sticky top-0 z-20 shrink-0">
              <div className="w-60 lg:w-68 shrink-0 px-3 py-1.5 border-r border-[#2B313C] flex items-center justify-between text-[11px] font-semibold text-slate-300">
                <span>Signal / Ladder Rung</span>
                <span className="font-mono text-[10px] text-slate-500">State</span>
              </div>
              <div className="flex-1 relative h-7 overflow-hidden">
                <svg
                  viewBox={`0 0 ${VIEWBOX_W} 28`}
                  preserveAspectRatio="none"
                  className="w-full h-full block"
                >
                  {timeTicks.map((t) => {
                    const x = timeToX(t);
                    return (
                      <g key={t}>
                        <line x1={x} y1={18} x2={x} y2={28} stroke="#475569" strokeWidth="1" />
                        <text
                          x={Math.min(VIEWBOX_W - 28, Math.max(4, x + 3))}
                          y={14}
                          fill="#94a3b8"
                          fontSize="10"
                          fontFamily="IBM Plex Mono, monospace"
                        >
                          {(t / 1000).toFixed(1)}s
                        </text>
                      </g>
                    );
                  })}
                  {inspectedX !== null && (
                    <line
                      x1={inspectedX}
                      y1={0}
                      x2={inspectedX}
                      y2={28}
                      stroke="#38bdf8"
                      strokeWidth="1.5"
                    />
                  )}
                </svg>
              </div>
            </div>

            {/* Signal & Rung Rows */}
            <div className="flex relative">
              {/* Left Sticky Signal Labels */}
              <div className="w-60 lg:w-68 shrink-0 border-r border-[#2B313C] bg-[#171B22]">
                {visibleTracks.map((track, idx) => {
                  const palette = TRACK_COLORS[track.kind];
                  const valAtCursor = inspectedSample
                    ? track.readValue(inspectedSample)
                    : track.currentHigh;
                  return (
                    <div
                      key={track.id}
                      style={{ height: ROW_HEIGHT }}
                      className={`px-3 flex items-center justify-between gap-2 border-b border-[#232934] ${
                        idx % 2 === 0 ? 'bg-[#171B22]' : 'bg-[#1A1E26]'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`px-1 py-0.2 rounded border text-[9.5px] font-mono font-semibold shrink-0 ${palette.tag}`}
                          >
                            {track.address}
                          </span>
                          {track.rungId ? (
                            <button
                              type="button"
                              onClick={() => onJumpToLadderRung(track.rungId!)}
                              title="Open rung in Ladder Diagram"
                              className="text-xs font-medium text-slate-200 hover:text-sky-300 truncate text-left cursor-pointer"
                            >
                              {track.label}
                            </button>
                          ) : (
                            <span className="text-xs font-medium text-slate-200 truncate">
                              {track.label}
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-500 truncate mt-0.5 font-mono">
                          {track.sublabel} · {track.transitions} edges
                        </div>
                      </div>
                      <span
                        className={`font-mono tabular-nums text-[11px] font-semibold px-1.5 py-0.5 rounded shrink-0 ${
                          valAtCursor
                            ? `${palette.text} bg-[#101318] border border-[#2E3646]`
                            : 'text-slate-500'
                        }`}
                      >
                        {valAtCursor ? 'HIGH' : 'LOW'}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Right Interactive SVG Waveforms */}
              <div role=\"button\" tabIndex={0}
                ref={svgContainerRef}
                onMouseMove={(e) => {
                  const idx = findNearestSampleIndex(e.clientX);
                  if (idx !== null) setHoverSampleIdx(idx);
                }}
                onMouseLeave={() => setHoverSampleIdx(null)}
                onClick={(e) => {
                  const idx = findNearestSampleIndex(e.clientX);
                  if (idx !== null) {
                    setPinnedSampleIdx((prev) => (prev === idx ? null : idx));
                  }
                }}
                className="flex-1 relative cursor-crosshair bg-[#11141A]"
              >
                <svg
                  viewBox={`0 0 ${VIEWBOX_W} ${Math.max(1, visibleTracks.length * ROW_HEIGHT)}`}
                  preserveAspectRatio="none"
                  style={{ height: visibleTracks.length * ROW_HEIGHT }}
                  className="w-full block"
                >
                  {/* Vertical Grid Lines */}
                  {timeTicks.map((t) => {
                    const x = timeToX(t);
                    return (
                      <line
                        key={`grid-${t}`}
                        x1={x}
                        y1={0}
                        x2={x}
                        y2={visibleTracks.length * ROW_HEIGHT}
                        stroke="#1E2430"
                        strokeWidth="1"
                      />
                    );
                  })}

                  {/* Sequence Fault Highlight Bands */}
                  {faults.map((f) => {
                    const x1 = timeToX(f.startTimeMs);
                    const x2 = Math.max(x1 + 4, timeToX(f.endTimeMs));
                    return (
                      <rect
                        key={f.id}
                        x={x1}
                        y={0}
                        width={x2 - x1}
                        height={visibleTracks.length * ROW_HEIGHT}
                        fill={
                          f.severity === 'error'
                            ? 'rgba(244, 63, 94, 0.14)'
                            : 'rgba(245, 158, 11, 0.11)'
                        }
                      />
                    );
                  })}

                  {/* Track Digital Step Waveforms */}
                  {visibleTracks.map((track, idx) => {
                    const yOffset = idx * ROW_HEIGHT;
                    const palette = TRACK_COLORS[track.kind];
                    const { line, area } = buildStepPath(track);
                    return (
                      <g key={track.id} transform={`translate(0, ${yOffset})`}>
                        <line
                          x1={0}
                          y1={ROW_HEIGHT}
                          x2={VIEWBOX_W}
                          y2={ROW_HEIGHT}
                          stroke="#202633"
                          strokeWidth="1"
                        />
                        {area && <path d={area} fill={palette.fill} />}
                        {line && (
                          <path
                            d={line}
                            fill="none"
                            stroke={palette.stroke}
                            strokeWidth="2"
                            vectorEffect="non-scaling-stroke"
                          />
                        )}
                      </g>
                    );
                  })}

                  {/* Cursor Crosshair */}
                  {inspectedX !== null && (
                    <line
                      x1={inspectedX}
                      y1={0}
                      x2={inspectedX}
                      y2={visibleTracks.length * ROW_HEIGHT}
                      stroke="#38bdf8"
                      strokeWidth="1.5"
                      strokeDasharray="4 3"
                      vectorEffect="non-scaling-stroke"
                    />
                  )}
                </svg>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Diagnostics Split: Sequence Faults & Edge Transition Log */}
      <div className="h-44 shrink-0 border-t border-[#2B313C] bg-[#181C23] grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-[#2B313C] overflow-hidden">
        {/* Sequence Faults & Race Conditions */}
        <div className="flex flex-col min-h-0 overflow-hidden">
          <div className="px-3 py-1.5 border-b border-[#252B36] flex items-center justify-between text-xs shrink-0">
            <span className="font-semibold text-slate-200 flex items-center gap-1.5">
              {faults.length > 0 ? (
                <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              )}
              <span>Sequence Fault &amp; Race Analyzer</span>
            </span>
            <span className="text-[11px] font-mono tabular-nums text-slate-400">
              {faults.length} detected
            </span>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
            {faults.length === 0 ? (
              <div className="px-2 py-3 text-xs text-slate-400">
                {timingHistory.length === 0
                  ? 'Run or step the PLC to scan for opposing coils, double-coil overwrites, sensor overlaps, glitches, or sequence stalls.'
                  : `No race conditions or logic faults detected across ${timingHistory.length} scans.`}
              </div>
            ) : (
              faults.map((f: TimingSequenceFault) => (
                <div role=\"button\" tabIndex={0}
                  key={f.id}
                  onClick={() => setPinnedSampleIdx(f.sampleIndex)}
                  className={`rounded border px-2.5 py-1.5 text-xs cursor-pointer transition-colors ${
                    f.severity === 'error'
                      ? 'bg-rose-500/10 border-rose-500/40 hover:bg-rose-500/15'
                      : 'bg-amber-500/10 border-amber-500/35 hover:bg-amber-500/15'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`font-semibold ${
                        f.severity === 'error' ? 'text-rose-300' : 'text-amber-300'
                      }`}
                    >
                      {f.title}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0 font-mono text-[10px]">
                      <span className="text-slate-400">
                        Scan #{f.scanIndex} · {(f.startTimeMs / 1000).toFixed(2)}s
                      </span>
                      {f.rungId && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onJumpToLadderRung(f.rungId!);
                          }}
                          className="px-1.5 py-0.5 rounded bg-[#232933] hover:bg-sky-600/30 text-sky-200 border border-[#313948] cursor-pointer"
                        >
                          Open NW {(f.rungIndex ?? 0) + 1}
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-300 mt-0.5 leading-snug">{f.detail}</p>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Chronological Edge Transition Log */}
        <div className="flex flex-col min-h-0 overflow-hidden">
          <div className="px-3 py-1.5 border-b border-[#252B36] flex items-center justify-between text-xs shrink-0">
            <span className="font-semibold text-slate-200 flex items-center gap-1.5">
              <RotateCcw className="w-3.5 h-3.5 text-sky-400" />
              <span>Signal &amp; Rung Edge Log</span>
            </span>
            <span className="text-[11px] font-mono tabular-nums text-slate-400">
              {transitions.length} transitions
            </span>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1 font-mono text-[11px] tabular-nums">
            {transitions.length === 0 ? (
              <div className="font-sans px-2 py-3 text-xs text-slate-500">
                No rising or falling edge transitions recorded yet.
              </div>
            ) : (
              transitions.map((ev, idx) => {
                const palette = TRACK_COLORS[ev.kind];
                return (
                  <button
                    key={`${ev.scanIndex}-${ev.trackId}-${idx}`}
                    type="button"
                    onClick={() => setPinnedSampleIdx(ev.sampleIndex)}
                    className="w-full flex items-center justify-between gap-2 px-2 py-1 rounded bg-[#13161C] hover:bg-[#232933] text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-slate-400 shrink-0">
                        {(ev.timeMs / 1000).toFixed(2)}s
                      </span>
                      <span className="text-slate-500 shrink-0">#{ev.scanIndex}</span>
                      <span className={`${palette.text} font-semibold shrink-0`}>
                        {ev.address}
                      </span>
                      <span className="font-sans text-slate-300 truncate">{ev.label}</span>
                    </div>
                    <span
                      className={`shrink-0 font-semibold ${
                        ev.edge === 'rising' ? 'text-emerald-400' : 'text-slate-400'
                      }`}
                    >
                      {ev.edge === 'rising' ? '↑ 0→1' : '↓ 1→0'}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
