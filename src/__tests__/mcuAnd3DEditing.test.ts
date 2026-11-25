import { describe, expect, it } from 'vitest';
import { executeMcuStep, MCU_BOARD_SPECS } from '../engine/mcuEngine';
import { FluidSimEngine } from '../engine/simulation';
import { validateCircuit } from '../engine/validator';
import { CIRCUIT_PRESETS } from '../presets/circuits';
import {
  schematicToWorldXZ,
  worldXZToSchematicXY,
  WORLD_SCALE,
} from '../components/digitalTwin/componentBuilders';
import { computeCadStructureKey } from '../components/digitalTwin/DigitalTwinView';
import { ImportedCadModel } from '../core/cad/types';
import { SYMBOL_MAP } from '../symbols/catalog';
import { CircuitComponent, CircuitConnection } from '../types/circuit';

function makeComp(
  id: string,
  type: string,
  overrides: Partial<CircuitComponent> = {}
): CircuitComponent {
  const def = SYMBOL_MAP[type];
  return {
    id,
    type,
    name: id,
    x: 0,
    y: 0,
    width: def?.defaultSize?.[0] ?? 80,
    height: def?.defaultSize?.[1] ?? 60,
    rotation: 0,
    properties: { ...(def?.defaults ?? {}), ...(overrides.properties ?? {}) },
    ...overrides,
  };
}

function makeConn(
  id: string,
  fromComp: string,
  fromPort: string,
  toComp: string,
  toPort: string
): CircuitConnection {
  return {
    id,
    from_component: fromComp,
    from_port: fromPort,
    to_component: toComp,
    to_port: toPort,
    points: [],
  };
}

describe('Microcontroller Engine (ESP32, STM32, Arduino)', () => {
  it('supports Direct Follow, SR Latch, Toggle, On-Delay Timer, Blink, and Custom Pin Rules', () => {
    // 1. Follow mode on ESP32 (3.3V HIGH >= 1.8V)
    const followMem = executeMcuStep({
      boardType: 'esp32_devkit',
      mode: 'follow',
      program: '',
      delayS: 1.5,
      blinkHz: 1,
      inputVoltages: { GPIO4: 3.3, GPIO5: 0, GPIO13: 24, GPIO14: 0 },
      dt: 0.02,
      simTimeSec: 0.1,
      powered: true,
      advanceState: true,
    });
    expect(followMem.inputs.GPIO4).toBe(true);
    expect(followMem.inputs.GPIO5).toBe(false);
    expect(followMem.inputs.GPIO13).toBe(true);
    expect(followMem.outputs.GPIO12).toBe(true);
    expect(followMem.outputs.GPIO18).toBe(false);
    expect(followMem.outputs.GPIO19).toBe(true);
    expect(followMem.outputs.GPIO2).toBe(true);

    // 2. Toggle mode on STM32 (rising edge flips PB0)
    let toggleMem = executeMcuStep({
      boardType: 'stm32_nucleo',
      mode: 'toggle',
      program: '',
      delayS: 1,
      blinkHz: 1,
      inputVoltages: { PA0: 3.3 },
      dt: 0.02,
      simTimeSec: 0.02,
      powered: true,
      advanceState: true,
    });
    expect(toggleMem.outputs.PB0).toBe(true);
    // Held high -> remains latched
    toggleMem = executeMcuStep({
      boardType: 'stm32_nucleo',
      mode: 'toggle',
      program: '',
      delayS: 1,
      blinkHz: 1,
      inputVoltages: { PA0: 3.3 },
      prevMem: toggleMem,
      dt: 0.02,
      simTimeSec: 0.04,
      powered: true,
      advanceState: true,
    });
    expect(toggleMem.outputs.PB0).toBe(true);
    // Release, then press again -> flips OFF
    toggleMem = executeMcuStep({
      boardType: 'stm32_nucleo',
      mode: 'toggle',
      program: '',
      delayS: 1,
      blinkHz: 1,
      inputVoltages: { PA0: 0 },
      prevMem: toggleMem,
      dt: 0.02,
      simTimeSec: 0.06,
      powered: true,
      advanceState: true,
    });
    toggleMem = executeMcuStep({
      boardType: 'stm32_nucleo',
      mode: 'toggle',
      program: '',
      delayS: 1,
      blinkHz: 1,
      inputVoltages: { PA0: 3.3 },
      prevMem: toggleMem,
      dt: 0.02,
      simTimeSec: 0.08,
      powered: true,
      advanceState: true,
    });
    expect(toggleMem.outputs.PB0).toBe(false);

    // 3. Custom script with AND / NOT & TON on Arduino
    let scriptMem = executeMcuStep({
      boardType: 'mcu_arduino',
      mode: 'script',
      program: 'D8 = D2 AND NOT D3\nD9 = TON(D2, 0.2)',
      delayS: 1,
      blinkHz: 1,
      inputVoltages: { D2: 5.0, D3: 0 },
      dt: 0.1,
      simTimeSec: 0.1,
      powered: true,
      advanceState: true,
    });
    expect(scriptMem.outputs.D8).toBe(true);
    expect(scriptMem.outputs.D9).toBe(false);

    scriptMem = executeMcuStep({
      boardType: 'mcu_arduino',
      mode: 'script',
      program: 'D8 = D2 AND NOT D3\nD9 = TON(D2, 0.2)',
      delayS: 1,
      blinkHz: 1,
      inputVoltages: { D2: 5.0, D3: 0 },
      prevMem: scriptMem,
      dt: 0.15,
      simTimeSec: 0.25,
      powered: true,
      advanceState: true,
    });
    expect(scriptMem.outputs.D9).toBe(true);

    expect(MCU_BOARD_SPECS.esp32_devkit.logicVoltage).toBe(3.3);
    expect(MCU_BOARD_SPECS.mcu_arduino.logicVoltage).toBe(5);
  });
});

