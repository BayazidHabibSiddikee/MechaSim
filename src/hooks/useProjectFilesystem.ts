import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CircuitComponent, CircuitConnection, CircuitData, SimMode } from '../types/circuit';
import { ImportedCadModel, isCadFileName } from '../core/cad/types';
import {
  exportPrjArchive,
  importPrjArchive,
  parseCtFile,
  parsePlcFile,
  serializeCtFile,
  serializePlcFile,
} from '../core/filesystem/ctFormat';
import {
  DEFAULT_FOLDER_IDS,
  addCadAssetNode,
  addTelemetryNode,
  clearRecentCircuits,
  createCircuitNode,
  createDefaultFluidSimProject,
  createFolderNode,
  createPlcNode,
  deleteFsNode,
  duplicateFsNode,
  getAllCadModels,
  loadPersistedProject,
  normalizePlcFileName,
  openPresetsInProject,
  recordRecentCircuit,
  renameFsNode,
  savePersistedProject,
  savePlcNode,
  syncStarterPresetsIntoProject,
  updateCadAssetInProject,
} from '../core/filesystem/projectStore';
import { FluidSimProject, FsNode } from '../core/filesystem/types';
import { PLCProgram } from '../plc/types';
import { PNEUMATIC_CONTROL_PRESET_IDS } from '../presets/circuits';
import { PcbDocument } from '../core/ecad/pcbDocument';

const PNEU_LABS_AUTO_OPEN_KEY = 'fluidsim_opened_pneu_control_labs_v2';

import {
  FileSettings,
  FileSystemAddonId,
  createDefaultEnabledAddons,
  resolveFileSupportStatus,
} from '../core/workspace/workspaceSettings';

export interface UseProjectFilesystemOptions {
  onOpenCircuit: (data: CircuitData, mode: SimMode, nodeId: string) => void;
  onOpenPlc?: (program: PLCProgram, nodeId: string) => void;
  onStatus: (msg: string) => void;
  fileSettings?: Partial<FileSettings>;
  enabledAddons?: Record<FileSystemAddonId, boolean>;
}

