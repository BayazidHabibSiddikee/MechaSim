import { useCallback, useRef, useState } from 'react';
import { CircuitComponent, CircuitConnection } from '../types/circuit';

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

/**
 * Centralized Undo/Redo hook covering ALL circuit mutations:
 * placement, movement, resizing, rotation, wiring, deletion,
 * AND Properties Panel field/parameter edits (with smart coalescing).
 * All React state updates are 100% pure with synchronous ref consistency.
 */
export function useHistory(initial: CircuitSnapshot) {
  const [history, setHistory] = useState<HistoryState>(() => createHistoryState(initial));

  const historyRef = useRef<HistoryState>(history);
  historyRef.current = history;

  const presentRef = useRef<CircuitSnapshot>(history.present);
  presentRef.current = history.present;

  // Coalescing metadata so continuous slider/text input pushes a single undo frame
  const lastCoalesceRef = useRef<{ key: string; time: number }>({ key: '', time: 0 });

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

  /**
   * Commit a property or coordinate edit with automatic coalescing (450ms window on same key),
   * guaranteeing Ctrl+Z undoes every inspector edit cleanly without spamming undo frames.
   */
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

  /** Live preview update (during drag/resize before commit) — pure state update, no history entry yet. */
  const setLive = useCallback(
    (next: CircuitSnapshot) => {
      applyNextState(replacePresentState(historyRef.current, next));
    },
    [applyNextState]
  );

  /** Reset circuit and clear undo/redo stacks (e.g. loading a preset or JSON file). */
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
    return true;
  }, [applyNextState]);

  const redo = useCallback((): boolean => {
    lastCoalesceRef.current = { key: '', time: 0 };
    if (historyRef.current.future.length === 0) return false;
    applyNextState(redoHistoryState(historyRef.current));
    return true;
  }, [applyNextState]);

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
  };
}
