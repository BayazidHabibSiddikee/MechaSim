import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CircuitComponent,
  CircuitConnection,
  SimMode,
  SimulationSnapshot,
} from '../types/circuit';
import { FluidSimEngine } from '../engine/simulation';
import { TelemetryPoint } from '../components/TelemetryGraph';
import { soundFX } from '../utils/sound';

/**
 * Pure fixed-timestep accumulator calculation.
 * Guarantees exact 0.5x, 1x, 2x, and 4x simulation speeds without setInterval clamping bugs.
 */
export function advanceAccumulator(
  accumulatorSec: number,
  realDeltaSec: number,
  simSpeed: number,
  fixedDt = 0.02,
  maxStepsPerFrame = 10
): { steps: number; nextAccumulatorSec: number } {
  const clampedDelta = Math.max(0, Math.min(0.1, realDeltaSec));
  let acc = accumulatorSec + clampedDelta * simSpeed;
  let steps = 0;
  while (acc >= fixedDt - 1e-9 && steps < maxStepsPerFrame) {
    acc -= fixedDt;
    steps += 1;
  }
  // Prevent spiral of death if tab was backgrounded
  if (steps === maxStepsPerFrame && acc > fixedDt) {
    acc = 0;
  }
  return { steps, nextAccumulatorSec: Math.max(0, acc) };
}

export interface UseSimulationLifecycleArgs {
  components: CircuitComponent[];
  connections: CircuitConnection[];
  simMode: SimMode;
  onStatus: (msg: string) => void;
}

/**
 * Manages the full simulation engine lifecycle:
 * - Deterministic requestAnimationFrame fixed-timestep accumulator (0.5x–4x)
 * - Start / Pause / Step / Reset controls with audio cues
 * - Live Recharts telemetry history sampling (~12.5 Hz rolling window)
 * - Immediate single-step synchronization after valve/switch actuation or parameter changes
 */
export function useSimulationLifecycle({
  components,
  connections,
  simMode,
  onStatus,
}: UseSimulationLifecycleArgs) {
  const [simRunning, setSimRunning] = useState(false);
  const [simSpeed, setSimSpeed] = useState<number>(1);
  const [simSnapshot, setSimSnapshot] = useState<SimulationSnapshot | null>(null);
  const [telemetryHistory, setTelemetryHistory] = useState<Record<string, TelemetryPoint[]>>({});

  const engineRef = useRef<FluidSimEngine>(new FluidSimEngine());
  const compsRef = useRef(components);
  const connsRef = useRef(connections);
  const lastSampleTimeRef = useRef<number>(-1);
  const simRunningRef = useRef(simRunning);
  const simSnapshotRef = useRef(simSnapshot);

  compsRef.current = components;
  connsRef.current = connections;
  simRunningRef.current = simRunning;
  simSnapshotRef.current = simSnapshot;

  useEffect(() => {
    engineRef.current.setMode(simMode);
  }, [simMode]);

  const recordTelemetrySample = useCallback((snap: SimulationSnapshot, force = false) => {
    // Sample every 0.08s of simulation time (~12.5 Hz) for smooth Recharts rendering
    if (!force && snap.time - lastSampleTimeRef.current < 0.075) return;
    lastSampleTimeRef.current = snap.time;
    const t = Number(snap.time.toFixed(2));
    setTelemetryHistory((prev) => {
      const next: Record<string, TelemetryPoint[]> = { ...prev };
      for (const comp of compsRef.current) {
        const st = snap.componentStates[comp.id];
        if (!st) continue;
        const pressure = Number((st.pressureA ?? st.reading ?? 0).toFixed(2));
        const pressureB =
          st.pressureB !== undefined ? Number(st.pressureB.toFixed(2)) : undefined;
        const flow = Number((st.flowRate ?? 0).toFixed(2));
        const arr = next[comp.id]
          ? [...next[comp.id], { t, pressure, pressureB, flow }]
          : [{ t, pressure, pressureB, flow }];
        next[comp.id] = arr.length > 160 ? arr.slice(arr.length - 160) : arr;
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (!simRunning) return;
    let rafId = 0;
    let lastTime = performance.now();
    let accumulatorSec = 0;

    const tick = (now: number) => {
      const realDeltaSec = (now - lastTime) / 1000;
      lastTime = now;

      const { steps, nextAccumulatorSec } = advanceAccumulator(
        accumulatorSec,
        realDeltaSec,
        simSpeed,
        engineRef.current.dt
      );
      accumulatorSec = nextAccumulatorSec;

      if (steps > 0) {
        let latestSnap: SimulationSnapshot | null = null;
        for (let i = 0; i < steps; i++) {
          latestSnap = engineRef.current.step(compsRef.current, connsRef.current);
          recordTelemetrySample(latestSnap);
        }
        if (latestSnap) {
          setSimSnapshot(latestSnap);
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [simRunning, simSpeed, recordTelemetrySample]);

  const toggleSim = useCallback(() => {
    if (simRunningRef.current) {
      setSimRunning(false);
      soundFX.simStop();
      onStatus('Simulation paused');
    } else {
      soundFX.simStart();
      const snap = engineRef.current.step(compsRef.current, connsRef.current);
      setSimSnapshot(snap);
      recordTelemetrySample(snap, true);
      setSimRunning(true);
      onStatus('Simulation running — click valves/switches with Actuate (A) or double-click');
    }
  }, [onStatus, recordTelemetrySample]);

  const stepSim = useCallback(() => {
    const snap = engineRef.current.step(compsRef.current, connsRef.current);
    setSimSnapshot(snap);
    recordTelemetrySample(snap, true);
    onStatus(`Stepped to t = ${snap.time.toFixed(2)}s`);
  }, [onStatus, recordTelemetrySample]);

  /** Step once with explicit next circuit snapshot (called purely outside React state updaters). */
  const stepIfActive = useCallback(
    (nextComps: CircuitComponent[], nextConns: CircuitConnection[]) => {
      if (!simRunningRef.current && !simSnapshotRef.current) return;
      const snap = engineRef.current.step(nextComps, nextConns);
      setSimSnapshot(snap);
      recordTelemetrySample(snap);
    },
    [recordTelemetrySample]
  );

  const resetSim = useCallback(
    (silent = false) => {
      setSimRunning(false);
      engineRef.current.reset();
      lastSampleTimeRef.current = -1;
      setSimSnapshot(null);
      setTelemetryHistory({});
      if (!silent) onStatus('Simulation reset');
    },
    [onStatus]
  );

  const clearTelemetry = useCallback(() => {
    lastSampleTimeRef.current = -1;
    setTelemetryHistory({});
  }, []);

  return {
    simRunning,
    simSpeed,
    setSimSpeed,
    simSnapshot,
    telemetryHistory,
    toggleSim,
    stepSim,
    stepIfActive,
    resetSim,
    clearTelemetry,
  };
}
