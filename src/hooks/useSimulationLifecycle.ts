import { RefObject, useCallback, useEffect, useRef, useState } from 'react';
import {
  CircuitComponent,
  CircuitConnection,
  ComponentSimState,
  ScopeProbeMarker,
  SimMode,
  SimulationSnapshot,
} from '../types/circuit';
import {
  FluidSimEngine,
  applyMasterLightingResetToSnapshot,
} from '../engine/simulation';
import {
  CYLINDER_TYPES,
  DIRECTIONAL_VALVE_TYPES,
  INDUSTRIAL_SENSOR_TYPES,
  LIMIT_SWITCH_TYPES,
} from '../symbols/catalog';
import { DisplacementStepPoint, TelemetryPoint } from '../components/TelemetryGraph';
import { ForceValue, PLCMemory } from '../plc/types';
import { soundFX } from '../utils/sound';
import { pushStepFrames, ScopeRingBuffer, ScopeSampleFrame } from '../engine/scopeStream';
import { useMcuParallelSimulator } from './useMcuParallelSimulator';
import type { FirmwarePatchSpec, McuCycleInstanceSnapshot, McuPatchMode } from '../engine/mcuCycleSimulator';
import {
  HardwareRealismConfig,
  createDefaultHardwareRealismConfig,
} from '../engine/efficiencySystem';
import { mediaInterface, simulationEventBus } from '../engine/mediaInterface';

const LADDER_INPUT_PINS = ['I0.0', 'I0.1', 'I0.2', 'I0.3'] as const;
const LADDER_OUTPUT_PINS = ['Q0.0', 'Q0.1', 'Q0.2', 'Q0.3'] as const;

/**
 * Pure sampler that builds a single synchronized Displacement-Step Diagram data frame
 * from the live simulation snapshot and optional workspace Ladder PLC memory.
 */
export function buildDisplacementStepPoint(
  snap: SimulationSnapshot,
  components: CircuitComponent[],
  externalPlcMemory?: PLCMemory | null
): DisplacementStepPoint {
  const stepPoint: DisplacementStepPoint = { t: Number(snap.time.toFixed(2)) };

  for (const comp of components) {
    const st = snap.componentStates[comp.id];
    if (!st) continue;
    if (CYLINDER_TYPES.has(comp.type)) {
      stepPoint[`cyl_${comp.id}`] = Number(((st.position ?? 0) * 100).toFixed(1));
    } else if (DIRECTIONAL_VALVE_TYPES.has(comp.type)) {
      stepPoint[`val_${comp.id}`] = st.valvePos && st.valvePos !== 0 ? 1 : 0;
    } else if (comp.type === 'solenoid') {
      stepPoint[`sol_${comp.id}`] = st.energized ? 1 : 0;
    } else if (LIMIT_SWITCH_TYPES.has(comp.type)) {
      stepPoint[`lim_${comp.id}`] = st.actuated ? 1 : 0;
    } else if (INDUSTRIAL_SENSOR_TYPES.has(comp.type)) {
      stepPoint[`sen_${comp.id}`] = st.energized || st.actuated ? 1 : 0;
    } else if (comp.type === 'plc_8i8o' || comp.type === 'plc_16i16o') {
      const ins = st.plcInputs ?? {};
      const outs = st.plcOutputs ?? {};
      for (const key of LADDER_INPUT_PINS) {
        stepPoint[`plc_${comp.id}_${key}`] = ins[key] ? 1 : 0;
      }
      for (const key of LADDER_OUTPUT_PINS) {
        stepPoint[`plc_${comp.id}_${key}`] = outs[key] ? 1 : 0;
      }
    }
  }

  if (externalPlcMemory) {
    for (const key of LADDER_INPUT_PINS) {
      stepPoint[`ladder_${key}`] = externalPlcMemory.I[key] ? 1 : 0;
    }
    for (const key of LADDER_OUTPUT_PINS) {
      stepPoint[`ladder_${key}`] = externalPlcMemory.Q[key] ? 1 : 0;
    }
  }

  return stepPoint;
}

/**
 * Pure fixed-timestep accumulator calculation.
 * Guarantees exact 0.5x, 1x, 2x, and 4x simulation speeds even under heavy 3D GPU load (down to ~8 FPS)
 * while still preventing runaway tab-backgrounding stalls.
 */
