import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Pin,
  Search,
  Trash2,
} from 'lucide-react';
import { CircuitComponent, SimulationSnapshot } from '../types/circuit';
import { ForceValue, PLCMemory, PLCProgram, ScanTelemetry } from '../plc/types';
import {
  PlcWatchEntry,
  PlcWatchTransition,
  buildPlcWatchEntries,
  diffPlcWatchMemory,
  filterPlcWatchEntries,
} from '../plc/watchUtils';

export type PlcWatchFilterMode = 'all' | 'used' | 'active' | 'events';

export interface PlcWatchConsoleProps {
  open: boolean;
  onToggleOpen: () => void;
  program: PLCProgram;
  memory: PLCMemory;
  telemetry: ScanTelemetry;
  forces: Record<string, ForceValue>;
  plcRunning: boolean;
  components?: CircuitComponent[];
  simSnapshot?: SimulationSnapshot | null;
  onSetForce: (address: string, mode: ForceValue) => void;
  onJumpToAddress?: (address: string) => void;
}

const MAX_WATCH_EVENTS = 120;

export const PlcWatchConsole: React.FC<PlcWatchConsoleProps> = ({
  open,
  onToggleOpen,
  program,
  memory,
  telemetry,
  forces,
  plcRunning,
  components = [],
  simSnapshot = null,
  onSetForce,
  onJumpToAddress,
}) => {
  const [filterMode, setFilterMode] = useState<PlcWatchFilterMode>('all');
  const [query, setQuery] = useState('');
  const [pinnedAddresses, setPinnedAddresses] = useState<Set<string>>(() => new Set());
  const [transitions, setTransitions] = useState<PlcWatchTransition[]>([]);
  const [expandedHeight, setExpandedHeight] = useState(false);

  const prevMemRef = useRef<PLCMemory | null>(null);
  const prevScanCountRef = useRef<number>(telemetry.scanCount);

  useEffect(() => {
    if (prevScanCountRef.current > 0 && telemetry.scanCount === 0) {
      setTransitions([]);
      prevMemRef.current = memory;
      prevScanCountRef.current = 0;
      return;
    }

    const prevMem = prevMemRef.current;
    if (prevMem && prevMem !== memory) {
      const diffs = diffPlcWatchMemory(
        prevMem,
        memory,
        telemetry.scanCount,
        program.symbolTable,
        forces
      );
      if (diffs.length > 0) {
        setTransitions((prev) => [...diffs.reverse(), ...prev].slice(0, MAX_WATCH_EVENTS));
      }
    }
    prevMemRef.current = memory;
    prevScanCountRef.current = telemetry.scanCount;
  }, [memory, telemetry.scanCount, program.symbolTable, forces]);

  const watchData = useMemo(
    () =>
      buildPlcWatchEntries({
        program,
        memory,
        forces,
        components,
        simSnapshot,
      }),
    [program, memory, forces, components, simSnapshot]
  );

  const activeInputCount = useMemo(
    () => watchData.inputs.filter((e) => e.value).length,
    [watchData.inputs]
  );
  const activeOutputCount = useMemo(
    () => watchData.outputs.filter((e) => e.value).length,
    [watchData.outputs]
  );
  const activeInternalCount = useMemo(
    () => watchData.internals.filter((e) => e.value).length,
    [watchData.internals]
  );

  const filterOpts = useMemo(
    () => ({
      query,
      onlyActive: filterMode === 'active',
      onlyUsed: filterMode === 'used',
      pinnedAddresses,
    }),
    [query, filterMode, pinnedAddresses]
  );

  const filteredInputs = useMemo(
    () => filterPlcWatchEntries(watchData.inputs, filterOpts),
    [watchData.inputs, filterOpts]
  );
  const filteredOutputs = useMemo(
    () => filterPlcWatchEntries(watchData.outputs, filterOpts),
    [watchData.outputs, filterOpts]
  );
  const filteredInternals = useMemo(
    () => filterPlcWatchEntries(watchData.internals, filterOpts),
    [watchData.internals, filterOpts]
  );

  const timerEntries = useMemo(() => Object.entries(memory.T), [memory.T]);
  const counterEntries = useMemo(() => Object.entries(memory.C), [memory.C]);

  const togglePin = (address: string) => {
    setPinnedAddresses((prev) => {
      const next = new Set(prev);
      if (next.has(address)) next.delete(address);
      else next.add(address);
      return next;
    });
  };

  const renderBitRow = (entry: PlcWatchEntry) => {
    const isPinned = pinnedAddresses.has(entry.address);
    const isForced = entry.force !== 'AUTO';

    return (
      <div
        key={entry.address}
        data-testid={`plc-watch-row-${entry.address}`}
        className="px-2.5 py-1.5 flex items-center justify-between gap-2 hover:bg-[var(--fs-surface-alt)] transition-colors"
      >
        <div className="min-w-0 flex-1 flex items-center gap-2">
          <button
            type="button"
            onClick={() => togglePin(entry.address)}
            aria-pressed={isPinned}
            title={isPinned ? `Unpin ${entry.address}` : `Pin ${entry.address} to top`}
            className={`p-0.5 rounded transition-colors cursor-pointer shrink-0 ${
              isPinned
                ? 'text-[var(--fs-accent-text)]'
                : 'text-[var(--fs-text-4)] hover:text-[var(--fs-text-2)]'
            }`}
          >
            <Pin className="w-3 h-3" />
          </button>

          <button
            type="button"
            onClick={() => onJumpToAddress?.(entry.address)}
            disabled={!entry.referencedInProgram || !onJumpToAddress}
            title={
              entry.referencedInProgram
                ? `Jump to ${entry.address} in Ladder (R${entry.rungNumbers.join(', R')})`
                : `${entry.address} (not yet used in ladder)`
            }
            className={`font-mono tabular-nums text-[11px] shrink-0 text-left ${
              entry.value
                ? 'text-[var(--fs-ok-text)] font-semibold'
                : 'text-[var(--fs-text-1)] font-medium'
            } ${entry.referencedInProgram && onJumpToAddress ? 'hover:underline cursor-pointer' : 'cursor-default'}`}
          >
            {entry.address}
          </button>

          <span
            data-testid={`plc-watch-state-${entry.address}`}
            className={`font-mono tabular-nums text-[10.5px] font-semibold w-7 shrink-0 ${
              entry.value ? 'text-[var(--fs-ok-text)]' : 'text-[var(--fs-text-4)]'
            }`}
          >
            {entry.value ? '1 ON' : '0 ·'}
          </span>

          <div className="min-w-0 flex-1 truncate text-[11px] text-[var(--fs-text-2)]">
            {entry.alias ? (
              <span className="font-mono text-[10.5px] text-[var(--fs-text-1)]">{entry.alias}</span>
            ) : entry.deviceLabel ? (
              <span className="text-[10.5px] text-[var(--fs-text-3)]">{entry.deviceLabel}</span>
            ) : (
              <span className="text-[10.5px] text-[var(--fs-text-4)]">Unassigned</span>
            )}
            {entry.alias && entry.deviceLabel && (
              <span className="text-[10px] text-[var(--fs-text-4)]">
                {' · '}
                {entry.deviceLabel}
              </span>
            )}
          </div>

          {entry.rungNumbers.length > 0 && (
            <span className="font-mono tabular-nums text-[10px] text-[var(--fs-text-4)] shrink-0">
              R{entry.rungNumbers.join(',')}
            </span>
          )}
          {isForced && (
            <span className="font-mono tabular-nums text-[10px] font-semibold text-[var(--fs-warn-text)] shrink-0">
              F
            </span>
          )}
        </div>

        <div className="flex items-center gap-0.5 shrink-0 font-mono text-[10px] bg-[var(--fs-input)] p-0.5 rounded border border-[var(--fs-border)]">
          {(['AUTO', 'FORCE_1', 'FORCE_0'] as ForceValue[]).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => onSetForce(entry.address, mode)}
              title={
                mode === 'AUTO'
                  ? `Auto (${entry.address})`
                  : mode === 'FORCE_1'
                    ? `Force ${entry.address} = 1`
                    : `Force ${entry.address} = 0`
              }
              className={`px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
                entry.force === mode
                  ? mode === 'AUTO'
                    ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] font-semibold'
                    : 'bg-amber-600 text-white font-semibold'
                  : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
              }`}
            >
              {mode === 'AUTO' ? 'A' : mode === 'FORCE_1' ? '1' : '0'}
            </button>
          ))}
        </div>
      </div>
    );
  };

  return (
    <section
      data-testid="plc-watch-console"
      aria-label="PLC Watch Console"
      className="shrink-0 bg-[var(--fs-surface)] border-t border-[var(--fs-border)] flex flex-col overflow-hidden"
    >
      {/* Header Bar */}
      <div className="h-9 px-3 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            data-testid="plc-watch-collapse-btn"
            onClick={onToggleOpen}
            aria-expanded={open}
            className="flex items-center gap-1.5 text-xs font-semibold text-[var(--fs-text-1)] hover:text-[var(--fs-accent-text)] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
            <span>PLC Watch</span>
          </button>

          <span className="text-[var(--fs-border-strong)]" aria-hidden="true">
            ·
          </span>

          <span
            data-testid="plc-watch-scan-status"
            className={`inline-flex items-center gap-1.5 text-[11px] font-medium whitespace-nowrap shrink-0 ${
              plcRunning ? 'text-[var(--fs-ok-text)]' : 'text-[var(--fs-text-3)]'
            }`}
          >
            {plcRunning && (
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
            )}
            <span>{plcRunning ? 'Scanning' : 'Idle'}</span>
          </span>

          <div className="hidden sm:flex items-center gap-2 text-[11px] font-mono tabular-nums text-[var(--fs-text-3)] whitespace-nowrap">
            <span aria-hidden="true">·</span>
            <span data-testid="plc-watch-scan-count">Scans: {telemetry.scanCount}</span>
            <span aria-hidden="true">·</span>
            <span>{telemetry.lastScanMs.toFixed(1)} ms</span>
            <span aria-hidden="true">·</span>
            <span>
              I {activeInputCount}/{watchData.inputs.length}
            </span>
            <span aria-hidden="true">/</span>
            <span>
              Q {activeOutputCount}/{watchData.outputs.length}
            </span>
            <span aria-hidden="true">/</span>
            <span>
              M {activeInternalCount}/{watchData.internals.length}
            </span>
          </div>
        </div>

        {open && (
          <div className="flex items-center gap-2 shrink-0">
            <div className="relative hidden md:flex items-center">
              <Search className="w-3 h-3 text-[var(--fs-text-4)] absolute left-2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter bit, tag, device..."
                aria-label="Filter PLC watch channels"
                className="w-44 pl-6 pr-2 py-1 text-[11px] bg-[var(--fs-input)] border border-[var(--fs-border)] rounded text-[var(--fs-text-1)] placeholder:text-[var(--fs-text-4)] focus:outline-none focus:border-[var(--fs-accent)]"
              />
            </div>

            <div
              role="group"
              aria-label="PLC Watch Filter"
              className="flex items-center gap-0.5 p-0.5 bg-[var(--fs-input)] border border-[var(--fs-border)] rounded text-[11px]"
            >
              {(
                [
                  ['all', 'All'],
                  ['used', 'Used'],
                  ['active', 'Active'],
                  ['events', `Events (${transitions.length})`],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  data-testid={`plc-watch-filter-${mode}`}
                  onClick={() => setFilterMode(mode)}
                  aria-pressed={filterMode === mode}
                  className={`px-2 py-0.5 rounded font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    filterMode === mode
                      ? 'bg-[var(--fs-accent)] text-white'
                      : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setExpandedHeight((h) => !h)}
              title={expandedHeight ? 'Compact watch height' : 'Expand watch height'}
              className="hidden lg:inline-flex px-2 py-0.5 text-[11px] text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] border border-[var(--fs-border)] rounded bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              {expandedHeight ? 'Compact' : 'Expand'}
            </button>
          </div>
        )}
      </div>

      {/* Console Body */}
      {open && (
        <div
          className={`${
            expandedHeight ? 'h-[296px]' : 'h-[208px]'
          } bg-[var(--fs-bg)] overflow-hidden flex flex-col`}
        >
          {filterMode === 'events' ? (
            <div className="flex-1 flex flex-col min-h-0">
              <div className="px-3 py-1.5 bg-[var(--fs-surface)] border-b border-[var(--fs-border)] flex items-center justify-between text-[11px] text-[var(--fs-text-3)]">
                <span>Live scan bit transitions (0 → 1 and 1 → 0)</span>
                {transitions.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setTransitions([])}
                    className="inline-flex items-center gap-1 text-[11px] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Clear</span>
                  </button>
                )}
              </div>

              {transitions.length === 0 ? (
                <div className="flex-1 flex items-center justify-center text-xs text-[var(--fs-text-4)] px-4 text-center">
                  Start simulation or execute a single scan to record live bit transitions.
                </div>
              ) : (
                <div className="flex-1 overflow-y-auto">
                  <table className="w-full text-left border-collapse font-mono tabular-nums text-[11px]">
                    <thead className="sticky top-0 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] text-[var(--fs-text-3)]">
                      <tr>
                        <th className="py-1.5 px-3 font-medium">Scan</th>
                        <th className="py-1.5 px-3 font-medium">Address</th>
                        <th className="py-1.5 px-3 font-medium">Tag</th>
                        <th className="py-1.5 px-3 font-medium">Transition</th>
                        <th className="py-1.5 px-3 font-medium text-right">Source</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--fs-border)]">
                      {transitions.map((ev) => (
                        <tr key={ev.id} className="hover:bg-[var(--fs-surface-alt)]">
                          <td className="py-1 px-3 text-[var(--fs-text-3)]">#{ev.scanCount}</td>
                          <td className="py-1 px-3 font-semibold text-[var(--fs-text-1)]">
                            {ev.address}
                          </td>
                          <td className="py-1 px-3 font-sans text-[var(--fs-text-2)]">
                            {ev.alias || '—'}
                          </td>
                          <td
                            className={`py-1 px-3 font-semibold ${
                              ev.next ? 'text-[var(--fs-ok-text)]' : 'text-[var(--fs-text-3)]'
                            }`}
                          >
                            {ev.prev ? '1' : '0'} → {ev.next ? '1 (ON)' : '0 (OFF)'}
                          </td>
                          <td className="py-1 px-3 text-right text-[var(--fs-text-3)]">
                            {ev.source === 'force' ? 'Force' : 'Scan'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : (
            <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[var(--fs-border)] overflow-hidden">
              {/* Inputs Column */}
              <div
                data-testid="plc-watch-col-inputs"
                className="flex flex-col min-h-0 overflow-hidden bg-[var(--fs-surface)]"
              >
                <div className="px-2.5 py-1.5 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex items-center justify-between text-[11px] shrink-0">
                  <span className="font-semibold text-[var(--fs-text-1)]">Inputs (I)</span>
                  <span className="font-mono tabular-nums text-[var(--fs-text-3)]">
                    {activeInputCount} high / {watchData.inputs.length}
                  </span>
                </div>
                <div className="flex-1 overflow-y-auto divide-y divide-[var(--fs-border)]">
                  {filteredInputs.length > 0 ? (
                    filteredInputs.map(renderBitRow)
                  ) : (
                    <div className="px-3 py-6 text-center text-[11px] text-[var(--fs-text-4)]">
                      No matching inputs
                    </div>
                  )}
                </div>
              </div>

              {/* Outputs Column */}
              <div
                data-testid="plc-watch-col-outputs"
                className="flex flex-col min-h-0 overflow-hidden bg-[var(--fs-surface)]"
              >
                <div className="px-2.5 py-1.5 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex items-center justify-between text-[11px] shrink-0">
                  <span className="font-semibold text-[var(--fs-text-1)]">Outputs (Q)</span>
                  <span className="font-mono tabular-nums text-[var(--fs-text-3)]">
                    {activeOutputCount} high / {watchData.outputs.length}
                  </span>
                </div>
                <div className="flex-1 overflow-y-auto divide-y divide-[var(--fs-border)]">
                  {filteredOutputs.length > 0 ? (
                    filteredOutputs.map(renderBitRow)
                  ) : (
                    <div className="px-3 py-6 text-center text-[11px] text-[var(--fs-text-4)]">
                      No matching outputs
                    </div>
                  )}
                </div>
              </div>

              {/* Internal Bits (M) + Timers & Counters */}
              <div
                data-testid="plc-watch-col-internals"
                className="flex flex-col min-h-0 overflow-hidden bg-[var(--fs-surface)]"
              >
                <div className="px-2.5 py-1.5 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex items-center justify-between text-[11px] shrink-0">
                  <span className="font-semibold text-[var(--fs-text-1)]">Internal Bits (M)</span>
                  <span className="font-mono tabular-nums text-[var(--fs-text-3)]">
                    {activeInternalCount} high / {watchData.internals.length}
                  </span>
                </div>
                <div className="flex-1 overflow-y-auto divide-y divide-[var(--fs-border)]">
                  {filteredInternals.length > 0 ? (
                    filteredInternals.map(renderBitRow)
                  ) : (
                    <div className="px-3 py-6 text-center text-[11px] text-[var(--fs-text-4)]">
                      No matching internal bits
                    </div>
                  )}

                  {(timerEntries.length > 0 || counterEntries.length > 0) && (
                    <div>
                      <div className="px-2.5 py-1 bg-[var(--fs-surface-alt)] border-y border-[var(--fs-border)] text-[10.5px] font-semibold text-[var(--fs-text-3)]">
                        Timers &amp; Counters
                      </div>
                      {timerEntries.map(([addr, t]) => (
                        <div
                          key={addr}
                          data-testid={`plc-watch-timer-${addr}`}
                          className="px-2.5 py-1.5 flex items-center justify-between text-[11px] font-mono tabular-nums border-b border-[var(--fs-border)]"
                        >
                          <span
                            className={
                              t.q
                                ? 'text-[var(--fs-ok-text)] font-semibold'
                                : 'text-[var(--fs-text-2)]'
                            }
                          >
                            {addr}.Q = {t.q ? '1' : '0'}
                          </span>
                          <span className="text-[var(--fs-text-3)]">
                            {Math.round(t.elapsedMs)} / {t.presetMs} ms
                          </span>
                        </div>
                      ))}
                      {counterEntries.map(([addr, c]) => (
                        <div
                          key={addr}
                          data-testid={`plc-watch-counter-${addr}`}
                          className="px-2.5 py-1.5 flex items-center justify-between text-[11px] font-mono tabular-nums border-b border-[var(--fs-border)]"
                        >
                          <span
                            className={
                              c.q
                                ? 'text-[var(--fs-ok-text)] font-semibold'
                                : 'text-[var(--fs-text-2)]'
                            }
                          >
                            {addr}.Q = {c.q ? '1' : '0'}
                          </span>
                          <span className="text-[var(--fs-text-3)]">
                            CV {c.count} / {c.preset}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
