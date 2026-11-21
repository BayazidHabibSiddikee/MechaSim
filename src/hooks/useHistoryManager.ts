import { useCallback, useRef, useState } from 'react';
import {
  CircuitComponent,
  CircuitConnection,
  Point,
  WorldPort,
} from '../types/circuit';
import {
  SYMBOL_MAP,
  findPortOnComponent,
  routeOrthogonalWire,
} from '../symbols/catalog';
import { FluidSimEngine } from '../engine/simulation';
import { soundFX } from '../utils/sound';

export interface CircuitSnapshot {
  components: CircuitComponent[];
  connections: CircuitConnection[];
}

export interface HistoryState {
  present: CircuitSnapshot;
  past: CircuitSnapshot[];
  future: CircuitSnapshot[];
}

const MAX_HISTORY = 50;

export function cloneCircuit(
  components: CircuitComponent[],
  connections: CircuitConnection[]
): CircuitSnapshot {
  return {
    components: components.map((c) => ({ ...c, properties: { ...c.properties } })),
    connections: connections.map((c) => ({ ...c, points: c.points.map((p) => ({ ...p })) })),
  };
}

export function rebuildConnections(
  components: CircuitComponent[],
  connections: CircuitConnection[]
): CircuitConnection[] {
  const compMap = new Map(components.map((c) => [c.id, c]));
  return connections.map((conn) => {
    const fc = compMap.get(conn.from_component);
    const tc = compMap.get(conn.to_component);
    if (!fc || !tc) return conn;
    const fp = findPortOnComponent(fc, conn.from_port);
    const tp = findPortOnComponent(tc, conn.to_port);
    if (!fp || !tp) return conn;
    return {
      ...conn,
      from_port: fp.label,
      to_port: tp.label,
      points: routeOrthogonalWire(fp.pos, tp.pos, fp.side, tp.side),
    };
  });
}

function makeId(prefix: string) {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

/** Pure history state transitions (fully unit-testable without React DOM). */
export function createHistoryState(initial: CircuitSnapshot): HistoryState {
  return {
    present: cloneCircuit(initial.components, initial.connections),
    past: [],
    future: [],
  };
}

export function commitHistoryState(
  state: HistoryState,
  next: CircuitSnapshot,
  snapshotBefore?: CircuitSnapshot
): HistoryState {
  const prevEntry = snapshotBefore
    ? cloneCircuit(snapshotBefore.components, snapshotBefore.connections)
    : cloneCircuit(state.present.components, state.present.connections);
  return {
    present: cloneCircuit(next.components, next.connections),
    past: [...state.past.slice(-(MAX_HISTORY - 1)), prevEntry],
    future: [],
  };
}

export function replacePresentState(state: HistoryState, next: CircuitSnapshot): HistoryState {
  return {
    ...state,
    present: cloneCircuit(next.components, next.connections),
  };
}

export function undoHistoryState(state: HistoryState): HistoryState {
  if (state.past.length === 0) return state;
  const previous = state.past[state.past.length - 1];
  return {
    present: cloneCircuit(previous.components, previous.connections),
    past: state.past.slice(0, -1),
    future: [...state.future, cloneCircuit(state.present.components, state.present.connections)],
  };
}

export function redoHistoryState(state: HistoryState): HistoryState {
  if (state.future.length === 0) return state;
  const next = state.future[state.future.length - 1];
  return {
    present: cloneCircuit(next.components, next.connections),
    past: [...state.past, cloneCircuit(state.present.components, state.present.connections)],
    future: state.future.slice(0, -1),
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
    (next: CircuitSnapshot, snapshotBefore?: CircuitSnapshot) => {
      lastCoalesceRef.current = { key: '', time: 0 };
      applyNextState(commitHistoryState(historyRef.current, next, snapshotBefore));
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

  const placeSymbol = useCallback(
    (symbolId: string, pt: Point) => {
      const def = SYMBOL_MAP[symbolId];
      if (!def) return;
      const { components: curComps, connections: curConns } = presentRef.current;
      const [w, h] = def.defaultSize ?? [80, 60];
      const existingCount = curComps.filter((c) => c.type === symbolId).length;
      const newComp: CircuitComponent = {
        id: makeId('c'),
        type: symbolId,
        name: `${def.shortName} ${existingCount + 1}`,
        x: Math.round((pt.x - w / 2) / 20) * 20,
        y: Math.round((pt.y - h / 2) / 20) * 20,
        width: w,
        height: h,
        rotation: 0,
        properties: { ...def.defaults },
      };
      commit({ components: [...curComps, newComp], connections: curConns });
      callbacksRef.current.onSelectComp?.(newComp.id);
      callbacksRef.current.onSelectConn?.(null);
      soundFX.place();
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

  const createWire = useCallback(
    (from: WorldPort, to: WorldPort) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const dup = curConns.some(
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
      const conn: CircuitConnection = {
        id: makeId('w'),
        from_component: from.compId,
        from_port: from.label,
        to_component: to.compId,
        to_port: to.label,
        points: routeOrthogonalWire(from.pos, to.pos, from.side, to.side),
      };
      commit({ components: curComps, connections: [...curConns, conn] });
      soundFX.wire();
      callbacksRef.current.onStatus?.(`Connected port ${from.label} → ${to.label}`);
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

  const rotateComp = useCallback(
    (id: string) => {
      const { components: curComps, connections: curConns } = presentRef.current;
      const nextComps = curComps.map((c) =>
        c.id === id ? { ...c, rotation: ((c.rotation || 0) + 90) % 360 } : c
      );
      const nextConns = rebuildConnections(nextComps, curConns);
      commit({ components: nextComps, connections: nextConns });
      callbacksRef.current.onStatus?.('Rotated component 90°');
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

  return {
    components: history.present.components,
    connections: history.present.connections,
    presentRef,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    commit,
    commitCoalesced,
    setLive,
    reset,
    undo,
    redo,
    placeSymbol,
    moveCompLive,
    commitMove,
    resizeCompLive,
    commitResize,
    createWire,
    deleteComp,
    deleteConn,
    rotateComp,
    updateField,
    updateProperty,
    updateProperties,
    toggleActuation,
  };
}