export function advanceAccumulator(
  accumulatorSec: number,
  realDeltaSec: number,
  simSpeed: number,
  fixedDt = 0.02,
  maxStepsPerFrame = 25
): { steps: number; nextAccumulatorSec: number } {
  const clampedDelta = Math.max(0, Math.min(0.25, realDeltaSec));
  let acc = accumulatorSec + clampedDelta * simSpeed;
  let steps = 0;
  while (acc >= fixedDt - 1e-9 && steps < maxStepsPerFrame) {
    acc -= fixedDt;
    steps += 1;
  }
  // Retain bounded carryover up to 2 fixed steps instead of discarding elapsed time on transient frame drops
  const maxCarryover = fixedDt * 2;
  if (steps === maxStepsPerFrame && acc > maxCarryover) {
    acc = maxCarryover;
  }
  return { steps, nextAccumulatorSec: Math.max(0, acc) };
}

export interface UseSimulationLifecycleArgs {
  components: CircuitComponent[];
  connections: CircuitConnection[];
  simMode: SimMode;
  hardwareRealism?: HardwareRealismConfig;
  scopeProbes?: ScopeProbeMarker[];
  externalPlcMemory?: PLCMemory | null;
  externalPlcMemoryRef?: RefObject<PLCMemory | null>;
  onMasterLightingReset?: () => void;
  onStatus: (msg: string) => void;
}


