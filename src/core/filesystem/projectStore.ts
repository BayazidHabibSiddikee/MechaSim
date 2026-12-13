import { CIRCUIT_PRESETS, CircuitPreset, PNEUMATIC_CONTROL_PRESET_IDS } from '../../presets/circuits';
import { CircuitData, SimMode } from '../../types/circuit';
import { PLCProgram } from '../../plc/types';
import { PLC_TEMPLATES } from '../../plc/editorUtils';
import { createBlankPlcProgram } from '../../plc/buildPlc';
import { ImportedCadModel } from '../cad/types';
import { FluidSimProject, FsNode } from './types';
import {
  sanitizeBrowserStorageValue,
  serializeBrowserStorageValue,
} from '../../utils/browserStoragePolicy';

const DB_NAME = 'FluidSimStudioFS';
const DB_VERSION = 1;
const STORE_NAME = 'projects';
const ACTIVE_KEY = 'active_project_v1';
const FALLBACK_LS_KEY = 'fluidsim_studio_project_v1';

export const DEFAULT_FOLDER_IDS = {
  circuits: 'dir_circuits',
  plc: 'dir_plc_programs',
  cad: 'dir_cad_models',
  exports: 'dir_exports',
} as const;

export const MAX_RECENT_CIRCUITS = 5;

/** Prepends a circuit node ID to project.recentCircuitIds (deduplicated, capped at limit). */
export function recordRecentCircuit(
  project: FluidSimProject,
  nodeId: string,
  limit = MAX_RECENT_CIRCUITS
): FluidSimProject {
  const node = project.nodes[nodeId];
  if (!node || node.kind !== 'circuit') return project;
  const existing = (project.recentCircuitIds ?? []).filter(
    (id) => id !== nodeId && project.nodes[id]?.kind === 'circuit'
  );
  const nextRecent = [nodeId, ...existing].slice(0, Math.max(1, limit));
  const cur = project.recentCircuitIds ?? [];
  if (cur.length === nextRecent.length && cur.every((id, i) => id === nextRecent[i])) {
    return project;
  }
  return {
    ...project,
    recentCircuitIds: nextRecent,
  };
}

/** Returns up to `limit` most recently opened valid circuit nodes, newest-first. */
export function getRecentCircuitNodes(
  project: FluidSimProject,
  limit = MAX_RECENT_CIRCUITS
): FsNode[] {
  const rawIds =
    project.recentCircuitIds !== undefined
      ? project.recentCircuitIds
      : project.activeTabId
        ? [project.activeTabId]
        : [];
  const seen = new Set<string>();
  const result: FsNode[] = [];
  for (const id of rawIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    const node = project.nodes[id];
    if (node && node.kind === 'circuit') {
      result.push(node);
      if (result.length >= limit) break;
    }
  }
  return result;
}

/** Clears the recent circuits list while keeping open tabs and files untouched. */
export function clearRecentCircuits(project: FluidSimProject): FluidSimProject {
  if (project.recentCircuitIds && project.recentCircuitIds.length === 0) return project;
  return {
    ...project,
    recentCircuitIds: [],
  };
}

export function makeNodeId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

function slugifyCtName(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  return `${base || 'circuit'}.ct`;
}

function buildPresetFsNode(preset: CircuitPreset, now: string, parentId: string): FsNode {
  const id = `ct_${preset.id}`;
  const jsonSize = JSON.stringify(preset.data).length;
  return {
    id,
    parentId,
    name: slugifyCtName(preset.title),
    kind: 'circuit',
    extension: '.ct',
    updatedAt: now,
    sizeBytes: jsonSize,
    simMode: preset.mode,
    circuitData: {
      ...preset.data,
      components: preset.data.components.map((c) => ({ ...c, properties: { ...c.properties } })),
      connections: preset.data.connections.map((c) => ({
        ...c,
        points: c.points.map((p) => ({ ...p })),
      })),
    },
  };
}

