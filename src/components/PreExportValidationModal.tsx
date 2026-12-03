import React, { useEffect } from 'react';
import {
  AlertTriangle,
  Crosshair,
  Download,
  Unplug,
  X,
} from 'lucide-react';
import type { PreExportValidationReport } from '../utils/exportValidation';

export interface PreExportValidationModalProps {
  open: boolean;
  report: PreExportValidationReport | null;
  busy?: boolean;
  onCancel: () => void;
  onExportAnyway: () => void | Promise<void>;
  onInspectComponent?: (compId: string) => void;
  onInspectCad?: (cadId: string) => void;
}

export const PreExportValidationModal: React.FC<PreExportValidationModalProps> = ({
  open,
  report,
  busy = false,
  onCancel,
  onExportAnyway,
  onInspectComponent,
  onInspectCad,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onCancel]);

  if (!open || !report) return null;

  return (
    <div
      data-testid="pre-export-validation-modal"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="pre-export-validation-title"
      aria-describedby="pre-export-validation-desc"
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/65 backdrop-blur-xs p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) {
          onCancel();
        }
      }}
    >
      <div className="w-full max-w-lg rounded-xl border border-amber-500/45 bg-[var(--fs-surface,#161b22)] text-[var(--fs-text-1,#f1f5f9)] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-4 py-3.5 border-b border-[var(--fs-border,#2b3340)] bg-amber-500/10">
          <div className="flex items-start gap-2.5">
            <div className="mt-0.5 p-1.5 rounded-lg bg-amber-500/20 border border-amber-500/40 text-amber-400 shrink-0">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="pre-export-validation-title"
                  className="text-sm font-bold tracking-tight text-[var(--fs-text-1,#f8fafc)]"
                >
                  Disconnected Components Detected
                </h2>
                <span className="px-1.5 py-0.5 rounded bg-[var(--fs-elevated,#1f2630)] border border-[var(--fs-border-strong,#334155)] font-mono text-[10px] font-semibold text-amber-300">
                  {report.targetLabel}
                </span>
              </div>
              <p
                id="pre-export-validation-desc"
                className="mt-1 text-xs text-[var(--fs-text-2,#cbd5e1)]"
              >
                {report.summary} Exporting now may produce an incomplete model or non-functional circuit file.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label="Close export warning"
            className="p-1 rounded text-[var(--fs-text-3,#94a3b8)] hover:text-[var(--fs-text-1,#f8fafc)] hover:bg-[var(--fs-elevated,#1f2630)] disabled:opacity-50 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Metrics Strip */}
        <div className="grid grid-cols-3 gap-2 px-4 py-2.5 bg-[var(--fs-bg,#0f141a)] border-b border-[var(--fs-border,#2b3340)] text-[11px]">
          <div className="px-2.5 py-1.5 rounded border border-[var(--fs-border,#2b3340)] bg-[var(--fs-surface,#161b22)]">
            <div className="text-[10px] uppercase tracking-wider text-[var(--fs-text-3,#94a3b8)]">
              Unwired Parts
            </div>
            <div className="font-mono font-bold text-amber-400 text-xs mt-0.5">
              {report.unwiredCount}
            </div>
          </div>
          <div className="px-2.5 py-1.5 rounded border border-[var(--fs-border,#2b3340)] bg-[var(--fs-surface,#161b22)]">
            <div className="text-[10px] uppercase tracking-wider text-[var(--fs-text-3,#94a3b8)]">
              Isolated Groups
            </div>
            <div className="font-mono font-bold text-amber-400 text-xs mt-0.5">
              {report.clusterCount > 1 ? report.clusterCount : 0}
            </div>
          </div>
          <div className="px-2.5 py-1.5 rounded border border-[var(--fs-border,#2b3340)] bg-[var(--fs-surface,#161b22)]">
            <div className="text-[10px] uppercase tracking-wider text-[var(--fs-text-3,#94a3b8)]">
              3D / Broken
            </div>
            <div className="font-mono font-bold text-rose-400 text-xs mt-0.5">
              {report.brokenConnectionCount + (report.disjoint3dPartCount > 1 ? report.disjoint3dPartCount : 0)}
            </div>
          </div>
        </div>

        {/* Issue List */}
        <div
          data-testid="pre-export-issues-list"
          className="max-h-60 overflow-y-auto px-4 py-3 space-y-2"
        >
          {report.issues.map((issue) => (
            <div
              key={issue.id}
              data-testid={`pre-export-issue-${issue.kind}`}
              className={`flex items-start justify-between gap-2.5 rounded-lg border px-3 py-2 text-xs ${
                issue.severity === 'error'
                  ? 'border-rose-500/40 bg-rose-500/10'
                  : 'border-amber-500/35 bg-amber-500/8'
              }`}
            >
              <div className="flex items-start gap-2 min-w-0">
                <Unplug
                  className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${
                    issue.severity === 'error' ? 'text-rose-400' : 'text-amber-400'
                  }`}
                />
                <div className="min-w-0">
                  <div className="font-semibold text-[var(--fs-text-1,#f8fafc)] truncate">
                    {issue.title}
                  </div>
                  <div className="text-[11px] text-[var(--fs-text-2,#cbd5e1)] mt-0.5 leading-snug">
                    {issue.detail}
                  </div>
                </div>
              </div>

              {issue.componentId && onInspectComponent && (
                <button
                  type="button"
                  onClick={() => {
                    onCancel();
                    onInspectComponent(issue.componentId!);
                  }}
                  title="Select this component to wire it"
                  className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--fs-border-strong,#334155)] bg-[var(--fs-elevated,#1f2630)] hover:bg-[var(--fs-elevated-hover,#2a3342)] text-[10px] font-semibold text-sky-300 cursor-pointer"
                >
                  <Crosshair className="w-3 h-3" />
                  <span>Select</span>
                </button>
              )}
              {!issue.componentId && issue.cadId && onInspectCad && (
                <button
                  type="button"
                  onClick={() => {
                    onCancel();
                    onInspectCad(issue.cadId!);
                  }}
                  title="Select this 3D CAD model"
                  className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--fs-border-strong,#334155)] bg-[var(--fs-elevated,#1f2630)] hover:bg-[var(--fs-elevated-hover,#2a3342)] text-[10px] font-semibold text-sky-300 cursor-pointer"
                >
                  <Crosshair className="w-3 h-3" />
                  <span>Select</span>
                </button>
              )}
            </div>
          ))}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2 px-4 py-3 border-t border-[var(--fs-border,#2b3340)] bg-[var(--fs-bg,#0f141a)]">
          <button
            type="button"
            data-testid="pre-export-cancel-btn"
            disabled={busy}
            onClick={onCancel}
            className="px-3 py-1.5 rounded-md border border-[var(--fs-border-strong,#334155)] bg-[var(--fs-elevated,#1f2630)] hover:bg-[var(--fs-elevated-hover,#2a3342)] text-xs font-semibold text-[var(--fs-text-1,#f8fafc)] disabled:opacity-50 cursor-pointer"
          >
            Cancel &amp; Fix
          </button>
          <button
            type="button"
            data-testid="pre-export-proceed-btn"
            disabled={busy}
            onClick={() => void onExportAnyway()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold shadow-sm disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{busy ? 'Generating...' : 'Export Anyway'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
