import React, { useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileBox,
  FileCode2,
  FilePlus2,
  FileSpreadsheet,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  History,
  Pencil,
  Redo2,
  RotateCcw,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import { FluidSimProject, FsNode } from '../core/filesystem/types';
import {
  DEFAULT_FOLDER_IDS,
  FsChildSortOrder,
  MAX_RECENT_CIRCUITS,
  getChildNodes,
  getRecentCircuitNodes,
} from '../core/filesystem/projectStore';
import { CAD_ACCEPT_STRING } from '../core/cad/types';
import {
  CircuitComponent,
  CircuitConnection,
  SimulationSnapshot,
} from '../types/circuit';
import { HistoryTimelineEntry } from '../hooks/useHistoryManager';
import {
  computeProjectStatistics,
  formatPowerWatts,
  formatWireLengthMeters,
} from '../utils/projectStats';

export function formatHistoryTime(isoOrMs: string | number): string {
  const date = typeof isoOrMs === 'number' ? new Date(isoOrMs) : new Date(isoOrMs);
  if (Number.isNaN(date.getTime())) return '00:00:00';
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export function formatCircuitTimestamp(iso?: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso);
  const yyyy = date.getFullYear();
  const mo = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mo}-${dd} ${hh}:${mm}`;
}

interface ProjectExplorerPanelProps {
  project: FluidSimProject;
  dirtyTabIds: Set<string>;
  selectedCadId: string | null;
  filePickerAccept?: string;
  activeComponents?: CircuitComponent[];
  activeConnections?: CircuitConnection[];
  simSnapshot?: SimulationSnapshot | null;
  simRunning?: boolean;
  historyEntries?: HistoryTimelineEntry[];
  historyIndex?: number;
  canUndo?: boolean;
  canRedo?: boolean;
  onJumpToHistory?: (index: number) => void;
  onUndo?: () => void;
  onRedo?: () => void;
  onClearHistory?: () => void;
  onOpenCircuit: (nodeId: string) => void;
  onSelectCad: (cadId: string) => void;
  onToggleCadVisibility: (cadId: string) => void;
  onCreateCircuit: (fileName: string, parentId: string | null) => void;
  onCreateFolder: (name: string, parentId: string | null) => void;
  onRenameNode: (nodeId: string, newName: string) => void;
  onDuplicateNode: (nodeId: string) => void;
  onDeleteNode: (nodeId: string) => void;
  onOpenCadModal: () => void;
  onImportFiles: (files: FileList | File[], targetFolderId?: string | null) => void;
  onExportPrj: () => void;
  onDownloadCircuit?: (nodeId: string) => void;
  onDownloadCad?: (nodeId: string) => void;
  onRenameProject: (name: string) => void;
  onResetWorkspace: () => void;
  onClearRecentFiles?: () => void;
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function cadOriginShort(ext?: string): string {
  const e = (ext ?? '').toLowerCase();
  if (e === '.fcstd') return 'FreeCAD';
  if (e === '.f3d' || e === '.f3z') return 'Fusion 360';
  if (e === '.sldprt' || e === '.sldasm' || e === '.slddrw') return 'SolidWorks';
  if (e === '.step' || e === '.stp') return 'STEP';
  if (e === '.iges' || e === '.igs') return 'IGES';
  if (e === '.stl') return 'STL';
  if (e === '.obj') return 'OBJ';
  if (e === '.glb' || e === '.gltf') return 'glTF';
  if (e === '.3mf') return '3MF';
  if (e === '.dxf') return 'DXF';
  return 'CAD';
}

export const ProjectExplorerPanel: React.FC<ProjectExplorerPanelProps> = ({
  project,
  dirtyTabIds,
  selectedCadId,
  filePickerAccept,
  activeComponents,
  activeConnections,
  simSnapshot,
  simRunning,
  historyEntries,
  historyIndex,
  canUndo = false,
  canRedo = false,
  onJumpToHistory,
  onUndo,
  onRedo,
  onClearHistory,
  onOpenCircuit,
  onSelectCad,
  onToggleCadVisibility,
  onCreateCircuit,
  onCreateFolder,
  onRenameNode,
  onDuplicateNode,
  onDeleteNode,
  onOpenCadModal,
  onImportFiles,
  onExportPrj,
  onDownloadCircuit,
  onDownloadCad,
  onRenameProject,
  onResetWorkspace,
  onClearRecentFiles,
}) => {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({
    [DEFAULT_FOLDER_IDS.circuits]: true,
    [DEFAULT_FOLDER_IDS.cad]: true,
    [DEFAULT_FOLDER_IDS.exports]: true,
  });
  const [recentExpanded, setRecentExpanded] = useState(true);
  const [sortBy, setSortBy] = useState<FsChildSortOrder>('name');
  const [creatingMode, setCreatingMode] = useState<'circuit' | 'folder' | null>(null);
  const [creatingParentId, setCreatingParentId] = useState<string | null>(DEFAULT_FOLDER_IDS.circuits);
  const [draftName, setDraftName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [editingPrjName, setEditingPrjName] = useState(false);
  const [prjNameDraft, setPrjNameDraft] = useState(project.name);
  const [dragOver, setDragOver] = useState(false);

  const filePickerRef = useRef<HTMLInputElement | null>(null);
  const dirPickerRef = useRef<HTMLInputElement | null>(null);

  const recentCircuits = useMemo(
    () => getRecentCircuitNodes(project, MAX_RECENT_CIRCUITS),
    [project]
  );

  const stats = useMemo(
    () =>
      computeProjectStatistics({
        project,
        activeComponents,
        activeConnections,
        simSnapshot: simRunning ? simSnapshot : null,
      }),
    [project, activeComponents, activeConnections, simSnapshot, simRunning]
  );

  const resolvedHistoryEntries = useMemo<HistoryTimelineEntry[]>(() => {
    if (historyEntries && historyEntries.length > 0) return historyEntries;
    const activeCompCount = activeComponents?.length ?? stats.activeComponents;
    const activeConnCount = activeConnections?.length ?? stats.activeConnections;
    return [
      {
        id: 'hist_init',
        index: 0,
        action: 'initial',
        label: 'Initial circuit state',
        timestamp: new Date().toISOString(),
        compCount: activeCompCount,
        connCount: activeConnCount,
        componentCount: activeCompCount,
        connectionCount: activeConnCount,
        isCurrent: true,
        isPast: false,
        isFuture: false,
      },
    ];
  }, [historyEntries, activeComponents, activeConnections, stats.activeComponents, stats.activeConnections]);

  const currentHistoryIdx =
    historyIndex !== undefined
      ? historyIndex
      : Math.max(
          0,
          resolvedHistoryEntries.findIndex((e) => e.isCurrent)
        );

  const toggleExpand = (id: string) => {
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleOpenLocalFolder = async () => {
    const win = window as unknown as {
      showDirectoryPicker?: () => Promise<{
        values: () => AsyncIterable<{ kind: string; getFile?: () => Promise<File> }>;
      }>;
    };
    if (typeof win.showDirectoryPicker === 'function') {
      try {
        const dirHandle = await win.showDirectoryPicker();
        const collected: File[] = [];
        for await (const entry of dirHandle.values()) {
          if (entry.kind === 'file' && entry.getFile) {
            collected.push(await entry.getFile());
          }
        }
        if (collected.length > 0) {
          onImportFiles(collected);
        }
        return;
      } catch {
        // Fallback to standard folder picker (cross-origin iframe or cancelled)
      }
    }
    dirPickerRef.current?.click();
  };

  const commitCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draftName.trim();
    if (!trimmed) {
      setCreatingMode(null);
      return;
    }
    if (creatingMode === 'circuit') {
      onCreateCircuit(trimmed, creatingParentId);
      if (creatingParentId) setExpanded((p) => ({ ...p, [creatingParentId]: true }));
    } else if (creatingMode === 'folder') {
      onCreateFolder(trimmed, null);
    }
    setCreatingMode(null);
    setDraftName('');
  };

  const commitRename = (nodeId: string) => {
    if (renameText.trim()) onRenameNode(nodeId, renameText.trim());
    setRenamingId(null);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onImportFiles(e.dataTransfer.files);
    }
  };

  const renderNode = (node: FsNode, depth: number) => {
    const isFolder = node.kind === 'folder';
    const isOpen = expanded[node.id] ?? true;
    const isActiveCircuit = node.kind === 'circuit' && project.activeTabId === node.id;
    const isActiveCad = node.kind === 'cad' && selectedCadId === node.id;
    const isDirty = dirtyTabIds.has(node.id);
    const children = isFolder ? getChildNodes(project, node.id, sortBy) : [];

    return (
      <div key={node.id}>
        <div
          role="button"
          tabIndex={0}
          style={{ paddingLeft: `${8 + depth * 14}px` }}
          onClick={() => {
            if (isFolder) toggleExpand(node.id);
            else if (node.kind === 'circuit') onOpenCircuit(node.id);
            else if (node.kind === 'cad') onSelectCad(node.id);
          }}
          className={`group flex items-start justify-between gap-1.5 pr-2 py-1.5 rounded text-xs cursor-pointer transition-colors ${
            isActiveCircuit || isActiveCad
              ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)]'
              : 'text-[var(--fs-text-2)] hover:bg-[var(--fs-elevated)] hover:text-[var(--fs-text-1)]'
          }`}
        >
          <div className="flex items-start gap-1.5 min-w-0 flex-1">
            {isFolder ? (
              <div className="flex items-center gap-1 mt-0.5 shrink-0">
                {isOpen ? (
                  <ChevronDown className="w-3.5 h-3.5 text-[var(--fs-text-4)] shrink-0" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-[var(--fs-text-4)] shrink-0" />
                )}
                {isOpen ? (
                  <FolderOpen className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--fs-warn-text)' }} />
                ) : (
                  <Folder className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--fs-warn-text)' }} />
                )}
              </div>
            ) : node.kind === 'circuit' ? (
              <div
                data-testid={`circuit-thumbnail-${node.id}`}
                className="w-10 h-7 rounded border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] overflow-hidden flex items-center justify-center shrink-0 ml-2 mt-0.5"
              >
                {node.thumbnailDataUrl ? (
                  <img
                    data-testid={`circuit-thumbnail-img-${node.id}`}
                    src={node.thumbnailDataUrl}
                    alt={`${node.name} schematic preview`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div
                    data-testid={`circuit-thumbnail-fallback-${node.id}`}
                    className="w-full h-full flex items-center justify-center"
                  >
                    <FileCode2 className="w-3.5 h-3.5" style={{ color: 'var(--fs-accent-text)' }} />
                  </div>
                )}
              </div>
            ) : node.kind === 'cad' ? (
              <FileBox className="w-3.5 h-3.5 shrink-0 ml-3 mt-0.5" style={{ color: 'var(--fs-ok-text)' }} />
            ) : (
              <FileSpreadsheet className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0 ml-3 mt-0.5" />
            )}

            {renamingId === node.id ? (
              <input
                autoFocus
                type="text"
                value={renameText}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => setRenameText(e.target.value)}
                onBlur={() => commitRename(node.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitRename(node.id);
                  else if (e.key === 'Escape') setRenamingId(null);
                }}
                className="flex-1 min-w-0 bg-[var(--fs-input)] border border-[var(--fs-accent)] rounded px-1.5 py-0.5 text-xs text-[var(--fs-text-1)] focus-visible:outline-2 focus-visible:outline-blue-500"
              />
            ) : (
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium leading-tight">
                  {node.name}
                  {isDirty && (
                    <span className="ml-1" style={{ color: 'var(--fs-warn-text)' }}>
                      *
                    </span>
                  )}
                </div>
                {!isFolder && (
                  <div className="text-[10px] text-[var(--fs-text-4)] truncate font-mono tabular-nums">
                    {node.kind === 'cad'
                      ? `${cadOriginShort(node.extension)} · ${node.cadModel?.metadata.triangleCount ?? 0} tris`
                      : node.kind === 'circuit'
                        ? `${node.simMode ?? 'hydraulic'} · ${node.circuitData?.components.length ?? 0} parts`
                        : formatBytes(node.sizeBytes)}
                  </div>
                )}
                {node.kind === 'circuit' && (
                  <div
                    data-testid={`circuit-timestamps-${node.id}`}
                    className="text-[9.5px] text-[var(--fs-text-4)] font-mono tabular-nums leading-tight mt-0.5 space-y-0.5"
                  >
                    <div className="truncate">
                      Created At: {formatCircuitTimestamp(node.createdAt ?? node.updatedAt)}
                    </div>
                    <div className="truncate">
                      Last Modified: {formatCircuitTimestamp(node.updatedAt)}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Hover / Focus actions */}
          {renamingId !== node.id && (
            <div
              role="button"
              tabIndex={0}
              className="flex items-center gap-0.5 shrink-0 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity"
              onClick={(e) => e.stopPropagation()}
            >
              {node.kind === 'cad' && node.cadModel && (
                <button
                  type="button"
                  title={node.cadModel.visible ? 'Hide in 3D view' : 'Show in 3D view'}
                  onClick={() => onToggleCadVisibility(node.id)}
                  className="p-1 rounded text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated-hover)] cursor-pointer"
                >
                  {node.cadModel.visible ? (
                    <Eye className="w-3 h-3" />
                  ) : (
                    <EyeOff className="w-3 h-3 text-[var(--fs-text-4)]" />
                  )}
                </button>
              )}
              {isFolder &&
                node.id !== DEFAULT_FOLDER_IDS.cad &&
                node.id !== DEFAULT_FOLDER_IDS.exports && (
                  <button
                    type="button"
                    title="New .ct circuit in folder"
                    onClick={() => {
                      setCreatingMode('circuit');
                      setCreatingParentId(node.id);
                      setDraftName('new_circuit.ct');
                    }}
                    className="p-1 rounded text-[var(--fs-text-3)] hover:text-[var(--fs-accent-text)] hover:bg-[var(--fs-elevated-hover)] cursor-pointer"
                  >
                    <FilePlus2 className="w-3 h-3" />
                  </button>
                )}
              {node.kind === 'circuit' && onDownloadCircuit && (
                <button
                  type="button"
                  data-testid={`explorer-download-circuit-${node.id}`}
                  title={`Download ${node.name}`}
                  onClick={() => onDownloadCircuit(node.id)}
                  className="p-1 rounded text-[var(--fs-text-3)] hover:text-emerald-400 hover:bg-[var(--fs-elevated-hover)] cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                </button>
              )}
              {node.kind === 'cad' && onDownloadCad && (
                <button
                  type="button"
                  data-testid={`explorer-download-cad-${node.id}`}
                  title={`Download ${node.name} as .glb`}
                  onClick={() => onDownloadCad(node.id)}
                  className="p-1 rounded text-[var(--fs-text-3)] hover:text-emerald-400 hover:bg-[var(--fs-elevated-hover)] cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                </button>
              )}
              <button
                type="button"
                title="Rename"
                onClick={() => {
                  setRenamingId(node.id);
                  setRenameText(node.name);
                }}
                className="p-1 rounded text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated-hover)] cursor-pointer"
              >
                <Pencil className="w-3 h-3" />
              </button>
              {!isFolder && (
                <button
                  type="button"
                  title="Duplicate"
                  onClick={() => onDuplicateNode(node.id)}
                  className="p-1 rounded text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated-hover)] cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                </button>
              )}
              <button
                type="button"
                title="Delete"
                onClick={() => onDeleteNode(node.id)}
                className="p-1 rounded text-[var(--fs-text-3)] hover:text-rose-400 hover:bg-rose-500/15 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>

        {isFolder && isOpen && (
          <div>
            {children.length === 0 ? (
              <div
                style={{ paddingLeft: `${26 + depth * 14}px` }}
                className="py-1 text-[11px] text-[var(--fs-text-4)] italic"
              >
                {node.id === DEFAULT_FOLDER_IDS.cad
                  ? 'No CAD files — click Import CAD'
                  : 'Empty folder'}
              </div>
            ) : (
              children.map((child) => renderNode(child, depth + 1))
            )}
          </div>
        )}
      </div>
    );
  };

  const rootNodes = getChildNodes(project, null, sortBy);

  return (
    <div
      className={`flex-1 flex flex-col min-h-0 select-none transition-colors bg-[var(--fs-surface)] ${
        dragOver ? 'bg-[var(--fs-accent-soft)] ring-1 ring-inset ring-[var(--fs-accent)]' : ''
      }`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDrop}
    >
      {/* Hidden inputs for file & directory import */}
      <input
        ref={filePickerRef}
        type="file"
        multiple
        accept={filePickerAccept ?? `.ct,.prj,.json,.fct,.csv,${CAD_ACCEPT_STRING}`}
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) onImportFiles(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />
      <input
        ref={dirPickerRef}
        type="file"
        multiple
        {...({ webkitdirectory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) onImportFiles(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* Project Header (.prj) */}
      <div className="px-3 py-2.5 border-b border-[var(--fs-border)] space-y-2">
        <div className="flex items-center justify-between gap-2">
          {editingPrjName ? (
            <input
              autoFocus
              type="text"
              value={prjNameDraft}
              onChange={(e) => setPrjNameDraft(e.target.value)}
              onBlur={() => {
                onRenameProject(prjNameDraft);
                setEditingPrjName(false);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  onRenameProject(prjNameDraft);
                  setEditingPrjName(false);
                } else if (e.key === 'Escape') {
                  setPrjNameDraft(project.name);
                  setEditingPrjName(false);
                }
              }}
              className="flex-1 min-w-0 bg-[var(--fs-input)] border border-[var(--fs-accent)] rounded px-1.5 py-0.5 text-xs font-mono text-[var(--fs-text-1)] focus-visible:outline-2 focus-visible:outline-blue-500"
            />
          ) : (
            <button
              type="button"
              onClick={() => {
                setPrjNameDraft(project.name);
                setEditingPrjName(true);
              }}
              title="Click to rename FluidSIM .prj project"
              className="text-left min-w-0 flex-1 group cursor-pointer"
            >
              <div className="text-xs font-semibold text-[var(--fs-text-1)] truncate font-mono group-hover:text-[var(--fs-accent-text)] transition-colors">
                {project.fileName}
              </div>
              <div className="text-[10px] text-[var(--fs-text-4)] tabular-nums">
                {stats.circuitCount} circuits · {stats.cadCount} CAD models
              </div>
            </button>
          )}
          <button
            type="button"
            title="Export complete FluidSIM .prj archive"
            onClick={onExportPrj}
            className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-1)] rounded border border-[var(--fs-border)] shrink-0 cursor-pointer"
          >
            <Download className="w-3 h-3" style={{ color: 'var(--fs-accent-text)' }} />
            <span>.prj</span>
          </button>
        </div>

        {/* Filesystem Action Toolbar */}
        <div className="grid grid-cols-4 gap-1">
          <button
            type="button"
            title="New FluidSIM .ct circuit"
            onClick={() => {
              setCreatingMode('circuit');
              setCreatingParentId(DEFAULT_FOLDER_IDS.circuits);
              setDraftName('circuit_1.ct');
            }}
            className="flex flex-col items-center justify-center py-1.5 px-1 rounded bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] text-[10px] gap-0.5 cursor-pointer"
          >
            <FilePlus2 className="w-3.5 h-3.5" style={{ color: 'var(--fs-accent-text)' }} />
            <span>New .ct</span>
          </button>
          <button
            type="button"
            title="New project folder"
            onClick={() => {
              setCreatingMode('folder');
              setCreatingParentId(null);
              setDraftName('Subsystems');
            }}
            className="flex flex-col items-center justify-center py-1.5 px-1 rounded bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] text-[10px] gap-0.5 cursor-pointer"
          >
            <FolderPlus className="w-3.5 h-3.5" style={{ color: 'var(--fs-warn-text)' }} />
            <span>Folder</span>
          </button>
          <button
            type="button"
            title="Import FreeCAD, Fusion 360, SolidWorks, STEP, STL, OBJ, GLB, DXF"
            onClick={onOpenCadModal}
            className="flex flex-col items-center justify-center py-1.5 px-1 rounded bg-[var(--fs-accent-soft)] hover:bg-[var(--fs-accent)] hover:text-white border border-[var(--fs-accent-border)] text-[var(--fs-accent-text)] text-[10px] gap-0.5 cursor-pointer transition-colors"
          >
            <FileBox className="w-3.5 h-3.5" />
            <span>CAD</span>
          </button>
          <button
            type="button"
            title="Mount local folder of .ct / .prj / CAD files"
            onClick={handleOpenLocalFolder}
            className="flex flex-col items-center justify-center py-1.5 px-1 rounded bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] text-[10px] gap-0.5 cursor-pointer"
          >
            <FolderInput className="w-3.5 h-3.5" style={{ color: 'var(--fs-ok-text)' }} />
            <span>Disk Dir</span>
          </button>
        </div>

        {/* Sort selector */}
        <div className="flex items-center justify-between gap-2 pt-0.5">
          <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--fs-text-4)]">
            Sort Files
          </span>
          <select
            aria-label="Sort project files"
            data-testid="project-explorer-sort"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as FsChildSortOrder)}
            className="bg-[var(--fs-input)] border border-[var(--fs-border)] rounded px-1.5 py-0.5 text-[10px] font-mono text-[var(--fs-text-2)] cursor-pointer"
          >
            <option value="name">Name (A–Z)</option>
            <option value="updatedAt">Last Modified</option>
            <option value="createdAt">Created At</option>
          </select>
        </div>

        {/* Inline create form */}
        {creatingMode && (
          <form onSubmit={commitCreate} className="flex items-center gap-1 pt-1">
            <input
              aria-label="Input"
              autoFocus
              type="text"
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setCreatingMode(null);
                  setDraftName('');
                }
              }}
              placeholder={creatingMode === 'circuit' ? 'circuit.ct' : 'Folder name'}
              className="flex-1 min-w-0 bg-[var(--fs-input)] border border-[var(--fs-accent)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus-visible:outline-2 focus-visible:outline-blue-500"
            />
            <button
              type="submit"
              className="px-2 py-1 text-[11px] font-medium bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] text-white rounded cursor-pointer"
            >
              Add
            </button>
            <button
              type="button"
              title="Cancel"
              aria-label="Cancel creating item"
              onClick={() => {
                setCreatingMode(null);
                setDraftName('');
              }}
              className="p-1 text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] rounded cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </form>
        )}
      </div>

      {/* Scrollable Recent Files, Directory Tree + Summary & History Panels */}
      <div className="flex-1 overflow-y-auto p-1.5 space-y-2">
        {/* Recent Files (last 5 opened circuits) */}
        <div
          data-testid="recent-files-section"
          className="mx-1 p-2 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-1.5 text-[11px]"
        >
          <div className="flex items-center justify-between gap-1.5">
            <button
              type="button"
              data-testid="recent-files-toggle"
              aria-expanded={recentExpanded}
              onClick={() => setRecentExpanded((v) => !v)}
              className="flex items-center gap-1.5 min-w-0 font-semibold text-[var(--fs-text-1)] hover:text-[var(--fs-accent-text)] transition-colors cursor-pointer"
            >
              {recentExpanded ? (
                <ChevronDown className="w-3.5 h-3.5 text-[var(--fs-text-4)] shrink-0" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[var(--fs-text-4)] shrink-0" />
              )}
              <Clock className="w-3.5 h-3.5 text-[var(--fs-accent-text)] shrink-0" />
              <span className="truncate">Recent Files</span>
              <span className="text-[10px] font-mono tabular-nums px-1 rounded bg-[var(--fs-elevated)] text-[var(--fs-text-3)] shrink-0">
                {recentCircuits.length}/{MAX_RECENT_CIRCUITS}
              </span>
            </button>
            {onClearRecentFiles && recentCircuits.length > 0 && (
              <button
                type="button"
                data-testid="clear-recent-files-btn"
                title="Clear recent files history"
                onClick={onClearRecentFiles}
                className="text-[10px] text-[var(--fs-text-4)] hover:text-[var(--fs-text-1)] px-1 py-0.5 rounded hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer shrink-0"
              >
                Clear
              </button>
            )}
          </div>

          {recentExpanded && (
            recentCircuits.length === 0 ? (
              <div className="text-[10.5px] text-[var(--fs-text-4)] italic px-1 py-0.5">
                No recent circuits opened yet.
              </div>
            ) : (
              <div className="space-y-1">
                {recentCircuits.map((node) => {
                  const isActive = project.activeTabId === node.id;
                  const isDirty = dirtyTabIds.has(node.id);
                  return (
                    <button
                      key={node.id}
                      type="button"
                      data-testid={`recent-file-${node.id}`}
                      data-recent-circuit-id={node.id}
                      title={`Open ${node.name}`}
                      onClick={() => onOpenCircuit(node.id)}
                      className={`w-full text-left flex items-center gap-2 px-1.5 py-1 rounded border transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)]'
                          : 'bg-[var(--fs-surface)] border-[var(--fs-border)] text-[var(--fs-text-2)] hover:bg-[var(--fs-elevated)] hover:text-[var(--fs-text-1)]'
                      }`}
                    >
                      <span className="w-7 h-5 rounded border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] overflow-hidden flex items-center justify-center shrink-0">
                        {node.thumbnailDataUrl ? (
                          <img
                            src={node.thumbnailDataUrl}
                            alt={`${node.name} preview`}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <FileCode2
                            className="w-3 h-3"
                            style={{ color: 'var(--fs-accent-text)' }}
                          />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium leading-tight">
                          {node.name}
                          {isDirty && (
                            <span className="ml-1" style={{ color: 'var(--fs-warn-text)' }}>
                              *
                            </span>
                          )}
                        </div>
                        <div className="text-[9.5px] text-[var(--fs-text-4)] truncate font-mono tabular-nums">
                          {node.simMode ?? 'hydraulic'} · {node.circuitData?.components.length ?? 0} parts
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )
          )}
        </div>

        <div className="space-y-0.5">{rootNodes.map((node) => renderNode(node, 0))}</div>

        {/* Project Summary Panel */}
        <div
          data-testid="project-summary-panel"
          className="mx-1 p-2.5 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-2 text-[11px]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-[var(--fs-text-1)]">Project Summary</span>
            {stats.power.hasLiveTelemetry && (
              <span className="px-1.5 py-0.5 rounded text-[9.5px] font-mono font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                LIVE
              </span>
            )}
          </div>
          <div className="grid grid-cols-3 gap-1.5 font-mono tabular-nums">
            <div className="p-1.5 rounded bg-[var(--fs-surface)] border border-[var(--fs-border)]">
              <div className="text-[9.5px] text-[var(--fs-text-4)] truncate">Total Components</div>
              <div className="text-xs font-semibold text-[var(--fs-text-1)]">
                {stats.totalComponents}
              </div>
            </div>
            <div className="p-1.5 rounded bg-[var(--fs-surface)] border border-[var(--fs-border)]">
              <div className="text-[9.5px] text-[var(--fs-text-4)] truncate">Est. Power</div>
              <div className="text-xs font-semibold text-[var(--fs-accent-text)]">
                {formatPowerWatts(stats.power.totalPowerW)}
              </div>
            </div>
            <div className="p-1.5 rounded bg-[var(--fs-surface)] border border-[var(--fs-border)]">
              <div className="text-[9.5px] text-[var(--fs-text-4)] truncate">Total Wire Length</div>
              <div className="text-xs font-semibold text-[var(--fs-text-1)]">
                {formatWireLengthMeters(stats.totalWireLengthM)}
              </div>
            </div>
          </div>
          <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-[var(--fs-text-3)]">
            <span>Hyd {stats.domainBreakdown.hydraulic}</span>
            <span>Pneu {stats.domainBreakdown.pneumatic}</span>
            <span>Elec {stats.domainBreakdown.electrical}</span>
            <span>Dig {stats.domainBreakdown.digital}</span>
          </div>
        </div>

        {/* Edit History Panel */}
        <div
          data-testid="project-history-panel"
          className="mx-1 p-2.5 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-2 text-[11px]"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-semibold text-[var(--fs-text-1)]">
              <History className="w-3.5 h-3.5 text-[var(--fs-accent-text)] shrink-0" />
              <span>Edit History</span>
            </div>
            <div className="flex items-center gap-1">
              <span
                data-testid="history-step-counter"
                className="font-mono tabular-nums text-[10px] text-[var(--fs-text-3)] mr-1"
              >
                {currentHistoryIdx + 1}/{resolvedHistoryEntries.length}
              </span>
              <button
                type="button"
                data-testid="history-undo-btn"
                disabled={!canUndo}
                onClick={onUndo}
                title="Undo (Ctrl+Z)"
                className="p-1 rounded bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] disabled:opacity-40 text-[var(--fs-text-2)] cursor-pointer"
              >
                <Undo2 className="w-3 h-3" />
              </button>
              <button
                type="button"
                data-testid="history-redo-btn"
                disabled={!canRedo}
                onClick={onRedo}
                title="Redo (Ctrl+Y)"
                className="p-1 rounded bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] disabled:opacity-40 text-[var(--fs-text-2)] cursor-pointer"
              >
                <Redo2 className="w-3 h-3" />
              </button>
              <button
                type="button"
                data-testid="history-clear-btn"
                onClick={onClearHistory}
                title="Clear undo/redo history"
                className="p-1 rounded bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-3)] hover:text-rose-400 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          </div>

          <div className="max-h-36 overflow-y-auto space-y-1 pr-0.5">
            {resolvedHistoryEntries.map((entry) => {
              const stateAttr = entry.isCurrent ? 'current' : entry.isPast ? 'past' : 'future';
              return (
                <button
                  key={entry.index}
                  type="button"
                  data-testid={`history-entry-${entry.index}`}
                  data-history-state={stateAttr}
                  aria-current={entry.isCurrent ? 'step' : undefined}
                  onClick={() => onJumpToHistory?.(entry.index)}
                  className={`w-full text-left px-2 py-1 rounded border text-[10.5px] flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    entry.isCurrent
                      ? 'border-[var(--fs-accent)] bg-[var(--fs-accent-soft)] text-[var(--fs-text-1)]'
                      : entry.isPast
                        ? 'border-[var(--fs-border)] bg-[var(--fs-surface)] text-[var(--fs-text-2)] hover:bg-[var(--fs-elevated)]'
                        : 'border-dashed border-[var(--fs-border)] bg-[var(--fs-surface)] opacity-65 text-[var(--fs-text-3)] hover:opacity-100'
                  }`}
                >
                  <span className="truncate font-medium">{entry.label}</span>
                  <span className="font-mono tabular-nums text-[9.5px] text-[var(--fs-text-4)] shrink-0">
                    {entry.compCount}C · {entry.connCount}W · {formatHistoryTime(entry.timestamp)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Bottom Drop Hint & Quick Disk Upload */}
      <div className="p-2.5 border-t border-[var(--fs-border)] bg-[var(--fs-surface-alt)] space-y-1.5">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => filePickerRef.current?.click()}
            className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2 text-[11px] font-medium bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-1)] rounded border border-[var(--fs-border)] transition-colors cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" style={{ color: 'var(--fs-accent-text)' }} />
            <span>Open .ct / .prj / CAD</span>
          </button>
          <button
            type="button"
            title="Reset project tree to default FluidSIM workspace"
            onClick={onResetWorkspace}
            className="p-1.5 text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] rounded border border-[var(--fs-border)] cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="text-[10px] text-[var(--fs-text-4)] text-center">
          Drop .ct, .prj, .FCStd, .f3d, .sldprt, .step, .stl here
        </div>
      </div>
    </div>
  );
};
