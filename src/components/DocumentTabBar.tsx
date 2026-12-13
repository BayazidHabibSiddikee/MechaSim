import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Cpu, Download, FileCode2, Plus, Save, X } from 'lucide-react';
import { FluidSimProject } from '../core/filesystem/types';

interface DocumentTabBarProps {
  mode?: 'circuit' | 'plc';
  project: FluidSimProject;
  dirtyTabIds: Set<string>;
  dirtyPlcTabIds?: Set<string>;
  onSelectTab: (nodeId: string) => void;
  onCloseTab: (nodeId: string) => void;
  onNewCircuitTab: () => void;
  onSelectPlcTab?: (nodeId: string) => void;
  onClosePlcTab?: (nodeId: string) => void;
  onNewPlcTab?: () => void;
  onSavePlcTab?: (fileName?: string) => void;
  onDownloadPlcFile?: () => void;
}

/**
 * Multi-document tab bar:
 * - In 'circuit' mode (2D / 3D / Split): shows open .ct circuit documents.
 * - In 'plc' mode: hides .ct circuit filenames and shows open PLC documents
 *   clearly labeled as Blank or Saved, with inline Save to PLC Programs/ and New Blank PLC controls.
 */
export const DocumentTabBar: React.FC<DocumentTabBarProps> = ({
  mode = 'circuit',
  project,
  dirtyTabIds,
  dirtyPlcTabIds,
  onSelectTab,
  onCloseTab,
  onNewCircuitTab,
  onSelectPlcTab,
  onClosePlcTab,
  onNewPlcTab,
  onSavePlcTab,
  onDownloadPlcFile,
}) => {
  const [namingSave, setNamingSave] = useState(false);
  const [saveNameDraft, setSaveNameDraft] = useState('');
  const circuitTabsViewportRef = useRef<HTMLDivElement>(null);
  const [tabOverflow, setTabOverflow] = useState({ left: false, right: false });
  const openNodes = project.openTabIds
    .map((id) => project.nodes[id])
    .filter((n): n is NonNullable<typeof n> => Boolean(n && n.kind === 'circuit'));

  const updateTabOverflow = useCallback(() => {
    const viewport = circuitTabsViewportRef.current;
    if (!viewport) return;
    const maxScrollLeft = Math.max(0, viewport.scrollWidth - viewport.clientWidth);
    const nextOverflow = {
      left: viewport.scrollLeft > 1,
      right: maxScrollLeft - viewport.scrollLeft > 1,
    };
    setTabOverflow((current) =>
      current.left === nextOverflow.left && current.right === nextOverflow.right
        ? current
        : nextOverflow
    );
  }, []);

  useLayoutEffect(() => {
    const viewport = circuitTabsViewportRef.current;
    if (!viewport) return;

    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(updateTabOverflow);
    observer?.observe(viewport);
    if (viewport.firstElementChild) observer?.observe(viewport.firstElementChild);
    viewport.addEventListener('scroll', updateTabOverflow, { passive: true });
    updateTabOverflow();

    return () => {
      observer?.disconnect();
      viewport.removeEventListener('scroll', updateTabOverflow);
    };
  }, [mode, openNodes.length, updateTabOverflow]);

  useLayoutEffect(() => {
    const viewport = circuitTabsViewportRef.current;
    const activeTab = viewport?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    activeTab?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    updateTabOverflow();
  }, [mode, project.activeTabId, updateTabOverflow]);

  const scrollCircuitTabs = (direction: -1 | 1) => {
    const viewport = circuitTabsViewportRef.current;
    if (!viewport) return;
    viewport.scrollBy?.({
      left: direction * Math.max(180, viewport.clientWidth * 0.7),
      behavior: 'smooth',
    });
  };

  if (mode === 'plc') {
    const openPlcNodes = (project.openPlcTabIds ?? [])
      .map((id) => project.nodes[id])
      .filter((n): n is NonNullable<typeof n> => Boolean(n && n.kind === 'plc'));
    const activePlcNode =
      (project.activePlcTabId ? project.nodes[project.activePlcTabId] : undefined) ?? openPlcNodes[0];
    const activePlcDirty = activePlcNode ? Boolean(dirtyPlcTabIds?.has(activePlcNode.id)) : false;

    const handleTriggerSave = () => {
      if (!onSavePlcTab) return;
      if (!activePlcNode || !activePlcNode.plcSaved) {
        const defaultName = activePlcNode?.plcProgram?.name
          ? `${activePlcNode.plcProgram.name.replace(/[^a-zA-Z0-9_-]+/g, '_')}.plc`
          : 'plc_program.plc';
        setSaveNameDraft(defaultName);
        setNamingSave(true);
      } else {
        onSavePlcTab();
      }
    };

    const commitSaveAs = (e: React.FormEvent) => {
      e.preventDefault();
      if (!onSavePlcTab) return;
      const trimmed = saveNameDraft.trim() || 'plc_program.plc';
      onSavePlcTab(trimmed);
      setNamingSave(false);
    };

    return (
      <div
        data-testid="plc-document-tab-bar"
        className="h-8 shrink-0 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex items-center justify-between gap-2 overflow-x-auto select-none"
      >
        <div role="tablist" aria-label="Open PLC documents" className="flex items-center h-full min-w-0">
          {openPlcNodes.length === 0 ? (
            <div className="flex items-center gap-2 px-3 h-full text-xs text-[var(--fs-text-2)] bg-[var(--fs-surface)] border-r border-[var(--fs-border)] border-t-2 border-t-[var(--fs-accent)]">
              <Cpu className="w-3.5 h-3.5 text-[var(--fs-accent-text)] shrink-0" />
              <span className="font-medium">Blank PLC</span>
              <span className="text-[10px] font-mono text-[var(--fs-text-4)]">Blank</span>
            </div>
          ) : (
            openPlcNodes.map((node) => {
              const active = project.activePlcTabId === node.id;
              const dirty = Boolean(dirtyPlcTabIds?.has(node.id));
              const isSaved = Boolean(node.plcSaved);
              const label = isSaved ? node.name : 'Blank PLC';
              const statusText = !isSaved ? 'Blank' : dirty ? 'Modified' : 'Saved';
              return (
                <div
                  key={node.id}
                  role="tab"
                  aria-selected={active}
                  onClick={() => onSelectPlcTab?.(node.id)}
                  title={`${label} (${statusText})`}
                  style={active ? { borderTopColor: 'var(--fs-accent)' } : undefined}
                  className={`group flex items-center gap-1.5 h-full px-3 border-r border-[var(--fs-border)] text-xs cursor-pointer transition-colors shrink-0 max-w-[240px] ${
                    active
                      ? 'bg-[var(--fs-surface)] text-[var(--fs-text-1)] font-medium border-t-2'
                      : 'text-[var(--fs-text-3)] hover:bg-[var(--fs-elevated)] hover:text-[var(--fs-text-1)] border-t-2 border-t-transparent'
                  }`}
                >
                  <Cpu
                    className="w-3.5 h-3.5 shrink-0"
                    style={{ color: active ? 'var(--fs-accent-text)' : 'var(--fs-text-4)' }}
                  />
                  <span className="truncate font-mono text-[11px]">{label}</span>
                  <span
                    className={`shrink-0 text-[10px] font-mono ${
                      !isSaved
                        ? 'text-[var(--fs-warn-text)]'
                        : dirty
                          ? 'text-[var(--fs-warn-text)]'
                          : 'text-[var(--fs-ok-text)]'
                    }`}
                  >
                    {statusText}
                  </span>
                  {openPlcNodes.length > 1 && onClosePlcTab && (
                    <button
                      type="button"
                      title="Close PLC document"
                      onClick={(e) => {
                        e.stopPropagation();
                        onClosePlcTab(node.id);
                      }}
                      className="ml-0.5 p-0.5 rounded text-[var(--fs-text-4)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated-hover)] opacity-70 group-hover:opacity-100 cursor-pointer shrink-0"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })
          )}

          {onNewPlcTab && (
            <button
              type="button"
              data-testid="new-blank-plc-tab-btn"
              onClick={onNewPlcTab}
              title="New Blank PLC document"
              className="flex items-center gap-1 h-full px-2.5 text-[11px] text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] transition-colors shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Blank</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 pr-2 shrink-0">
          {namingSave ? (
            <form onSubmit={commitSaveAs} className="flex items-center gap-1">
              <input
                autoFocus
                type="text"
                value={saveNameDraft}
                onChange={(e) => setSaveNameDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setNamingSave(false);
                }}
                placeholder="program.plc"
                className="w-36 h-6 px-2 text-[11px] font-mono bg-[var(--fs-input)] border border-[var(--fs-accent)] rounded text-[var(--fs-text-1)] focus:outline-none"
              />
              <button
                type="submit"
                className="h-6 px-2 text-[11px] font-medium bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] text-white rounded cursor-pointer"
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => setNamingSave(false)}
                aria-label="Cancel save PLC"
                className="p-1 text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] rounded cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </form>
          ) : (
            <>
              {onSavePlcTab && (
                <button
                  type="button"
                  data-testid="save-plc-doc-btn"
                  onClick={handleTriggerSave}
                  className={`flex items-center gap-1 h-6 px-2.5 text-[11px] font-medium rounded border transition-colors cursor-pointer ${
                    !activePlcNode?.plcSaved || activePlcDirty
                      ? 'bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] text-white border-transparent'
                      : 'bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-2)] border-[var(--fs-border)]'
                  }`}
                >
                  <Save className="w-3 h-3" />
                  <span>{activePlcNode?.plcSaved ? 'Save PLC' : 'Save as .plc'}</span>
                </button>
              )}
              {onDownloadPlcFile && (
                <button
                  type="button"
                  title="Download .plc file"
                  onClick={onDownloadPlcFile}
                  className="flex items-center gap-1 h-6 px-2 text-[11px] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-2)] border border-[var(--fs-border)] rounded cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                  <span>.plc</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="h-8 shrink-0 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex items-center overflow-hidden select-none">
      <button
        type="button"
        data-testid="scroll-circuit-tabs-left"
        aria-label="Scroll circuit tabs left"
        aria-hidden={!tabOverflow.left}
        tabIndex={tabOverflow.left ? 0 : -1}
        disabled={!tabOverflow.left}
        onClick={() => scrollCircuitTabs(-1)}
        className={`h-full w-7 shrink-0 flex items-center justify-center border-r border-[var(--fs-border)] text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] ${tabOverflow.left ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
      >
        <ChevronLeft className="w-3.5 h-3.5" />
      </button>
      <div
        ref={circuitTabsViewportRef}
        data-testid="circuit-tabs-viewport"
        className="h-full min-w-0 flex-1 overflow-x-auto overflow-y-hidden"
      >
        <div
          role="tablist"
          aria-label="Open circuits"
          className="flex items-center h-full w-max min-w-full"
        >
          {openNodes.map((node) => {
            const active = project.activeTabId === node.id;
            const dirty = dirtyTabIds.has(node.id);
            return (
              <div
                key={node.id}
                role="tab"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                data-node-id={node.id}
                onClick={() => onSelectTab(node.id)}
                onKeyDown={(event) => {
                  const currentIndex = openNodes.findIndex((candidate) => candidate.id === node.id);
                  const targetIndex =
                    event.key === 'ArrowRight'
                      ? (currentIndex + 1) % openNodes.length
                      : event.key === 'ArrowLeft'
                        ? (currentIndex - 1 + openNodes.length) % openNodes.length
                        : event.key === 'Home'
                          ? 0
                          : event.key === 'End'
                            ? openNodes.length - 1
                            : -1;
                  if (targetIndex >= 0) {
                    event.preventDefault();
                    const targetNodeId = openNodes[targetIndex].id;
                    onSelectTab(targetNodeId);
                    window.requestAnimationFrame(() => {
                      const tabs = circuitTabsViewportRef.current?.querySelectorAll<HTMLElement>(
                        '[role="tab"]'
                      );
                      [...(tabs ?? [])]
                        .find((tab) => tab.dataset.nodeId === targetNodeId)
                        ?.focus();
                    });
                  }
                }}
                title={dirty ? `${node.name} (unsaved changes)` : node.name}
                style={active ? { borderTopColor: 'var(--fs-accent)' } : undefined}
                className={`group flex items-center gap-1.5 h-full px-3 border-r border-[var(--fs-border)] text-xs cursor-pointer transition-colors shrink-0 max-w-[210px] ${
                  active
                    ? 'bg-[var(--fs-surface)] text-[var(--fs-text-1)] font-medium border-t-2'
                    : 'text-[var(--fs-text-3)] hover:bg-[var(--fs-elevated)] hover:text-[var(--fs-text-1)] border-t-2 border-t-transparent'
                }`}
              >
                <FileCode2
                  className="w-3.5 h-3.5 shrink-0"
                  style={{ color: active ? 'var(--fs-accent-text)' : 'var(--fs-text-4)' }}
                />
                <span className="truncate font-mono text-[11px]">{node.name}</span>
                {dirty && (
                  <span
                    aria-label="Unsaved changes"
                    className="shrink-0 font-mono text-[11px]"
                    style={{ color: 'var(--fs-warn-text)' }}
                  >
                    *
                  </span>
                )}
                {openNodes.length > 1 && (
                  <button
                    type="button"
                    title="Close circuit tab"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCloseTab(node.id);
                    }}
                    className="ml-1 p-0.5 rounded text-[var(--fs-text-4)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated-hover)] opacity-70 group-hover:opacity-100 cursor-pointer shrink-0"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}

          <button
            type="button"
            onClick={onNewCircuitTab}
            title="New MechaSim circuit tab"
            className="flex items-center justify-center h-full px-2.5 text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] transition-colors shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
      <button
        type="button"
        data-testid="scroll-circuit-tabs-right"
        aria-label="Scroll circuit tabs right"
        aria-hidden={!tabOverflow.right}
        tabIndex={tabOverflow.right ? 0 : -1}
        disabled={!tabOverflow.right}
        onClick={() => scrollCircuitTabs(1)}
        className={`h-full w-7 shrink-0 flex items-center justify-center border-l border-[var(--fs-border)] text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] ${tabOverflow.right ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
      >
        <ChevronRight className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
