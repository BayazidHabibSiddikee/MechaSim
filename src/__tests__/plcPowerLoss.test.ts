import { describe, expect, it } from 'vitest';
import { executePlcScanCycle } from '../engine/plcEngine';

describe('PLC power-loss safety', () => {
  it('clears volatile markers, timers, counters, and edge history when 24V control power is lost', () => {
    const program = [
      'SET(M0.0, I0.0)',
      'TON(T1, I0.1, 1.0)',
      'CTU(C1, I0.2, 2)',
      'Q0.0 = M0.0',
    ].join('\\n');

    const running = executePlcScanCycle(
      program,
      { 'I0.0': 24, 'I0.1': 24, 'I0.2': 24 },
      undefined,
      0.5
    );

    expect(running.outputs['Q0.0']).toBe(true);
    expect(running.markers['M0.0']).toBe(true);
    expect(running.timers.T1?.acc).toBeCloseTo(0.5);
    expect(running.counters.C1?.acc).toBe(1);
    expect(running.scanCount).toBe(1);

    const powerLost = executePlcScanCycle(
      program,
      {},
      running,
      0.5,
      false
    );

    expect(Object.values(powerLost.inputs).every((value) => !value)).toBe(true);
    expect(Object.values(powerLost.outputs).every((value) => !value)).toBe(true);
    expect(Object.values(powerLost.markers).every((value) => !value)).toBe(true);
    expect(powerLost.timers).toEqual({});
    expect(powerLost.counters).toEqual({});
    expect(powerLost.edges).toEqual({});
    // Diagnostic scan numbering is retained across a power interruption.
    expect(powerLost.scanCount).toBe(running.scanCount);

    const restarted = executePlcScanCycle(
      program,
      { 'I0.0': 0, 'I0.1': 0, 'I0.2': 0 },
      powerLost,
      0.1
    );

    expect(restarted.outputs['Q0.0']).toBe(false);
    expect(restarted.markers['M0.0']).toBe(false);
    expect(restarted.timers.T1?.acc).toBe(0);
    expect(restarted.counters.C1?.acc).toBe(0);
    expect(restarted.scanCount).toBe(powerLost.scanCount + 1);
  });

  it('does not let a negative or non-finite scan delta run timers backwards', () => {
    const program = 'TON(T1, I0.0, 1.0)';
    const first = executePlcScanCycle(program, { 'I0.0': 24 }, undefined, 0.5);
    const negative = executePlcScanCycle(program, { 'I0.0': 24 }, first, -2);
    const invalid = executePlcScanCycle(program, { 'I0.0': 24 }, negative, Number.NaN);

    expect(first.timers.T1?.acc).toBeCloseTo(0.5);
    expect(negative.timers.T1?.acc).toBeCloseTo(0.5);
    expect(invalid.timers.T1?.acc).toBeCloseTo(0.5);
  });
});
