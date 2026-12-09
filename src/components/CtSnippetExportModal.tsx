import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileCode2,
  FolderPlus,
  X,
} from 'lucide-react';
import {
  CircuitComponent,
  CircuitConnection,
  CircuitData,
  SimMode,
} from '../types/circuit';
import {
  buildCtSnippetFromSelection,
  buildCtSnippetSlug,
} from '../core/filesystem/ctFormat';
import { downloadTextArtifact } from '../utils/graphExport';

export interface CtSnippetExportModalProps {
  open: boolean;
  circuitName: string;
  simMode: SimMode;
  gridSize: number;
  allComponents: CircuitComponent[];
  allConnections: CircuitConnection[];
  selectedCompIds: string[];
  selectedConnIds: string[];
  onClose: () => void;
  onSaveToProjectFiles?: (circuit: CircuitData, fileName: string) => void;
  onStatus?: (msg: string) => void;
}

export const CtSnippetExportModal: React.FC<CtSnippetExportModalProps> = ({
  open,
  circuitName,
  simMode,
  gridSize,
  allComponents,
  allConnections,
  selectedCompIds,
  selectedConnIds,
  onClose,
  onSaveToProjectFiles,
  onStatus,
}) => {
  const defaultSnippetName = useMemo(() => {
    const clean = (circuitName || 'Circuit').trim();
    return `${clean} Snippet`;
  }, [circuitName]);

  const [snippetName, setSnippetName] = useState(defaultSnippetName);
  const [normalizeOrigin, setNormalizeOrigin] = useState(true);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSnippetName(defaultSnippetName);
    setNormalizeOrigin(true);
    setSavedNotice(null);
  }, [open, defaultSnippetName]);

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

  const preview = useMemo(() => {
    if (!open || selectedCompIds.length === 0) return null;
    try {
      return buildCtSnippetFromSelection(
        allComponents,
        allConnections,
        selectedCompIds,
        selectedConnIds,
        {
          name: snippetName.trim() || defaultSnippetName,
          sourceCircuit: circuitName,
          fallbackMode: simMode,
          normalizeOrigin,
          gridSize,
        }
      );
    } catch {
      return null;
    }
  }, [
    open,
    allComponents,
    allConnections,
    selectedCompIds,
    selectedConnIds,
    snippetName,
    defaultSnippetName,
    circuitName,
    simMode,
    normalizeOrigin,
    gridSize,
  ]);

  if (!open) return null;

  const fileName = preview?.suggestedFileName ?? `${buildCtSnippetSlug(snippetName)}.snippet.ct`;

  const handleDownloadSnippet = () => {
    if (!preview) return;
    downloadTextArtifact(preview.ctText, preview.suggestedFileName, 'application/json;charset=utf-8');
    onStatus?.(
      `Exported .ct snippet "${preview.suggestedFileName}" (${preview.componentCount} parts, ${preview.connectionCount} wires)`
    );
    onClose();
  };

  const handleSaveIntoProject = () => {
    if (!preview || !onSaveToProjectFiles) return;
    onSaveToProjectFiles(preview.circuit, preview.suggestedFileName);
    setSavedNotice(`Saved "${preview.suggestedFileName}" to Project Files.`);
  };

  return (
    <div
      data-testid="ct-snippet-export-modal"
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] text-[var(--fs-text-1)] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[var(--fs-accent-soft)] border border-[var(--fs-accent-border)] flex items-center justify-center text-[var(--fs-accent-text)] shrink-0">
              <FileCode2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold truncate">
                Export Selection as .ct Snippet
              </h2>
              <p className="text-xs text-[var(--fs-text-3)] truncate">
                Save selected components &amp; wires as a reusable subcircuit file
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close .ct snippet export dialog"
            className="p-1.5 rounded-md text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 text-xs">
          {!preview ? (
            <div className="rounded-lg border border-[var(--fs-warn-border)] bg-[var(--fs-warn-soft)] p-3 text-[var(--fs-warn-text)] flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Select at least one component on the canvas to export a reusable `.ct` snippet.
              </span>
            </div>
          ) : (
            <>
              <div className="space-y-1.5">
                <label
                  htmlFor="ct-snippet-name-input"
                  className="block text-xs font-medium text-[var(--fs-text-2)]"
                >
                  Snippet Name
                </label>
                <input
                  id="ct-snippet-name-input"
                  data-testid="ct-snippet-name-input"
                  type="text"
                  autoFocus
                  value={snippetName}
                  onChange={(e) => setSnippetName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleDownloadSnippet();
                    }
                  }}
                  placeholder="e.g. Two-Hand Safety Valve Block"
                  className="w-full rounded-lg border border-[var(--fs-border-strong)] bg-[var(--fs-input)] px-3 py-2 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                />
                <div className="text-[11px] font-mono text-[var(--fs-text-3)] truncate">
                  Output file: <span className="text-[var(--fs-text-1)]">{fileName}</span>
                </div>
              </div>

              {/* Selection Summary Card */}
              <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--fs-text-1)]">
                    Included Selection
                  </span>
                  <span className="font-mono text-[11px] text-[var(--fs-text-3)] tabular-nums">
                    {preview.componentCount} {preview.componentCount === 1 ? 'part' : 'parts'}
                    {' · '}
                    {preview.connectionCount} {preview.connectionCount === 1 ? 'wire' : 'wires'}
                    {' · '}
                    {preview.circuit.mode}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-1.5 max-h-36 overflow-y-auto">
                  {preview.circuit.components.slice(0, 10).map((comp) => (
                    <div
                      key={comp.id}
                      className="px-2.5 py-1 rounded border border-[var(--fs-border)] bg-[var(--fs-surface)] text-[11px] truncate"
                    >
                      <span className="font-semibold text-[var(--fs-text-1)]">{comp.name}</span>
                      <span className="text-[var(--fs-text-3)] ml-1.5">
                        {comp.type.replace(/_/g, ' ')}
                      </span>
                    </div>
                  ))}
                  {preview.circuit.components.length > 10 && (
                    <div className="px-2.5 py-1 rounded border border-[var(--fs-border)] bg-[var(--fs-surface)] text-[11px] text-[var(--fs-text-3)] tabular-nums">
                      +{preview.circuit.components.length - 10} more parts
                    </div>
                  )}
                </div>

                {preview.skippedDanglingConnections > 0 && (
                  <div className="text-[11px] text-[var(--fs-warn-text)] flex items-start gap-1.5 pt-1">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>
                      {preview.skippedDanglingConnections} selected{' '}
                      {preview.skippedDanglingConnections === 1 ? 'wire' : 'wires'} connected to
                      unselected external parts were omitted so the snippet stays self-contained.
                    </span>
                  </div>
                )}
              </div>

              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={normalizeOrigin}
                  onChange={(e) => setNormalizeOrigin(e.target.checked)}
                  className="mt-0.5 accent-sky-600"
                />
                <span className="text-[11px] text-[var(--fs-text-2)]">
                  Normalize snippet coordinates near top-left (<span className="font-mono">80, 80</span>) for clean placement in other projects
                </span>
              </label>

              {savedNotice && (
                <div className="rounded-lg border border-[var(--fs-ok-border)] bg-[var(--fs-ok-soft)] p-2.5 text-[11px] text-[var(--fs-ok-text)] flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{savedNotice}</span>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-[var(--fs-surface-alt)] border-t border-[var(--fs-border)] flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-md border border-[var(--fs-border)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-xs font-medium text-[var(--fs-text-2)] cursor-pointer"
          >
            Cancel
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {onSaveToProjectFiles && preview && (
              <button
                type="button"
                data-testid="ct-snippet-save-project-btn"
                onClick={handleSaveIntoProject}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-xs font-semibold text-[var(--fs-text-1)] cursor-pointer whitespace-nowrap"
              >
                <FolderPlus className="w-3.5 h-3.5 text-[var(--fs-accent-text)]" />
                <span>Save to Project Files</span>
              </button>
            )}
            <button
              type="button"
              data-testid="ct-snippet-download-btn"
              disabled={!preview}
              onClick={handleDownloadSnippet}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download .ct Snippet</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
