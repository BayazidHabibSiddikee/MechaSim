import { useCallback, useRef, useState } from 'react';
import {
  CircuitComponent,
  CircuitConnection,
  Point,
  WorldPort,
} from '../types/circuit';
import {
  DIGITAL_TYPES,
  ELECTRICAL_TYPES,
  SYMBOL_MAP,
  findPortOnComponent,
  routeOrthogonalWire,
} from '../symbols/catalog';
import { FluidSimEngine } from '../engine/simulation';
import { detectConnectionFault } from '../engine/validator';
import { soundFX } from '../utils/sound';
import { buildSensorTypeSwap, remapSwappedComponentPorts } from '../utils/sensorHelpers';
import { buildManualOrthogonalPath, snapCoord } from '../utils/wireRouter';
import { normalizeHexColor } from '../utils/wireVisuals';
import { ComponentGeometry, transformCustomWirePoints } from '../utils/marqueeSelection';
import {
  applyGroupComponents,
  applyRenameComponentGroup,
  applyUngroupComponents,
  pruneSingletonGroups,
} from '../utils/componentGroups';
import {
  AlignComponentsOptions,
  AlignmentAxis,
  alignSelectedComponents,
} from '../utils/componentAlignment';
import {
  AutoLayoutOptions,
  autoLayoutSelectedComponents,
} from '../utils/autoLayout';

export interface WireRouteOptions {
  waypoints?: Point[];
  fromJunction?: Point;
  toJunction?: Point;
}

export interface CircuitSnapshot {
  components: CircuitComponent[];
  connections: CircuitConnection[];
}

export type HistoryEntryAction =
  | 'initial'
  | 'place'
  | 'delete'
  | 'move'
  | 'rotate'
  | 'resize'
  | 'wire'
  | 'property'
  | 'duplicate'
  | 'group'
  | 'edit';

export interface HistoryEntryMeta {
  id: string;
  label: string;
  action: HistoryEntryAction;
  timestamp: string;
  compCount: number;
  connCount: number;
}

export interface HistoryTimelineEntry extends HistoryEntryMeta {
  index: number;
  isCurrent: boolean;
  isPast: boolean;
  isFuture: boolean;
  componentCount?: number;
  connectionCount?: number;
}

export interface HistoryState {
  present: CircuitSnapshot;
  past: CircuitSnapshot[];
  future: CircuitSnapshot[];
  presentMeta?: HistoryEntryMeta;
  pastMeta?: HistoryEntryMeta[];
  futureMeta?: HistoryEntryMeta[];
}

const MAX_HISTORY = 50;

export function cloneCircuit(
  components: CircuitComponent[],
  connections: CircuitConnection[]
): CircuitSnapshot {
  return {
    components: components.map((c) => ({ ...c, properties: { ...c.properties } })),
    connections: connections.map((c) => ({
      ...c,
      points: c.points.map((p) => ({ ...p })),
      ...(c.waypoints ? { waypoints: c.waypoints.map((p) => ({ ...p })) } : {}),
      ...(c.from_junction ? { from_junction: { ...c.from_junction } } : {}),
      ...(c.to_junction ? { to_junction: { ...c.to_junction } } : {}),
    })),
  };
}

export function rebuildConnections(
  components: CircuitComponent[],
  connections: CircuitConnection[],
  gridSize = 20
): CircuitConnection[] {
  const compMap = new Map(components.map((c) => [c.id, c]));
  return connections.map((conn) => {
    const fc = compMap.get(conn.from_component);
    const tc = compMap.get(conn.to_component);
    if (!fc || !tc) return conn;
    const fp = findPortOnComponent(fc, conn.from_port);
    const tp = findPortOnComponent(tc, conn.to_port);
    if (!fp || !tp) return conn;

    const hasCustomRouting =
      Boolean(conn.waypoints && conn.waypoints.length > 0) ||
      Boolean(conn.from_junction) ||
      Boolean(conn.to_junction);

    const startPos = conn.from_junction ?? fp.pos;
    const endPos = conn.to_junction ?? tp.pos;
    const startSide = conn.from_junction ? undefined : fp.side;
    const endSide = conn.to_junction ? undefined : tp.side;

    return {
      ...conn,
      from_port: fp.label,
      to_port: tp.label,
      points: hasCustomRouting
        ? buildManualOrthogonalPath(startPos, conn.waypoints ?? [], endPos, startSide, endSide)
        : routeOrthogonalWire(fp.pos, tp.pos, fp.side, tp.side, components, gridSize),
    };
  });
}

