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
import { triggerBinaryDownload, triggerTextDownload } from '../utils/download';
import {
  DEFAULT_FOLDER_IDS,
  addCadAssetNode,
  addTelemetryNode,
  clearRecentCircuits,
  createCircuitNode,
  createDefaultFluidSimProject,
  createFolderNode,
  deleteFsNode,
  duplicateFsNode,
  getAllCadModels,
  loadPersistedProject,
  openPresetsInProject,
  recordRecentCircuit,
  renameFsNode,
  savePersistedProject,
  syncStarterPresetsIntoProject,
  updateCadAssetInProject,
} from '../core/filesystem/projectStore';
import { FluidSimProject, FsNode } from '../core/filesystem/types';
import { PNEUMATIC_CONTROL_PRESET_IDS } from '../presets/circuits';

const PNEU_LABS_AUTO_OPEN_KEY = 'fluidsim_opened_pneu_control_labs_v2';

import {
  FileSettings,
  FileSystemAddonId,
  createDefaultEnabledAddons,
  resolveFileSupportStatus,
} from '../core/workspace/workspaceSettings';
import { importKiCadPcb, importKiCadSchematic } from '../core/ecad/kicadBridge';
import { importSpiceNetlistToCircuit } from '../core/ecad/spiceBridge';
import { importEdifToCircuit } from '../core/ecad/edifExporter';
import type { PcbLayoutResult } from '../engine/ultiboardPcbEngine';

export interface UseProjectFilesystemOptions {
  onOpenCircuit: (data: CircuitData, mode: SimMode, nodeId: string) => void;
  onOpenKiCadPcb?: (pcbLayout: PcbLayoutResult, boardTitle: string) => void;
  onStatus: (msg: string) => void;
  fileSettings?: Partial<FileSettings>;
  enabledAddons?: Record<FileSystemAddonId, boolean>;
}

export function useProjectFilesystem({
  onOpenCircuit,
  onOpenKiCadPcb,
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

  const callbacksRef = useRef({ onOpenCircuit, onOpenKiCadPcb, onStatus });
  callbacksRef.current = { onOpenCircuit, onOpenKiCadPcb, onStatus };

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
      triggerTextDownload(ctText, downloadName, 'application/octet-stream');
      if (projectRef.current.activeTabId) {
        setDirtyTabIds((prev) => {
          const next = new Set(prev);
          next.delete(projectRef.current.activeTabId!);
          return next;
        });
      }
      callbacksRef.current.onStatus(`Downloaded circuit file ${downloadName}`);
    },
    [defaultCircuitFormat]
  );

  /** Downloads a specific circuit node (.ct / .json / .fct) from the Project Explorer. */
  const downloadCircuitNode = useCallback(
    (nodeId: string, activeOverride?: CircuitData): boolean => {
      const node = projectRef.current.nodes[nodeId];
      if (!node || node.kind !== 'circuit') return false;
      const circuit =
        nodeId === projectRef.current.activeTabId && activeOverride
          ? activeOverride
          : node.circuitData;
      if (!circuit) return false;
      const ext = defaultCircuitFormat;
      const downloadName = /\.(ct|json|fct)$/i.test(node.name) ? node.name : `${node.name}${ext}`;
      const ok = triggerTextDownload(
        serializeCtFile(circuit),
        downloadName,
        'application/octet-stream'
      );
      if (ok) {
        if (nodeId === projectRef.current.activeTabId) {
          setDirtyTabIds((prev) => {
            const next = new Set(prev);
            next.delete(nodeId);
            return next;
          });
        }
        callbacksRef.current.onStatus(`Downloaded circuit file ${downloadName}`);
      }
      return ok;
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

  /** Exports the entire MechaSim project workspace as a real .prj ZIP archive. */
  const downloadProjectPrj = useCallback(() => {
    const bytes = exportPrjArchive(projectRef.current);
    const prjFilename = projectRef.current.fileName.endsWith('.prj')
      ? projectRef.current.fileName
      : `${projectRef.current.name}.prj`;
    triggerBinaryDownload(bytes, prjFilename, 'application/octet-stream');
    setDirtyTabIds(new Set());
    callbacksRef.current.onStatus(`Exported MechaSim project archive ${prjFilename}`);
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
          } else if (lower.endsWith('.kicad_pcb')) {
            const text = await file.text();
            const fallbackTitle = file.name.replace(/\.[^.]+$/, '') || 'Imported KiCad PCB';
            const impPcb = importKiCadPcb(text, fallbackTitle);
            callbacksRef.current.onOpenKiCadPcb?.(impPcb.layout, impPcb.boardTitle);
            callbacksRef.current.onStatus(
              `Opened KiCad PCB "${impPcb.boardTitle}" (${impPcb.footprintCount} footprints, ${impPcb.traceCount} traces)`
            );
          } else if (
            lower.endsWith('.kicad_sch') ||
            lower.endsWith('.edf') ||
            lower.endsWith('.edif') ||
            lower.endsWith('.cir') ||
            lower.endsWith('.sp') ||
            lower.endsWith('.net') ||
            lower.endsWith('.spice')
          ) {
            const text = await file.text();
            const baseTitle = file.name.replace(/\.[^.]+$/, '') || 'Imported ECAD';
            const imported = lower.endsWith('.kicad_sch')
              ? importKiCadSchematic(text)
              : lower.endsWith('.edf') || lower.endsWith('.edif')
                ? importEdifToCircuit(text)
                : importSpiceNetlistToCircuit(text, baseTitle);
            const circuit: CircuitData = {
              ...imported.circuit,
              name: imported.circuit.name || baseTitle,
              mode: imported.circuit.mode ?? 'electrical',
            };
            const res = createCircuitNode(
              projectRef.current,
              file.name,
              circuit,
              targetFolderId ?? DEFAULT_FOLDER_IDS.circuits
            );
            setProject(res.project);
            projectRef.current = res.project;
            importedCircuitIds.push(res.nodeId);
            callbacksRef.current.onOpenCircuit(
              circuit,
              circuit.mode ?? 'electrical',
              res.nodeId
            );
            callbacksRef.current.onStatus(
              `Imported ${file.name} (${imported.componentCount} parts, ${imported.connectionCount} wires)`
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

  return {
    project,
    cadModels,
    dirtyTabIds,
    isAutoSaving,
    selectedCadId,
    setSelectedCadId,
    openCircuitTab,
    openPresetTabs,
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
    downloadCircuitNode,
    saveActiveToDiskHandle,
    downloadProjectPrj,
    importFilesFromDisk,
    replaceProject,
    resetToDefaultWorkspace,
    renameProject,
    clearRecentFiles,
  };
}
