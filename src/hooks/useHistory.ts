export type { CircuitSnapshot, HistoryState } from './useHistoryManager';
export {
  cloneCircuit,
  commitHistoryState,
  createHistoryState,
  rebuildConnections,
  redoHistoryState,
  replacePresentState,
  undoHistoryState,
} from './useHistoryManager';
import { CircuitSnapshot, useHistoryManager } from './useHistoryManager';

/** Backward-compatible wrapper over useHistoryManager. */
export function useHistory(initial: CircuitSnapshot) {
  return useHistoryManager({ initial });
}
