import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { executeMcuStep, isMcuBoardType, MCU_BOARD_SPECS, McuBoardType } from '../engine/mcuEngine';
import { compileMcuFirmware, MCU_SKETCH_PRESETS } from '../engine/mcuFirmwareCompiler';
import {
  MCU_CPU_MEMORY_SPEC,
  McuCycleCoordinator,
  McuCycleInstanceSnapshot,
  applyFirmwarePatch,
} from '../engine/mcuCycleSimulator';
import { McuWorkerEvent, createMcuWorkerRuntime } from '../engine/mcuCycleWorker';
import {
  compileFirmwareArtifacts,
  parseElf32Header,
} from '../engine/firmwareArtifacts';
import { buildMcuMemoryWindow } from '../engine/mcuMemoryInspector';
import {
  WebSerialPortLike,
  flashArtifactsOverWebSerial,
} from '../core/mcu/webSerialFlasher';
import { parseSerialConsoleLine } from '../components/SerialMonitorTerminal';
import { FluidSimEngine } from '../engine/simulation';
import { validateCircuit } from '../engine/validator';
import { validateCircuitData } from '../core/validation/circuitSchema';
import { CIRCUIT_PRESETS } from '../presets/circuits';
import {
  buildComponentAssembly3D,
  schematicToWorldXZ,
  worldXZToSchematicXY,
  WORLD_SCALE,
} from '../components/digitalTwin/componentBuilders';
import { getComponentPortMap3D } from '../components/digitalTwin/portMapping';
import { TwinMaterialLibrary } from '../components/digitalTwin/materials';
import {
  computeAssemblyStructureKey,
  computeCadStructureKey,
  resolveDigitalTwinClickAction,
} from '../components/digitalTwin/DigitalTwinView';
import { ImportedCadModel } from '../core/cad/types';
import { MCU_TYPES, SYMBOL_MAP } from '../symbols/catalog';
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