function makeId(prefix: string) {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

function shiftCustomWireGeometry(
  connections: CircuitConnection[],
  fromComps: CircuitComponent[],
  toComps: CircuitComponent[],
  movedIds: Set<string>
): CircuitConnection[] {
  if (movedIds.size < 2) return connections;
  const fromMap = new Map(fromComps.map((c) => [c.id, c]));
  const toMap = new Map(toComps.map((c) => [c.id, c]));
  return connections.map((conn) => {
    if (!movedIds.has(conn.from_component) || !movedIds.has(conn.to_component)) {
      return conn;
    }
    const f1 = fromMap.get(conn.from_component);
    const f2 = toMap.get(conn.from_component);
    const t1 = fromMap.get(conn.to_component);
    const t2 = toMap.get(conn.to_component);
    if (!f1 || !f2 || !t1 || !t2) return conn;
    const dxF = f2.x - f1.x;
    const dyF = f2.y - f1.y;
    const dxT = t2.x - t1.x;
    const dyT = t2.y - t1.y;
    if (dxF !== dxT || dyF !== dyT || (dxF === 0 && dyF === 0)) return conn;
    return {
      ...conn,
      ...(conn.waypoints
        ? { waypoints: conn.waypoints.map((p) => ({ x: p.x + dxF, y: p.y + dyF })) }
        : {}),
      ...(conn.from_junction
        ? { from_junction: { x: conn.from_junction.x + dxF, y: conn.from_junction.y + dyF } }
        : {}),
      ...(conn.to_junction
        ? { to_junction: { x: conn.to_junction.x + dxF, y: conn.to_junction.y + dyF } }
        : {}),
    };
  });
}

/** Pure helper: sets or clears manual waypoints on a single connection. */
export function applyConnectionWaypoints(
  connections: CircuitConnection[],
  connId: string,
  waypoints: Point[] | undefined
): CircuitConnection[] {
  const normalized =
    waypoints && waypoints.length > 0 ? waypoints.map((p) => ({ ...p })) : undefined;
  return connections.map((conn) => {
    if (conn.id !== connId) return conn;
    if (normalized) {
      return { ...conn, waypoints: normalized };
    }
    const { waypoints: _removed, ...rest } = conn;
    return rest;
  });
}

/** Pure helper: sets or clears manual wire color across one or more connections. */
export function applyConnectionColor(
  connections: CircuitConnection[],
  connIds: string[],
  color: string | undefined
): CircuitConnection[] {
  if (connIds.length === 0) return connections;
  const idSet = new Set(connIds);
  const normalized = color ? normalizeHexColor(color) ?? undefined : undefined;
  return connections.map((conn) => {
    if (!idSet.has(conn.id)) return conn;
    if (normalized) {
      return { ...conn, color: normalized };
    }
    const { color: _removed, ...rest } = conn;
    return rest;
  });
}

/** Pure helper: sets, shifts, or clears zIndex layer order on a connection. */
export function applyConnectionZIndex(
  connections: CircuitConnection[],
  connId: string,
  target: number | 'front' | 'back' | 'forward' | 'backward' | undefined
): CircuitConnection[] {
  const targetConn = connections.find((c) => c.id === connId);
  if (!targetConn) return connections;

  const curZ = targetConn.zIndex ?? 0;
  const allZ = connections.map((c) => c.zIndex ?? 0);
  const maxZ = allZ.length > 0 ? Math.max(...allZ) : 0;
  const minZ = allZ.length > 0 ? Math.min(...allZ) : 0;

  let nextZ: number | undefined;
  if (typeof target === 'number') {
    nextZ = Math.round(target);
  } else if (target === 'front') {
    nextZ = maxZ + 1;
  } else if (target === 'back') {
    nextZ = minZ - 1;
  } else if (target === 'forward') {
    nextZ = curZ + 1;
  } else if (target === 'backward') {
    nextZ = curZ - 1;
  } else {
    nextZ = undefined;
  }

  return connections.map((c) => {
    if (c.id !== connId) return c;
    const copy = { ...c };
    if (nextZ === undefined || nextZ === 0) {
      delete copy.zIndex;
    } else {
      copy.zIndex = nextZ;
    }
    return copy;
  });
}

/** Pure helper: applies position, size, and rotation transforms to matching components. */
export function applyComponentTransforms(
  components: CircuitComponent[],
  transforms: Record<string, ComponentGeometry>
): CircuitComponent[] {
  return components.map((c) => {
    const t = transforms[c.id];
    if (!t) return c;
    return {
      ...c,
      x: t.x,
      y: t.y,
      width: t.width,
      height: t.height,
      rotation: t.rotation,
    };
  });
}

/** Pure helper: removes all selected components (plus attached wires) and all selected wires atomically. */
export function applyDeleteSelection(
  snapshot: CircuitSnapshot,
  compIds: string[],
  connIds: string[]
): { next: CircuitSnapshot; deletedComps: number; deletedConns: number } {
  const compSet = new Set(compIds);
  const connSet = new Set(connIds);
  const filteredComps = snapshot.components.filter((c) => !compSet.has(c.id));
  const nextComps = pruneSingletonGroups(filteredComps);
  const nextConns = snapshot.connections.filter(
    (c) =>
      !connSet.has(c.id) &&
      !compSet.has(c.from_component) &&
      !compSet.has(c.to_component)
  );
  return {
    next: { components: nextComps, connections: nextConns },
    deletedComps: snapshot.components.length - filteredComps.length,
    deletedConns: snapshot.connections.length - nextConns.length,
  };
}

/** Pure helper: duplicates selected components and any internal connections between them. */
export function applyDuplicateSelection(
  snapshot: CircuitSnapshot,
  compIds: string[],
  offsetX = 40,
  offsetY = 40
): { next: CircuitSnapshot; newCompIds: string[]; newConnIds: string[] } {
  const compSet = new Set(compIds);
  const idMap = new Map<string, string>();
  const copiedComps: CircuitComponent[] = [];
  const typeCount = new Map<string, number>();

  for (const c of snapshot.components) {
    typeCount.set(c.type, (typeCount.get(c.type) ?? 0) + 1);
  }

  // Determine which bound component groups are completely duplicated vs partially duplicated
  const groupTotalCounts = new Map<string, number>();
  const groupSelectedCounts = new Map<string, number>();
  for (const c of snapshot.components) {
    if (!c.groupId) continue;
    groupTotalCounts.set(c.groupId, (groupTotalCounts.get(c.groupId) ?? 0) + 1);
    if (compSet.has(c.id)) {
      groupSelectedCounts.set(c.groupId, (groupSelectedCounts.get(c.groupId) ?? 0) + 1);
    }
  }
  const clonedGroupIdMap = new Map<string, { id: string; name: string }>();
  for (const [gid, selCount] of groupSelectedCounts.entries()) {
    const totalCount = groupTotalCounts.get(gid) ?? 0;
    if (selCount >= 2 && selCount === totalCount) {
      const sample = snapshot.components.find((c) => c.groupId === gid);
      const baseName = sample?.groupName || 'Group';
      clonedGroupIdMap.set(gid, {
        id: makeId('grp'),
        name: `${baseName} (Copy)`,
      });
    }
  }

  for (const source of snapshot.components) {
    if (!compSet.has(source.id)) continue;
    const def = SYMBOL_MAP[source.type];
    const nextIdx = (typeCount.get(source.type) ?? 0) + 1;
    typeCount.set(source.type, nextIdx);
    const newId = makeId('c');
    idMap.set(source.id, newId);

    const clonedGroup = source.groupId ? clonedGroupIdMap.get(source.groupId) : undefined;
    const { groupId: _oldGid, groupName: _oldGname, ...restSource } = source;
    copiedComps.push({
      ...restSource,
      id: newId,
      name: `${def?.shortName ?? source.type} ${nextIdx}`,
      x: source.x + offsetX,
      y: source.y + offsetY,
      properties: { ...source.properties },
      ...(clonedGroup ? { groupId: clonedGroup.id, groupName: clonedGroup.name } : {}),
    });
  }

  const copiedConns: CircuitConnection[] = [];
  for (const conn of snapshot.connections) {
    const newFrom = idMap.get(conn.from_component);
    const newTo = idMap.get(conn.to_component);
    if (!newFrom || !newTo) continue;
    copiedConns.push({
      ...conn,
      id: makeId('w'),
      from_component: newFrom,
      to_component: newTo,
      points: conn.points.map((p) => ({ x: p.x + offsetX, y: p.y + offsetY })),
      ...(conn.waypoints
        ? { waypoints: conn.waypoints.map((p) => ({ x: p.x + offsetX, y: p.y + offsetY })) }
        : {}),
      ...(conn.from_junction
        ? { from_junction: { x: conn.from_junction.x + offsetX, y: conn.from_junction.y + offsetY } }
        : {}),
      ...(conn.to_junction
        ? { to_junction: { x: conn.to_junction.x + offsetX, y: conn.to_junction.y + offsetY } }
        : {}),
    });
  }

  return {
    next: {
      components: [...snapshot.components, ...copiedComps],
      connections: [...snapshot.connections, ...copiedConns],
    },
    newCompIds: copiedComps.map((c) => c.id),
    newConnIds: copiedConns.map((c) => c.id),
  };
}

/** Infers human-readable history entry metadata by comparing two snapshots. */
export function inferHistoryEntryMeta(
  prev: CircuitSnapshot,
  next: CircuitSnapshot,
  overrideLabel?: string | { action?: string; label?: string }
): HistoryEntryMeta {
  const now = new Date().toISOString();
  const prevCompMap = new Map(prev.components.map((c) => [c.id, c]));
  const nextCompMap = new Map(next.components.map((c) => [c.id, c]));

  const addedComps = next.components.filter((c) => !prevCompMap.has(c.id));
  const removedComps = prev.components.filter((c) => !nextCompMap.has(c.id));

  const prevConnSet = new Set(prev.connections.map((c) => c.id));
  const nextConnSet = new Set(next.connections.map((c) => c.id));
  const addedConns = next.connections.filter((c) => !prevConnSet.has(c.id));
  const removedConns = prev.connections.filter((c) => !nextConnSet.has(c.id));

  let action: HistoryEntryAction = 'edit';
  let label = 'Edited circuit';

  if (addedComps.length > 0 && removedComps.length === 0) {
    if (addedComps.length === 1) {
      action = 'place';
      label = `Place ${addedComps[0].name}`;
    } else {
      action = 'duplicate';
      label = `Add ${addedComps.length} components`;
    }
  } else if (removedComps.length > 0 && addedComps.length === 0) {
    action = 'delete';
    label =
      removedComps.length === 1
        ? `Delete ${removedComps[0].name}`
        : `Delete ${removedComps.length} components`;
  } else if (addedConns.length > 0 && removedConns.length === 0) {
    action = 'wire';
    if (addedConns.length === 1) {
      const w = addedConns[0];
      label = `Wire ${w.from_port} → ${w.to_port}`;
    } else {
      label = `Add ${addedConns.length} wires`;
    }
  } else if (removedConns.length > 0 && addedConns.length === 0) {
    action = 'delete';
    label = removedConns.length === 1 ? 'Delete wire' : `Delete ${removedConns.length} wires`;
  } else {
    const movedComps: CircuitComponent[] = [];
    const rotatedComps: CircuitComponent[] = [];
    const resizedComps: CircuitComponent[] = [];
    const propComps: CircuitComponent[] = [];

    for (const nc of next.components) {
      const pc = prevCompMap.get(nc.id);
      if (!pc) continue;
      if (pc.x !== nc.x || pc.y !== nc.y) movedComps.push(nc);
      if ((pc.rotation || 0) !== (nc.rotation || 0)) rotatedComps.push(nc);
      if (pc.width !== nc.width || pc.height !== nc.height) resizedComps.push(nc);
      if (
        pc.name !== nc.name ||
        pc.groupId !== nc.groupId ||
        pc.groupName !== nc.groupName ||
        JSON.stringify(pc.properties) !== JSON.stringify(nc.properties)
      ) {
        propComps.push(nc);
      }
    }

    if (movedComps.length > 0 && rotatedComps.length === 0) {
      action = 'move';
      label =
        movedComps.length === 1
          ? `Move ${movedComps[0].name}`
          : `Move ${movedComps.length} components`;
    } else if (rotatedComps.length > 0) {
      action = 'rotate';
      label =
        rotatedComps.length === 1
          ? `Rotate ${rotatedComps[0].name}`
          : `Rotate ${rotatedComps.length} components`;
    } else if (resizedComps.length > 0) {
      action = 'resize';
      label =
        resizedComps.length === 1
          ? `Resize ${resizedComps[0].name}`
          : `Resize ${resizedComps.length} components`;
    } else if (propComps.length > 0) {
      action = 'property';
      label =
        propComps.length === 1
          ? `Update ${propComps[0].name}`
          : `Update ${propComps.length} components`;
    }
  }

  const strLabel = typeof overrideLabel === 'string' ? overrideLabel : (overrideLabel as any)?.label;
  const actionOverride = typeof overrideLabel === 'object' && overrideLabel !== null ? (overrideLabel as any)?.action : undefined;
  return {
    id: makeId('hist'),
    label: strLabel && typeof strLabel === 'string' && strLabel.trim().length > 0 ? strLabel.trim() : label,
    action: actionOverride ?? action,
    timestamp: now,
    compCount: next.components.length,
    connCount: next.connections.length,
  };
}

function createInitialMeta(snapshot: CircuitSnapshot): HistoryEntryMeta {
  return {
    id: makeId('hist'),
    label: 'Initial circuit state',
    action: 'initial',
    timestamp: new Date().toISOString(),
    compCount: snapshot.components.length,
    connCount: snapshot.connections.length,
  };
}

/** Pure history state transitions (fully unit-testable without React DOM). */
export function createHistoryState(
  initial: CircuitSnapshot,
  initialLabel?: string | { action?: string; label?: string }
): HistoryState {
  const cloned = cloneCircuit(initial.components, initial.connections);
  const baseMeta = createInitialMeta(cloned);
  const strLabel = typeof initialLabel === 'string' ? initialLabel : (initialLabel as any)?.label;
  const actionOverride = typeof initialLabel === 'object' && initialLabel !== null ? (initialLabel as any)?.action : undefined;
  const presentMeta: HistoryEntryMeta = {
    ...baseMeta,
    ...(strLabel && strLabel.trim().length > 0 ? { label: strLabel.trim() } : {}),
    ...(actionOverride ? { action: actionOverride } : {}),
  };
  return {
    present: cloned,
    past: [],
    future: [],
    presentMeta,
    pastMeta: [],
    futureMeta: [],
  };
}

export function commitHistoryState(
  state: HistoryState,
  next: CircuitSnapshot,
  snapshotBefore?: CircuitSnapshot,
  customLabel?: string | { action?: string; label?: string }
): HistoryState {
  const prevEntry = snapshotBefore
    ? cloneCircuit(snapshotBefore.components, snapshotBefore.connections)
    : cloneCircuit(state.present.components, state.present.connections);
  const nextCloned = cloneCircuit(next.components, next.connections);
  const prevMeta = state.presentMeta ?? createInitialMeta(prevEntry);
  const nextMeta = inferHistoryEntryMeta(prevEntry, nextCloned, customLabel);
  const nextPast = [...state.past.slice(-(MAX_HISTORY - 1)), prevEntry];
  const nextPastMeta = [...(state.pastMeta ?? []).slice(-(MAX_HISTORY - 1)), prevMeta];
  return {
    present: nextCloned,
    past: nextPast,
    future: [],
    presentMeta: nextMeta,
    pastMeta: nextPastMeta,
    futureMeta: [],
  };
}

export function replacePresentState(state: HistoryState, next: CircuitSnapshot): HistoryState {
  const nextCloned = cloneCircuit(next.components, next.connections);
  const curMeta = state.presentMeta ?? createInitialMeta(nextCloned);
  return {
    ...state,
    present: nextCloned,
    presentMeta: {
      ...curMeta,
      compCount: nextCloned.components.length,
      connCount: nextCloned.connections.length,
    },
  };
}

export function undoHistoryState(state: HistoryState): HistoryState {
  if (state.past.length === 0) return state;
  const previous = state.past[state.past.length - 1];
  const pastMetaList = state.pastMeta ?? [];
  const prevMeta =
    pastMetaList[pastMetaList.length - 1] ?? createInitialMeta(previous);
  const curMeta = state.presentMeta ?? createInitialMeta(state.present);
  return {
    present: cloneCircuit(previous.components, previous.connections),
    past: state.past.slice(0, -1),
    future: [...state.future, cloneCircuit(state.present.components, state.present.connections)],
    presentMeta: prevMeta,
    pastMeta: pastMetaList.slice(0, -1),
    futureMeta: [...(state.futureMeta ?? []), curMeta],
  };
}

export function redoHistoryState(state: HistoryState): HistoryState {
  if (state.future.length === 0) return state;
  const next = state.future[state.future.length - 1];
  const futureMetaList = state.futureMeta ?? [];
  const nextMeta =
    futureMetaList[futureMetaList.length - 1] ??
    inferHistoryEntryMeta(state.present, next);
  const curMeta = state.presentMeta ?? createInitialMeta(state.present);
  return {
    present: cloneCircuit(next.components, next.connections),
    past: [...state.past, cloneCircuit(state.present.components, state.present.connections)],
    future: state.future.slice(0, -1),
    presentMeta: nextMeta,
    pastMeta: [...(state.pastMeta ?? []), curMeta],
    futureMeta: futureMetaList.slice(0, -1),
  };
}

/** Builds a chronological timeline array across past, present, and future stacks. */
export function getHistoryTimeline(state: HistoryState): HistoryTimelineEntry[] {
  const entries: HistoryTimelineEntry[] = [];
  const pastMetaList = state.pastMeta ?? [];
  for (let i = 0; i < state.past.length; i++) {
    const snap = state.past[i];
    const meta =
      pastMetaList[i] ??
      (i === 0
        ? (state.presentMeta ?? createInitialMeta(snap))
        : inferHistoryEntryMeta(state.past[i - 1], snap));
    entries.push({
      ...meta,
      compCount: snap.components.length,
      connCount: snap.connections.length,
      componentCount: snap.components.length,
      connectionCount: snap.connections.length,
      index: i,
      isCurrent: false,
      isPast: true,
      isFuture: false,
    });
  }

  const curIndex = state.past.length;
  const curMeta =
    state.presentMeta ??
    (state.past.length === 0
      ? createInitialMeta(state.present)
      : inferHistoryEntryMeta(state.past[state.past.length - 1], state.present));
  entries.push({
    ...curMeta,
    compCount: state.present.components.length,
    connCount: state.present.connections.length,
    componentCount: state.present.components.length,
    connectionCount: state.present.connections.length,
    index: curIndex,
    isCurrent: true,
    isPast: false,
    isFuture: false,
  });

  // future stack is LIFO (last element is immediate next redo step)
  const futureMetaList = state.futureMeta ?? [];
  let prevSnap = state.present;
  for (let f = state.future.length - 1; f >= 0; f--) {
    const snap = state.future[f];
    const meta = futureMetaList[f] ?? inferHistoryEntryMeta(prevSnap, snap);
    prevSnap = snap;
    entries.push({
      ...meta,
      compCount: snap.components.length,
      connCount: snap.connections.length,
      componentCount: snap.components.length,
      connectionCount: snap.connections.length,
      index: entries.length,
      isCurrent: false,
      isPast: false,
      isFuture: true,
    });
  }

  return entries;
}

/** Jumps directly to any chronological index in the history timeline without losing undo/redo stacks. */
export function jumpToHistoryIndex(state: HistoryState, targetIndex: number): HistoryState {
  const total = state.past.length + 1 + state.future.length;
  if (!Number.isFinite(targetIndex) || targetIndex < 0 || targetIndex >= total) return state;
  const clamped = Math.round(targetIndex);
  const currentIdx = state.past.length;
  if (clamped === currentIdx) return state;

  let cur = state;
  if (clamped < currentIdx) {
    const steps = currentIdx - clamped;
    for (let i = 0; i < steps; i++) {
      cur = undoHistoryState(cur);
    }
  } else {
    const steps = clamped - currentIdx;
    for (let i = 0; i < steps; i++) {
      cur = redoHistoryState(cur);
    }
  }
  return cur;
}

/** Clears past and future undo/redo stacks while preserving the current circuit state as index 0. */
export function clearHistoryStacks(state: HistoryState): HistoryState {
  const cloned = cloneCircuit(state.present.components, state.present.connections);
  const curMeta = state.presentMeta ?? createInitialMeta(cloned);
  return {
    present: cloned,
    past: [],
    future: [],
    presentMeta: {
      ...curMeta,
      compCount: cloned.components.length,
      connCount: cloned.connections.length,
    },
    pastMeta: [],
    futureMeta: [],
  };
}

export interface UseHistoryManagerOptions {
  initial: CircuitSnapshot;
  onStatus?: (msg: string) => void;
  onSelectComp?: (id: string | null) => void;
  onSelectConn?: (id: string | null) => void;
  onCircuitMutated?: (components: CircuitComponent[], connections: CircuitConnection[]) => void;
}

/**
 * Centralized Undo/Redo & Circuit Editing History Manager:
 * - Owns pure past/present/future stacks with smart coalescing for inspector edits
 * - Provides high-level history-tracked operations for placement, move, resize, rotate,
 *   wiring, deletion, field/property updates, and valve/switch actuation
 */
export function useHistoryManager({
  initial,
  onStatus,
  onSelectComp,
  onSelectConn,
  onCircuitMutated,
}: UseHistoryManagerOptions) {
  const [history, setHistory] = useState<HistoryState>(() => createHistoryState(initial));

  const historyRef = useRef<HistoryState>(history);
  historyRef.current = history;

  const presentRef = useRef<CircuitSnapshot>(history.present);
  presentRef.current = history.present;

  const lastCoalesceRef = useRef<{ key: string; time: number }>({ key: '', time: 0 });
  const callbacksRef = useRef({ onStatus, onSelectComp, onSelectConn, onCircuitMutated });
  callbacksRef.current = { onStatus, onSelectComp, onSelectConn, onCircuitMutated };

  const applyNextState = useCallback((nextState: HistoryState) => {
    historyRef.current = nextState;
    presentRef.current = nextState.present;
    setHistory(nextState);
  }, []);

  const commit = useCallback(
    (next: CircuitSnapshot, snapshotBefore?: CircuitSnapshot, customLabel?: string) => {
      lastCoalesceRef.current = { key: '', time: 0 };
      applyNextState(commitHistoryState(historyRef.current, next, snapshotBefore, customLabel));
    },
    [applyNextState]
  );

  const commitCoalesced = useCallback(
    (coalesceKey: string, next: CircuitSnapshot) => {
      const now = Date.now();
      const isSameBurst =
        lastCoalesceRef.current.key === coalesceKey && now - lastCoalesceRef.current.time < 450;
      lastCoalesceRef.current = { key: coalesceKey, time: now };

      const nextState = isSameBurst
        ? replacePresentState(historyRef.current, next)
        : commitHistoryState(historyRef.current, next);
      applyNextState(nextState);
    },
    [applyNextState]
  );

  const setLive = useCallback(
    (next: CircuitSnapshot) => {
      applyNextState(replacePresentState(historyRef.current, next));
    },
    [applyNextState]
  );

  const reset = useCallback(
    (next: CircuitSnapshot) => {
      lastCoalesceRef.current = { key: '', time: 0 };
      applyNextState(createHistoryState(next));
    },
    [applyNextState]
  );

  const undo = useCallback((): boolean => {
    lastCoalesceRef.current = { key: '', time: 0 };
    if (historyRef.current.past.length === 0) return false;
    applyNextState(undoHistoryState(historyRef.current));
    callbacksRef.current.onSelectComp?.(null);
    callbacksRef.current.onSelectConn?.(null);
    callbacksRef.current.onStatus?.('Undid last action');
    return true;
  }, [applyNextState]);

  const redo = useCallback((): boolean => {
    lastCoalesceRef.current = { key: '', time: 0 };
    if (historyRef.current.future.length === 0) return false;
    applyNextState(redoHistoryState(historyRef.current));
    callbacksRef.current.onStatus?.('Redid action');
    return true;
  }, [applyNextState]);

  const jumpToHistory = useCallback(
    (targetIndex: number) => {
      lastCoalesceRef.current = { key: '', time: 0 };
      const nextState = jumpToHistoryIndex(historyRef.current, targetIndex);
      if (nextState === historyRef.current) return;
      applyNextState(nextState);
      callbacksRef.current.onSelectComp?.(null);
      callbacksRef.current.onSelectConn?.(null);
      callbacksRef.current.onStatus?.(`Jumped to history step #${targetIndex + 1}`);
    },
    [applyNextState]
  );

  const clearHistory = useCallback(() => {
    lastCoalesceRef.current = { key: '', time: 0 };
    applyNextState(clearHistoryStacks(historyRef.current));
    callbacksRef.current.onStatus?.('Cleared edit history');
  }, [applyNextState]);

  const placeSymbol = useCallback(
    (
      symbolId: string,
      pt: Point,
      gridSize = 20,
      snapEnabled = true,
      propertyOverrides?: Record<string, number | string | boolean>,
      customName?: string
    ): string | undefined => {
      const def = SYMBOL_MAP[symbolId];
      if (!def) return undefined;
      const { components: curComps, connections: curConns } = presentRef.current;
      const [w, h] = def.defaultSize ?? [80, 60];
      const existingCount = curComps.filter((c) => c.type === symbolId).length;
      const resolvedName =
        customName && customName.trim().length > 0
          ? customName.trim()
          : `${def.shortName} ${existingCount + 1}`;
      const newComp: CircuitComponent = {
        id: makeId('c'),
        type: symbolId,
        name: resolvedName,
        x: snapCoord(pt.x - w / 2, gridSize, snapEnabled),
        y: snapCoord(pt.y - h / 2, gridSize, snapEnabled),
        width: w,
        height: h,
        rotation: 0,
        properties: { ...def.defaults, ...(propertyOverrides ?? {}) },
      };
      commit({ components: [...curComps, newComp], connections: curConns });
      callbacksRef.current.onSelectComp?.(newComp.id);
      callbacksRef.current.onSelectConn?.(null);
      soundFX.place(def.domain);
      callbacksRef.current.onStatus?.(`Placed ${newComp.name}`);
      return newComp.id;
    },
    [commit]
  );

  const moveCompLive = useCallback(
    (id: string, x: number, y: number) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const nextComps = curComps.map((c) => (c.id === id ? { ...c, x, y } : c));
      const nextConns = rebuildConnections(nextComps, curConns);
      setLive({ components: nextComps, connections: nextConns });
    },
    [setLive]
  );

  const moveCompsLive = useCallback(
    (positions: Record<string, Point>) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const movedIds = new Set(Object.keys(positions));
      const nextComps = curComps.map((c) => {
        const p = positions[c.id];
        return p ? { ...c, x: p.x, y: p.y } : c;
      });
      const shiftedConns = shiftCustomWireGeometry(curConns, curComps, nextComps, movedIds);
      const nextConns = rebuildConnections(nextComps, shiftedConns);
      setLive({ components: nextComps, connections: nextConns });
    },
    [setLive]
  );

  const commitMove = useCallback(
    (id: string, oldX: number, oldY: number, newX: number, newY: number) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const beforeComps = curComps.map((c) => (c.id === id ? { ...c, x: oldX, y: oldY } : c));
      const beforeConns = rebuildConnections(beforeComps, curConns);
      const afterComps = curComps.map((c) => (c.id === id ? { ...c, x: newX, y: newY } : c));
      const afterConns = rebuildConnections(afterComps, curConns);
      commit(
        { components: afterComps, connections: afterConns },
        { components: beforeComps, connections: beforeConns }
      );
    },
    [commit]
  );

  const commitMoves = useCallback(
    (origPositions: Record<string, Point>, nextPositions: Record<string, Point>) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const origIds = new Set(Object.keys(origPositions));
      const nextIds = new Set(Object.keys(nextPositions));
      const beforeComps = curComps.map((c) => {
        const p = origPositions[c.id];
        return p ? { ...c, x: p.x, y: p.y } : c;
      });
      const beforeShifted = shiftCustomWireGeometry(curConns, curComps, beforeComps, origIds);
      const beforeConns = rebuildConnections(beforeComps, beforeShifted);
      const afterComps = curComps.map((c) => {
        const p = nextPositions[c.id];
        return p ? { ...c, x: p.x, y: p.y } : c;
      });
      const afterShifted = shiftCustomWireGeometry(curConns, curComps, afterComps, nextIds);
      const afterConns = rebuildConnections(afterComps, afterShifted);
      commit(
        { components: afterComps, connections: afterConns },
        { components: beforeComps, connections: beforeConns }
      );
    },
    [commit]
  );

  const resizeCompLive = useCallback(
    (id: string, x: number, y: number, width: number, height: number) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const nextComps = curComps.map((c) => (c.id === id ? { ...c, x, y, width, height } : c));
      const nextConns = rebuildConnections(nextComps, curConns);
      setLive({ components: nextComps, connections: nextConns });
    },
    [setLive]
  );

  const commitResize = useCallback(
    (
      id: string,
      oldRect: { x: number; y: number; w: number; h: number },
      newRect: { x: number; y: number; w: number; h: number }
    ) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const beforeComps = curComps.map((c) =>
        c.id === id
          ? { ...c, x: oldRect.x, y: oldRect.y, width: oldRect.w, height: oldRect.h }
          : c
      );
      const beforeConns = rebuildConnections(beforeComps, curConns);
      const afterComps = curComps.map((c) =>
        c.id === id
          ? { ...c, x: newRect.x, y: newRect.y, width: newRect.w, height: newRect.h }
          : c
      );
      const afterConns = rebuildConnections(afterComps, curConns);
      commit(
        { components: afterComps, connections: afterConns },
        { components: beforeComps, connections: beforeConns }
      );
    },
    [commit]
  );

  const transformCompsLive = useCallback(
    (transforms: Record<string, ComponentGeometry>) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const nextComps = applyComponentTransforms(curComps, transforms);
      const nextConns = rebuildConnections(nextComps, curConns);
      setLive({ components: nextComps, connections: nextConns });
    },
    [setLive]
  );

  const commitCompsTransform = useCallback(
    (
      origTransforms: Record<string, ComponentGeometry>,
      nextTransforms: Record<string, ComponentGeometry>,
      options?: {
        statusMessage?: string;
        mapWirePoint?: (pt: Point) => Point;
      }
    ) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const beforeComps = applyComponentTransforms(curComps, origTransforms);
      const beforeConns = rebuildConnections(beforeComps, curConns);
      const afterComps = applyComponentTransforms(curComps, nextTransforms);
      const mappedConns = options?.mapWirePoint
        ? transformCustomWirePoints(
            curConns,
            new Set(Object.keys(nextTransforms)),
            options.mapWirePoint
          )
        : curConns;
      const afterConns = rebuildConnections(afterComps, mappedConns);
      commit(
        { components: afterComps, connections: afterConns },
        { components: beforeComps, connections: beforeConns }
      );
      if (options?.statusMessage) {
        callbacksRef.current.onStatus?.(options.statusMessage);
      }
      callbacksRef.current.onCircuitMutated?.(afterComps, afterConns);
    },
    [commit]
  );

  const createWire = useCallback(
    (from: WorldPort, to: WorldPort, gridSize = 20, options?: WireRouteOptions) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const waypoints = options?.waypoints?.length
        ? options.waypoints.map((p) => ({ ...p }))
        : undefined;
      const fromJunction = options?.fromJunction ? { ...options.fromJunction } : undefined;
      const toJunction = options?.toJunction ? { ...options.toJunction } : undefined;

      // Prevent identical duplicate wires unless connecting via an explicit T-junction tap
      const dup =
        !fromJunction &&
        !toJunction &&
        curConns.some(
          (c) =>
            (c.from_component === from.compId &&
              c.from_port === from.label &&
              c.to_component === to.compId &&
              c.to_port === to.label) ||
            (c.from_component === to.compId &&
              c.from_port === to.label &&
              c.to_component === from.compId &&
              c.to_port === from.label)
        );
      if (dup) {
        callbacksRef.current.onStatus?.('Those ports are already connected');
        return;
      }

      const startPos = fromJunction ?? from.pos;
      const endPos = toJunction ?? to.pos;
      const startSide = fromJunction ? undefined : from.side;
      const endSide = toJunction ? undefined : to.side;
      const hasCustomRouting = Boolean(waypoints && waypoints.length > 0) || Boolean(fromJunction) || Boolean(toJunction);

      const conn: CircuitConnection = {
        id: makeId('w'),
        from_component: from.compId,
        from_port: from.label,
        to_component: to.compId,
        to_port: to.label,
        points: hasCustomRouting
          ? buildManualOrthogonalPath(startPos, waypoints ?? [], endPos, startSide, endSide)
          : routeOrthogonalWire(from.pos, to.pos, from.side, to.side, curComps, gridSize),
        ...(waypoints ? { waypoints } : {}),
        ...(fromJunction ? { from_junction: fromJunction } : {}),
        ...(toJunction ? { to_junction: toJunction } : {}),
      };
      const fromComp = curComps.find((c) => c.id === from.compId);
      const toComp = curComps.find((c) => c.id === to.compId);
      const fault =
        fromComp && toComp
          ? detectConnectionFault(fromComp, from.label, toComp, to.label)
          : null;
      const wireDomain: 'fluid' | 'electrical' | 'digital' =
        (fromComp && DIGITAL_TYPES.has(fromComp.type)) || (toComp && DIGITAL_TYPES.has(toComp.type))
          ? 'digital'
          : (fromComp && ELECTRICAL_TYPES.has(fromComp.type)) ||
              (toComp && ELECTRICAL_TYPES.has(toComp.type))
            ? 'electrical'
            : 'fluid';
      commit({ components: curComps, connections: [...curConns, conn] });
      soundFX.wire(wireDomain);
      const junctionNote = fromJunction || toJunction ? ' (T-junction)' : '';
      callbacksRef.current.onStatus?.(
        fault
          ? fault.message
          : `Connected port ${from.label} → ${to.label}${junctionNote}`
      );
    },
    [commit]
  );

  const updateWireWaypointsLive = useCallback(
    (connId: string, waypoints: Point[] | undefined) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const patchedConns = applyConnectionWaypoints(curConns, connId, waypoints);
      const nextConns = rebuildConnections(curComps, patchedConns);
      setLive({ components: curComps, connections: nextConns });
    },
    [setLive]
  );

  const commitWireWaypoints = useCallback(
    (
      connId: string,
      origWaypoints: Point[] | undefined,
      nextWaypoints: Point[] | undefined,
      statusMessage?: string
    ) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const beforeConns = rebuildConnections(
        curComps,
        applyConnectionWaypoints(curConns, connId, origWaypoints)
      );
      const afterConns = rebuildConnections(
        curComps,
        applyConnectionWaypoints(curConns, connId, nextWaypoints)
      );
      commit(
        { components: curComps, connections: afterConns },
        { components: curComps, connections: beforeConns }
      );
      if (statusMessage) {
        callbacksRef.current.onStatus?.(statusMessage);
      }
      callbacksRef.current.onCircuitMutated?.(curComps, afterConns);
    },
    [commit]
  );

  const updateConnectionsColor = useCallback(
    (connIds: string[], color: string | undefined, coalesce = false) => {
      if (connIds.length === 0) return;
      const { components: curComps, connections: curConns } = presentRef.current;
      const normalized = color ? normalizeHexColor(color) ?? undefined : undefined;
      if (color && !normalized) return;
      const nextConns = applyConnectionColor(curConns, connIds, normalized);
      const snapshot = { components: curComps, connections: nextConns };
      if (coalesce) {
        commitCoalesced(`wire-color:${connIds.join(',')}`, snapshot);
      } else {
        commit(snapshot);
        callbacksRef.current.onStatus?.(
          normalized
            ? connIds.length === 1
              ? `Set wire color to ${normalized.toUpperCase()}`
              : `Set color of ${connIds.length} wires to ${normalized.toUpperCase()}`
            : connIds.length === 1
              ? 'Reset wire color to automatic'
              : `Reset ${connIds.length} wire colors to automatic`
        );
      }
      callbacksRef.current.onCircuitMutated?.(curComps, nextConns);
    },
    [commit, commitCoalesced]
  );

  const updateConnectionColor = useCallback(
    (connId: string, color: string | undefined, coalesce = false) => {
      updateConnectionsColor([connId], color, coalesce);
    },
    [updateConnectionsColor]
  );

  const updateConnectionZIndex = useCallback(
    (
      connId: string,
      target: number | 'front' | 'back' | 'forward' | 'backward' | undefined
    ) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const targetConn = curConns.find((c) => c.id === connId);
      if (!targetConn) return;

      const curZ = targetConn.zIndex ?? 0;
      const allZ = curConns.map((c) => c.zIndex ?? 0);
      const maxZ = allZ.length > 0 ? Math.max(...allZ) : 0;
      const minZ = allZ.length > 0 ? Math.min(...allZ) : 0;

      let nextZ: number | undefined;
      if (typeof target === 'number') {
        nextZ = Math.round(target);
      } else if (target === 'front') {
        nextZ = maxZ + 1;
      } else if (target === 'back') {
        nextZ = minZ - 1;
      } else if (target === 'forward') {
        nextZ = curZ + 1;
      } else if (target === 'backward') {
        nextZ = curZ - 1;
      } else {
        nextZ = undefined;
      }

      const nextConns = curConns.map((c) => {
        if (c.id !== connId) return c;
        const copy = { ...c };
        if (nextZ === undefined || nextZ === 0) {
          delete copy.zIndex;
        } else {
          copy.zIndex = nextZ;
        }
        return copy;
      });

      commit({ components: curComps, connections: nextConns });
      callbacksRef.current.onStatus?.(
        nextZ === undefined || nextZ === 0
          ? 'Reset wire layer order (z-index 0)'
          : `Updated wire layer order (z-index ${nextZ > 0 ? `+${nextZ}` : nextZ})`
      );
      callbacksRef.current.onCircuitMutated?.(curComps, nextConns);
    },
    [commit]
  );

  const deleteComp = useCallback(
    (id: string) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      commit({
        components: curComps.filter((c) => c.id !== id),
        connections: curConns.filter((c) => c.from_component !== id && c.to_component !== id),
      });
      soundFX.delete();
      callbacksRef.current.onStatus?.('Deleted component');
    },
    [commit]
  );

  const deleteComps = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      const { components: curComps, connections: curConns } = presentRef.current;
      commit({
        components: curComps.filter((c) => !idSet.has(c.id)),
        connections: curConns.filter(
          (c) => !idSet.has(c.from_component) && !idSet.has(c.to_component)
        ),
      });
      soundFX.delete();
      callbacksRef.current.onStatus?.(
        ids.length === 1 ? 'Deleted component' : `Deleted ${ids.length} components`
      );
    },
    [commit]
  );

  const deleteConn = useCallback(
    (id: string) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      commit({
        components: curComps,
        connections: curConns.filter((c) => c.id !== id),
      });
      soundFX.delete();
      callbacksRef.current.onStatus?.('Deleted wire');
    },
    [commit]
  );

  const deleteConns = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      const { components: curComps, connections: curConns } = presentRef.current;
      commit({
        components: curComps,
        connections: curConns.filter((c) => !idSet.has(c.id)),
      });
      soundFX.delete();
      callbacksRef.current.onStatus?.(
        ids.length === 1 ? 'Deleted wire' : `Deleted ${ids.length} wires`
      );
    },
    [commit]
  );

  const deleteSelection = useCallback(
    (compIds: string[], connIds: string[]) => {
      if (compIds.length === 0 && connIds.length === 0) return;
      const res = applyDeleteSelection(presentRef.current, compIds, connIds);
      if (res.deletedComps === 0 && res.deletedConns === 0) return;
      commit(res.next);
      soundFX.delete();
      const parts: string[] = [];
      if (res.deletedComps > 0) {
        parts.push(`${res.deletedComps} ${res.deletedComps === 1 ? 'component' : 'components'}`);
      }
      if (res.deletedConns > 0) {
        parts.push(`${res.deletedConns} ${res.deletedConns === 1 ? 'wire' : 'wires'}`);
      }
      callbacksRef.current.onStatus?.(`Deleted ${parts.join(' and ')}`);
    },
    [commit]
  );

  const rotateComp = useCallback(
    (id: string, deltaDeg = 90) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const nextComps = curComps.map((c) =>
        c.id === id ? { ...c, rotation: ((((c.rotation || 0) + deltaDeg) % 360) + 360) % 360 } : c
      );
      const nextConns = rebuildConnections(nextComps, curConns);
      commit({ components: nextComps, connections: nextConns });
      const label =
        deltaDeg === -90 || deltaDeg === 270
          ? '90° CCW'
          : deltaDeg === 180
            ? '180°'
            : '90° CW';
      callbacksRef.current.onStatus?.(`Rotated component ${label}`);
    },
    [commit]
  );

  const rotateComps = useCallback(
    (ids: string[], deltaDeg = 90) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      const { components: curComps, connections: curConns } = presentRef.current;
      const nextComps = curComps.map((c) =>
        idSet.has(c.id)
          ? { ...c, rotation: ((((c.rotation || 0) + deltaDeg) % 360) + 360) % 360 }
          : c
      );
      const nextConns = rebuildConnections(nextComps, curConns);
      commit({ components: nextComps, connections: nextConns });
      const label =
        deltaDeg === -90 || deltaDeg === 270
          ? '90° CCW'
          : deltaDeg === 180
            ? '180°'
            : '90° CW';
      callbacksRef.current.onStatus?.(
        ids.length === 1
          ? `Rotated component ${label}`
          : `Rotated ${ids.length} components ${label}`
      );
    },
    [commit]
  );

  const updateField = useCallback(
    (compId: string, field: 'name' | 'x' | 'y' | 'rotation', value: string | number) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const nextComps = curComps.map((c) => (c.id === compId ? { ...c, [field]: value } : c));
      const nextConns = field !== 'name' ? rebuildConnections(nextComps, curConns) : curConns;
      commitCoalesced(`field:${compId}:${field}`, {
        components: nextComps,
        connections: nextConns,
      });
      callbacksRef.current.onCircuitMutated?.(nextComps, nextConns);
    },
    [commitCoalesced]
  );

  const updateProperty = useCallback(
    (compId: string, key: string, value: number | string | boolean) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const nextComps = curComps.map((c) =>
        c.id === compId ? { ...c, properties: { ...c.properties, [key]: value } } : c
      );
      commitCoalesced(`prop:${compId}:${key}`, {
        components: nextComps,
        connections: curConns,
      });
      callbacksRef.current.onCircuitMutated?.(nextComps, curConns);
    },
    [commitCoalesced]
  );

  const updateProperties = useCallback(
    (compId: string, patch: Record<string, number | string | boolean>) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const nextComps = curComps.map((c) =>
        c.id === compId ? { ...c, properties: { ...c.properties, ...patch } } : c
      );
      commit({ components: nextComps, connections: curConns });
      callbacksRef.current.onCircuitMutated?.(nextComps, curConns);
    },
    [commit]
  );

  const toggleActuation = useCallback(
    (compId: string) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      let statusLabel = '';
      let targetName = '';
      const nextComps = curComps.map((c) => {
        if (c.id !== compId) return c;
        const { nextProps, label } = FluidSimEngine.computeToggledProperties(c);
        statusLabel = label;
        targetName = c.name;
        return { ...c, properties: nextProps };
      });
      commit({ components: nextComps, connections: curConns });
      soundFX.toggle();
      if (targetName) {
        callbacksRef.current.onStatus?.(`${targetName} → ${statusLabel}`);
      }
      callbacksRef.current.onCircuitMutated?.(nextComps, curConns);
    },
    [commit]
  );

  const duplicateComp = useCallback(
    (compId: string) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const source = curComps.find((c) => c.id === compId);
      if (!source) return;
      const def = SYMBOL_MAP[source.type];
      const existingCount = curComps.filter((c) => c.type === source.type).length;
      const copy: CircuitComponent = {
        ...source,
        id: makeId('c'),
        name: `${def?.shortName ?? source.type} ${existingCount + 1}`,
        x: source.x + 40,
        y: source.y + 40,
        properties: { ...source.properties },
      };
      commit({ components: [...curComps, copy], connections: curConns });
      callbacksRef.current.onSelectComp?.(copy.id);
      callbacksRef.current.onSelectConn?.(null);
      soundFX.place(def?.domain);
      callbacksRef.current.onStatus?.(`Duplicated ${source.name}`);
    },
    [commit]
  );

  const duplicateSelection = useCallback(
    (compIds: string[]): { compIds: string[]; connIds: string[] } => {
      if (compIds.length === 0) return { compIds: [], connIds: [] };
      const res = applyDuplicateSelection(presentRef.current, compIds);
      if (res.newCompIds.length === 0) return { compIds: [], connIds: [] };
      commit(res.next);
      const firstComp = res.next.components.find((c) => c.id === res.newCompIds[0]);
      soundFX.place(firstComp ? SYMBOL_MAP[firstComp.type]?.domain : undefined);
      const parts = [
        `${res.newCompIds.length} ${res.newCompIds.length === 1 ? 'component' : 'components'}`,
      ];
      if (res.newConnIds.length > 0) {
        parts.push(`${res.newConnIds.length} ${res.newConnIds.length === 1 ? 'wire' : 'wires'}`);
      }
      callbacksRef.current.onStatus?.(`Duplicated ${parts.join(' and ')}`);
      return { compIds: res.newCompIds, connIds: res.newConnIds };
    },
    [commit]
  );

  const changeComponentType = useCallback(
    (compId: string, nextType: string) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      let changed = false;
      let prevType = '';
      let nextLabel = '';
      const nextComps = curComps.map((c) => {
        if (c.id !== compId) return c;
        const swapped = buildSensorTypeSwap(c, nextType);
        if (!swapped) return c;
        changed = true;
        prevType = c.type;
        nextLabel = swapped.name;
        return swapped;
      });
      if (!changed) return;
      const remappedConns = remapSwappedComponentPorts(curConns, compId, prevType, nextType);
      const nextConns = rebuildConnections(nextComps, remappedConns);
      commit({ components: nextComps, connections: nextConns });
      soundFX.toggle();
      callbacksRef.current.onStatus?.(`Changed component to ${nextLabel}`);
      callbacksRef.current.onCircuitMutated?.(nextComps, nextConns);
    },
    [commit]
  );

  const groupComps = useCallback(
    (compIds?: string[], customName?: string): string | null => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const targetIds = compIds && compIds.length > 0 ? compIds : curComps.map((c) => c.id);
      const res = applyGroupComponents(curComps, targetIds, customName);
      if (!res.groupId || res.memberCount < 2) return null;
      commit(
        { components: res.components, connections: curConns },
        undefined,
        `Grouped ${res.memberCount} components (${res.groupName})`
      );
      callbacksRef.current.onStatus?.(
        `Grouped ${res.memberCount} components into "${res.groupName}"`
      );
      callbacksRef.current.onCircuitMutated?.(res.components, curConns);
      return res.groupId;
    },
    [commit]
  );

  const ungroupComps = useCallback(
    (compIds?: string[]): number => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const targetIds = compIds && compIds.length > 0 ? compIds : curComps.map((c) => c.id);
      const res = applyUngroupComponents(curComps, targetIds);
      if (res.ungroupedCount === 0) return 0;
      commit(
        { components: res.components, connections: curConns },
        undefined,
        `Ungrouped ${res.ungroupedCount} components`
      );
      callbacksRef.current.onStatus?.(`Ungrouped ${res.ungroupedCount} components`);
      callbacksRef.current.onCircuitMutated?.(res.components, curConns);
      return res.ungroupedCount;
    },
    [commit]
  );

  const renameGroup = useCallback(
    (groupId: string, newName: string) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const nextComps = applyRenameComponentGroup(curComps, groupId, newName);
      if (nextComps === curComps) return;
      commit(
        { components: nextComps, connections: curConns },
        undefined,
        `Renamed group to "${newName.trim()}"`
      );
      callbacksRef.current.onStatus?.(`Renamed group to "${newName.trim()}"`);
      callbacksRef.current.onCircuitMutated?.(nextComps, curConns);
    },
    [commit]
  );

  const alignComps = useCallback(
    (compIds: string[], axis: AlignmentAxis, options?: AlignComponentsOptions): number => {
      if (compIds.length < 2) return 0;
      const { components: curComps, connections: curConns } = presentRef.current;
      const res = alignSelectedComponents(curComps, compIds, axis, options);
      if (res.movedCount === 0) return 0;
      const nextConns = rebuildConnections(res.components, curConns, options?.gridSize ?? 20);
      commit({ components: res.components, connections: nextConns }, undefined, res.historyLabel);
      callbacksRef.current.onStatus?.(res.historyLabel);
      callbacksRef.current.onCircuitMutated?.(res.components, nextConns);
      return res.movedCount;
    },
    [commit]
  );

  const autoLayoutComps = useCallback(
    (compIds: string[], options?: AutoLayoutOptions): number => {
      if (compIds.length < 2) return 0;
      const { components: curComps, connections: curConns } = presentRef.current;
      const res = autoLayoutSelectedComponents(curComps, curConns, compIds, options);
      if (res.movedCount === 0) {
        callbacksRef.current.onStatus?.('Selected components are already cleanly laid out');
        return 0;
      }
      commit(
        { components: res.components, connections: res.connections },
        undefined,
        res.historyLabel
      );
      const statusText =
        res.crossingsBefore > res.crossingsAfter
          ? `${res.historyLabel} (crossings ${res.crossingsBefore} → ${res.crossingsAfter})`
          : res.historyLabel;
      callbacksRef.current.onStatus?.(statusText);
      callbacksRef.current.onCircuitMutated?.(res.components, res.connections);
      return res.movedCount;
    },
    [commit]
  );

  const historyEntries = getHistoryTimeline(history);
  const historyIndex = history.past.length;

  return {
    components: history.present.components,
    connections: history.present.connections,
    presentRef,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    historyEntries,
    historyIndex,
    commit,
    commitCoalesced,
    setLive,
    reset,
    undo,
    redo,
    jumpToHistory,
    clearHistory,
    placeSymbol,
    moveCompLive,
    moveCompsLive,
    commitMove,
    commitMoves,
    resizeCompLive,
    commitResize,
    transformCompsLive,
    commitCompsTransform,
    createWire,
    updateWireWaypointsLive,
    commitWireWaypoints,
    updateConnectionColor,
    updateConnectionsColor,
    updateConnectionZIndex,
    deleteComp,
    deleteComps,
    deleteConn,
    deleteConns,
    deleteSelection,
    rotateComp,
    rotateComps,
    updateField,
    updateProperty,
    updateProperties,
    toggleActuation,
    duplicateComp,
    duplicateSelection,
    changeComponentType,
    groupComps,
    ungroupComps,
    renameGroup,
    alignComps,
    autoLayoutComps,
  };
}
