import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CircuitComponent, CircuitConnection, CircuitData, SimMode } from '../types/circuit';
import { ImportedCadModel, isCadFileName } from '../core/cad/types';
import { importCadFile } from '../core/cad/cadImporter';
import {
  exportPrjArchive,
  importPrjArchive,
  parseCtFile,
  serializeCtFile,
} from '../core/filesystem/ctFormat';
import {
  DEFAULT_FOLDER_IDS,
  addCadAssetNode,
  addTelemetryNode,
  createCircuitNode,
  createDefaultFluidSimProject,
  createFolderNode,
  deleteFsNode,
  duplicateFsNode,
  getAllCadModels,
  loadPersistedProject,
  renameFsNode,
  savePersistedProject,
  updateCadAssetInProject,
} from '../core/filesystem/projectStore';
import { FluidSimProject, FsNode } from '../core/filesystem/types';

export interface UseProjectFilesystemOptions {
  onOpenCircuit: (data: CircuitData, mode: SimMode, nodeId: string) => void;
  onStatus: (msg: string) => void;
}

export function useProjectFilesystem({ onOpenCircuit, onStatus }: UseProjectFilesystemOptions) {
  const [project, setProject] = useState<FluidSimProject>(() => createDefaultFluidSimProject());
  const [hydrated, setHydrated] = useState(false);
  const [dirtyTabIds, setDirtyTabIds] = useState<Set<string>>(() => new Set());
  const [selectedCadId, setSelectedCadId] = useState<string | null>(null);

  const projectRef = useRef(project);
  projectRef.current = project;

  const callbacksRef = useRef({ onOpenCircuit, onStatus });
  callbacksRef.current = { onOpenCircuit, onStatus };

  // Hydrate persisted FluidSIM project from IndexedDB once on mount
  useEffect(() => {
    let cancelled = false;
    loadPersistedProject().then((stored) => {
      if (cancelled) return;
      if (stored) {
        setProject(stored);
        projectRef.current = stored;
        const activeNode = stored.activeTabId ? stored.nodes[stored.activeTabId] : undefined;
        if (activeNode?.kind === 'circuit' && activeNode.circuitData) {
          callbacksRef.current.onOpenCircuit(
            activeNode.circuitData,
            activeNode.simMode ?? activeNode.circuitData.mode ?? 'hydraulic',
            activeNode.id
          );
        }
      }
      setHydrated(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Debounced persist to IndexedDB whenever project tree changes
  useEffect(() => {
    if (!hydrated) return;
    const handle = window.setTimeout(() => {
      void savePersistedProject(project);
    }, 350);
    return () => window.clearTimeout(handle);
  }, [project, hydrated]);

  const cadModels = useMemo(() => getAllCadModels(project), [project]);

  const openCircuitTab = useCallback((nodeId: string) => {
    const node = projectRef.current.nodes[nodeId];
    if (!node || node.kind !== 'circuit' || !node.circuitData) return;

    setProject((prev) => ({
      ...prev,
      openTabIds: prev.openTabIds.includes(nodeId) ? prev.openTabIds : [...prev.openTabIds, nodeId],
      activeTabId: nodeId,
    }));

    callbacksRef.current.onOpenCircuit(
      node.circuitData,
      node.simMode ?? node.circuitData.mode ?? 'hydraulic',
      nodeId
    );
    callbacksRef.current.onStatus(`Opened ${node.name}`);
  }, []);

  const closeCircuitTab = useCallback((nodeId: string) => {
    let nextActive: FsNode | undefined;
    setProject((prev) => {
      const nextTabs = prev.openTabIds.filter((id) => id !== nodeId);
      const nextActiveId =
        prev.activeTabId === nodeId ? (nextTabs[nextTabs.length - 1] ?? null) : prev.activeTabId;
      if (nextActiveId && nextActiveId !== prev.activeTabId) {
        nextActive = prev.nodes[nextActiveId];
      }
      return {
        ...prev,
        openTabIds: nextTabs,
        activeTabId: nextActiveId,
      };
    });

    if (nextActive?.kind === 'circuit' && nextActive.circuitData) {
      callbacksRef.current.onOpenCircuit(
        nextActive.circuitData,
        nextActive.simMode ?? nextActive.circuitData.mode ?? 'hydraulic',
        nextActive.id
      );
    }
  }, []);

  /** Syncs live canvas edits into the currently active .ct file node inside the virtual filesystem. */
  const syncActiveCircuit = useCallback(
    (components: CircuitComponent[], connections: CircuitConnection[], simMode: SimMode, markDirty = true) => {
      const activeId = projectRef.current.activeTabId;
      if (!activeId) return;
      const existing = projectRef.current.nodes[activeId];
      if (!existing || existing.kind !== 'circuit') return;

      const nextData: CircuitData = {
        name: existing.circuitData?.name || existing.name.replace(/\.(ct|json|fct)$/i, ''),
        mode: simMode,
        components,
        connections,
      };

      setProject((prev) => {
        const cur = prev.nodes[activeId];
        if (!cur || cur.kind !== 'circuit') return prev;
        return {
          ...prev,
          updatedAt: new Date().toISOString(),
          nodes: {
            ...prev.nodes,
            [activeId]: {
              ...cur,
              simMode,
              updatedAt: new Date().toISOString(),
              sizeBytes: JSON.stringify(nextData).length,
              circuitData: nextData,
            },
          },
        };
      });

      if (markDirty) {
        setDirtyTabIds((prev) => {
          if (prev.has(activeId)) return prev;
          const next = new Set(prev);
          next.add(activeId);
          return next;
        });
      }
    },
    []
  );

  const createNewCircuitFile = useCallback(
    (fileName: string, mode: SimMode = 'hydraulic', parentId: string | null = DEFAULT_FOLDER_IDS.circuits) => {
      const cleanBase = fileName.replace(/\.(ct|json|fct)$/i, '') || 'Untitled Circuit';
      const emptyCircuit: CircuitData = {
        name: cleanBase,
        mode,
        components: [],
        connections: [],
      };
      const res = createCircuitNode(projectRef.current, fileName, emptyCircuit, parentId);
      setProject(res.project);
      callbacksRef.current.onOpenCircuit(emptyCircuit, mode, res.nodeId);
      callbacksRef.current.onStatus(`Created ${res.project.nodes[res.nodeId].name}`);
      return res.nodeId;
    },
    []
  );

  const createNewFolder = useCallback((name: string, parentId: string | null = null) => {
    const res = createFolderNode(projectRef.current, name, parentId);
    setProject(res.project);
    callbacksRef.current.onStatus(`Created folder "${name}"`);
    return res.nodeId;
  }, []);

  const renameNode = useCallback((nodeId: string, newName: string) => {
    setProject((prev) => renameFsNode(prev, nodeId, newName));
    callbacksRef.current.onStatus(`Renamed to ${newName}`);
  }, []);

  const deleteNode = useCallback(
    (nodeId: string) => {
      const target = projectRef.current.nodes[nodeId];
      if (!target) return;
      const next = deleteFsNode(projectRef.current, nodeId);
      setProject(next);
      if (selectedCadId === nodeId) setSelectedCadId(null);
      if (next.activeTabId && next.activeTabId !== projectRef.current.activeTabId) {
        const active = next.nodes[next.activeTabId];
        if (active?.kind === 'circuit' && active.circuitData) {
          callbacksRef.current.onOpenCircuit(
            active.circuitData,
            active.simMode ?? active.circuitData.mode ?? 'hydraulic',
            active.id
          );
        }
      }
      callbacksRef.current.onStatus(`Deleted ${target.name}`);
    },
    [selectedCadId]
  );

  const duplicateNode = useCallback((nodeId: string) => {
    const res = duplicateFsNode(projectRef.current, nodeId);
    if (!res.newNodeId) return;
    setProject(res.project);
    callbacksRef.current.onStatus(`Duplicated as ${res.project.nodes[res.newNodeId].name}`);
  }, []);

  const addCadModel = useCallback(
    (model: ImportedCadModel, parentId: string | null = DEFAULT_FOLDER_IDS.cad) => {
      const res = addCadAssetNode(projectRef.current, model, parentId);
      setProject(res.project);
      setSelectedCadId(model.id);
      callbacksRef.current.onStatus(
        `Imported ${model.fileName} (${model.metadata.software} · ${model.metadata.triangleCount} tris)`
      );
      return model.id;
    },
    []
  );

  const updateCadModel = useCallback(
    (cadId: string, updater: (model: ImportedCadModel) => ImportedCadModel) => {
      setProject((prev) => updateCadAssetInProject(prev, cadId, updater));
    },
    []
  );

  const saveTelemetryCsv = useCallback((fileName: string, csvText: string) => {
    const res = addTelemetryNode(projectRef.current, fileName, csvText, DEFAULT_FOLDER_IDS.exports);
    setProject(res.project);
    callbacksRef.current.onStatus(`Saved ${fileName} to Exports & Data/`);
  }, []);

  /** Exports the active .ct circuit file to disk. */
  const downloadActiveCtFile = useCallback((circuit: CircuitData) => {
    const activeNode = projectRef.current.activeTabId
      ? projectRef.current.nodes[projectRef.current.activeTabId]
      : undefined;
    const fileName =
      activeNode?.name ||
      `${(circuit.name || 'circuit').toLowerCase().replace(/[^a-z0-9]+/g, '_')}.ct`;
    const ctText = serializeCtFile(circuit);
    const blob = new Blob([ctText], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName.endsWith('.ct') ? fileName : `${fileName}.ct`;
    a.click();
    URL.revokeObjectURL(url);
    if (projectRef.current.activeTabId) {
      setDirtyTabIds((prev) => {
        const next = new Set(prev);
        next.delete(projectRef.current.activeTabId!);
        return next;
      });
    }
    callbacksRef.current.onStatus(`Saved FluidSIM circuit ${a.download}`);
  }, []);

  /** Exports the entire FluidSIM project workspace as a real .prj ZIP archive. */
  const downloadProjectPrj = useCallback(() => {
    const bytes = exportPrjArchive(projectRef.current);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy.buffer], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = projectRef.current.fileName.endsWith('.prj')
      ? projectRef.current.fileName
      : `${projectRef.current.name}.prj`;
    a.click();
    URL.revokeObjectURL(url);
    setDirtyTabIds(new Set());
    callbacksRef.current.onStatus(`Exported FluidSIM project archive ${a.download}`);
  }, []);

  /** Imports one or more files from disk (.ct, .json, .prj, or any supported CAD file). */
  const importFilesFromDisk = useCallback(
    async (
      files: FileList | File[],
      targetFolderId?: string | null
    ): Promise<{ importedCadIds: string[]; importedCircuitIds: string[] }> => {
      const list = Array.from(files);
      const importedCadIds: string[] = [];
      const importedCircuitIds: string[] = [];

      for (const file of list) {
        const lower = file.name.toLowerCase();
        try {
          if (lower.endsWith('.prj')) {
            const buf = await file.arrayBuffer();
            const loadedProject = importPrjArchive(buf, file.name);
            setProject(loadedProject);
            projectRef.current = loadedProject;
            const active = loadedProject.activeTabId
              ? loadedProject.nodes[loadedProject.activeTabId]
              : Object.values(loadedProject.nodes).find((n) => n.kind === 'circuit');
            if (active?.kind === 'circuit' && active.circuitData) {
              callbacksRef.current.onOpenCircuit(
                active.circuitData,
                active.simMode ?? active.circuitData.mode ?? 'hydraulic',
                active.id
              );
            }
            callbacksRef.current.onStatus(`Opened FluidSIM project ${loadedProject.fileName}`);
          } else if (lower.endsWith('.ct') || lower.endsWith('.json') || lower.endsWith('.fct')) {
            const text = await file.text();
            const parsed = parseCtFile(text, file.name);
            if (!parsed.ok) {
              callbacksRef.current.onStatus(`Failed to import ${file.name}: ${parsed.error}`);
              continue;
            }
            const res = createCircuitNode(
              projectRef.current,
              file.name,
              parsed.data,
              targetFolderId ?? DEFAULT_FOLDER_IDS.circuits
            );
            setProject(res.project);
            projectRef.current = res.project;
            importedCircuitIds.push(res.nodeId);
            callbacksRef.current.onOpenCircuit(
              parsed.data,
              parsed.data.mode ?? 'hydraulic',
              res.nodeId
            );
            callbacksRef.current.onStatus(parsed.formatNote ?? `Imported circuit ${file.name}`);
          } else if (isCadFileName(file.name)) {
            const buf = await file.arrayBuffer();
            const model = await importCadFile(file.name, buf);
            const res = addCadAssetNode(
              projectRef.current,
              model,
              targetFolderId ?? DEFAULT_FOLDER_IDS.cad
            );
            setProject(res.project);
            projectRef.current = res.project;
            importedCadIds.push(model.id);
            setSelectedCadId(model.id);
            callbacksRef.current.onStatus(
              `Imported CAD ${file.name} (${model.metadata.software})`
            );
          } else if (lower.endsWith('.csv') || lower.endsWith('.txt') || lower.endsWith('.svg')) {
            const text = await file.text();
            const res = addTelemetryNode(
              projectRef.current,
              file.name,
              text,
              targetFolderId ?? DEFAULT_FOLDER_IDS.exports
            );
            setProject(res.project);
            projectRef.current = res.project;
            callbacksRef.current.onStatus(`Added ${file.name} to project`);
          }
        } catch (err) {
          callbacksRef.current.onStatus(
            `Error importing ${file.name}: ${err instanceof Error ? err.message : 'Unknown error'}`
          );
        }
      }

      return { importedCadIds, importedCircuitIds };
    },
    []
  );

  const resetToDefaultWorkspace = useCallback(() => {
    const fresh = createDefaultFluidSimProject();
    setProject(fresh);
    projectRef.current = fresh;
    setSelectedCadId(null);
    setDirtyTabIds(new Set());
    if (fresh.activeTabId) {
      const node = fresh.nodes[fresh.activeTabId];
      if (node?.kind === 'circuit' && node.circuitData) {
        callbacksRef.current.onOpenCircuit(
          node.circuitData,
          node.simMode ?? 'hydraulic',
          node.id
        );
      }
    }
    callbacksRef.current.onStatus('Reset workspace to default Hydraulics_Lab.prj');
  }, []);

  const renameProject = useCallback((newName: string) => {
    const clean = newName.trim().replace(/\.prj$/i, '');
    if (!clean) return;
    setProject((prev) => ({
      ...prev,
      name: clean,
      fileName: `${clean}.prj`,
      updatedAt: new Date().toISOString(),
    }));
  }, []);

  return {
    project,
    cadModels,
    dirtyTabIds,
    selectedCadId,
    setSelectedCadId,
    openCircuitTab,
    closeCircuitTab,
    syncActiveCircuit,
    createNewCircuitFile,
    createNewFolder,
    renameNode,
    deleteNode,
    duplicateNode,
    addCadModel,
    updateCadModel,
    saveTelemetryCsv,
    downloadActiveCtFile,
    downloadProjectPrj,
    importFilesFromDisk,
    resetToDefaultWorkspace,
    renameProject,
  };
}