/** Ensures newly added starter presets exist in the project's Circuits folder without overwriting user edits. */
export function syncStarterPresetsIntoProject(project: FluidSimProject): FluidSimProject {
  const now = new Date().toISOString();
  let changed = false;
  const nextNodes: Record<string, FsNode> = { ...project.nodes };

  const circuitsFolderId =
    nextNodes[DEFAULT_FOLDER_IDS.circuits]?.kind === 'folder'
      ? DEFAULT_FOLDER_IDS.circuits
      : Object.values(nextNodes).find((n) => n.kind === 'folder' && n.name === 'Circuits')?.id ??
        DEFAULT_FOLDER_IDS.circuits;

  if (!nextNodes[circuitsFolderId]) {
    nextNodes[circuitsFolderId] = {
      id: circuitsFolderId,
      parentId: null,
      name: 'Circuits',
      kind: 'folder',
      updatedAt: now,
    };
    changed = true;
  }

  const plcFolderId =
    nextNodes[DEFAULT_FOLDER_IDS.plc]?.kind === 'folder'
      ? DEFAULT_FOLDER_IDS.plc
      : Object.values(nextNodes).find((n) => n.kind === 'folder' && n.name === 'PLC Programs')?.id ??
        DEFAULT_FOLDER_IDS.plc;

  if (!nextNodes[plcFolderId]) {
    nextNodes[plcFolderId] = {
      id: plcFolderId,
      parentId: null,
      name: 'PLC Programs',
      kind: 'folder',
      updatedAt: now,
    };
    changed = true;
  }

  let openPlcTabIds = Array.isArray(project.openPlcTabIds)
    ? project.openPlcTabIds.filter((id) => nextNodes[id]?.kind === 'plc')
    : [];
  let activePlcTabId =
    project.activePlcTabId && nextNodes[project.activePlcTabId]?.kind === 'plc'
      ? project.activePlcTabId
      : null;

  const existingPlcNodes = Object.values(nextNodes).filter((n) => n.kind === 'plc');
  if (existingPlcNodes.length === 0) {
    const starterProg = clonePlcProgram(PLC_TEMPLATES[0].program);
    const starterId = 'plc_starter_auto_dwell';
    nextNodes[starterId] = {
      id: starterId,
      parentId: plcFolderId,
      name: 'Auto_Cylinder_Dwell.plc',
      kind: 'plc',
      extension: '.plc',
      updatedAt: now,
      sizeBytes: JSON.stringify(starterProg).length,
      plcProgram: starterProg,
      plcSaved: true,
    };
    openPlcTabIds = [starterId];
    activePlcTabId = starterId;
    changed = true;
  } else {
    if (openPlcTabIds.length === 0) {
      openPlcTabIds = [existingPlcNodes[0].id];
      changed = true;
    }
    if (!activePlcTabId) {
      activePlcTabId = openPlcTabIds[0] ?? existingPlcNodes[0].id;
      changed = true;
    }
  }

  for (const preset of CIRCUIT_PRESETS) {
    const id = `ct_${preset.id}`;
    if (!nextNodes[id]) {
      nextNodes[id] = buildPresetFsNode(preset, now, circuitsFolderId);
      changed = true;
    }
  }

  if (!changed) return project;
  return {
    ...project,
    updatedAt: now,
    nodes: nextNodes,
    openPlcTabIds,
    activePlcTabId,
  };
}

function clonePlcProgram(program: PLCProgram): PLCProgram {
  return JSON.parse(JSON.stringify(program)) as PLCProgram;
}

/** Syncs starter presets and opens the requested preset IDs as tabs, activating activePresetId (or the first). */
export function openPresetsInProject(
  project: FluidSimProject,
  presetIds: readonly string[],
  activePresetId?: string
): FluidSimProject {
  const synced = syncStarterPresetsIntoProject(project);
  const validNodeIds = presetIds
    .map((id) => `ct_${id}`)
    .filter((nodeId) => synced.nodes[nodeId]?.kind === 'circuit');

  if (validNodeIds.length === 0) return synced;

  const openTabIds = [...synced.openTabIds];
  for (const nodeId of validNodeIds) {
    if (!openTabIds.includes(nodeId)) {
      openTabIds.push(nodeId);
    }
  }

  const desiredActiveId = activePresetId ? `ct_${activePresetId}` : validNodeIds[0];
  const activeTabId =
    synced.nodes[desiredActiveId]?.kind === 'circuit' ? desiredActiveId : validNodeIds[0];

  const withTabs: FluidSimProject = {
    ...synced,
    updatedAt: new Date().toISOString(),
    openTabIds,
    activeTabId,
  };
  return activeTabId ? recordRecentCircuit(withTabs, activeTabId) : withTabs;
}

