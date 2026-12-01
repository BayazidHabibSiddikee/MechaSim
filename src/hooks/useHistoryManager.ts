import { useCallback, useMemo, useRef, useState } from 'react';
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

export interface WireRouteOptions {
  waypoints?: Point[];
  fromJunction?: Point;
  toJunction?: Point;
}

export type HistoryActionType =
  | 'initial'
  | 'place'
  | 'move'
  | 'resize'
  | 'transform'
  | 'rotate'
  | 'wire'
  | 'wire_edit'
  | 'delete'
  | 'duplicate'
  | 'group'
  | 'ungroup'
  | 'property'
  | 'actuate'
  | 'edit';

export interface HistoryEntryInput {
  action: HistoryActionType;
  label: string;
  detail?: string;
}

export interface HistoryEntryMeta {
  id: string;
  action: HistoryActionType;
  label: string;
  detail?: string;
  timestamp: number;
  componentCount: number;
  connectionCount: number;
}

export interface HistoryTimelineEntry {
  index: number;
  isCurrent: boolean;
  isPast: boolean;
  isFuture: boolean;
  meta: HistoryEntryMeta;
  componentCount: number;
  connectionCount: number;
}

export interface CircuitSnapshot {
  components: CircuitComponent[];
  connections: CircuitConnection[];
}

export interface HistoryState {
  present: CircuitSnapshot;
  past: CircuitSnapshot[];
  future: CircuitSnapshot[];
  pastMeta?: HistoryEntryMeta[];
  presentMeta?: HistoryEntryMeta;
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
    deletedComps: snapshot.components.length - nextComps.length,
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

  const sourceGroupCounts = new Map<string, number>();
  for (const source of snapshot.components) {
    if (compSet.has(source.id) && source.groupId) {
      sourceGroupCounts.set(source.groupId, (sourceGroupCounts.get(source.groupId) ?? 0) + 1);
    }
  }
  const clonedGroupIdMap = new Map<string, string>();
  for (const [gid, count] of sourceGroupCounts.entries()) {
    if (count >= 2) {
      clonedGroupIdMap.set(gid, makeId('grp'));
    }
  }

