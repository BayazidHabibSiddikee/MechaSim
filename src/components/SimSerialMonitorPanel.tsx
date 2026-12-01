import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  Clock,
  Copy,
  Cpu,
  Download,
  Pause,
  Play,
  Plug,
  RotateCcw,
  Search,
  Send,
  Terminal,
  Trash2,
  Unplug,
  X,
} from 'lucide-react';
import { CircuitComponent, ComponentSimState } from '../types/circuit';
import {
  SerialLineEnding,
  WebSerialPortLike,
  identifyUsbSerialDevice,
} from '../core/mcu/webSerialFlasher';
import {
  DEFAULT_SERIAL_BREAKPOINT_CONFIG,
  SerialBreakpointConfig,
  SerialBreakpointHit,
  matchSerialBreakpointText,
  scanSerialStreamForBreakpoint,
  validateBreakpointPattern,
} from '../engine/serialBreakpoint';

export {
  DEFAULT_SERIAL_BREAKPOINT_CONFIG,
  matchSerialBreakpointText,
  scanSerialStreamForBreakpoint,
  validateBreakpointPattern,
  type SerialBreakpointConfig,
  type SerialBreakpointHit,
};

export type SimSerialEntrySource = 'sim' | 'usb' | 'tx' | 'sys';

export interface SimSerialLogEntry {
  seq: number;
  simTimeSec: number;
  wallTime: string;
  text: string;
  source?: SimSerialEntrySource;
}

export type SerialMonitorSourcePref = 'auto' | 'usb' | 'sim';

export const SERIAL_BAUD_OPTIONS = [
  9600,
  19200,
  38400,
  57600,
  74880,
  115200,
  230400,
  460800,
  921600,
] as const;

export interface SimSerialMonitorPanelProps {
  linkedMcu: CircuitComponent | null;
  mcuComponents: CircuitComponent[];
  boardModelName: string;
  simState: ComponentSimState | undefined;
  simRunning: boolean;
  simTimeSec: number;
  entries: SimSerialLogEntry[];
  configuredBaud: number;
  onSelectMcuId: (id: string) => void;
  onClearSerial: (compId: string) => void;
  onHardResetMcu?: (compId: string) => void;
  onOpenSimCanvas?: () => void;
  // Real USB Hardware Web Serial Props
  usbConnected?: boolean;
  usbPortLabel?: string | null;
  usbEntries?: SimSerialLogEntry[];
  usbPartialBuffer?: string;
  webSerialAvailable?: boolean;
  restrictedIframe?: boolean;
  authorizedPorts?: WebSerialPortLike[];
  selectedPortIdx?: number;
  onSelectPortIdx?: (idx: number) => void;
  onPairUsbPort?: () => void;
  onToggleUsbMonitor?: () => void;
  onChangeBaudRate?: (baud: number) => void;
  onResetHardware?: () => void;
  onSendUsbTx?: (text: string, lineEnding: SerialLineEnding) => void;
  onClearUsbSerial?: () => void;
  // Serial Breakpoint & Simulation Pause Controls
  onPauseSimulation?: (reason?: string) => void;
  onResumeSimulation?: () => void;
  breakpointConfig?: SerialBreakpointConfig;
  onBreakpointConfigChange?: (next: SerialBreakpointConfig) => void;
  breakpointHit?: SerialBreakpointHit | null;
  onBreakpointHit?: (hit: SerialBreakpointHit) => void;
  onClearBreakpointHit?: () => void;
  skipControlledSimScan?: boolean;
}

type LineFilterMode = 'all' | 'errors' | 'numeric';

function isErrorLikeLine(text: string): boolean {
  return /\[(?:HARD RESET|FAULT|ERR|ERROR|WARN|BROWNOUT)\]|error|fault|fail|overflow|timeout/i.test(
    text
  );
}

function isNumericLine(text: string): boolean {
  return /-?\d+(?:\.\d+)?/.test(text);
}

export function filterSimSerialEntries(
  entries: ReadonlyArray<SimSerialLogEntry>,
  query: string,
  mode: LineFilterMode
): SimSerialLogEntry[] {
  const q = query.trim().toLowerCase();
  return entries.filter((entry) => {
    if (mode === 'errors' && !isErrorLikeLine(entry.text)) return false;
    if (mode === 'numeric' && !isNumericLine(entry.text)) return false;
    if (q && !entry.text.toLowerCase().includes(q)) return false;
    return true;
  });
}

export function resolveEffectiveSerialSource(
  pref: SerialMonitorSourcePref,
  usbConnected: boolean,
  usbEntryCount: number,
  hasLinkedMcu: boolean
): 'usb' | 'sim' {
  if (pref === 'usb') return 'usb';
  if (pref === 'sim') return 'sim';
  if (usbConnected || (!hasLinkedMcu && usbEntryCount > 0)) return 'usb';
  return hasLinkedMcu ? 'sim' : 'usb';
}

export type SerialExportFormat = 'csv' | 'txt' | 'log';

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildSerialExportFilename(
  targetName: string,
  mode: 'usb' | 'sim',
  format: SerialExportFormat
): string {
  const slug = (targetName || 'mcu').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'mcu';
  return `${slug}_${mode}_serial.${format}`;
}