/** Creates the default Festo FluidSIM-style project tree seeded with starter .ct circuits. */
export function createDefaultFluidSimProject(): FluidSimProject {
  const now = new Date().toISOString();
  const nodes: Record<string, FsNode> = {
    [DEFAULT_FOLDER_IDS.circuits]: {
      id: DEFAULT_FOLDER_IDS.circuits,
      parentId: null,
      name: 'Circuits',
      kind: 'folder',
      updatedAt: now,
    },
    [DEFAULT_FOLDER_IDS.plc]: {
      id: DEFAULT_FOLDER_IDS.plc,
      parentId: null,
      name: 'PLC Programs',
      kind: 'folder',
      updatedAt: now,
    },
    [DEFAULT_FOLDER_IDS.cad]: {
      id: DEFAULT_FOLDER_IDS.cad,
      parentId: null,
      name: 'CAD Models',
      kind: 'folder',
      updatedAt: now,
    },
    [DEFAULT_FOLDER_IDS.exports]: {
      id: DEFAULT_FOLDER_IDS.exports,
      parentId: null,
      name: 'Exports & Data',
      kind: 'folder',
      updatedAt: now,
    },
  };

  const starterPlc = clonePlcProgram(PLC_TEMPLATES[0].program);
  const starterPlcId = 'plc_starter_auto_dwell';
  nodes[starterPlcId] = {
    id: starterPlcId,
    parentId: DEFAULT_FOLDER_IDS.plc,
    name: 'Auto_Cylinder_Dwell.plc',
    kind: 'plc',
    extension: '.plc',
    updatedAt: now,
    sizeBytes: JSON.stringify(starterPlc).length,
    plcProgram: starterPlc,
    plcSaved: true,
  };

  let firstCircuitId: string | null = null;

  for (const preset of CIRCUIT_PRESETS) {
    const id = `ct_${preset.id}`;
    if (!firstCircuitId) firstCircuitId = id;
    nodes[id] = buildPresetFsNode(preset, now, DEFAULT_FOLDER_IDS.circuits);
  }

  // Keep a fresh workspace focused on one circuit. The full starter library remains
  // available in Examples and the project tree; opening every lab as a tab on first
  // launch overwhelms the tab bar and makes the active design hard to identify.
  const defaultPneumaticTab = PNEUMATIC_CONTROL_PRESET_IDS
    .map((id) => `ct_${id}`)
    .find((id) => Boolean(nodes[id]));
  const defaultOpenTabs = defaultPneumaticTab
    ? [defaultPneumaticTab]
    : firstCircuitId
      ? [firstCircuitId]
      : [];
  const defaultActiveTab = defaultOpenTabs[0] ?? firstCircuitId;

  return {
    id: 'prj_hydraulics_lab',
    name: 'Hydraulics_Lab',
    fileName: 'Hydraulics_Lab.prj',
    version: '1.0',
    createdAt: now,
    updatedAt: now,
    nodes,
    openTabIds: defaultOpenTabs,
    activeTabId: defaultActiveTab,
    openPlcTabIds: [starterPlcId],
    activePlcTabId: starterPlcId,
    recentCircuitIds: defaultActiveTab ? [defaultActiveTab] : [],
  };
}

/** Pure immutable filesystem operations (100% unit-testable without DOM or IndexedDB). */
export function createFolderNode(
  project: FluidSimProject,
  name: string,
  parentId: string | null
): { project: FluidSimProject; nodeId: string } {
  const cleanName = name.trim() || 'New_Folder';
  const nodeId = makeNodeId('dir');
  const now = new Date().toISOString();
  const node: FsNode = {
    id: nodeId,
    parentId,
    name: cleanName,
    kind: 'folder',
    updatedAt: now,
  };
  return {
    nodeId,
    project: {
      ...project,
      updatedAt: now,
      nodes: { ...project.nodes, [nodeId]: node },
    },
  };
}

export function createCircuitNode(
  project: FluidSimProject,
  fileName: string,
  circuitData: CircuitData,
  parentId: string | null = DEFAULT_FOLDER_IDS.circuits
): { project: FluidSimProject; nodeId: string } {
  const safeParent = parentId && project.nodes[parentId]?.kind === 'folder' ? parentId : null;
  const normalizedName = /\.(ct|json|fct)$/i.test(fileName.trim())
    ? fileName.trim()
    : `${fileName.trim() || 'untitled'}.ct`;
  const nodeId = makeNodeId('ct');
  const now = new Date().toISOString();
  const mode: SimMode =
    circuitData.mode === 'pneumatic'
      ? 'pneumatic'
      : circuitData.mode === 'electrical'
        ? 'electrical'
        : circuitData.mode === 'master'
          ? 'master'
          : 'hydraulic';
  const node: FsNode = {
    id: nodeId,
    parentId: safeParent,
    name: normalizedName,
    kind: 'circuit',
    extension: normalizedName.slice(normalizedName.lastIndexOf('.')).toLowerCase(),
    updatedAt: now,
    sizeBytes: JSON.stringify(circuitData).length,
    simMode: mode,
    circuitData: {
      ...circuitData,
      name: circuitData.name || normalizedName.replace(/\.(ct|json|fct)$/i, ''),
      mode,
    },
  };
  const openTabIds = project.openTabIds.includes(nodeId)
    ? project.openTabIds
    : [...project.openTabIds, nodeId];

  const nextProject = recordRecentCircuit(
    {
      ...project,
      updatedAt: now,
      nodes: { ...project.nodes, [nodeId]: node },
      openTabIds,
      activeTabId: nodeId,
    },
    nodeId
  );

  return {
    nodeId,
    project: nextProject,
  };
}

