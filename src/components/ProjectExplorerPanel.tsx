import React, { useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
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
  Pencil,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { FluidSimProject, FsNode } from '../core/filesystem/types';
import { DEFAULT_FOLDER_IDS, getChildNodes } from '../core/filesystem/projectStore';
import { CAD_ACCEPT_STRING } from '../core/cad/types';

interface ProjectExplorerPanelProps {
  project: FluidSimProject;
  dirtyTabIds: Set<string>;
  selectedCadId: string | null;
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
  onDownloadCircuit?: (nodeId: string) => void;
  onDownloadCad?: (nodeId: string) => void;
  onRenameProject: (name: string) => void;
  onResetWorkspace: () => void;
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
}) => {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({
    [DEFAULT_FOLDER_IDS.circuits]: true,
    [DEFAULT_FOLDER_IDS.cad]: true,
    [DEFAULT_FOLDER_IDS.exports]: true,
  });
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
    const children = isFolder ? getChildNodes(project, node.id) : [];

    return (
      <div key={node.id}>
        <div role="button" tabIndex={0}
          style={{ paddingLeft: `${8 + depth * 14}px` }}
          onClick={() => {
            if (isFolder) toggleExpand(node.id);
            else if (node.kind === 'circuit') onOpenCircuit(node.id);
            else if (node.kind === 'cad') onSelectCad(node.id);
          }}
          className={`group flex items-center justify-between gap-1.5 pr-2 py-1.5 rounded text-xs cursor-pointer transition-colors ${
            isActiveCircuit || isActiveCad
              ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)]'
              : 'text-[var(--fs-text-2)] hover:bg-[var(--fs-elevated)] hover:text-[var(--fs-text-1)]'
          }`}
        >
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
              </div>
            )}
          </div>

          {/* Hover / Focus actions */}
          {renamingId !== node.id && (
            <div role="button" tabIndex={0}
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

  const rootNodes = getChildNodes(project, null);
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
            <input aria-label="Input"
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

      {/* Scrollable Directory Tree */}
      <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
        {rootNodes.map((node) => renderNode(node, 0))}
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