export function buildSerialExportContent(
  entries: ReadonlyArray<SimSerialLogEntry>,
  format: SerialExportFormat,
  meta: {
    targetName: string;
    mode: 'usb' | 'sim';
    baudRate: number;
  }
): { content: string; mimeType: string } {
  if (format === 'csv') {
    const rows = [
      'seq,source,sim_time_s,wall_time,message',
      ...entries.map((e) =>
        [
          escapeCsvCell(e.seq),
          escapeCsvCell((e.source ?? meta.mode).toUpperCase()),
          escapeCsvCell(e.simTimeSec.toFixed(3)),
          escapeCsvCell(e.wallTime),
          escapeCsvCell(e.text),
        ].join(',')
      ),
    ];
    return {
      content: `${rows.join('\n')}\n`,
      mimeType: 'text/csv;charset=utf-8',
    };
  }

  const modeLabel = meta.mode === 'usb' ? 'USB Hardware' : 'Simulation';
  const header = `# FluidSim Studio — ${modeLabel} Serial Monitor (${meta.targetName} @ ${meta.baudRate} baud)`;
  const body = entries
    .map((e) => {
      const tag = (e.source ?? meta.mode).toUpperCase();
      return meta.mode === 'usb' || e.source === 'usb' || e.source === 'tx' || e.source === 'sys'
        ? `[${e.wallTime}] [${tag}] ${e.text}`
        : `[+${e.simTimeSec.toFixed(3)}s] [${e.wallTime}] [${tag}] ${e.text}`;
    })
    .join('\n');

  return {
    content: `${header}\n${body}\n`,
    mimeType: 'text/plain;charset=utf-8',
  };
}