export function normalizePlcFileName(rawName: string): string {
  const trimmed = rawName.trim();
  if (!trimmed) return 'blank_plc.plc';
  return /\.(plc|ld\.json|json)$/i.test(trimmed) ? trimmed : `${trimmed}.plc`;
}

export function createPlcNode(
  project: FluidSimProject,
  fileName: string,
  plcProgram?: PLCProgram,
  parentId: string | null = DEFAULT_FOLDER_IDS.plc,
  options?: { plcSaved?: boolean }
): { project: FluidSimProject; nodeId: string } {
  const safeParent =
    parentId && project.nodes[parentId]?.kind === 'folder'
      ? parentId
      : project.nodes[DEFAULT_FOLDER_IDS.plc]?.kind === 'folder'
        ? DEFAULT_FOLDER_IDS.plc
        : null;
  const plcSaved = options?.plcSaved ?? false;
  const displayName = plcSaved ? normalizePlcFileName(fileName) : fileName.trim() || 'Blank PLC';
  const cleanTitle = displayName.replace(/\.(plc|ld\.json|json)$/i, '');
  const baseProg = plcProgram
    ? clonePlcProgram(plcProgram)
    : createBlankPlcProgram(cleanTitle);
  const programToStore: PLCProgram = {
    ...baseProg,
    name: cleanTitle || baseProg.name || 'Blank PLC',
  };
  const nodeId = makeNodeId('plc');
  const now = new Date().toISOString();
  const node: FsNode = {
    id: nodeId,
    parentId: safeParent,
    name: displayName,
    kind: 'plc',
    extension: '.plc',
    updatedAt: now,
    sizeBytes: JSON.stringify(programToStore).length,
    plcProgram: programToStore,
    plcSaved,
  };
  const existingOpenPlc = project.openPlcTabIds ?? [];
  const openPlcTabIds = existingOpenPlc.includes(nodeId)
    ? existingOpenPlc
    : [...existingOpenPlc, nodeId];

  return {
    nodeId,
    project: {
      ...project,
      updatedAt: now,
      nodes: { ...project.nodes, [nodeId]: node },
      openPlcTabIds,
      activePlcTabId: nodeId,
    },
  };
}

export function savePlcNode(
  project: FluidSimProject,
  nodeId: string,
  plcProgram: PLCProgram,
  newName?: string
): FluidSimProject {
  const existing = project.nodes[nodeId];
  if (!existing || existing.kind !== 'plc') return project;
  const now = new Date().toISOString();
  const nextName = newName ? normalizePlcFileName(newName) : normalizePlcFileName(existing.name);
  const cleanTitle = nextName.replace(/\.(plc|ld\.json|json)$/i, '');
  const storedProg: PLCProgram = {
    ...clonePlcProgram(plcProgram),
    name: cleanTitle || plcProgram.name,
  };
  return {
    ...project,
    updatedAt: now,
    nodes: {
      ...project.nodes,
      [nodeId]: {
        ...existing,
        name: nextName,
        extension: '.plc',
        updatedAt: now,
        sizeBytes: JSON.stringify(storedProg).length,
        plcProgram: storedProg,
        plcSaved: true,
      },
    },
  };
}

