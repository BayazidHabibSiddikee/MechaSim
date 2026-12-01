import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  adjustEfficiencyBias,
  buildRealismConfigFromPreset,
  createDefaultHardwareRealismConfig,
  resolveComponentEfficiency,
  sanitizeHardwareRealismConfig,
} from '../engine/efficiencySystem';
import {
  MCU_TARGET_BINARY_META,
  buildIntelHex,
  compileFirmwareArtifacts,
  detectFirmwareArchitecture,
  parseExternalFirmwareFile,
  parseIntelHex,
  parseUf2Image,
  validateExternalFirmwareTarget,
  validateSketchTargetCompatibility,
} from '../engine/firmwareArtifacts';
import {
  WebSerialPortLike,
  flashBinaryImageOverWebSerial,
  identifyUsbSerialDevice,
  probeHardwareBootloader,
} from '../core/mcu/webSerialFlasher';
import { FluidSimEngine } from '../engine/simulation';
import { evaluateIndustrialSensor } from '../engine/electricalSolver';
import { McuCycleCoordinator } from '../engine/mcuCycleSimulator';
import { MCU_BOARD_SPECS } from '../engine/mcuEngine';
import { CircuitComponent, CircuitConnection, ComponentSimState } from '../types/circuit';
import {
  FirmwareUploadProgress,
  resolveUploadProgressPhase,
} from '../components/FirmwareUploadProgress';
import {
  HardwareSerialTerminal,
  SerialTerminalEntry,
  filterSerialEntries,
  getSerialCategoryMeta,
} from '../components/HardwareSerialTerminal';
import {
  HardwarePinMappingTable,
  buildMcuPinMappingRows,
} from '../components/HardwarePinMappingTable';
import {
  BusProtocolMonitor,
  filterBusPackets,
} from '../components/BusProtocolMonitor';
import { HardwareLabView } from '../components/HardwareLabView';
import {
  createBusDecoderState,
  decodeWaveformBurst,
  discoverMcuBusTopology,
  generateI2cWaveformSamples,
  generateSpiWaveformSamples,
  sampleBusLinesFromSnapshot,
} from '../engine/busProtocolDecoder';

function makeComp(
  id: string,
  type: string,
  properties: Record<string, number | string | boolean> = {}
): CircuitComponent {
  return {
    id,
    type,
    name: id,
    x: 0,
    y: 0,
    width: 80,
    height: 60,
    rotation: 0,
    properties,
  };
}

function makeWire(
  id: string,
  from_component: string,
  from_port: string,
  to_component: string,
  to_port: string
): CircuitConnection {
  return { id, from_component, from_port, to_component, to_port, points: [] };
}

function createMockWebSerialPort(
  responder: (written: Uint8Array, pushRx: (bytes: number[]) => void) => void,
  info = { usbVendorId: 0x10c4, usbProductId: 0xea60 }
): WebSerialPortLike {
  const port: WebSerialPortLike = {
    readable: null,
    writable: null,
    open: async () => {
      let controllerRef: ReadableStreamDefaultController<Uint8Array> | null = null;
      port.readable = new ReadableStream<Uint8Array>({
        start(ctrl) {
          controllerRef = ctrl;
        },
      });
      const pushRx = (bytes: number[]) => {
        try {
          controllerRef?.enqueue(new Uint8Array(bytes));
        } catch {
          // ignore if closed between cycles
        }
      };
      port.writable = new WritableStream<Uint8Array>({
        write(chunk) {
          responder(chunk, pushRx);
        },
      });
    },
    close: async () => {
      port.readable = null;
      port.writable = null;
    },
    setSignals: async () => {},
    getInfo: () => info,
  };
  return port;
}

describe('Hardware ± Efficiency Realism System', () => {
  it('preserves 100% ideal baseline when realism is disabled and per-part tolerance/bias are unset', () => {
    const pump = makeComp('pump1', 'gear_pump', { efficiency: 88 });
    const ideal = resolveComponentEfficiency(pump, 88, createDefaultHardwareRealismConfig(), 2.5, 0.7);
    expect(ideal.activeImperfection).toBe(false);
    expect(ideal.effectivePct).toBe(88);
    expect(ideal.deltaPct).toBe(0);
    expect(ideal.voltageFactor).toBe(1);
    expect(ideal.noiseAmplitude).toBe(0);
  });

  it('applies deterministic ± tolerance, signed bias trim, and clamping', () => {
    const comp = makeComp('mcu1', 'esp32_devkit', {
      efficiency: 90,
      efficiency_tolerance: 5,
      efficiency_bias: -10,
    });
    const config = buildRealismConfigFromPreset('factory', 42);
    const r1 = resolveComponentEfficiency(comp, 90, config, 1.25, 0);
    const r2 = resolveComponentEfficiency(comp, 90, config, 1.25, 0);
    expect(r1).toEqual(r2);
    expect(r1.activeImperfection).toBe(true);
    expect(r1.effectivePct).toBeGreaterThanOrEqual(75);
    expect(r1.effectivePct).toBeLessThanOrEqual(85);
    expect(r1.deltaPct).toBeCloseTo(r1.effectivePct - 90, 2);

    expect(adjustEfficiencyBias(23, 5)).toBe(25);
    expect(adjustEfficiencyBias(-24, -5)).toBe(-25);

    const sanitized = sanitizeHardwareRealismConfig({
      enabled: true,
      preset: 'harsh',
      globalTolerancePct: 999,
      globalBiasPct: -999,
      seed: 9,
    });
    expect(sanitized.globalTolerancePct).toBe(25);
    expect(sanitized.globalBiasPct).toBe(-25);
    expect(sanitized.seed).toBe(9);
  });

  it('reduces hydraulic motor torque & pump flow under negative efficiency bias', () => {
    const runHyd = (biasPct: number) => {
      const engine = new FluidSimEngine();
      engine.setHardwareRealism(createDefaultHardwareRealismConfig());
      const pump = makeComp('pump', 'gear_pump', {
        running: true,
        pressure_max: 150,
        flow_rate: 30,
        efficiency: 90,
        efficiency_tolerance: 0,
        efficiency_bias: biasPct,
      });
      const motor = makeComp('motor', 'motor', {
        displacement: 25,
        efficiency: 92,
        efficiency_tolerance: 0,
        efficiency_bias: biasPct,
      });
      const tank = makeComp('tank', 'tank', { volume: 50 });
      const conns = [
        makeWire('w1', 'pump', 'P', 'motor', 'P'),
        makeWire('w2', 'motor', 'T', 'tank', 'T'),
      ];
      return engine.step([pump, motor, tank], conns);
    };

    const nominal = runHyd(0);
    const degraded = runHyd(-20);
    expect(degraded.componentStates.pump.flowRate ?? 0).toBeLessThan(nominal.componentStates.pump.flowRate ?? 0);
    expect(degraded.componentStates.pump.efficiencyDeltaPct).toBeLessThanOrEqual(-20);
    expect(degraded.componentStates.motor.torque ?? 0).toBeLessThan(nominal.componentStates.motor.torque ?? 0);
  });

  it('triggers electrical voltage sag, sensor range drift, and MCU brownout fault under severe loss', () => {
    const engine = new FluidSimEngine();
    const harsh = buildRealismConfigFromPreset('harsh', 100);
    engine.setHardwareRealism(harsh);

    const vcc = makeComp('psu', 'dc_supply', {
      voltage: 4.3,
      running: true,
      efficiency: 90,
      efficiency_tolerance: 0,
      efficiency_bias: -25,
    });
    const mcu = makeComp('mcu', 'mcu_arduino', {
      mode: 'follow',
      auto_power: false,
      efficiency: 60,
      efficiency_tolerance: 0,
      efficiency_bias: -25,
    });
    const gnd = makeComp('gnd', 'ground', {});
    const conns = [
      makeWire('e1', 'psu', '+', 'mcu', '5V'),
      makeWire('e2', 'mcu', 'GND', 'gnd', 'G'),
      makeWire('e3', 'psu', '-', 'gnd', 'G'),
    ];
    const snap = engine.step([vcc, mcu, gnd], conns);

    expect(snap.componentStates.psu.voltage).toBeLessThan(4.3);
    expect(snap.componentStates.mcu.brownout).toBe(true);
    expect(snap.componentStates.mcu.efficiencyDeltaPct).toBeLessThan(0);

    // Industrial sensor sensing range degrades with negative bias
    const cylTarget = makeComp('cyl_t', 'double_acting_cylinder', { stroke_mm: 200 });
    const targetStates: Record<string, ComponentSimState> = {};
    const sensorIdeal = makeComp('s1', 'inductive_sensor', {
      sensing_range_mm: 10,
      target_distance_mm: 9.0,
      efficiency: 100,
    });
    const sensorWorn = makeComp('s2', 'inductive_sensor', {
      sensing_range_mm: 10,
      target_distance_mm: 9.0,
      efficiency: 90,
      efficiency_bias: -25,
      efficiency_tolerance: 0,
    });
    expect(evaluateIndustrialSensor(sensorIdeal, [cylTarget], targetStates).detected).toBe(true);
    expect(evaluateIndustrialSensor(sensorWorn, [cylTarget], targetStates, false, harsh, 0.1).detected).toBe(false);
  });
});

