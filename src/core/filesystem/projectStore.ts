import { CIRCUIT_PRESETS } from '../../presets/circuits';
import { CircuitData, SimMode } from '../../types/circuit';
import { ImportedCadModel } from '../cad/types';
import { FluidSimProject, FsNode } from './types';

const DB_NAME = 'FluidSimStudioFS';
const DB_VERSION = 1;
const STORE_NAME = 'projects';
const ACTIVE_KEY = 'active_project_v1';
const FALLBACK_LS_KEY = 'fluidsim_studio_project_v1';

export const DEFAULT_FOLDER_IDS = {
  circuits: 'dir_circuits',
  cad: 'dir_cad_models',
  exports: 'dir_exports',
} as const;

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

/** Creates the default Festo FluidSIM-style project tree seeded with the 5 starter .ct circuits. */
export function createDefaultFluidSimProject(): FluidSimProject {
  const now = new Date().toISOString();
  const nodes: Record<string, FsNode> = {
    [DEFAULT_FOLDER_IDS.circuits]: {
      id: DEFAULT_FOLDER_IDS.circuits,
      parentId: null,
      name: 'Circuits',
      kind: 'folder',
      createdAt: now,
      updatedAt: now,
    },
    [DEFAULT_FOLDER_IDS.cad]: {
      id: DEFAULT_FOLDER_IDS.cad,
      parentId: null,
      name: 'CAD Models',
      kind: 'folder',
      createdAt: now,
      updatedAt: now,
    },
    [DEFAULT_FOLDER_IDS.exports]: {
      id: DEFAULT_FOLDER_IDS.exports,
      parentId: null,
      name: 'Exports & Data',
      kind: 'folder',
      createdAt: now,
      updatedAt: now,
    },
  };

  let firstCircuitId: string | null = null;

  for (const preset of CIRCUIT_PRESETS) {
    const id = `ct_${preset.id}`;
    if (!firstCircuitId) firstCircuitId = id;
    const jsonSize = JSON.stringify(preset.data).length;
    nodes[id] = {
      id,
      parentId: DEFAULT_FOLDER_IDS.circuits,
      name: slugifyCtName(preset.title),
      kind: 'circuit',
      extension: '.ct',
      createdAt: now,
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

  return {
    id: 'prj_hydraulics_lab',
    name: 'Hydraulics_Lab',
    fileName: 'Hydraulics_Lab.prj',
    version: '1.0',
    createdAt: now,
    updatedAt: now,
    nodes,
    openTabIds: firstCircuitId ? [firstCircuitId] : [],
    activeTabId: firstCircuitId,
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
    createdAt: now,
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
    createdAt: now,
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

  return {
    nodeId,
    project: {
      ...project,
      updatedAt: now,
      nodes: { ...project.nodes, [nodeId]: node },
      openTabIds,
      activeTabId: nodeId,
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
    createdAt: now,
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

export function setCircuitNodeThumbnail(
  project: FluidSimProject,
  nodeId: string,
  thumbnailDataUrl: string
): FluidSimProject {
  const existing = project.nodes[nodeId];
  if (!existing || existing.kind !== 'circuit' || !thumbnailDataUrl) return project;
  if (existing.thumbnailDataUrl === thumbnailDataUrl) return project;
  return {
    ...project,
    nodes: {
      ...project.nodes,
      [nodeId]: {
        ...existing,
        thumbnailDataUrl,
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
    createdAt: now,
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
    createdAt: node.createdAt || node.updatedAt || now,
    updatedAt: now,
    circuitData:
      node.kind === 'circuit' && node.circuitData
        ? { ...node.circuitData, name: trimmed.replace(/\.(ct|json|fct)$/i, '') }
        : node.circuitData,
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

  return {
    ...project,
    updatedAt: new Date().toISOString(),
    nodes: nextNodes,
    openTabIds: nextOpenTabs,
    activeTabId: nextActiveTab,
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
  const newNodeId = makeNodeId(src.kind === 'circuit' ? 'ct' : src.kind === 'cad' ? 'cad' : 'exp');
  const now = new Date().toISOString();

  const cloned: FsNode = {
    ...src,
    id: newNodeId,
    name: copyName,
    createdAt: now,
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

export type ProjectNodeSortBy = 'name' | 'updatedAt' | 'createdAt';

export function getChildNodes(
  project: FluidSimProject,
  parentId: string | null,
  sortBy: ProjectNodeSortBy = 'name'
): FsNode[] {
  return Object.values(project.nodes)
    .filter((n) => n.parentId === parentId)
    .sort((a, b) => {
      if (a.kind === 'folder' && b.kind !== 'folder') return -1;
      if (a.kind !== 'folder' && b.kind === 'folder') return 1;
      if (a.kind !== 'folder' && sortBy !== 'name') {
        const aRaw = sortBy === 'createdAt' ? (a.createdAt || a.updatedAt) : a.updatedAt;
        const bRaw = sortBy === 'createdAt' ? (b.createdAt || b.updatedAt) : b.updatedAt;
        const aMs = Date.parse(aRaw) || 0;
        const bMs = Date.parse(bRaw) || 0;
        if (bMs !== aMs) return bMs - aMs;
      }
      return a.name.localeCompare(b.name);
    });
}

export function normalizeProjectTimestamps(project: FluidSimProject): FluidSimProject {
  const fallbackNow = project.createdAt || project.updatedAt || new Date().toISOString();
  let changed = false;
  const normalizedNodes: Record<string, FsNode> = {};
  for (const [id, node] of Object.entries(project.nodes)) {
    const resolvedCreated = node.createdAt || node.updatedAt || fallbackNow;
    const resolvedUpdated = node.updatedAt || resolvedCreated;
    if (resolvedCreated !== node.createdAt || resolvedUpdated !== node.updatedAt) {
      changed = true;
      normalizedNodes[id] = {
        ...node,
        createdAt: resolvedCreated,
        updatedAt: resolvedUpdated,
      };
    } else {
      normalizedNodes[id] = node;
    }
  }
  if (!changed) return project;
  return {
    ...project,
    createdAt: project.createdAt || fallbackNow,
    updatedAt: project.updatedAt || fallbackNow,
    nodes: normalizedNodes,
  };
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
    if (res && res.nodes && Object.keys(res.nodes).length > 0) {
      return normalizeProjectTimestamps(res);
    }
  } catch {
    // Fallback to localStorage
  }

  try {
    const raw = window.localStorage.getItem(FALLBACK_LS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as FluidSimProject;
      if (parsed && parsed.nodes && Object.keys(parsed.nodes).length > 0) {
        return normalizeProjectTimestamps(parsed);
      }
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
      tx.objectStore(STORE_NAME).put(project, ACTIVE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return;
  } catch {
    // Fallback to localStorage (only when payload fits)
  }

  try {
    const serialized = JSON.stringify(project);
    if (serialized.length < 3_500_000) {
      window.localStorage.setItem(FALLBACK_LS_KEY, serialized);
    }
  } catch {
    // Ignore quota errors
  }
}
