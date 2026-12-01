import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Check,
  CheckCircle2,
  Filter,
} from 'lucide-react';
import { CircuitComponent } from '../../types/circuit';
import { SYMBOL_MAP } from '../../symbols/catalog';
import {
  buildComponentComparison,
  buildSyncPropertiesPatch,
} from '../../utils/componentCompare';

interface ComponentComparisonPanelProps {
  compA: CircuitComponent;
  compB: CircuitComponent;
  selectablePool?: CircuitComponent[];
  onSelectCompA?: (compId: string) => void;
  onSelectCompB?: (compId: string) => void;
  onSwap?: () => void;
  onUpdateProperty?: (compId: string, key: string, value: number | string | boolean) => void;
  onUpdateProperties?: (compId: string, patch: Record<string, number | string | boolean>) => void;
}

export const ComponentComparisonPanel: React.FC<ComponentComparisonPanelProps> = ({
  compA,
  compB,
  selectablePool,
  onSelectCompA,
  onSelectCompB,
  onSwap,
  onUpdateProperty,
  onUpdateProperties,
}) => {
  const [diffsOnly, setDiffsOnly] = useState(false);

  const comparison = useMemo(
    () => buildComponentComparison(compA, compB),
    [compA, compB]
  );

  const syncAtoBPatch = useMemo(
    () => buildSyncPropertiesPatch(compA, compB),
    [compA, compB]
  );
  const syncBtoAPatch = useMemo(
    () => buildSyncPropertiesPatch(compB, compA),
    [compA, compB]
  );

  const visibleRows = useMemo(
    () => (diffsOnly ? comparison.rows.filter((r) => r.isDiscrepancy) : comparison.rows),
    [comparison.rows, diffsOnly]
  );

  const syncAtoBCount = Object.keys(syncAtoBPatch).length;
  const syncBtoACount = Object.keys(syncBtoAPatch).length;

  const defA = SYMBOL_MAP[compA.type];
  const defB = SYMBOL_MAP[compB.type];

  return (
    <div
      data-testid="properties-compare-panel"
      className="rounded-lg border border-[var(--fs-border-strong)] bg-[var(--fs-bg)]/70 overflow-hidden"
    >
      {/* Summary Header */}
      <div className="px-2.5 py-2 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          {comparison.discrepancyCount > 0 ? (
            <span
              data-testid="compare-discrepancy-count"
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/45 text-[10px] font-semibold font-mono text-amber-300"
            >
              <AlertTriangle className="w-3 h-3 shrink-0" />
              {comparison.discrepancyCount}{' '}
              {comparison.discrepancyCount === 1 ? 'Discrepancy' : 'Discrepancies'}
            </span>
          ) : (
            <span
              data-testid="compare-discrepancy-count"
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/45 text-[10px] font-semibold font-mono text-emerald-300"
            >
              <CheckCircle2 className="w-3 h-3 shrink-0" />
              0 Discrepancies
            </span>
          )}
          <span
            data-testid="compare-match-count"
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--fs-elevated)] border border-[var(--fs-border)] text-[10px] font-mono text-[var(--fs-text-3)]"
          >
            {comparison.matchCount} Match
          </span>
        </div>

        <div className="flex items-center gap-1">
          {onSwap && (
            <button
              type="button"
              data-testid="compare-swap-btn"
              onClick={onSwap}
              title="Swap A and B columns"
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] hover:border-[var(--fs-accent)] transition-colors cursor-pointer"
            >
              <ArrowLeftRight className="w-2.5 h-2.5" />
              <span>Swap</span>
            </button>
          )}
          <button
            type="button"
            data-testid="compare-filter-diff-btn"
            aria-pressed={diffsOnly}
            onClick={() => setDiffsOnly((v) => !v)}
            title="Show only discrepancies"
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium border transition-colors cursor-pointer ${
              diffsOnly
                ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                : 'bg-[var(--fs-elevated)] border-[var(--fs-border-strong)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
            }`}
          >
            <Filter className="w-2.5 h-2.5" />
            <span>{diffsOnly ? 'Diffs Only' : 'All'}</span>
          </button>
        </div>
      </div>

      {/* Component Column Selectors / Headers */}
      <div className="grid grid-cols-2 gap-1.5 p-2 border-b border-[var(--fs-border)] bg-[var(--fs-surface)]">
        <div className="rounded border border-sky-500/35 bg-sky-500/10 px-2 py-1 min-w-0">
          <div className="text-[9px] font-bold uppercase tracking-wider text-sky-400">
            Component A
          </div>
          {selectablePool && onSelectCompA ? (
            <select
              aria-label="Compare Component A"
              data-testid="compare-select-a"
              value={compA.id}
              onChange={(e) => onSelectCompA(e.target.value)}
              className="mt-0.5 w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1 py-0.5 text-[11px] font-semibold text-[var(--fs-text-1)] truncate"
            >
              {selectablePool.map((c) => (
                <option key={c.id} value={c.id} disabled={c.id === compB.id}>
                  {c.name} ({SYMBOL_MAP[c.type]?.shortName ?? c.type})
                </option>
              ))}
            </select>
          ) : (
            <div className="text-[11px] font-semibold text-[var(--fs-text-1)] truncate" title={compA.name}>
              {compA.name}
            </div>
          )}
          <div className="text-[10px] font-mono text-[var(--fs-text-3)] truncate">
            {defA?.shortName ?? compA.type}
          </div>
        </div>

        <div className="rounded border border-violet-500/35 bg-violet-500/10 px-2 py-1 min-w-0">
          <div className="text-[9px] font-bold uppercase tracking-wider text-violet-300">
            Component B
          </div>
          {selectablePool && onSelectCompB ? (
            <select
              aria-label="Compare Component B"
              data-testid="compare-select-b"
              value={compB.id}
              onChange={(e) => onSelectCompB(e.target.value)}
              className="mt-0.5 w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1 py-0.5 text-[11px] font-semibold text-[var(--fs-text-1)] truncate"
            >
              {selectablePool.map((c) => (
                <option key={c.id} value={c.id} disabled={c.id === compA.id}>
                  {c.name} ({SYMBOL_MAP[c.type]?.shortName ?? c.type})
                </option>
              ))}
            </select>
          ) : (
            <div className="text-[11px] font-semibold text-[var(--fs-text-1)] truncate" title={compB.name}>
              {compB.name}
            </div>
          )}
          <div className="text-[10px] font-mono text-[var(--fs-text-3)] truncate">
            {defB?.shortName ?? compB.type}
          </div>
        </div>
      </div>

      {/* Quick Sync Toolbar */}
      {onUpdateProperties && (syncAtoBCount > 0 || syncBtoACount > 0) && (
        <div className="px-2 py-1.5 border-b border-[var(--fs-border)] bg-[var(--fs-surface-alt)] flex items-center justify-between gap-1.5">
          <button
            type="button"
            data-testid="compare-sync-a-to-b-btn"
            disabled={syncAtoBCount === 0}
            onClick={() => onUpdateProperties(compB.id, syncAtoBPatch)}
            title={`Copy ${syncAtoBCount} differing property values from ${compA.name} to ${compB.name}`}
            className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 rounded text-[10px] font-semibold bg-sky-500/15 text-sky-300 border border-sky-500/40 hover:bg-sky-500/25 disabled:opacity-40 transition-colors cursor-pointer"
          >
            <span>Sync A</span>
            <ArrowRight className="w-3 h-3" />
            <span>B ({syncAtoBCount})</span>
          </button>
          <button
            type="button"
            data-testid="compare-sync-b-to-a-btn"
            disabled={syncBtoACount === 0}
            onClick={() => onUpdateProperties(compA.id, syncBtoAPatch)}
            title={`Copy ${syncBtoACount} differing property values from ${compB.name} to ${compA.name}`}
            className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 rounded text-[10px] font-semibold bg-violet-500/15 text-violet-300 border border-violet-500/40 hover:bg-violet-500/25 disabled:opacity-40 transition-colors cursor-pointer"
          >
            <span>B ({syncBtoACount})</span>
            <ArrowLeft className="w-3 h-3" />
            <span>Sync A</span>
          </button>
        </div>
      )}

      {/* Side-by-Side Comparison Rows */}
      <div className="divide-y divide-[var(--fs-border)] max-h-[360px] overflow-y-auto">
        {visibleRows.length === 0 ? (
          <div className="px-3 py-4 text-center text-[11px] text-[var(--fs-text-3)]">
            No property discrepancies found between {compA.name} and {compB.name}.
          </div>
        ) : (
          visibleRows.map((row) => {
            const badgeText =
              row.status === 'diff'
                ? 'DIFF'
                : row.status === 'missing_a'
                  ? 'ONLY B'
                  : row.status === 'missing_b'
                    ? 'ONLY A'
                    : null;

            return (
              <div
                key={row.key}
                data-testid={`compare-row-${row.key}`}
                data-compare-status={row.status}
                className={`px-2 py-1.5 text-[11px] transition-colors ${
                  row.isDiscrepancy
                    ? 'bg-amber-500/12 border-l-2 border-l-amber-400'
                    : 'bg-transparent border-l-2 border-l-transparent'
                }`}
              >
                {/* Row Property Label & Status Badge */}
                <div className="flex items-center justify-between gap-1.5 mb-1">
                  <span
                    className={`font-medium truncate ${
                      row.isDiscrepancy
                        ? 'text-amber-200'
                        : 'text-[var(--fs-text-3)]'
                    }`}
                    title={row.key}
                  >
                    {row.label}
                  </span>
                  {badgeText ? (
                    <span
                      className={`shrink-0 px-1 py-px rounded text-[8.5px] font-bold font-mono uppercase tracking-wider ${
                        row.status === 'diff'
                          ? 'bg-amber-500/25 text-amber-300 border border-amber-500/40'
                          : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                      }`}
                    >
                      {badgeText}
                    </span>
                  ) : (
                    <Check className="w-3 h-3 text-emerald-400/80 shrink-0" />
                  )}
                </div>

                {/* Side-by-Side Value Columns */}
                <div className="grid grid-cols-2 gap-1.5 font-mono tabular-nums text-[10.5px]">
                  <div
                    className={`rounded px-1.5 py-1 border flex items-center justify-between gap-1 min-w-0 ${
                      row.isDiscrepancy
                        ? 'bg-sky-950/50 border-amber-500/40 text-amber-100 font-semibold'
                        : 'bg-[var(--fs-input)]/70 border-[var(--fs-border)] text-[var(--fs-text-2)]'
                    }`}
                  >
                    <span className="truncate" title={row.displayA}>
                      {row.displayA}
                    </span>
                    {row.canSyncAtoB && onUpdateProperty && row.rawValA !== undefined && (
                      <button
                        type="button"
                        data-testid={`compare-copy-a-to-b-${row.key}`}
                        onClick={() => onUpdateProperty(compB.id, row.key, row.rawValA!)}
                        title={`Copy ${row.displayA} from ${compA.name} to ${compB.name}`}
                        className="shrink-0 p-0.5 rounded bg-sky-500/20 hover:bg-sky-500/40 text-sky-300 transition-colors cursor-pointer"
                      >
                        <ArrowRight className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </div>

                  <div
                    className={`rounded px-1.5 py-1 border flex items-center justify-between gap-1 min-w-0 ${
                      row.isDiscrepancy
                        ? 'bg-violet-950/50 border-amber-500/40 text-amber-100 font-semibold'
                        : 'bg-[var(--fs-input)]/70 border-[var(--fs-border)] text-[var(--fs-text-2)]'
                    }`}
                  >
                    {row.canSyncBtoA && onUpdateProperty && row.rawValB !== undefined && (
                      <button
                        type="button"
                        data-testid={`compare-copy-b-to-a-${row.key}`}
                        onClick={() => onUpdateProperty(compA.id, row.key, row.rawValB!)}
                        title={`Copy ${row.displayB} from ${compB.name} to ${compA.name}`}
                        className="shrink-0 p-0.5 rounded bg-violet-500/20 hover:bg-violet-500/40 text-violet-300 transition-colors cursor-pointer"
                      >
                        <ArrowLeft className="w-2.5 h-2.5" />
                      </button>
                    )}
                    <span className="truncate" title={row.displayB}>
                      {row.displayB}
                    </span>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
