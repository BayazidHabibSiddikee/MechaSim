import {
  FirmwarePatchSpec,
  McuCoordinatorConfig,
  McuCycleCoordinator,
  McuCycleInstanceSnapshot,
  McuPatchMode,
} from './mcuCycleSimulator';

export type McuWorkerCommand =
  | {
      type: 'SYNC_SYSTEM';
      boards: McuCoordinatorConfig[];
      inputsByMcu?: Record<string, { inputVoltages: Record<string, number>; powered: boolean }>;
      simTimeMs?: number;
    }
  | {
      type: 'UPDATE_INPUTS';
      inputsByMcu: Record<string, { inputVoltages: Record<string, number>; powered: boolean }>;
      simTimeMs: number;
    }
  | {
      type: 'APPLY_PATCH';
      mcuId: string;
      patch: FirmwarePatchSpec;
      revision: number;
      patchMode: McuPatchMode;
    }
  | {
      type: 'SET_RUNNING';
      running: boolean;
      simSpeed: number;
      simTimeMs?: number;
    }
  | {
      type: 'STEP_TICK';
      dtSec: number;
      simTimeMs: number;
      inputsByMcu?: Record<string, { inputVoltages: Record<string, number>; powered: boolean }>;
    }
  | {
      type: 'STEP_INSTRUCTION';
      mcuId: string;
      simTimeMs?: number;
      inputVoltages?: Record<string, number>;
    }
  | {
      type: 'SET_HALTED';
      mcuId: string;
      halted: boolean;
    }
  | {
      type: 'CLEAR_SERIAL';
      mcuId: string;
    }
  | {
      type: 'HARD_RESET';
      mcuId: string;
      simTimeMs?: number;
    }
  | {
      type: 'RESET';
    };

export type McuWorkerEvent =
  | {
      type: 'CYCLE_SNAPSHOT';
      snapshots: Record<string, McuCycleInstanceSnapshot>;
      simTimeMs: number;
    }
  | {
      type: 'PATCH_APPLIED';
      mcuId: string;
      snapshot: McuCycleInstanceSnapshot | null;
      compileOk: boolean;
      programBytes: number;
      sramBytes: number;
      errors: Array<{ line: number; message: string }>;
    };

interface WorkerGlobalLike {
  postMessage: (msg: McuWorkerEvent) => void;
  onmessage: ((ev: MessageEvent<McuWorkerCommand>) => void) | null;
}

const workerScope = globalThis as unknown as WorkerGlobalLike;

/**
 * Creates a self-contained worker message handler backed by a McuCycleCoordinator.
 * Exported separately so unit tests can exercise the exact worker protocol without DOM Worker globals.
 */
