import React, { useEffect, useMemo, useState } from 'react';
import { ClipboardList, Download, Search, X } from 'lucide-react';
import { CircuitComponent } from '../types/circuit';
import { buildPartsList, exportPartsListCsv } from '../utils/partsList';
import { getFaultLabel } from '../engine/faultSimulation';

interface PartsListModalProps {
  open: boolean;
  onClose: () => void;
  components: CircuitComponent[];
  circuitName: string;
  onSelectComp: (compId: string) => void;
}

export const PartsListModal: React.FC<PartsListModalProps> = ({
  open,
  onClose,
  components,
  circuitName,
  onSelectComp,
}) => {
  const [viewTab, setViewTab] = useState<'itemized' | 'grouped'>('itemized');
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const bom = useMemo(() => buildPartsList(components), [components]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return bom.items;
    return bom.items.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.symbolName.toLowerCase().includes(q) ||
        r.domain.toLowerCase().includes(q) ||
        r.specSummary.toLowerCase().includes(q) ||
        r.tag.toLowerCase().includes(q)
    );
  }, [bom.items, query]);

  const filteredGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return bom.grouped;
    return bom.grouped.filter(
      (g) =>
        g.symbolName.toLowerCase().includes(q) ||
        g.domain.toLowerCase().includes(q) ||
        g.specSummary.toLowerCase().includes(q) ||
        g.tags.some((t) => t.toLowerCase().includes(q))
    );
  }, [bom.grouped, query]);

  if (!open) return null;

  const handleDownloadCsv = () => {
    const csv = exportPartsListCsv(components, circuitName);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(circuitName || 'fluidsim-circuit').toLowerCase().replace(/[^a-z0-9-_]+/g, '_')}_parts_list.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div role=\"button\" tabIndex={0}
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div role=\"button\" tabIndex={0}
        role="dialog"
        aria-label="Parts List and Bill of Materials"
        className="w-full max-w-4xl max-h-[85vh] flex flex-col bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded-lg shadow-2xl overflow-hidden text-[var(--fs-text-1)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <ClipboardList className="w-4 h-4 text-[var(--fs-accent-text)] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[var(--fs-text-1)] truncate">
                Parts List &amp; Bill of Materials — {circuitName || 'Untitled Circuit'}
              </h2>
              <p className="text-[11px] text-[var(--fs-text-3)]">
                {bom.totalComponents} total components · {bom.grouped.length} unique part specs
                {bom.faultCount > 0 ? ` · ${bom.faultCount} active diagnostic faults` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadCsv}
              disabled={bom.totalComponents === 0}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] disabled:opacity-40 text-xs font-medium text-[var(--fs-text-1)] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close parts list"
              className="text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] p-1 rounded cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="px-5 py-2.5 bg-[var(--fs-surface)] border-b border-[var(--fs-border)] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 bg-[var(--fs-input)] border border-[var(--fs-border)] rounded p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewTab('itemized')}
              className={`px-2.5 py-1 rounded font-medium cursor-pointer transition-colors ${
                viewTab === 'itemized'
                  ? 'bg-[var(--fs-accent)] text-white'
                  : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
              }`}
            >
              Itemized by Tag ({bom.items.length})
            </button>
            <button
              type="button"
              onClick={() => setViewTab('grouped')}
              className={`px-2.5 py-1 rounded font-medium cursor-pointer transition-colors ${
                viewTab === 'grouped'
                  ? 'bg-[var(--fs-accent)] text-white'
                  : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
              }`}
            >
              Grouped Summary ({bom.grouped.length})
            </button>
          </div>

          <div className="relative flex-1 max-w-xs">
            <Search className="w-3.5 h-3.5 text-[var(--fs-text-4)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input aria-label="Input"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter parts, domains, specs..."
              className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded pl-8 pr-2.5 py-1 text-xs text-[var(--fs-text-1)] placeholder:text-[var(--fs-text-4)] focus:outline-none focus:border-[var(--fs-accent)]"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {bom.totalComponents === 0 ? (
            <div className="p-8 text-center text-xs text-[var(--fs-text-4)]">
              No components placed on the schematic yet. Add parts from the left symbol library or load an example circuit.
            </div>
          ) : viewTab === 'itemized' ? (
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] text-[11px] text-[var(--fs-text-3)]">
                <tr>
                  <th className="py-2 px-4 font-semibold w-12">#</th>
                  <th className="py-2 px-3 font-semibold">Designation</th>
                  <th className="py-2 px-3 font-semibold">Symbol / Element</th>
                  <th className="py-2 px-3 font-semibold">Domain</th>
                  <th className="py-2 px-3 font-semibold">Rated Specifications</th>
                  <th className="py-2 px-4 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--fs-border)]">
                {filteredItems.map((row) => (
                  <tr
                    key={row.compId}
                    onClick={() => {
                      onSelectComp(row.compId);
                      onClose();
                    }}
                    className="hover:bg-[var(--fs-elevated)] cursor-pointer transition-colors"
                  >
                    <td className="py-2 px-4 font-mono tabular-nums text-[var(--fs-text-4)]">
                      {row.itemNumber}
                    </td>
                    <td className="py-2 px-3 font-mono font-semibold text-[var(--fs-accent-text)]">
                      {row.name}
                    </td>
                    <td className="py-2 px-3 text-[var(--fs-text-1)]">{row.symbolName}</td>
                    <td className="py-2 px-3 capitalize text-[var(--fs-text-3)]">{row.domain}</td>
                    <td className="py-2 px-3 font-mono tabular-nums text-[var(--fs-text-2)]">
                      {row.specSummary}
                    </td>
                    <td className="py-2 px-4">
                      {row.faultMode !== 'none' ? (
                        <span className="font-mono text-[11px] font-semibold text-red-300">
                          {getFaultLabel(row.faultMode)}
                        </span>
                      ) : (
                        <span className="text-[11px] text-[var(--fs-ok-text)]">Nominal</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] text-[11px] text-[var(--fs-text-3)]">
                <tr>
                  <th className="py-2 px-4 font-semibold w-16">Qty</th>
                  <th className="py-2 px-3 font-semibold">Symbol / Element</th>
                  <th className="py-2 px-3 font-semibold">Domain</th>
                  <th className="py-2 px-3 font-semibold">Specification</th>
                  <th className="py-2 px-4 font-semibold">Designations</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--fs-border)]">
                {filteredGroups.map((grp) => (
                  <tr key={grp.key} className="hover:bg-[var(--fs-elevated)] transition-colors">
                    <td className="py-2 px-4 font-mono tabular-nums font-bold text-[var(--fs-accent-text)]">
                      ×{grp.count}
                    </td>
                    <td className="py-2 px-3 text-[var(--fs-text-1)] font-medium">{grp.symbolName}</td>
                    <td className="py-2 px-3 capitalize text-[var(--fs-text-3)]">{grp.domain}</td>
                    <td className="py-2 px-3 font-mono tabular-nums text-[var(--fs-text-2)]">
                      {grp.specSummary}
                    </td>
                    <td className="py-2 px-4 font-mono text-[11px] text-[var(--fs-text-3)]">
                      {grp.tags.join(', ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
