import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardList, Download, FileText, GripVertical, Search, X } from 'lucide-react';
import { CircuitComponent } from '../types/circuit';
import { buildPartsList, exportPartsListCsv } from '../utils/partsList';
import { buildComponentCostingSummary, formatUsd } from '../utils/componentCosting';
import { getFaultLabel } from '../engine/faultSimulation';
import { triggerTextDownload } from '../utils/download';
import { SYMBOL_MAP } from '../symbols/catalog';
import { SymbolGraphic } from '../symbols/renderer';

export interface PartsListBomDragPayload {
  symbolId: string;
  label: string;
  customName: string;
  properties: Record<string, number | string | boolean>;
  clientX: number;
  clientY: number;
  bomRowKey: string;
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return entities[character];
  });
}

interface PartsListModalProps {
  open: boolean;
  onClose: () => void;
  components: CircuitComponent[];
  circuitName: string;
  onSelectComp: (compId: string) => void;
  onStartBomDrag?: (payload: PartsListBomDragPayload) => void;
  draggingBomRowKey?: string | null;
}

export const PartsListModal: React.FC<PartsListModalProps> = ({
  open,
  onClose,
  components,
  circuitName,
  onSelectComp,
  onStartBomDrag,
  draggingBomRowKey = null,
}) => {
  const [viewTab, setViewTab] = useState<'itemized' | 'grouped'>('itemized');
  const [query, setQuery] = useState('');
  const [printError, setPrintError] = useState<string | null>(null);
  const pointerDownPosRef = useRef<{ x: number; y: number } | null>(null);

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
  const costing = useMemo(() => buildComponentCostingSummary(components), [components]);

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

  const handleExportPdf = () => {
    setPrintError(null);
    const generatedDate = new Date().toLocaleString();
    const safeTitle = escapeHtml(circuitName || 'Untitled Circuit');
    const escape = (value: unknown): string => escapeHtml(String(value ?? ''));

    const reportHtml = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <title>Bill of Materials Report - ${safeTitle}</title>
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b; margin: 0; padding: 28px; background: #ffffff; }
          .header { border-bottom: 2px solid #0f172a; padding-bottom: 16px; margin-bottom: 24px; display: flex; justify-content: space-between; align-items: flex-start; }
          .brand { font-size: 22px; font-weight: 800; color: #0f172a; letter-spacing: -0.5px; }
          .subtitle { font-size: 12px; color: #64748b; margin-top: 4px; }
          .meta { text-align: right; font-size: 11px; color: #64748b; }
          .summary-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 24px; }
          .card { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 12px; }
          .card-title { font-size: 10.5px; color: #64748b; font-weight: 600; text-transform: uppercase; }
          .card-value { font-size: 18px; font-weight: 700; color: #0f172a; margin-top: 4px; }
          h3 { font-size: 13px; font-weight: 700; color: #0f172a; margin: 20px 0 8px 0; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px; text-transform: uppercase; letter-spacing: 0.5px; }
          table { width: 100%; border-collapse: collapse; margin-bottom: 24px; font-size: 11px; }
          th { background: #f1f5f9; color: #334155; font-weight: 600; text-align: left; padding: 8px 10px; border-bottom: 1px solid #cbd5e1; }
          td { padding: 8px 10px; border-bottom: 1px solid #e2e8f0; color: #334155; }
          tr:nth-child(even) td { background: #f8fafc; }
          .right { text-align: right; }
          .badge { display: inline-block; padding: 2px 6px; font-size: 10px; font-weight: 600; border-radius: 4px; }
          .badge-nominal { background: #dcfce7; color: #166534; }
          .badge-fault { background: #fee2e2; color: #991b1b; }
          .footer { margin-top: 32px; padding-top: 12px; border-top: 1px solid #e2e8f0; font-size: 10px; color: #94a3b8; display: flex; justify-content: space-between; }
          @media print {
            body { padding: 0; background: white; }
            .no-print { display: none; }
          }
        </style>
      </head>
      <body>
        <div class="header">
          <div>
            <div class="brand">MechaSim — Professional BOM Report</div>
            <div class="subtitle">Circuit: <strong>${safeTitle}</strong></div>
          </div>
          <div class="meta">
            <div>Generated: ${escape(generatedDate)}</div>
            <div>Total Components: ${escape(bom.totalComponents)}</div>
          </div>
        </div>

        <div class="summary-grid">
          <div class="card">
            <div class="card-title">Total Cost (USD)</div>
            <div class="card-value">${formatUsd(costing.totalCostUsd)}</div>
          </div>
          <div class="card">
            <div class="card-title">Total Components</div>
            <div class="card-value">${bom.totalComponents}</div>
          </div>
          <div class="card">
            <div class="card-title">Unique Part Specs</div>
            <div class="card-value">${costing.rows.length}</div>
          </div>
          <div class="card">
            <div class="card-title">Diagnostic Faults</div>
            <div class="card-value" style="color: ${bom.faultCount > 0 ? '#991b1b' : '#166534'};">${bom.faultCount}</div>
          </div>
        </div>

        <h3>Domain Cost Breakdown (Subtotals)</h3>
        <table>
          <thead>
            <tr>
              <th>Domain</th>
              <th class="right">Component Count</th>
              <th class="right">Subtotal (USD)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Hydraulic Domain</td>
              <td class="right">${bom.domainCounts.hydraulic}</td>
              <td class="right"><strong>${formatUsd(costing.domainTotals.hydraulic)}</strong></td>
            </tr>
            <tr>
              <td>Pneumatic Domain</td>
              <td class="right">${bom.domainCounts.pneumatic}</td>
              <td class="right"><strong>${formatUsd(costing.domainTotals.pneumatic)}</strong></td>
            </tr>
            <tr>
              <td>Electrical Domain</td>
              <td class="right">${bom.domainCounts.electrical}</td>
              <td class="right"><strong>${formatUsd(costing.domainTotals.electrical)}</strong></td>
            </tr>
            <tr>
              <td>PLC, MCU &amp; Digital Logic</td>
              <td class="right">${bom.domainCounts.digital}</td>
              <td class="right"><strong>${formatUsd(costing.domainTotals.digital)}</strong></td>
            </tr>
          </tbody>
        </table>

        <h3>Grouped Bill of Materials (BOM) &amp; Costing</h3>
        <table>
          <thead>
            <tr>
              <th>Qty</th>
              <th>Symbol / Element</th>
              <th>Domain</th>
              <th>Specification</th>
              <th class="right">Unit Cost</th>
              <th class="right">Subtotal</th>
              <th>Designations</th>
            </tr>
          </thead>
          <tbody>
            ${costing.rows
              .map(
                (r) => `
              <tr>
                <td><strong>×${escape(r.quantity)}</strong></td>
                <td>${escape(r.componentName)}</td>
                <td style="text-transform: capitalize;">${escape(r.domain)}</td>
                <td>${escape(r.catalogNames.join(', '))}</td>
                <td class="right">${escape(formatUsd(r.unitCostUsd))}</td>
                <td class="right"><strong>${escape(formatUsd(r.subtotalUsd))}</strong></td>
                <td><small>${escape(r.compIds.join(', '))}</small></td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>

        <h3>Itemized Component Schedule</h3>
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Designation</th>
              <th>Symbol / Element</th>
              <th>Domain</th>
              <th>Rated Specifications</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            ${bom.items
              .map(
                (item) => `
              <tr>
                <td>${escape(item.itemNumber)}</td>
                <td><strong>${escape(item.name)}</strong></td>
                <td>${escape(item.symbolName)}</td>
                <td style="text-transform: capitalize;">${escape(item.domain)}</td>
                <td>${escape(item.specSummary)}</td>
                <td>
                  <span class="badge ${item.faultMode !== 'none' ? 'badge-fault' : 'badge-nominal'}">
                    ${escape(item.faultMode !== 'none' ? getFaultLabel(item.faultMode) : 'Nominal')}
                  </span>
                </td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>

        <div class="footer">
          <span>MechaSim Mechatronics Digital Twin</span>
          <span>Page 1 of 1 — Confidential Bill of Materials Report</span>
        </div>

      </body>
      </html>
    `;
    const printFrame = document.createElement('iframe');
    printFrame.title = `Print report for ${circuitName || 'Untitled Circuit'}`;
    printFrame.dataset.testid = 'parts-list-print-frame';
    printFrame.setAttribute('aria-hidden', 'true');
    printFrame.setAttribute('sandbox', 'allow-same-origin allow-modals');
    printFrame.tabIndex = -1;
    printFrame.style.cssText = 'position:fixed;width:0;height:0;right:0;bottom:0;border:0;opacity:0;pointer-events:none';
    const removePrintFrame = () => printFrame.remove();
    printFrame.onload = () => {
      const printWindow = printFrame.contentWindow;
      if (!printWindow || typeof printWindow.print !== 'function') {
        setPrintError('This environment cannot open the print dialog. Try exporting the CSV instead.');
        removePrintFrame();
        return;
      }
      printWindow.addEventListener('afterprint', removePrintFrame, { once: true });
      printWindow.focus();
      printWindow.print();
      window.setTimeout(removePrintFrame, 60_000);
    };
    printFrame.onerror = () => {
      setPrintError('The PDF report could not be prepared. Try exporting the CSV instead.');
      removePrintFrame();
    };
    printFrame.srcdoc = reportHtml;
    document.body.appendChild(printFrame);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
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
                {bom.totalComponents} total components · {bom.grouped.length} unique part specs · Est. Total: {formatUsd(costing.totalCostUsd)}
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
              onClick={handleExportPdf}
              disabled={bom.totalComponents === 0}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded border border-emerald-500/50 bg-emerald-600/20 hover:bg-emerald-600/30 disabled:opacity-40 text-xs font-medium text-emerald-200 transition-colors cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              Export PDF Report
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

        {printError && (
          <div role="alert" className="border-b border-rose-700/60 bg-rose-950/40 px-5 py-2 text-xs text-rose-200">
            {printError}
          </div>
        )}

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
            <input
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
                {filteredItems.map((row) => {
                  const def = SYMBOL_MAP[row.type];
                  const [tw, th] = def?.defaultSize ?? [80, 60];
                  const pad = Math.max(6, Math.round(Math.max(tw, th) * 0.08));
                  const rowKey = `parts-item-${row.compId}`;
                  const isBeingDragged = draggingBomRowKey === rowKey;
                  return (
                    <tr
                      key={row.compId}
                      data-testid={`parts-bom-row-${row.compId}`}
                      data-bom-symbol-type={row.type}
                      title={
                        onStartBomDrag
                          ? `Click to select ${row.name}, or drag onto canvas to place with properties`
                          : `Click to select ${row.name}`
                      }
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        pointerDownPosRef.current = { x: e.clientX, y: e.clientY };
                        onStartBomDrag?.({
                          symbolId: row.type,
                          label: row.name,
                          customName: row.name,
                          properties: row.properties,
                          clientX: e.clientX,
                          clientY: e.clientY,
                          bomRowKey: rowKey,
                        });
                      }}
                      onClick={(e) => {
                        const down = pointerDownPosRef.current;
                        pointerDownPosRef.current = null;
                        if (
                          e.detail > 0 &&
                          down &&
                          Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5
                        ) {
                          return;
                        }
                        onSelectComp(row.compId);
                        onClose();
                      }}
                      className={`transition-colors select-none ${
                        onStartBomDrag ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
                      } ${
                        isBeingDragged
                          ? 'bg-[var(--fs-accent-soft)] opacity-60'
                          : 'hover:bg-[var(--fs-elevated)]'
                      }`}
                    >
                      <td className="py-2 px-4 font-mono tabular-nums text-[var(--fs-text-4)]">
                        <div className="flex items-center gap-1.5">
                          {onStartBomDrag && (
                            <GripVertical
                              className="w-3.5 h-3.5 text-[var(--fs-text-4)] shrink-0"
                              aria-hidden="true"
                            />
                          )}
                          <span>{row.itemNumber}</span>
                        </div>
                      </td>
                      <td className="py-2 px-3 font-mono font-semibold text-[var(--fs-accent-text)]">
                        {row.name}
                      </td>
                      <td className="py-2 px-3 text-[var(--fs-text-1)]">
                        <div className="flex items-center gap-2">
                          {def && (
                            <span className="w-9 h-7 bg-[#F8FAFC] rounded border border-slate-300/70 flex items-center justify-center px-0.5 overflow-hidden shrink-0">
                              <svg
                                viewBox={`${-pad} ${-pad} ${tw + pad * 2} ${th + pad * 2}`}
                                preserveAspectRatio="xMidYMid meet"
                                className="w-full h-6"
                              >
                                <SymbolGraphic
                                  type={def.id}
                                  width={tw}
                                  height={th}
                                  properties={{ ...def.defaults, ...row.properties }}
                                  thumbnail
                                />
                              </svg>
                            </span>
                          )}
                          <span>{row.symbolName}</span>
                        </div>
                      </td>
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
                  );
                })}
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
                {filteredGroups.map((grp) => {
                  const def = SYMBOL_MAP[grp.type];
                  const [tw, th] = def?.defaultSize ?? [80, 60];
                  const pad = Math.max(6, Math.round(Math.max(tw, th) * 0.08));
                  const rowKey = `parts-group-${grp.key}`;
                  const isBeingDragged = draggingBomRowKey === rowKey;
                  return (
                    <tr
                      key={grp.key}
                      data-testid={`parts-bom-group-${grp.type}`}
                      data-bom-symbol-type={grp.type}
                      title={
                        onStartBomDrag
                          ? `Drag ${grp.symbolName} onto canvas to place with these specifications`
                          : undefined
                      }
                      onPointerDown={(e) => {
                        if (e.button !== 0 || !onStartBomDrag) return;
                        onStartBomDrag({
                          symbolId: grp.type,
                          label: grp.primaryName || grp.symbolName,
                          customName: grp.primaryName || grp.symbolName,
                          properties: grp.primaryProperties,
                          clientX: e.clientX,
                          clientY: e.clientY,
                          bomRowKey: rowKey,
                        });
                      }}
                      className={`transition-colors select-none ${
                        onStartBomDrag ? 'cursor-grab active:cursor-grabbing' : ''
                      } ${
                        isBeingDragged
                          ? 'bg-[var(--fs-accent-soft)] opacity-60'
                          : 'hover:bg-[var(--fs-elevated)]'
                      }`}
                    >
                      <td className="py-2 px-4 font-mono tabular-nums font-bold text-[var(--fs-accent-text)]">
                        <div className="flex items-center gap-1.5">
                          {onStartBomDrag && (
                            <GripVertical
                              className="w-3.5 h-3.5 text-[var(--fs-text-4)] shrink-0"
                              aria-hidden="true"
                            />
                          )}
                          <span>×{grp.count}</span>
                        </div>
                      </td>
                      <td className="py-2 px-3 text-[var(--fs-text-1)] font-medium">
                        <div className="flex items-center gap-2">
                          {def && (
                            <span className="w-9 h-7 bg-[#F8FAFC] rounded border border-slate-300/70 flex items-center justify-center px-0.5 overflow-hidden shrink-0">
                              <svg
                                viewBox={`${-pad} ${-pad} ${tw + pad * 2} ${th + pad * 2}`}
                                preserveAspectRatio="xMidYMid meet"
                                className="w-full h-6"
                              >
                                <SymbolGraphic
                                  type={def.id}
                                  width={tw}
                                  height={th}
                                  properties={{ ...def.defaults, ...grp.primaryProperties }}
                                  thumbnail
                                />
                              </svg>
                            </span>
                          )}
                          <span>{grp.symbolName}</span>
                        </div>
                      </td>
                      <td className="py-2 px-3 capitalize text-[var(--fs-text-3)]">{grp.domain}</td>
                      <td className="py-2 px-3 font-mono tabular-nums text-[var(--fs-text-2)]">
                        {grp.specSummary}
                      </td>
                      <td className="py-2 px-4 font-mono text-[11px] text-[var(--fs-text-3)]">
                        {grp.tags.join(', ')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