/** Applies a volatile force override to one physical PLC's simulation state. */
export function updatePhysicalPlcForceState(
  states: Record<string, ComponentSimState>,
  component: CircuitComponent,
  address: string,
  mode: ForceValue
): Record<string, ForceValue> {
  if (component.type !== 'plc_8i8o' && component.type !== 'plc_16i16o') return {};
  const normalized = address.trim().toUpperCase();
  const channelCount = component.type === 'plc_16i16o' ? 16 : 8;
  const validChannel = (prefix: 'I' | 'Q') => {
    const match = normalized.match(new RegExp(`^${prefix}(\\d+)\\.(\\d+)import { RefObject, useCallback, useEffect, useRef, useState } from 'react';
import {
  CircuitComponent,
  CircuitConnection,
  ComponentSimState,
  ScopeProbeMarker,
  SimMode,
  SimulationSnapshot,
} from '../types/circuit';
import {
  FluidSimEngine,
  applyMasterLightingResetToSnapshot,
} from '../engine/simulation';
import {
  CYLINDER_TYPES,
  DIRECTIONAL_VALVE_TYPES,
  INDUSTRIAL_SENSOR_TYPES,
  LIMIT_SWITCH_TYPES,
} from '../symbols/catalog';
import { DisplacementStepPoint, TelemetryPoint } from '../components/TelemetryGraph';
import { ForceValue, PLCMemory } from '../plc/types';
import { soundFX } from '../utils/sound';
import { pushStepFrames, ScopeRingBuffer, ScopeSampleFrame } from '../engine/scopeStream';
import { useMcuParallelSimulator } from './useMcuParallelSimulator';
import type { FirmwarePatchSpec, McuCycleInstanceSnapshot, McuPatchMode } from '../engine/mcuCycleSimulator';
import {
  HardwareRealismConfig,
  createDefaultHardwareRealismConfig,
} from '../engine/efficiencySystem';
import { mediaInterface, simulationEventBus } from '../engine/mediaInterface';

const LADDER_INPUT_PINS = ['I0.0', 'I0.1', 'I0.2', 'I0.3'] as const;
const LADDER_OUTPUT_PINS = ['Q0.0', 'Q0.1', 'Q0.2', 'Q0.3'] as const;

/**
 * Pure sampler that builds a single synchronized Displacement-Step Diagram data frame
 * from the live simulation snapshot and optional workspace Ladder PLC memory.
 */
export function buildDisplacementStepPoint(
  snap: SimulationSnapshot,
  components: CircuitComponent[],
  externalPlcMemory?: PLCMemory | null
): DisplacementStepPoint {
  const stepPoint: DisplacementStepPoint = { t: Number(snap.time.toFixed(2)) };

  for (const comp of components) {
    const st = snap.componentStates[comp.id];
    if (!st) continue;
    if (CYLINDER_TYPES.has(comp.type)) {
      stepPoint[`cyl_${comp.id}`] = Number(((st.position ?? 0) * 100).toFixed(1));
    } else if (DIRECTIONAL_VALVE_TYPES.has(comp.type)) {
      stepPoint[`val_${comp.id}`] = st.valvePos && st.valvePos !== 0 ? 1 : 0;
    } else if (comp.type === 'solenoid') {
      stepPoint[`sol_${comp.id}`] = st.energized ? 1 : 0;
    } else if (LIMIT_SWITCH_TYPES.has(comp.type)) {
      stepPoint[`lim_${comp.id}`] = st.actuated ? 1 : 0;
    } else if (INDUSTRIAL_SENSOR_TYPES.has(comp.type)) {
      stepPoint[`sen_${comp.id}`] = st.energized || st.actuated ? 1 : 0;
    } else if (comp.type === 'plc_8i8o' || comp.type === 'plc_16i16o') {
      const ins = st.plcInputs ?? {};
      const outs = st.plcOutputs ?? {};
      for (const key of LADDER_INPUT_PINS) {
        stepPoint[`plc_${comp.id}_${key}`] = ins[key] ? 1 : 0;
      }
      for (const key of LADDER_OUTPUT_PINS) {
        stepPoint[`plc_${comp.id}_${key}`] = outs[key] ? 1 : 0;
      }
    }
  }

  if (externalPlcMemory) {
    for (const key of LADDER_INPUT_PINS) {
      stepPoint[`ladder_${key}`] = externalPlcMemory.I[key] ? 1 : 0;
    }
    for (const key of LADDER_OUTPUT_PINS) {
      stepPoint[`ladder_${key}`] = externalPlcMemory.Q[key] ? 1 : 0;
    }
  }

  return stepPoint;
}

/**
 * Pure fixed-timestep accumulator calculation.
 * Guarantees exact 0.5x, 1x, 2x, and 4x simulation speeds even under heavy 3D GPU load (down to ~8 FPS)
 * while still preventing runaway tab-backgrounding stalls.
 */
export function advanceAccumulator(
  accumulatorSec: number,
  realDeltaSec: number,
  simSpeed: number,
  fixedDt = 0.02,
  maxStepsPerFrame = 25
): { steps: number; nextAccumulatorSec: number } {
  const clampedDelta = Math.max(0, Math.min(0.25, realDeltaSec));
  let acc = accumulatorSec + clampedDelta * simSpeed;
  let steps = 0;
  while (acc >= fixedDt - 1e-9 && steps < maxStepsPerFrame) {
    acc -= fixedDt;
    steps += 1;
  }
  // Retain bounded carryover up to 2 fixed steps instead of discarding elapsed time on transient frame drops
  const maxCarryover = fixedDt * 2;
  if (steps === maxStepsPerFrame && acc > maxCarryover) {
    acc = maxCarryover;
  }
  return { steps, nextAccumulatorSec: Math.max(0, acc) };
}

));
    if (!match) return false;
    const bank = Number(match[1]);
    const bit = Number(match[2]);
    return Number.isInteger(bank) && Number.isInteger(bit) && bit >= 0 && bit < 8 &&
      bank * 8 + bit < channelCount;
  };
  const validMarker = /^M[01]\\.[0-7]$/.test(normalized);
  if (!validChannel('I') && !validChannel('Q') && !validMarker) {
    return states[component.id]?.plcForces ?? {};
  }

  const state = states[component.id] ?? {
    portPressures: {},
    portVoltages: {},
    portLogic: {},
  };
  const next = { ...(state.plcForces ?? {}) };
  if (mode === 'AUTO') delete next[normalized];
  else next[normalized] = mode;
  state.plcForces = Object.keys(next).length > 0 ? next : undefined;
  states[component.id] = state;
  return next;
}

/** Clear only the selected physical PLC's volatile force table. */
export function clearPhysicalPlcForceState(
  states: Record<string, ComponentSimState>,
  componentId: string
): void {
  if (states[componentId]) states[componentId].plcForces = undefined;
}

/**
 * Manages the full simulation engine lifecycle:
 * - Deterministic requestAnimationFrame fixed-timestep accumulator (0.5x–4x)
 * - Start / Pause / Step / Reset controls with audio cues
 * - Live Recharts telemetry & FluidSIM Displacement-Step Diagram history sampling (~12.5 Hz rolling window)
 * - Immediate single-step synchronization after valve/switch actuation or parameter changes
 */
export function useSimulationLifecycle({
  components,
  connections,
  simMode,
  hardwareRealism,
  scopeProbes = [],
  externalPlcMemory,
  externalPlcMemoryRef,
  onMasterLightingReset,
  onStatus,
}: UseSimulationLifecycleArgs) {
  const [simRunning, setSimRunning] = useState(false);
  const [simSpeed, setSimSpeed] = useState<number>(1);
  const [simSnapshot, setSimSnapshot] = useState<SimulationSnapshot | null>(null);
  const [telemetryHistory, setTelemetryHistory] = useState<Record<string, TelemetryPoint[]>>({});
  const [displacementHistory, setDisplacementHistory] = useState<DisplacementStepPoint[]>([]);

  const engineRef = useRef<FluidSimEngine>(new FluidSimEngine());
  const scopeBufferRef = useRef<ScopeRingBuffer>(new ScopeRingBuffer(4800));
  const prevScopeSnapRef = useRef<SimulationSnapshot | null>(null);
  const scopeSubscribersRef = useRef<Set<() => void>>(new Set());
  const compsRef = useRef(components);
  const connsRef = useRef(connections);
  const probesRef = useRef<ScopeProbeMarker[]>(scopeProbes);
  const externalPlcRef = useRef<PLCMemory | null | undefined>(externalPlcMemory);
  const externalPlcSourceRef = useRef<RefObject<PLCMemory | null> | undefined>(externalPlcMemoryRef);
  const onMasterLightingResetRef = useRef(onMasterLightingReset);
  const lastSampleTimeRef = useRef<number>(-1);
  const simRunningRef = useRef(simRunning);
  const simSnapshotRef = useRef(simSnapshot);

  compsRef.current = components;
  connsRef.current = connections;
  probesRef.current = scopeProbes;
  externalPlcRef.current = externalPlcMemory;
  externalPlcSourceRef.current = externalPlcMemoryRef;
  onMasterLightingResetRef.current = onMasterLightingReset;
  simRunningRef.current = simRunning;
  simSnapshotRef.current = simSnapshot;

  const handleWorkerCycleSnapshot = useCallback(
    (snapshots: Record<string, McuCycleInstanceSnapshot>) => {
      if (!simRunningRef.current && simSnapshotRef.current) {
        const synced = engineRef.current.syncExternalMcu(
          compsRef.current,
          connsRef.current,
          snapshots
        );
        setSimSnapshot(synced);
      }
    },
    []
  );

  const mcuParallel = useMcuParallelSimulator({
    components,
    simRunning,
    simSpeed,
    onWorkerCycleSnapshot: handleWorkerCycleSnapshot,
  });

  useEffect(() => {
    engineRef.current.setMode(simMode);
  }, [simMode]);

  useEffect(() => {
    engineRef.current.setHardwareRealism(
      hardwareRealism ?? createDefaultHardwareRealismConfig()
    );
  }, [hardwareRealism]);

  const recordTelemetrySample = useCallback((snap: SimulationSnapshot, force = false) => {
    // Sample every 0.08s of simulation time (~12.5 Hz) for smooth Recharts rendering
    if (!force && snap.time - lastSampleTimeRef.current < 0.075) return;
    lastSampleTimeRef.current = snap.time;
    const t = Number(snap.time.toFixed(2));
    const currentComps = compsRef.current;

    setTelemetryHistory((prev) => {
      const next: Record<string, TelemetryPoint[]> = { ...prev };
      for (const comp of currentComps) {
        const st = snap.componentStates[comp.id];
        if (!st) continue;
        const pressure = Number((st.pressureA ?? st.reading ?? 0).toFixed(2));
        const pressureB =
          st.pressureB !== undefined ? Number(st.pressureB.toFixed(2)) : undefined;
        const flow = Number((st.flowRate ?? 0).toFixed(2));
        const voltage =
          st.instantVoltage !== undefined
            ? Number(st.instantVoltage.toFixed(3))
            : st.voltage !== undefined
              ? Number(st.voltage.toFixed(3))
              : undefined;
        const currentA =
          st.currentA !== undefined ? Number(st.currentA.toFixed(4)) : undefined;
        const measuredValue =
          st.measuredValue !== undefined
            ? Number(st.measuredValue.toFixed(3))
            : st.powerW !== undefined
              ? Number(st.powerW.toFixed(3))
              : undefined;
        const measuredUnit = st.measuredUnit;
        const positionPct =
          st.position !== undefined ? Number((st.position * 100).toFixed(1)) : undefined;
        const speedRpm =
          st.speed !== undefined ? Number(st.speed.toFixed(1)) : undefined;
        const energized =
          st.energized !== undefined || st.logicOut !== undefined || st.actuated !== undefined
            ? st.energized || st.logicOut || st.actuated
              ? 1
              : 0
            : undefined;
        const point: TelemetryPoint = {
          t,
          pressure,
          pressureB,
          flow,
          voltage,
          currentA,
          measuredValue,
          measuredUnit,
          positionPct,
          speedRpm,
          energized,
        };
        const arr = next[comp.id] ? [...next[comp.id], point] : [point];
        next[comp.id] = arr.length > 160 ? arr.slice(arr.length - 160) : arr;
      }
      return next;
    });

    const activePlcMem = externalPlcSourceRef.current?.current ?? externalPlcRef.current ?? null;
    const stepPoint = buildDisplacementStepPoint(snap, currentComps, activePlcMem);

    setDisplacementHistory((prev) => {
      const next = [...prev, stepPoint];
      return next.length > 160 ? next.slice(next.length - 160) : next;
    });
  }, []);

  const notifyScopeSubscribers = useCallback(() => {
    for (const cb of scopeSubscribersRef.current) {
      cb();
    }
  }, []);

  const pushScopeSnapshot = useCallback(
    (
      snap: SimulationSnapshot,
      activeComps: CircuitComponent[],
      activeConns: CircuitConnection[] = connsRef.current
    ) => {
      pushStepFrames(
        scopeBufferRef.current,
        prevScopeSnapRef.current,
        snap,
        activeComps,
        engineRef.current.dt,
        8,
        activeConns,
        probesRef.current
      );
      prevScopeSnapRef.current = snap;
    },
    []
  );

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
          latestSnap = engineRef.current.step(
            compsRef.current,
            connsRef.current,
            mcuParallel.snapshotsRef.current
          );
          pushScopeSnapshot(latestSnap, compsRef.current);
          recordTelemetrySample(latestSnap);
        }
        if (latestSnap) {
          mcuParallel.syncInputsFromSnapshot(latestSnap, compsRef.current);
          notifyScopeSubscribers();
          setSimSnapshot(latestSnap);
          soundFX.updateWorkingAudio(latestSnap, compsRef.current, true);
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      soundFX.stopWorkingAudio();
    };
  }, [simRunning, simSpeed, recordTelemetrySample, pushScopeSnapshot, notifyScopeSubscribers, mcuParallel]);

  const setPlcForce = useCallback(
    (componentId: string, address: string, mode: ForceValue) => {
      const component = compsRef.current.find((candidate) => candidate.id === componentId);
      if (!component) return;
      const nextForces = updatePhysicalPlcForceState(
        engineRef.current.states,
        component,
        address,
        mode
      );
      setSimSnapshot((prev) => {
        const previousState = prev?.componentStates[componentId];
        if (!prev || !previousState) return prev;
        return {
          ...prev,
          componentStates: {
            ...prev.componentStates,
            [componentId]: {
              ...previousState,
              plcForces: Object.keys(nextForces).length > 0 ? { ...nextForces } : undefined,
            },
          },
        };
      });
    },
    []
  );

  const clearPlcForces = useCallback((componentId: string) => {
    clearPhysicalPlcForceState(engineRef.current.states, componentId);
    setSimSnapshot((prev) => {
      const previousState = prev?.componentStates[componentId];
      if (!prev || !previousState || !previousState.plcForces) return prev;
      return {
        ...prev,
        componentStates: {
          ...prev.componentStates,
          [componentId]: { ...previousState, plcForces: undefined },
        },
      };
    });
  }, []);

  // Remove orphaned simulation state when a component is deleted. Re-adding a
  // PLC therefore starts with a clean volatile force table.
  useEffect(() => {
    const liveIds = new Set(components.map((component) => component.id));
    for (const id of Object.keys(engineRef.current.states)) {
      if (!liveIds.has(id)) delete engineRef.current.states[id];
    }
    setSimSnapshot((prev) => {
      if (!prev) return prev;
      const nextStates = Object.fromEntries(
        Object.entries(prev.componentStates).filter(([id]) => liveIds.has(id))
      );
      return Object.keys(nextStates).length === Object.keys(prev.componentStates).length
        ? prev
        : { ...prev, componentStates: nextStates };
    });
  }, [components]);

  const masterResetLights = useCallback(
    (announce = false) => {
      engineRef.current.masterResetLights(compsRef.current);
      setSimSnapshot((prev) =>
        applyMasterLightingResetToSnapshot(prev, compsRef.current, connsRef.current)
      );
      onMasterLightingResetRef.current?.();
      if (announce) {
        onStatus('Master Reset — all lights and LightingControllers set to OFF');
      }
    },
    [onStatus]
  );

  const toggleSim = useCallback(() => {
    if (simRunningRef.current) {
      setSimRunning(false);
      soundFX.simStop();
      engineRef.current.masterResetLights(compsRef.current);
      setSimSnapshot((prev) =>
        applyMasterLightingResetToSnapshot(prev, compsRef.current, connsRef.current)
      );
      onMasterLightingResetRef.current?.();
      simulationEventBus.emit({
        type: 'sim:lifecycle',
        state: 'paused',
        timeSec: simSnapshotRef.current?.time ?? 0,
      });
      onStatus('Simulation stopped — all lights reset to OFF');
    } else {
      soundFX.simStart();
      const snap = engineRef.current.step(
        compsRef.current,
        connsRef.current,
        mcuParallel.snapshotsRef.current
      );
      mcuParallel.syncInputsFromSnapshot(snap, compsRef.current);
      pushScopeSnapshot(snap, compsRef.current);
      notifyScopeSubscribers();
      setSimSnapshot(snap);
      recordTelemetrySample(snap, true);
      soundFX.checkElectricalFailures(snap, compsRef.current);
      mediaInterface.evaluateSimulationStep(snap, compsRef.current);
      simulationEventBus.emit({
        type: 'sim:lifecycle',
        state: 'started',
        timeSec: snap.time,
      });
      setSimRunning(true);
      onStatus('Simulation running — click valves/switches with Actuate (A) or double-click');
    }
  }, [onStatus, recordTelemetrySample, pushScopeSnapshot, notifyScopeSubscribers, mcuParallel]);

  const stepSim = useCallback(() => {
    const snap = engineRef.current.step(
      compsRef.current,
      connsRef.current,
      mcuParallel.snapshotsRef.current
    );
    mcuParallel.syncInputsFromSnapshot(snap, compsRef.current);
    pushScopeSnapshot(snap, compsRef.current);
    notifyScopeSubscribers();
    setSimSnapshot(snap);
    recordTelemetrySample(snap, true);
    soundFX.checkElectricalFailures(snap, compsRef.current);
    mediaInterface.evaluateSimulationStep(snap, compsRef.current);
    simulationEventBus.emit({
      type: 'sim:lifecycle',
      state: 'stepped',
      timeSec: snap.time,
    });
    onStatus(`Stepped to t = ${snap.time.toFixed(2)}s`);
  }, [onStatus, recordTelemetrySample, pushScopeSnapshot, notifyScopeSubscribers, mcuParallel]);

  /** Step once with explicit next circuit snapshot (called purely outside React state updaters). */
  const stepIfActive = useCallback(
    (nextComps: CircuitComponent[], nextConns: CircuitConnection[]) => {
      if (!simRunningRef.current && !simSnapshotRef.current) return;
      const snap = engineRef.current.step(
        nextComps,
        nextConns,
        mcuParallel.snapshotsRef.current
      );
      mcuParallel.syncInputsFromSnapshot(snap, nextComps);
      pushScopeSnapshot(snap, nextComps, nextConns);
      notifyScopeSubscribers();
      setSimSnapshot(snap);
      recordTelemetrySample(snap);
      soundFX.checkElectricalFailures(snap, nextComps);
      mediaInterface.evaluateSimulationStep(snap, nextComps);
    },
    [recordTelemetrySample, pushScopeSnapshot, notifyScopeSubscribers, mcuParallel]
  );

  const resetSim = useCallback(
    (silent = false) => {
      setSimRunning(false);
      soundFX.stopWorkingAudio();
      mediaInterface.resetState(0);
      engineRef.current.masterResetLights(compsRef.current);
      engineRef.current.reset();
      mcuParallel.resetWorker();
      onMasterLightingResetRef.current?.();
      scopeBufferRef.current.clear();
      prevScopeSnapRef.current = null;
      notifyScopeSubscribers();
      lastSampleTimeRef.current = -1;
      setSimSnapshot(null);
      setTelemetryHistory({});
      setDisplacementHistory([]);
      if (!silent) onStatus('Simulation reset — all lights set to OFF');
    },
    [onStatus, notifyScopeSubscribers, mcuParallel]
  );

  const clearTelemetry = useCallback(() => {
    lastSampleTimeRef.current = -1;
    scopeBufferRef.current.clear();
    prevScopeSnapRef.current = null;
    notifyScopeSubscribers();
    setTelemetryHistory({});
    setDisplacementHistory([]);
  }, [notifyScopeSubscribers]);

  const getScopeFrames = useCallback((): ScopeSampleFrame[] => {
    return scopeBufferRef.current.getFrames();
  }, []);

  const subscribeScope = useCallback((cb: () => void) => {
    scopeSubscribersRef.current.add(cb);
    return () => {
      scopeSubscribersRef.current.delete(cb);
    };
  }, []);

  const stepMcuInstruction = useCallback(
    (mcuId: string) => {
      if (!simSnapshotRef.current) {
        const initialSnap = engineRef.current.syncExternalMcu(
          compsRef.current,
          connsRef.current,
          mcuParallel.snapshotsRef.current
        );
        mcuParallel.syncInputsFromSnapshot(initialSnap, compsRef.current);
        setSimSnapshot(initialSnap);
      }
      mcuParallel.stepMcuInstruction(mcuId, Math.round(engineRef.current.time * 1000));
    },
    [mcuParallel]
  );

  const setMcuHalted = useCallback(
    (mcuId: string, halted: boolean) => {
      mcuParallel.setMcuHalted(mcuId, halted);
    },
    [mcuParallel]
  );

  const applyMcuFirmwarePatch = useCallback(
    (mcuId: string, patch: FirmwarePatchSpec, revision: number, patchMode: McuPatchMode) => {
      mcuParallel.applyFirmwarePatch(mcuId, patch, revision, patchMode);
    },
    [mcuParallel]
  );

  const clearMcuSerial = useCallback(
    (mcuId: string) => {
      mcuParallel.clearMcuSerial(mcuId);
      engineRef.current.clearMcuSerial(mcuId);
      if (simSnapshotRef.current) {
        const synced = engineRef.current.syncExternalMcu(
          compsRef.current,
          connsRef.current,
          mcuParallel.snapshotsRef.current
        );
        setSimSnapshot(synced);
      }
    },
    [mcuParallel]
  );

  const hardResetMcu = useCallback(
    (mcuId: string) => {
      const simTimeMs = Math.round((simSnapshotRef.current?.time ?? 0) * 1000);
      mcuParallel.hardResetMcu(mcuId, simTimeMs);
      engineRef.current.hardResetMcu(mcuId);
      if (simSnapshotRef.current) {
        const synced = engineRef.current.syncExternalMcu(
          compsRef.current,
          connsRef.current,
          mcuParallel.snapshotsRef.current
        );
        setSimSnapshot(synced);
      }
    },
    [mcuParallel]
  );

  return {
    simRunning,
    simSpeed,
    setSimSpeed,
    simSnapshot,
    telemetryHistory,
    displacementHistory,
    toggleSim,
    stepSim,
    stepIfActive,
    resetSim,
    setPlcForce,
    clearPlcForces,
    masterResetLights,
    clearTelemetry,
    getScopeFrames,
    subscribeScope,
    mcuWorkerActive: mcuParallel.workerActive,
    stepMcuInstruction,
    setMcuHalted,
    applyMcuFirmwarePatch,
    clearMcuSerial,
    hardResetMcu,
  };
}
