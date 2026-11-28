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
  parseExternalFirmwareFile,
  parseIntelHex,
  parseUf2Image,
} from '../engine/firmwareArtifacts';
import {
  WebSerialPortLike,
  flashBinaryImageOverWebSerial,
  identifyUsbSerialDevice,
  probeHardwareBootloader,
} from '../core/mcu/webSerialFlasher';
import { FluidSimEngine } from '../engine/simulation';
import { evaluateIndustrialSensor } from '../engine/electricalSolver';
import { CircuitComponent, CircuitConnection, ComponentSimState } from '../types/circuit';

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
});
