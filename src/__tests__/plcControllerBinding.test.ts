import { describe, expect, it } from 'vitest';
import { CircuitComponent, ComponentSimState } from '../types/circuit';
import {
  compileSchematicPlcProgram,
  isSchematicPlcComponent,
  schematicPlcMemory,
  schematicPlcTelemetry,
} from '../plc/controllerBinding';

function plcComponent(
  type: 'plc_8i8o' | 'plc_16i16o',
  program: string
): CircuitComponent {
  return {
    id: 'plc-1',
    type,
    name: type === 'plc_16i16o' ? 'Industrial PLC' : 'Compact PLC',
    x: 0,
    y: 0,
    width: 280,
    height: 100,
    rotation: 0,
    properties: { program },
  };
}

describe('schematic PLC workspace binding', () => {
  it('recognizes physical PLC hardware blocks only', () => {
    expect(isSchematicPlcComponent({ type: 'plc_8i8o' })).toBe(true);
    expect(isSchematicPlcComponent({ type: 'plc_16i16o' })).toBe(true);
    expect(isSchematicPlcComponent({ type: 'plc' })).toBe(false);
    expect(isSchematicPlcComponent({ type: 'esp32_devkit' })).toBe(false);
  });

  it('validates a bound program against the selected physical PLC I/O size', () => {
    const source = 'Q0.0 = I0.0\nQ1.0 = I1.0';
    const compact = compileSchematicPlcProgram(plcComponent('plc_8i8o', source));
    const industrial = compileSchematicPlcProgram(plcComponent('plc_16i16o', source));

    expect(compact.diagnostics.some((item) => item.code === 'IO_OUT_OF_RANGE')).toBe(true);
    expect(industrial.diagnostics).toEqual([]);
    expect(industrial.program.name).toBe('Industrial PLC');
  });

  it('maps physical input, output, marker, timer, counter and edge state into the workspace model', () => {
    const state: Partial<ComponentSimState> = {
      plcInputs: { 'I0.0': true },
      plcOutputs: { 'Q0.1': true },
      plcMarkers: { 'M0.0': true },
      plcTimers: { T1: { acc: 0.125, done: true, preset: 0.5 } },
      plcCounters: { C1: { acc: 3, done: false, preset: 5, prevClk: true } },
      plcEdges: { 'R_TRIG:I0.0:0': true },
      plcScanCount: 42,
    };

    const memory = schematicPlcMemory(state);
    expect(memory.I['I0.0']).toBe(true);
    expect(memory.Q['Q0.1']).toBe(true);
    expect(memory.M['M0.0']).toBe(true);
    expect(memory.T.T1).toEqual({ elapsedMs: 125, presetMs: 500, q: true });
    expect(memory.C.C1).toEqual({ count: 3, preset: 5, q: false, prevIn: true });
    expect(memory.edges['R_TRIG:I0.0:0']).toBe(true);

    const telemetry = schematicPlcTelemetry(state, true);
    expect(telemetry.scanCount).toBe(42);
    expect(telemetry.running).toBe(true);
  });

  it('sanitizes invalid timer/counter values and propagates physical PLC errors', () => {
    const state: Partial<ComponentSimState> = {
      plcTimers: { T1: { acc: Number.POSITIVE_INFINITY, done: true, preset: Number.NaN } },
      plcCounters: { C1: { acc: Number.NaN, done: false, preset: Number.POSITIVE_INFINITY, prevClk: false } },
      plcScanCount: -1,
      plcErrors: ['Invalid PLC source'],
    };
    const memory = schematicPlcMemory(state);
    expect(memory.T.T1).toEqual({ elapsedMs: 0, presetMs: 0, q: true });
    expect(memory.C.C1).toEqual({ count: 0, preset: 1, q: false, prevIn: false });

    const telemetry = schematicPlcTelemetry(state, false);
    expect(telemetry.scanCount).toBe(0);
    expect(telemetry.error).toBe('Invalid PLC source');
  });
});
