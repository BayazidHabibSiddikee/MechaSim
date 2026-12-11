import { describe, expect, it } from 'vitest';
import {
  exportPcbLayoutToKiCadPcb,
  runKiCadErc,
} from '../core/ecad/kicadBridge';
import {
  buildPcbLayoutFromCircuit,
  exportGerberBundle,
} from '../engine/ultiboardPcbEngine';
import { extractUnifiedEcadGraph } from '../core/ecad/ecadNetlist';
import type { CircuitComponent, CircuitConnection, CircuitData } from '../types/circuit';

const comp = (id: string, type: string, name: string): CircuitComponent => ({
  id,
  type,
  name,
  x: 100,
  y: 100,
  width: 64,
  height: 48,
  rotation: 0,
  properties: {},
});

const wire = (
  id: string,
  from_component: string,
  from_port: string,
  to_component: string,
  to_port: string
): CircuitConnection => ({
  id,
  from_component,
  from_port,
  to_component,
  to_port,
  points: [],
});

describe('KiCad ERC pin-type and driver semantics', () => {
  it('flags POWER_PIN_NOT_DRIVEN when only ground/rail_24v or battery negative terminal is present', () => {
    const undrivenRail: CircuitData = {
      name: 'Undriven Rail',
      components: [
        comp('r24', 'rail_24v', 'PWR24'),
        comp('gnd', 'ground', 'GND1'),
      ],
      connections: [wire('w1', 'r24', 'out', 'gnd', 'G')],
    };
    const res1 = runKiCadErc(undrivenRail);
    expect(res1.passed).toBe(false);
    expect(res1.violations.some((v) => v.code === 'POWER_PIN_NOT_DRIVEN')).toBe(true);

    const negSupplyOnly: CircuitData = {
      name: 'Negative Supply Only',
      components: [
        comp('v1', 'dc_supply', 'V1'),
        comp('gnd', 'ground', 'GND1'),
      ],
      connections: [wire('w1', 'v1', '-', 'gnd', 'G')],
    };
    const res2 = runKiCadErc(negSupplyOnly);
    expect(res2.passed).toBe(false);
    expect(res2.violations.some((v) => v.code === 'POWER_PIN_NOT_DRIVEN')).toBe(true);
  });

  it('passes POWER_PIN_NOT_DRIVEN when driven by dc_supply +, pwr_flag, or output without PIN_TYPE_CONFLICT', () => {
    const drivenBySupply: CircuitData = {
      name: 'Driven By Supply',
      components: [
        comp('v1', 'dc_supply', 'V1'),
        comp('mcu', 'arduino_uno', 'U1'),
      ],
      connections: [wire('w1', 'v1', '+', 'mcu', '5V')],
    };
    const res1 = runKiCadErc(drivenBySupply);
    expect(res1.violations.some((v) => v.code === 'POWER_PIN_NOT_DRIVEN')).toBe(false);

    const drivenByFlag: CircuitData = {
      name: 'Driven By PWR_FLAG',
      components: [
        comp('flg', 'pwr_flag', 'FLG1'),
        comp('gnd', 'ground', 'GND1'),
      ],
      connections: [wire('w1', 'flg', 'pwr', 'gnd', 'gnd')],
    };
    const flagGraph = extractUnifiedEcadGraph(drivenByFlag);
    expect(flagGraph.electricalComponents.some((item) => item.id === 'flg' && item.type === 'pwr_flag')).toBe(true);
    const res2 = runKiCadErc(drivenByFlag);
    expect(res2.violations.some((v) => v.code === 'POWER_PIN_NOT_DRIVEN')).toBe(false);
    expect(res2.passed).toBe(true);
  });

  it('treats three-phase live conductors as supply drivers but not neutral', () => {
    const drivenByPhase: CircuitData = {
      name: 'Three Phase Live',
      components: [comp('src', 'three_phase_source', '3PH'), comp('mcu', 'arduino_uno', 'U1')],
      connections: [wire('w1', 'src', 'L1', 'mcu', '5V')],
    };
    expect(runKiCadErc(drivenByPhase).violations.some((v) => v.code === 'POWER_PIN_NOT_DRIVEN')).toBe(false);

    const neutralOnly: CircuitData = {
      name: 'Three Phase Neutral Only',
      components: [comp('src', 'three_phase_source', '3PH'), comp('mcu', 'arduino_uno', 'U1')],
      connections: [wire('w1', 'src', 'N', 'mcu', '5V')],
    };
    expect(runKiCadErc(neutralOnly).violations.some((v) => v.code === 'POWER_PIN_NOT_DRIVEN')).toBe(true);
  });
});

describe('Fabrication export layer gates', () => {
  it('blocks exportGerberBundle and exportPcbLayoutToKiCadPcb on synthetic or DRC-failed layouts', () => {
    const synthetic = buildPcbLayoutFromCircuit([], []);
    expect(synthetic.usingSyntheticFallback).toBe(true);
    expect(() => exportGerberBundle(synthetic)).toThrow(/synthetic/i);
    expect(() => exportPcbLayoutToKiCadPcb(synthetic)).toThrow(/synthetic/i);

    const unmapped = buildPcbLayoutFromCircuit(
      [comp('r1', 'resistor', 'R1'), comp('v1', 'dc_supply', 'V1')],
      [wire('w1', 'r1', 'BAD_PIN', 'v1', '+')]
    );
    expect(() => exportGerberBundle(unmapped)).toThrow(/mapped|DRC/i);
    expect(() => exportPcbLayoutToKiCadPcb(unmapped)).toThrow(/mapped|DRC/i);
  });

  it('allows exportGerberBundle and exportPcbLayoutToKiCadPcb on valid schematic-derived layouts', () => {
    const valid = buildPcbLayoutFromCircuit(
      [comp('r1', 'resistor', 'R1'), comp('v1', 'dc_supply', 'V1')],
      [
        wire('w1', 'r1', '1', 'v1', '+'),
        wire('w2', 'r1', '2', 'v1', '-'),
      ]
    );
    expect(valid.usingSyntheticFallback).toBe(false);
    expect(valid.drc.passed).toBe(true);
    expect(exportGerberBundle(valid).length).toBeGreaterThan(0);
    expect(exportPcbLayoutToKiCadPcb(valid).content).toContain('(kicad_pcb');
  });
});