export const SimSerialMonitorPanel: React.FC<SimSerialMonitorPanelProps> = ({
  linkedMcu,
  mcuComponents,
  boardModelName,
  simState,
  simRunning,
  simTimeSec,
  entries,
  configuredBaud,
  onSelectMcuId,
  onClearSerial,
  onHardResetMcu,
  onOpenSimCanvas,
  usbConnected = false,
  usbPortLabel = null,
  usbEntries = [],
  usbPartialBuffer = '',
  webSerialAvailable = false,
  restrictedIframe = false,
  authorizedPorts = [],
  selectedPortIdx = 0,
  onSelectPortIdx,
  onPairUsbPort,
  onToggleUsbMonitor,
  onChangeBaudRate,
  onResetHardware,
  onSendUsbTx,
  onClearUsbSerial,
  onPauseSimulation,
  onResumeSimulation,
  breakpointConfig,
  onBreakpointConfigChange,
  breakpointHit,
  onBreakpointHit,
  onClearBreakpointHit,
  skipControlledSimScan = false,
}) => {
  const [sourcePref, setSourcePref] = useState<SerialMonitorSourcePref>('auto');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<LineFilterMode>('all');
  const [showTimestamps, setShowTimestamps] = useState(true);
  const [autoScroll, setAutoScroll] = useState(true);
  const [streamPaused, setStreamPaused] = useState(false);
  const [frozenEntries, setFrozenEntries] = useState<SimSerialLogEntry[] | null>(null);
  const [copiedAll, setCopiedAll] = useState(false);
  const [exportedFmt, setExportedFmt] = useState<SerialExportFormat | null>(null);
  const [txInput, setTxInput] = useState('');
  const [lineEnding, setLineEnding] = useState<SerialLineEnding>('lf');
  const [txHistory, setTxHistory] = useState<string[]>([]);
  const [txHistIdx, setTxHistIdx] = useState<number>(-1);
  const [internalBpConfig, setInternalBpConfig] = useState<SerialBreakpointConfig>(
    DEFAULT_SERIAL_BREAKPOINT_CONFIG
  );
  const [internalBpHit, setInternalBpHit] = useState<SerialBreakpointHit | null>(null);
  const [bpHitCount, setBpHitCount] = useState<number>(0);

  const logScrollRef = useRef<HTMLDivElement>(null);

  const effectiveSource = resolveEffectiveSerialSource(
    sourcePref,
    usbConnected,
    usbEntries.length,
    Boolean(linkedMcu)
  );
  const isUsbMode = effectiveSource === 'usb';

  const sourceEntries = isUsbMode ? usbEntries : entries;
  const activeEntries = streamPaused && frozenEntries ? frozenEntries : sourceEntries;

  const activeBpConfig = breakpointConfig ?? internalBpConfig;
  const activeBpHit = breakpointHit !== undefined ? breakpointHit : internalBpHit;
  const bpValidation = useMemo(
    () => validateBreakpointPattern(activeBpConfig.pattern, activeBpConfig.useRegex),
    [activeBpConfig.pattern, activeBpConfig.useRegex]
  );

  const updateBpConfig = (next: SerialBreakpointConfig) => {
    if (onBreakpointConfigChange) {
      onBreakpointConfigChange(next);
    } else {
      setInternalBpConfig(next);
    }
  };

  const clearBpHit = () => {
    if (onClearBreakpointHit) {
      onClearBreakpointHit();
    } else {
      setInternalBpHit(null);
    }
  };

  const filteredEntries = useMemo(
    () => filterSimSerialEntries(activeEntries, searchQuery, filterMode),
    [activeEntries, searchQuery, filterMode]
  );

  useEffect(() => {
    if (autoScroll && !streamPaused && logScrollRef.current) {
      logScrollRef.current.scrollTop = logScrollRef.current.scrollHeight;
    }
  }, [filteredEntries.length, autoScroll, streamPaused]);

  // Clear frozen snapshot when switching between USB and Simulation streams
  useEffect(() => {
    setFrozenEntries(null);
    setStreamPaused(false);
  }, [effectiveSource]);

  const simBaud =
    simState?.mcuMemory?.serialBaud && simState.mcuMemory.serialBaud > 0
      ? simState.mcuMemory.serialBaud
      : configuredBaud;
  const activeBaud = isUsbMode ? configuredBaud : simBaud;
  const partialBuffer = isUsbMode
    ? usbPartialBuffer
    : simState?.mcuMemory?.serialBuffer ?? '';
  const mcuPhase = simState?.mcuMemory?.phase ?? (simRunning ? 'RUN' : 'IDLE');
  const cycleCount = simState?.mcuMemory?.cycleCount ?? 0;
  const firmwareErrors = isUsbMode ? [] : simState?.mcuFirmwareErrors ?? [];
  const watchVars = useMemo(
    () => (isUsbMode ? [] : Object.entries(simState?.mcuMemory?.vars ?? {}).slice(0, 8)),
    [isUsbMode, simState?.mcuMemory?.vars]
  );

  const errorLineCount = useMemo(
    () => activeEntries.filter((e) => isErrorLikeLine(e.text)).length,
    [activeEntries]
  );

  // Serial Breakpoint incremental stream watcher
  const bpCursorSeqRef = useRef<number>(
    sourceEntries.length > 0 ? sourceEntries[sourceEntries.length - 1].seq : 0
  );
  const bpPartialRef = useRef<string | null>(partialBuffer || null);
  const bpStreamKeyRef = useRef<string>(`${effectiveSource}:${linkedMcu?.id ?? 'none'}`);
  const prevBpArmSigRef = useRef<string>(
    `${activeBpConfig.enabled}|${activeBpConfig.pattern}|${activeBpConfig.matchCase}|${activeBpConfig.useRegex}`
  );

  useEffect(() => {
    const streamKey = `${effectiveSource}:${linkedMcu?.id ?? 'none'}`;
    const armSig = `${activeBpConfig.enabled}|${activeBpConfig.pattern}|${activeBpConfig.matchCase}|${activeBpConfig.useRegex}`;
    const tailSeq = sourceEntries.length > 0 ? sourceEntries[sourceEntries.length - 1].seq : 0;

    if (bpStreamKeyRef.current !== streamKey || prevBpArmSigRef.current !== armSig) {
      bpStreamKeyRef.current = streamKey;
      prevBpArmSigRef.current = armSig;
      bpCursorSeqRef.current = tailSeq;
      bpPartialRef.current = partialBuffer || null;
      return;
    }

    if (sourceEntries.length === 0 && !partialBuffer) {
      bpCursorSeqRef.current = 0;
      bpPartialRef.current = null;
      return;
    }

    // Controlled mode may delegate simulation-stream scanning to App so breakpoints keep firing
    // even when switching tabs/views; USB stream scanning always runs here.
    if (skipControlledSimScan && !isUsbMode) {
      bpCursorSeqRef.current = tailSeq;
      bpPartialRef.current = partialBuffer || null;
      return;
    }

    if (!simRunning || !activeBpConfig.enabled || !activeBpConfig.pattern || !bpValidation.valid) {
      bpCursorSeqRef.current = tailSeq;
      bpPartialRef.current = partialBuffer ? bpPartialRef.current : null;
      return;
    }

    const res = scanSerialStreamForBreakpoint({
      entries: sourceEntries,
      partialBuffer,
      config: activeBpConfig,
      afterSeq: bpCursorSeqRef.current,
      lastMatchedPartial: bpPartialRef.current,
      defaultSource: isUsbMode ? 'usb' : 'sim',
      simTimeSec,
      mcuId: linkedMcu?.id,
      mcuName: isUsbMode ? usbPortLabel || boardModelName : linkedMcu?.name ?? boardModelName,
    });

    bpCursorSeqRef.current = res.nextAfterSeq;
    bpPartialRef.current = res.nextMatchedPartial;

    if (res.hit) {
      setBpHitCount((c) => c + 1);
      if (onBreakpointHit) {
        onBreakpointHit(res.hit);
      } else {
        setInternalBpHit(res.hit);
      }
      onPauseSimulation?.(
        `Serial breakpoint hit ("${res.hit.matchedFragment}") — simulation paused`
      );
    }
  }, [
    sourceEntries,
    partialBuffer,
    effectiveSource,
    isUsbMode,
    linkedMcu?.id,
    linkedMcu?.name,
    usbPortLabel,
    boardModelName,
    simRunning,
    simTimeSec,
    activeBpConfig,
    bpValidation.valid,
    skipControlledSimScan,
    onBreakpointHit,
    onPauseSimulation,
  ]);

  const hasHardwareControls = Boolean(
    onToggleUsbMonitor || onPairUsbPort || onSendUsbTx || onChangeBaudRate
  );

  const handleToggleFreeze = () => {
    if (streamPaused) {
      setStreamPaused(false);
      setFrozenEntries(null);
    } else {
      setFrozenEntries(sourceEntries);
      setStreamPaused(true);
    }
  };

  const handleCopyAll = async () => {
    if (filteredEntries.length === 0) return;
    const text = filteredEntries
      .map((e) => {
        if (!showTimestamps) return e.text;
        return e.source === 'usb' || e.source === 'tx' || e.source === 'sys'
          ? `[${e.wallTime}] ${e.text}`
          : `[+${e.simTimeSec.toFixed(3)}s | ${e.wallTime}] ${e.text}`;
      })
      .join('\n');
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedAll(true);
      window.setTimeout(() => setCopiedAll(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted frames
    }
  };

  const handleExportSerial = async (format: SerialExportFormat) => {
    if (filteredEntries.length === 0) return;
    const targetName = isUsbMode
      ? usbPortLabel || boardModelName
      : linkedMcu?.name ?? boardModelName;
    const mode = isUsbMode ? 'usb' : 'sim';
    const fileName = buildSerialExportFilename(targetName, mode, format);
    const { content, mimeType } = buildSerialExportContent(filteredEntries, format, {
      targetName,
      mode,
      baudRate: activeBaud,
    });

    const win = window as unknown as {
      showSaveFilePicker?: (opts?: {
        suggestedName?: string;
        types?: Array<{ description: string; accept: Record<string, string[]> }>;
      }) => Promise<{
        createWritable: () => Promise<{ write: (data: string) => Promise<void>; close: () => Promise<void> }>;
      }>;
    };

    if (typeof win.showSaveFilePicker === 'function') {
      try {
        const acceptMime = format === 'csv' ? 'text/csv' : 'text/plain';
        const handle = await win.showSaveFilePicker({
          suggestedName: fileName,
          types: [
            {
              description: format === 'csv' ? 'CSV Serial Log' : 'Text Serial Log',
              accept: { [acceptMime]: [`.${format}`] },
            },
          ],
        });
        const writable = await handle.createWritable();
        await writable.write(content);
        await writable.close();
        setExportedFmt(format);
        window.setTimeout(() => setExportedFmt(null), 1800);
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        // Restricted iframe or unsupported picker falls back cleanly to browser download
      }
    }

    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setExportedFmt(format);
    window.setTimeout(() => setExportedFmt(null), 1800);
  };

  const handleSubmitTx = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSendUsbTx || !usbConnected) return;
    const val = txInput;
    if (!val && lineEnding === 'none') return;
    onSendUsbTx(val, lineEnding);
    if (val.trim()) {
      setTxHistory((prev) => [val, ...prev.slice(0, 29)]);
    }
    setTxHistIdx(-1);
    setTxInput('');
  };

  const handleTxKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp' && txHistory.length > 0) {
      e.preventDefault();
      const next = Math.min(txHistIdx + 1, txHistory.length - 1);
      setTxHistIdx(next);
      setTxInput(txHistory[next] ?? '');
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (txHistIdx <= 0) {
        setTxHistIdx(-1);
        setTxInput('');
      } else {
        const next = txHistIdx - 1;
        setTxHistIdx(next);
        setTxInput(txHistory[next] ?? '');
      }
    }
  };

  return (
    <div
      data-testid="sim-serial-monitor-panel"
      className="flex-1 min-h-0 flex flex-col bg-[#080d16] text-slate-100 overflow-hidden"
    >
      {/* Top Serial Monitor Control Strip */}
      <div className="px-3 py-2 bg-[#0b1220] border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-100">
            <Terminal className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span>Serial Monitor</span>
          </span>

          {isUsbMode ? (
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded border border-emerald-500/40 bg-emerald-500/10 text-[11px] font-mono text-emerald-200">
              <Plug className="w-3 h-3 text-emerald-400 shrink-0" />
              <span>{usbPortLabel || boardModelName}</span>
            </span>
          ) : linkedMcu ? (
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded border border-slate-700 bg-slate-900 text-[11px] font-mono text-cyan-200">
              <Cpu className="w-3 h-3 text-cyan-400 shrink-0" />
              <span>
                {linkedMcu.name} · {boardModelName}
              </span>
            </span>
          ) : (
            <span className="text-[11px] font-mono text-slate-400">
              {boardModelName}
            </span>
          )}

          <span
            data-testid="sim-serial-status-badge"
            className={`px-2 py-0.5 rounded border font-mono text-[10px] font-semibold ${
              streamPaused
                ? 'border-amber-500/45 bg-amber-500/15 text-amber-300'
                : isUsbMode
                  ? usbConnected
                    ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-700 bg-slate-800/80 text-slate-400'
                  : simRunning && linkedMcu
                    ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-700 bg-slate-800/80 text-slate-400'
            }`}
          >
            {streamPaused
              ? 'DISPLAY PAUSED'
              : isUsbMode
                ? usbConnected
                  ? `USB LIVE · ${activeBaud} baud`
                  : `USB IDLE · ${activeBaud} baud`
                : simRunning && linkedMcu
                  ? `STREAMING · ${activeBaud} baud`
                  : `IDLE · ${activeBaud} baud`}
          </span>

          {!isUsbMode && linkedMcu && (
            <span className="hidden md:inline font-mono text-[10.5px] tabular-nums text-slate-400">
              t={simTimeSec.toFixed(2)}s · {cycleCount.toLocaleString()} cyc · {mcuPhase}
            </span>
          )}
        </div>

        {/* Right Action Toolbar */}
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {hasHardwareControls && (
            <div
              role="group"
              aria-label="Serial Monitor Source"
              className="inline-flex rounded border border-slate-700 bg-slate-900 overflow-hidden text-[10.5px] font-mono"
            >
              {(
                [
                  { id: 'auto', label: 'Auto' },
                  { id: 'usb', label: `USB${usbEntries.length > 0 ? ` (${usbEntries.length})` : ''}` },
                  { id: 'sim', label: `Sim${entries.length > 0 ? ` (${entries.length})` : ''}` },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  data-testid={`serial-source-${m.id}`}
                  onClick={() => setSourcePref(m.id)}
                  className={`px-2 py-1 cursor-pointer transition-colors ${
                    sourcePref === m.id
                      ? 'bg-cyan-500/20 text-cyan-200 font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={handleToggleFreeze}
            disabled={isUsbMode ? !usbConnected && usbEntries.length === 0 : !linkedMcu}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-mono cursor-pointer disabled:opacity-40 ${
              streamPaused
                ? 'border-amber-500/50 bg-amber-500/20 text-amber-200'
                : 'border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-300'
            }`}
          >
            {streamPaused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
            <span>{streamPaused ? 'Resume' : 'Pause'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowTimestamps((v) => !v)}
            aria-pressed={showTimestamps}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-mono cursor-pointer ${
              showTimestamps
                ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200'
                : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Clock className="w-3 h-3" />
            <span>Time</span>
          </button>

          <label className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-700 bg-slate-900 text-[11px] font-mono text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={autoScroll}
              onChange={(e) => setAutoScroll(e.target.checked)}
              className="accent-cyan-400"
            />
            <span>Auto-scroll</span>
          </label>

          <button
            type="button"
            onClick={() => void handleCopyAll()}
            disabled={filteredEntries.length === 0}
            title="Copy visible serial lines"
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-[11px] font-mono text-slate-300 cursor-pointer"
          >
            {copiedAll ? (
              <>
                <Check className="w-3 h-3 text-emerald-400" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3" />
                <span>Copy</span>
              </>
            )}
          </button>

          <div
            role="group"
            aria-label="Export serial logs"
            className="inline-flex items-center rounded border border-slate-700 bg-slate-900 overflow-hidden"
          >
            {(
              [
                { fmt: 'csv', label: '.csv', title: 'Export serial logs to local .csv file' },
                { fmt: 'txt', label: '.txt', title: 'Export serial logs to local .txt file' },
                { fmt: 'log', label: '.log', title: 'Export serial logs to local .log file' },
              ] as const
            ).map((item, idx) => (
              <button
                key={item.fmt}
                type="button"
                data-testid={`serial-export-${item.fmt}`}
                onClick={() => void handleExportSerial(item.fmt)}
                disabled={filteredEntries.length === 0}
                title={item.title}
                className={`inline-flex items-center gap-1 px-2 py-1 hover:bg-slate-800 disabled:opacity-40 text-[11px] font-mono text-slate-300 cursor-pointer ${
                  idx > 0 ? 'border-l border-slate-700' : ''
                }`}
              >
                {exportedFmt === item.fmt ? (
                  <Check className="w-3 h-3 text-emerald-400" />
                ) : (
                  <Download className="w-3 h-3" />
                )}
                <span>{item.label}</span>
              </button>
            ))}
          </div>

          {isUsbMode && onResetHardware ? (
            <button
              type="button"
              disabled={!webSerialAvailable && !usbConnected}
              onClick={onResetHardware}
              title="Pulse hardware DTR/RTS lines to reset connected USB microcontroller"
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-amber-500/45 bg-amber-500/15 hover:bg-amber-500/25 disabled:opacity-40 text-[11px] font-mono text-amber-200 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset Board</span>
            </button>
          ) : (
            linkedMcu &&
            onHardResetMcu && (
              <button
                type="button"
                onClick={() => onHardResetMcu(linkedMcu.id)}
                title="Reset simulated MCU core (runs setup() from reset vector)"
                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-amber-500/45 bg-amber-500/15 hover:bg-amber-500/25 text-[11px] font-mono text-amber-200 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset MCU</span>
              </button>
            )
          )}

          {(isUsbMode ? Boolean(onClearUsbSerial) : Boolean(linkedMcu)) && (
            <button
              type="button"
              onClick={() => {
                setFrozenEntries(null);
                setStreamPaused(false);
                bpCursorSeqRef.current = 0;
                bpPartialRef.current = null;
                clearBpHit();
                if (isUsbMode) {
                  onClearUsbSerial?.();
                } else if (linkedMcu) {
                  onClearSerial(linkedMcu.id);
                }
              }}
              title="Clear serial output buffer"
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 text-[11px] font-mono text-slate-300 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              <span>Clear</span>
            </button>
          )}
        </div>
      </div>

      {/* Real Hardware USB Connection & Baud Strip */}
      {hasHardwareControls && (
        <div
          data-testid="sim-serial-usb-bar"
          className="px-3 py-1.5 bg-[#09101d] border-b border-slate-800/90 flex flex-wrap items-center justify-between gap-2 shrink-0 text-[11px]"
        >
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span className="font-mono text-[10.5px] text-slate-400">USB Target:</span>
            <select
              aria-label="Serial Monitor USB Port"
              value={authorizedPorts.length === 0 ? '' : String(selectedPortIdx)}
              onChange={(e) => onSelectPortIdx?.(Number(e.target.value))}
              disabled={authorizedPorts.length === 0 || usbConnected}
              className="max-w-[200px] bg-[#060a12] border border-slate-700 rounded px-2 py-1 font-mono text-[11px] text-slate-200 disabled:opacity-55 truncate"
            >
              {authorizedPorts.length === 0 ? (
                <option value="">No paired USB port</option>
              ) : (
                authorizedPorts.map((p, idx) => {
                  const id = identifyUsbSerialDevice(p.getInfo?.());
                  return (
                    <option key={idx} value={String(idx)}>
                      Port #{idx + 1} · {id.chipName}
                    </option>
                  );
                })
              )}
            </select>

            {onPairUsbPort && (
              <button
                type="button"
                onClick={onPairUsbPort}
                disabled={!webSerialAvailable || usbConnected}
                title={
                  webSerialAvailable
                    ? 'Authorize a real microcontroller USB-UART device'
                    : 'Web Serial requires Chrome or Edge desktop over HTTPS or localhost'
                }
                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 disabled:opacity-45 font-mono text-slate-200 cursor-pointer"
              >
                <Plug className="w-3 h-3 text-cyan-400" />
                <span>Pair USB</span>
              </button>
            )}

            {onChangeBaudRate && (
              <select
                aria-label="Serial Monitor Baud Rate"
                value={configuredBaud}
                onChange={(e) => onChangeBaudRate(Number(e.target.value))}
                className="bg-[#060a12] border border-slate-700 rounded px-2 py-1 font-mono text-[11px] tabular-nums text-slate-200 cursor-pointer"
              >
                {SERIAL_BAUD_OPTIONS.map((b) => (
                  <option key={b} value={b}>
                    {b} baud
                  </option>
                ))}
              </select>
            )}

            {onToggleUsbMonitor && (
              <button
                type="button"
                data-testid="sim-serial-usb-toggle"
                disabled={!webSerialAvailable && !usbConnected}
                onClick={onToggleUsbMonitor}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border font-mono font-semibold cursor-pointer disabled:opacity-45 ${
                  usbConnected
                    ? 'border-rose-500/50 bg-rose-500/15 hover:bg-rose-500/25 text-rose-200'
                    : 'border-emerald-500/50 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200'
                }`}
              >
                {usbConnected ? (
                  <>
                    <Unplug className="w-3 h-3" />
                    <span>Disconnect USB</span>
                  </>
                ) : (
                  <>
                    <Plug className="w-3 h-3" />
                    <span>Connect USB</span>
                  </>
                )}
              </button>
            )}
          </div>

          {!webSerialAvailable && (
            <span className="inline-flex items-center gap-1.5 text-[10.5px] font-mono text-amber-300/90">
              <AlertTriangle className="w-3 h-3 shrink-0" />
              <span>
                {restrictedIframe
                  ? 'Open app in standalone Chrome/Edge tab for direct USB'
                  : 'Use desktop Chrome/Edge (HTTPS/localhost) or Desktop App for USB'}
              </span>
            </span>
          )}
        </div>
      )}

      {/* Filter & Search Bar */}
      <div className="px-3 py-1.5 bg-[#0d1526] border-b border-slate-800/90 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 flex-1 min-w-[200px] max-w-md">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              aria-label="Filter serial output"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search serial output (e.g. sensor, PWM, fault)..."
              className="w-full bg-[#060a12] border border-slate-700 rounded pl-8 pr-7 py-1 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear serial search"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0 text-[10.5px] font-mono">
          {(
            [
              { id: 'all', label: `All (${activeEntries.length})` },
              { id: 'numeric', label: 'Numeric' },
              { id: 'errors', label: `Warnings/Errors (${errorLineCount})` },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilterMode(f.id)}
              className={`px-2 py-0.5 rounded border cursor-pointer transition-colors ${
                filterMode === f.id
                  ? f.id === 'errors' && errorLineCount > 0
                    ? 'border-rose-500/60 bg-rose-500/20 text-rose-200'
                    : 'border-cyan-500/50 bg-cyan-500/20 text-cyan-200'
                  : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Serial Output Breakpoint Strip */}
      <div
        data-testid="serial-breakpoint-bar"
        className="px-3 py-1.5 bg-[#0a111f] border-b border-slate-800/90 flex flex-wrap items-center justify-between gap-2 shrink-0"
      >
        <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-[240px]">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-mono font-semibold text-slate-300 shrink-0">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                activeBpHit
                  ? 'bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.9)]'
                  : activeBpConfig.enabled && bpValidation.valid
                    ? 'bg-rose-500 animate-pulse shadow-[0_0_6px_rgba(244,63,94,0.85)]'
                    : 'bg-slate-600'
              }`}
            />
            <span>Breakpoint</span>
          </span>

          <div className="relative flex-1 min-w-[170px] max-w-sm">
            <input
              type="text"
              data-testid="serial-breakpoint-input"
              aria-label="Serial breakpoint character sequence"
              value={activeBpConfig.pattern}
              onChange={(e) => {
                const nextPattern = e.target.value;
                updateBpConfig({
                  ...activeBpConfig,
                  pattern: nextPattern,
                  enabled: nextPattern.length === 0 ? false : activeBpConfig.enabled,
                });
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && activeBpConfig.pattern.length > 0 && bpValidation.valid) {
                  e.preventDefault();
                  clearBpHit();
                  updateBpConfig({
                    ...activeBpConfig,
                    enabled: !activeBpConfig.enabled,
                  });
                }
              }}
              placeholder="Pause sim on sequence (e.g. FAULT, P>200, READY)..."
              className={`w-full bg-[#060a12] border rounded pl-2.5 pr-6 py-1 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none ${
                !bpValidation.valid
                  ? 'border-rose-500 focus:border-rose-400'
                  : activeBpConfig.enabled
                    ? 'border-rose-500/60 focus:border-rose-400'
                    : 'border-slate-700 focus:border-cyan-500'
              }`}
            />
            {activeBpConfig.pattern.length > 0 && (
              <button
                type="button"
                aria-label="Clear breakpoint sequence"
                onClick={() => {
                  clearBpHit();
                  updateBpConfig({ ...activeBpConfig, pattern: '', enabled: false });
                }}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <button
            type="button"
            data-testid="serial-breakpoint-case"
            aria-pressed={activeBpConfig.matchCase}
            onClick={() =>
              updateBpConfig({ ...activeBpConfig, matchCase: !activeBpConfig.matchCase })
            }
            title="Toggle case-sensitive matching (Aa)"
            className={`px-1.5 py-1 rounded border text-[10.5px] font-mono cursor-pointer transition-colors ${
              activeBpConfig.matchCase
                ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200 font-semibold'
                : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200'
            }`}
          >
            Aa
          </button>

          <button
            type="button"
            data-testid="serial-breakpoint-regex"
            aria-pressed={activeBpConfig.useRegex}
            onClick={() =>
              updateBpConfig({ ...activeBpConfig, useRegex: !activeBpConfig.useRegex })
            }
            title="Toggle Regular Expression matching (.*)"
            className={`px-1.5 py-1 rounded border text-[10.5px] font-mono cursor-pointer transition-colors ${
              activeBpConfig.useRegex
                ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200 font-semibold'
                : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200'
            }`}
          >
            .*
          </button>

          <button
            type="button"
            data-testid="serial-breakpoint-toggle"
            aria-pressed={activeBpConfig.enabled}
            disabled={activeBpConfig.pattern.length === 0 || !bpValidation.valid}
            onClick={() => {
              if (!activeBpConfig.enabled) clearBpHit();
              updateBpConfig({ ...activeBpConfig, enabled: !activeBpConfig.enabled });
            }}
            title={
              activeBpConfig.enabled
                ? 'Disarm serial breakpoint'
                : 'Arm breakpoint to pause simulation when sequence appears'
            }
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-[11px] font-mono font-semibold cursor-pointer disabled:opacity-40 transition-colors ${
              activeBpConfig.enabled
                ? 'border-rose-500/65 bg-rose-500/20 hover:bg-rose-500/30 text-rose-200'
                : 'border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                activeBpConfig.enabled ? 'bg-rose-400' : 'bg-slate-400'
              }`}
            />
            <span>{activeBpConfig.enabled ? 'Armed' : 'Arm'}</span>
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0 text-[10.5px] font-mono">
          {!bpValidation.valid ? (
            <span className="text-rose-300" title={bpValidation.error}>
              Invalid regex
            </span>
          ) : activeBpConfig.enabled ? (
            <span className="text-rose-300">
              {simRunning ? 'Watching stream' : 'Armed (sim idle)'}
              {bpHitCount > 0 ? ` · ${bpHitCount} hit${bpHitCount > 1 ? 's' : ''}` : ''}
            </span>
          ) : (
            <span className="text-slate-500">Inactive</span>
          )}
        </div>
      </div>

      {/* Breakpoint Triggered Banner */}
      {activeBpHit && (
        <div
          role="status"
          data-testid="serial-breakpoint-hit-banner"
          className="px-3 py-1.5 bg-amber-950/55 border-b border-amber-500/45 text-xs font-mono text-amber-100 flex flex-wrap items-center justify-between gap-2 shrink-0"
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-500/25 border border-rose-400/50 text-[10px] font-bold text-rose-200 shrink-0">
              BP HIT
            </span>
            <span className="truncate">
              Paused on <span className="text-amber-300 font-semibold">"{activeBpHit.matchedFragment}"</span>
              {' · '}
              <span className="text-slate-300">
                {activeBpHit.source === 'sim'
                  ? `+${activeBpHit.simTimeSec.toFixed(3)}s`
                  : activeBpHit.wallTime}
              </span>
              {' · '}
              <code className="text-amber-200/90">{activeBpHit.matchedLine}</code>
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {onResumeSimulation && !simRunning && (
              <button
                type="button"
                data-testid="serial-breakpoint-resume"
                onClick={() => {
                  clearBpHit();
                  onResumeSimulation();
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-sans font-semibold cursor-pointer"
              >
                <Play className="w-3 h-3" />
                <span>Resume Sim</span>
              </button>
            )}
            <button
              type="button"
              data-testid="serial-breakpoint-dismiss"
              aria-label="Dismiss breakpoint hit banner"
              onClick={clearBpHit}
              className="p-0.5 text-amber-300/75 hover:text-amber-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Firmware / Runtime Error Strip if present */}
      {firmwareErrors.length > 0 && (
        <div className="px-3 py-1.5 bg-rose-950/50 border-b border-rose-500/40 text-xs font-mono text-rose-200 flex items-center gap-2 shrink-0">
          <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
          <span className="truncate">
            Line {firmwareErrors[0].line}: {firmwareErrors[0].message}
          </span>
        </div>
      )}

      {/* Main Serial Output Stream */}
      <div
        ref={logScrollRef}
        role="log"
        aria-live="polite"
        aria-label="Microcontroller Serial Output"
        className="flex-1 overflow-y-auto p-3 font-mono text-xs leading-5 space-y-1"
      >
        {isUsbMode && filteredEntries.length === 0 && !partialBuffer ? (
          <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto gap-3 py-6">
            <Plug className={`w-8 h-8 ${usbConnected ? 'text-emerald-400' : 'text-slate-600'}`} />
            <div className="text-sm font-semibold text-slate-200 font-sans">
              {usbConnected
                ? `Listening on ${usbPortLabel || 'USB Serial'} (${activeBaud} baud)`
                : activeEntries.length > 0
                  ? 'No USB serial lines match your active filter'
                  : 'Connect a Real Microcontroller Over USB'}
            </div>
            <p className="text-xs text-slate-400 font-sans leading-relaxed">
              {usbConnected
                ? 'Your physical board is connected. Output printed via Serial.println() / printf() will stream here in real time.'
                : 'Pair your Arduino, ESP32, ESP8266, STM32, or RP2040 board via Web Serial to monitor live hardware UART output and send commands.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {!usbConnected && onToggleUsbMonitor && (
                <button
                  type="button"
                  disabled={!webSerialAvailable}
                  onClick={onToggleUsbMonitor}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-sans font-semibold cursor-pointer"
                >
                  <Plug className="w-3.5 h-3.5" />
                  <span>Connect USB Board</span>
                </button>
              )}
              {mcuComponents.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSourcePref('sim')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-cyan-500/45 bg-cyan-500/15 hover:bg-cyan-500/25 text-xs font-mono text-cyan-200 cursor-pointer"
                >
                  <Cpu className="w-3.5 h-3.5" />
                  <span>View Simulation Output</span>
                </button>
              )}
            </div>
          </div>
        ) : !isUsbMode && !linkedMcu ? (
          <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto gap-3 py-6">
            <Terminal className="w-8 h-8 text-slate-600" />
            <div className="text-sm font-semibold text-slate-200 font-sans">
              No Circuit Microcontroller Selected
            </div>
            <p className="text-xs text-slate-400 font-sans leading-relaxed">
              {mcuComponents.length > 0
                ? 'Choose a microcontroller placed on your schematic below to inspect its real-time Serial.print() / Serial.println() output.'
                : 'Place an Arduino, ESP32, STM32, or Raspberry Pi Pico onto the 2D schematic and start the simulation to stream real-time UART debug output here.'}
            </p>
            {mcuComponents.length > 0 ? (
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                {mcuComponents.map((mcu) => (
                  <button
                    key={mcu.id}
                    type="button"
                    onClick={() => onSelectMcuId(mcu.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-cyan-500/45 bg-cyan-500/15 hover:bg-cyan-500/25 text-xs font-mono text-cyan-200 cursor-pointer"
                  >
                    <Cpu className="w-3.5 h-3.5" />
                    <span>Connect {mcu.name}</span>
                  </button>
                ))}
              </div>
            ) : (
              onOpenSimCanvas && (
                <button
                  type="button"
                  onClick={onOpenSimCanvas}
                  className="px-3 py-1.5 rounded bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-sans font-medium cursor-pointer"
                >
                  Open 2D Circuit Schematic
                </button>
              )
            )}
          </div>
        ) : filteredEntries.length === 0 && !partialBuffer ? (
          <div className="text-slate-500 text-xs space-y-1.5 py-2">
            <div>
              {activeEntries.length === 0
                ? `Listening on ${linkedMcu?.name ?? boardModelName} UART (${activeBaud} baud). Press Run (F5) in simulation and call Serial.begin(${activeBaud}) + Serial.println(...) in your sketch.`
                : 'No serial lines match your active search or filter.'}
            </div>
          </div>
        ) : (
          <>
            {filteredEntries.map((entry) => {
              const errLine = isErrorLikeLine(entry.text);
              const isTx = entry.source === 'tx';
              const isSys = entry.source === 'sys';
              const isBpHitLine =
                Boolean(activeBpHit) &&
                activeBpHit!.seq === entry.seq &&
                activeBpHit!.matchedLine === entry.text;
              return (
                <div
                  key={`${entry.source ?? 'sim'}-${entry.seq}`}
                  data-testid="sim-serial-line"
                  className={`flex items-start gap-2 rounded px-1.5 py-0.5 ${
                    isBpHitLine
                      ? 'border-l-2 border-rose-500 bg-rose-500/15 text-amber-200'
                      : errLine
                        ? 'bg-rose-500/10 text-rose-200'
                        : isTx
                          ? 'bg-sky-500/10 text-sky-200'
                          : isSys
                            ? 'text-amber-300/90'
                            : 'hover:bg-slate-900/70 text-emerald-300'
                  }`}
                >
                  <span className="text-slate-600 text-[10px] w-7 text-right shrink-0 select-none tabular-nums">
                    {entry.seq}
                  </span>
                  {showTimestamps && (
                    <span className="text-slate-500 text-[10.5px] shrink-0 select-none tabular-nums">
                      {entry.source === 'usb' || entry.source === 'tx' || entry.source === 'sys'
                        ? `[${entry.wallTime}]`
                        : `[+${entry.simTimeSec.toFixed(3)}s]`}
                    </span>
                  )}
                  {isBpHitLine && (
                    <span className="px-1 py-0 rounded bg-rose-500/30 text-rose-200 text-[9.5px] font-bold shrink-0 select-none">
                      BP
                    </span>
                  )}
                  {entry.source && (
                    <span
                      className={`px-1 py-0 rounded text-[9.5px] font-semibold shrink-0 select-none ${
                        entry.source === 'tx'
                          ? 'bg-sky-500/20 text-sky-300'
                          : entry.source === 'sys'
                            ? 'bg-amber-500/15 text-amber-300'
                            : entry.source === 'usb'
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-cyan-500/15 text-cyan-300'
                      }`}
                    >
                      {entry.source === 'tx'
                        ? 'TX'
                        : entry.source === 'sys'
                          ? 'SYS'
                          : entry.source === 'usb'
                            ? 'USB'
                            : 'SIM'}
                    </span>
                  )}
                  <span className="flex-1 min-w-0 whitespace-pre-wrap break-words">
                    {entry.text}
                  </span>
                </div>
              );
            })}
            {partialBuffer && (
              <div className="flex items-start gap-2 px-1.5 py-0.5 text-cyan-300/90 italic">
                <span className="text-slate-600 text-[10px] w-7 text-right shrink-0">…</span>
                {showTimestamps && (
                  <span className="text-slate-500 text-[10.5px] shrink-0 tabular-nums">
                    [buf]
                  </span>
                )}
                <span className="flex-1 min-w-0 whitespace-pre-wrap break-words">
                  {partialBuffer}
                  <span className="inline-block w-1.5 h-3.5 ml-0.5 bg-cyan-400 align-middle animate-pulse" />
                </span>
              </div>
            )}
          </>
        )}
      </div>

      {/* Live Watch Variables Strip (simulated firmware telemetry) */}
      {!isUsbMode && linkedMcu && watchVars.length > 0 && (
        <div
          data-testid="sim-serial-watch-vars"
          className="px-3 py-1.5 bg-[#0b1220] border-t border-slate-800 flex flex-wrap items-center gap-2 text-[10.5px] font-mono shrink-0"
        >
          <span className="text-slate-400 font-semibold">Watch Vars:</span>
          {watchVars.map(([k, v]) => (
            <span
              key={k}
              className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-200 tabular-nums"
            >
              <span className="text-cyan-400">{k}</span>=
              <span className="text-emerald-300">{String(v)}</span>
            </span>
          ))}
        </div>
      )}

      {/* Bidirectional USB UART Transmit Bar */}
      {onSendUsbTx && (
        <form
          data-testid="sim-serial-tx-form"
          onSubmit={handleSubmitTx}
          className="px-3 py-2 bg-[#0b1220] border-t border-slate-800 flex flex-wrap items-center gap-2 shrink-0"
        >
          <input
            type="text"
            aria-label="Send UART command to connected USB board"
            value={txInput}
            onChange={(e) => setTxInput(e.target.value)}
            onKeyDown={handleTxKeyDown}
            disabled={!usbConnected}
            placeholder={
              usbConnected
                ? `Send command to ${usbPortLabel || 'USB board'} (Up/Down for history)...`
                : 'Connect a USB board above to transmit live UART commands...'
            }
            className="flex-1 min-w-[200px] bg-[#060a12] border border-slate-700 rounded px-2.5 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-500 disabled:opacity-50 focus:outline-none focus:border-emerald-500"
          />

          <select
            aria-label="UART Line Ending"
            value={lineEnding}
            onChange={(e) => setLineEnding(e.target.value as SerialLineEnding)}
            className="bg-[#060a12] border border-slate-700 rounded px-2 py-1.5 font-mono text-[11px] text-slate-200 cursor-pointer"
          >
            <option value="lf">NL (\n)</option>
            <option value="crlf">CR+NL (\r\n)</option>
            <option value="cr">CR (\r)</option>
            <option value="none">No line ending</option>
          </select>

          <button
            type="submit"
            disabled={!usbConnected}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-mono font-semibold cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Send</span>
          </button>
        </form>
      )}
    </div>
  );
};
