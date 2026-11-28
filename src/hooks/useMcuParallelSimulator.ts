import { useCallback, useEffect, useRef, useState } from 'react';
import { CircuitComponent, SimulationSnapshot } from '../types/circuit';
import { MCU_TYPES } from '../symbols/catalog';
import { getMcuBoardSpec, McuBoardType } from '../engine/mcuEngine';
import {
  FirmwarePatchSpec,
  McuCoordinatorConfig,
  McuCycleInstanceSnapshot,
  McuPatchMode,
} from '../engine/mcuCycleSimulator';
import type { McuWorkerCommand, McuWorkerEvent } from '../engine/mcuCycleWorker';

export interface UseMcuParallelSimulatorArgs {
  components: CircuitComponent[];
  simRunning: boolean;
  simSpeed: number;
  onWorkerCycleSnapshot?: (snapshots: Record<string, McuCycleInstanceSnapshot>, simTimeMs: number) => void;
}

export function buildMcuCoordinatorConfigs(components: CircuitComponent[]): McuCoordinatorConfig[] {
  const configs: McuCoordinatorConfig[] = [];
  for (const c of components) {
    if (!MCU_TYPES.has(c.type)) continue;
    const spec = getMcuBoardSpec(c.type);
    if (!spec) continue;
    configs.push({
      id: c.id,
      boardType: spec.type as McuBoardType,
      firmware:
        typeof c.properties.uploaded_firmware === 'string'
          ? c.properties.uploaded_firmware
          : spec.defaultFirmware,
      revision: Number(c.properties.firmware_revision ?? 1),
      patchMode: c.properties.patch_mode === 'hot' ? 'hot' : 'reboot',
      autoPower: c.properties.auto_power !== false,
      halted: Boolean(c.properties.cpu_halted),
    });
  }
  return configs;
}

/**
 * Manages the parallel Web Worker running MCU instruction-cycle execution alongside
 * the main circuit physics solver. Falls back transparently to synchronous execution
 * in headless/Node environments where Web Workers are unavailable.
 */
