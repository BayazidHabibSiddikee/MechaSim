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
  setCircuitNodeThumbnail,
  updateCadAssetInProject,
} from '../core/filesystem/projectStore';
import { FluidSimProject, FsNode } from '../core/filesystem/types';
import { generateCircuitThumbnailPng } from '../utils/circuitThumbnail';

import {
  FileSettings,
  FileSystemAddonId,
  createDefaultEnabledAddons,
  resolveFileSupportStatus,
} from '../core/workspace/workspaceSettings';

export interface UseProjectFilesystemOptions {
  onOpenCircuit: (data: CircuitData, mode: SimMode, nodeId: string) => void;
  onStatus: (msg: string) => void;
  fileSettings?: Partial<FileSettings>;
  enabledAddons?: Record<FileSystemAddonId, boolean>;
}

export function useProjectFilesystem({
  onOpenCircuit,
  onStatus,
  fileSettings,
  enabledAddons,
}: UseProjectFilesystemOptions) {
  const [project, setProject] = useState<FluidSimProject>(() => createDefaultFluidSimProject());
  const [hydrated, setHydrated] = useState(false);
  const [isAutoSaving, setIsAutoSaving] = useState(false);
  const [dirtyTabIds, setDirtyTabIds] = useState<Set<string>>(() => new Set());
  const [selectedCadId, setSelectedCadId] = useState<string | null>(null);

  const projectRef = useRef(project);
  projectRef.current = project;

  const skipInitialPersistRef = useRef(true);
  const autoSaveHideTimerRef = useRef<number | null>(null);
  const autoSaveTokenRef = useRef(0);
  const thumbSignatureRef = useRef<Map<string, string>>(new Map());

  const callbacksRef = useRef({ onOpenCircuit, onStatus });
  callbacksRef.current = { onOpenCircuit, onStatus };

  const activeAddons = enabledAddons ?? createDefaultEnabledAddons();
  const storageBackend = fileSettings?.storageBackend ?? 'indexeddb';
  const autoSaveEnabled = fileSettings?.autoSaveEnabled ?? true;
  const autoSaveIntervalMs = Math.max(200, fileSettings?.autoSaveIntervalMs ?? 350);
  const defaultCircuitFormat = fileSettings?.defaultCircuitFormat ?? '.ct';
  const cadDefaultUnits = fileSettings?.cadDefaultUnits ?? 'auto';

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

  const getCircuitThumbSignature = (node: FsNode): string => {
    const compLen = node.circuitData?.components.length ?? 0;
    const connLen = node.circuitData?.connections.length ?? 0;
    return `${node.updatedAt}:${node.sizeBytes ?? 0}:${compLen}:${connLen}:${node.simMode ?? ''}`;
  };

  const computeUpdatedThumbnails = useCallback(
    async (
      targetProject: FluidSimProject,
      options?: { forceNodeIds?: Set<string>; circuitOverrides?: Record<string, CircuitData> }
    ): Promise<Array<{ nodeId: string; dataUrl: string }>> => {
      const candidates = Object.values(targetProject.nodes).filter((node) => {
        if (node.kind !== 'circuit') return false;
        const data = options?.circuitOverrides?.[node.id] ?? node.circuitData;
        if (!data) return false;
        if (options?.forceNodeIds?.has(node.id)) return true;
        if (!node.thumbnailDataUrl) return true;
        return thumbSignatureRef.current.get(node.id) !== getCircuitThumbSignature(node);
      });

      if (candidates.length === 0) return [];

      const updates: Array<{ nodeId: string; dataUrl: string }> = [];
      for (const node of candidates) {
        const data = options?.circuitOverrides?.[node.id] ?? node.circuitData;
        if (!data) continue;
        const sig = getCircuitThumbSignature(node);
        // Mark current signature up front so repeated effects do not spin
        thumbSignatureRef.current.set(node.id, sig);
        const dataUrl = await generateCircuitThumbnailPng(data);
        if (dataUrl && dataUrl !== node.thumbnailDataUrl) {
          updates.push({ nodeId: node.id, dataUrl });
        }
      }
      return updates;
    },
    []
  );

  const applyThumbnailUpdates = useCallback(
    (updates: Array<{ nodeId: string; dataUrl: string }>) => {
      if (updates.length === 0) return;
      setProject((prev) => {
        let next = prev;
        for (const u of updates) {
          next = setCircuitNodeThumbnail(next, u.nodeId, u.dataUrl);
          const updatedNode = next.nodes[u.nodeId];
          if (updatedNode) {
            thumbSignatureRef.current.set(u.nodeId, getCircuitThumbSignature(updatedNode));
          }
        }
        return next;
      });
    },
    []
  );

  // Backfill missing thumbnails once after project hydration without bumping timestamps
  useEffect(() => {
    if (!hydrated) return;
    let cancelled = false;
    void computeUpdatedThumbnails(projectRef.current).then((updates) => {
      if (cancelled || updates.length === 0) return;
      applyThumbnailUpdates(updates);
    });
    return () => {
      cancelled = true;
    };
  }, [hydrated, computeUpdatedThumbnails, applyThumbnailUpdates]);

  // Clean up any pending auto-save indicator timer on unmount
  useEffect(() => {
    return () => {
      autoSaveTokenRef.current += 1;
      if (autoSaveHideTimerRef.current !== null) {
        window.clearTimeout(autoSaveHideTimerRef.current);
        autoSaveHideTimerRef.current = null;
      }
    };
  }, []);

  // Debounced persist to IndexedDB whenever project tree changes (honors File Settings backend & interval)
  useEffect(() => {
    if (!hydrated) return;
    if (storageBackend === 'session' || !autoSaveEnabled) {
      if (autoSaveHideTimerRef.current !== null) {
        window.clearTimeout(autoSaveHideTimerRef.current);
        autoSaveHideTimerRef.current = null;
      }
      setIsAutoSaving(false);
      return;
    }
    if (skipInitialPersistRef.current) {
      skipInitialPersistRef.current = false;
      return;
    }

    const handle = window.setTimeout(() => {
      const token = ++autoSaveTokenRef.current;
      if (autoSaveHideTimerRef.current !== null) {
        window.clearTimeout(autoSaveHideTimerRef.current);
        autoSaveHideTimerRef.current = null;
      }
      setIsAutoSaving(true);
      const startedAt = Date.now();

      void (async () => {
        const snapshotProject = projectRef.current;
        const thumbUpdates = await computeUpdatedThumbnails(snapshotProject);
        let projectToPersist = snapshotProject;
        if (thumbUpdates.length > 0) {
          for (const u of thumbUpdates) {
            projectToPersist = setCircuitNodeThumbnail(projectToPersist, u.nodeId, u.dataUrl);
          }
          applyThumbnailUpdates(thumbUpdates);
        }
        await savePersistedProject(projectToPersist);
      })().finally(() => {
        if (autoSaveTokenRef.current !== token) return;
        const elapsed = Date.now() - startedAt;
        const remaining = Math.max(0, 1200 - elapsed);
        autoSaveHideTimerRef.current = window.setTimeout(() => {
          if (autoSaveTokenRef.current === token) {
            setIsAutoSaving(false);
            autoSaveHideTimerRef.current = null;
          }
        }, remaining);
      });
    }, autoSaveIntervalMs);

    return () => window.clearTimeout(handle);
  }, [
    project,
    hydrated,
    storageBackend,
    autoSaveEnabled,
    autoSaveIntervalMs,
    computeUpdatedThumbnails,
    applyThumbnailUpdates,
  ]);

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
        const now = new Date().toISOString();
        return {
          ...prev,
          updatedAt: now,
          nodes: {
            ...prev.nodes,
            [activeId]: {
              ...cur,
              simMode,
              createdAt: cur.createdAt || cur.updatedAt || now,
              updatedAt: now,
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
      const normalizedFileName = /\.(ct|json|fct)$/i.test(fileName)
        ? fileName
        : `${cleanBase}${defaultCircuitFormat}`;
      const emptyCircuit: CircuitData = {
        name: cleanBase,
        mode,
        components: [],
        connections: [],
      };
      const res = createCircuitNode(projectRef.current, normalizedFileName, emptyCircuit, parentId);
      setProject(res.project);
      callbacksRef.current.onOpenCircuit(emptyCircuit, mode, res.nodeId);
      callbacksRef.current.onStatus(`Created ${res.project.nodes[res.nodeId].name}`);
      return res.nodeId;
    },
    [defaultCircuitFormat]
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
      const adjustedModel =
        cadDefaultUnits !== 'auto' && model.unitSystem === 'auto'
          ? { ...model, unitSystem: cadDefaultUnits }
          : model;
      const res = addCadAssetNode(projectRef.current, adjustedModel, parentId);
      setProject(res.project);
      setSelectedCadId(adjustedModel.id);
      callbacksRef.current.onStatus(
        `Imported ${adjustedModel.fileName} (${adjustedModel.metadata.software} · ${adjustedModel.metadata.triangleCount} tris)`
      );
      return adjustedModel.id;
    },
    [cadDefaultUnits]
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

  const refreshCircuitThumbnail = useCallback(
    async (nodeId: string, circuit: CircuitData) => {
      const updates = await computeUpdatedThumbnails(projectRef.current, {
        forceNodeIds: new Set([nodeId]),
        circuitOverrides: { [nodeId]: circuit },
      });
      if (updates.length === 0) return;
      let next = projectRef.current;
      for (const u of updates) {
        next = setCircuitNodeThumbnail(next, u.nodeId, u.dataUrl);
      }
      projectRef.current = next;
      applyThumbnailUpdates(updates);
      if (storageBackend !== 'session') {
        void savePersistedProject(next);
      }
    },
    [computeUpdatedThumbnails, applyThumbnailUpdates, storageBackend]
  );

  /** Exports the active circuit file to disk using File Settings default format. */
  const downloadActiveCtFile = useCallback(
    (circuit: CircuitData) => {
      const activeId = projectRef.current.activeTabId;
      const activeNode = activeId ? projectRef.current.nodes[activeId] : undefined;
      const baseSlug = (circuit.name || 'circuit').toLowerCase().replace(/[^a-z0-9]+/g, '_');
      const ext = defaultCircuitFormat;
      const rawName = activeNode?.name || `${baseSlug}${ext}`;
      const downloadName = /\.(ct|json|fct)$/i.test(rawName)
        ? rawName
        : `${rawName}${ext}`;
      const ctText = serializeCtFile(circuit);
      const blob = new Blob([ctText], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = downloadName;
      a.click();
      URL.revokeObjectURL(url);
      if (activeId) {
        setDirtyTabIds((prev) => {
          const next = new Set(prev);
          next.delete(activeId);
          return next;
        });
        void refreshCircuitThumbnail(activeId, circuit);
      }
      callbacksRef.current.onStatus(`Saved FluidSIM circuit ${downloadName}`);
    },
    [defaultCircuitFormat, refreshCircuitThumbnail]
  );

  /** Attempts direct File System Access handle save when supported & enabled, falling back cleanly to download. */
  const saveActiveToDiskHandle = useCallback(
    async (circuit: CircuitData) => {
      if (!activeAddons.disk_fs_bridge) {
        callbacksRef.current.onStatus(
          'Local Disk & Tauri FS Bridge add-on is disabled. Saving browser download copy instead.'
        );
        downloadActiveCtFile(circuit);
        return;
      }

      const activeId = projectRef.current.activeTabId;
      const activeNode = activeId ? projectRef.current.nodes[activeId] : undefined;
      const ext = defaultCircuitFormat;
      const suggestedName = activeNode?.name || `${(circuit.name || 'circuit').toLowerCase().replace(/[^a-z0-9]+/g, '_')}${ext}`;
      const win = window as unknown as {
        showSaveFilePicker?: (opts?: {
          suggestedName?: string;
          types?: Array<{ description: string; accept: Record<string, string[]> }>;
        }) => Promise<{
          createWritable: () => Promise<{ write: (data: string) => Promise<void>; close: () => Promise<void> }>;
          name?: string;
        }>;
      };

      if (typeof win.showSaveFilePicker === 'function') {
        try {
          const handle = await win.showSaveFilePicker({
            suggestedName,
            types: [
              {
                description: 'FluidSIM Circuit File',
                accept: { 'application/json': ['.ct', '.json', '.fct'] },
              },
            ],
          });
          const writable = await handle.createWritable();
          await writable.write(serializeCtFile(circuit));
          await writable.close();
          if (activeId) {
            setDirtyTabIds((prev) => {
              const next = new Set(prev);
              next.delete(activeId);
              return next;
            });
            await refreshCircuitThumbnail(activeId, circuit);
          }
          callbacksRef.current.onStatus(`Written directly to disk: ${handle.name ?? suggestedName}`);
          return;
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            callbacksRef.current.onStatus('Save to disk cancelled.');
            return;
          }
          // Cross-origin iframe SecurityError falls back cleanly to standard download
        }
      }
      downloadActiveCtFile(circuit);
    },
    [activeAddons.disk_fs_bridge, defaultCircuitFormat, downloadActiveCtFile, refreshCircuitThumbnail]
  );

  /** Exports the entire FluidSIM project workspace as a real .prj ZIP archive with PNG schematic previews. */
  const downloadProjectPrj = useCallback(() => {
    void (async () => {
      let latestProject = projectRef.current;
      const activeId = latestProject.activeTabId;
      const forceNodeIds = activeId ? new Set([activeId]) : undefined;
      const thumbUpdates = await computeUpdatedThumbnails(latestProject, { forceNodeIds });
      if (thumbUpdates.length > 0) {
        for (const u of thumbUpdates) {
          latestProject = setCircuitNodeThumbnail(latestProject, u.nodeId, u.dataUrl);
        }
        projectRef.current = latestProject;
        applyThumbnailUpdates(thumbUpdates);
        if (storageBackend !== 'session') {
          void savePersistedProject(latestProject);
        }
      }

      const bytes = exportPrjArchive(latestProject);
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const blob = new Blob([copy.buffer], { type: 'application/zip' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = latestProject.fileName.endsWith('.prj')
        ? latestProject.fileName
        : `${latestProject.name}.prj`;
      a.click();
      URL.revokeObjectURL(url);
      setDirtyTabIds(new Set());
      callbacksRef.current.onStatus(`Exported FluidSIM project archive ${a.download}`);
    })();
  }, [computeUpdatedThumbnails, applyThumbnailUpdates, storageBackend]);

  /** Imports one or more files from disk (.ct, .json, .prj, or any add-on-permitted CAD/telemetry file). */
  const importFilesFromDisk = useCallback(
    async (
      files: FileList | File[],
      targetFolderId?: string | null
    ): Promise<{ importedCadIds: string[]; importedCircuitIds: string[] }> => {
      const list = Array.from(files);
      const importedCadIds: string[] = [];
      const importedCircuitIds: string[] = [];

      for (const file of list) {
        const support = resolveFileSupportStatus(file.name, activeAddons);
        if (!support.supported && support.requiredAddon) {
          callbacksRef.current.onStatus(
            `Skipped ${file.name}: Enable "${support.requiredAddon.name}" in Add-ons Manager.`
          );
          continue;
        }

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
            const parsed = parseCtFile(text, file.name, {
              allowLegacyFesto: activeAddons.festo_legacy_ct,
            });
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
            const adjustedModel =
              cadDefaultUnits !== 'auto' && model.unitSystem === 'auto'
                ? { ...model, unitSystem: cadDefaultUnits }
                : model;
            const res = addCadAssetNode(
              projectRef.current,
              adjustedModel,
              targetFolderId ?? DEFAULT_FOLDER_IDS.cad
            );
            setProject(res.project);
            projectRef.current = res.project;
            importedCadIds.push(adjustedModel.id);
            setSelectedCadId(adjustedModel.id);
            callbacksRef.current.onStatus(
              `Imported CAD ${file.name} (${adjustedModel.metadata.software})`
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
    [activeAddons, cadDefaultUnits]
  );

  const replaceProject = useCallback((nextProject: FluidSimProject, statusNote?: string) => {
    setProject(nextProject);
    projectRef.current = nextProject;
    setSelectedCadId(null);
    setDirtyTabIds(new Set());
    const active = nextProject.activeTabId
      ? nextProject.nodes[nextProject.activeTabId]
      : Object.values(nextProject.nodes).find((n) => n.kind === 'circuit');
    if (active?.kind === 'circuit' && active.circuitData) {
      callbacksRef.current.onOpenCircuit(
        active.circuitData,
        active.simMode ?? active.circuitData.mode ?? 'hydraulic',
        active.id
      );
    }
    if (statusNote) {
      callbacksRef.current.onStatus(statusNote);
    }
  }, []);

  const resetToDefaultWorkspace = useCallback(() => {
    const fresh = createDefaultFluidSimProject();
    replaceProject(fresh, 'Reset workspace to default Hydraulics_Lab.prj');
  }, [replaceProject]);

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

  const openExternalCircuitData = useCallback(
    (data: CircuitData, explicitName?: string) => {
      const cleanBase =
        (explicitName || data.name || 'Shared Circuit').replace(/\.(ct|json|fct)$/i, '') || 'Shared Circuit';
      const normalizedFileName = `${cleanBase}${defaultCircuitFormat}`;
      const normalizedData: CircuitData = {
        ...data,
        name: data.name || cleanBase,
      };
      const res = createCircuitNode(
        projectRef.current,
        normalizedFileName,
        normalizedData,
        DEFAULT_FOLDER_IDS.circuits
      );
      setProject(res.project);
      projectRef.current = res.project;
      callbacksRef.current.onOpenCircuit(
        normalizedData,
        normalizedData.mode ?? 'hydraulic',
        res.nodeId
      );
      callbacksRef.current.onStatus(`Loaded shared circuit: ${normalizedData.name}`);
      return res.nodeId;
    },
    [defaultCircuitFormat]
  );

  return {
    project,
    hydrated,
    cadModels,
    dirtyTabIds,
    isAutoSaving,
    selectedCadId,
    setSelectedCadId,
    openCircuitTab,
    closeCircuitTab,
    syncActiveCircuit,
    createNewCircuitFile,
    openExternalCircuitData,
    createNewFolder,
    renameNode,
    deleteNode,
    duplicateNode,
    addCadModel,
    updateCadModel,
    saveTelemetryCsv,
    refreshCircuitThumbnail,
    downloadActiveCtFile,
    saveActiveToDiskHandle,
    downloadProjectPrj,
    importFilesFromDisk,
    replaceProject,
    resetToDefaultWorkspace,
    renameProject,
  };
}