export function addCadAssetNode(
  project: FluidSimProject,
  cadModel: ImportedCadModel,
  parentId: string | null = DEFAULT_FOLDER_IDS.cad
): { project: FluidSimProject; nodeId: string } {
  const safeParent = parentId && project.nodes[parentId]?.kind === 'folder' ? parentId : null;
  const nodeId = cadModel.id;
  const now = new Date().toISOString();
  const extIdx = cadModel.fileName.lastIndexOf('.');
  const ext = extIdx >= 0 ? cadModel.fileName.slice(extIdx) : `.${cadModel.format}`;

  const node: FsNode = {
    id: nodeId,
    parentId: safeParent,
    name: cadModel.fileName,
    kind: 'cad',
    extension: ext,
    updatedAt: now,
    sizeBytes: cadModel.fileSize,
    cadModel,
  };

  return {
    nodeId,
    project: {
      ...project,
      updatedAt: now,
      nodes: { ...project.nodes, [nodeId]: node },
    },
  };
}

export function updateCadAssetInProject(
  project: FluidSimProject,
  cadId: string,
  updater: (model: ImportedCadModel) => ImportedCadModel
): FluidSimProject {
  const existing = project.nodes[cadId];
  if (!existing || existing.kind !== 'cad' || !existing.cadModel) return project;
  const updated = updater(existing.cadModel);
  const now = new Date().toISOString();
  return {
    ...project,
    updatedAt: now,
    nodes: {
      ...project.nodes,
      [cadId]: {
        ...existing,
        updatedAt: now,
        cadModel: updated,
      },
    },
  };
}

export function addTelemetryNode(
  project: FluidSimProject,
  fileName: string,
  content: string,
  parentId: string | null = DEFAULT_FOLDER_IDS.exports
): { project: FluidSimProject; nodeId: string } {
  const safeParent = parentId && project.nodes[parentId]?.kind === 'folder' ? parentId : null;
  const nodeId = makeNodeId('exp');
  const now = new Date().toISOString();
  const extIdx = fileName.lastIndexOf('.');
  const node: FsNode = {
    id: nodeId,
    parentId: safeParent,
    name: fileName,
    kind: 'telemetry',
    extension: extIdx >= 0 ? fileName.slice(extIdx).toLowerCase() : '.csv',
    updatedAt: now,
    sizeBytes: content.length,
    textContent: content,
  };
  return {
    nodeId,
    project: {
      ...project,
      updatedAt: now,
      nodes: { ...project.nodes, [nodeId]: node },
    },
  };
}

export function renameFsNode(
  project: FluidSimProject,
  nodeId: string,
  newName: string
): FluidSimProject {
  const node = project.nodes[nodeId];
  const trimmed = newName.trim();
  if (!node || !trimmed) return project;
  const now = new Date().toISOString();
  const updatedNode: FsNode = {
    ...node,
    name: trimmed,
    updatedAt: now,
    circuitData:
      node.kind === 'circuit' && node.circuitData
        ? { ...node.circuitData, name: trimmed.replace(/\.(ct|json|fct)$/i, '') }
        : node.circuitData,
    plcProgram:
      node.kind === 'plc' && node.plcProgram
        ? { ...node.plcProgram, name: trimmed.replace(/\.(plc|ld\.json|json)$/i, '') }
        : node.plcProgram,
    plcSaved: node.kind === 'plc' ? true : node.plcSaved,
    cadModel:
      node.kind === 'cad' && node.cadModel
        ? { ...node.cadModel, name: trimmed.replace(/\.[^.]+$/, ''), fileName: trimmed }
        : node.cadModel,
  };
  return {
    ...project,
    updatedAt: now,
    nodes: { ...project.nodes, [nodeId]: updatedNode },
  };
}

export function deleteFsNode(project: FluidSimProject, nodeId: string): FluidSimProject {
  if (!project.nodes[nodeId]) return project;
  // Collect node and all recursive children if folder
  const toDelete = new Set<string>([nodeId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const n of Object.values(project.nodes)) {
      if (n.parentId && toDelete.has(n.parentId) && !toDelete.has(n.id)) {
        toDelete.add(n.id);
        changed = true;
      }
    }
  }

  const nextNodes: Record<string, FsNode> = {};
  for (const [id, n] of Object.entries(project.nodes)) {
    if (!toDelete.has(id)) nextNodes[id] = n;
  }

  const nextOpenTabs = project.openTabIds.filter((id) => !toDelete.has(id));
  let nextActiveTab = project.activeTabId;
  if (nextActiveTab && toDelete.has(nextActiveTab)) {
    nextActiveTab = nextOpenTabs[nextOpenTabs.length - 1] ?? null;
  }
  const nextRecentCircuitIds = project.recentCircuitIds?.filter((id) => !toDelete.has(id));

  const nextOpenPlcTabs = (project.openPlcTabIds ?? []).filter((id) => !toDelete.has(id));
  let nextActivePlcTab = project.activePlcTabId ?? null;
  if (nextActivePlcTab && toDelete.has(nextActivePlcTab)) {
    nextActivePlcTab = nextOpenPlcTabs[nextOpenPlcTabs.length - 1] ?? null;
  }

  return {
    ...project,
    updatedAt: new Date().toISOString(),
    nodes: nextNodes,
    openTabIds: nextOpenTabs,
    activeTabId: nextActiveTab,
    openPlcTabIds: nextOpenPlcTabs,
    activePlcTabId: nextActivePlcTab,
    ...(nextRecentCircuitIds !== undefined ? { recentCircuitIds: nextRecentCircuitIds } : {}),
  };
}

