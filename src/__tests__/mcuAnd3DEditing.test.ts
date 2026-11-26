import { describe, expect, it } from 'vitest';
import { executeMcuStep, MCU_BOARD_SPECS } from '../engine/mcuEngine';
import { compileMcuFirmware, MCU_SKETCH_PRESETS } from '../engine/mcuFirmwareCompiler';
import { FluidSimEngine } from '../engine/simulation';
import { validateCircuit } from '../engine/validator';
import { validateCircuitData } from '../core/validation/circuitSchema';
import { CIRCUIT_PRESETS } from '../presets/circuits';
import {
  schematicToWorldXZ,
  worldXZToSchematicXY,
  WORLD_SCALE,
} from '../components/digitalTwin/componentBuilders';
import {
  computeAssemblyStructureKey,
  computeCadStructureKey,
} from '../components/digitalTwin/DigitalTwinView';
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

describe('Microcontroller C++/Arduino Compiler, VM & Firmware Upload', () => {
  it('compiles built-in presets cleanly for ATmega328P, ESP32, and STM32 boards', () => {
    for (const board of ['mcu_arduino', 'esp32_devkit', 'stm32_nucleo'] as const) {
      for (const preset of MCU_SKETCH_PRESETS[board]) {
        const res = compileMcuFirmware(preset.code, board);
        expect(res.ok).toBe(true);
        expect(res.errors).toHaveLength(0);
        expect(res.programBytes).toBeGreaterThan(0);
      }
    }
  });

  it('reports accurate line-numbered syntax diagnostics on invalid C++ firmware', () => {
    const badCode = [
      'void setup() {',
      '  pinMode(D8, OUTPUT);',
      '}',
      'void loop() {',
      '  digitalWrite(D8, HIGH)', // missing semicolon on line 5
      '}',
    ].join('\n');
    const res = compileMcuFirmware(badCode, 'mcu_arduino');
    expect(res.ok).toBe(false);
    expect(res.errors.length).toBeGreaterThan(0);
    expect(res.errors[0].line).toBeGreaterThanOrEqual(5);
  });

  it('executes non-blocking delay(), digitalRead(), digitalWrite(), analogWrite() PWM, and Serial.println()', () => {
    const code = `
#define BTN D2
#define LED D8
#define PWM_PIN D9

void setup() {
  Serial.begin(115200);
  pinMode(BTN, INPUT);
  pinMode(LED, OUTPUT);
  pinMode(PWM_PIN, OUTPUT);
  Serial.println("BOOT_OK");
}

void loop() {
  if (digitalRead(BTN)) {
    digitalWrite(LED, HIGH);
    analogWrite(PWM_PIN, 128);
    Serial.println("BTN_ACTIVE");
  } else {
    digitalWrite(LED, LOW);
    analogWrite(PWM_PIN, 0);
  }
  delay(200);
}
`;
    const mcu = makeComp('uno1', 'mcu_arduino', {
      properties: {
        mode: 'firmware',
        auto_power: true,
        uploaded_firmware: code,
        firmware_revision: 2,
      },
    });
    const sw = makeComp('sw1', 'switch_toggle', { properties: { actuated: true } });
    const led = makeComp('led1', 'led_indicator', {
      properties: { vf: 2.0, resistance: 220, max_current_ma: 25, color: 'emerald' },
    });
    const pwmLed = makeComp('led2', 'led_indicator', {
      properties: { vf: 1.8, resistance: 100, max_current_ma: 25, color: 'amber' },
    });

    const conns = [
      makeConn('c1', 'uno1', '5V', 'sw1', '1'),
      makeConn('c2', 'sw1', '2', 'uno1', 'D2'),
      makeConn('c3', 'uno1', 'D8', 'led1', 'A'),
      makeConn('c4', 'led1', 'K', 'uno1', 'GND'),
      makeConn('c5', 'uno1', 'D9', 'led2', 'A'),
      makeConn('c6', 'led2', 'K', 'uno1', 'GND'),
    ];

    const engine = new FluidSimEngine();
    const snap1 = engine.step([mcu, sw, led, pwmLed], conns);
    expect(snap1.componentStates.uno1.mcuFirmwareErrors ?? []).toHaveLength(0);
    expect(snap1.componentStates.uno1.plcOutputs?.D8).toBe(true);
    expect(snap1.componentStates.uno1.mcuAnalogOutputs?.D9).toBeCloseTo((128 / 255) * 5, 2);
    expect(snap1.componentStates.uno1.mcuConsole?.some((l) => l.includes('BOOT_OK'))).toBe(true);
    expect(snap1.componentStates.uno1.mcuConsole?.some((l) => l.includes('BTN_ACTIVE'))).toBe(true);
    expect(snap1.componentStates.led1.energized).toBe(true);
    expect((snap1.componentStates.led1.ledBrightnessPct ?? 0)).toBeGreaterThan(40);
    expect(snap1.componentStates.led2.energized).toBe(true);
    expect(snap1.componentStates.led2.voltage).toBeCloseTo((128 / 255) * 5, 1);

    // Wait past delay(200) (12 * 0.02s = 0.24s) with button turned OFF -> LED turns off cleanly
    const swOff = { ...sw, properties: { ...sw.properties, actuated: false } };
    let snap2 = snap1;
    for (let i = 0; i < 12; i++) {
      snap2 = engine.step([mcu, swOff, led, pwmLed], conns);
    }
    expect(snap2.componentStates.uno1.plcOutputs?.D8).toBe(false);
    expect(snap2.componentStates.led1.energized).toBe(false);
  });

  it('validates electrical SimMode in circuitSchema and runs arduino_opto_relay_lab preset', () => {
    const preset = CIRCUIT_PRESETS.find((p) => p.id === 'arduino_opto_relay_lab');
    expect(preset).toBeDefined();
    expect(preset?.mode).toBe('electrical');
    if (!preset) return;

    const parsed = validateCircuitData(preset.data);
    expect(parsed.valid).toBe(true);
    expect(parsed.data?.mode).toBe('electrical');

    const issues = validateCircuit(preset.data.components, preset.data.connections, preset.mode);
    expect(issues.filter((i) => i.level === 'error')).toHaveLength(0);

    const engine = new FluidSimEngine();
    const comps = preset.data.components.map((c) =>
      c.id === 'ard_sw1' ? { ...c, properties: { ...c.properties, actuated: true } } : c
    );
    let snap = engine.step(comps, preset.data.connections);
    for (let i = 0; i < 6; i++) {
      snap = engine.step(comps, preset.data.connections);
    }
    expect(snap.componentStates.ard_uno.plcOutputs?.D8).toBe(true);
    expect(snap.componentStates.ard_rmod.plcOutputs?.K1).toBe(true);
    expect(snap.componentStates.ard_led_run.energized).toBe(true);
  });
});

