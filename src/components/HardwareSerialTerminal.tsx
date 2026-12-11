import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Cable,
  CheckCircle2,
  Info,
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
  filter: SerialLogFilter,
  query = ''
): SerialTerminalEntry[] {
  const byCategory =
    filter === 'all'
      ? entries
      : filter === 'runtime'
        ? entries.filter((e) => e.category === 'runtime' || e.category === 'tx')
        : entries.filter((e) => e.category === filter);

  const q = query.trim().toLowerCase();
  if (!q) return byCategory;
  return byCategory.filter(
    (e) =>
      e.message.toLowerCase().includes(q) ||
      e.source.toLowerCase().includes(q) ||
      e.timestamp.toLowerCase().includes(q)
  );
}

export function getSerialCategoryMeta(category: SerialLogCategory): {
  tag: string;
  label: string;
  badgeClass: string;
  textClass: string;
} {
  switch (category) {
    case 'connection':
      return {
        tag: 'CONN',
        label: 'Link & Upload',
        badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/35',
        textClass: 'text-sky-100',
      };
    case 'error':
      return {
        tag: 'ERR',
        label: 'Error',
        badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
        textClass: 'text-rose-200',
      };
    case 'tx':
      return {
        tag: 'TX',
        label: 'Sent',
        badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
        textClass: 'text-amber-100',
      };
    case 'runtime':
    default:
      return {
        tag: 'DBG',
        label: 'Output',
        badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
        textClass: 'text-emerald-200',
      };
  }
}

