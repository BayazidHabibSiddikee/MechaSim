import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Cable,
  ChevronDown,
  ChevronRight,
  Copy,
  Cpu,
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
  Layers,
  Maximize2,
  Move,
  Pencil,
  PlusSquare,
  Redo2,
  RotateCcw,
  RotateCw,
  Ruler,
  SlidersHorizontal,
  ToggleLeft,
  Trash2,
  Undo2,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import { FluidSimProject, FsNode } from '../core/filesystem/types';
import {
  DEFAULT_FOLDER_IDS,
  ProjectNodeSortBy,
  getChildNodes,
} from '../core/filesystem/projectStore';
import { CAD_ACCEPT_STRING } from '../core/cad/types';
import {
  CircuitComponent,
  CircuitConnection,
  SimulationSnapshot,
} from '../types/circuit';
import {
  HistoryActionType,
  HistoryTimelineEntry,
} from '../hooks/useHistoryManager';
import {
  computeProjectStatistics,
  formatPowerWatts,
  formatWireLengthMeters,
} from '../utils/projectStats';

interface ProjectExplorerPanelProps {
  project: FluidSimProject;
  dirtyTabIds: Set<string>;
  selectedCadId: string | null;
  activeComponents?: ReadonlyArray<CircuitComponent>;
  activeConnections?: ReadonlyArray<CircuitConnection>;
  simSnapshot?: SimulationSnapshot | null;
  simRunning?: boolean;
  historyEntries?: ReadonlyArray<HistoryTimelineEntry>;
  historyIndex?: number;
  canUndo?: boolean;
  canRedo?: boolean;
  filePickerAccept?: string;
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
  onRenameProject: (name: string) => void;
  onResetWorkspace: () => void;
  onJumpToHistory?: (index: number) => void;
  onUndo?: () => void;
  onRedo?: () => void;
  onClearHistory?: () => void;
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatCircuitTimestamp(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
}

export function formatCircuitTimestampFull(iso?: string): string {
  if (!iso) return 'Unknown';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Unknown';
  return d.toLocaleString();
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

export function formatHistoryTime(ts?: number): string {
  if (!ts || !Number.isFinite(ts) || ts <= 0) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '—';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function renderHistoryActionIcon(action: HistoryActionType) {
  switch (action) {
    case 'initial':
      return <FileCode2 className="w-3 h-3 shrink-0" style={{ color: 'var(--fs-accent-text)' }} />;
    case 'place':
    case 'duplicate':
      return <PlusSquare className="w-3 h-3 shrink-0 text-emerald-500" />;
    case 'move':
      return <Move className="w-3 h-3 shrink-0 text-sky-500" />;
    case 'resize':
    case 'transform':
      return <Maximize2 className="w-3 h-3 shrink-0 text-sky-500" />;
    case 'rotate':
      return <RotateCw className="w-3 h-3 shrink-0 text-amber-500" />;
    case 'wire':
    case 'wire_edit':
      return <Cable className="w-3 h-3 shrink-0 text-amber-500" />;
    case 'delete':
      return <Trash2 className="w-3 h-3 shrink-0 text-rose-500" />;
    case 'group':
    case 'ungroup':
      return <Layers className="w-3 h-3 shrink-0 text-violet-400" />;
    case 'actuate':
      return <ToggleLeft className="w-3 h-3 shrink-0 text-emerald-500" />;
    case 'property':
    case 'edit':
    default:
      return <SlidersHorizontal className="w-3 h-3 shrink-0 text-[var(--fs-text-3)]" />;
  }
}

export const ProjectExplorerPanel: React.FC<ProjectExplorerPanelProps> = ({
  project,
  dirtyTabIds,
  selectedCadId,
  activeComponents,
  activeConnections,
  simSnapshot,
  simRunning = false,
  historyEntries = [],
  historyIndex = 0,
  canUndo = false,
  canRedo = false,
  filePickerAccept,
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
  onRenameProject,
  onResetWorkspace,
  onJumpToHistory,
  onUndo,
  onRedo,
  onClearHistory,
}) => {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({
    [DEFAULT_FOLDER_IDS.circuits]: true,
    [DEFAULT_FOLDER_IDS.cad]: true,
    [DEFAULT_FOLDER_IDS.exports]: true,
  });
  const [historyOpen, setHistoryOpen] = useState(true);
  const [summaryOpen, setSummaryOpen] = useState(true);
  const [sortBy, setSortBy] = useState<ProjectNodeSortBy>('name');
  const [creatingMode, setCreatingMode] = useState<'circuit' | 'folder' | null>(null);
  const [creatingParentId, setCreatingParentId] = useState<string | null>(DEFAULT_FOLDER_IDS.circuits);
  const [draftName, setDraftName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [editingPrjName, setEditingPrjName] = useState(false);
  const [prjNameDraft, setPrjNameDraft] = useState(project.name);
  const [dragOver, setDragOver] = useState(false);
  const [brokenThumbKeys, setBrokenThumbKeys] = useState<Record<string, boolean>>({});

  const stats = useMemo(
    () =>
      computeProjectStatistics({
        project,
        activeComponents,
        activeConnections,
        simSnapshot,
      }),
    [project, activeComponents, activeConnections, simSnapshot]
  );

  const filePickerRef = useRef<HTMLInputElement | null>(null);
  const dirPickerRef = useRef<HTMLInputElement | null>(null);
  const activeHistoryRowRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!historyOpen) return;
    const el = activeHistoryRowRef.current;
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [historyIndex, historyEntries.length, historyOpen]);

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
    const createdIso = node.createdAt || node.updatedAt;

    return (
      <div key={node.id}>
        <div
          style={{ paddingLeft: `${8 + depth * 14}px` }}
          onClick={() => {
            if (isFolder) toggleExpand(node.id);
            else if (node.kind === 'circuit') onOpenCircuit(node.id);
            else if (node.kind === 'cad') onSelectCad(node.id);
          }}
          className={`group pr-2 py-1.5 rounded text-xs cursor-pointer transition-colors ${
            isActiveCircuit || isActiveCad
              ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)]'
              : 'text-[var(--fs-text-2)] hover:bg-[var(--fs-elevated)] hover:text-[var(--fs-text-1)]'
          }`}
        >
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              {isFolder ? (
                <>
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
                </>
              ) : node.kind === 'circuit' ? (
                <FileCode2 className="w-3.5 h-3.5 shrink-0 ml-3" style={{ color: 'var(--fs-accent-text)' }} />
              ) : node.kind === 'cad' ? (
                <FileBox className="w-3.5 h-3.5 shrink-0 ml-3" style={{ color: 'var(--fs-ok-text)' }} />
              ) : (
                <FileSpreadsheet className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0 ml-3" />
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
                  className="flex-1 min-w-0 bg-[var(--fs-input)] border border-[var(--fs-accent)] rounded px-1.5 py-0.5 text-xs text-[var(--fs-text-1)] focus:outline-none"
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
                </div>
              )}
            </div>

            {/* Hover / Focus actions */}
            {renamingId !== node.id && (
              <div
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

          {!isFolder && renamingId !== node.id && (
            node.kind === 'circuit' ? (() => {
              const thumbKey = `${node.id}:${node.thumbnailDataUrl ?? ''}`;
              const hasValidThumb = Boolean(
                node.thumbnailDataUrl &&
                node.thumbnailDataUrl.startsWith('data:image/') &&
                !brokenThumbKeys[thumbKey]
              );
              return (
                <div className="pl-[24px] pr-0.5 mt-1 flex items-center gap-2">
                  <div
                    data-testid={`circuit-thumbnail-${node.id}`}
                    title={
                      hasValidThumb
                        ? `${node.name} schematic preview`
                        : `${node.name} — preview updates on save`
                    }
                    className={`w-[52px] h-[34px] shrink-0 rounded border overflow-hidden flex items-center justify-center ${
                      isActiveCircuit
                        ? 'border-[var(--fs-accent-border)] bg-[#F8FAFC]'
                        : 'border-[var(--fs-border)] bg-[#F8FAFC]'
                    }`}
                  >
                    {hasValidThumb ? (
                      <img
                        src={node.thumbnailDataUrl}
                        alt={`${node.name} schematic preview`}
                        data-testid={`circuit-thumbnail-img-${node.id}`}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setBrokenThumbKeys((prev) => ({
                            ...prev,
                            [thumbKey]: true,
                          }))
                        }
                        className="w-full h-full object-contain block"
                      />
                    ) : (
                      <div
                        data-testid={`circuit-thumbnail-fallback-${node.id}`}
                        className="w-full h-full flex items-center justify-center bg-[var(--fs-surface-alt)] text-[var(--fs-text-4)]"
                      >
                        <FileCode2 className="w-3.5 h-3.5 opacity-60" />
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="text-[10px] text-[var(--fs-text-4)] truncate font-mono tabular-nums">
                      {`${node.simMode ?? 'hydraulic'} · ${node.circuitData?.components.length ?? 0} parts`}
                    </div>

                    <div
                      data-testid={`circuit-timestamps-${node.id}`}
                      className="space-y-0.5 text-[9px] leading-tight text-[var(--fs-text-4)] font-mono tabular-nums"
                    >
                      <div
                        className="flex items-center justify-between gap-1"
                        title={`Created At: ${formatCircuitTimestampFull(createdIso)}`}
                      >
                        <span className="text-[var(--fs-text-3)] shrink-0">Created At:</span>
                        <span className="truncate">{formatCircuitTimestamp(createdIso)}</span>
                      </div>
                      <div
                        className="flex items-center justify-between gap-1"
                        title={`Last Modified: ${formatCircuitTimestampFull(node.updatedAt)}`}
                      >
                        <span className="text-[var(--fs-text-3)] shrink-0">Last Modified:</span>
                        <span className="truncate">{formatCircuitTimestamp(node.updatedAt)}</span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })() : (
              <div className="pl-[32px] pr-0.5 space-y-0.5">
                <div className="text-[10px] text-[var(--fs-text-4)] truncate font-mono tabular-nums">
                  {node.kind === 'cad'
                    ? `${cadOriginShort(node.extension)} · ${node.cadModel?.metadata.triangleCount ?? 0} tris`
                    : formatBytes(node.sizeBytes)}
                </div>
              </div>
            )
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
  const allNodes = Object.values(project.nodes);
  const circuitCount = allNodes.filter((n) => n.kind === 'circuit').length;
  const cadCount = allNodes.filter((n) => n.kind === 'cad').length;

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
              className="flex-1 min-w-0 bg-[var(--fs-input)] border border-[var(--fs-accent)] rounded px-1.5 py-0.5 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none"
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
                {circuitCount} circuits · {cadCount} CAD models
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

        {/* Inline create form */}
        {creatingMode && (
          <form onSubmit={commitCreate} className="flex items-center gap-1 pt-1">
            <input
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
              className="flex-1 min-w-0 bg-[var(--fs-input)] border border-[var(--fs-accent)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none"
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

      {/* Scrollable Explorer Body: Tree + Edit History + Project Summary */}
      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col">
        {/* Work History Sort Strip */}
        <div className="px-3 py-1 border-b border-[var(--fs-border)] bg-[var(--fs-surface-alt)] flex items-center justify-between gap-2 text-[10px] shrink-0">
          <span className="text-[var(--fs-text-4)] font-medium">Sort files</span>
          <div
            role="group"
            aria-label="Sort project files"
            data-testid="project-explorer-sort"
            className="inline-flex items-center gap-0.5 rounded border border-[var(--fs-border)] bg-[var(--fs-surface)] p-0.5"
          >
            {(
              [
                { id: 'name', label: 'Name' },
                { id: 'updatedAt', label: 'Modified' },
                { id: 'createdAt', label: 'Created' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSortBy(opt.id)}
                className={`px-1.5 py-0.5 rounded font-medium cursor-pointer transition-colors ${
                  sortBy === opt.id
                    ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)]'
                    : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Directory Tree */}
        <div className="flex-1 min-h-[110px] overflow-y-auto p-1.5 space-y-0.5">
          {rootNodes.map((node) => renderNode(node, 0))}
        </div>

        {/* Circuit Edit History Panel */}
        <section
          aria-label="Edit History"
          data-testid="project-history-panel"
          className="border-t border-[var(--fs-border)] bg-[var(--fs-surface-alt)] shrink-0"
        >
          <div className="flex items-center justify-between gap-1 pr-2">
            <button
              type="button"
              onClick={() => setHistoryOpen((v) => !v)}
              aria-expanded={historyOpen}
              className="flex-1 px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer min-w-0"
            >
              <span className="flex items-center gap-1.5 min-w-0">
                <History className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--fs-accent-text)' }} />
                <span className="text-[11px] font-semibold tracking-tight text-[var(--fs-text-1)] truncate">
                  Edit History
                </span>
              </span>
              <span className="flex items-center gap-1.5 shrink-0">
                <span
                  data-testid="history-step-counter"
                  className="font-mono tabular-nums text-[10px] text-[var(--fs-text-3)]"
                >
                  {historyEntries.length > 0 ? `${historyIndex + 1}/${historyEntries.length}` : '0/0'}
                </span>
                {historyOpen ? (
                  <ChevronDown className="w-3.5 h-3.5 text-[var(--fs-text-3)]" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-[var(--fs-text-3)]" />
                )}
              </span>
            </button>
            {historyOpen && (
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  data-testid="history-undo-btn"
                  title="Undo previous edit (Ctrl+Z)"
                  aria-label="Undo edit"
                  disabled={!canUndo || !onUndo}
                  onClick={() => onUndo?.()}
                  className="p-1 rounded text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
                >
                  <Undo2 className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  data-testid="history-redo-btn"
                  title="Redo undone edit (Ctrl+Y)"
                  aria-label="Redo edit"
                  disabled={!canRedo || !onRedo}
                  onClick={() => onRedo?.()}
                  className="p-1 rounded text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
                >
                  <Redo2 className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  data-testid="history-clear-btn"
                  title="Clear edit history checkpoints (keeps current circuit)"
                  aria-label="Clear edit history"
                  disabled={historyEntries.length <= 1 || !onClearHistory}
                  onClick={() => onClearHistory?.()}
                  className="p-1 rounded text-[var(--fs-text-3)] hover:text-rose-400 hover:bg-rose-500/10 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            )}
          </div>

          {historyOpen && (
            <div className="px-2 pb-2">
              {historyEntries.length === 0 ? (
                <div className="px-2 py-2 text-[10.5px] text-[var(--fs-text-4)] border border-dashed border-[var(--fs-border)] rounded text-center">
                  No edit history recorded yet.
                </div>
              ) : (
                <div
                  role="list"
                  aria-label="Edit history checkpoints"
                  data-testid="history-timeline-list"
                  className="max-h-40 overflow-y-auto rounded border border-[var(--fs-border)] bg-[var(--fs-surface)] divide-y divide-[var(--fs-border)]"
                >
                  {historyEntries.map((entry) => {
                    const stateKind = entry.isCurrent
                      ? 'current'
                      : entry.isFuture
                        ? 'future'
                        : 'past';
                    return (
                      <button
                        key={`${entry.meta.id}-${entry.index}`}
                        ref={entry.isCurrent ? activeHistoryRowRef : null}
                        type="button"
                        role="listitem"
                        data-testid={`history-entry-${entry.index}`}
                        data-history-state={stateKind}
                        aria-current={entry.isCurrent ? 'step' : undefined}
                        title={
                          entry.meta.detail
                            ? `${entry.meta.label} (${entry.meta.detail}) — Click to restore`
                            : `${entry.meta.label} — Click to restore`
                        }
                        onClick={() => onJumpToHistory?.(entry.index)}
                        className={`w-full px-2 py-1.5 text-left flex items-center justify-between gap-1.5 text-[11px] transition-colors cursor-pointer ${
                          entry.isCurrent
                            ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] font-medium'
                            : entry.isFuture
                              ? 'text-[var(--fs-text-4)] opacity-60 hover:opacity-100 hover:bg-[var(--fs-elevated)]'
                              : 'text-[var(--fs-text-2)] hover:bg-[var(--fs-elevated)] hover:text-[var(--fs-text-1)]'
                        }`}
                      >
                        <span className="flex items-center gap-1.5 min-w-0 flex-1">
                          <span className="font-mono tabular-nums text-[9.5px] text-[var(--fs-text-4)] shrink-0">
                            {String(entry.index + 1).padStart(2, '0')}
                          </span>
                          {renderHistoryActionIcon(entry.meta.action)}
                          <span className="truncate">{entry.meta.label}</span>
                        </span>
                        <span className="flex items-center gap-1.5 shrink-0 font-mono tabular-nums text-[9.5px] text-[var(--fs-text-4)]">
                          <span>{entry.componentCount}p</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatHistoryTime(entry.meta.timestamp)}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Project-Level Summary Statistics Panel */}
        <section
          aria-label="Project Summary"
          data-testid="project-summary-panel"
          className="border-t border-[var(--fs-border)] bg-[var(--fs-surface-alt)] shrink-0"
        >
          <button
            type="button"
            onClick={() => setSummaryOpen((v) => !v)}
            aria-expanded={summaryOpen}
            className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-1.5 min-w-0">
              <BarChart3 className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--fs-accent-text)' }} />
              <span className="text-[11px] font-semibold tracking-tight text-[var(--fs-text-1)] truncate">
                Project Summary
              </span>
            </span>
            <span className="flex items-center gap-1.5 shrink-0">
              <span className="font-mono tabular-nums text-[10px] text-[var(--fs-text-3)]">
                {stats.totalComponents} parts
              </span>
              {summaryOpen ? (
                <ChevronDown className="w-3.5 h-3.5 text-[var(--fs-text-3)]" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[var(--fs-text-3)]" />
              )}
            </span>
          </button>

          {summaryOpen && (
            <div className="px-2.5 pb-2.5 space-y-1.5 text-[11px]">
              {/* 1. Total Component Count */}
              <div className="p-2 rounded bg-[var(--fs-surface)] border border-[var(--fs-border)] space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[var(--fs-text-3)]">
                    <Cpu className="w-3 h-3 shrink-0" style={{ color: 'var(--fs-accent-text)' }} />
                    <span>Total Components</span>
                  </span>
                  <span
                    data-testid="project-stats-components"
                    className="font-mono tabular-nums font-semibold text-[var(--fs-text-1)]"
                  >
                    {stats.totalComponents}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-1 text-[10px] font-mono tabular-nums text-[var(--fs-text-4)]">
                  <span>Active tab: {stats.activeComponents}</span>
                  <span>
                    {[
                      stats.domainBreakdown.hydraulic > 0 ? `H:${stats.domainBreakdown.hydraulic}` : null,
                      stats.domainBreakdown.pneumatic > 0 ? `P:${stats.domainBreakdown.pneumatic}` : null,
                      stats.domainBreakdown.electrical > 0 ? `E:${stats.domainBreakdown.electrical}` : null,
                      stats.domainBreakdown.digital > 0 ? `D:${stats.domainBreakdown.digital}` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ') || 'Empty'}
                  </span>
                </div>
              </div>

              {/* 2. Estimated Power Consumption (Simulation Telemetry) */}
              <div className="p-2 rounded bg-[var(--fs-surface)] border border-[var(--fs-border)] space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[var(--fs-text-3)] min-w-0">
                    <Zap className="w-3 h-3 text-amber-500 shrink-0" />
                    <span className="truncate">Est. Power</span>
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={`px-1 py-0.5 rounded font-mono text-[9px] font-semibold ${
                        simRunning
                          ? 'bg-emerald-600/15 text-emerald-600'
                          : stats.power.hasLiveTelemetry
                            ? 'bg-amber-500/15 text-amber-600'
                            : 'bg-[var(--fs-input)] text-[var(--fs-text-4)]'
                      }`}
                    >
                      {simRunning ? 'LIVE' : stats.power.hasLiveTelemetry ? 'HOLD' : 'IDLE'}
                    </span>
                    <span
                      data-testid="project-stats-power"
                      className="font-mono tabular-nums font-semibold text-[var(--fs-text-1)]"
                    >
                      {formatPowerWatts(stats.power.totalPowerW)}
                    </span>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-1 text-[10px] font-mono tabular-nums text-[var(--fs-text-4)]">
                  <span>
                    Elec {formatPowerWatts(stats.power.electricalPowerW)} · Fluid{' '}
                    {formatPowerWatts(stats.power.fluidPowerW)}
                  </span>
                  {stats.power.totalLossW > 0 && (
                    <span>Loss {formatPowerWatts(stats.power.totalLossW)}</span>
                  )}
                </div>
              </div>

              {/* 3. Total Wire & Pipe Length */}
              <div className="p-2 rounded bg-[var(--fs-surface)] border border-[var(--fs-border)] space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[var(--fs-text-3)]">
                    <Ruler className="w-3 h-3 text-sky-500 shrink-0" />
                    <span>Total Wire Length</span>
                  </span>
                  <span
                    data-testid="project-stats-wire-length"
                    className="font-mono tabular-nums font-semibold text-[var(--fs-text-1)]"
                  >
                    {formatWireLengthMeters(stats.totalWireLengthM)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-1 text-[10px] font-mono tabular-nums text-[var(--fs-text-4)]">
                  <span>{stats.totalConnections} lines · {Math.round(stats.totalWireLengthPx)} px</span>
                  <span>{stats.circuitCount} circuits · {stats.cadCount} CAD</span>
                </div>
              </div>
            </div>
          )}
        </section>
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