export function useProjectFilesystem({
  onOpenCircuit,
  onOpenPlc,
  onStatus,
  fileSettings,
  enabledAddons,
}: UseProjectFilesystemOptions) {
  const [project, setProject] = useState<FluidSimProject>(() => createDefaultFluidSimProject());
  const [hydrated, setHydrated] = useState(false);
  const [isAutoSaving, setIsAutoSaving] = useState(false);
  const [dirtyTabIds, setDirtyTabIds] = useState<Set<string>>(() => new Set());
  const [dirtyPlcTabIds, setDirtyPlcTabIds] = useState<Set<string>>(() => new Set());
  const [selectedCadId, setSelectedCadId] = useState<string | null>(null);

  const projectRef = useRef(project);
  projectRef.current = project;

  const skipInitialPersistRef = useRef(true);
  const autoSaveHideTimerRef = useRef<number | null>(null);
  const autoSaveTokenRef = useRef(0);

  const callbacksRef = useRef({ onOpenCircuit, onOpenPlc, onStatus });
  callbacksRef.current = { onOpenCircuit, onOpenPlc, onStatus };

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
        let nextProject = syncStarterPresetsIntoProject(stored);
        let didAutoOpenLabs = false;
        try {
          if (!window.localStorage.getItem(PNEU_LABS_AUTO_OPEN_KEY)) {
            nextProject = openPresetsInProject(
              nextProject,
              PNEUMATIC_CONTROL_PRESET_IDS,
              'pneu_counter_pulse_batch'
            );
            window.localStorage.setItem(PNEU_LABS_AUTO_OPEN_KEY, '1');
            didAutoOpenLabs = true;
          }
        } catch {
          // Ignore storage access errors in restricted environments
        }
        const activeNode = nextProject.activeTabId
          ? nextProject.nodes[nextProject.activeTabId]
          : undefined;
        if (
          activeNode?.kind === 'circuit' &&
          nextProject.recentCircuitIds === undefined
        ) {
          nextProject = recordRecentCircuit(nextProject, activeNode.id);
        }
        setProject(nextProject);
        projectRef.current = nextProject;
        if (nextProject !== stored) {
          void savePersistedProject(nextProject);
        }
        if (activeNode?.kind === 'circuit' && activeNode.circuitData) {
          callbacksRef.current.onOpenCircuit(
            activeNode.circuitData,
            activeNode.simMode ?? activeNode.circuitData.mode ?? 'hydraulic',
            activeNode.id
          );
          if (didAutoOpenLabs) {
            callbacksRef.current.onStatus(
              'Opened all 8 Pneumatic Control labs including Preset Counter, Pulse Oscillator & Off-Delay TOF'
            );
          }
        }
        const activePlcNode = nextProject.activePlcTabId
          ? nextProject.nodes[nextProject.activePlcTabId]
          : Object.values(nextProject.nodes).find((n) => n.kind === 'plc');
        if (activePlcNode?.kind === 'plc' && activePlcNode.plcProgram) {
          callbacksRef.current.onOpenPlc?.(activePlcNode.plcProgram, activePlcNode.id);
        }
      } else {
        try {
          window.localStorage.setItem(PNEU_LABS_AUTO_OPEN_KEY, '1');
        } catch {
          // Ignore storage access errors
        }
      }
      setHydrated(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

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

      void savePersistedProject(project).finally(() => {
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
  }, [project, hydrated, storageBackend, autoSaveEnabled, autoSaveIntervalMs]);

  const cadModels = useMemo(() => getAllCadModels(project), [project]);

  const openCircuitTab = useCallback((nodeId: string) => {
    const node = projectRef.current.nodes[nodeId];
    if (!node || node.kind !== 'circuit' || !node.circuitData) return;

    setProject((prev) =>
      recordRecentCircuit(
        {
          ...prev,
          openTabIds: prev.openTabIds.includes(nodeId)
            ? prev.openTabIds
            : [...prev.openTabIds, nodeId],
          activeTabId: nodeId,
        },
        nodeId
      )
    );

    callbacksRef.current.onOpenCircuit(
      node.circuitData,
      node.simMode ?? node.circuitData.mode ?? 'hydraulic',
      nodeId
    );
    callbacksRef.current.onStatus(`Opened ${node.name}`);
  }, []);

  const openPresetTabs = useCallback(
    (presetIds: readonly string[], activePresetId?: string, statusLabel?: string) => {
      const nextProject = openPresetsInProject(projectRef.current, presetIds, activePresetId);
      setProject(nextProject);
      projectRef.current = nextProject;
      const activeNode = nextProject.activeTabId
        ? nextProject.nodes[nextProject.activeTabId]
        : undefined;
      if (activeNode?.kind === 'circuit' && activeNode.circuitData) {
        callbacksRef.current.onOpenCircuit(
          activeNode.circuitData,
          activeNode.simMode ?? activeNode.circuitData.mode ?? 'pneumatic',
          activeNode.id
        );
      }
      if (statusLabel) {
        callbacksRef.current.onStatus(statusLabel);
      }
    },
    []
  );

  const closeCircuitTab = useCallback((nodeId: string) => {
    let nextActive: FsNode | undefined;
    setProject((prev) => {
      const nextTabs = prev.openTabIds.filter((id) => id !== nodeId);
      const nextActiveId =
        prev.activeTabId === nodeId ? (nextTabs[nextTabs.length - 1] ?? null) : prev.activeTabId;
      if (nextActiveId && nextActiveId !== prev.activeTabId) {
        nextActive = prev.nodes[nextActiveId];
      }
      const nextState: FluidSimProject = {
        ...prev,
        openTabIds: nextTabs,
        activeTabId: nextActiveId,
      };
      return nextActive?.kind === 'circuit'
        ? recordRecentCircuit(nextState, nextActive.id)
        : nextState;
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

  const openPlcTab = useCallback((nodeId: string) => {
    const node = projectRef.current.nodes[nodeId];
    if (!node || node.kind !== 'plc' || !node.plcProgram) return;

    setProject((prev) => {
      const existingTabs = prev.openPlcTabIds ?? [];
      return {
        ...prev,
        openPlcTabIds: existingTabs.includes(nodeId) ? existingTabs : [...existingTabs, nodeId],
        activePlcTabId: nodeId,
      };
    });

    callbacksRef.current.onOpenPlc?.(node.plcProgram, nodeId);
    callbacksRef.current.onStatus(
      node.plcSaved ? `Opened PLC program ${node.name}` : `Opened ${node.name} (Blank PLC document)`
    );
  }, []);

  const closePlcTab = useCallback((nodeId: string) => {
    const prev = projectRef.current;
    const prevTabs = prev.openPlcTabIds ?? [];
    const nextTabs = prevTabs.filter((id) => id !== nodeId);
    const nextActiveId =
      prev.activePlcTabId === nodeId ? (nextTabs[nextTabs.length - 1] ?? null) : prev.activePlcTabId;
    const nextActive = nextActiveId && nextActiveId !== prev.activePlcTabId ? prev.nodes[nextActiveId] : undefined;

    setProject((current) => {
      const curTabs = (current.openPlcTabIds ?? []).filter((id) => id !== nodeId);
      const curActiveId =
        current.activePlcTabId === nodeId
          ? (curTabs[curTabs.length - 1] ?? null)
          : current.activePlcTabId;
      return {
        ...current,
        openPlcTabIds: curTabs,
        activePlcTabId: curActiveId,
      };
    });

    setDirtyPlcTabIds((d) => {
      if (!d.has(nodeId)) return d;
      const next = new Set(d);
      next.delete(nodeId);
      return next;
    });

    if (nextActive?.kind === 'plc' && nextActive.plcProgram) {
      callbacksRef.current.onOpenPlc?.(nextActive.plcProgram, nextActive.id);
    }
  }, []);

  const syncActivePlc = useCallback((program: PLCProgram, markDirty = true) => {
    const activeId = projectRef.current.activePlcTabId;
    if (!activeId) return;
    const existing = projectRef.current.nodes[activeId];
    if (!existing || existing.kind !== 'plc') return;

    const cloned: PLCProgram = JSON.parse(JSON.stringify(program)) as PLCProgram;
    setProject((prev) => {
      const cur = prev.nodes[activeId];
      if (!cur || cur.kind !== 'plc') return prev;
      return {
        ...prev,
        updatedAt: new Date().toISOString(),
        nodes: {
          ...prev.nodes,
          [activeId]: {
            ...cur,
            updatedAt: new Date().toISOString(),
            sizeBytes: JSON.stringify(cloned).length,
            plcProgram: cloned,
          },
        },
      };
    });

    if (markDirty) {
      setDirtyPlcTabIds((prev) => {
        if (prev.has(activeId)) return prev;
        const next = new Set(prev);
        next.add(activeId);
        return next;
      });
    }
  }, []);

  const createNewPlcFile = useCallback(
    (
      fileName = 'Blank PLC',
      program?: PLCProgram,
      parentId: string | null = DEFAULT_FOLDER_IDS.plc,
      options?: { plcSaved?: boolean }
    ) => {
      const res = createPlcNode(projectRef.current, fileName, program, parentId, {
        plcSaved: options?.plcSaved ?? false,
      });
      setProject(res.project);
      projectRef.current = res.project;
      const created = res.project.nodes[res.nodeId];
      if (created?.plcProgram) {
        callbacksRef.current.onOpenPlc?.(created.plcProgram, res.nodeId);
      }
      callbacksRef.current.onStatus(
        created?.plcSaved
          ? `Created PLC program ${created.name}`
          : `New blank PLC document: ${created?.name ?? 'Blank PLC'}`
      );
      return res.nodeId;
    },
    []
  );

  const saveActivePlc = useCallback(
    (savedName?: string, programOverride?: PLCProgram) => {
      const curProject = projectRef.current;
      const activeId = curProject.activePlcTabId;
      if (!activeId) {
        const nameToUse = normalizePlcFileName(savedName?.trim() || 'plc_program.plc');
        const createdId = createNewPlcFile(nameToUse, programOverride, DEFAULT_FOLDER_IDS.plc, {
          plcSaved: true,
        });
        return createdId;
      }
      const existing = curProject.nodes[activeId];
      if (!existing || existing.kind !== 'plc') return null;

      const progToSave = programOverride ?? existing.plcProgram;
      if (!progToSave) return null;

      const resolvedName = savedName?.trim()
        ? normalizePlcFileName(savedName)
        : existing.plcSaved
          ? existing.name
          : normalizePlcFileName(
              existing.name === 'Blank PLC' ? `${progToSave.name || 'plc_program'}.plc` : existing.name
            );

      const nextProject = savePlcNode(curProject, activeId, progToSave, resolvedName);
      setProject(nextProject);
      projectRef.current = nextProject;
      void savePersistedProject(nextProject);
      setDirtyPlcTabIds((prev) => {
        if (!prev.has(activeId)) return prev;
        const next = new Set(prev);
        next.delete(activeId);
        return next;
      });
      const savedNode = nextProject.nodes[activeId];
      if (savedNode?.plcProgram) {
        callbacksRef.current.onOpenPlc?.(savedNode.plcProgram, activeId);
      }
      callbacksRef.current.onStatus(`Saved PLC design as ${savedNode?.name ?? resolvedName}`);
      return activeId;
    },
    [createNewPlcFile]
  );

  const downloadActivePlcFile = useCallback((program: PLCProgram) => {
    const activeId = projectRef.current.activePlcTabId;
    const activeNode = activeId ? projectRef.current.nodes[activeId] : undefined;
    const rawName =
      activeNode?.kind === 'plc' && activeNode.plcSaved
        ? activeNode.name
        : normalizePlcFileName(program.name || 'plc_program');
    const plcText = serializePlcFile(program);
    const blob = new Blob([plcText], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = rawName;
    a.click();
    URL.revokeObjectURL(url);
    if (activeId) {
      setDirtyPlcTabIds((prev) => {
        const next = new Set(prev);
        next.delete(activeId);
        return next;
      });
    }
    callbacksRef.current.onStatus(`Exported PLC program ${rawName}`);
  }, []);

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
      const prevProj = projectRef.current;
      const target = prevProj.nodes[nodeId];
      if (!target) return;
      const next = deleteFsNode(prevProj, nodeId);
      setProject(next);
      projectRef.current = next;
      if (selectedCadId === nodeId) setSelectedCadId(null);
      if (next.activeTabId && next.activeTabId !== prevProj.activeTabId) {
        const active = next.nodes[next.activeTabId];
        if (active?.kind === 'circuit' && active.circuitData) {
          callbacksRef.current.onOpenCircuit(
            active.circuitData,
            active.simMode ?? active.circuitData.mode ?? 'hydraulic',
            active.id
          );
        }
      }
      if (next.activePlcTabId && next.activePlcTabId !== prevProj.activePlcTabId) {
        const activePlc = next.nodes[next.activePlcTabId];
        if (activePlc?.kind === 'plc' && activePlc.plcProgram) {
          callbacksRef.current.onOpenPlc?.(activePlc.plcProgram, activePlc.id);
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

  const saveSnippetToProject = useCallback(
    (snippetCircuit: CircuitData, fileName: string, targetFolderId?: string | null) => {
      const prev = projectRef.current;
      const res = createCircuitNode(
        prev,
        fileName,
        snippetCircuit,
        targetFolderId ?? DEFAULT_FOLDER_IDS.circuits
      );
      const nextProject: FluidSimProject = {
        ...res.project,
        openTabIds: prev.openTabIds,
        activeTabId: prev.activeTabId,
      };
      setProject(nextProject);
      projectRef.current = nextProject;
      callbacksRef.current.onStatus(`Saved snippet ${fileName} to Project Files`);
      return res.nodeId;
    },
    []
  );

  /** Exports the active circuit file to disk using File Settings default format. */
  const downloadActiveCtFile = useCallback(
    (circuit: CircuitData) => {
      const activeNode = projectRef.current.activeTabId
        ? projectRef.current.nodes[projectRef.current.activeTabId]
        : undefined;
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
      if (projectRef.current.activeTabId) {
        setDirtyTabIds((prev) => {
          const next = new Set(prev);
          next.delete(projectRef.current.activeTabId!);
          return next;
        });
      }
      callbacksRef.current.onStatus(`Saved FluidSIM circuit ${downloadName}`);
    },
    [defaultCircuitFormat]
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

      const activeNode = projectRef.current.activeTabId
        ? projectRef.current.nodes[projectRef.current.activeTabId]
        : undefined;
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
          if (projectRef.current.activeTabId) {
            setDirtyTabIds((prev) => {
              const next = new Set(prev);
              next.delete(projectRef.current.activeTabId!);
              return next;
            });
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
    [activeAddons.disk_fs_bridge, defaultCircuitFormat, downloadActiveCtFile]
  );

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
            const rawLoadedProject = importPrjArchive(buf, file.name);
            const active = rawLoadedProject.activeTabId
              ? rawLoadedProject.nodes[rawLoadedProject.activeTabId]
              : Object.values(rawLoadedProject.nodes).find((n) => n.kind === 'circuit');
            const loadedProject =
              active?.kind === 'circuit' && rawLoadedProject.recentCircuitIds === undefined
                ? recordRecentCircuit(rawLoadedProject, active.id)
                : rawLoadedProject;
            setProject(loadedProject);
            projectRef.current = loadedProject;
            if (active?.kind === 'circuit' && active.circuitData) {
              callbacksRef.current.onOpenCircuit(
                active.circuitData,
                active.simMode ?? active.circuitData.mode ?? 'hydraulic',
                active.id
              );
            }
            callbacksRef.current.onStatus(`Opened FluidSIM project ${loadedProject.fileName}`);
          } else if (lower.endsWith('.plc')) {
            const text = await file.text();
            const parsedPlc = parsePlcFile(text, file.name);
            if (!parsedPlc.ok) {
              callbacksRef.current.onStatus(`Failed to import ${file.name}: ${parsedPlc.error}`);
              continue;
            }
            const res = createPlcNode(
              projectRef.current,
              file.name,
              parsedPlc.program,
              targetFolderId ?? DEFAULT_FOLDER_IDS.plc,
              { plcSaved: true }
            );
            setProject(res.project);
            projectRef.current = res.project;
            callbacksRef.current.onOpenPlc?.(parsedPlc.program, res.nodeId);
            callbacksRef.current.onStatus(`Imported PLC program ${file.name}`);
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
            const { importCadFile } = await import('../core/cad/cadImporter');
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
    setDirtyPlcTabIds(new Set());
    const active = nextProject.activeTabId
      ? nextProject.nodes[nextProject.activeTabId]
      : Object.values(nextProject.nodes).find((n) => n.kind === 'circuit');
    const resolvedProject =
      active?.kind === 'circuit' && nextProject.recentCircuitIds === undefined
        ? recordRecentCircuit(nextProject, active.id)
        : nextProject;
    setProject(resolvedProject);
    projectRef.current = resolvedProject;
    setSelectedCadId(null);
    setDirtyTabIds(new Set());
    if (active?.kind === 'circuit' && active.circuitData) {
      callbacksRef.current.onOpenCircuit(
        active.circuitData,
        active.simMode ?? active.circuitData.mode ?? 'hydraulic',
        active.id
      );
    }
    const activePlc = nextProject.activePlcTabId
      ? nextProject.nodes[nextProject.activePlcTabId]
      : Object.values(nextProject.nodes).find((n) => n.kind === 'plc');
    if (activePlc?.kind === 'plc' && activePlc.plcProgram) {
      callbacksRef.current.onOpenPlc?.(activePlc.plcProgram, activePlc.id);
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

  const clearRecentFiles = useCallback(() => {
    setProject((prev) => clearRecentCircuits(prev));
    callbacksRef.current.onStatus('Cleared recent circuits list');
  }, []);

  const savePcbDocument = useCallback((sourceCircuitId: string, document: PcbDocument) => {
    setProject((prev) => ({
      ...prev,
      pcbDocuments: { ...prev.pcbDocuments, [sourceCircuitId]: document },
      updatedAt: new Date().toISOString(),
    }));
  }, []);

  return {
    project,
    savePcbDocument,
    cadModels,
    dirtyTabIds,
    dirtyPlcTabIds,
    isAutoSaving,
    selectedCadId,
    setSelectedCadId,
    openCircuitTab,
    openPresetTabs,
    closeCircuitTab,
    syncActiveCircuit,
    createNewCircuitFile,
    openPlcTab,
    closePlcTab,
    syncActivePlc,
    createNewPlcFile,
    saveActivePlc,
    downloadActivePlcFile,
    createNewFolder,
    renameNode,
    deleteNode,
    duplicateNode,
    addCadModel,
    updateCadModel,
    saveTelemetryCsv,
    downloadActiveCtFile,
    saveActiveToDiskHandle,
    downloadProjectPrj,
    importFilesFromDisk,
    replaceProject,
    resetToDefaultWorkspace,
    renameProject,
    clearRecentFiles,
  };
}