describe('3D single-click component interaction', () => {
  it('actuates a mechanical control with one click in select mode and keeps it selected', () => {
    const button = makeComp('push-1', 'switch_push', { properties: { actuated: false } });
    const outcome = resolveDigitalTwinClickAction({
      activeTool: 'select',
      picked: { compId: button.id, cadId: null },
      components: [button],
    });
    expect(outcome).toEqual({
      actuateCompId: button.id,
      selectCompId: button.id,
      selectCadId: null,
    });
  });

  it('keeps the dedicated toggle tool as a single-click actuation action', () => {
    const button = makeComp('push-2', 'switch_push', { properties: { actuated: false } });
    const outcome = resolveDigitalTwinClickAction({
      activeTool: 'toggle',
      picked: { compId: button.id, cadId: null },
      components: [button],
    });
    expect(outcome.actuateCompId).toBe(button.id);
  });

  it('does not actuate non-actuatable parts on a normal selection click', () => {
    const motor = makeComp('motor-1', 'motor');
    const outcome = resolveDigitalTwinClickAction({
      activeTool: 'select',
      picked: { compId: motor.id, cadId: null },
      components: [motor],
    });
    expect(outcome.actuateCompId).toBeNull();
    expect(outcome.selectCompId).toBe(motor.id);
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
    expect(snap.componentStates.ard_led1.energized).toBe(true);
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

function createHeadlessMaterials(): TwinMaterialLibrary {
  const std = () => new THREE.MeshStandardMaterial();
  const phys = new THREE.MeshPhysicalMaterial();
  const line = new THREE.LineBasicMaterial();
  const dummyTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  return {
    anodizedAluminum: std(),
    castIron: std(),
    darkSteel: std(),
    hardChrome: std(),
    hydraulicBlue: std(),
    safetyAmber: std(),
    brassFitting: std(),
    pneumaticCollet: std(),
    terminalRed: std(),
    terminalBlack: std(),
    sinteredBronze: std(),
    matteRubber: std(),
    polycarbonateGlass: phys,
    hydraulicOil: std(),
    dinRailBody: std(),
    selectionAccent: std(),
    collisionAccent: std(),
    collisionWireMat: line,
    collisionMarkerMat: std(),
    workbenchTop: std(),
    gaugeDialTex: dummyTex as unknown as THREE.CanvasTexture,
    workbenchTex: dummyTex as unknown as THREE.CanvasTexture,
    dispose: () => {},
  };
}

const NEW_HARDWARE_MCUS: readonly McuBoardType[] = [
  'esp32_s3',
  'esp8266_nodemcu',
  'stm32_bluepill',
  'arduino_nano',
  'arduino_mega',
  'atmega8',
  'atmega32',
  'rpi_pico',
];

describe('Expanded Real Hardware MCUs & AVR Bare-Chip ICs', () => {
  it('registers all 11 boards in catalog, specs, and presets and compiles every preset within memory limits', () => {
    const allBoards = Object.keys(MCU_BOARD_SPECS) as McuBoardType[];
    expect(allBoards).toHaveLength(26);
    for (const board of allBoards) {
      expect(isMcuBoardType(board)).toBe(true);
      expect(MCU_TYPES.has(board)).toBe(true);
      expect(SYMBOL_MAP[board]).toBeDefined();
      expect(SYMBOL_MAP[board].category).toBe('Microcontrollers');

      const presets = MCU_SKETCH_PRESETS[board];
      expect(presets.length).toBeGreaterThanOrEqual(1);
      for (const preset of presets) {
        const compiled = compileMcuFirmware(preset.code, board);
        expect(compiled.ok, `${board} preset "${preset.label}" failed to compile`).toBe(true);
        expect(compiled.errors).toHaveLength(0);
        expect(compiled.programBytes).toBeGreaterThan(0);
        expect(compiled.programBytes).toBeLessThanOrEqual(compiled.maxFlashBytes);
        expect(compiled.sramBytes).toBeLessThanOrEqual(compiled.maxSramBytes);
      }
    }
  });

  it('powers ATmega8 via VCC/GND (5V) and executes C++ firmware to drive a 5V LED load', () => {
    const code = `
void setup() {
  pinMode(PD2, INPUT);
  pinMode(PB0, OUTPUT);
  pinMode(PB5, OUTPUT);
}
void loop() {
  if (digitalRead(PD2)) {
    digitalWrite(PB0, HIGH);
    digitalWrite(PB5, HIGH);
  } else {
    digitalWrite(PB0, LOW);
    digitalWrite(PB5, LOW);
  }
}
`;
    const mcu = makeComp('avr8', 'atmega8', {
      properties: {
        mode: 'firmware',
        auto_power: true,
        uploaded_firmware: code,
        firmware_revision: 2,
      },
    });
    const sw = makeComp('sw_avr8', 'switch_toggle', { properties: { actuated: true } });
    const led = makeComp('led_avr8', 'led_indicator', {
      properties: { vf: 2.0, resistance: 220, max_current_ma: 25, color: 'amber' },
    });

    const conns = [
      makeConn('c1', 'avr8', 'VCC', 'sw_avr8', '1'),
      makeConn('c2', 'sw_avr8', '2', 'avr8', 'PD2'),
      makeConn('c3', 'avr8', 'PB0', 'led_avr8', 'A'),
      makeConn('c4', 'led_avr8', 'K', 'avr8', 'GND'),
    ];

    const engine = new FluidSimEngine();
    const snap = engine.step([mcu, sw, led], conns);

    expect(snap.componentStates.avr8.energized).toBe(true);
    expect(snap.componentStates.avr8.plcInputs?.PD2).toBe(true);
    expect(snap.componentStates.avr8.plcOutputs?.PB0).toBe(true);
    expect(snap.componentStates.avr8.plcOutputs?.PB5).toBe(true);
    expect(snap.componentStates.led_avr8.energized).toBe(true);
    expect(snap.componentStates.led_avr8.voltage).toBeCloseTo(5, 1);
  });

  it('powers ATmega32 via VCC/GND (5V) and drives a relay coil from PB0', () => {
    const mcu = makeComp('avr32', 'atmega32', {
      properties: {
        mode: 'follow',
        auto_power: true,
      },
    });
    const sw = makeComp('sw_avr32', 'switch_toggle', { properties: { actuated: true } });
    const relay = makeComp('k_avr32', 'relay', { properties: { tag: 'K_AVR', resistance: 120 } });

    const conns = [
      makeConn('c1', 'avr32', 'VCC', 'sw_avr32', '1'),
      makeConn('c2', 'sw_avr32', '2', 'avr32', 'PA0'),
      makeConn('c3', 'avr32', 'PB0', 'k_avr32', 'A1'),
      makeConn('c4', 'k_avr32', 'A2', 'avr32', 'GND'),
    ];

    const engine = new FluidSimEngine();
    const snap = engine.step([mcu, sw, relay], conns);

    expect(snap.componentStates.avr32.energized).toBe(true);
    expect(snap.componentStates.avr32.plcInputs?.PA0).toBe(true);
    expect(snap.componentStates.avr32.plcOutputs?.PB0).toBe(true);
    expect(snap.componentStates.k_avr32.energized).toBe(true);
    expect(snap.componentStates.k_avr32.voltage).toBeCloseTo(5, 1);
  });

  it('verifies 3.3V and 5V GPIO execution and pin aliases across ESP32-S3, ESP8266, STM32 Blue Pill, Nano, Mega, and Pico', () => {
    const cases: Array<{
      board: McuBoardType;
      inPin: string;
      outPin: string;
      expectedV: number;
      code: string;
    }> = [
      {
        board: 'esp32_s3',
        inPin: 'GPIO1',
        outPin: 'GPIO48',
        expectedV: 3.3,
        code: 'void setup(){pinMode(GPIO1,INPUT);pinMode(RGB_BUILTIN,OUTPUT);} void loop(){digitalWrite(RGB_BUILTIN, digitalRead(GPIO1));}',
      },
      {
        board: 'esp8266_nodemcu',
        inPin: 'D1',
        outPin: 'D6',
        expectedV: 3.3,
        code: 'void setup(){pinMode(D1,INPUT);pinMode(D6,OUTPUT);} void loop(){digitalWrite(D6, digitalRead(D1));}',
      },
      {
        board: 'stm32_bluepill',
        inPin: 'PA0',
        outPin: 'PB0',
        expectedV: 3.3,
        code: 'void setup(){pinMode(PA0,INPUT);pinMode(PB0,OUTPUT);} void loop(){digitalWrite(PB0, digitalRead(PA0));}',
      },
      {
        board: 'arduino_nano',
        inPin: 'D2',
        outPin: 'D6',
        expectedV: 5,
        code: 'void setup(){pinMode(D2,INPUT);pinMode(D6,OUTPUT);} void loop(){digitalWrite(D6, digitalRead(D2));}',
      },
      {
        board: 'arduino_mega',
        inPin: 'D22',
        outPin: 'D44',
        expectedV: 5,
        code: 'void setup(){pinMode(D22,INPUT);pinMode(D44,OUTPUT);} void loop(){digitalWrite(D44, digitalRead(D22));}',
      },
      {
        board: 'rpi_pico',
        inPin: 'GP2',
        outPin: 'GP25',
        expectedV: 3.3,
        code: 'void setup(){pinMode(GP2,INPUT);pinMode(LED_BUILTIN,OUTPUT);} void loop(){digitalWrite(LED_BUILTIN, digitalRead(GP2));}',
      },
    ];

    for (const c of cases) {
      expect(MCU_BOARD_SPECS[c.board].logicVoltage).toBe(c.expectedV);
      const mem = executeMcuStep({
        boardType: c.board,
        mode: 'firmware',
        program: '',
        uploadedFirmware: c.code,
        firmwareRevision: 1,
        delayS: 1,
        blinkHz: 1,
        inputVoltages: { [c.inPin]: c.expectedV },
        dt: 0.02,
        simTimeSec: 0.02,
        powered: true,
        advanceState: true,
      });
      expect(mem.firmwareErrors ?? []).toHaveLength(0);
      expect(mem.inputs[c.inPin]).toBe(true);
      expect(mem.outputs[c.outPin]).toBe(true);
    }
  });

  it('builds 3D port maps and 3D hardware assemblies cleanly for every new MCU board', () => {
    const mats = createHeadlessMaterials();
    for (const board of NEW_HARDWARE_MCUS) {
      const comp = makeComp(`m_${board}`, board);
      const portMap = getComponentPortMap3D(comp);
      const def = SYMBOL_MAP[board];
      expect(portMap.portList).toHaveLength(def.ports.length);

      const rig = buildComponentAssembly3D(comp, 0, 0, mats);
      expect(rig.root.children.length).toBeGreaterThan(2);
      expect(rig.compType).toBe(board);
      expect(rig.statusLedMat).toBeDefined();
      expect(rig.plcInputLedMats).toBeDefined();
      expect(rig.plcOutputLedMats).toBeDefined();
    }
  });
});

describe('Parallel MCU Instruction-Cycle Simulator & Live Firmware Patching', () => {
  it('tracks instruction cycles, PC, architecture cycle costs, single-instruction step, and halt/resume', () => {
    const code = `
int counter = 0;
void setup() {
  pinMode(D8, OUTPUT);
}
void loop() {
  counter++;
  digitalWrite(D8, HIGH);
  delay(100);
}
`;
    const coord = new McuCycleCoordinator();
    const initial = coord.syncBoard({
      id: 'uno_dbg',
      boardType: 'mcu_arduino',
      firmware: code,
      revision: 1,
      patchMode: 'reboot',
      autoPower: true,
    });

    expect(initial.disassembly.length).toBeGreaterThanOrEqual(4);
    expect(initial.cycleCount).toBe(0);
    expect(initial.instructionCount).toBe(0);

    // Step 1: SETUP[0] int counter = 0
    const s1 = coord.stepSingleInstruction('uno_dbg', 20)!;
    expect(s1.instructionCount).toBe(1);
    expect(s1.cycleCount).toBeGreaterThan(0);
    expect(s1.outputs.D8).toBe(false);

    // Step 2: SETUP[1] pinMode(D8, OUTPUT)
    const s2 = coord.stepSingleInstruction('uno_dbg', 20)!;
    expect(s2.instructionCount).toBe(2);
    expect(s2.pinModes.D8).toBe('OUTPUT');

    // Step 3: completes setup boundary -> advances into LOOP and increments counter
    let cur = s2;
    for (let i = 0; i < 4 && !cur.outputs.D8; i++) {
      cur = coord.stepSingleInstruction('uno_dbg', 20)!;
    }
    expect(cur.segment).toBe('LOOP');
    expect(cur.vars.counter).toBe(1);
    expect(cur.outputs.D8).toBe(true);

    // Halt CPU core: stepAll freezes cycleCount and preserves D8 = true
    const haltedSnap = coord.setHalted('uno_dbg', true)!;
    expect(haltedSnap.phase).toBe('HALTED');
    const frozenCycles = haltedSnap.cycleCount;

    const afterHaltedTick = coord.stepAll(
      { uno_dbg: { inputVoltages: {}, powered: true } },
      0.02,
      40
    );
    expect(afterHaltedTick.uno_dbg.phase).toBe('HALTED');
    expect(afterHaltedTick.uno_dbg.cycleCount).toBe(frozenCycles);
    expect(afterHaltedTick.uno_dbg.outputs.D8).toBe(true);

    // Resume CPU core: cycleCount continues advancing
    coord.setHalted('uno_dbg', false);
    const afterResume = coord.stepAll(
      { uno_dbg: { inputVoltages: {}, powered: true } },
      0.02,
      60
    );
    expect(afterResume.uno_dbg.cycleCount).toBeGreaterThan(frozenCycles);
  });

  it('supports hot-patching firmware live while preserving SRAM vars vs reboot flashing', () => {
    const baseCode = `
#define OUT_A D8
#define OUT_B D9
int cycleCounter = 10;
void setup() {
  pinMode(OUT_A, OUTPUT);
  pinMode(OUT_B, OUTPUT);
}
void loop() {
  cycleCounter++;
  digitalWrite(OUT_A, HIGH);
  digitalWrite(OUT_B, LOW);
}
`;
    const coord = new McuCycleCoordinator();
    coord.syncBoard({
      id: 'uno_patch',
      boardType: 'mcu_arduino',
      firmware: baseCode,
      revision: 1,
      autoPower: true,
    });

    const step1 = coord.stepAll(
      { uno_patch: { inputVoltages: {}, powered: true } },
      0.02,
      20
    );
    const varBeforePatch = Number(step1.uno_patch.vars.cycleCounter ?? 0);
    expect(varBeforePatch).toBeGreaterThan(10);
    expect(step1.uno_patch.outputs.D8).toBe(true);
    expect(step1.uno_patch.outputs.D9).toBe(false);

    // Hot-patch: flip OUT_A LOW and OUT_B HIGH without losing cycleCounter SRAM state
    const { snapshot: patchedSnap, patchResult } = coord.applyPatch(
      'uno_patch',
      {
        mode: 'replace',
        replacements: [
          { search: 'digitalWrite(OUT_A, HIGH);', replace: 'digitalWrite(OUT_A, LOW);' },
          { search: 'digitalWrite(OUT_B, LOW);', replace: 'digitalWrite(OUT_B, HIGH);' },
        ],
      },
      2,
      'hot'
    );
    expect(patchResult?.compileResult.ok).toBe(true);
    expect(patchedSnap?.revision).toBe(2);
    expect(patchedSnap?.patchMode).toBe('hot');

    const stepAfterHot = coord.stepAll(
      { uno_patch: { inputVoltages: {}, powered: true } },
      0.02,
      40
    );
    expect(Number(stepAfterHot.uno_patch.vars.cycleCounter)).toBeGreaterThan(varBeforePatch);
    expect(stepAfterHot.uno_patch.outputs.D8).toBe(false);
    expect(stepAfterHot.uno_patch.outputs.D9).toBe(true);

    // Apply #define patch via helper and reboot-flash -> resets cycleCounter back to 10 + loop increments
    const defPatch = applyFirmwarePatch(
      baseCode,
      { mode: 'defines', defines: { OUT_B: 'D10' } },
      'mcu_arduino'
    );
    expect(defPatch.compileResult.ok).toBe(true);
    expect(defPatch.patchedCode).toContain('#define OUT_B D10');
  });

  it('runs the parallel worker runtime alongside FluidSimEngine and propagates patched logic to connected circuit loads', () => {
    const events: McuWorkerEvent[] = [];
    let latestSnapshots: Record<string, McuCycleInstanceSnapshot> = {};
    const worker = createMcuWorkerRuntime((ev) => {
      events.push(ev);
      if (ev.type === 'CYCLE_SNAPSHOT') {
        latestSnapshots = ev.snapshots;
      }
    });

    const initialCode = `
void setup() {
  pinMode(D2, INPUT);
  pinMode(D8, OUTPUT);
  pinMode(D9, OUTPUT);
}
void loop() {
  digitalWrite(D8, digitalRead(D2));
  digitalWrite(D9, LOW);
}
`;
    const mcu = makeComp('uno_par', 'mcu_arduino', {
      properties: {
        mode: 'firmware',
        auto_power: true,
        uploaded_firmware: initialCode,
        firmware_revision: 1,
      },
    });
    const sw = makeComp('sw_par', 'switch_toggle', { properties: { actuated: true } });
    const led8 = makeComp('led8', 'led_indicator', {
      properties: { vf: 2.0, resistance: 220, max_current_ma: 25 },
    });
    const led9 = makeComp('led9', 'led_indicator', {
      properties: { vf: 2.0, resistance: 220, max_current_ma: 25 },
    });
    const conns = [
      makeConn('c1', 'uno_par', '5V', 'sw_par', '1'),
      makeConn('c2', 'sw_par', '2', 'uno_par', 'D2'),
      makeConn('c3', 'uno_par', 'D8', 'led8', 'A'),
      makeConn('c4', 'led8', 'K', 'uno_par', 'GND'),
      makeConn('c5', 'uno_par', 'D9', 'led9', 'A'),
      makeConn('c6', 'led9', 'K', 'uno_par', 'GND'),
    ];

    worker.handleCommand({
      type: 'SYNC_SYSTEM',
      boards: [
        {
          id: 'uno_par',
          boardType: 'mcu_arduino',
          firmware: initialCode,
          revision: 1,
          autoPower: true,
        },
      ],
    });
    worker.handleCommand({
      type: 'STEP_TICK',
      dtSec: 0.02,
      simTimeMs: 20,
      inputsByMcu: { uno_par: { inputVoltages: { D2: 5 }, powered: true } },
    });

    const engine = new FluidSimEngine();
    const snap1 = engine.step([mcu, sw, led8, led9], conns, latestSnapshots);
    expect(snap1.componentStates.led8.energized).toBe(true);
    expect(snap1.componentStates.led9.energized).toBe(false);
    expect((snap1.componentStates.uno_par.mcuMemory?.cycleCount ?? 0)).toBeGreaterThan(0);

    // Upload a live hot-patch to the parallel worker that swaps output from D8 to D9
    const patchedCode = initialCode
      .replace('digitalWrite(D8, digitalRead(D2));', 'digitalWrite(D8, LOW);')
      .replace('digitalWrite(D9, LOW);', 'digitalWrite(D9, digitalRead(D2));');

    worker.handleCommand({
      type: 'APPLY_PATCH',
      mcuId: 'uno_par',
      patch: { mode: 'full', fullCode: patchedCode },
      revision: 2,
      patchMode: 'hot',
    });
    worker.handleCommand({
      type: 'STEP_TICK',
      dtSec: 0.02,
      simTimeMs: 40,
      inputsByMcu: { uno_par: { inputVoltages: { D2: 5 }, powered: true } },
    });

    const mcuPatched = {
      ...mcu,
      properties: {
        ...mcu.properties,
        uploaded_firmware: patchedCode,
        firmware_revision: 2,
        patch_mode: 'hot',
      },
    };
    const snap2 = engine.syncExternalMcu([mcuPatched, sw, led8, led9], conns, latestSnapshots);
    expect(snap2.componentStates.uno_par.plcOutputs?.D8).toBe(false);
    expect(snap2.componentStates.uno_par.plcOutputs?.D9).toBe(true);
    expect(snap2.componentStates.led8.energized).toBe(false);
    expect(snap2.componentStates.led9.energized).toBe(true);
    expect(events.some((e) => e.type === 'PATCH_APPLIED' && e.compileOk)).toBe(true);
    worker.dispose();
  });

  it('captures Serial.begin(baud), streams partial serialBuffer, retains >60 lines, and handles CLEAR_SERIAL cleanly', () => {
    const code = `
int seq = 0;
void setup() {
  Serial.begin(9600);
  Serial.print("BOOT_");
  Serial.println("READY");
}
void loop() {
  seq++;
  Serial.print("SEQ=");
  if (seq < 71) {
    Serial.println(seq);
  }
}
`;
    const events: McuWorkerEvent[] = [];
    let latestSnapshots: Record<string, McuCycleInstanceSnapshot> = {};
    const worker = createMcuWorkerRuntime((ev) => {
      events.push(ev);
      if (ev.type === 'CYCLE_SNAPSHOT') {
        latestSnapshots = ev.snapshots;
      }
    });

    worker.handleCommand({
      type: 'SYNC_SYSTEM',
      boards: [
        {
          id: 'uno_uart',
          boardType: 'mcu_arduino',
          firmware: code,
          revision: 1,
          autoPower: true,
        },
      ],
    });

    // Advance enough ticks to log > 60 lines (each tick completes one loop() pass)
    for (let t = 1; t <= 72; t++) {
      worker.handleCommand({
        type: 'STEP_TICK',
        dtSec: 0.02,
        simTimeMs: t * 20,
        inputsByMcu: { uno_uart: { inputVoltages: {}, powered: true } },
      });
    }

    const snap = latestSnapshots.uno_uart;
    expect(snap).toBeDefined();
    expect(snap.serialBaud).toBe(9600);
    expect(snap.consoleLines.length).toBeGreaterThan(60);
    expect(snap.consoleLines[0]).toContain('BOOT_READY');
    expect(snap.consoleLines.some((l) => l.includes('SEQ=70'))).toBe(true);

    // Partial Serial.print without println stays buffered in serialBuffer for live terminal cursor
    expect(snap.serialBuffer).toContain('SEQ=');

    // Parse timestamp and payload cleanly
    const parsed = parseSerialConsoleLine(snap.consoleLines[0], 0);
    expect(parsed.timestamp).toMatch(/^\d+\.\d+s$/);
    expect(parsed.message).toBe('BOOT_READY');
    expect(parsed.kind).toBe('uart');

    // CLEAR_SERIAL clears consoleLines and serialBuffer without halting CPU or resetting vars
    const cyclesBeforeClear = snap.cycleCount;
    worker.handleCommand({ type: 'CLEAR_SERIAL', mcuId: 'uno_uart' });
    const cleared = latestSnapshots.uno_uart;
    expect(cleared.consoleLines).toHaveLength(0);
    expect(cleared.serialBuffer).toBe('');
    expect(cleared.cycleCount).toBe(cyclesBeforeClear);
    expect(cleared.serialBaud).toBe(9600);
    worker.dispose();
  });
});

describe('Real Embedded Binary Artifacts (ELF32, Intel HEX, BIN, UF2) & Bootloader Protocols', () => {
  it('compiles valid ELF32, Intel HEX with verified checksums, ESP 0xE9 image, and RP2040 UF2 across architectures', () => {
    const sampleCode = `
void setup() {
  Serial.begin(115200);
  pinMode(LED_BUILTIN, OUTPUT);
  Serial.println("READY");
}
void loop() {
  digitalWrite(LED_BUILTIN, HIGH);
  delay(100);
  digitalWrite(LED_BUILTIN, LOW);
  delay(100);
}
`;
    const avrSketch = sampleCode.replace(/LED_BUILTIN/g, 'D13');
    const avrRes = compileFirmwareArtifacts(avrSketch, 'mcu_arduino');
    expect(avrRes.compileResult.ok).toBe(true);
    expect(avrRes.artifacts).not.toBeNull();
    const avrArt = avrRes.artifacts!;
    expect(avrArt.elfSummary.machine).toBe(83); // EM_AVR
    expect(avrArt.elfSummary.sections.map((s) => s.name)).toEqual(['(null)', '.text', '.rodata', '.shstrtab']);
    expect(parseElf32Header(avrArt.elfBytes)?.machine).toBe(83);

    // Verify Intel HEX record structure and checksum math
    const hexLines = avrArt.intelHex.split('\n');
    expect(hexLines[hexLines.length - 1]).toBe(':00000001FF');
    for (const line of hexLines) {
      expect(line.startsWith(':')).toBe(true);
      const rawBytes: number[] = [];
      for (let i = 1; i < line.length; i += 2) {
        rawBytes.push(parseInt(line.slice(i, i + 2), 16));
      }
      const sum = rawBytes.reduce((acc, b) => acc + b, 0) & 0xff;
      expect(sum).toBe(0);
    }

    // STM32 ARM Cortex-M4F emits Extended Linear Address (0x0800xxxx) and EM_ARM (40)
    const stmRes = compileFirmwareArtifacts(sampleCode.replace(/LED_BUILTIN/g, 'PC13'), 'stm32_nucleo');
    expect(stmRes.compileResult.ok).toBe(true);
    const stmArt = stmRes.artifacts!;
    expect(stmArt.elfSummary.machine).toBe(40);
    expect(stmArt.intelHex.startsWith(':020000040800')).toBe(true);

    // ESP32 Xtensa LX6 emits Espressif 0xE9 ROM header & EM_XTENSA (94)
    const espRes = compileFirmwareArtifacts(sampleCode.replace(/LED_BUILTIN/g, 'GPIO2'), 'esp32_devkit');
    expect(espRes.compileResult.ok).toBe(true);
    const espArt = espRes.artifacts!;
    expect(espArt.elfSummary.machine).toBe(94);
    expect(espArt.textBytes[0]).toBe(0xe9);

    // Raspberry Pi Pico RP2040 emits valid 512B UF2 blocks with RP2040 family ID
    const picoRes = compileFirmwareArtifacts(sampleCode.replace(/LED_BUILTIN/g, 'GP25'), 'rpi_pico');
    expect(picoRes.compileResult.ok).toBe(true);
    const picoArt = picoRes.artifacts!;
    expect(picoArt.uf2Bytes).not.toBeNull();
    expect(picoArt.uf2Bytes!.length % 512).toBe(0);
    const uf2View = new DataView(picoArt.uf2Bytes!.buffer);
    expect(uf2View.getUint32(0, true)).toBe(0x0a324655); // "UF2\n"
    expect(uf2View.getUint32(4, true)).toBe(0x9e5d5157);
    expect(uf2View.getUint32(28, true)).toBe(0xe48bff56); // RP2040 family ID
    expect(uf2View.getUint32(508, true)).toBe(0x0ab16f30);
  });

  it('executes real STK500v1 bootloader sync, device signature verification, and paged flash write over Web Serial port', async () => {
    const code = `
void setup() { pinMode(D8, OUTPUT); }
void loop() { digitalWrite(D8, HIGH); }
`;
    const built = compileFirmwareArtifacts(code, 'mcu_arduino');
    expect(built.artifacts).not.toBeNull();
    const artifacts = built.artifacts!;

    const rxQueue: number[] = [];
    let rxWaiter: ((chunk: Uint8Array) => void) | null = null;
    const writtenCommands: number[][] = [];
    let flashedBytesCount = 0;

    const pushResponse = (bytes: number[]) => {
      const chunk = new Uint8Array(bytes);
      if (rxWaiter) {
        const cb = rxWaiter;
        rxWaiter = null;
        cb(chunk);
      } else {
        rxQueue.push(...bytes);
      }
    };

    const mockPort: WebSerialPortLike = {
      readable: new ReadableStream<Uint8Array>({
        pull(controller) {
          if (rxQueue.length > 0) {
            const out = new Uint8Array(rxQueue.splice(0, rxQueue.length));
            controller.enqueue(out);
            return;
          }
          return new Promise<void>((resolve) => {
            rxWaiter = (chunk) => {
              controller.enqueue(chunk);
              resolve();
            };
          });
        },
      }),
      writable: new WritableStream<Uint8Array>({
        write(chunk) {
          const arr = Array.from(chunk);
          writtenCommands.push(arr);
          const cmd = arr[0];
          if (cmd === 0x30 || cmd === 0x50 || cmd === 0x55 || cmd === 0x51) {
            pushResponse([0x14, 0x10]); // STK_INSYNC, STK_OK
          } else if (cmd === 0x75) {
            // ATmega328P signature 1E 95 0F
            pushResponse([0x14, 0x1e, 0x95, 0x0f, 0x10]);
          } else if (cmd === 0x64) {
            const pageLen = (arr[1] << 8) | arr[2];
            flashedBytesCount += pageLen;
            pushResponse([0x14, 0x10]);
          }
        },
      }),
      async open() {},
      async close() {},
      async setSignals() {},
      getInfo() {
        return { usbVendorId: 0x2341, usbProductId: 0x0043 };
      },
    };

    const stages: string[] = [];
    await flashArtifactsOverWebSerial(mockPort, artifacts, 115200, (ev) => {
      stages.push(ev.stage);
    });

    expect(stages).toContain('SIGNATURE');
    expect(stages[stages.length - 1]).toBe('DONE');
    expect(writtenCommands.some((c) => c[0] === 0x75)).toBe(true);
    expect(flashedBytesCount).toBeGreaterThanOrEqual(artifacts.flashImage.length);
  });
});

describe('Real-Time CPU State Tracker (Register Bank PC, SP, R0-R31 & Status Flags)', () => {
  it('tracks PC, SP stack frames, R0-R31 registers, changedRegisters, and SREG ALU flags in real time', () => {
    const avrCode = `
int acc = 250;
void setup() {
  pinMode(13, OUTPUT);
}
void loop() {
  acc += 10;
  digitalWrite(13, HIGH);
  delay(100);
}
`;
    const coord = new McuCycleCoordinator();
    const initial = coord.syncBoard({
      id: 'uno_cpu',
      boardType: 'mcu_arduino',
      firmware: avrCode,
      revision: 1,
      autoPower: true,
    });
    expect(initial.registers).toHaveLength(32);
    expect(initial.registerWidthBits).toBe(8);
    expect(initial.pcAddress).toBe(MCU_CPU_MEMORY_SPEC.mcu_arduino.flashBase);

    // Single-step instructions and verify live register, flag, SP, and PC tracking
    const s1 = coord.stepSingleInstruction('uno_cpu', 20)!;
    expect(s1.statusFlags.I).toBe(true);
    expect(s1.sp).toBeLessThanOrEqual(MCU_CPU_MEMORY_SPEC.mcu_arduino.sramEnd);
    expect(s1.changedRegisters.length).toBeGreaterThan(0);

    // Step through setup + loop arithmetic (250 + 10 = 260 -> wraps 8-bit 0x04 with Carry C=true, Half-Carry H=true)
    let afterArith: McuCycleInstanceSnapshot | null = null;
    for (let i = 0; i < 6; i++) {
      afterArith = coord.stepSingleInstruction('uno_cpu', 20 + i * 2);
      if (afterArith && afterArith.lastInstrText.includes('acc += 10')) break;
    }
    expect(afterArith).not.toBeNull();
    expect(afterArith!.vars.acc).toBe(260);
    expect(afterArith!.registers[24]).toBe(4); // 260 & 0xFF = 4
    expect(afterArith!.statusFlags.C).toBe(true);
    expect(afterArith!.statusFlags.H).toBe(true);
    expect(afterArith!.changedRegisters).toContain(24);

    // Next step executes digitalWrite(13, HIGH) -> sets Transfer flag T=true & output port register R4
    const afterGpio = coord.stepSingleInstruction('uno_cpu', 40)!;
    expect(afterGpio.statusFlags.T).toBe(true);
    expect(afterGpio.registers[4]).toBeGreaterThan(0);

    // Next step hits delay(100) -> enters DELAY_WAIT and pushes stack frame deeper
    const afterDelay = coord.stepSingleInstruction('uno_cpu', 60)!;
    expect(afterDelay.phase).toBe('DELAY_WAIT');
    expect(afterDelay.sp).toBeLessThan(MCU_CPU_MEMORY_SPEC.mcu_arduino.sramEnd);
    expect(afterDelay.pcAddress).toBeGreaterThan(MCU_CPU_MEMORY_SPEC.mcu_arduino.flashBase);
  });

  it('uses 32-bit register width & ARM SRAM stack pointer for STM32 and propagates to FluidSimEngine snapshots', () => {
    const stmCode = `
int counter = 0;
void setup() {
  pinMode(PC13, OUTPUT);
}
void loop() {
  counter += 1000;
  digitalWrite(PC13, HIGH);
}
`;
    const mcu = makeComp('u1', 'stm32_nucleo', {
      properties: {
        mode: 'firmware',
        auto_power: true,
        firmware_revision: 1,
        uploaded_firmware: stmCode,
      },
    });
    const engine = new FluidSimEngine();
    const snap = engine.step([mcu], []);
    const mem = snap.componentStates.u1?.mcuMemory;
    expect(mem).toBeDefined();
    expect(mem!.registerWidthBits).toBe(32);
    expect(mem!.registers).toHaveLength(32);
    expect(mem!.sp).toBeGreaterThan(0x20000000);
    expect(mem!.sp).toBeLessThanOrEqual(MCU_CPU_MEMORY_SPEC.stm32_nucleo.sramEnd);
    expect(mem!.pcAddress).toBeGreaterThanOrEqual(MCU_CPU_MEMORY_SPEC.stm32_nucleo.flashBase);
    expect(mem!.statusFlags?.I).toBe(true);
    expect(mem!.statusFlags?.T).toBe(true);
    expect(mem!.registers![24]).toBe(1000);
    expect(mem!.changedRegisters?.length).toBeGreaterThan(0);
  });
});

describe('Real-Time Memory Viewer (SRAM, Flash, EEPROM Address Spaces)', () => {
  it('supports EEPROM.write/update/read/length and persists EEPROM across power cycles', () => {
    const code = `
#include <EEPROM.h>
int count = 0x1234;
int readBack = 0;
int eeLen = 0;
void setup() {
  Serial.begin(115200);
  eeLen = EEPROM.length();
  EEPROM.write(4, 0xAB);
  EEPROM.update(5, 0xCD);
  EEPROM.update(5, 0xCD);
  readBack = EEPROM.read(4);
  Serial.println("EE_OK");
}
void loop() {
  digitalWrite(D13, HIGH);
}
`;
    const coord = new McuCycleCoordinator();
    coord.syncBoard({
      id: 'uno_ee',
      boardType: 'mcu_arduino',
      firmware: code,
      revision: 1,
      autoPower: true,
    });

    const run1 = coord.stepAll(
      { uno_ee: { inputVoltages: {}, powered: true } },
      0.02,
      20
    );
    const snap1 = run1.uno_ee;
    expect(snap1.vars.eeLen).toBe(1024);
    expect(snap1.vars.readBack).toBe(0xab);
    expect(snap1.eepromWrites[4]).toBe(0xab);
    expect(snap1.eepromWrites[5]).toBe(0xcd);
    expect(snap1.changedEepromAddrs).toContain(4);
    expect(snap1.changedEepromAddrs).toContain(5);

    // Power off clears volatile SRAM vars but retains non-volatile EEPROM contents
    const offSnap = coord.stepAll(
      { uno_ee: { inputVoltages: {}, powered: false } },
      0.02,
      40
    ).uno_ee;
    expect(Object.keys(offSnap.vars)).toHaveLength(0);
    expect(offSnap.eepromWrites[4]).toBe(0xab);
    expect(offSnap.eepromWrites[5]).toBe(0xcd);

    // Boot a new sketch reading address 4 after power-on -> reads persisted 0xAB
    const readerSketch = `
#include <EEPROM.h>
int restored = 0;
void setup() {
  restored = EEPROM.read(4);
}
void loop() {}
`;
    coord.syncBoard({
      id: 'uno_ee',
      boardType: 'mcu_arduino',
      firmware: readerSketch,
      revision: 2,
      patchMode: 'reboot',
      autoPower: true,
    });
    const rebooted = coord.stepAll(
      { uno_ee: { inputVoltages: {}, powered: true } },
      0.02,
      60
    ).uno_ee;
    expect(rebooted.vars.restored).toBe(0xab);
  });

  it('builds accurate SRAM (.data, UART MMIO, SP Stack), Flash (.text, .rodata, PC, 0xFF), and EEPROM windows', () => {
    const code = `
int magic = 305419896;
void setup() {
  Serial.begin(9600);
  EEPROM.write(16, 0x5A);
  Serial.println("MEMTEST");
}
void loop() {
  digitalWrite(PC13, HIGH);
  delay(50);
}
`;
    const compiled = compileFirmwareArtifacts(code, 'stm32_nucleo');
    expect(compiled.compileResult.ok).toBe(true);
    expect(compiled.artifacts).not.toBeNull();

    const mcu = makeComp('stm_mem', 'stm32_nucleo', {
      properties: {
        mode: 'firmware',
        auto_power: true,
        firmware_revision: 1,
        uploaded_firmware: code,
      },
    });
    const engine = new FluidSimEngine();
    const snap = engine.step([mcu], []);
    const mem = snap.componentStates.stm_mem?.mcuMemory;
    expect(mem).toBeDefined();

    // 1. Inspect SRAM .data (0x12345678 LE = [0x78, 0x56, 0x34, 0x12] at 0x20000000)
    const sramDataWin = buildMcuMemoryWindow({
      boardType: 'stm32_nucleo',
      region: 'sram',
      windowStart: MCU_CPU_MEMORY_SPEC.stm32_nucleo.sramBase,
      windowSize: 256,
      mcuMemory: mem,
      artifacts: compiled.artifacts,
      powered: true,
    });
    expect(sramDataWin.addressDigits).toBe(8);
    expect(sramDataWin.bytes.slice(0, 4)).toEqual([0x78, 0x56, 0x34, 0x12]);
    expect(sramDataWin.tags.slice(0, 4)).toEqual(['data', 'data', 'data', 'data']);
    expect(sramDataWin.symbols.some((s) => s.name === 'magic' && s.address === 0x20000000)).toBe(true);
    expect(sramDataWin.symbols.some((s) => s.name === 'STACK_SP')).toBe(true);

    // Jump to hardware stack top SP
    const sramStackWin = buildMcuMemoryWindow({
      boardType: 'stm32_nucleo',
      region: 'sram',
      windowStart: sramDataWin.anchors.spAddr,
      windowSize: 256,
      mcuMemory: mem,
      artifacts: compiled.artifacts,
      powered: true,
    });
    const spRelOffset = sramDataWin.anchors.spAddr - sramStackWin.windowStart;
    expect(sramStackWin.tags[spRelOffset]).toBe('stack');

    // 2. Inspect Flash (.text + PC tag + 0xFF erased unprogrammed cells)
    const flashWin = buildMcuMemoryWindow({
      boardType: 'stm32_nucleo',
      region: 'flash',
      windowStart: MCU_CPU_MEMORY_SPEC.stm32_nucleo.flashBase,
      windowSize: 256,
      mcuMemory: mem,
      artifacts: compiled.artifacts,
      powered: true,
    });
    expect(flashWin.usedBytes).toBe(compiled.artifacts!.flashImage.length);
    const pcOffset = flashWin.anchors.pcAddr - flashWin.windowStart;
    expect(pcOffset).toBeGreaterThanOrEqual(0);
    expect(flashWin.tags[pcOffset]).toBe('pc');
    expect(flashWin.bytes[255]).toBe(0xff);
    expect(flashWin.tags[255]).toBe('empty');

    // 3. Inspect EEPROM (0xFF erased default + 0x5A at 0x0010)
    const eepromWin = buildMcuMemoryWindow({
      boardType: 'stm32_nucleo',
      region: 'eeprom',
      windowStart: 0x0000,
      windowSize: 256,
      mcuMemory: mem,
      artifacts: compiled.artifacts,
      powered: true,
    });
    expect(eepromWin.regionSizeBytes).toBe(MCU_CPU_MEMORY_SPEC.stm32_nucleo.eepromSizeBytes);
    expect(eepromWin.bytes[0]).toBe(0xff);
    expect(eepromWin.tags[0]).toBe('empty');
    expect(eepromWin.bytes[16]).toBe(0x5a);
    expect(eepromWin.tags[16]).toBe('eeprom_written');
    expect(eepromWin.symbols.some((s) => s.address === 16)).toBe(true);
  });
});