export function useMcuParallelSimulator({
  components,
  simRunning,
  simSpeed,
  onWorkerCycleSnapshot,
}: UseMcuParallelSimulatorArgs) {
  const workerRef = useRef<Worker | null>(null);
  const snapshotsRef = useRef<Record<string, McuCycleInstanceSnapshot>>({});
  const onWorkerSnapshotRef = useRef(onWorkerCycleSnapshot);
  onWorkerSnapshotRef.current = onWorkerCycleSnapshot;

  const [workerActive, setWorkerActive] = useState(false);

  const postCmd = useCallback((cmd: McuWorkerCommand) => {
    workerRef.current?.postMessage(cmd);
  }, []);

  // Spawn dedicated Web Worker thread in browser environments
  useEffect(() => {
    if (typeof Worker === 'undefined') {
      setWorkerActive(false);
      return;
    }

    let worker: Worker | null = null;
    try {
      worker = new Worker(new URL('../engine/mcuCycleWorker.ts', import.meta.url), {
        type: 'module',
      });
      workerRef.current = worker;
      setWorkerActive(true);

      worker.onmessage = (ev: MessageEvent<McuWorkerEvent>) => {
        const msg = ev.data;
        if (!msg) return;
        if (msg.type === 'CYCLE_SNAPSHOT') {
          snapshotsRef.current = msg.snapshots;
          onWorkerSnapshotRef.current?.(msg.snapshots, msg.simTimeMs);
        } else if (msg.type === 'PATCH_APPLIED' && msg.snapshot) {
          snapshotsRef.current = {
            ...snapshotsRef.current,
            [msg.mcuId]: msg.snapshot,
          };
        }
      };

      worker.onerror = () => {
        setWorkerActive(false);
      };
    } catch {
      workerRef.current = null;
      setWorkerActive(false);
    }

    return () => {
      if (worker) {
        worker.terminate();
      }
      workerRef.current = null;
      setWorkerActive(false);
    };
  }, []);

  // Sync MCU board configurations and uploaded firmware patches whenever circuit components change
  useEffect(() => {
    if (!workerRef.current) return;
    const boards = buildMcuCoordinatorConfigs(components);
    postCmd({
      type: 'SYNC_SYSTEM',
      boards,
    });
  }, [components, postCmd]);

  const hasMcus = components.some((c) => MCU_TYPES.has(c.type));

  // Keep Worker parallel loop synced with Run / Pause / Simulation Speed
  useEffect(() => {
    if (!workerRef.current) return;
    postCmd({
      type: 'SET_RUNNING',
      running: simRunning && hasMcus,
      simSpeed,
    });
  }, [simRunning, simSpeed, hasMcus, postCmd]);

  const syncInputsFromSnapshot = useCallback(
    (snap: SimulationSnapshot, comps: CircuitComponent[]) => {
      if (!workerRef.current) return;
      const inputsByMcu: Record<string, { inputVoltages: Record<string, number>; powered: boolean }> = {};
      let count = 0;
      for (const c of comps) {
        if (!MCU_TYPES.has(c.type)) continue;
        const spec = getMcuBoardSpec(c.type);
        const st = snap.componentStates[c.id];
        if (!spec || !st) continue;
        const inputVoltages: Record<string, number> = {};
        for (const pin of spec.gpioPins) {
          inputVoltages[pin] = st.portVoltages?.[pin] ?? (st.plcInputs?.[pin] ? spec.logicVoltage : 0);
        }
        inputsByMcu[c.id] = {
          inputVoltages,
          powered: Boolean(st.energized ?? c.properties.auto_power !== false),
        };
        count++;
      }
      if (count > 0) {
        postCmd({
          type: 'UPDATE_INPUTS',
          inputsByMcu,
          simTimeMs: Math.round(snap.time * 1000),
        });
      }
    },
    [postCmd]
  );

  const applyFirmwarePatch = useCallback(
    (mcuId: string, patch: FirmwarePatchSpec, revision: number, patchMode: McuPatchMode) => {
      postCmd({
        type: 'APPLY_PATCH',
        mcuId,
        patch,
        revision,
        patchMode,
      });
    },
    [postCmd]
  );

  const stepMcuInstruction = useCallback(
    (mcuId: string, simTimeMs: number) => {
      postCmd({
        type: 'STEP_INSTRUCTION',
        mcuId,
        simTimeMs,
      });
    },
    [postCmd]
  );

  const setMcuHalted = useCallback(
    (mcuId: string, halted: boolean) => {
      postCmd({
        type: 'SET_HALTED',
        mcuId,
        halted,
      });
    },
    [postCmd]
  );

  const clearMcuSerial = useCallback(
    (mcuId: string) => {
      const existing = snapshotsRef.current[mcuId];
      if (existing) {
        snapshotsRef.current = {
          ...snapshotsRef.current,
          [mcuId]: {
            ...existing,
            serialBuffer: '',
            consoleLines: [],
          },
        };
      }
      postCmd({
        type: 'CLEAR_SERIAL',
        mcuId,
      });
    },
    [postCmd]
  );

  const hardResetMcu = useCallback(
    (mcuId: string, simTimeMs = 0) => {
      const existing = snapshotsRef.current[mcuId];
      if (existing) {
        const prevLines = existing.consoleLines ?? [];
        snapshotsRef.current = {
          ...snapshotsRef.current,
          [mcuId]: {
            ...existing,
            outputs: {},
            analogOutputs: {},
            pinModes: {},
            vars: {},
            pc: 0,
            sp: existing.sramEnd,
            registers: new Array<number>(existing.registers.length || 32).fill(0),
            changedRegisters: [],
            setupDone: false,
            waitUntilMs: 0,
            waitRemainingMs: 0,
            booted: true,
            cycleCount: 0,
            instructionCount: 0,
            lastStepCycles: 0,
            phase: 'RESET',
            segment: 'SETUP',
            lastInstrText: 'RST',
            consoleLines: [
              ...prevLines.slice(-248),
              `[${(simTimeMs / 1000).toFixed(2)}s] [HARD RESET] EN/RST signal pulse -> rebooted`,
            ],
          },
        };
      }
      postCmd({
        type: 'HARD_RESET',
        mcuId,
        simTimeMs,
      });
    },
    [postCmd]
  );

  const resetWorker = useCallback(() => {
    snapshotsRef.current = {};
    postCmd({ type: 'RESET' });
  }, [postCmd]);

  return {
    workerActive,
    snapshotsRef,
    syncInputsFromSnapshot,
    applyFirmwarePatch,
    stepMcuInstruction,
    setMcuHalted,
    clearMcuSerial,
    hardResetMcu,
    resetWorker,
  };
}