describe('Microcontroller + Relay Electro-Mechanical Integration', () => {
  it('drives a standard relay coil and switches a 24V lamp from an ESP32 3.3V GPIO output', () => {
    const sw = makeComp('sw1', 'switch_toggle', { properties: { actuated: true } });
    const esp = makeComp('esp1', 'esp32_devkit', { properties: { mode: 'follow', auto_power: true } });
    const relay = makeComp('k1', 'relay', { properties: { tag: 'K1', resistance: 120 } });
    const sup24 = makeComp('ps24', 'dc_supply', { properties: { running: true, voltage: 24 } });
    const contact = makeComp('kc1', 'relay_contact_no', { properties: { tag: 'K1' } });
    const lamp = makeComp('l1', 'lamp', { properties: { resistance: 48 } });

    const conns = [
      makeConn('c1', 'esp1', '3V3', 'sw1', '1'),
      makeConn('c2', 'sw1', '2', 'esp1', 'GPIO4'),
      makeConn('c3', 'esp1', 'GPIO12', 'k1', 'A1'),
      makeConn('c4', 'k1', 'A2', 'esp1', 'GND'),
      makeConn('c5', 'ps24', '+', 'kc1', '1'),
      makeConn('c6', 'kc1', '2', 'l1', 'A'),
      makeConn('c7', 'l1', 'K', 'ps24', '-'),
    ];

    const engine = new FluidSimEngine();
    const snap = engine.step([sw, esp, relay, sup24, contact, lamp], conns);

    expect(snap.componentStates.esp1.plcInputs?.GPIO4).toBe(true);
    expect(snap.componentStates.esp1.plcOutputs?.GPIO12).toBe(true);
    expect(snap.componentStates.k1.energized).toBe(true);
    expect(snap.componentStates.k1.voltage).toBeCloseTo(3.3, 1);
    expect(snap.componentStates.kc1.actuated).toBe(true);
    expect(snap.componentStates.l1.energized).toBe(true);
    expect(snap.componentStates.l1.voltage).toBeCloseTo(24, 1);
    expect(snap.connectionStates.c3.energized).toBe(true);
    expect(snap.connectionStates.c3.currentA).toBeGreaterThan(0.02);
  });

  it('connects STM32 -> 2-Ch Opto-Relay Driver -> Hydraulic Solenoid in preset', () => {
    const preset = CIRCUIT_PRESETS.find((p) => p.id === 'esp32_relay_hydraulic');
    expect(preset).toBeDefined();
    if (!preset) return;

    const issues = validateCircuit(preset.data.components, preset.data.connections, preset.mode);
    expect(issues.filter((i) => i.level === 'error')).toHaveLength(0);

    // Turn switch ON and run a few simulation steps
    const comps = preset.data.components.map((c) =>
      c.id === 'mcu_sw1' ? { ...c, properties: { ...c.properties, actuated: true } } : c
    );
    const engine = new FluidSimEngine();
    let snap = engine.step(comps, preset.data.connections);
    for (let i = 0; i < 15; i++) {
      snap = engine.step(comps, preset.data.connections);
    }

    expect(snap.componentStates.mcu_esp32.plcOutputs?.GPIO12).toBe(true);
    expect(snap.componentStates.mcu_rmod.plcOutputs?.K1).toBe(true);
    expect(snap.componentStates.mcu_sol1.energized).toBe(true);
    expect(snap.componentStates.mcu_val.valvePos).toBe(1);
    expect((snap.componentStates.mcu_cyl.position ?? 0)).toBeGreaterThan(0.02);
  });
});