describe('External Firmware Parser & Web Serial Hardware Flasher', () => {
  it('round-trips Intel HEX, Extended Linear Addresses, UF2 blocks, ELF32, and raw .bin files', () => {
    const payload = new Uint8Array([0x0c, 0x94, 0x34, 0x00, 0xde, 0xad, 0xbe, 0xef]);
    const hexText = buildIntelHex(payload, 0x08000000);
    const parsedHex = parseIntelHex(hexText);
    expect(parsedHex.baseAddress).toBe(0x08000000);
    expect(Array.from(parsedHex.flashImage)).toEqual(Array.from(payload));

    const extHex = parseExternalFirmwareFile(
      'blink.hex',
      new TextEncoder().encode(hexText),
      'stm32_nucleo'
    );
    expect(extHex.format).toBe('hex');
    expect(extHex.sizeBytes).toBe(payload.length);

    expect(() =>
      parseIntelHex(':02000000123400\n:00000001FF')
    ).toThrow(/checksum/i);

    const picoCompiled = compileFirmwareArtifacts(
      'void setup(){ pinMode(25, OUTPUT); }\nvoid loop(){ digitalWrite(25, HIGH); }',
      'rpi_pico'
    );
    expect(picoCompiled.artifacts?.uf2Bytes).not.toBeNull();
    const uf2 = picoCompiled.artifacts!.uf2Bytes!;
    const parsedUf2 = parseUf2Image(uf2);
    expect(parsedUf2.baseAddress).toBe(MCU_TARGET_BINARY_META.rpi_pico.flashBase);
    expect(parsedUf2.familyId).toBe(MCU_TARGET_BINARY_META.rpi_pico.uf2FamilyId);
    const expectedFlash = picoCompiled.artifacts!.flashImage;
    expect(Array.from(parsedUf2.flashImage.subarray(0, expectedFlash.length))).toEqual(
      Array.from(expectedFlash)
    );

    const extUf2 = parseExternalFirmwareFile('pico.uf2', uf2, 'rpi_pico');
    expect(extUf2.format).toBe('uf2');

    // Compile ESP32 sketch -> verify ELF32 & binary auto-detection
    const compiled = compileFirmwareArtifacts(
      'void setup(){ pinMode(2, OUTPUT); }\nvoid loop(){ digitalWrite(2, HIGH); }',
      'esp32_devkit'
    );
    expect(compiled.artifacts).not.toBeNull();
    const extElf = parseExternalFirmwareFile('sketch.elf', compiled.artifacts!.elfBytes, 'esp32_devkit');
    expect(extElf.format).toBe('elf');
    expect(extElf.elfSummary?.machine).toBe(94);

    const extBin = parseExternalFirmwareFile('app.bin', new Uint8Array([0xe9, 0x04, 0x02, 0x20]), 'esp32_devkit');
    expect(extBin.format).toBe('bin');
    expect(extBin.baseAddress).toBe(MCU_TARGET_BINARY_META.esp32_devkit.flashBase);
  });

  it('identifies USB-UART bridge chips and completes STK500v1 + ESP SLIP bootloader handshakes', async () => {
    expect(identifyUsbSerialDevice({ usbVendorId: 0x10c4, usbProductId: 0xea60 }).chipName).toContain('CP2102');
    expect(identifyUsbSerialDevice({ usbVendorId: 0x1a86, usbProductId: 0x7523 }).chipName).toContain('CH340');

    // 1. Mocked STK500v1 Arduino Uno probe + flash
    const avrPort = createMockWebSerialPort((chunk, pushRx) => {
      const cmd = chunk[0];
      if (cmd === 0x30 || cmd === 0x50 || cmd === 0x55 || cmd === 0x64 || cmd === 0x51) {
        pushRx([0x14, 0x10]); // STK_INSYNC, STK_OK
      } else if (cmd === 0x75) {
        pushRx([0x14, 0x1e, 0x95, 0x0f, 0x10]); // ATmega328P signature
      }
    });

    const probeAvr = await probeHardwareBootloader(avrPort, MCU_TARGET_BINARY_META.mcu_arduino, 115200);
    expect(probeAvr.chipDescription).toBe('ATmega328P');
    expect(probeAvr.chipIdHex).toBe('0x1E950F');

    const stages: string[] = [];
    await flashBinaryImageOverWebSerial(
      avrPort,
      MCU_TARGET_BINARY_META.mcu_arduino,
      new Uint8Array([0x01, 0x02, 0x03, 0x04]),
      115200,
      (ev) => stages.push(ev.stage)
    );
    expect(stages).toContain('DONE');

    // 2. Mocked ESP32 SLIP probe handshake
    const espPort = createMockWebSerialPort((chunk, pushRx) => {
      const op = chunk[2];
      pushRx([0xc0, 0x01, op, 0x02, 0x00, 0x1c, 0x15, 0x00, 0x00, 0x00, 0x00, 0xc0]);
    }, { usbVendorId: 0x1a86, usbProductId: 0x7523 });

    const probeEsp = await probeHardwareBootloader(espPort, MCU_TARGET_BINARY_META.esp32_devkit, 115200);
    expect(probeEsp.bootloader).toContain('SLIP');
    expect(probeEsp.chipDescription).toContain('ESP32');
  });

  it('detects firmware architecture and flags MCU target mismatches before flashing', () => {
    // 1. Matching cases
    const avrHex = buildIntelHex(new Uint8Array([0x0c, 0x94, 0x34, 0x00]), 0x00000000);
    const parsedAvrHex = parseExternalFirmwareFile('uno_blink.hex', new TextEncoder().encode(avrHex), 'mcu_arduino');
    expect(parsedAvrHex.detectedArch).toBe('avr');
    expect(validateExternalFirmwareTarget(parsedAvrHex, 'mcu_arduino').compatible).toBe(true);

    const picoCompiled = compileFirmwareArtifacts(
      'void setup(){ pinMode(25, OUTPUT); }\nvoid loop(){ digitalWrite(25, HIGH); }',
      'rpi_pico'
    );
    const parsedPicoUf2 = parseExternalFirmwareFile('pico.uf2', picoCompiled.artifacts!.uf2Bytes!, 'rpi_pico');
    expect(parsedPicoUf2.detectedArch).toBe('arm-cortex-m');
    expect(validateExternalFirmwareTarget(parsedPicoUf2, 'rpi_pico').compatible).toBe(true);

    // ESP32 binary image header (0xE9 magic + 4 segments + entry 0x400d0020)
    const espBin = new Uint8Array([0xe9, 0x04, 0x02, 0x20, 0x20, 0x00, 0x0d, 0x40]);
    const parsedEspBin = parseExternalFirmwareFile('esp32_app.bin', espBin, 'esp32_devkit');
    expect(parsedEspBin.detectedArch).toBe('xtensa');
    expect(validateExternalFirmwareTarget(parsedEspBin, 'esp32_devkit').compatible).toBe(true);

    const stm32Compiled = compileFirmwareArtifacts(
      'void setup(){ pinMode(13, OUTPUT); }\nvoid loop(){ digitalWrite(13, HIGH); }',
      'stm32_nucleo'
    );
    const parsedStm32Elf = parseExternalFirmwareFile('nucleo.elf', stm32Compiled.artifacts!.elfBytes, 'stm32_nucleo');
    expect(parsedStm32Elf.detectedArch).toBe('arm-cortex-m');
    expect(validateExternalFirmwareTarget(parsedStm32Elf, 'stm32_nucleo').compatible).toBe(true);

    // 2. Cross-architecture mismatches
    const avrOnEsp32 = validateExternalFirmwareTarget(parsedAvrHex, 'esp32_devkit');
    expect(avrOnEsp32.compatible).toBe(false);
    expect(avrOnEsp32.detectedArch).toBe('avr');
    expect(avrOnEsp32.expectedArch).toBe('xtensa');
    expect(avrOnEsp32.recommendedBoardType).toBe('mcu_arduino');
    expect(avrOnEsp32.warning).toMatch(/mismatch/i);

    const stm32OnUno = validateExternalFirmwareTarget(parsedStm32Elf, 'mcu_arduino');
    expect(stm32OnUno.compatible).toBe(false);
    expect(stm32OnUno.detectedArch).toBe('arm-cortex-m');
    expect(stm32OnUno.recommendedBoardType).toBe('stm32_nucleo');

    const espBinOnUno = validateExternalFirmwareTarget(parsedEspBin, 'mcu_arduino');
    expect(espBinOnUno.compatible).toBe(false);
    expect(espBinOnUno.detectedArch).toBe('xtensa');

    // 3. Same-ARM-family UF2 familyId and HEX flash-base mismatches
    const picoUf2OnEsp32S3 = validateExternalFirmwareTarget(parsedPicoUf2, 'esp32_s3');
    expect(picoUf2OnEsp32S3.compatible).toBe(false);
    expect(picoUf2OnEsp32S3.recommendedBoardType).toBe('rpi_pico');

    const picoUf2OnStm32 = validateExternalFirmwareTarget(parsedPicoUf2, 'stm32_nucleo');
    expect(picoUf2OnStm32.compatible).toBe(false);

    const stm32Hex = buildIntelHex(new Uint8Array([0x00, 0x50, 0x00, 0x20, 0x01, 0x01, 0x00, 0x08]), 0x08000000);
    const parsedStm32Hex = parseExternalFirmwareFile('stm32.hex', new TextEncoder().encode(stm32Hex), 'rpi_pico');
    const stm32HexOnPico = validateExternalFirmwareTarget(parsedStm32Hex, 'rpi_pico');
    expect(stm32HexOnPico.compatible).toBe(false);
    expect(stm32HexOnPico.warning).toMatch(/flash layout mismatch/i);

    // Direct vector-table ARM detection on raw binary
    const rawCortexVec = new Uint8Array(8);
    const dv = new DataView(rawCortexVec.buffer);
    dv.setUint32(0, 0x20020000, true);
    dv.setUint32(4, 0x08000185, true);
    const armDet = detectFirmwareArchitecture('bin', rawCortexVec, 0x08000000);
    expect(armDet.detectedArch).toBe('arm-cortex-m');
    expect(armDet.recommendedBoardType).toBe('stm32_nucleo');

    // 4. Sketch C++ target compatibility validation
    const portableSketch = 'void setup(){ pinMode(2, OUTPUT); }\nvoid loop(){ digitalWrite(2, HIGH); }';
    const espSketchCompiled = compileFirmwareArtifacts(portableSketch, 'esp32_devkit');
    expect(
      validateSketchTargetCompatibility(portableSketch, espSketchCompiled.artifacts, 'esp32_devkit').compatible
    ).toBe(true);
    // Built ELF for ESP32 validated against Arduino Uno must fail ELF machine check
    expect(
      validateSketchTargetCompatibility(portableSketch, espSketchCompiled.artifacts, 'mcu_arduino').compatible
    ).toBe(false);

    const avrRegisterSketch = '#include <avr/io.h>\nvoid setup(){ DDRB |= 1; PORTB |= 1; }\nvoid loop(){}';
    const avrSketchOnEsp = validateSketchTargetCompatibility(avrRegisterSketch, null, 'esp32_devkit');
    expect(avrSketchOnEsp.compatible).toBe(false);
    expect(avrSketchOnEsp.recommendedBoardType).toBe('mcu_arduino');

    const espWifiSketch = '#include <WiFi.h>\nvoid setup(){ ledcSetup(0, 5000, 8); }\nvoid loop(){}';
    const espSketchOnUno = validateSketchTargetCompatibility(espWifiSketch, null, 'mcu_arduino');
    expect(espSketchOnUno.compatible).toBe(false);
    expect(espSketchOnUno.recommendedBoardType).toBe('esp32_devkit');
  });

  it('tracks firmware upload progress phases across Validating, Uploading, and Success', () => {
    expect(resolveUploadProgressPhase('IDLE', false, null)).toBe('Idle');
    expect(resolveUploadProgressPhase('READY', false, null)).toBe('Idle');
    expect(resolveUploadProgressPhase('VALIDATE', true, null)).toBe('Validating');
    expect(resolveUploadProgressPhase('OPEN', true, null)).toBe('Uploading');
    expect(resolveUploadProgressPhase('SYNC', true, null)).toBe('Uploading');
    expect(resolveUploadProgressPhase('PROGRAM', true, null)).toBe('Uploading');
    expect(resolveUploadProgressPhase('DONE', false, null)).toBe('Success');
    expect(resolveUploadProgressPhase('ARCH_MISMATCH', false, 'Target mismatch')).toBe('Error');

    const validatingHtml = renderToStaticMarkup(
      React.createElement(FirmwareUploadProgress, {
        targetName: 'ESP32 DevKit',
        targetChip: 'ESP32-D0WDQ6',
        stage: 'VALIDATE',
        progressPct: 12,
        active: true,
        error: null,
        logs: ['[VALIDATE] Checking firmware compatibility...'],
        artifactLabel: 'blink.bin · 512 B',
      })
    );
    expect(validatingHtml).toContain('data-upload-phase="Validating"');
    expect(validatingHtml).toContain('role="progressbar"');
    expect(validatingHtml).toContain('aria-valuenow="12"');
    expect(validatingHtml).toContain('data-step="Validating" data-state="active"');
    expect(validatingHtml).toContain('data-step="Uploading" data-state="pending"');

    const uploadingHtml = renderToStaticMarkup(
      React.createElement(FirmwareUploadProgress, {
        targetName: 'ESP32 DevKit',
        targetChip: 'ESP32-D0WDQ6',
        stage: 'PROGRAM',
        progressPct: 64,
        active: true,
        error: null,
        logs: ['[PROGRAM] ESP SLIP wrote block 2/4'],
        artifactLabel: 'blink.bin · 512 B',
      })
    );
    expect(uploadingHtml).toContain('data-upload-phase="Uploading"');
    expect(uploadingHtml).toContain('aria-valuenow="64"');
    expect(uploadingHtml).toContain('data-step="Validating" data-state="done"');
    expect(uploadingHtml).toContain('data-step="Uploading" data-state="active"');

    const successHtml = renderToStaticMarkup(
      React.createElement(FirmwareUploadProgress, {
        targetName: 'ESP32 DevKit',
        targetChip: 'ESP32-D0WDQ6',
        stage: 'DONE',
        progressPct: 100,
        active: false,
        error: null,
        logs: ['[DONE] Flashed 512 B cleanly.'],
        artifactLabel: 'blink.bin · 512 B',
      })
    );
    expect(successHtml).toContain('data-upload-phase="Success"');
    expect(successHtml).toContain('aria-valuenow="100"');
    expect(successHtml).toContain('data-step="Validating" data-state="done"');
    expect(successHtml).toContain('data-step="Uploading" data-state="done"');
    expect(successHtml).toContain('data-step="Success" data-state="done"');
    expect(successHtml).toContain('Uploaded to ESP32 DevKit');

    const errorHtml = renderToStaticMarkup(
      React.createElement(FirmwareUploadProgress, {
        targetName: 'ESP32 DevKit',
        targetChip: 'ESP32-D0WDQ6',
        stage: 'ARCH_MISMATCH',
        progressPct: 12,
        active: false,
        error: 'Architecture mismatch detected',
        logs: [],
      })
    );
    expect(errorHtml).toContain('data-upload-phase="Error"');
    expect(errorHtml).toContain('data-step="Validating" data-state="error"');
    expect(errorHtml).toContain('Architecture mismatch detected');
  });

  it('extracts target platform ID and app metadata automatically from binaries without manual board input', () => {
    // 1. Espressif ESP32-S3 .bin (24-byte extended header chip_id=0x0009 + esp_app_desc_t @ offset 32)
    const espS3Image = new Uint8Array(256);
    const dv = new DataView(espS3Image.buffer);
    espS3Image[0] = 0xe9; // ESP magic
    espS3Image[1] = 2;    // segments
    dv.setUint32(4, 0x42000020, true); // entry point
    dv.setUint16(12, 0x0009, true);    // chip_id = ESP32-S3
    espS3Image[23] = 0x01;             // hash_appended valid

    // esp_app_desc_t @ offset 32
    dv.setUint32(32, 0xabcd5432, true);
    new TextEncoder().encode('1.4.2').forEach((b, idx) => (espS3Image[32 + 16 + idx] = b));
    new TextEncoder().encode('hydraulic_valve_ctrl').forEach((b, idx) => (espS3Image[32 + 48 + idx] = b));
    new TextEncoder().encode('v5.2.1').forEach((b, idx) => (espS3Image[32 + 112 + idx] = b));

    // Notice NO manual boardType passed to parser
    const parsedS3 = parseExternalFirmwareFile('firmware.bin', espS3Image);
    expect(parsedS3.metadata.targetPlatformId).toBe('ESP_CHIP_ID:0x0009');
    expect(parsedS3.metadata.espChipId).toBe(0x0009);
    expect(parsedS3.metadata.appName).toBe('hydraulic_valve_ctrl');
    expect(parsedS3.metadata.appVersion).toBe('1.4.2');
    expect(parsedS3.metadata.idfOrSdkVersion).toBe('v5.2.1');
    expect(parsedS3.metadata.confidence).toBe('high');
    expect(parsedS3.baseAddress).toBe(0x00010000);

    // Automated validation passes on ESP32-S3 and flags ESP32 DevKit (same Xtensa arch, different platform ID)
    expect(validateExternalFirmwareTarget(parsedS3, 'esp32_s3').compatible).toBe(true);
    const s3OnDevkit = validateExternalFirmwareTarget(parsedS3, 'esp32_devkit');
    expect(s3OnDevkit.compatible).toBe(false);
    expect(s3OnDevkit.targetPlatformId).toBe('ESP_CHIP_ID:0x0009');
    expect(s3OnDevkit.recommendedBoardType).toBe('esp32_s3');

    // 2. Espressif ESP32-C3 (chip_id=0x0005, RISC-V) detected automatically without boardType
    const espC3Image = new Uint8Array(32);
    const dvC3 = new DataView(espC3Image.buffer);
    espC3Image[0] = 0xe9;
    espC3Image[1] = 1;
    dvC3.setUint32(4, 0x42000100, true);
    dvC3.setUint16(12, 0x0005, true);
    espC3Image[23] = 0x01;
    const parsedC3 = parseExternalFirmwareFile('c3.bin', espC3Image);
    expect(parsedC3.metadata.targetPlatformId).toBe('ESP_CHIP_ID:0x0005');
    expect(parsedC3.metadata.detectedArch).toBe('riscv');
    expect(validateExternalFirmwareTarget(parsedC3, 'esp32_devkit').compatible).toBe(false);

    // 3. Raw STM32 Cortex-M VTOR .bin parsed without manual boardType auto-resolves 0x08000000
    const stmBin = new Uint8Array(16);
    const dvStm = new DataView(stmBin.buffer);
    dvStm.setUint32(0, 0x20020000, true);
    dvStm.setUint32(4, 0x08000185, true);
    const parsedStmBin = parseExternalFirmwareFile('nucleo.bin', stmBin);
    expect(parsedStmBin.metadata.targetPlatformId).toBe('ARM_VTOR:STM32(0x08000000)');
    expect(parsedStmBin.baseAddress).toBe(0x08000000);
    expect(validateExternalFirmwareTarget(parsedStmBin, 'stm32_nucleo').compatible).toBe(true);
    expect(validateExternalFirmwareTarget(parsedStmBin, 'mcu_arduino').compatible).toBe(false);
  });

  it('filters and renders real-time MCU logs in HardwareSerialTerminal across connection, upload error, TX, and debug prints', () => {
    const sampleEntries: SerialTerminalEntry[] = [
      {
        id: 1,
        timestamp: '12:00:01',
        category: 'connection',
        source: 'USB',
        message: 'Serial Monitor connected (CP2102 @ 115200 baud).',
      },
      {
        id: 2,
        timestamp: '12:00:02',
        category: 'error',
        source: 'UPLOAD',
        message: 'Upload blocked: Target architecture mismatch (avr -> xtensa).',
      },
      {
        id: 3,
        timestamp: '12:00:03',
        category: 'runtime',
        source: 'UART_RX',
        message: 'P_SYS=125.4 bar VALVE_OPEN=1',
      },
      {
        id: 4,
        timestamp: '12:00:04',
        category: 'tx',
        source: 'UART_TX',
        message: '> STATUS',
      },
    ];

    expect(filterSerialEntries(sampleEntries, 'all')).toHaveLength(4);
    expect(filterSerialEntries(sampleEntries, 'connection').map((e) => e.id)).toEqual([1]);
    expect(filterSerialEntries(sampleEntries, 'error').map((e) => e.id)).toEqual([2]);
    expect(filterSerialEntries(sampleEntries, 'runtime').map((e) => e.id)).toEqual([3, 4]);

    expect(getSerialCategoryMeta('connection').tag).toBe('CONN');
    expect(getSerialCategoryMeta('error').tag).toBe('ERR');
    expect(getSerialCategoryMeta('runtime').tag).toBe('DBG');
    expect(getSerialCategoryMeta('tx').tag).toBe('TX');

    const activeHtml = renderToStaticMarkup(
      React.createElement(HardwareSerialTerminal, {
        targetLabel: 'MCU1 (ESP32 DevKit)',
        usbConnected: true,
        usbPortLabel: 'CP2102',
        baudRate: 115200,
        simLinked: true,
        simRunning: true,
        entries: sampleEntries,
        txInput: 'PING',
        onTxInputChange: () => {},
        onSendTx: () => {},
        onClearLogs: () => {},
      })
    );

    expect(activeHtml).toContain('data-testid="hardware-serial-terminal"');
    expect(activeHtml).toContain('role="log"');
    expect(activeHtml).toContain('Serial Terminal');
    expect(activeHtml).toContain('USB 115200 · CP2102');
    expect(activeHtml).toContain('All (4)');
    expect(activeHtml).toContain('Debug (2)');
    expect(activeHtml).toContain('Conn (1)');
    expect(activeHtml).toContain('Errors (1)');
    expect(activeHtml).toContain('data-log-category="connection"');
    expect(activeHtml).toContain('data-log-category="error"');
    expect(activeHtml).toContain('data-log-category="runtime"');
    expect(activeHtml).toContain('data-log-category="tx"');
    expect(activeHtml).toContain('P_SYS=125.4 bar VALVE_OPEN=1');
    expect(activeHtml).toContain('Target architecture mismatch');

    const emptyHtml = renderToStaticMarkup(
      React.createElement(HardwareSerialTerminal, {
        targetLabel: 'Arduino Uno R3',
        usbConnected: false,
        usbPortLabel: null,
        baudRate: 115200,
        simLinked: false,
        simRunning: false,
        entries: [],
        txInput: '',
        onTxInputChange: () => {},
        onSendTx: () => {},
        onClearLogs: () => {},
      })
    );
    expect(emptyHtml).toContain('115200 baud · Idle');
    expect(emptyHtml).toContain('Waiting for connection events');

    // Dedicated Hard Reset button and active reset event log rendering
    const withHardResetHtml = renderToStaticMarkup(
      React.createElement(HardwareSerialTerminal, {
        targetLabel: 'MCU1 (ESP32 DevKit)',
        usbConnected: false,
        usbPortLabel: null,
        baudRate: 115200,
        simLinked: true,
        simRunning: true,
        entries: [
          {
            id: 10,
            timestamp: '12:01:00',
            category: 'connection',
            source: 'RESET',
            message: 'Simulated physical reset complete (EN/RST released HIGH, 90ms pulse).',
          },
        ],
        txInput: '',
        onTxInputChange: () => {},
        onSendTx: () => {},
        onClearLogs: () => {},
        onHardReset: () => {},
        resetting: false,
      })
    );
    expect(withHardResetHtml).toContain('data-testid="serial-terminal-hard-reset"');
    expect(withHardResetHtml).toContain('Hard Reset');
    expect(withHardResetHtml).toContain('[RESET]');
    expect(withHardResetHtml).toContain('EN/RST released HIGH, 90ms pulse');

    const resettingHtml = renderToStaticMarkup(
      React.createElement(HardwareSerialTerminal, {
        targetLabel: 'MCU1 (ESP32 DevKit)',
        usbConnected: true,
        usbPortLabel: 'CP2102',
        baudRate: 115200,
        simLinked: true,
        simRunning: true,
        entries: [],
        txInput: '',
        onTxInputChange: () => {},
        onSendTx: () => {},
        onClearLogs: () => {},
        onHardReset: () => {},
        resetting: true,
      })
    );
    expect(resettingHtml).toContain('Resetting...');

    // Verify MCU coordinator + simulation engine hardReset reset execution state and log reset event
    const coord = new McuCycleCoordinator();
    coord.syncBoard({
      id: 'mcu_rst',
      boardType: 'esp32_devkit',
      firmware: 'int x = 1;\nvoid setup(){ Serial.println("BOOT"); }\nvoid loop(){ Serial.println("TICK"); }',
      revision: 1,
      patchMode: 'reboot',
      autoPower: true,
    });
    coord.stepAll({ mcu_rst: { inputVoltages: {}, powered: true } }, 0.05, 50);
    const resetSnap = coord.hardResetBoard('mcu_rst', 50);
    expect(resetSnap).not.toBeNull();
    expect(resetSnap!.phase).toBe('RESET');
    expect(resetSnap!.setupDone).toBe(false);
    expect(resetSnap!.pc).toBe(0);
    expect(resetSnap!.consoleLines.some((l) => l.includes('[HARD RESET]'))).toBe(true);

    const simEngine = new FluidSimEngine();
    const simMcu = makeComp('mcu_sim_rst', 'esp32_devkit', {
      mode: 'firmware',
      auto_power: true,
      uploaded_firmware: 'void setup(){ Serial.println("HI"); }\nvoid loop(){}',
    });
    simEngine.step([simMcu], []);
    simEngine.hardResetMcu('mcu_sim_rst');
    const afterSimReset = simEngine.syncExternalMcu([simMcu], [], {});
    expect(
      afterSimReset.componentStates.mcu_sim_rst.mcuConsole?.some((l) => l.includes('[HARD RESET]'))
    ).toBe(true);
  });

  it('builds and renders the color-coded Pin Mapping table for active GPIO HIGH/LOW/IDLE states', () => {
    const espSpec = MCU_BOARD_SPECS.esp32_devkit;
    const simState: ComponentSimState = {
      portPressures: {},
      energized: true,
      portVoltages: {
        GPIO2: 3.3,
        GPIO12: 3.25,
        GPIO4: 0.02,
      },
      plcOutputs: {
        GPIO18: true,
        GPIO19: false,
      },
      mcuAnalogOutputs: {
        GPIO21: 50,
      },
      mcuMemory: {
        prevInputs: {},
        toggleStates: {},
        blinkAcc: 0,
        pinModes: {
          GPIO2: 'OUTPUT',
          GPIO4: 'INPUT_PULLUP',
          GPIO12: 'OUTPUT',
        },
      },
    };

    const rows = buildMcuPinMappingRows(espSpec, simState);
    expect(rows.length).toBe(espSpec.gpioPins.length);

    const gpio2 = rows.find((r) => r.label === 'GPIO2');
    const gpio4 = rows.find((r) => r.label === 'GPIO4');
    const gpio18 = rows.find((r) => r.label === 'GPIO18');
    const gpio19 = rows.find((r) => r.label === 'GPIO19');
    const gpio21 = rows.find((r) => r.label === 'GPIO21');

    expect(gpio2?.state).toBe('HIGH');
    expect(gpio2?.mode).toBe('OUTPUT');
    expect(gpio4?.state).toBe('LOW');
    expect(gpio4?.mode).toBe('INPUT_PULLUP');
    expect(gpio18?.state).toBe('HIGH');
    expect(gpio19?.state).toBe('LOW');
    expect(gpio21?.pwmPct).toBe(50);

    const html = renderToStaticMarkup(
      React.createElement(HardwarePinMappingTable, {
        targetLabel: 'MCU1 (ESP32 DevKit)',
        spec: espSpec,
        simState,
        simLinked: true,
      })
    );

    expect(html).toContain('data-testid="hardware-pin-mapping"');
    expect(html).toContain('data-testid="hardware-pin-mapping-table"');
    expect(html).toContain('Pin Mapping');
    expect(html).toContain('HIGH 3');
    expect(html).toContain('LOW 3');
    expect(html).toContain('data-pin-label="GPIO2" data-pin-state="HIGH"');
    expect(html).toContain('data-pin-label="GPIO4" data-pin-state="LOW"');
    expect(html).toContain('bg-emerald-500/10');
    expect(html).toContain('bg-sky-950/25');
    expect(html).toContain('3.30V');
    expect(html).toContain('0.02V');
  });

  it('decodes I2C and SPI packets from digital connection waveforms and renders BusProtocolMonitor', () => {
    const espSpec = MCU_BOARD_SPECS.esp32_devkit;
    const mcuComp = makeComp('mcu1', 'esp32_devkit');
    const oledComp = makeComp('oled1', 'led_indicator');
    const conns: CircuitConnection[] = [
      makeWire('w_sda', 'mcu1', 'GPIO21', 'oled1', 'IN'),
      makeWire('w_scl', 'mcu1', 'GPIO22', 'oled1', 'GND'),
      makeWire('w_sck', 'mcu1', 'GPIO18', 'oled1', 'A'),
      makeWire('w_mosi', 'mcu1', 'GPIO23', 'oled1', 'K'),
    ];

    const topology = discoverMcuBusTopology(mcuComp, espSpec, [mcuComp, oledComp], conns);
    expect(topology.i2c.sda?.pinLabel).toBe('GPIO21');
    expect(topology.i2c.scl?.pinLabel).toBe('GPIO22');
    expect(topology.i2c.wiredCount).toBe(2);
    expect(topology.spi.sck?.pinLabel).toBe('GPIO18');
    expect(topology.spi.mosi?.pinLabel).toBe('GPIO23');
    expect(topology.spi.wiredCount).toBe(2);

    const decoder = createBusDecoderState();

    // 1. Decode clocked I2C START -> 7-bit address 0x3C (W) + ACK -> [0x00, 0xAF] -> STOP
    const i2cSamples = generateI2cWaveformSamples(0x3c, false, [0x00, 0xaf], true);
    const i2cPackets = decodeWaveformBurst(decoder, i2cSamples, topology, 1.25, false);
    expect(i2cPackets).toHaveLength(1);
    expect(i2cPackets[0].protocol).toBe('I2C');
    expect(i2cPackets[0].addressHex).toBe('0x3C');
    expect(i2cPackets[0].direction).toBe('WRITE');
    expect(i2cPackets[0].ackStatus).toBe('ACK');
    expect(i2cPackets[0].dataBytes).toEqual([0x00, 0xaf]);
    expect(i2cPackets[0].hexSummary).toBe('0x00 0xAF');

    // 2. Decode clocked SPI Mode-0 transaction (MOSI: 0x9F 0x41, MISO: 0xEF 0x4F)
    const spiSamples = generateSpiWaveformSamples([0x9f, 0x41], [0xef, 0x4f]);
    const spiPackets = decodeWaveformBurst(decoder, spiSamples, topology, 1.5, false);
    expect(spiPackets).toHaveLength(1);
    expect(spiPackets[0].protocol).toBe('SPI');
    expect(spiPackets[0].direction).toBe('FULL_DUPLEX');
    expect(spiPackets[0].dataBytes).toEqual([0x9f, 0x41]);
    expect(spiPackets[0].misoBytes).toEqual([0xef, 0x4f]);
    expect(spiPackets[0].hexSummary).toContain('MOSI: 0x9F 0x41');
    expect(spiPackets[0].hexSummary).toContain('MISO: 0xEF 0x4F');

    const allPackets = [...i2cPackets, ...spiPackets];
    expect(filterBusPackets(allPackets, 'all')).toHaveLength(2);
    expect(filterBusPackets(allPackets, 'I2C')).toHaveLength(1);
    expect(filterBusPackets(allPackets, 'SPI')).toHaveLength(1);

    const liveLevels = sampleBusLinesFromSnapshot(
      topology,
      espSpec,
      {
        time: 1.5,
        componentStates: {},
        connectionStates: {
          w_sda: { pressureBar: 0, energized: true, flowing: false, voltage: 3.3, domain: 'digital' },
          w_scl: { pressureBar: 0, energized: false, flowing: false, voltage: 0.0, domain: 'digital' },
        },
      },
      undefined
    );
    expect(liveLevels.sda).toBe(true);
    expect(liveLevels.scl).toBe(false);

    const html = renderToStaticMarkup(
      React.createElement(BusProtocolMonitor, {
        targetLabel: 'MCU1 (ESP32 DevKit)',
        topology,
        liveLevels,
        packets: allPackets,
        onInjectSamplePacket: () => {},
        onClearPackets: () => {},
      })
    );
    expect(html).toContain('data-testid="bus-protocol-monitor"');
    expect(html).toContain('data-testid="bus-protocol-monitor-table"');
    expect(html).toContain('Bus Protocol Monitor');
    expect(html).toContain('I2C 2/2 · SPI 2/4');
    expect(html).toContain('data-bus-protocol="I2C"');
    expect(html).toContain('data-bus-protocol="SPI"');
    expect(html).toContain('0x3C');
    expect(html).toContain('0x00 0xAF');
    expect(html).toContain('MOSI: 0x9F 0x41');
  });

  it('renders HardwareLabView with Arduino-IDE-style toolbar, flat sketch tabs, and collapsible bottom drawer', () => {
    const html = renderToStaticMarkup(
      React.createElement(HardwareLabView, {
        components: [],
        connections: [],
        simSnapshot: null,
        simRunning: false,
        selectedMcuId: null,
        hardwareRealism: createDefaultHardwareRealismConfig(),
        onSelectMcuId: () => {},
        onUpdateComponentProperties: () => {},
        onUploadMcuFirmware: () => {},
        onClearMcuSerial: () => {},
        onUpdateHardwareRealism: () => {},
        onOpenSimCanvas: () => {},
      })
    );

    expect(html).toContain('data-testid="hardware-lab-view"');
    expect(html).toContain('aria-label="Verify Sketch"');
    expect(html).toContain('aria-label="Upload to USB Board"');
    expect(html).toContain('aria-label="Select Hardware Target MCU"');
    expect(html).toContain('aria-label="Paired USB Serial Port"');
    expect(html).toContain('pins.h');
    expect(html).toContain('Flash Binary');
    expect(html).toContain('data-testid="hardware-tab-serial-monitor"');
    expect(html).toContain('data-testid="hardware-bottom-drawer"');
    expect(html).toContain('Serial Monitor');
    expect(html).toContain('Realism');
  });

  it('renders dedicated SimSerialMonitorPanel with real-time MCU simulation output, timestamps, watch vars, and filters', async () => {
    const { SimSerialMonitorPanel, filterSimSerialEntries } = await import(
      '../components/SimSerialMonitorPanel'
    );

    const mcu = makeComp('mcu_serial_1', 'esp32_devkit');
    const entries = [
      { seq: 1, simTimeSec: 0.05, wallTime: '12:00:01', text: 'Booting ESP32 controller...' },
      { seq: 2, simTimeSec: 0.25, wallTime: '12:00:01', text: 'ADC=512 PWM=180' },
      { seq: 3, simTimeSec: 0.5, wallTime: '12:00:02', text: '[FAULT] Overcurrent detected on M1' },
    ];

    expect(filterSimSerialEntries(entries, 'pwm', 'all')).toHaveLength(1);
    expect(filterSimSerialEntries(entries, '', 'errors').map((e) => e.seq)).toEqual([3]);
    expect(filterSimSerialEntries(entries, '', 'numeric').map((e) => e.seq)).toEqual([1, 2, 3]);

    const html = renderToStaticMarkup(
      React.createElement(SimSerialMonitorPanel, {
        linkedMcu: mcu,
        mcuComponents: [mcu],
        boardModelName: 'ESP32 DevKit v1',
        simState: {
          portPressures: {},
          mcuConsole: entries.map((e) => e.text),
          mcuMemory: {
            prevInputs: {},
            toggleStates: {},
            blinkAcc: 0,
            serialBaud: 115200,
            serialBuffer: 'TEMP=',
            cycleCount: 1420,
            phase: 'RUN',
            vars: { duty: 180, armed: true },
          },
        },
        simRunning: true,
        simTimeSec: 0.5,
        entries,
        configuredBaud: 9600,
        onSelectMcuId: () => {},
        onClearSerial: () => {},
        onHardResetMcu: () => {},
      })
    );

    expect(html).toContain('data-testid="sim-serial-monitor-panel"');
    expect(html).toContain('STREAMING · 115200 baud');
    expect(html).toContain('[+0.250s]');
    expect(html).toContain('ADC=512 PWM=180');
    expect(html).toContain('TEMP=');
    expect(html).toContain('data-testid="sim-serial-watch-vars"');
    expect(html).toContain('duty');
  });

  it('supports real USB hardware Web Serial RX lines, partial prompts, CRLF TX, DTR/RTS reset, and UI monitor rendering', async () => {
    const {
      formatSerialLineEnding,
      openPhysicalSerialMonitor,
    } = await import('../core/mcu/webSerialFlasher');
    const { SimSerialMonitorPanel, resolveEffectiveSerialSource } = await import(
      '../components/SimSerialMonitorPanel'
    );

    expect(formatSerialLineEnding('AT', 'lf')).toBe('AT\n');
    expect(formatSerialLineEnding('AT', 'crlf')).toBe('AT\r\n');
    expect(formatSerialLineEnding('AT', 'cr')).toBe('AT\r');
    expect(formatSerialLineEnding('AT', 'none')).toBe('AT');
    expect(resolveEffectiveSerialSource('auto', true, 0, true)).toBe('usb');
    expect(resolveEffectiveSerialSource('auto', false, 0, true)).toBe('sim');
    expect(resolveEffectiveSerialSource('auto', false, 2, false)).toBe('usb');

    // Simulate real USB-UART hardware byte chunks including partial prompt + unexpected unplug
    const chunks = [
      new TextEncoder().encode('ESP32 Boot v1.0\r\nReady> '),
      new TextEncoder().encode('OK\nTAIL'),
    ];
    let streamController: ReadableStreamDefaultController<Uint8Array> | null = null;
    const writtenChunks: Uint8Array[] = [];
    const signalHistory: Array<Record<string, boolean>> = [];

    const mockPort: WebSerialPortLike = {
      readable: new ReadableStream<Uint8Array>({
        start(controller) {
          streamController = controller;
          controller.enqueue(chunks[0]);
        },
      }),
      writable: new WritableStream<Uint8Array>({
        write(chunk) {
          writtenChunks.push(chunk);
        },
      }),
      async open() {},
      async close() {},
      async setSignals(sig) {
        signalHistory.push(sig as Record<string, boolean>);
      },
      getInfo() {
        return { usbVendorId: 0x10c4, usbProductId: 0xea60 };
      },
    };

    const receivedLines: string[] = [];
    const partials: string[] = [];
    let disconnectedReason: string | undefined;

    const handle = await openPhysicalSerialMonitor(
      mockPort,
      115200,
      (line) => receivedLines.push(line),
      () => {},
      {
        onPartialLine: (p) => partials.push(p),
        onDisconnect: (reason) => {
          disconnectedReason = reason;
        },
      }
    );

    await new Promise((r) => setTimeout(r, 20));
    await handle.sendLine('AT+GMR', 'crlf');
    await handle.sendResetPulse('run');
    streamController!.enqueue(chunks[1]);
    streamController!.close();

    // Allow stream pump to flush trailing bytes and emit disconnect
    await new Promise((r) => setTimeout(r, 30));

    expect(receivedLines).toEqual(['ESP32 Boot v1.0', 'Ready> OK', 'TAIL']);
    expect(partials).toContain('Ready> ');
    expect(disconnectedReason).toBe('USB serial stream ended');
    expect(new TextDecoder().decode(writtenChunks[0])).toBe('AT+GMR\r\n');
    expect(signalHistory.some((s) => s.requestToSend === true)).toBe(true);

    const usbHtml = renderToStaticMarkup(
      React.createElement(SimSerialMonitorPanel, {
        linkedMcu: null,
        mcuComponents: [],
        boardModelName: 'ESP32 DevKit v1',
        simState: undefined,
        simRunning: false,
        simTimeSec: 0,
        entries: [],
        configuredBaud: 115200,
        onSelectMcuId: () => {},
        onClearSerial: () => {},
        usbConnected: true,
        usbPortLabel: 'CP2102 / CP2104 UART Bridge (VID:10C4 PID:EA60)',
        usbEntries: [
          { seq: 1, simTimeSec: 0, wallTime: '15:10:01', text: 'ESP32 Boot v1.0', source: 'usb' },
          { seq: 2, simTimeSec: 0, wallTime: '15:10:02', text: '> AT+GMR', source: 'tx' },
        ],
        usbPartialBuffer: 'CMD>',
        webSerialAvailable: true,
        authorizedPorts: [mockPort],
        selectedPortIdx: 0,
        onSelectPortIdx: () => {},
        onPairUsbPort: () => {},
        onToggleUsbMonitor: () => {},
        onChangeBaudRate: () => {},
        onResetHardware: () => {},
        onSendUsbTx: () => {},
        onClearUsbSerial: () => {},
      })
    );

    expect(usbHtml).toContain('USB LIVE · 115200 baud');
    expect(usbHtml).toContain('CP2102 / CP2104 UART Bridge');
    expect(usbHtml).toContain('ESP32 Boot v1.0');
    expect(usbHtml).toContain('&gt; AT+GMR');
    expect(usbHtml).toContain('CMD&gt;');
    expect(usbHtml).toContain('data-testid="sim-serial-usb-bar"');
    expect(usbHtml).toContain('data-testid="sim-serial-usb-toggle"');
    expect(usbHtml).toContain('Disconnect USB');
    expect(usbHtml).toContain('Reset Board');
    expect(usbHtml).toContain('data-testid="sim-serial-tx-form"');
    expect(usbHtml).toContain('CR+NL (\\r\\n)');
  });

  it('exports captured serial monitor logs to RFC-4180 .csv and timestamped .txt/.log files', async () => {
    const {
      SimSerialMonitorPanel,
      buildSerialExportContent,
      buildSerialExportFilename,
    } = await import('../components/SimSerialMonitorPanel');

    expect(buildSerialExportFilename('ESP32 DevKit v1', 'usb', 'csv')).toBe(
      'esp32_devkit_v1_usb_serial.csv'
    );
    expect(buildSerialExportFilename('MCU-1', 'sim', 'txt')).toBe(
      'mcu_1_sim_serial.txt'
    );
    expect(buildSerialExportFilename('   ', 'sim', 'log')).toBe(
      'mcu_sim_serial.log'
    );

    const mixedEntries = [
      { seq: 1, simTimeSec: 0.125, wallTime: '15:20:01', text: 'TEMP=24.5, NOTE="OK"', source: 'usb' as const },
      { seq: 2, simTimeSec: 0.5, wallTime: '15:20:02', text: '> AT+GMR', source: 'tx' as const },
    ];

    const csv = buildSerialExportContent(mixedEntries, 'csv', {
      targetName: 'ESP32 DevKit v1',
      mode: 'usb',
      baudRate: 115200,
    });
    expect(csv.mimeType).toBe('text/csv;charset=utf-8');
    expect(csv.content).toBe(
      [
        'seq,source,sim_time_s,wall_time,message',
        '1,USB,0.125,15:20:01,"TEMP=24.5, NOTE=""OK"""',
        '2,TX,0.500,15:20:02,> AT+GMR',
        '',
      ].join('\n')
    );

    const simTxt = buildSerialExportContent(
      [{ seq: 4, simTimeSec: 1.25, wallTime: '15:21:00', text: 'VALVE_OPEN', source: 'sim' as const }],
      'txt',
      { targetName: 'PLC-MCU', mode: 'sim', baudRate: 9600 }
    );
    expect(simTxt.mimeType).toBe('text/plain;charset=utf-8');
    expect(simTxt.content).toContain('# FluidSim Studio — Simulation Serial Monitor (PLC-MCU @ 9600 baud)');
    expect(simTxt.content).toContain('[+1.250s] [15:21:00] [SIM] VALVE_OPEN');

    const usbTxt = buildSerialExportContent(mixedEntries, 'txt', {
      targetName: 'ESP32 DevKit v1',
      mode: 'usb',
      baudRate: 115200,
    });
    expect(usbTxt.content).toContain('# FluidSim Studio — USB Hardware Serial Monitor (ESP32 DevKit v1 @ 115200 baud)');
    expect(usbTxt.content).toContain('[15:20:01] [USB] TEMP=24.5, NOTE="OK"');
    expect(usbTxt.content).toContain('[15:20:02] [TX] > AT+GMR');

    const html = renderToStaticMarkup(
      React.createElement(SimSerialMonitorPanel, {
        linkedMcu: makeComp('mcu_exp', 'esp32_devkit'),
        mcuComponents: [makeComp('mcu_exp', 'esp32_devkit')],
        boardModelName: 'ESP32 DevKit v1',
        simState: undefined,
        simRunning: false,
        simTimeSec: 1.25,
        entries: [{ seq: 4, simTimeSec: 1.25, wallTime: '15:21:00', text: 'VALVE_OPEN', source: 'sim' }],
        configuredBaud: 115200,
        onSelectMcuId: () => {},
        onClearSerial: () => {},
      })
    );

    expect(html).toContain('data-testid="serial-export-csv"');
    expect(html).toContain('data-testid="serial-export-txt"');
    expect(html).toContain('data-testid="serial-export-log"');
  });

  it('supports Serial Monitor Breakpoint matching, partial-buffer pause detection, and hit banner UI', async () => {
    const {
      matchSerialBreakpointText,
      scanSerialStreamForBreakpoint,
      validateBreakpointPattern,
    } = await import('../engine/serialBreakpoint');
    const { SimSerialMonitorPanel } = await import('../components/SimSerialMonitorPanel');

    expect(validateBreakpointPattern('FAULT', false).valid).toBe(true);
    expect(validateBreakpointPattern('P>\\d{3}', true).valid).toBe(true);
    expect(validateBreakpointPattern('[unclosed', true).valid).toBe(false);

    const exactCfg = { enabled: true, pattern: 'FAULT', matchCase: true, useRegex: false };
    expect(matchSerialBreakpointText('status=fault', exactCfg)).toBeNull();
    expect(matchSerialBreakpointText('[01] FAULT: P_HIGH', exactCfg)).toBe('FAULT');

    const ciCfg = { ...exactCfg, matchCase: false };
    expect(matchSerialBreakpointText('status=fault', ciCfg)).toBe('fault');

    const rxCfg = { enabled: true, pattern: 'P=\\d{3}\\sbar', matchCase: true, useRegex: true };
    expect(matchSerialBreakpointText('Telemetry P=245 bar OK', rxCfg)).toBe('P=245 bar');

    // Incremental stream scan ignores lines <= afterSeq
    const s1 = scanSerialStreamForBreakpoint({
      entries: [
        { seq: 1, simTimeSec: 0.1, wallTime: '10:00:00', text: 'OLD FAULT', source: 'sim' },
        { seq: 2, simTimeSec: 0.2, wallTime: '10:00:01', text: 'OK RUNNING', source: 'sim' },
      ],
      partialBuffer: '',
      config: exactCfg,
      afterSeq: 1,
      lastMatchedPartial: null,
      defaultSource: 'sim',
      simTimeSec: 0.2,
    });
    expect(s1.hit).toBeNull();
    expect(s1.nextAfterSeq).toBe(2);

    // Partial Serial.print("FAULT") triggers immediately without waiting for newline
    const s2 = scanSerialStreamForBreakpoint({
      entries: [
        { seq: 1, simTimeSec: 0.1, wallTime: '10:00:00', text: 'OLD FAULT', source: 'sim' },
        { seq: 2, simTimeSec: 0.2, wallTime: '10:00:01', text: 'OK RUNNING', source: 'sim' },
      ],
      partialBuffer: 'WARN: FAULT',
      config: exactCfg,
      afterSeq: s1.nextAfterSeq,
      lastMatchedPartial: s1.nextMatchedPartial,
      defaultSource: 'sim',
      simTimeSec: 0.35,
      mcuId: 'mcu_bp',
      mcuName: 'MCU-BP',
    });
    expect(s2.hit?.matchedFragment).toBe('FAULT');
    expect(s2.hit?.matchedLine).toBe('WARN: FAULT');
    expect(s2.nextMatchedPartial).toBe('WARN: FAULT');

    // Flushing that exact partial buffer to a finalized line does not double-trigger
    const s3 = scanSerialStreamForBreakpoint({
      entries: [
        { seq: 1, simTimeSec: 0.1, wallTime: '10:00:00', text: 'OLD FAULT', source: 'sim' },
        { seq: 2, simTimeSec: 0.2, wallTime: '10:00:01', text: 'OK RUNNING', source: 'sim' },
        { seq: 3, simTimeSec: 0.4, wallTime: '10:00:02', text: 'WARN: FAULT LATCHED', source: 'sim' },
      ],
      partialBuffer: '',
      config: exactCfg,
      afterSeq: s2.nextAfterSeq,
      lastMatchedPartial: s2.nextMatchedPartial,
      defaultSource: 'sim',
      simTimeSec: 0.4,
    });
    expect(s3.hit).toBeNull();
    expect(s3.nextMatchedPartial).toBeNull();

    // Subsequent matching line DOES trigger cleanly
    const s4 = scanSerialStreamForBreakpoint({
      entries: [
        { seq: 3, simTimeSec: 0.4, wallTime: '10:00:02', text: 'WARN: FAULT LATCHED', source: 'sim' },
        { seq: 4, simTimeSec: 0.8, wallTime: '10:00:03', text: 'SECOND FAULT', source: 'sim' },
      ],
      partialBuffer: '',
      config: exactCfg,
      afterSeq: s3.nextAfterSeq,
      lastMatchedPartial: s3.nextMatchedPartial,
      defaultSource: 'sim',
      simTimeSec: 0.8,
    });
    expect(s4.hit?.seq).toBe(4);
    expect(s4.hit?.matchedLine).toBe('SECOND FAULT');

    // Verify Breakpoint bar, hit banner, Resume button, and BP badge render in SimSerialMonitorPanel
    const bpHtml = renderToStaticMarkup(
      React.createElement(SimSerialMonitorPanel, {
        linkedMcu: makeComp('mcu_bp', 'esp32_devkit'),
        mcuComponents: [makeComp('mcu_bp', 'esp32_devkit')],
        boardModelName: 'ESP32 DevKit v1',
        simState: undefined,
        simRunning: false,
        simTimeSec: 0.8,
        entries: [
          { seq: 3, simTimeSec: 0.4, wallTime: '10:00:02', text: 'OK', source: 'sim' },
          { seq: 4, simTimeSec: 0.8, wallTime: '10:00:03', text: 'SECOND FAULT', source: 'sim' },
        ],
        configuredBaud: 115200,
        onSelectMcuId: () => {},
        onClearSerial: () => {},
        onResumeSimulation: () => {},
        breakpointConfig: exactCfg,
        breakpointHit: s4.hit,
      })
    );

    expect(bpHtml).toContain('data-testid="serial-breakpoint-bar"');
    expect(bpHtml).toContain('data-testid="serial-breakpoint-input"');
    expect(bpHtml).toContain('data-testid="serial-breakpoint-case"');
    expect(bpHtml).toContain('data-testid="serial-breakpoint-regex"');
    expect(bpHtml).toContain('data-testid="serial-breakpoint-toggle"');
    expect(bpHtml).toContain('data-testid="serial-breakpoint-hit-banner"');
    expect(bpHtml).toContain('data-testid="serial-breakpoint-resume"');
    expect(bpHtml).toContain('Paused on');
    expect(bpHtml).toContain('SECOND FAULT');
  });
});


