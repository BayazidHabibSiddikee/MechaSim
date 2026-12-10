import { describe, expect, it } from 'vitest';
import { executePlcScanCycle } from '../engine/plcEngine';
import type { CircuitComponent, ComponentSimState } from '../types/circuit';
import {
  clearPhysicalPlcForceState,
  updatePhysicalPlcForceState,
} from '../hooks/useSimulationLifecycle';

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


describe('physical PLC force state lifecycle', () => {
  const makePlc = (id: string, type: 'plc_8i8o' | 'plc_16i16o' = 'plc_8i8o'): CircuitComponent => ({
    id,
    type,
    name: id,
    x: 0,
    y: 0,
    width: 80,
    height: 80,
    rotation: 0,
    properties: {},
  });

  it('keeps force tables isolated per physical PLC component', () => {
    const states: Record<string, ComponentSimState> = {};
    const plcA = makePlc('plc-a');
    const plcB = makePlc('plc-b');

    updatePhysicalPlcForceState(states, plcA, 'I0.0', 'FORCE_1');
    updatePhysicalPlcForceState(states, plcB, 'I0.0', 'FORCE_0');

    expect(states['plc-a'].plcForces).toEqual({ 'I0.0': 'FORCE_1' });
    expect(states['plc-b'].plcForces).toEqual({ 'I0.0': 'FORCE_0' });
  });

  it('rejects I/O addresses outside an 8I/8O PLC and accepts the second bank on 16I/16O', () => {
    const states: Record<string, ComponentSimState> = {};
    const plc8 = makePlc('plc-8');
    const plc16 = makePlc('plc-16', 'plc_16i16o');

    updatePhysicalPlcForceState(states, plc8, 'I1.0', 'FORCE_1');
    updatePhysicalPlcForceState(states, plc8, 'Q0.8', 'FORCE_1');
    expect(states['plc-8']?.plcForces).toBeUndefined();

    updatePhysicalPlcForceState(states, plc16, 'I1.0', 'FORCE_1');
    updatePhysicalPlcForceState(states, plc16, 'Q1.7', 'FORCE_0');
    expect(states['plc-16'].plcForces).toEqual({
      'I1.0': 'FORCE_1',
      'Q1.7': 'FORCE_0',
    });
  });

  it('returns one channel to AUTO without changing the other forced bits', () => {
    const states: Record<string, ComponentSimState> = {};
    const plc = makePlc('plc-auto');
    updatePhysicalPlcForceState(states, plc, 'I0.0', 'FORCE_1');
    updatePhysicalPlcForceState(states, plc, 'Q0.0', 'FORCE_0');

    const next = updatePhysicalPlcForceState(states, plc, 'I0.0', 'AUTO');

    expect(next).toEqual({ 'Q0.0': 'FORCE_0' });
    expect(states['plc-auto'].plcForces).toEqual({ 'Q0.0': 'FORCE_0' });
  });

  it('clears only the requested controller force table', () => {
    const states: Record<string, ComponentSimState> = {};
    const plcA = makePlc('plc-a');
    const plcB = makePlc('plc-b');
    updatePhysicalPlcForceState(states, plcA, 'Q0.0', 'FORCE_1');
    updatePhysicalPlcForceState(states, plcB, 'Q0.0', 'FORCE_1');

    clearPhysicalPlcForceState(states, 'plc-a');

    expect(states['plc-a'].plcForces).toBeUndefined();
    expect(states['plc-b'].plcForces).toEqual({ 'Q0.0': 'FORCE_1' });
  });
});
