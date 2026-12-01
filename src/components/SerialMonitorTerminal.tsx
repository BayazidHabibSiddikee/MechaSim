import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  Check,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Maximize2,
  Minimize2,
  PanelBottomClose,
  Search,
  Send,
  Terminal,
  Trash2,
  Usb,
  X,
} from 'lucide-react';

export interface ParsedSerialEntry {
  index: number;
  raw: string;
  timestamp: string | null;
  message: string;
  kind: 'patch' | 'uart';
}

const TIMESTAMP_PREFIX_RE = /^\[(\d+\.\d+s)\]\s?(.*)$/;

export function parseSerialConsoleLine(raw: string, index: number): ParsedSerialEntry {
  const match = TIMESTAMP_PREFIX_RE.exec(raw);
  const timestamp = match ? match[1] : null;
  const message = match ? match[2] : raw;
  const isPatch = message.startsWith('[HOT-PATCH') || message.startsWith('[FLASH');
  return {
    index,
    raw,
    timestamp,
    message,
    kind: isPatch ? 'patch' : 'uart',
  };
}

export interface SerialMonitorTerminalProps {
  mcuName: string;
  boardModelName: string;
  mcuMode: string;
  lines: string[];
  partialBuffer: string;
  serialBaud?: number;
  simRunning: boolean;
  powered: boolean;
  cpuHalted: boolean;
  cycleCount: number;
  floating: boolean;
  expanded: boolean;
  sourceMode?: 'sim' | 'usb';
  onSourceModeChange?: (mode: 'sim' | 'usb') => void;
  physicalConnected?: boolean;
  physicalPortLabel?: string;
  onSendPhysicalTx?: (line: string) => Promise<void>;
  onToggleFloating: () => void;
  onToggleExpanded: () => void;
  onClear: () => void;
}

