import { describe, expect, it } from 'vitest';
import { executePlcScanCycle } from '../engine/plcEngine';

describe('physical PLC simulation force overrides', () => {
  it('forces a physical input before ladder evaluation', () => {
    const result = executePlcScanCycle(
      'Q0.0 = I0.0',
      { 'I0.0': 0 },
      undefined,
      0.02,
      true,
      true,
      ['I0.0'],
      ['Q0.0'],
      { 'I0.0': 'FORCE_1' }
    );

    expect(result.inputs['I0.0']).toBe(true);
    expect(result.outputs['Q0.0']).toBe(true);
  });

  it('forces a physical output after ladder evaluation', () => {
    const result = executePlcScanCycle(
      'Q0.0 = I0.0',
      { 'I0.0': 24 },
      undefined,
      0.02,
      true,
      true,
      ['I0.0'],
      ['Q0.0'],
      { 'Q0.0': 'FORCE_0' }
    );

    expect(result.inputs['I0.0']).toBe(true);
    expect(result.outputs['Q0.0']).toBe(false);
  });

  it('does not allow a force to energize outputs without 24 V power', () => {
    const result = executePlcScanCycle(
      'Q0.0 = I0.0',
      { 'I0.0': 24 },
      undefined,
      0.02,
      false,
      true,
      ['I0.0'],
      ['Q0.0'],
      { 'Q0.0': 'FORCE_1', 'I0.0': 'FORCE_1' }
    );

    expect(result.inputs['I0.0']).toBe(false);
    expect(result.outputs['Q0.0']).toBe(false);
  });

  it('does not retain forces after a rejected program', () => {
    const result = executePlcScanCycle(
      'Q9.0 = I0.0',
      { 'I0.0': 24 },
      undefined,
      0.02,
      true,
      true,
      ['I0.0'],
      ['Q0.0'],
      { 'Q0.0': 'FORCE_1' }
    );

    expect(result.outputs['Q0.0']).toBe(false);
    expect(result.errors?.length).toBeGreaterThan(0);
  });
});