  for (const source of snapshot.components) {
    if (!compSet.has(source.id)) continue;
    const def = SYMBOL_MAP[source.type];
    const nextIdx = (typeCount.get(source.type) ?? 0) + 1;
    typeCount.set(source.type, nextIdx);
    const newId = makeId('c');
    idMap.set(source.id, newId);
    const mappedGroupId = source.groupId ? clonedGroupIdMap.get(source.groupId) : undefined;
    const { groupId: _srcGid, groupName: _srcGname, ...baseSource } = source;
    copiedComps.push({
      ...baseSource,
      id: newId,
      name: `${def?.shortName ?? source.type} ${nextIdx}`,
      x: source.x + offsetX,
      y: source.y + offsetY,
      properties: { ...source.properties },
      ...(mappedGroupId
        ? {
            groupId: mappedGroupId,
            ...(source.groupName ? { groupName: `${source.groupName} (Copy)` } : {}),
          }
        : {}),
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

function buildHistoryMeta(
  input: HistoryEntryInput,
  snapshot: CircuitSnapshot,
  timestamp = Date.now(),
  id = makeId('hist')
): HistoryEntryMeta {
  return {
    id,
    action: input.action,
    label: input.label,
    ...(input.detail ? { detail: input.detail } : {}),
    timestamp,
    componentCount: snapshot.components.length,
    connectionCount: snapshot.connections.length,
  };
}

/** Infers a concise human-readable action label when commitHistoryState is called without explicit metadata. */
export function inferHistoryEntryMeta(
  prev: CircuitSnapshot,
  next: CircuitSnapshot
): HistoryEntryInput {
  const prevCompMap = new Map(prev.components.map((c) => [c.id, c]));
  const nextCompMap = new Map(next.components.map((c) => [c.id, c]));

  const addedComps = next.components.filter((c) => !prevCompMap.has(c.id));
  const removedComps = prev.components.filter((c) => !nextCompMap.has(c.id));

  if (addedComps.length > 0 && removedComps.length === 0) {
    if (addedComps.length === 1) {
      return { action: 'place', label: `Place ${addedComps[0].name}` };
    }
    return { action: 'duplicate', label: `Add ${addedComps.length} components` };
  }

  if (removedComps.length > 0 && addedComps.length === 0) {
    if (removedComps.length === 1) {
      return { action: 'delete', label: `Delete ${removedComps[0].name}` };
    }
    return { action: 'delete', label: `Delete ${removedComps.length} components` };
  }

  const prevConnMap = new Map(prev.connections.map((c) => [c.id, c]));
  const nextConnMap = new Map(next.connections.map((c) => [c.id, c]));
  const addedConns = next.connections.filter((c) => !prevConnMap.has(c.id));
  const removedConns = prev.connections.filter((c) => !nextConnMap.has(c.id));

  if (addedConns.length > 0 && removedConns.length === 0) {
    if (addedConns.length === 1) {
      return {
        action: 'wire',
        label: `Wire ${addedConns[0].from_port} → ${addedConns[0].to_port}`,
      };
    }
    return { action: 'wire', label: `Add ${addedConns.length} wires` };
  }

  if (removedConns.length > 0 && addedConns.length === 0) {
    if (removedConns.length === 1) {
      return {
        action: 'delete',
        label: `Delete wire ${removedConns[0].from_port} → ${removedConns[0].to_port}`,
      };
    }
    return { action: 'delete', label: `Delete ${removedConns.length} wires` };
  }

  const moved: CircuitComponent[] = [];
  const rotated: CircuitComponent[] = [];
  const resized: CircuitComponent[] = [];
  const groupedChanged: CircuitComponent[] = [];
  const ungroupedChanged: CircuitComponent[] = [];
  const propChanged: CircuitComponent[] = [];

  for (const nextC of next.components) {
    const prevC = prevCompMap.get(nextC.id);
    if (!prevC) continue;
    if (prevC.x !== nextC.x || prevC.y !== nextC.y) moved.push(nextC);
    if ((prevC.rotation || 0) !== (nextC.rotation || 0)) rotated.push(nextC);
    if (prevC.width !== nextC.width || prevC.height !== nextC.height) resized.push(nextC);
    if (!prevC.groupId && nextC.groupId) groupedChanged.push(nextC);
    if (prevC.groupId && !nextC.groupId) ungroupedChanged.push(nextC);
    if (
      prevC.name !== nextC.name ||
      prevC.type !== nextC.type ||
      JSON.stringify(prevC.properties) !== JSON.stringify(nextC.properties)
    ) {
      propChanged.push(nextC);
    }
  }

  if (groupedChanged.length > 0) {
    const gName = groupedChanged[0].groupName;
    return {
      action: 'group',
      label: gName ? `Group "${gName}"` : `Group ${groupedChanged.length} components`,
    };
  }
  if (ungroupedChanged.length > 0) {
    return {
      action: 'ungroup',
      label: `Ungroup ${ungroupedChanged.length} components`,
    };
  }
  if (rotated.length > 0) {
    return {
      action: 'rotate',
      label:
        rotated.length === 1
          ? `Rotate ${rotated[0].name}`
          : `Rotate ${rotated.length} components`,
    };
  }
  if (resized.length > 0) {
    return {
      action: 'resize',
      label:
        resized.length === 1
          ? `Resize ${resized[0].name}`
          : `Resize ${resized.length} components`,
    };
  }
  if (moved.length > 0) {
    return {
      action: 'move',
      label:
        moved.length === 1
          ? `Move ${moved[0].name}`
          : `Move ${moved.length} components`,
      ...(moved.length === 1
        ? { detail: `(${Math.round(moved[0].x)}, ${Math.round(moved[0].y)})` }
        : {}),
    };
  }
  if (propChanged.length > 0) {
    return {
      action: 'property',
      label:
        propChanged.length === 1
          ? `Update ${propChanged[0].name}`
          : `Update ${propChanged.length} components`,
    };
  }

  return { action: 'edit', label: 'Edit circuit' };
}

function normalizeMetaStacks(state: HistoryState): {
  pastMeta: HistoryEntryMeta[];
  presentMeta: HistoryEntryMeta;
  futureMeta: HistoryEntryMeta[];
} {
  const pastMeta: HistoryEntryMeta[] = state.past.map((snap, idx) => {
    const existing = state.pastMeta?.[idx];
    if (existing) return existing;
    return buildHistoryMeta(
      idx === 0 ? { action: 'initial', label: 'Initial circuit' } : { action: 'edit', label: `Step ${idx + 1}` },
      snap,
      0,
      `hist_norm_p_${idx}`
    );
  });

  const presentMeta: HistoryEntryMeta =
    state.presentMeta ??
    buildHistoryMeta(
      state.past.length === 0
        ? { action: 'initial', label: 'Initial circuit' }
        : inferHistoryEntryMeta(state.past[state.past.length - 1], state.present),
      state.present,
      0,
      'hist_norm_cur'
    );

  const futureMeta: HistoryEntryMeta[] = state.future.map((snap, idx) => {
    const existing = state.futureMeta?.[idx];
    if (existing) return existing;
    return buildHistoryMeta(
      { action: 'edit', label: `Redone step ${idx + 1}` },
      snap,
      0,
      `hist_norm_f_${idx}`
    );
  });

  return { pastMeta, presentMeta, futureMeta };
}

/** Pure history state transitions (fully unit-testable without React DOM). */
export function createHistoryState(
  initial: CircuitSnapshot,
  meta?: HistoryEntryInput
): HistoryState {
  const present = cloneCircuit(initial.components, initial.connections);
  return {
    present,
    past: [],
    future: [],
    pastMeta: [],
    presentMeta: buildHistoryMeta(
      meta ?? { action: 'initial', label: 'Initial circuit' },
      present
    ),
    futureMeta: [],
  };
}

export function commitHistoryState(
  state: HistoryState,
  next: CircuitSnapshot,
  snapshotBefore?: CircuitSnapshot,
  meta?: HistoryEntryInput
): HistoryState {
  const { pastMeta, presentMeta } = normalizeMetaStacks(state);
  const prevEntry = snapshotBefore
    ? cloneCircuit(snapshotBefore.components, snapshotBefore.connections)
    : cloneCircuit(state.present.components, state.present.connections);
  const nextCloned = cloneCircuit(next.components, next.connections);
  const resolvedMetaInput = meta ?? inferHistoryEntryMeta(prevEntry, nextCloned);
  return {
    present: nextCloned,
    past: [...state.past.slice(-(MAX_HISTORY - 1)), prevEntry],
    future: [],
    pastMeta: [...pastMeta.slice(-(MAX_HISTORY - 1)), presentMeta],
    presentMeta: buildHistoryMeta(resolvedMetaInput, nextCloned),
    futureMeta: [],
  };
}

export function replacePresentState(
  state: HistoryState,
  next: CircuitSnapshot,
  meta?: HistoryEntryInput
): HistoryState {
  const { pastMeta, presentMeta, futureMeta } = normalizeMetaStacks(state);
  const nextCloned = cloneCircuit(next.components, next.connections);
  return {
    ...state,
    present: nextCloned,
    pastMeta,
    presentMeta: meta
      ? buildHistoryMeta(meta, nextCloned, Date.now(), presentMeta.id)
      : {
          ...presentMeta,
          componentCount: nextCloned.components.length,
          connectionCount: nextCloned.connections.length,
        },
    futureMeta,
  };
}

export function undoHistoryState(state: HistoryState): HistoryState {
  if (state.past.length === 0) return state;
  const { pastMeta, presentMeta, futureMeta } = normalizeMetaStacks(state);
  const previous = state.past[state.past.length - 1];
  const previousMeta = pastMeta[pastMeta.length - 1];
  return {
    present: cloneCircuit(previous.components, previous.connections),
    past: state.past.slice(0, -1),
    future: [...state.future, cloneCircuit(state.present.components, state.present.connections)],
    pastMeta: pastMeta.slice(0, -1),
    presentMeta: previousMeta,
    futureMeta: [...futureMeta, presentMeta],
  };
}

export function redoHistoryState(state: HistoryState): HistoryState {
  if (state.future.length === 0) return state;
  const { pastMeta, presentMeta, futureMeta } = normalizeMetaStacks(state);
  const next = state.future[state.future.length - 1];
  const nextMeta = futureMeta[futureMeta.length - 1];
  return {
    present: cloneCircuit(next.components, next.connections),
    past: [...state.past, cloneCircuit(state.present.components, state.present.connections)],
    future: state.future.slice(0, -1),
    pastMeta: [...pastMeta, presentMeta],
    presentMeta: nextMeta,
    futureMeta: futureMeta.slice(0, -1),
  };
}

/** Jumps directly to any chronological index in [0 .. past.length + future.length]. */
export function jumpToHistoryIndex(state: HistoryState, targetIndex: number): HistoryState {
  const { pastMeta, presentMeta, futureMeta } = normalizeMetaStacks(state);
  const timelineSnaps: CircuitSnapshot[] = [
    ...state.past,
    state.present,
    ...[...state.future].reverse(),
  ];
  const timelineMetas: HistoryEntryMeta[] = [
    ...pastMeta,
    presentMeta,
    ...[...futureMeta].reverse(),
  ];

  if (
    !Number.isInteger(targetIndex) ||
    targetIndex < 0 ||
    targetIndex >= timelineSnaps.length ||
    targetIndex === state.past.length
  ) {
    return state;
  }

  const targetSnap = timelineSnaps[targetIndex];
  const targetMeta = timelineMetas[targetIndex];
  return {
    present: cloneCircuit(targetSnap.components, targetSnap.connections),
    past: timelineSnaps
      .slice(0, targetIndex)
      .map((s) => cloneCircuit(s.components, s.connections)),
    future: timelineSnaps
      .slice(targetIndex + 1)
      .map((s) => cloneCircuit(s.components, s.connections))
      .reverse(),
    pastMeta: timelineMetas.slice(0, targetIndex),
    presentMeta: targetMeta,
    futureMeta: timelineMetas.slice(targetIndex + 1).reverse(),
  };
}

/** Keeps the current circuit snapshot as the sole baseline checkpoint and clears past/future stacks. */
export function clearHistoryStacks(state: HistoryState): HistoryState {
  const { presentMeta } = normalizeMetaStacks(state);
  const present = cloneCircuit(state.present.components, state.present.connections);
  return {
    present,
    past: [],
    future: [],
    pastMeta: [],
    presentMeta: {
      ...presentMeta,
      componentCount: present.components.length,
      connectionCount: present.connections.length,
    },
    futureMeta: [],
  };
}

/** Projects past, present, and future stacks into an ordered chronological timeline for UI display. */
export function getHistoryTimeline(state: HistoryState): HistoryTimelineEntry[] {
  const { pastMeta, presentMeta, futureMeta } = normalizeMetaStacks(state);
  const currentIndex = state.past.length;
  const timelineSnaps: CircuitSnapshot[] = [
    ...state.past,
    state.present,
    ...[...state.future].reverse(),
  ];
  const timelineMetas: HistoryEntryMeta[] = [
    ...pastMeta,
    presentMeta,
    ...[...futureMeta].reverse(),
  ];

  return timelineSnaps.map((snap, index) => ({
    index,
    isCurrent: index === currentIndex,
    isPast: index < currentIndex,
    isFuture: index > currentIndex,
    meta: timelineMetas[index],
    componentCount: snap.components.length,
    connectionCount: snap.connections.length,
  }));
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
    (next: CircuitSnapshot, snapshotBefore?: CircuitSnapshot, meta?: HistoryEntryInput) => {
      lastCoalesceRef.current = { key: '', time: 0 };
      applyNextState(commitHistoryState(historyRef.current, next, snapshotBefore, meta));
    },
    [applyNextState]
  );

  const commitCoalesced = useCallback(
    (coalesceKey: string, next: CircuitSnapshot, meta?: HistoryEntryInput) => {
      const now = Date.now();
      const isSameBurst =
        lastCoalesceRef.current.key === coalesceKey && now - lastCoalesceRef.current.time < 450;
      lastCoalesceRef.current = { key: coalesceKey, time: now };

      const nextState = isSameBurst
        ? replacePresentState(historyRef.current, next, meta)
        : commitHistoryState(historyRef.current, next, undefined, meta);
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
    (next: CircuitSnapshot, meta?: HistoryEntryInput) => {
      lastCoalesceRef.current = { key: '', time: 0 };
      applyNextState(createHistoryState(next, meta));
    },
    [applyNextState]
  );

  const undo = useCallback((): boolean => {
    lastCoalesceRef.current = { key: '', time: 0 };
    if (historyRef.current.past.length === 0) return false;
    const nextState = undoHistoryState(historyRef.current);
    applyNextState(nextState);
    callbacksRef.current.onSelectComp?.(null);
    callbacksRef.current.onSelectConn?.(null);
    callbacksRef.current.onStatus?.(
      nextState.presentMeta ? `Undo → ${nextState.presentMeta.label}` : 'Undid last action'
    );
    return true;
  }, [applyNextState]);

  const redo = useCallback((): boolean => {
    lastCoalesceRef.current = { key: '', time: 0 };
    if (historyRef.current.future.length === 0) return false;
    const nextState = redoHistoryState(historyRef.current);
    applyNextState(nextState);
    callbacksRef.current.onStatus?.(
      nextState.presentMeta ? `Redo → ${nextState.presentMeta.label}` : 'Redid action'
    );
    return true;
  }, [applyNextState]);

  const jumpToHistory = useCallback(
    (targetIndex: number): boolean => {
      lastCoalesceRef.current = { key: '', time: 0 };
      const cur = historyRef.current;
      const nextState = jumpToHistoryIndex(cur, targetIndex);
      if (nextState === cur) return false;
      applyNextState(nextState);
      callbacksRef.current.onSelectComp?.(null);
      callbacksRef.current.onSelectConn?.(null);
      callbacksRef.current.onCircuitMutated?.(
        nextState.present.components,
        nextState.present.connections
      );
      callbacksRef.current.onStatus?.(
        `History #${targetIndex + 1}: ${nextState.presentMeta?.label ?? 'Restored state'}`
      );
      return true;
    },
    [applyNextState]
  );

  const clearHistory = useCallback(() => {
    lastCoalesceRef.current = { key: '', time: 0 };
    applyNextState(clearHistoryStacks(historyRef.current));
    callbacksRef.current.onStatus?.('Cleared edit history stack');
  }, [applyNextState]);

  const placeSymbol = useCallback(
    (
      symbolId: string,
      pt: Point,
      gridSize = 20,
      snapEnabled = true,
      propertyOverrides?: Record<string, number | string | boolean>
    ) => {
      const def = SYMBOL_MAP[symbolId];
      if (!def) return;
      const { components: curComps, connections: curConns } = presentRef.current;
      const [w, h] = def.defaultSize ?? [80, 60];
      const existingCount = curComps.filter((c) => c.type === symbolId).length;
      const newComp: CircuitComponent = {
        id: makeId('c'),
        type: symbolId,
        name: `${def.shortName} ${existingCount + 1}`,
        x: snapCoord(pt.x - w / 2, gridSize, snapEnabled),
        y: snapCoord(pt.y - h / 2, gridSize, snapEnabled),
        width: w,
        height: h,
        rotation: 0,
        properties: { ...def.defaults, ...(propertyOverrides ?? {}) },
      };
      commit(
        { components: [...curComps, newComp], connections: curConns },
        undefined,
        {
          action: 'place',
          label: `Place ${newComp.name}`,
          detail: `(${Math.round(newComp.x)}, ${Math.round(newComp.y)})`,
        }
      );
      callbacksRef.current.onSelectComp?.(newComp.id);
      callbacksRef.current.onSelectConn?.(null);
      soundFX.place(def.domain);
      callbacksRef.current.onStatus?.(`Placed ${newComp.name}`);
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
      if (oldX === newX && oldY === newY) return;
      const { components: curComps, connections: curConns } = presentRef.current;
      const target = curComps.find((c) => c.id === id);
      const beforeComps = curComps.map((c) => (c.id === id ? { ...c, x: oldX, y: oldY } : c));
      const beforeConns = rebuildConnections(beforeComps, curConns);
      const afterComps = curComps.map((c) => (c.id === id ? { ...c, x: newX, y: newY } : c));
      const afterConns = rebuildConnections(afterComps, curConns);
      commit(
        { components: afterComps, connections: afterConns },
        { components: beforeComps, connections: beforeConns },
        {
          action: 'move',
          label: `Move ${target?.name ?? 'component'}`,
          detail: `(${Math.round(newX)}, ${Math.round(newY)})`,
        }
      );
    },
    [commit]
  );

  const commitMoves = useCallback(
    (origPositions: Record<string, Point>, nextPositions: Record<string, Point>) => {
      const movedEntries = Object.keys(nextPositions).filter((id) => {
        const o = origPositions[id];
        const n = nextPositions[id];
        return o && n && (o.x !== n.x || o.y !== n.y);
      });
      if (movedEntries.length === 0) return;

      const { components: curComps, connections: curConns } = presentRef.current;
      const origIds = new Set(Object.keys(origPositions));
      const nextIds = new Set(Object.keys(nextPositions));
      const movedComps = curComps.filter((c) => movedEntries.includes(c.id));
      const groupNames = new Set(movedComps.map((c) => c.groupName).filter(Boolean));
      const groupIds = new Set(movedComps.map((c) => c.groupId).filter(Boolean));
      const moveLabel =
        movedComps.length === 1
          ? `Move ${movedComps[0].name}`
          : groupIds.size === 1 && groupNames.size === 1
            ? `Move "${[...groupNames][0]}" (${movedComps.length})`
            : `Move ${movedComps.length} components`;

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
        { components: beforeComps, connections: beforeConns },
        { action: 'move', label: moveLabel }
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
      if (
        oldRect.x === newRect.x &&
        oldRect.y === newRect.y &&
        oldRect.w === newRect.w &&
        oldRect.h === newRect.h
      ) {
        return;
      }
      const { components: curComps, connections: curConns } = presentRef.current;
      const target = curComps.find((c) => c.id === id);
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
        { components: beforeComps, connections: beforeConns },
        {
          action: 'resize',
          label: `Resize ${target?.name ?? 'component'}`,
          detail: `${Math.round(newRect.w)}×${Math.round(newRect.h)}`,
        }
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
        { components: beforeComps, connections: beforeConns },
        {
          action: 'transform',
          label:
            options?.statusMessage ??
            `Transform ${Object.keys(nextTransforms).length} components`,
        }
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
      commit(
        { components: curComps, connections: [...curConns, conn] },
        undefined,
        {
          action: 'wire',
          label: `Wire ${from.label} → ${to.label}`,
          detail:
            fromComp && toComp ? `${fromComp.name} → ${toComp.name}` : undefined,
        }
      );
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
        { components: curComps, connections: beforeConns },
        { action: 'wire_edit', label: statusMessage || 'Reroute wire' }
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
      const colorLabel = normalized
        ? connIds.length === 1
          ? `Wire color ${normalized.toUpperCase()}`
          : `Color ${connIds.length} wires`
        : connIds.length === 1
          ? 'Reset wire color'
          : `Reset ${connIds.length} wire colors`;
      if (coalesce) {
        commitCoalesced(`wire-color:${connIds.join(',')}`, snapshot, {
          action: 'wire_edit',
          label: colorLabel,
        });
      } else {
        commit(snapshot, undefined, { action: 'wire_edit', label: colorLabel });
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

  const deleteComp = useCallback(
    (id: string) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const target = curComps.find((c) => c.id === id);
      if (!target) return;
      commit(
        {
          components: pruneSingletonGroups(curComps.filter((c) => c.id !== id)),
          connections: curConns.filter((c) => c.from_component !== id && c.to_component !== id),
        },
        undefined,
        { action: 'delete', label: `Delete ${target.name}` }
      );
      soundFX.delete();
      callbacksRef.current.onStatus?.(`Deleted ${target.name}`);
    },
    [commit]
  );

  const deleteComps = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      const { components: curComps, connections: curConns } = presentRef.current;
      const targets = curComps.filter((c) => idSet.has(c.id));
      if (targets.length === 0) return;
      commit(
        {
          components: pruneSingletonGroups(curComps.filter((c) => !idSet.has(c.id))),
          connections: curConns.filter(
            (c) => !idSet.has(c.from_component) && !idSet.has(c.to_component)
          ),
        },
        undefined,
        {
          action: 'delete',
          label:
            targets.length === 1
              ? `Delete ${targets[0].name}`
              : `Delete ${targets.length} components`,
        }
      );
      soundFX.delete();
      callbacksRef.current.onStatus?.(
        targets.length === 1
          ? `Deleted ${targets[0].name}`
          : `Deleted ${targets.length} components`
      );
    },
    [commit]
  );

  const deleteConn = useCallback(
    (id: string) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const target = curConns.find((c) => c.id === id);
      if (!target) return;
      commit(
        {
          components: curComps,
          connections: curConns.filter((c) => c.id !== id),
        },
        undefined,
        {
          action: 'delete',
          label: `Delete wire ${target.from_port} → ${target.to_port}`,
        }
      );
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
      const removedCount = curConns.filter((c) => idSet.has(c.id)).length;
      if (removedCount === 0) return;
      commit(
        {
          components: curComps,
          connections: curConns.filter((c) => !idSet.has(c.id)),
        },
        undefined,
        {
          action: 'delete',
          label: removedCount === 1 ? 'Delete wire' : `Delete ${removedCount} wires`,
        }
      );
      soundFX.delete();
      callbacksRef.current.onStatus?.(
        removedCount === 1 ? 'Deleted wire' : `Deleted ${removedCount} wires`
      );
    },
    [commit]
  );

  const deleteSelection = useCallback(
    (compIds: string[], connIds: string[]) => {
      if (compIds.length === 0 && connIds.length === 0) return;
      const res = applyDeleteSelection(presentRef.current, compIds, connIds);
      if (res.deletedComps === 0 && res.deletedConns === 0) return;
      const parts: string[] = [];
      if (res.deletedComps > 0) {
        parts.push(`${res.deletedComps} ${res.deletedComps === 1 ? 'component' : 'components'}`);
      }
      if (res.deletedConns > 0) {
        parts.push(`${res.deletedConns} ${res.deletedConns === 1 ? 'wire' : 'wires'}`);
      }
      const singleComp =
        res.deletedComps === 1 && res.deletedConns === 0
          ? presentRef.current.components.find((c) => compIds.includes(c.id))
          : undefined;
      commit(res.next, undefined, {
        action: 'delete',
        label: singleComp ? `Delete ${singleComp.name}` : `Delete ${parts.join(' & ')}`,
      });
      soundFX.delete();
      callbacksRef.current.onStatus?.(`Deleted ${parts.join(' and ')}`);
    },
    [commit]
  );

  const rotateComp = useCallback(
    (id: string, deltaDeg = 90) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const target = curComps.find((c) => c.id === id);
      const nextComps = curComps.map((c) =>
        c.id === id ? { ...c, rotation: ((((c.rotation || 0) + deltaDeg) % 360) + 360) % 360 } : c
      );
      const nextConns = rebuildConnections(nextComps, curConns);
      const label =
        deltaDeg === -90 || deltaDeg === 270
          ? '90° CCW'
          : deltaDeg === 180
            ? '180°'
            : '90° CW';
      commit(
        { components: nextComps, connections: nextConns },
        undefined,
        { action: 'rotate', label: `Rotate ${target?.name ?? 'component'} ${label}` }
      );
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
      const label =
        deltaDeg === -90 || deltaDeg === 270
          ? '90° CCW'
          : deltaDeg === 180
            ? '180°'
            : '90° CW';
      commit(
        { components: nextComps, connections: nextConns },
        undefined,
        {
          action: 'rotate',
          label:
            ids.length === 1
              ? `Rotate component ${label}`
              : `Rotate ${ids.length} components ${label}`,
        }
      );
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
      const target = curComps.find((c) => c.id === compId);
      const nextComps = curComps.map((c) => (c.id === compId ? { ...c, [field]: value } : c));
      const nextConns = field !== 'name' ? rebuildConnections(nextComps, curConns) : curConns;
      const action: HistoryActionType =
        field === 'x' || field === 'y'
          ? 'move'
          : field === 'rotation'
            ? 'rotate'
            : 'property';
      commitCoalesced(
        `field:${compId}:${field}`,
        { components: nextComps, connections: nextConns },
        {
          action,
          label:
            field === 'x' || field === 'y'
              ? `Move ${target?.name ?? 'component'}`
              : field === 'rotation'
                ? `Rotate ${target?.name ?? 'component'}`
                : `Rename ${target?.name ?? 'component'}`,
          detail: `${field} = ${String(value)}`,
        }
      );
      callbacksRef.current.onCircuitMutated?.(nextComps, nextConns);
    },
    [commitCoalesced]
  );

  const updateProperty = useCallback(
    (compId: string, key: string, value: number | string | boolean) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const target = curComps.find((c) => c.id === compId);
      const nextComps = curComps.map((c) =>
        c.id === compId ? { ...c, properties: { ...c.properties, [key]: value } } : c
      );
      commitCoalesced(
        `prop:${compId}:${key}`,
        { components: nextComps, connections: curConns },
        {
          action: 'property',
          label: `Set ${target?.name ?? 'component'} ${key}`,
          detail:
            typeof value === 'string' && value.length > 24
              ? `${key} updated`
              : `${key}: ${String(value)}`,
        }
      );
      callbacksRef.current.onCircuitMutated?.(nextComps, curConns);
    },
    [commitCoalesced]
  );

  const updateProperties = useCallback(
    (compId: string, patch: Record<string, number | string | boolean>) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const target = curComps.find((c) => c.id === compId);
      const nextComps = curComps.map((c) =>
        c.id === compId ? { ...c, properties: { ...c.properties, ...patch } } : c
      );
      const keys = Object.keys(patch);
      commit(
        { components: nextComps, connections: curConns },
        undefined,
        {
          action: 'property',
          label: `Update ${target?.name ?? 'component'}`,
          detail: keys.slice(0, 3).join(', '),
        }
      );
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
      commit(
        { components: nextComps, connections: curConns },
        undefined,
        {
          action: 'actuate',
          label: targetName ? `${targetName} → ${statusLabel}` : 'Toggle actuator',
        }
      );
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
      const { groupId: _gid, groupName: _gname, ...baseSource } = source;
      const copy: CircuitComponent = {
        ...baseSource,
        id: makeId('c'),
        name: `${def?.shortName ?? source.type} ${existingCount + 1}`,
        x: source.x + 40,
        y: source.y + 40,
        properties: { ...source.properties },
      };
      commit(
        { components: [...curComps, copy], connections: curConns },
        undefined,
        { action: 'duplicate', label: `Duplicate ${source.name}` }
      );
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
      const parts = [
        `${res.newCompIds.length} ${res.newCompIds.length === 1 ? 'component' : 'components'}`,
      ];
      if (res.newConnIds.length > 0) {
        parts.push(`${res.newConnIds.length} ${res.newConnIds.length === 1 ? 'wire' : 'wires'}`);
      }
      commit(res.next, undefined, {
        action: 'duplicate',
        label: `Duplicate ${parts.join(' & ')}`,
      });
      const firstComp = res.next.components.find((c) => c.id === res.newCompIds[0]);
      soundFX.place(firstComp ? SYMBOL_MAP[firstComp.type]?.domain : undefined);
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
      commit(
        { components: nextComps, connections: nextConns },
        undefined,
        { action: 'property', label: `Change type to ${nextLabel}` }
      );
      soundFX.toggle();
      callbacksRef.current.onStatus?.(`Changed component to ${nextLabel}`);
      callbacksRef.current.onCircuitMutated?.(nextComps, nextConns);
    },
    [commit]
  );

