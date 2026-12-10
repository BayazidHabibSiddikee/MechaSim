import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PLCEngine } from '../plc/PLCEngine';
import { PLC_TEMPLATES, lintPLCProgram } from '../plc/editorUtils';
import { dispatchPlcOutputImage, resolveEffectivePlcInputs } from '../plc/ioMapping';
import {
  MAX_TIMING_SAMPLES,
  PlcTimingSample,
  capturePlcTimingSample,
} from '../plc/timingDiagram';
import { ForceValue, PLCMemory, PLCProgram, ScanTelemetry } from '../plc/types';
import { CircuitComponent, SimulationSnapshot } from '../types/circuit';

export interface UsePlcControllerOptions {
  components: CircuitComponent[];
  simSnapshot: SimulationSnapshot | null;
  simRunning: boolean;
  onDriveValve?: (compId: string, valvePos: number, actuated: boolean) => void;
  onDriveComponent?: (compId: string, patch: Record<string, number | string | boolean>) => void;
  onStatus?: (msg: string) => void;
  /** Disable the standalone scan loop when a physical PLC owns execution. */
  scanEnabled?: boolean;
}

export function usePlcController({
  components,
  simSnapshot,
  simRunning,
  onDriveValve,
  onDriveComponent,
  onStatus,
  scanEnabled = true,
}: UsePlcControllerOptions) {
  const engineRef = useRef<PLCEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new PLCEngine(16, 16);
  }

  const [program, setProgram] = useState<PLCProgram>(() => PLC_TEMPLATES[0].program);
  const [plcRunning, setPlcRunning] = useState(false);
  const [forces, setForces] = useState<Record<string, ForceValue>>({});
  const [memory, setMemory] = useState<PLCMemory>(() => engineRef.current!.snapshotMemory());
  const [telemetry, setTelemetry] = useState<ScanTelemetry>(() => ({
    ...engineRef.current!.lastTelemetry,
  }));
  const [timingHistory, setTimingHistory] = useState<PlcTimingSample[]>([]);
  const [timingRecording, setTimingRecording] = useState(true);
  const timeMsRef = useRef(0);
  const lastScanAtRef = useRef<number | null>(null);
  const scanEnabledRef = useRef(scanEnabled);
  scanEnabledRef.current = scanEnabled;

  const refs = useRef({
    components,
    simSnapshot,
    program,
    timingRecording,
    onDriveValve,
    onDriveComponent,
    onStatus,
  });
  refs.current = {
    components,
    simSnapshot,
    program,
    timingRecording,
    onDriveValve,
    onDriveComponent,
    onStatus,
  };

  const warnings = useMemo(() => lintPLCProgram(program), [program]);

  const publishPlantOutputs = useCallback((outVoltages: Record<string, number>) => {
    const {
      components: comps,
      onDriveValve: driveValve,
      onDriveComponent: driveComp,
    } = refs.current;
    dispatchPlcOutputImage(comps, outVoltages, {
      onDriveValve: driveValve,
      onDriveComponent: driveComp,
    });
  }, []);

  const executeScan = useCallback((dtMs: number, recordIfStopped = false) => {
    const engine = engineRef.current!;
    const {
      components: comps,
      simSnapshot: snap,
      program: prog,
      timingRecording: recording,
    } = refs.current;

    // Sample physical plant sensors, switches, and explicit plc_input pins
    const analogInputsV = resolveEffectivePlcInputs(comps, snap);

    const outV = engine.scan(prog, analogInputsV, dtMs);
    const snapMem = engine.snapshotMemory();
    const snapTel: ScanTelemetry = {
      ...engine.lastTelemetry,
      nodePower: { ...engine.lastTelemetry.nodePower },
    };
    setMemory(snapMem);
    setTelemetry(snapTel);

    if (recording && (engine.running || recordIfStopped)) {
      timeMsRef.current += dtMs;
      const sample = capturePlcTimingSample({
        scanIndex: snapTel.scanCount,
        timeMs: timeMsRef.current,
        dtMs,
        plcRunning: engine.running,
        memory: snapMem,
        program: prog,
        telemetry: snapTel,
      });
      setTimingHistory((prev) =>
        prev.length >= MAX_TIMING_SAMPLES
          ? [...prev.slice(prev.length - MAX_TIMING_SAMPLES + 1), sample]
          : [...prev, sample]
      );
    }

    // Drive linked directional valves, solenoids, lamps, relays, and pumps/compressors
    // A STOP scan must propagate the zeroed output image to linked plant
    // components too; otherwise the PLC LEDs go dark while valves/pumps retain
    // their previous actuated state in the physical simulation.
    if (engine.running || recordIfStopped) {
      publishPlantOutputs(outV);
    }
  }, [publishPlantOutputs]);

  // Periodic PLC scan loop when PLC is in RUN mode
  useEffect(() => {
    if (!plcRunning || !scanEnabled) return;
    const intervalMs = 50;
    lastScanAtRef.current = window.performance.now();
    const id = window.setInterval(() => {
      // A target change invalidates a pending interval callback immediately.
      if (!scanEnabledRef.current) return;
      const now = window.performance.now();
      const previous = lastScanAtRef.current ?? now - intervalMs;
      lastScanAtRef.current = now;
      // Cap a delayed browser callback at 250ms. A suspended tab must not
      // fast-forward physical timers by the entire time it was backgrounded.
      const elapsedMs = Math.min(Math.max(now - previous, 0), 250);
      executeScan(elapsedMs);
    }, intervalMs);
    return () => {
      window.clearInterval(id);
      lastScanAtRef.current = null;
    };
  }, [plcRunning, executeScan, scanEnabled]);

  const startPlc = useCallback(() => {
    if (!scanEnabled) {
      refs.current.onStatus?.('Standalone PLC scan is disabled while a schematic PLC is selected');
      return;
    }
    const engine = engineRef.current!;
    if (!engine.running) {
      engine.start();
    }
    lastScanAtRef.current = window.performance.now();
    setPlcRunning(true);
    executeScan(10);
    refs.current.onStatus?.('PLC switched to RUN — Ladder Logic scanning live');
  }, [executeScan, scanEnabled]);

  const stopPlc = useCallback(() => {
    const engine = engineRef.current!;
    // STOP is also required after a single-step scan, where the engine is
    // paused but its last output image may still be driving the plant.
    engine.stop();
    lastScanAtRef.current = null;
    setPlcRunning(false);
    executeScan(10, true);
    refs.current.onStatus?.('PLC switched to STOP (all outputs fail-safe 0V)');
  }, [executeScan]);

  const togglePlcRun = useCallback(() => {
    const engine = engineRef.current!;
    if (engine.running) {
      stopPlc();
    } else {
      startPlc();
    }
  }, [startPlc, stopPlc]);

  const singleScan = useCallback(() => {
    if (!scanEnabled) {
      refs.current.onStatus?.('Single-step the selected schematic PLC through the circuit simulator');
      return;
    }
    const engine = engineRef.current!;
    const wasRunning = engine.running;
    if (!wasRunning) engine.start();
    lastScanAtRef.current = null;
    executeScan(50, true);
    if (!wasRunning) {
      // Keep outputs latched visually for inspection while returning engine to paused state
      engine.running = false;
      engine.lastTelemetry = { ...engine.lastTelemetry, running: false };
      setPlcRunning(false);
    }
    refs.current.onStatus?.(`Executed 1 PLC scan cycle (50ms) — Scan #${engine.lastTelemetry.scanCount}`);
  }, [executeScan, scanEnabled]);

  const clearTimingHistory = useCallback(() => {
    timeMsRef.current = 0;
    setTimingHistory([]);
  }, []);

  const resetPlc = useCallback(() => {
    const engine = engineRef.current!;
    engine.reset();
    timeMsRef.current = 0;
    setMemory(engine.snapshotMemory());
    setTelemetry({ ...engine.lastTelemetry });
    setTimingHistory([]);
    // Reset clears the output memory immediately. Publish that zero image now;
    // a controller that remains in RUN may re-energize outputs on its next scan.
    const resetOutputs = Object.fromEntries(
      Object.keys(engine.memory.Q).map((address) => [address, 0])
    );
    publishPlantOutputs(resetOutputs);
    refs.current.onStatus?.('Reset PLC memory (I/Q/M/T/C)');
  }, [publishPlantOutputs]);

  const setForce = useCallback(
    (address: string, mode: ForceValue) => {
      const engine = engineRef.current!;
      engine.setForce(address, mode);
      setForces((prev) => {
        const next = { ...prev };
        if (mode === 'AUTO') delete next[address];
        else next[address] = mode;
        return next;
      });
      if (engine.running) {
        executeScan(10);
      } else {
        // Immediately reflect forced I/Q/M state in memory preview even when PLC is in STOP
        if (address.startsWith('I')) {
          if (mode === 'FORCE_1') engine.memory.I[address] = true;
          else if (mode === 'FORCE_0') engine.memory.I[address] = false;
          else {
            const analogInputsV = resolveEffectivePlcInputs(
              refs.current.components,
              refs.current.simSnapshot
            );
            engine.memory.I[address] = (analogInputsV[address] ?? 0) >= 15;
          }
        } else if (address.startsWith('Q')) {
          engine.memory.Q[address] = mode === 'FORCE_1';
        } else if (address.startsWith('M')) {
          engine.memory.M[address] = mode === 'FORCE_1';
        }
        setMemory(engine.snapshotMemory());
      }
    },
    [executeScan]
  );

  const loadTemplate = useCallback((templateId: string) => {
    const tpl = PLC_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    engineRef.current!.reset();
    timeMsRef.current = 0;
    setProgram(tpl.program);
    setMemory(engineRef.current!.snapshotMemory());
    setTelemetry({ ...engineRef.current!.lastTelemetry });
    setTimingHistory([]);
    const resetOutputs = Object.fromEntries(
      Object.keys(engineRef.current!.memory.Q).map((address) => [address, 0])
    );
    publishPlantOutputs(resetOutputs);
    refs.current.onStatus?.(`Loaded PLC template: ${tpl.title}`);
  }, [publishPlantOutputs]);

  return {
    program,
    setProgram,
    memory,
    telemetry,
    warnings,
    forces,
    plcRunning,
    timingHistory,
    timingRecording,
    setTimingRecording,
    clearTimingHistory,
    startPlc,
    stopPlc,
    togglePlcRun,
    singleScan,
    resetPlc,
    setForce,
    loadTemplate,
  };
}
