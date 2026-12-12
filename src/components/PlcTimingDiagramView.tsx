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

const TRACK_COLORS: Record<
  TimingTrackKind,
  { stroke: string; fill: string; text: string; tag: string; dot: string; name: string }
> = {
  DI: {
    stroke: '#16a34a',
    fill: 'rgba(22, 163, 74, 0.16)',
    text: 'text-[var(--fs-ok-text)]',
    tag: 'bg-emerald-500/12 text-[var(--fs-ok-text)] border-emerald-500/35',
    dot: 'bg-emerald-500',
    name: 'DI Inputs',
  },
  RUNG: {
    stroke: '#2563eb',
    fill: 'rgba(37, 99, 235, 0.16)',
    text: 'text-[var(--fs-accent-text)]',
    tag: 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] border-[var(--fs-accent-border)]',
    dot: 'bg-[var(--fs-accent)]',
    name: 'Rungs',
  },
  DO: {
    stroke: '#d97706',
    fill: 'rgba(217, 119, 6, 0.16)',
    text: 'text-[var(--fs-warn-text)]',
    tag: 'bg-amber-500/12 text-[var(--fs-warn-text)] border-amber-500/35',
    dot: 'bg-amber-500',
    name: 'DO Outputs',
  },
  MEM: {
    stroke: '#7c3aed',
    fill: 'rgba(124, 58, 237, 0.15)',
    text: 'text-violet-600 dark:text-violet-300',
    tag: 'bg-violet-500/12 text-violet-600 dark:text-violet-300 border-violet-500/35',
    dot: 'bg-violet-500',
    name: 'Memory',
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
    <div className="flex-1 flex flex-col min-h-0 bg-[var(--fs-bg)] text-[var(--fs-text-1)] overflow-hidden select-none">
      {/* Top Toolbar */}
      <div className="px-4 py-2 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="flex items-center p-0.5 bg-[var(--fs-input)] border border-[var(--fs-border)] rounded text-xs">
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
                    ? 'bg-[var(--fs-accent)] text-white'
                    : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center p-0.5 bg-[var(--fs-input)] border border-[var(--fs-border)] rounded text-xs font-mono">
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
                    ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] font-semibold'
                    : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <span className="text-[11px] font-mono tabular-nums text-[var(--fs-text-3)] whitespace-nowrap">
            {timingHistory.length} scans · {totalDurationSec}s
            {faults.length > 0 && (
              <span className="text-[var(--fs-err-text)] font-semibold">
                {' · '}
                {faults.length} {faults.length === 1 ? 'sequence fault' : 'sequence faults'}
              </span>
            )}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
          {/* Always-visible Scan Navigation (Previous / Next) */}
          <div className="flex items-center gap-0.5 mr-0.5 bg-[var(--fs-input)] border border-[var(--fs-border)] rounded p-0.5">
            <button
              type="button"
              aria-label="Previous scan"
              title="Step cursor to previous recorded scan"
              disabled={inspectedIdx === null || inspectedIdx <= 0}
              onClick={() => {
                if (inspectedIdx === null) return;
                setHoverSampleIdx(null);
                const nextIdx = Math.max(0, inspectedIdx - 1);
                setPinnedSampleIdx(nextIdx);
                const targetSample = timingHistory[nextIdx];
                if (targetSample && targetSample.timeMs < windowStartMs) {
                  setTimeWindowMs('fit');
                }
              }}
              className="p-1 text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="px-1.5 text-[11px] font-mono tabular-nums text-[var(--fs-accent-text)] whitespace-nowrap">
              {inspectedSample
                ? `#${inspectedSample.scanIndex} · ${(inspectedSample.timeMs / 1000).toFixed(2)}s`
                : 'No scans'}
            </span>
            <button
              type="button"
              aria-label="Next scan"
              title="Step cursor to next recorded scan"
              disabled={inspectedIdx === null || inspectedIdx >= timingHistory.length - 1}
              onClick={() => {
                if (inspectedIdx === null) return;
                setHoverSampleIdx(null);
                const nextIdx = Math.min(timingHistory.length - 1, inspectedIdx + 1);
                setPinnedSampleIdx(nextIdx);
                const targetSample = timingHistory[nextIdx];
                if (targetSample && targetSample.timeMs > windowEndMs) {
                  setTimeWindowMs('fit');
                }
              }}
              className="p-1 text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            {pinnedSampleIdx !== null && (
              <button
                type="button"
                onClick={() => {
                  setHoverSampleIdx(null);
                  setPinnedSampleIdx(null);
                }}
                title="Follow latest scan"
                className="px-1.5 py-0.5 text-[10px] font-mono text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] cursor-pointer"
              >
                Live
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              if (!timingRecording) onSetTimingRecording(true);
              onTogglePlcRun();
            }}
            title={plcRunning ? 'Pause live PLC scans' : 'Run live PLC scans & record timing'}
            className={`flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              plcRunning
                ? 'bg-amber-600 hover:bg-amber-500 text-white'
                : 'bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] text-white'
            }`}
          >
            {plcRunning ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            <span>{plcRunning ? 'Pause' : 'Run'}</span>
          </button>

          <button
            type="button"
            aria-label="Single PLC scan"
            title="Execute a single 50ms PLC scan and record sample"
            onClick={() => {
              if (!timingRecording) onSetTimingRecording(true);
              setPinnedSampleIdx(null);
              setHoverSampleIdx(null);
              onSingleScan();
            }}
            className="flex items-center gap-1 px-2 py-1 text-xs font-medium text-[var(--fs-text-1)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] rounded border border-[var(--fs-border)] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <span>+1 Scan</span>
          </button>

          <button
            type="button"
            onClick={() => onSetTimingRecording(!timingRecording)}
            className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              timingRecording
                ? 'bg-emerald-500/12 border-emerald-500/35 text-[var(--fs-ok-text)] hover:bg-emerald-500/20'
                : 'bg-[var(--fs-surface)] border-[var(--fs-border)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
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
            className="flex items-center gap-1 px-2.5 py-1 text-xs text-[var(--fs-text-2)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] disabled:opacity-40 disabled:cursor-not-allowed rounded border border-[var(--fs-border)] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear</span>
          </button>

          <button
            type="button"
            disabled={timingHistory.length === 0}
            onClick={handleExportCsv}
            title="Export PLC timing trace as CSV"
            className="flex items-center gap-1 px-2.5 py-1 text-xs text-[var(--fs-text-2)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] disabled:opacity-40 disabled:cursor-not-allowed rounded border border-[var(--fs-border)] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>
        </div>
      </div>

      {/* Compact Signal Color Legend */}
      <div className="px-4 py-1 bg-[var(--fs-surface)] border-b border-[var(--fs-border)] flex items-center justify-between gap-3 text-[11px] text-[var(--fs-text-3)] shrink-0">
        <div className="flex items-center gap-3.5 flex-wrap">
          {(['DI', 'RUNG', 'DO', 'MEM'] as TimingTrackKind[]).map((k) => (
            <span key={k} className="inline-flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-[2px] ${TRACK_COLORS[k].dot}`} />
              <span>{TRACK_COLORS[k].name}</span>
            </span>
          ))}
        </div>
        <span className="hidden sm:inline text-[10.5px] text-[var(--fs-text-4)]">
          Hover waveform to inspect · Click to pin scan cursor
        </span>
      </div>

      {/* Main Logic Analyzer Grid */}
      <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
        {timingHistory.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
            <div className="w-11 h-11 rounded-lg bg-[var(--fs-accent-soft)] border border-[var(--fs-accent-border)] flex items-center justify-center text-[var(--fs-accent-text)]">
              <Activity className="w-5 h-5" />
            </div>
            <div className="space-y-1 max-w-md">
              <h2 className="text-sm font-semibold text-[var(--fs-text-1)]">
                No PLC Waveforms Recorded Yet
              </h2>
              <p className="text-xs text-[var(--fs-text-3)] leading-relaxed">
                Press <strong className="text-[var(--fs-text-1)]">Run</strong> in the top toolbar to start live PLC scans and inspect digital inputs, ladder rungs, and output coils over time.
              </p>
            </div>
            {!plcRunning && (
              <button
                type="button"
                onClick={onTogglePlcRun}
                className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] text-white cursor-pointer transition-colors"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Start Recording</span>
              </button>
            )}
          </div>
        ) : (
          <div className="flex-1 flex flex-col min-h-0 overflow-y-auto">
            {/* Time Ruler Row */}
            <div className="flex border-b border-[var(--fs-border)] bg-[var(--fs-surface-alt)] sticky top-0 z-20 shrink-0">
              <div className="w-60 lg:w-68 shrink-0 px-3 py-1.5 border-r border-[var(--fs-border)] flex items-center justify-between text-[11px] font-semibold text-[var(--fs-text-2)]">
                <span>Signal / Ladder Rung</span>
                <span className="font-mono text-[10px] text-[var(--fs-text-4)]">State</span>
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
                        <line
                          x1={x}
                          y1={18}
                          x2={x}
                          y2={28}
                          stroke="var(--fs-border-strong)"
                          strokeWidth="1"
                        />
                        <text
                          x={Math.min(VIEWBOX_W - 28, Math.max(4, x + 3))}
                          y={14}
                          fill="var(--fs-text-3)"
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
                      stroke="var(--fs-accent)"
                      strokeWidth="1.5"
                    />
                  )}
                </svg>
              </div>
            </div>

            {/* Signal & Rung Rows */}
            <div className="flex relative">
              {/* Left Sticky Signal Labels */}
              <div className="w-60 lg:w-68 shrink-0 border-r border-[var(--fs-border)] bg-[var(--fs-surface)]">
                {visibleTracks.map((track, idx) => {
                  const palette = TRACK_COLORS[track.kind];
                  const valAtCursor = inspectedSample
                    ? track.readValue(inspectedSample)
                    : track.currentHigh;
                  return (
                    <div
                      key={track.id}
                      style={{ height: ROW_HEIGHT }}
                      className={`px-3 flex items-center justify-between gap-2 border-b border-[var(--fs-border)] ${
                        idx % 2 === 0 ? 'bg-[var(--fs-surface)]' : 'bg-[var(--fs-surface-alt)]'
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
                              className="text-xs font-medium text-[var(--fs-text-1)] hover:text-[var(--fs-accent-text)] truncate text-left cursor-pointer"
                            >
                              {track.label}
                            </button>
                          ) : (
                            <span className="text-xs font-medium text-[var(--fs-text-1)] truncate">
                              {track.label}
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-[var(--fs-text-4)] truncate mt-0.5 font-mono">
                          {track.sublabel} · {track.transitions} edges
                        </div>
                      </div>
                      <span
                        className={`font-mono tabular-nums text-[10.5px] font-semibold px-1.5 py-0.5 rounded shrink-0 ${
                          valAtCursor
                            ? `${palette.text} bg-[var(--fs-input)] border border-[var(--fs-border)]`
                            : 'text-[var(--fs-text-4)]'
                        }`}
                      >
                        {valAtCursor ? 'HIGH' : 'LOW'}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Right Interactive SVG Waveforms */}
              <div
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
                className="flex-1 relative cursor-crosshair bg-[var(--fs-bg)]"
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
                        stroke="var(--fs-border)"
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
                            ? 'rgba(225, 29, 72, 0.14)'
                            : 'rgba(217, 119, 6, 0.12)'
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
                          stroke="var(--fs-border)"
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
                      stroke="var(--fs-accent)"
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
      <div className="h-44 shrink-0 border-t border-[var(--fs-border)] bg-[var(--fs-surface)] grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-[var(--fs-border)] overflow-hidden">
        {/* Sequence Faults & Race Conditions */}
        <div className="flex flex-col min-h-0 overflow-hidden">
          <div className="px-3 py-1.5 border-b border-[var(--fs-border)] bg-[var(--fs-surface-alt)] flex items-center justify-between text-xs shrink-0">
            <span className="font-semibold text-[var(--fs-text-1)] flex items-center gap-1.5">
              {faults.length > 0 ? (
                <AlertTriangle className="w-3.5 h-3.5 text-[var(--fs-err-text)]" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 text-[var(--fs-ok-text)]" />
              )}
              <span>Sequence Fault &amp; Race Analyzer</span>
            </span>
            <span className="text-[11px] font-mono tabular-nums text-[var(--fs-text-4)]">
              {faults.length} detected
            </span>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
            {faults.length === 0 ? (
              <div className="px-2 py-3 text-xs text-[var(--fs-text-3)]">
                {timingHistory.length === 0
                  ? 'Run the simulation to automatically check for opposing coils, double-coil overwrites, sensor overlaps, or sequence stalls.'
                  : `No race conditions or logic faults detected across ${timingHistory.length} scans.`}
              </div>
            ) : (
              faults.map((f: TimingSequenceFault) => (
                <div
                  key={f.id}
                  onClick={() => setPinnedSampleIdx(f.sampleIndex)}
                  className={`rounded border px-2.5 py-1.5 text-xs cursor-pointer transition-colors ${
                    f.severity === 'error'
                      ? 'bg-rose-500/10 border-rose-500/35 hover:bg-rose-500/15'
                      : 'bg-amber-500/10 border-amber-500/35 hover:bg-amber-500/15'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`font-semibold ${
                        f.severity === 'error'
                          ? 'text-[var(--fs-err-text)]'
                          : 'text-[var(--fs-warn-text)]'
                      }`}
                    >
                      {f.title}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0 font-mono text-[10px]">
                      <span className="text-[var(--fs-text-3)]">
                        Scan #{f.scanIndex} · {(f.startTimeMs / 1000).toFixed(2)}s
                      </span>
                      {f.rungId && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onJumpToLadderRung(f.rungId!);
                          }}
                          className="px-1.5 py-0.5 rounded bg-[var(--fs-surface-alt)] hover:bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] border border-[var(--fs-border)] cursor-pointer"
                        >
                          Open NW {(f.rungIndex ?? 0) + 1}
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-[11px] text-[var(--fs-text-2)] mt-0.5 leading-snug">
                    {f.detail}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Chronological Edge Transition Log */}
        <div className="flex flex-col min-h-0 overflow-hidden">
          <div className="px-3 py-1.5 border-b border-[var(--fs-border)] bg-[var(--fs-surface-alt)] flex items-center justify-between text-xs shrink-0">
            <span className="font-semibold text-[var(--fs-text-1)] flex items-center gap-1.5">
              <RotateCcw className="w-3.5 h-3.5 text-[var(--fs-accent-text)]" />
              <span>Signal &amp; Rung Edge Log</span>
            </span>
            <span className="text-[11px] font-mono tabular-nums text-[var(--fs-text-4)]">
              {transitions.length} transitions
            </span>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1 font-mono text-[11px] tabular-nums">
            {transitions.length === 0 ? (
              <div className="font-sans px-2 py-3 text-xs text-[var(--fs-text-4)]">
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
                    className="w-full flex items-center justify-between gap-2 px-2 py-1 rounded bg-[var(--fs-surface-alt)] hover:bg-[var(--fs-elevated)] text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[var(--fs-text-3)] shrink-0">
                        {(ev.timeMs / 1000).toFixed(2)}s
                      </span>
                      <span className="text-[var(--fs-text-4)] shrink-0">#{ev.scanIndex}</span>
                      <span className={`${palette.text} font-semibold shrink-0`}>
                        {ev.address}
                      </span>
                      <span className="font-sans text-[var(--fs-text-2)] truncate">{ev.label}</span>
                    </div>
                    <span
                      className={`shrink-0 font-semibold ${
                        ev.edge === 'rising' ? 'text-[var(--fs-ok-text)]' : 'text-[var(--fs-text-4)]'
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
