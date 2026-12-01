import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  auditCircuitModelCoverage,
  buildEsp32MotorCoSimPresetCircuit,
  runCircuitErc,
  runReferenceValidationSuite,
} from '../engine/validationLab';
import {
  importKiCadSchematic,
  resolveKiCadLibIdMapping,
} from '../core/ecad/kicadBridge';
import { SpicePcbWorkbenchModal } from '../components/SpicePcbWorkbenchModal';
import { CircuitComponent, CircuitConnection } from '../types/circuit';
import { CIRCUIT_PRESETS } from '../presets/circuits';
import { validateCircuitData } from '../core/validation/circuitSchema';

function comp(
  id: string,
  type: string,
  name: string,
  properties: Record<string, number | string | boolean> = {}
): CircuitComponent {
  return {
    id,
    type,
    name,
    x: 100,
    y: 100,
    width: 80,
    height: 60,
    rotation: 0,
    properties,
  };
}

function conn(id: string, cA: string, pA: string, cB: string, pB: string): CircuitConnection {
  return { id, from_component: cA, from_port: pA, to_component: cB, to_port: pB, points: [] };
}

describe('Validation & ERC Lab (RSpice, SKiDL, python-kicad & MCUSim Architecture)', () => {
  it('passes all 7 live solver reference benchmarks against closed-form analytical truth', () => {
    const suite = runReferenceValidationSuite();
    expect(suite.totalCount).toBe(7);
    for (const bench of suite.benchmarks) {
      expect(bench.passed, `${bench.id} failed: measured ${bench.measuredLabel} vs ${bench.expectedLabel}`).toBe(true);
    }
    expect(suite.allPassed).toBe(true);
    expect(suite.failedCount).toBe(0);
  });

  it('validates the ESP32 + IRLZ44N MOSFET + 12V Motor benchmark circuit cleanly with zero ERC errors', () => {
    const cosim = buildEsp32MotorCoSimPresetCircuit();
    const erc = runCircuitErc(cosim.components, cosim.connections);
    expect(erc.passed).toBe(true);
    expect(erc.errorCount).toBe(0);

    const preset = CIRCUIT_PRESETS.find((p) => p.id === 'esp32_pwm_motor_driver');
    expect(preset).toBeDefined();
    if (preset) {
      const schema = validateCircuitData(preset.data);
      expect(schema.valid).toBe(true);
    }
  });

  it('SKiDL ERC detects 5V/24V -> 3.3V ESP32 GPIO overvoltage mismatch', () => {
    const comps = [
      comp('pwr', 'dc_supply', '5V Supply', { running: true, voltage: 5 }),
      comp('esp', 'esp32_devkit', 'ESP32'),
      comp('gnd', 'ground', 'GND'),
    ];
    const conns = [
      conn('c1', 'pwr', '+', 'esp', 'GPIO4'),
      conn('c2', 'pwr', '-', 'gnd', 'G'),
      conn('c3', 'esp', 'GND', 'gnd', 'G'),
    ];
    const erc = runCircuitErc(comps, conns);
    expect(erc.passed).toBe(false);
    expect(erc.diagnostics.some((d) => d.code === 'ERC_LOGIC_LEVEL_MISMATCH')).toBe(true);
  });

  it('SKiDL ERC detects output-vs-output drive conflict & rail contention', () => {
    const comps = [
      comp('g1', 'and_gate', 'AND1'),
      comp('g2', 'or_gate', 'OR1'),
      comp('prb', 'logic_probe', 'Probe'),
    ];
    const conns = [
      conn('c1', 'g1', 'Y', 'prb', 'IN'),
      conn('c2', 'g2', 'Y', 'prb', 'IN'),
    ];
    const erc = runCircuitErc(comps, conns);
    expect(erc.passed).toBe(false);
    expect(erc.diagnostics.some((d) => d.code === 'ERC_DRIVE_CONFLICT')).toBe(true);
  });

  it('SKiDL ERC detects ESP32 GPIO direct motor drive overcurrent, floating MOSFET gate & missing GND', () => {
    const comps = [
      comp('pwr', 'dc_supply', '12V', { running: true, voltage: 12 }),
      comp('esp', 'esp32_devkit', 'ESP32'),
      comp('mot', 'dc_motor', 'Direct Motor', { resistance: 12 }),
      comp('fet', 'nmos_fet', 'Floating FET'),
    ];
    const conns = [
      conn('c1', 'esp', 'GPIO12', 'mot', '+'),
      conn('c2', 'pwr', '+', 'fet', 'D'),
      conn('c3', 'fet', 'S', 'mot', '-'),
    ];
    const erc = runCircuitErc(comps, conns);
    expect(erc.passed).toBe(false);
    expect(erc.diagnostics.some((d) => d.code === 'ERC_GPIO_OVERCURRENT')).toBe(true);
    expect(erc.diagnostics.some((d) => d.code === 'ERC_FLOATING_INPUT')).toBe(true);
    expect(erc.diagnostics.some((d) => d.code === 'ERC_MISSING_GND')).toBe(true);
  });

  it('python-kicad strict mapping recognizes regulators/sensors and flags unknown ICs as unverified', () => {
    expect(resolveKiCadLibIdMapping('Regulator_Linear:AMS1117-3.3')).toEqual({
      type: 'reg_ams1117_3v3',
      fidelity: 'behavioral',
    });
    expect(resolveKiCadLibIdMapping('Sensor:BME280')).toEqual({
      type: 'bme280_sensor',
      fidelity: 'behavioral',
    });
    const unmapped = resolveKiCadLibIdMapping('Custom_RF:SX1262_LoRa');
    expect(unmapped.fidelity).toBe('unmapped');

    const sch = `(kicad_sch (version 20231120) (generator eeschema)
      (symbol (lib_id "Device:R") (at 100 100 0) (unit 1)
        (property "Reference" "R1" (at 100 95 0))
        (property "Value" "4.7k" (at 100 105 0))
      )
      (symbol (lib_id "Custom_RF:SX1262_LoRa") (at 140 100 0) (unit 1)
        (property "Reference" "U2" (at 140 95 0))
        (property "Value" "SX1262" (at 140 105 0))
      )
    )`;
    const imp = importKiCadSchematic(sch);
    expect(imp.unmappedLibIds).toEqual(['Custom_RF:SX1262_LoRa']);
    expect(imp.fidelitySummary.unmappedCount).toBe(1);
    expect(imp.fidelitySummary.exactCount).toBe(1);
    expect(imp.warnings.some((w) => w.includes('SX1262_LoRa'))).toBe(true);

    const r1 = imp.circuit.components.find((c) => c.type === 'resistor' && !c.properties.kicadUnmapped);
    expect(r1?.properties.resistance).toBe(4700);

    const cov = auditCircuitModelCoverage(imp.circuit.components);
    expect(cov.exactCount).toBe(1);
    expect(cov.unverifiedCount).toBe(1);
    expect(cov.coveragePct).toBe(50);
  });

  it('honestly classifies behavioral ICs vs exact solver components in Model Coverage Audit', () => {
    const cov = auditCircuitModelCoverage([
      comp('r1', 'resistor', 'R1'),
      comp('drv', 'l298n_driver', 'L298N H-Bridge'),
      comp('ldo', 'reg_ams1117_3v3', 'AMS1117-3.3'),
      comp('u_unk', 'resistor', 'U99 Unknown', { kicadUnmapped: true, kicadLibId: 'Vendor:ASIC_X1' }),
    ]);
    expect(cov.exactCount).toBe(1);
    expect(cov.behavioralCount).toBe(2);
    expect(cov.unverifiedCount).toBe(1);
    expect(cov.coveragePct).toBe(75);
    expect(cov.entries.find((e) => e.compId === 'drv')?.fidelity).toBe('behavioral');
    expect(cov.entries.find((e) => e.compId === 'u_unk')?.fidelity).toBe('unverified');
  });

  it('renders Validation & ERC Lab tab inside SpicePcbWorkbenchModal', () => {
    const cosim = buildEsp32MotorCoSimPresetCircuit();
    const html = renderToStaticMarkup(
      React.createElement(SpicePcbWorkbenchModal, {
        open: true,
        initialTab: 'validation',
        circuitName: cosim.name || 'ESP32 PWM + MOSFET Motor Driver',
        components: cosim.components,
        connections: cosim.connections,
        onClose: () => {},
      })
    );
    expect(html).toContain('validation-lab-panel');
    expect(html).toContain('validation-run-suite-btn');
    expect(html).toContain('validation-load-esp32-btn');
    expect(html).toContain('benchmark-row-bench_esp32_mosfet_motor_cosim');
    expect(html).toContain('7/7 Benchmarks Passing');
  });
});