describe('3D Bench Editing Coordinate Transforms', () => {
  it('round-trips schematic (x, y) <-> 3D optical bench (X, Z) accurately with optional grid snap', () => {
    const comp = makeComp('cyl1', 'cylinder_double', { x: 240, y: 180, width: 140, height: 64 });
    const centerX = 400;
    const centerY = 300;

    const worldPos = schematicToWorldXZ(comp, centerX, centerY);
    expect(worldPos.x).toBeCloseTo((240 + 70 - 400) * WORLD_SCALE, 6);
    expect(worldPos.z).toBeCloseTo((180 + 32 - 300) * WORLD_SCALE, 6);

    const backFree = worldXZToSchematicXY(worldPos.x, worldPos.z, comp.width, comp.height, centerX, centerY, 0);
    expect(backFree).toEqual({ x: 240, y: 180 });

    // Translate +1.5m along X and -0.6m along Z on the 3D bench -> +100px X, -40px Y
    const movedSnap = worldXZToSchematicXY(
      worldPos.x + 1.52,
      worldPos.z - 0.59,
      comp.width,
      comp.height,
      centerX,
      centerY,
      20
    );
    expect(movedSnap).toEqual({ x: 340, y: 140 });
  });

  it('keeps CAD structure key invariant across 3D transform edits so meshes update in-place', () => {
    const baseModel: ImportedCadModel = {
      id: 'cad_1',
      name: 'Manifold',
      fileName: 'manifold.stl',
      sourceApp: 'freecad',
      format: 'stl',
      fidelity: 'exact_mesh',
      fileSize: 1024,
      importedAt: '2026-11-25T00:00:00.000Z',
      visible: true,
      unitSystem: 'auto',
      materialFinish: 'machined_steel',
      wireframeOverlay: true,
      linkedComponentId: null,
      kinematicLink: 'static',
      assemblyTree: [],
      meshes: [
        {
          name: 'body',
          positions: [0, 0, 0, 1, 0, 0, 0, 1, 0],
        },
      ],
      metadata: {
        software: 'FreeCAD',
        partCount: 1,
        triangleCount: 1,
        edgeCount: 0,
        boundingBox: { min: [0, 0, 0], max: [1, 1, 1], size: [1, 1, 1] },
        notes: [],
      },
      transform: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, scale: 1 },
    };

    const movedModel: ImportedCadModel = {
      ...baseModel,
      transform: { x: 1.8, y: 0.4, z: -0.9, rx: 0, ry: 90, rz: 0, scale: 1.2 },
    };
    const recoloredModel: ImportedCadModel = {
      ...movedModel,
      materialFinish: 'anodized_aluminum',
    };

    expect(computeCadStructureKey([movedModel])).toBe(computeCadStructureKey([baseModel]));
    expect(computeCadStructureKey([recoloredModel])).not.toBe(computeCadStructureKey([baseModel]));
  });
});
