import { SpiceMnaResult, SpiceMnaSolveOptions, solveSpiceDeck } from './spiceMnaSolver';

export interface SpiceWorkerRequestMessage {
  type: 'run';
  runId: number;
  deckText: string;
  options: Omit<SpiceMnaSolveOptions, 'onProgress' | 'shouldCancel'>;
}

export interface SpiceWorkerProgressMessage {
  type: 'progress';
  runId: number;
  percent: number;
}

export interface SpiceWorkerResultMessage {
  type: 'result';
  runId: number;
  result: SpiceMnaResult;
}

export interface SpiceWorkerErrorMessage {
  type: 'error';
  runId: number;
  message: string;
}

export type SpiceWorkerOutgoingMessage =
  | SpiceWorkerProgressMessage
  | SpiceWorkerResultMessage
  | SpiceWorkerErrorMessage;

declare const self: {
  onmessage: ((ev: MessageEvent<SpiceWorkerRequestMessage>) => void) | null;
  postMessage: (msg: SpiceWorkerOutgoingMessage) => void;
};

if (typeof self !== 'undefined' && typeof self.postMessage === 'function') {
  self.onmessage = (ev: MessageEvent<SpiceWorkerRequestMessage>) => {
    const msg = ev.data;
    if (!msg || msg.type !== 'run') return;
    try {
      const result = solveSpiceDeck(msg.deckText, {
        ...msg.options,
        onProgress: (percent) => {
          self.postMessage({
            type: 'progress',
            runId: msg.runId,
            percent,
          });
        },
      });
      self.postMessage({
        type: 'result',
        runId: msg.runId,
        result,
      });
    } catch (err) {
      self.postMessage({
        type: 'error',
        runId: msg.runId,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };
}
