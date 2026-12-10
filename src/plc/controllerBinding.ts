import { ComponentSimState, CircuitComponent } from '../types/circuit';
import {
  DEFAULT_PLC_PROGRAM,
  MTE3205_PLC_PROGRAM,
  PLC_16_INPUT_PORTS,
  PLC_16_OUTPUT_PORTS,
  PLC_INPUT_PORTS,
  PLC_OUTPUT_PORTS,
} from '../engine/plcEngine';
import { compilePlcTextProgram, PlcCompileResult } from './structuredTextCompiler';
import { PLCMemory, ScanTelemetry } from './types';

export const VIRTUAL_PLC_TARGET_ID = 'virtual';

export function isSchematicPlcComponent(
  component: Pick<CircuitComponent, 'type'>
): boolean {
  return component.type === 'plc_8i8o' || component.type === 'plc_16i16o';
}

/** Compile the persisted text on a physical PLC using that device's actual I/O capacity. */
export function compileSchematicPlcProgram(
  component: CircuitComponent
): PlcCompileResult {
  const is16 = component.type === 'plc_16i16o';
  const source = String(
    component.properties.program ??
      (is16 ? MTE3205_PLC_PROGRAM : DEFAULT_PLC_PROGRAM)
  );
  const result = compilePlcTextProgram(source, {
    inputPorts: is16 ? PLC_16_INPUT_PORTS : PLC_INPUT_PORTS,
    outputPorts: is16 ? PLC_16_OUTPUT_PORTS : PLC_OUTPUT_PORTS,
  });
  return {
    ...result,
    program: {
      ...result.program,
      name: String(component.name || (is16 ? 'PLC 16I/16O' : 'PLC 8I/8O')),
    },
  };
}

function finiteNonNegative(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, number) : 0;
}

/** Adapt the circuit solver's physical PLC snapshot to the ladder workspace view model. */
export function schematicPlcMemory(
  state?: Partial<ComponentSimState> | null
): PLCMemory {
  const timers: PLCMemory['T'] = {};
  for (const [address, timer] of Object.entries(state?.plcTimers ?? {})) {
    const elapsedMs = finiteNonNegative(timer.acc) * 1000;
    const presetMs = finiteNonNegative(timer.preset) * 1000;
    timers[address.toUpperCase()] = {
      elapsedMs,
      presetMs,
      q: Boolean(timer.done),
    };
  }

  const counters: PLCMemory['C'] = {};
  for (const [address, counter] of Object.entries(state?.plcCounters ?? {})) {
    counters[address.toUpperCase()] = {
      count: Math.trunc(finiteNonNegative(counter.acc)),
      preset: Math.max(1, Math.trunc(finiteNonNegative(counter.preset))),
      q: Boolean(counter.done),
      prevIn: Boolean(counter.prevClk),
    };
  }

  return {
    I: { ...(state?.plcInputs ?? {}) },
    Q: { ...(state?.plcOutputs ?? {}) },
    M: { ...(state?.plcMarkers ?? {}) },
    T: timers,
    C: counters,
    edges: { ...(state?.plcEdges ?? {}) },
  };
}

export function schematicPlcTelemetry(
  state: Partial<ComponentSimState> | null | undefined,
  running: boolean
): ScanTelemetry {
  const errors = state?.plcErrors ?? [];
  return {
    scanCount: Math.max(0, Math.trunc(finiteNonNegative(state?.plcScanCount))),
    lastScanMs: 0,
    running,
    nodePower: {},
    ...(errors.length > 0 ? { error: errors.join('; ') } : {}),
  };
}