export function createMcuWorkerRuntime(emit: (ev: McuWorkerEvent) => void) {
  const coordinator = new McuCycleCoordinator();
  let running = false;
  let simSpeed = 1;
  let simTimeMs = 0;
  let inputsByMcu: Record<string, { inputVoltages: Record<string, number>; powered: boolean }> = {};
  let timerId: ReturnType<typeof setInterval> | null = null;
  let lastTickWallMs = 0;

  const stopTimer = () => {
    if (timerId !== null) {
      clearInterval(timerId);
      timerId = null;
    }
  };

  const startTimer = () => {
    stopTimer();
    lastTickWallMs = Date.now();
    timerId = setInterval(() => {
      if (!running) return;
      const now = Date.now();
      const wallDtSec = Math.max(0.002, Math.min(0.05, (now - lastTickWallMs) / 1000));
      lastTickWallMs = now;
      const dtSec = wallDtSec * simSpeed;
      simTimeMs += dtSec * 1000;
      const snapshots = coordinator.stepAll(inputsByMcu, dtSec, simTimeMs);
      emit({
        type: 'CYCLE_SNAPSHOT',
        snapshots,
        simTimeMs,
      });
    }, 10);
  };

  const handleCommand = (cmd: McuWorkerCommand) => {
    switch (cmd.type) {
      case 'SYNC_SYSTEM': {
        const activeIds = new Set<string>();
        for (const board of cmd.boards) {
          activeIds.add(board.id);
          coordinator.syncBoard(board);
        }
        coordinator.removeMissing(activeIds);
        if (cmd.inputsByMcu) {
          inputsByMcu = cmd.inputsByMcu;
        }
        if (cmd.simTimeMs !== undefined) {
          simTimeMs = cmd.simTimeMs;
        }
        emit({
          type: 'CYCLE_SNAPSHOT',
          snapshots: coordinator.getAllSnapshots(),
          simTimeMs,
        });
        break;
      }
      case 'UPDATE_INPUTS': {
        inputsByMcu = cmd.inputsByMcu;
        // Gently keep worker clock aligned with main circuit physics clock
        if (Math.abs(cmd.simTimeMs - simTimeMs) > 25 || !running) {
          simTimeMs = cmd.simTimeMs;
        }
        break;
      }
      case 'APPLY_PATCH': {
        const { snapshot, patchResult } = coordinator.applyPatch(
          cmd.mcuId,
          cmd.patch,
          cmd.revision,
          cmd.patchMode
        );
        emit({
          type: 'PATCH_APPLIED',
          mcuId: cmd.mcuId,
          snapshot,
          compileOk: Boolean(patchResult?.compileResult.ok),
          programBytes: patchResult?.compileResult.programBytes ?? 0,
          sramBytes: patchResult?.compileResult.sramBytes ?? 0,
          errors: patchResult?.compileResult.errors ?? [],
        });
        emit({
          type: 'CYCLE_SNAPSHOT',
          snapshots: coordinator.getAllSnapshots(),
          simTimeMs,
        });
        break;
      }
      case 'SET_RUNNING': {
        running = cmd.running;
        simSpeed = cmd.simSpeed;
        if (cmd.simTimeMs !== undefined) {
          simTimeMs = cmd.simTimeMs;
        }
        if (running) {
          startTimer();
        } else {
          stopTimer();
        }
        break;
      }
      case 'STEP_TICK': {
        if (cmd.inputsByMcu) {
          inputsByMcu = cmd.inputsByMcu;
        }
        simTimeMs = cmd.simTimeMs;
        const snapshots = coordinator.stepAll(inputsByMcu, cmd.dtSec, simTimeMs);
        emit({
          type: 'CYCLE_SNAPSHOT',
          snapshots,
          simTimeMs,
        });
        break;
      }
      case 'STEP_INSTRUCTION': {
        const tMs = cmd.simTimeMs ?? simTimeMs;
        coordinator.stepSingleInstruction(cmd.mcuId, tMs, cmd.inputVoltages);
        emit({
          type: 'CYCLE_SNAPSHOT',
          snapshots: coordinator.getAllSnapshots(),
          simTimeMs: tMs,
        });
        break;
      }
      case 'SET_HALTED': {
        coordinator.setHalted(cmd.mcuId, cmd.halted);
        emit({
          type: 'CYCLE_SNAPSHOT',
          snapshots: coordinator.getAllSnapshots(),
          simTimeMs,
        });
        break;
      }
      case 'CLEAR_SERIAL': {
        coordinator.clearSerial(cmd.mcuId);
        emit({
          type: 'CYCLE_SNAPSHOT',
          snapshots: coordinator.getAllSnapshots(),
          simTimeMs,
        });
        break;
      }
      case 'HARD_RESET': {
        coordinator.hardResetBoard(cmd.mcuId, cmd.simTimeMs ?? simTimeMs);
        emit({
          type: 'CYCLE_SNAPSHOT',
          snapshots: coordinator.getAllSnapshots(),
          simTimeMs,
        });
        break;
      }
      case 'RESET': {
        running = false;
        stopTimer();
        simTimeMs = 0;
        coordinator.reset();
        emit({
          type: 'CYCLE_SNAPSHOT',
          snapshots: coordinator.getAllSnapshots(),
          simTimeMs: 0,
        });
        break;
      }
    }
  };

  return {
    handleCommand,
    dispose: stopTimer,
  };
}

// Automatically attach when executed inside a Web Worker environment (and not imported in Node Vitest)
const gAny = globalThis as { importScripts?: unknown; process?: unknown };
const isWorkerContext = typeof window === 'undefined' && typeof gAny.importScripts !== 'undefined';

if (isWorkerContext || (typeof self !== 'undefined' && typeof window === 'undefined' && typeof gAny.process === 'undefined')) {
  const runtime = createMcuWorkerRuntime((ev) => workerScope.postMessage(ev));
  workerScope.onmessage = (ev: MessageEvent<McuWorkerCommand>) => {
    if (ev?.data) runtime.handleCommand(ev.data);
  };
}