export const SerialMonitorTerminal: React.FC<SerialMonitorTerminalProps> = ({
  mcuName,
  boardModelName,
  mcuMode,
  lines,
  partialBuffer,
  serialBaud = 0,
  simRunning,
  powered,
  cpuHalted,
  cycleCount,
  floating,
  expanded,
  sourceMode = 'sim',
  onSourceModeChange,
  physicalConnected = false,
  physicalPortLabel,
  onSendPhysicalTx,
  onToggleFloating,
  onToggleExpanded,
  onClear,
}) => {
  const [showTimestamps, setShowTimestamps] = useState(true);
  const [autoScroll, setAutoScroll] = useState(true);
  const [filterText, setFilterText] = useState('');
  const [copied, setCopied] = useState(false);
  const [txInput, setTxInput] = useState('');

  // Floating window geometry (positioned to the left of the right-hand IDE drawer by default)
  const [winPos, setWinPos] = useState<{ x: number; y: number }>(() => {
    if (typeof window === 'undefined') return { x: 48, y: 88 };
    const defaultX = Math.max(24, Math.min(window.innerWidth - 620, 120));
    const defaultY = Math.max(56, Math.round((window.innerHeight - 440) * 0.45));
    return { x: defaultX, y: defaultY };
  });

  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const parsedEntries = useMemo(
    () => lines.map((line, idx) => parseSerialConsoleLine(line, idx)),
    [lines]
  );

  const normalizedFilter = filterText.trim().toLowerCase();
  const visibleEntries = useMemo(() => {
    if (!normalizedFilter) return parsedEntries;
    return parsedEntries.filter(
      (entry) =>
        entry.message.toLowerCase().includes(normalizedFilter) ||
        (entry.timestamp && entry.timestamp.toLowerCase().includes(normalizedFilter))
    );
  }, [parsedEntries, normalizedFilter]);

  const totalBytes = useMemo(() => {
    let bytes = partialBuffer.length;
    for (const entry of parsedEntries) {
      bytes += entry.message.length + 1;
    }
    return bytes;
  }, [parsedEntries, partialBuffer]);

  useEffect(() => {
    if (!autoScroll) return;
    const el = scrollContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [visibleEntries.length, partialBuffer, autoScroll, floating, expanded]);

  useEffect(() => {
    if (!floating) return;
    const handleMove = (e: PointerEvent) => {
      if (!dragRef.current) return;
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      const maxX = Math.max(24, window.innerWidth - 360);
      const maxY = Math.max(24, window.innerHeight - 160);
      setWinPos({
        x: Math.max(12, Math.min(maxX, dragRef.current.origX + dx)),
        y: Math.max(12, Math.min(maxY, dragRef.current.origY + dy)),
      });
    };
    const handleUp = () => {
      dragRef.current = null;
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [floating]);

  const buildPlainLogText = () => {
    const formatted = visibleEntries.map((entry) =>
      showTimestamps && entry.timestamp ? `[${entry.timestamp}] ${entry.message}` : entry.message
    );
    if (partialBuffer) {
      formatted.push(partialBuffer);
    }
    return formatted.join('\n');
  };

  const handleCopy = async () => {
    const text = buildPlainLogText();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard API unavailable in restricted frames
    }
  };

  const handleExport = () => {
    const text = buildPlainLogText();
    if (!text) return;
    const blob = new Blob([text + '\n'], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeName = (mcuName || 'mcu').replace(/[^A-Za-z0-9_-]+/g, '_').toLowerCase();
    a.href = url;
    a.download = `${safeName}_serial.log`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const isUsbSource = sourceMode === 'usb';
  const rxLive = isUsbSource
    ? physicalConnected
    : simRunning && powered && !cpuHalted && mcuMode === 'firmware';
  const baudLabel = serialBaud > 0 ? `${serialBaud} baud` : '115200 baud (auto)';
  const statusLabel = isUsbSource
    ? physicalConnected
      ? `USB RX (${physicalPortLabel ?? 'Serial'})`
      : 'USB DISCONNECTED'
    : !powered
      ? 'UNPOWERED'
      : cpuHalted
        ? 'HALTED'
        : rxLive
          ? 'RX STREAMING'
          : simRunning
            ? 'READY'
            : 'STANDBY';

  const statusToneClass = isUsbSource
    ? physicalConnected
      ? 'text-emerald-300'
      : 'text-slate-400'
    : !powered
      ? 'text-slate-500'
      : cpuHalted
        ? 'text-amber-300'
        : rxLive
          ? 'text-emerald-300'
          : 'text-slate-300';

  const terminalToolbar = (
    <div className="px-2.5 py-1.5 border-b border-[var(--fs-border)] bg-[#0c1320] flex flex-wrap items-center justify-between gap-2 text-[10px] shrink-0">
      <div className="flex items-center gap-2 font-mono tabular-nums min-w-0">
        {onSourceModeChange && (
          <div className="flex items-center rounded border border-slate-700/80 bg-[#070b12] p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => onSourceModeChange('sim')}
              className={`px-1.5 py-0.5 rounded text-[10px] font-medium whitespace-nowrap cursor-pointer ${
                !isUsbSource ? 'bg-slate-700/70 text-emerald-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Sim MCU
            </button>
            <button
              type="button"
              onClick={() => onSourceModeChange('usb')}
              className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium whitespace-nowrap cursor-pointer ${
                isUsbSource ? 'bg-slate-700/70 text-cyan-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Usb className="w-2.5 h-2.5" />
              <span>USB Serial</span>
            </button>
          </div>
        )}
        <span className={`inline-flex items-center gap-1.5 font-semibold whitespace-nowrap shrink-0 ${statusToneClass}`}>
          {rxLive && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" aria-hidden="true" />}
          <span>{statusLabel}</span>
        </span>
        <span className="text-slate-600" aria-hidden="true">·</span>
        <span className="text-cyan-300/90 whitespace-nowrap shrink-0">{baudLabel}</span>
        <span className="text-slate-600" aria-hidden="true">·</span>
        <span className="text-slate-400 whitespace-nowrap shrink-0">
          {parsedEntries.length} lines / {totalBytes} B
        </span>
        {floating && !isUsbSource && (
          <>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span className="text-slate-500 whitespace-nowrap shrink-0">CYC {cycleCount}</span>
          </>
        )}
      </div>

      <div className="flex items-center gap-1 flex-wrap">
        <div className="relative flex items-center">
          <Search className="w-3 h-3 text-slate-500 absolute left-1.5 pointer-events-none" />
          <input
            type="text"
            aria-label="Filter serial monitor output"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="Filter..."
            className="w-24 sm:w-28 bg-[#070b12] border border-slate-700/80 rounded pl-5 pr-4 py-0.5 text-[10px] font-mono text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-cyan-500/70"
          />
          {filterText && (
            <button
              type="button"
              onClick={() => setFilterText('')}
              aria-label="Clear serial filter"
              className="absolute right-1 text-slate-500 hover:text-slate-200 cursor-pointer"
            >
              <X className="w-2.5 h-2.5" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowTimestamps((v) => !v)}
          aria-pressed={showTimestamps}
          title="Toggle simulation timestamps"
          className={`flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
            showTimestamps
              ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200'
              : 'border-slate-700/80 bg-[#0f172a] text-slate-400 hover:text-slate-200'
          }`}
        >
          <Clock className="w-2.5 h-2.5" />
          <span>Timestamps</span>
        </button>

        <button
          type="button"
          onClick={() => setAutoScroll((v) => !v)}
          aria-pressed={autoScroll}
          title="Auto-scroll to latest UART output"
          className={`flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
            autoScroll
              ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200'
              : 'border-slate-700/80 bg-[#0f172a] text-slate-400 hover:text-slate-200'
          }`}
        >
          <ArrowDownToLine className="w-2.5 h-2.5" />
          <span>Auto-scroll</span>
        </button>

        <button
          type="button"
          onClick={() => void handleCopy()}
          disabled={parsedEntries.length === 0 && !partialBuffer}
          title="Copy visible serial log"
          className="flex items-center gap-1 px-1.5 py-0.5 rounded border border-slate-700/80 bg-[#0f172a] hover:bg-slate-800 disabled:opacity-40 text-slate-300 text-[10px] font-medium whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-default"
        >
          {copied ? <Check className="w-2.5 h-2.5 text-emerald-400" /> : <Copy className="w-2.5 h-2.5" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>

        <button
          type="button"
          onClick={handleExport}
          disabled={parsedEntries.length === 0 && !partialBuffer}
          title="Export serial output (.log)"
          className="flex items-center gap-1 px-1.5 py-0.5 rounded border border-slate-700/80 bg-[#0f172a] hover:bg-slate-800 disabled:opacity-40 text-slate-300 text-[10px] font-medium whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-default"
        >
          <Download className="w-2.5 h-2.5" />
          <span>.log</span>
        </button>

        <button
          type="button"
          onClick={onClear}
          disabled={parsedEntries.length === 0 && !partialBuffer}
          title="Clear serial terminal buffer"
          className="flex items-center gap-1 px-1.5 py-0.5 rounded border border-slate-700/80 bg-[#0f172a] hover:bg-rose-500/15 hover:border-rose-500/45 hover:text-rose-200 disabled:opacity-40 text-slate-300 text-[10px] font-medium whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-default"
        >
          <Trash2 className="w-2.5 h-2.5" />
          <span>Clear</span>
        </button>

        {!floating && (
          <button
            type="button"
            onClick={onToggleExpanded}
            title={expanded ? 'Compact terminal height' : 'Expand terminal height'}
            className="p-1 rounded border border-slate-700/80 bg-[#0f172a] hover:bg-slate-800 text-slate-300 cursor-pointer"
          >
            {expanded ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
          </button>
        )}

        <button
          type="button"
          onClick={onToggleFloating}
          title={floating ? 'Dock terminal back into IDE drawer' : 'Pop out Serial Monitor Terminal window'}
          className="flex items-center gap-1 px-1.5 py-0.5 rounded border border-slate-700/80 bg-[#0f172a] hover:bg-slate-800 text-slate-200 text-[10px] font-medium whitespace-nowrap shrink-0 cursor-pointer"
        >
          {floating ? (
            <>
              <PanelBottomClose className="w-2.5 h-2.5 text-cyan-400" />
              <span>Dock</span>
            </>
          ) : (
            <>
              <ExternalLink className="w-2.5 h-2.5 text-cyan-400" />
              <span>Window</span>
            </>
          )}
        </button>
      </div>
    </div>
  );

  const terminalViewport = (
    <div
      ref={scrollContainerRef}
      role="log"
      aria-label="MCU Serial Monitor Output"
      aria-live="polite"
      className={`overflow-y-auto bg-[#070b12] px-3 py-2 font-mono text-[11px] leading-relaxed select-text ${
        floating ? 'flex-1 min-h-0' : expanded ? 'h-64' : 'h-40'
      }`}
    >
      {visibleEntries.length === 0 && !partialBuffer ? (
        <div className="text-slate-500 text-[11px] space-y-1 py-2">
          {parsedEntries.length > 0 && normalizedFilter ? (
            <div>No serial lines match filter "{filterText}".</div>
          ) : (
            <>
              <div>Waiting for UART output from {mcuName}.</div>
              <div className="text-slate-600 text-[10px]">
                Call Serial.begin(115200) and Serial.println(...) in your firmware, then start the simulation or click Step Instr.
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-0.5">
          {visibleEntries.map((entry) => (
            <div
              key={`${entry.index}_${entry.raw}`}
              className={`flex items-baseline gap-2.5 rounded px-1 -mx-1 hover:bg-white/[0.03] ${
                entry.kind === 'patch' ? 'text-cyan-300' : 'text-emerald-300/95'
              }`}
            >
              {showTimestamps && (
                <span className="text-[10px] text-slate-500 tabular-nums shrink-0 w-12 text-right select-none">
                  {entry.timestamp ?? '—'}
                </span>
              )}
              <span className="whitespace-pre-wrap break-words min-w-0 flex-1">
                {entry.message || '\u00A0'}
              </span>
            </div>
          ))}

          {partialBuffer && (!normalizedFilter || partialBuffer.toLowerCase().includes(normalizedFilter)) && (
            <div className="flex items-baseline gap-2.5 text-emerald-200/90 px-1 -mx-1">
              {showTimestamps && (
                <span className="text-[10px] text-slate-600 tabular-nums shrink-0 w-12 text-right select-none">
                  live
                </span>
              )}
              <span className="whitespace-pre-wrap break-words min-w-0 flex-1">
                {partialBuffer}
                {rxLive && (
                  <span className="inline-block w-1.5 h-3 ml-0.5 align-middle bg-emerald-400/80" aria-hidden="true" />
                )}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );

  const physicalTxBar =
    isUsbSource && physicalConnected && onSendPhysicalTx ? (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const msg = txInput;
          if (!msg) return;
          setTxInput('');
          void onSendPhysicalTx(msg);
        }}
        className="px-2.5 py-1.5 border-t border-slate-800 bg-[#0b1220] flex items-center gap-2 shrink-0"
      >
        <input aria-label="Input"
          type="text"
          value={txInput}
          onChange={(e) => setTxInput(e.target.value)}
          placeholder="Send line over USB UART (TX)..."
          className="flex-1 bg-[#070b12] border border-slate-700 rounded px-2 py-1 text-[11px] font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-cyan-500"
        />
        <button
          type="submit"
          className="flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-600 hover:bg-cyan-500 text-white text-[10px] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Send className="w-2.5 h-2.5" />
          <span>Send</span>
        </button>
      </form>
    ) : null;

  if (floating) {
    return (
      <div
        role="region"
        aria-label="Serial Monitor Terminal Window"
        style={{ left: `${winPos.x}px`, top: `${winPos.y}px` }}
        className="fixed z-50 w-[min(620px,calc(100vw-32px))] h-[420px] rounded-lg border border-[var(--fs-border-strong)] bg-[#0c1320] shadow-2xl flex flex-col overflow-hidden"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest('button')) return;
            dragRef.current = {
              startX: e.clientX,
              startY: e.clientY,
              origX: winPos.x,
              origY: winPos.y,
            };
          }}
          className="h-9 px-3 border-b border-[var(--fs-border)] bg-[var(--fs-surface)] flex items-center justify-between gap-3 cursor-move select-none shrink-0"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Terminal className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="text-xs font-semibold text-[var(--fs-text-1)] truncate">
              Serial Monitor Terminal
            </span>
            <span className="text-[10px] font-mono text-[var(--fs-text-3)] truncate">
              {mcuName} · {boardModelName}
            </span>
          </div>
          <button
            type="button"
            onClick={onToggleFloating}
            aria-label="Dock Serial Monitor Terminal"
            title="Dock back into MCU IDE Drawer"
            className="p-1 rounded text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
        {terminalToolbar}
        {terminalViewport}
        {physicalTxBar}
      </div>
    );
  }

  return (
    <div className="rounded border border-[var(--fs-border-strong)] overflow-hidden bg-[#070b12] flex flex-col">
      {terminalToolbar}
      {terminalViewport}
      {physicalTxBar}
    </div>
  );
};