  const groupComponents = useCallback(
    (compIds: string[], groupName?: string): string | null => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const res = applyGroupComponents(curComps, compIds, groupName);
      if (!res.groupId) return null;
      commit(
        { components: res.components, connections: curConns },
        undefined,
        { action: 'group', label: `Group "${res.groupName}" (${res.memberCount})` }
      );
      soundFX.place();
      callbacksRef.current.onStatus?.(
        `Grouped ${res.memberCount} components into "${res.groupName}"`
      );
      return res.groupId;
    },
    [commit]
  );

  const ungroupComponents = useCallback(
    (compIds: string[]): number => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const res = applyUngroupComponents(curComps, compIds);
      if (res.ungroupedCount === 0) return 0;
      commit(
        { components: res.components, connections: curConns },
        undefined,
        {
          action: 'ungroup',
          label:
            res.groupNames.length === 1
              ? `Ungroup "${res.groupNames[0]}"`
              : `Ungroup ${res.ungroupedCount} components`,
        }
      );
      soundFX.toggle();
      callbacksRef.current.onStatus?.(
        res.groupNames.length === 1
          ? `Ungrouped "${res.groupNames[0]}" (${res.ungroupedCount} components)`
          : `Ungrouped ${res.ungroupedCount} components`
      );
      return res.ungroupedCount;
    },
    [commit]
  );

  const renameComponentGroup = useCallback(
    (groupId: string, nextName: string) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const nextComps = applyRenameComponentGroup(curComps, groupId, nextName);
      if (nextComps === curComps) return;
      commit(
        { components: nextComps, connections: curConns },
        undefined,
        { action: 'group', label: `Rename group "${nextName.trim()}"` }
      );
      callbacksRef.current.onStatus?.(`Renamed group to "${nextName.trim()}"`);
    },
    [commit]
  );

  const historyEntries = useMemo(() => getHistoryTimeline(history), [history]);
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
    groupComponents,
    ungroupComponents,
    renameComponentGroup,
  };
}
