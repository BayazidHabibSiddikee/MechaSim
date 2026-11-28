import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Cable,
  RotateCcw,
  Send,
  Terminal,
  Trash2,
} from 'lucide-react';

export type SerialLogCategory = 'connection' | 'error' | 'runtime' | 'tx';
export type SerialLogFilter = 'all' | 'runtime' | 'connection' | 'error';

export interface SerialTerminalEntry {
  id: number;
  timestamp: string;
  category: SerialLogCategory;
  source: string;
  message: string;
}

export interface HardwareSerialTerminalProps {
  targetLabel: string;
  usbConnected: boolean;
  usbPortLabel?: string | null;
  baudRate: number;
  simLinked: boolean;
  simRunning: boolean;
  entries: SerialTerminalEntry[];
  txInput: string;
  onTxInputChange: (val: string) => void;
  onSendTx: (overrideText?: string) => void;
  onClearLogs: () => void;
  onHardReset?: () => void;
  resetting?: boolean;
}

export function filterSerialEntries(
  entries: SerialTerminalEntry[],
  filter: SerialLogFilter
): SerialTerminalEntry[] {
  if (filter === 'all') return entries;
  if (filter === 'runtime') {
    return entries.filter((e) => e.category === 'runtime' || e.category === 'tx');
  }
  return entries.filter((e) => e.category === filter);
}

export function getSerialCategoryMeta(category: SerialLogCategory): {
  tag: string;
  badgeClass: string;
  textClass: string;
} {
  switch (category) {
    case 'connection':
      return {
        tag: 'CONN',
        badgeClass: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
        textClass: 'text-sky-200',
      };
    case 'error':
      return {
        tag: 'ERR',
        badgeClass: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
        textClass: 'text-rose-300',
      };
    case 'tx':
      return {
        tag: 'TX',
        badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
        textClass: 'text-amber-200',
      };
    case 'runtime':
    default:
      return {
        tag: 'DBG',
        badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
        textClass: 'text-emerald-300',
      };
  }
}

export const HardwareSerialTerminal: React.FC<HardwareSerialTerminalProps> = ({
  targetLabel,
  usbConnected,
  usbPortLabel,
  baudRate,
  simLinked,
  simRunning,
  entries,
  txInput,
  onTxInputChange,
  onSendTx,
  onClearLogs,
  onHardReset,
  resetting = false,
}) => {
  const [filter, setFilter] = useState<SerialLogFilter>('all');
  const [autoScroll, setAutoScroll] = useState(true);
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
    () => filterSerialEntries(entries, filter),
    [entries, filter]
  );

  useEffect(() => {
    if (autoScroll && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [filteredEntries.length, autoScroll]);

  return (
    <div
      data-testid="hardware-serial-terminal"
      className="flex-1 min-h-0 flex flex-col bg-[#080d16]"
    >
      {/* Serial Terminal Sub-Header: Target Connection Status & Log Category Filters */}
      <div className="px-2.5 py-1.5 bg-[#0b1220] border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0 text-[10px] font-mono">
          <span className="inline-flex items-center gap-1 text-slate-200 font-semibold shrink-0">
            <Terminal className="w-3 h-3 text-cyan-400" />
            <span>Serial Terminal</span>
          </span>
          <span className="text-slate-500 truncate max-w-[160px]" title={targetLabel}>
            {targetLabel}
          </span>
          <span
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9px] shrink-0 ${
              usbConnected
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : simLinked && simRunning
                  ? 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                  : 'border-slate-700 bg-slate-800/70 text-slate-400'
            }`}
          >
            <Cable className="w-2.5 h-2.5" />
            <span>
              {usbConnected
                ? `USB ${baudRate}${usbPortLabel ? ` · ${usbPortLabel}` : ''}`
                : simLinked && simRunning
                  ? 'SIM LIVE'
                  : `${baudRate} baud · Idle`}
            </span>
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {(
            [
              { id: 'all', label: `All (${counts.all})` },
              { id: 'runtime', label: `Debug (${counts.rt})` },
              { id: 'connection', label: `Conn (${counts.conn})` },
              { id: 'error', label: `Errors (${counts.err})` },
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
                  : f.id === 'error' && counts.err > 0
                    ? 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                    : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
              }`}
            >
              {f.label}
            </button>
          ))}

          <label className="hidden sm:inline-flex items-center gap-1 ml-1 text-[10px] font-mono text-slate-400 cursor-pointer">
            <input
              type="checkbox"
              checked={autoScroll}
              onChange={(e) => setAutoScroll(e.target.checked)}
              className="accent-cyan-400"
            />
            <span>Auto</span>
          </label>

          {onHardReset && (
            <button
              type="button"
              data-testid="serial-terminal-hard-reset"
              disabled={resetting}
              onClick={onHardReset}
              title="Simulate physical DTR/RTS & EN/RST hardware signal reset on the connected MCU"
              className="inline-flex items-center gap-1 ml-1 px-2 py-0.5 rounded border border-amber-500/50 bg-amber-500/15 hover:bg-amber-500/25 disabled:opacity-50 text-amber-200 text-[10px] font-mono font-semibold cursor-pointer transition-colors"
            >
              <RotateCcw className={`w-2.5 h-2.5 ${resetting ? 'animate-spin' : ''}`} />
              <span>{resetting ? 'Resetting...' : 'Hard Reset'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClearLogs}
            title="Clear Serial Terminal logs for selected MCU"
            className="p-1 rounded text-slate-400 hover:text-slate-200 cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Real-Time Log Stream */}
      <div
        ref={scrollRef}
        role="log"
        aria-live="polite"
        aria-label="MCU Serial Terminal Logs"
        className="flex-1 overflow-y-auto p-2.5 font-mono text-[11px] leading-5 space-y-1"
      >
        {filteredEntries.length === 0 ? (
          <div className="text-slate-500 text-[11px]">
            {entries.length === 0
              ? 'Waiting for connection events, upload diagnostics, or runtime debug prints from the selected MCU...'
              : `No ${filter} events recorded for ${targetLabel} yet.`}
          </div>
        ) : (
          filteredEntries.map((entry) => {
            const meta = getSerialCategoryMeta(entry.category);
            return (
              <div
                key={entry.id}
                data-log-category={entry.category}
                className="flex items-start gap-1.5 break-words"
              >
                <span className="text-slate-600 text-[10px] shrink-0 select-none">
                  {entry.timestamp}
                </span>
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

      {/* UART Command TX Input Bar */}
      <div className="p-2 border-t border-[var(--fs-border)] bg-[var(--fs-surface-alt)] space-y-1.5 shrink-0">
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            aria-label="Send UART Command"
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
                ? 'Type UART command and press Enter...'
                : 'Connect USB Monitor to transmit UART commands...'
            }
            className="flex-1 bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)]"
          />
          <button
            type="button"
            onClick={() => onSendTx()}
            disabled={!usbConnected || !txInput.trim()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white text-xs font-medium cursor-pointer"
          >
            <Send className="w-3 h-3" />
            <span>Send</span>
          </button>
        </div>
        <div className="flex items-center gap-1 text-[10px]">
          <span className="text-[var(--fs-text-3)]">Quick Test:</span>
          {['STATUS', 'PING', 'HELP'].map((cmd) => (
            <button
              key={cmd}
              type="button"
              disabled={!usbConnected}
              onClick={() => onSendTx(cmd)}
              className="px-1.5 py-0.5 rounded border border-[var(--fs-border)] bg-[var(--fs-input)] hover:bg-[var(--fs-elevated)] disabled:opacity-40 font-mono cursor-pointer"
            >
              {cmd}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
