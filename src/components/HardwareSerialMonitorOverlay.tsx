import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDownToLine,
  Cable,
  Check,
  Clock,
  Copy,
  Download,
  RotateCcw,
  Search,
  Send,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import {
  SerialLogFilter,
  SerialTerminalEntry,
  filterSerialEntries,
  getSerialCategoryMeta,
} from './HardwareSerialTerminal';
import { triggerTextDownload } from '../utils/download';

export interface HardwareSerialMonitorOverlayProps {
  open: boolean;
  onClose: () => void;
  targetLabel: string;
  usbConnected: boolean;
  usbPortLabel?: string | null;
  baudRate: number;
  onChangeBaudRate?: (baud: number) => void;
  simLinked: boolean;
  simRunning: boolean;
  entries: SerialTerminalEntry[];
  txInput: string;
  onTxInputChange: (val: string) => void;
  onSendTx: (overrideText?: string) => void;
  onClearConsole: () => void;
  onHardReset?: () => void;
  resetting?: boolean;
}

const BAUD_OPTIONS = [9600, 57600, 115200, 230400, 460800, 921600] as const;

export const HardwareSerialMonitorOverlay: React.FC<HardwareSerialMonitorOverlayProps> = ({
  open,
  onClose,
  targetLabel,
  usbConnected,
  usbPortLabel,
  baudRate,
  onChangeBaudRate,
  simLinked,
  simRunning,
  entries,
  txInput,
  onTxInputChange,
  onSendTx,
  onClearConsole,
  onHardReset,
  resetting = false,
}) => {
  const [filter, setFilter] = useState<SerialLogFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showTimestamps, setShowTimestamps] = useState(true);
  const [autoScroll, setAutoScroll] = useState(true);
  const [copied, setCopied] = useState(false);
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null
  );
  const scrollRef = useRef<HTMLDivElement>(null);

  const counts = useMemo(() => {
    let conn = 0;
    let err = 0;
    let rt = 0;
    for (const e of entries) {
      if (e.category === 'connection') conn += 1;
      else if (e.category === 'error') err += 1;
      else rt += 1;
    }
    return { all: entries.length, conn, err, rt };
  }, [entries]);

  const filteredEntries = useMemo(
    () => filterSerialEntries(entries, filter, searchQuery),
    [entries, filter, searchQuery]
  );

  useEffect(() => {
    if (!open || !autoScroll || !scrollRef.current) return;
    scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [open, filteredEntries.length, autoScroll]);

  useEffect(() => {
    if (!open) return;
    const handleMove = (e: PointerEvent) => {
      if (!dragRef.current) return;
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      setDragOffset({
        x: Math.max(-520, Math.min(80, dragRef.current.origX + dx)),
        y: Math.max(-360, Math.min(80, dragRef.current.origY + dy)),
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
  }, [open]);

  if (!open) return null;

  const formatPlainExport = () =>
    filteredEntries
      .map((entry) =>
        showTimestamps
          ? `${entry.timestamp} [${entry.source}] ${entry.message}`
          : `[${entry.source}] ${entry.message}`
      )
      .join('\n');

  const handleCopyLogs = async () => {
    const text = formatPlainExport();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable in restricted iframe contexts
    }
  };

  const handleExportLogs = () => {
    const text = formatPlainExport();
    if (!text) return;
    const slug = targetLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'mcu';
    triggerTextDownload(`${text}\n`, `serial-monitor-${slug}.log`, 'text/plain;charset=utf-8');
  };

  const isLive = usbConnected || (simLinked && simRunning);
  const statusLabel = usbConnected
    ? `USB RX${usbPortLabel ? ` · ${usbPortLabel}` : ''}`
    : simLinked && simRunning
      ? 'SIM UART LIVE'
      : 'IDLE';

  return (
    <div
      data-testid="hardware-serial-overlay"
      role="dialog"
      aria-label="Serial Monitor Overlay"
      style={{
        transform: `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0)`,
      }}
      className="absolute right-4 bottom-12 z-40 w-[min(640px,calc(100%-2rem))] h-[min(420px,calc(100%-5rem))] rounded-lg border border-slate-700/90 bg-[#080d16] shadow-2xl flex flex-col overflow-hidden"
    >
      {/* Draggable Overlay Header */}
      <div
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest('button, select, input')) return;
          dragRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            origX: dragOffset.x,
            origY: dragOffset.y,
          };
        }}
        className="h-10 px-3 bg-[#0f172a] border-b border-slate-800 flex items-center justify-between gap-2 cursor-move select-none shrink-0"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Terminal className="w-4 h-4 text-cyan-400 shrink-0" />
          <span className="text-xs font-semibold text-slate-100 whitespace-nowrap">
            Serial Monitor
          </span>
          <span
            className="text-[11px] font-mono text-slate-400 truncate max-w-[190px]"
            title={targetLabel}
          >
            · {targetLabel}
          </span>
          <span
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9px] font-mono font-semibold shrink-0 ${
              usbConnected
                ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300'
                : isLive
                  ? 'border-sky-500/45 bg-sky-500/15 text-sky-300'
                  : 'border-slate-700 bg-slate-800/80 text-slate-400'
            }`}
          >
            {isLive && (
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
            )}
            <span>{statusLabel}</span>
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onChangeBaudRate && (
            <select
              aria-label="Overlay Serial Baud Rate"
              value={baudRate}
              onChange={(e) => onChangeBaudRate(Number(e.target.value))}
              className="bg-[#070b12] border border-slate-700 rounded px-1.5 py-0.5 text-[10px] font-mono tabular-nums text-slate-200 cursor-pointer"
            >
              {BAUD_OPTIONS.map((b) => (
                <option key={b} value={b}>
                  {b} baud
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            data-testid="serial-overlay-close-btn"
            aria-label="Close Serial Monitor Overlay"
            onClick={onClose}
            title="Close Serial Monitor Overlay"
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Controls Bar: Filters, Timestamping & Clear Console */}
      <div className="px-2.5 py-1.5 bg-[#0b1220] border-b border-slate-800 flex flex-wrap items-center justify-between gap-1.5 shrink-0">
        <div className="flex items-center gap-1 flex-wrap">
          {(
            [
              { id: 'all', label: `All (${counts.all})` },
              { id: 'runtime', label: `UART (${counts.rt})` },
              { id: 'connection', label: `Conn (${counts.conn})` },
              { id: 'error', label: `Err (${counts.err})` },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`px-1.5 py-0.5 rounded text-[10px] font-mono border cursor-pointer transition-colors ${
                filter === f.id
                  ? f.id === 'error' && counts.err > 0
                    ? 'border-rose-500/60 bg-rose-500/20 text-rose-200'
                    : 'border-cyan-500/50 bg-cyan-500/20 text-cyan-200'
                  : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
              }`}
            >
              {f.label}
            </button>
          ))}

          <div className="relative flex items-center ml-0.5">
            <Search className="w-2.5 h-2.5 text-slate-500 absolute left-1.5 pointer-events-none" />
            <input
              type="text"
              aria-label="Filter overlay serial output"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter..."
              className="w-24 bg-[#070b12] border border-slate-800 rounded pl-5 pr-4 py-0.5 text-[10px] font-mono text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-cyan-500/60"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear overlay serial filter"
                className="absolute right-1 text-slate-500 hover:text-slate-200 cursor-pointer"
              >
                <X className="w-2.5 h-2.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 flex-wrap">
          <button
            type="button"
            data-testid="serial-overlay-timestamps-btn"
            aria-pressed={showTimestamps}
            onClick={() => setShowTimestamps((v) => !v)}
            title="Show or hide timestamps on incoming UART/Serial lines"
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-mono cursor-pointer transition-colors ${
              showTimestamps
                ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200'
                : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Clock className="w-2.5 h-2.5" />
            <span>Timestamps</span>
          </button>

          <button
            type="button"
            aria-pressed={autoScroll}
            onClick={() => setAutoScroll((v) => !v)}
            title="Auto-scroll to newest incoming UART/Serial data"
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-mono cursor-pointer transition-colors ${
              autoScroll
                ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200'
                : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
            }`}
          >
            <ArrowDownToLine className="w-2.5 h-2.5" />
            <span>Auto</span>
          </button>

          <button
            type="button"
            onClick={() => void handleCopyLogs()}
            disabled={filteredEntries.length === 0}
            title="Copy visible serial monitor output"
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-slate-800 bg-slate-900 text-slate-300 hover:text-white disabled:opacity-40 text-[10px] font-mono cursor-pointer disabled:cursor-default"
          >
            {copied ? (
              <Check className="w-2.5 h-2.5 text-emerald-400" />
            ) : (
              <Copy className="w-2.5 h-2.5" />
            )}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>

          <button
            type="button"
            onClick={handleExportLogs}
            disabled={filteredEntries.length === 0}
            title="Save serial monitor log (.log)"
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-slate-800 bg-slate-900 text-slate-300 hover:text-white disabled:opacity-40 text-[10px] font-mono cursor-pointer disabled:cursor-default"
          >
            <Download className="w-2.5 h-2.5" />
            <span>.log</span>
          </button>

          {onHardReset && (
            <button
              type="button"
              disabled={resetting}
              onClick={onHardReset}
              title="Pulse DTR/RTS & EN/RST reset on selected MCU"
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-amber-500/45 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25 disabled:opacity-50 text-[10px] font-mono font-semibold cursor-pointer"
            >
              <RotateCcw className={`w-2.5 h-2.5 ${resetting ? 'animate-spin' : ''}`} />
              <span>Reset</span>
            </button>
          )}

          <button
            type="button"
            data-testid="serial-overlay-clear-btn"
            aria-label="Clear Console"
            onClick={onClearConsole}
            title="Clear Serial Monitor console output"
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-rose-500/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25 text-[10px] font-mono font-semibold cursor-pointer transition-colors"
          >
            <Trash2 className="w-2.5 h-2.5" />
            <span>Clear Console</span>
          </button>
        </div>
      </div>

      {/* Real-Time UART / Serial Stream */}
      <div
        ref={scrollRef}
        role="log"
        aria-live="polite"
        aria-label="Serial Monitor Overlay Output"
        className="flex-1 min-h-0 overflow-y-auto p-3 bg-[#060a12] font-mono text-[11px] leading-5 space-y-1 select-text"
      >
        {filteredEntries.length === 0 ? (
          <div className="text-slate-500 text-[11px] space-y-1 py-2">
            {entries.length === 0 ? (
              <>
                <div>
                  Listening for real-time UART/Serial output from <span className="text-slate-300">{targetLabel}</span> ({baudRate} baud).
                </div>
                <div className="text-slate-600 text-[10px]">
                  Run the simulation or connect a USB board to stream Serial.println(...) messages here.
                </div>
              </>
            ) : (
              <div>No serial lines match the active filter.</div>
            )}
          </div>
        ) : (
          filteredEntries.map((entry) => {
            const meta = getSerialCategoryMeta(entry.category);
            return (
              <div
                key={entry.id}
                data-log-category={entry.category}
                className="flex items-start gap-2 break-words"
              >
                {showTimestamps && (
                  <span
                    data-testid="serial-overlay-timestamp"
                    className="text-slate-500 text-[10px] shrink-0 select-none tabular-nums"
                  >
                    {entry.timestamp}
                  </span>
                )}
                <span
                  className={`px-1 py-0 rounded border text-[9px] leading-4 font-semibold shrink-0 select-none ${meta.badgeClass}`}
                >
                  {meta.tag}
                </span>
                <span className="text-slate-500 text-[10px] shrink-0 select-none">
                  [{entry.source}]
                </span>
                <span className={`flex-1 min-w-0 ${meta.textClass}`}>
                  {entry.category === 'error' && (
                    <AlertCircle className="w-3 h-3 inline mr-1 -mt-0.5 text-rose-400" />
                  )}
                  {entry.message}
                </span>
              </div>
            );
          })
        )}
      </div>

      {/* UART TX Command Input Bar */}
      <div className="px-2.5 py-2 border-t border-slate-800 bg-[#0b1220] flex items-center gap-1.5 shrink-0">
        <Cable className="w-3.5 h-3.5 text-slate-500 shrink-0" />
        <input
          type="text"
          aria-label="Send UART Command in Overlay"
          value={txInput}
          onChange={(e) => onTxInputChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              onSendTx();
            }
          }}
          placeholder={
            usbConnected
              ? `Send UART command @ ${baudRate} baud...`
              : 'Connect USB board to transmit UART commands...'
          }
          className="flex-1 bg-[#070b12] border border-slate-700 rounded px-2 py-1 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-cyan-500"
        />
        <button
          type="button"
          onClick={() => onSendTx()}
          disabled={!usbConnected || !txInput.trim()}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white text-xs font-medium cursor-pointer disabled:cursor-default"
        >
          <Send className="w-3 h-3" />
          <span>Send</span>
        </button>
      </div>
    </div>
  );
};
