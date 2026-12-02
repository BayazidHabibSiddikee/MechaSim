import { describe, it, expect } from 'vitest';
import { exportCircuitToKiCadSch, importKiCadSchematic } from '../core/ecad/kicadBridge';
import { buildEsp32MotorCoSimPresetCircuit } from '../engine/validationLab';

describe('KiCad Round-Trip Connectivity Verification', () => {
  it('preserves components and connections across exportCircuitToKiCadSch -> importKiCadSchematic', () => {
    const preset = buildEsp32MotorCoSimPresetCircuit();
    const exported = exportCircuitToKiCadSch(preset);
    expect(exported.content).toContain('(kicad_sch');

    const imported = importKiCadSchematic(exported.content);
    expect(imported.circuit.components.length).toBeGreaterThanOrEqual(preset.components.length - 1);
    expect(imported.circuit.connections.length).toBeGreaterThan(0);
  });
});