describe('Editable LED Systems (Vf, Rated mA, Blink Mode & Overcurrent)', () => {
  it('computes LED brightness %, detects overcurrent fault, and reflects led_style in 3D structure key', () => {
    const sup = makeComp('ps1', 'dc_supply', { properties: { running: true, voltage: 12 } });
    const led = makeComp('led_edit', 'led_indicator', {
      properties: {
        color: '#8b5cf6',
        led_style: 'panel_22mm',
        blink_mode: 'steady',
        vf: 2.0,
        resistance: 100, // (12 - 2)/100 = 100 mA > 20 mA max!
        max_current_ma: 20,
      },
    });
    const conns = [
      makeConn('c1', 'ps1', '+', 'led_edit', 'A'),
      makeConn('c2', 'led_edit', 'K', 'ps1', '-'),
    ];

    const engine = new FluidSimEngine();
    const overSnap = engine.step([sup, led], conns);
    expect(overSnap.componentStates.led_edit.energized).toBe(true);
    expect(overSnap.componentStates.led_edit.shortCircuit).toBe(true);
    expect(overSnap.componentStates.led_edit.ledBrightnessPct).toBe(100);

    // Increase series resistance to limit current to ~10 mA (< 20 mA max -> safe 50% brightness)
    const safeLed = {
      ...led,
      properties: { ...led.properties, resistance: 1000 },
    };
    const safeSnap = engine.step([sup, safeLed], conns);
    expect(safeSnap.componentStates.led_edit.shortCircuit).toBe(false);
    expect(safeSnap.componentStates.led_edit.ledBrightnessPct).toBeCloseTo(50, 0);

    // Blink 1 Hz toggles ON in [0..0.5s] and OFF in (0.5..1.0s)
    const blinkLed = {
      ...safeLed,
      properties: { ...safeLed.properties, blink_mode: 'blink_1hz' },
    };
    const engBlink = new FluidSimEngine();
    let tEarly = engBlink.step([sup, blinkLed], conns); // t = 0.02s
    for (let i = 0; i < 4; i++) {
      tEarly = engBlink.step([sup, blinkLed], conns); // t = 0.10s
    }
    expect(tEarly.componentStates.led_edit.energized).toBe(true);
    let tLate = tEarly;
    for (let i = 0; i < 30; i++) {
      tLate = engBlink.step([sup, blinkLed], conns); // t = 0.70s (negative half-cycle)
    }
    expect(tLate.componentStates.led_edit.energized).toBe(false);
    expect(tLate.componentStates.led_edit.ledBrightnessPct).toBe(0);

    // 3D assembly structure key responds to led_style and color changes
    const k1 = computeAssemblyStructureKey([led], []);
    const ledSmall = makeComp('led_edit', 'led_indicator', {
      properties: { ...led.properties, led_style: '3mm' },
    });
    const k2 = computeAssemblyStructureKey([ledSmall], []);
    expect(k1).not.toBe(k2);
  });
});