export function duplicateFsNode(
  project: FluidSimProject,
  nodeId: string
): { project: FluidSimProject; newNodeId: string | null } {
  const src = project.nodes[nodeId];
  if (!src || src.kind === 'folder') return { project, newNodeId: null };
  const dot = src.name.lastIndexOf('.');
  const copyName =
    dot > 0 ? `${src.name.slice(0, dot)}_copy${src.name.slice(dot)}` : `${src.name}_copy`;
  const newNodeId = makeNodeId(
    src.kind === 'circuit' ? 'ct' : src.kind === 'plc' ? 'plc' : src.kind === 'cad' ? 'cad' : 'exp'
  );
  const now = new Date().toISOString();

  const cloned: FsNode = {
    ...src,
    id: newNodeId,
    name: copyName,
    updatedAt: now,
    circuitData: src.circuitData
      ? {
          ...src.circuitData,
          name: copyName.replace(/\.(ct|json|fct)$/i, ''),
          components: src.circuitData.components.map((c) => ({
            ...c,
            properties: { ...c.properties },
          })),
          connections: src.circuitData.connections.map((c) => ({
            ...c,
            points: c.points.map((p) => ({ ...p })),
          })),
        }
      : undefined,
    plcProgram: src.plcProgram
      ? {
          ...clonePlcProgram(src.plcProgram),
          name: copyName.replace(/\.(plc|ld\.json|json)$/i, ''),
        }
      : undefined,
    cadModel: src.cadModel
      ? {
          ...src.cadModel,
          id: newNodeId,
          name: copyName.replace(/\.[^.]+$/, ''),
          fileName: copyName,
          transform: { ...src.cadModel.transform, x: src.cadModel.transform.x + 1.2 },
        }
      : undefined,
  };

  return {
    newNodeId,
    project: {
      ...project,
      updatedAt: now,
      nodes: { ...project.nodes, [newNodeId]: cloned },
    },
  };
}

export function getChildNodes(project: FluidSimProject, parentId: string | null): FsNode[] {
  return Object.values(project.nodes)
    .filter((n) => n.parentId === parentId)
    .sort((a, b) => {
      if (a.kind === 'folder' && b.kind !== 'folder') return -1;
      if (a.kind !== 'folder' && b.kind === 'folder') return 1;
      return a.name.localeCompare(b.name);
    });
}

export function getAllCadModels(project: FluidSimProject): ImportedCadModel[] {
  return Object.values(project.nodes)
    .filter((n): n is FsNode & { cadModel: ImportedCadModel } => n.kind === 'cad' && Boolean(n.cadModel))
    .map((n) => n.cadModel);
}

// --- IndexedDB Persistence (with graceful localStorage fallback) ---

function openFsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadPersistedProject(): Promise<FluidSimProject | null> {
  try {
    const db = await openFsDb();
    const res = await new Promise<FluidSimProject | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(ACTIVE_KEY);
      req.onsuccess = () => resolve((req.result as FluidSimProject | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (res && res.nodes && Object.keys(res.nodes).length > 0) return res;
  } catch {
    // Fallback to localStorage
  }

  try {
    const raw = window.localStorage.getItem(FALLBACK_LS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as FluidSimProject;
      if (parsed && parsed.nodes && Object.keys(parsed.nodes).length > 0) return parsed;
    }
  } catch {
    // Ignore storage errors
  }

  return null;
}

export async function savePersistedProject(project: FluidSimProject): Promise<void> {
  try {
    const db = await openFsDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(sanitizeBrowserStorageValue(project), ACTIVE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return;
  } catch {
    // Fallback to localStorage (only when payload fits)
  }

  try {
    const serialized = serializeBrowserStorageValue(project);
    if (serialized.length < 3_500_000) {
      window.localStorage.setItem(FALLBACK_LS_KEY, serialized);
    }
  } catch {
    // Ignore quota errors
  }
}