export function describeSerialEntryExplanation(entry: SerialTerminalEntry): string | null {
  const msg = entry.message.toLowerCase();
  if (entry.category === 'error') {
    if (msg.includes('mismatch')) {
      return 'Firmware architecture does not match the selected board — switch boards or enable override before uploading.';
    }
    if (msg.includes('web serial') || msg.includes('iframe') || msg.includes('not supported')) {
      return 'Browser blocked direct USB access — use Run in Sim here or open in desktop Chrome/Edge to flash physical hardware.';
    }
    if (msg.includes('no port') || msg.includes('cancel') || msg.includes('aborted')) {
      return 'No USB port was picked — connect your board and click Select Port to pair it.';
    }
    if (msg.includes('timeout') || msg.includes('sync') || msg.includes('bootloader')) {
      return 'Bootloader did not respond — close other serial apps and hold BOOT while retrying.';
    }
    return 'An error occurred during board communication — see the details above.';
  }
  if (entry.source === 'RESET') {
    return 'Reset pulse completed — your microcontroller restarted from setup().';
  }
  if (entry.source === 'UPLOAD' && msg.includes('complete')) {
    return 'Firmware upload finished — the board is now executing the updated program.';
  }
  return null;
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

  const latestEvent = entries.length > 0 ? entries[entries.length - 1] : null;
  const latestExplanation = latestEvent ? describeSerialEntryExplanation(latestEvent) : null;

  useEffect(() => {
    if (autoScroll && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [filteredEntries.length, autoScroll]);

  const statusTone = usbConnected
    ? { dot: 'bg-emerald-400', text: 'text-emerald-300', label: `USB ${baudRate}${usbPortLabel ? ` · ${usbPortLabel}` : ''}` }
    : simLinked && simRunning
      ? { dot: 'bg-sky-400', text: 'text-sky-300', label: 'SIM LIVE' }
      : { dot: 'bg-slate-500', text: 'text-slate-400', label: `${baudRate} baud · Idle` };

  const emptyExplanation = usbConnected
    ? `Connected to ${targetLabel} over USB at ${baudRate} baud. Waiting for serial data — send a command below or press Hard Reset to trigger setup().`
    : simLinked && simRunning
      ? `${targetLabel} is running in the live simulator. Any Serial.println() messages from your sketch will appear here automatically.`
      : simLinked
        ? `${targetLabel} is linked to your circuit but paused. Click Run in Sim or press Run (F5) in the top bar to start executing your sketch.`
        : `Standalone board selected (${targetLabel}). Connect a physical USB board or place an MCU on the 2D schematic to stream live UART output.`;

  return (
    <div
      data-testid="hardware-serial-terminal"
      className="flex-1 min-h-0 flex flex-col bg-[#080d16]"
    >
      {/* Serial Terminal Sub-Header: Target Connection Status & Segmented Log Filters */}
      <div className="px-3 py-1.5 bg-[#0c1424] border-b border-slate-800/90 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0 text-[11px] font-mono tabular-nums">
          <span className="inline-flex items-center gap-1.5 text-slate-100 font-semibold shrink-0">
            <Terminal className="w-3.5 h-3.5 text-sky-400" />
            <span>Serial Terminal</span>
          </span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span className="text-slate-400 truncate max-w-[180px]" title={targetLabel}>
            {targetLabel}
          </span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span className={`inline-flex items-center gap-1.5 shrink-0 ${statusTone.text}`}>
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusTone.dot}`} aria-hidden="true" />
            <Cable className="w-3 h-3 opacity-80 shrink-0" />
            <span>{statusTone.label}</span>
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Segmented Log Category Filter */}
          <div className="inline-flex items-center p-0.5 rounded-md bg-slate-900/90 border border-slate-800">
            {(
              [
                { id: 'all', label: `All (${counts.all})` },
                { id: 'runtime', label: `Debug (${counts.rt})` },
                { id: 'connection', label: `Conn (${counts.conn})` },
                { id: 'error', label: `Errors (${counts.err})` },
              ] as const
            ).map((f) => {
              const isSelected = filter === f.id;
              const hasErrors = f.id === 'error' && counts.err > 0;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilter(f.id)}
                  className={`px-2 py-0.5 rounded text-[10.5px] font-mono tabular-nums cursor-pointer transition-colors whitespace-nowrap ${
                    isSelected
                      ? hasErrors
                        ? 'bg-rose-500/20 text-rose-200 font-semibold'
                        : 'bg-sky-500/20 text-sky-200 font-semibold'
                      : hasErrors
                        ? 'text-rose-300 hover:bg-rose-500/10'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/70'
                  }`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>

          <label className="hidden sm:inline-flex items-center gap-1.5 px-1.5 text-[10.5px] font-mono text-slate-400 hover:text-slate-200 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoScroll}
              onChange={(e) => setAutoScroll(e.target.checked)}
              className="accent-sky-400"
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
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-amber-500/40 bg-amber-500/12 hover:bg-amber-500/22 disabled:opacity-50 text-amber-200 text-[10.5px] font-mono font-medium cursor-pointer transition-colors whitespace-nowrap"
            >
              <RotateCcw className={`w-3 h-3 ${resetting ? 'animate-spin' : ''}`} />
              <span>{resetting ? 'Resetting...' : 'Hard Reset'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClearLogs}
            title="Clear Serial Terminal logs for selected MCU"
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800/80 transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Real-Time Log Stream with Plain-English Context */}
      <div
        ref={scrollRef}
        role="log"
        aria-live="polite"
        aria-label="MCU Serial Terminal Logs"
        className="flex-1 overflow-y-auto px-3 py-2.5 font-mono text-[11px] leading-5 space-y-1.5"
      >
        {latestEvent && latestExplanation && (
          <div
            data-testid="serial-latest-explanation"
            className={`rounded-md border px-2.5 py-1.5 mb-1 flex items-start gap-2 font-sans text-[11.5px] leading-relaxed ${
              latestEvent.category === 'error'
                ? 'border-rose-500/35 bg-rose-500/10 text-rose-100'
                : 'border-sky-500/30 bg-sky-500/10 text-sky-100'
            }`}
          >
            {latestEvent.category === 'error' ? (
              <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" />
            )}
            <div className="min-w-0">
              <span className="font-semibold">
                {latestEvent.category === 'error' ? 'What happened: ' : 'Status: '}
              </span>
              <span className="text-slate-200">{latestExplanation}</span>
            </div>
          </div>
        )}

        {filteredEntries.length === 0 ? (
          <div className="h-full min-h-[72px] flex items-center justify-center">
            <div className="max-w-lg w-full rounded-lg border border-slate-800/90 bg-[#0c1424]/80 px-3.5 py-2.5 flex items-start gap-2.5 font-sans">
              <Info className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5 min-w-0">
                <div className="text-xs font-medium text-slate-200">
                  {entries.length === 0
                    ? 'Waiting for connection events, upload diagnostics, or runtime debug prints'
                    : `No ${filter} events recorded for ${targetLabel} yet`}
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  {entries.length === 0
                    ? emptyExplanation
                    : 'Switch back to All to view other serial messages.'}
                </p>
              </div>
            </div>
          </div>
        ) : (
          filteredEntries.map((entry) => {
            const meta = getSerialCategoryMeta(entry.category);
            const isError = entry.category === 'error';
            return (
              <div
                key={entry.id}
                data-log-category={entry.category}
                className={`flex items-start gap-2 px-2 py-0.5 rounded break-words transition-colors ${
                  isError
                    ? 'bg-rose-500/[0.08] border-l-2 border-rose-500/75 py-1'
                    : 'hover:bg-white/[0.03]'
                }`}
              >
                <span className="text-slate-500 text-[10px] tabular-nums shrink-0 select-none pt-0.5">
                  {entry.timestamp}
                </span>
                <span
                  className={`px-1.5 py-0 rounded border text-[9.5px] leading-4 font-semibold shrink-0 select-none mt-0.5 ${meta.badgeClass}`}
                >
                  {meta.tag}
                </span>
                <span className="text-slate-500 text-[10.5px] shrink-0 select-none">
                  [{entry.source}]
                </span>
                <span className={`flex-1 min-w-0 ${meta.textClass}`}>
                  {isError && (
                    <AlertCircle className="w-3 h-3 inline mr-1.5 -mt-0.5 text-rose-400" />
                  )}
                  {entry.message}
                </span>
              </div>
            );
          })
        )}
      </div>

      {/* UART Command TX Input Bar */}
      <div className="px-3 py-2 border-t border-[var(--fs-border)] bg-[var(--fs-surface-alt)] space-y-1.5 shrink-0">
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
            className="flex-1 bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md px-2.5 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
          />
          <button
            type="button"
            onClick={() => onSendTx()}
            disabled={!usbConnected || !txInput.trim()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
          >
            <Send className="w-3 h-3" />
            <span>Send</span>
          </button>
        </div>
        <div className="flex items-center gap-1.5 text-[10.5px]">
          <span className="text-[var(--fs-text-3)]">Quick Test:</span>
          {['STATUS', 'PING', 'HELP'].map((cmd) => (
            <button
              key={cmd}
              type="button"
              disabled={!usbConnected}
              onClick={() => onSendTx(cmd)}
              className="px-2 py-0.5 rounded border border-[var(--fs-border)] bg-[var(--fs-input)] hover:bg-[var(--fs-elevated)] disabled:opacity-40 font-mono text-[var(--fs-text-2)] transition-colors cursor-pointer"
            >
              {cmd}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
