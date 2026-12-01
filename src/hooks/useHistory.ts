export type {
  CircuitSnapshot,
  HistoryActionType,
  HistoryEntryInput,
  HistoryEntryMeta,
  HistoryState,
  HistoryTimelineEntry,
} from './useHistoryManager';
export {
  clearHistoryStacks,
  cloneCircuit,
  commitHistoryState,
  createHistoryState,
  getHistoryTimeline,
  inferHistoryEntryMeta,
  jumpToHistoryIndex,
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
