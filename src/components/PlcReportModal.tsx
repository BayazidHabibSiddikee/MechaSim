import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Download,
  FileSpreadsheet,
  FileText,
  GitCompareArrows,
  Table2,
  X,
} from 'lucide-react';
import { CircuitComponent, SimulationSnapshot } from '../types/circuit';
import { LintWarning } from '../plc/editorUtils';
import {
  buildPlcReportData,
  buildPlcReportFilename,
  filterReportBitRows,
  formatPlcReportCsv,
  generatePlcReportPdf,
} from '../plc/reportExport';
import { ForceValue, PLCMemory, PLCProgram, ScanTelemetry } from '../plc/types';

export type PlcReportModalTab = 'xref' | 'memory' | 'program';

export interface PlcReportModalProps {
  open: boolean;
  program: PLCProgram;
  memory: PLCMemory;
  telemetry: ScanTelemetry;
  warnings: LintWarning[];
  forces: Record<string, ForceValue>;
  plcRunning: boolean;
  components?: CircuitComponent[];
  simSnapshot?: SimulationSnapshot | null;
  onClose: () => void;
}

function triggerBlobDownload(data: BlobPart, filename: string, mimeType: string): void {
  const blob = new Blob([data], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const PlcReportModal: React.FC<PlcReportModalProps> = ({
  open,
  program,
  memory,
  telemetry,
  warnings,
  forces,
  plcRunning,
  components = [],
  simSnapshot = null,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<PlcReportModalTab>('xref');
  const [includeUnusedSlots, setIncludeUnusedSlots] = useState(true);
  const [lastExportedMsg, setLastExportedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setLastExportedMsg(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const report = useMemo(() => {
    if (!open) return null;
    return buildPlcReportData({
      program,
      memory,
      telemetry,
      warnings,
      forces,
      plcRunning,
      components,
      simSnapshot,
    });
  }, [open, program, memory, telemetry, warnings, forces, plcRunning, components, simSnapshot]);

  const visibleBitRows = useMemo(
    () =>
      report
        ? filterReportBitRows(report.variableMemory.bits, includeUnusedSlots)
        : [],
    [report, includeUnusedSlots]
  );

  if (!open || !report) return null;

  const ps = report.programState;

  const handleExportCsv = () => {
    const csv = formatPlcReportCsv(report, { includeUnusedMemorySlots: includeUnusedSlots });
    const filename = buildPlcReportFilename(ps.programName, 'csv');
    triggerBlobDownload(csv, filename, 'text/csv;charset=utf-8');
    setLastExportedMsg(`Downloaded ${filename}`);
  };

  const handleExportPdf = () => {
    const pdfBytes = generatePlcReportPdf(report, { includeUnusedMemorySlots: includeUnusedSlots });
    const filename = buildPlcReportFilename(ps.programName, 'pdf');
    triggerBlobDownload(new Uint8Array(pdfBytes).buffer, filename, 'application/pdf');
    setLastExportedMsg(`Downloaded ${filename}`);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Export PLC Program, Cross-Reference & Memory Report"
      data-testid="plc-report-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-xl border border-[var(--fs-border)] bg-[var(--fs-surface)] text-[var(--fs-text-1)] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--fs-border)] bg-[var(--fs-surface-alt)] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[var(--fs-accent-soft)] border border-[var(--fs-accent-border)] flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4 text-[var(--fs-accent-text)]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[var(--fs-text-1)] truncate">
                PLC Program, Cross-Reference &amp; Memory Report
              </h2>
              <p className="text-[11px] text-[var(--fs-text-3)] truncate">
                {ps.programName} · {ps.executionMode === 'RUN' ? 'Scanning' : 'Idle'} · Scan #{ps.scanCount}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close PLC Report dialog"
            onClick={onClose}
            className="p-1.5 rounded text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Summary KPI Strip */}
        <div className="px-4 py-3 border-b border-[var(--fs-border)] bg-[var(--fs-bg)] grid grid-cols-2 sm:grid-cols-4 gap-2.5 shrink-0">
          <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] px-3 py-2">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--fs-text-4)]">
              Program State
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 text-xs font-mono font-semibold">
              <span
                className={
                  ps.executionMode === 'RUN'
                    ? 'text-[var(--fs-ok-text)]'
                    : 'text-[var(--fs-text-2)]'
                }
              >
                {ps.executionMode}
              </span>
              <span className="text-[var(--fs-text-4)]">·</span>
              <span className="text-[var(--fs-text-1)] tabular-nums">
                {ps.rungCount} {ps.rungCount === 1 ? 'rung' : 'rungs'}
              </span>
            </div>
          </div>

          <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] px-3 py-2">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--fs-text-4)]">
              Scan Telemetry
            </div>
            <div className="mt-0.5 text-xs font-mono font-semibold tabular-nums text-[var(--fs-text-1)]">
              #{ps.scanCount} ({ps.lastScanMs.toFixed(2)} ms)
            </div>
          </div>

          <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] px-3 py-2">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--fs-text-4)]">
              Cross-Referenced Tags
            </div>
            <div className="mt-0.5 text-xs font-mono font-semibold tabular-nums text-[var(--fs-accent-text)]">
              {report.crossReferences.length} tags
            </div>
          </div>

          <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] px-3 py-2">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--fs-text-4)]">
              Memory &amp; Forces
            </div>
            <div className="mt-0.5 text-xs font-mono font-semibold tabular-nums text-[var(--fs-text-1)]">
              {visibleBitRows.length} bits · {ps.activeForceCount} forced
            </div>
          </div>
        </div>

        {/* Sub-tabs + Unused slot toggle */}
        <div className="px-4 py-2 border-b border-[var(--fs-border)] bg-[var(--fs-surface-alt)] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center p-0.5 bg-[var(--fs-bg)] border border-[var(--fs-border)] rounded-md">
            <button
              type="button"
              data-testid="plc-report-tab-xref"
              aria-pressed={activeTab === 'xref'}
              onClick={() => setActiveTab('xref')}
              className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                activeTab === 'xref'
                  ? 'bg-[var(--fs-accent)] text-white'
                  : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
              }`}
            >
              <GitCompareArrows className="w-3.5 h-3.5" />
              <span>Tag Cross-Reference ({report.crossReferences.length})</span>
            </button>
            <button
              type="button"
              data-testid="plc-report-tab-memory"
              aria-pressed={activeTab === 'memory'}
              onClick={() => setActiveTab('memory')}
              className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                activeTab === 'memory'
                  ? 'bg-[var(--fs-accent)] text-white'
                  : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" />
              <span>Variable Memory ({visibleBitRows.length})</span>
            </button>
            <button
              type="button"
              data-testid="plc-report-tab-program"
              aria-pressed={activeTab === 'program'}
              onClick={() => setActiveTab('program')}
              className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                activeTab === 'program'
                  ? 'bg-[var(--fs-accent)] text-white'
                  : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
              }`}
            >
              <Cpu className="w-3.5 h-3.5" />
              <span>Program &amp; Rungs ({report.rungs.length})</span>
            </button>
          </div>

          <label className="flex items-center gap-1.5 text-[11px] text-[var(--fs-text-2)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeUnusedSlots}
              onChange={(e) => setIncludeUnusedSlots(e.target.checked)}
              className="accent-[var(--fs-accent)] rounded cursor-pointer"
            />
            <span>Include unused I/Q/M byte slots</span>
          </label>
        </div>

        {/* Scrollable Preview Body */}
        <div className="flex-1 overflow-auto p-4 bg-[var(--fs-bg)]">
          {activeTab === 'xref' && (
            <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] overflow-hidden">
              <table className="w-full text-left border-collapse text-[11px]">
                <thead>
                  <tr className="bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] text-[var(--fs-text-3)] font-semibold">
                    <th className="px-3 py-2">Address</th>
                    <th className="px-3 py-2">Domain</th>
                    <th className="px-3 py-2">Alias</th>
                    <th className="px-3 py-2">2D Binding</th>
                    <th className="px-3 py-2">Reads</th>
                    <th className="px-3 py-2">Writes</th>
                    <th className="px-3 py-2">Usage</th>
                    <th className="px-3 py-2">Live State</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--fs-border)]">
                  {report.crossReferences.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-3 py-6 text-center text-[var(--fs-text-4)]">
                        No tags referenced in the current PLC program.
                      </td>
                    </tr>
                  ) : (
                    report.crossReferences.map((row) => (
                      <tr
                        key={row.address}
                        data-testid={`plc-report-xref-${row.address}`}
                        className="hover:bg-[var(--fs-surface-alt)]"
                      >
                        <td className="px-3 py-1.5 font-mono font-semibold text-[var(--fs-text-1)]">
                          {row.address}
                        </td>
                        <td className="px-3 py-1.5 text-[var(--fs-text-3)]">{row.domain}</td>
                        <td className="px-3 py-1.5 font-mono text-[var(--fs-accent-text)]">
                          {row.symbolAlias || '—'}
                        </td>
                        <td className="px-3 py-1.5 text-[var(--fs-text-2)] max-w-[190px] truncate">
                          {row.mappedDevices || '—'}
                        </td>
                        <td className="px-3 py-1.5 font-mono text-[var(--fs-text-2)]">
                          {row.readRungs.length ? row.readRungs.map((n) => `R${n}`).join(', ') : '—'}
                        </td>
                        <td className="px-3 py-1.5 font-mono text-[var(--fs-text-2)]">
                          {row.writeRungs.length ? row.writeRungs.map((n) => `R${n}`).join(', ') : '—'}
                        </td>
                        <td className="px-3 py-1.5 font-mono text-[var(--fs-text-3)]">
                          {row.usageDetails.length ? row.usageDetails.join(', ') : 'Unreferenced'}
                        </td>
                        <td className="px-3 py-1.5 font-mono font-semibold text-[var(--fs-text-1)]">
                          {row.liveState}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {activeTab === 'memory' && (
            <div className="space-y-4">
              <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] overflow-hidden">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead>
                    <tr className="bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] text-[var(--fs-text-3)] font-semibold">
                      <th className="px-3 py-2">Address</th>
                      <th className="px-3 py-2">Area</th>
                      <th className="px-3 py-2">Value</th>
                      <th className="px-3 py-2">Force</th>
                      <th className="px-3 py-2">Symbol Alias</th>
                      <th className="px-3 py-2">2D Device</th>
                      <th className="px-3 py-2">Rungs</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--fs-border)]">
                    {visibleBitRows.map((b) => (
                      <tr
                        key={b.address}
                        data-testid={`plc-report-mem-${b.address}`}
                        className="hover:bg-[var(--fs-surface-alt)]"
                      >
                        <td className="px-3 py-1.5 font-mono font-semibold text-[var(--fs-text-1)]">
                          {b.address}
                        </td>
                        <td className="px-3 py-1.5 font-mono text-[var(--fs-text-3)]">{b.domain}</td>
                        <td
                          className={`px-3 py-1.5 font-mono font-semibold ${
                            b.value ? 'text-[var(--fs-ok-text)]' : 'text-[var(--fs-text-4)]'
                          }`}
                        >
                          {b.value ? '1 (ON)' : '0 (OFF)'}
                        </td>
                        <td
                          className={`px-3 py-1.5 font-mono ${
                            b.force !== 'AUTO'
                              ? 'text-[var(--fs-warn-text)] font-semibold'
                              : 'text-[var(--fs-text-3)]'
                          }`}
                        >
                          {b.force}
                        </td>
                        <td className="px-3 py-1.5 font-mono text-[var(--fs-accent-text)]">
                          {b.alias || '—'}
                        </td>
                        <td className="px-3 py-1.5 text-[var(--fs-text-2)] max-w-[200px] truncate">
                          {b.mappedDevice || '—'}
                        </td>
                        <td className="px-3 py-1.5 font-mono text-[var(--fs-text-3)]">
                          {b.rungNumbers.length ? b.rungNumbers.map((n) => `R${n}`).join(', ') : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {(report.variableMemory.timers.length > 0 ||
                report.variableMemory.counters.length > 0) && (
                <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] overflow-hidden">
                  <div className="px-3 py-2 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] text-[11px] font-semibold text-[var(--fs-text-2)]">
                    Timers &amp; Counters
                  </div>
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead>
                      <tr className="border-b border-[var(--fs-border)] text-[var(--fs-text-3)] font-semibold">
                        <th className="px-3 py-1.5">Address</th>
                        <th className="px-3 py-1.5">Type</th>
                        <th className="px-3 py-1.5">Alias</th>
                        <th className="px-3 py-1.5">Out (Q)</th>
                        <th className="px-3 py-1.5">Current</th>
                        <th className="px-3 py-1.5">Preset</th>
                        <th className="px-3 py-1.5">Rungs</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--fs-border)]">
                      {report.variableMemory.timers.map((t) => (
                        <tr key={t.address}>
                          <td className="px-3 py-1.5 font-mono font-semibold">{t.address}</td>
                          <td className="px-3 py-1.5 font-mono text-[var(--fs-text-3)]">{t.kind}</td>
                          <td className="px-3 py-1.5 font-mono text-[var(--fs-accent-text)]">
                            {t.alias || '—'}
                          </td>
                          <td
                            className={`px-3 py-1.5 font-mono font-semibold ${
                              t.q ? 'text-[var(--fs-ok-text)]' : 'text-[var(--fs-text-4)]'
                            }`}
                          >
                            {t.q ? '1 (ON)' : '0'}
                          </td>
                          <td className="px-3 py-1.5 font-mono tabular-nums">{t.elapsedMs} ms</td>
                          <td className="px-3 py-1.5 font-mono tabular-nums">{t.presetMs} ms</td>
                          <td className="px-3 py-1.5 font-mono text-[var(--fs-text-3)]">
                            {t.rungNumbers.length ? t.rungNumbers.map((n) => `R${n}`).join(', ') : '—'}
                          </td>
                        </tr>
                      ))}
                      {report.variableMemory.counters.map((c) => (
                        <tr key={c.address}>
                          <td className="px-3 py-1.5 font-mono font-semibold">{c.address}</td>
                          <td className="px-3 py-1.5 font-mono text-[var(--fs-text-3)]">CTU</td>
                          <td className="px-3 py-1.5 font-mono text-[var(--fs-accent-text)]">
                            {c.alias || '—'}
                          </td>
                          <td
                            className={`px-3 py-1.5 font-mono font-semibold ${
                              c.q ? 'text-[var(--fs-ok-text)]' : 'text-[var(--fs-text-4)]'
                            }`}
                          >
                            {c.q ? '1 (ON)' : '0'}
                          </td>
                          <td className="px-3 py-1.5 font-mono tabular-nums">{c.count}</td>
                          <td className="px-3 py-1.5 font-mono tabular-nums">{c.preset}</td>
                          <td className="px-3 py-1.5 font-mono text-[var(--fs-text-3)]">
                            {c.rungNumbers.length ? c.rungNumbers.map((n) => `R${n}`).join(', ') : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeTab === 'program' && (
            <div className="space-y-3">
              <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] overflow-hidden">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead>
                    <tr className="bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] text-[var(--fs-text-3)] font-semibold">
                      <th className="px-3 py-2">Rung</th>
                      <th className="px-3 py-2">Comment</th>
                      <th className="px-3 py-2">State</th>
                      <th className="px-3 py-2">Compiled IEC Logic</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--fs-border)]">
                    {report.rungs.map((r) => (
                      <tr key={r.rungId}>
                        <td className="px-3 py-1.5 font-mono font-semibold">R{r.rungNumber}</td>
                        <td className="px-3 py-1.5 text-[var(--fs-text-2)]">{r.comment}</td>
                        <td
                          className={`px-3 py-1.5 font-mono font-semibold ${
                            r.energized ? 'text-[var(--fs-ok-text)]' : 'text-[var(--fs-text-4)]'
                          }`}
                        >
                          {r.energized ? 'ACTIVE' : 'IDLE'}
                        </td>
                        <td className="px-3 py-1.5 font-mono text-[var(--fs-text-1)]">
                          {r.compiledLogic}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] p-3">
                <div className="text-[11px] font-semibold text-[var(--fs-text-2)] mb-1.5">
                  Compiled Scan Instructions
                </div>
                <pre className="text-[11px] font-mono text-[var(--fs-text-2)] whitespace-pre-wrap leading-relaxed">
                  {ps.compiledStText}
                </pre>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-4 py-3 border-t border-[var(--fs-border)] bg-[var(--fs-surface-alt)] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="text-[11px] text-[var(--fs-text-3)] flex items-center gap-1.5 min-w-0">
            {lastExportedMsg ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-[var(--fs-ok-text)] shrink-0" />
                <span className="truncate text-[var(--fs-ok-text)] font-medium">
                  {lastExportedMsg}
                </span>
              </>
            ) : (
              <span>Includes complete program state, tag cross-reference, and variable memory.</span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded border border-[var(--fs-border)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-xs font-medium text-[var(--fs-text-2)] cursor-pointer transition-colors"
            >
              Close
            </button>
            <button
              type="button"
              data-testid="plc-export-csv-btn"
              onClick={handleExportCsv}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded border border-[var(--fs-border)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-xs font-semibold text-[var(--fs-text-1)] cursor-pointer transition-colors"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[var(--fs-ok-text)]" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              data-testid="plc-export-pdf-btn"
              onClick={handleExportPdf}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] text-xs font-semibold text-white shadow-xs cursor-pointer transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export PDF</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
