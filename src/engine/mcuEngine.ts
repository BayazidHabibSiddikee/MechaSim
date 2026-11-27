import {
  CompiledMcuProgram,
  MCU_SKETCH_PRESETS,
  McuFirmwareDiagnostic,
  McuPinModeSetting,
  compileMcuFirmware,
} from './mcuFirmwareCompiler';
import {
  CpuStatusFlags,
  MCU_CPU_MEMORY_SPEC,
  McuCyclePhase,
  McuCycleVmState,
  McuDisasmLine,
  McuPatchMode,
  buildProgramDisassembly,
  createDefaultCpuStatusFlags,
  createEmptyRegisterBank,
  executeMcuCycleSlice,
} from './mcuCycleSimulator';

export type McuBoardType =
  | 'esp32_devkit'
  | 'esp32_s3'
  | 'esp8266_nodemcu'
  | 'stm32_nucleo'
  | 'stm32_bluepill'
  | 'mcu_arduino'
  | 'arduino_nano'
  | 'arduino_mega'
  | 'atmega8'
  | 'atmega32'
  | 'rpi_pico';

export type McuOperatingMode =
  | 'follow'
  | 'latch'
  | 'toggle'
  | 'timer'
  | 'blink'
  | 'script'
  | 'firmware';

export interface McuBoardSpec {
  type: McuBoardType;
  modelName: string;
  architecture: string;
  clockMhz: number;
  logicVoltage: 3.3 | 5;
  logicHighThresholdV: number;
  powerPins: readonly string[];
  inputPins: readonly string[];
  outputPins: readonly string[];
  ledPin: string;
  pcbHex: string;
  accentHex: string;
  defaultProgram: string;
  defaultFirmware: string;
}

export interface McuRuntimeMemory {
  inputs: Record<string, boolean>;
  outputs: Record<string, boolean>;
  timers: Record<string, { acc: number; done: boolean; preset: number }>;
  prevInputs: Record<string, boolean>;
  toggleStates: Record<string, boolean>;
  blinkAcc: number;
  scanCount: number;
  analogOutputs?: Record<string, number>;
  pinModes?: Record<string, McuPinModeSetting>;
  vars?: Record<string, number | boolean | string>;
  pc?: number;
  pcAddress?: number;
  sp?: number;
  sramEnd?: number;
  registerWidthBits?: 8 | 32;
  registers?: number[];
  statusFlags?: CpuStatusFlags;
  changedRegisters?: number[];
  eepromWrites?: Record<number, number>;
  changedEepromAddrs?: number[];
  setupDone?: boolean;
  waitUntilMs?: number;
  waitRemainingMs?: number;
  booted?: boolean;
  revision?: number;
  serialBaud?: number;
  serialBuffer?: string;
  consoleLines?: string[];
  firmwareErrors?: McuFirmwareDiagnostic[];
  cycleCount?: number;
  instructionCount?: number;
  lastStepCycles?: number;
  cyclesPerSec?: number;
  phase?: McuCyclePhase;
  segment?: 'SETUP' | 'LOOP';
  lastInstrText?: string;
  halted?: boolean;
  patchMode?: McuPatchMode;
  disassembly?: McuDisasmLine[];
}

export const MCU_BOARD_SPECS: Record<McuBoardType, McuBoardSpec> = {
  esp32_devkit: {
    type: 'esp32_devkit',
    modelName: 'ESP32-WROOM-32 DevKit',
    architecture: 'Xtensa LX6 Dual-Core',
    clockMhz: 240,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    powerPins: ['3V3', '5V', 'GND'],
    inputPins: ['GPIO4', 'GPIO5', 'GPIO13', 'GPIO14'],
    outputPins: ['GPIO12', 'GPIO18', 'GPIO19', 'GPIO21', 'GPIO2'],
    ledPin: 'GPIO2',
    pcbHex: '#1E293B',
    accentHex: '#38BDF8',
    defaultProgram:
      'GPIO12 = GPIO4\nGPIO18 = GPIO5\nGPIO19 = GPIO13 AND NOT GPIO14\nGPIO21 = TON(GPIO4, 1.5)\nGPIO2 = GPIO4 OR GPIO5 OR GPIO13',
    defaultFirmware: MCU_SKETCH_PRESETS.esp32_devkit[0].code,
  },
  esp32_s3: {
    type: 'esp32_s3',
    modelName: 'ESP32-S3-DevKitC-1 (WROOM-1)',
    architecture: 'Xtensa LX7 Dual-Core AI',
    clockMhz: 240,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    powerPins: ['3V3', '5V', 'GND'],
    inputPins: ['GPIO1', 'GPIO2', 'GPIO4', 'GPIO5'],
    outputPins: ['GPIO10', 'GPIO11', 'GPIO12', 'GPIO13', 'GPIO48'],
    ledPin: 'GPIO48',
    pcbHex: '#18181B',
    accentHex: '#38BDF8',
    defaultProgram:
      'GPIO10 = GPIO1\nGPIO11 = GPIO2\nGPIO12 = GPIO4 AND NOT GPIO5\nGPIO13 = TON(GPIO1, 1.5)\nGPIO48 = GPIO1 OR GPIO2 OR GPIO4',
    defaultFirmware: MCU_SKETCH_PRESETS.esp32_s3[0].code,
  },
  esp8266_nodemcu: {
    type: 'esp8266_nodemcu',
    modelName: 'ESP8266 NodeMCU (ESP-12E)',
    architecture: 'Tensilica L106 32-Bit',
    clockMhz: 80,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    powerPins: ['3V3', '5V', 'GND'],
    inputPins: ['D1', 'D2', 'D5', 'A0'],
    outputPins: ['D6', 'D7', 'D8', 'D0', 'D4'],
    ledPin: 'D4',
    pcbHex: '#111827',
    accentHex: '#60A5FA',
    defaultProgram:
      'D6 = D1\nD7 = D2\nD8 = D5 AND NOT A0\nD0 = TON(D1, 1.5)\nD4 = D1 OR D2 OR D5',
    defaultFirmware: MCU_SKETCH_PRESETS.esp8266_nodemcu[0].code,
  },
  stm32_nucleo: {
    type: 'stm32_nucleo',
    modelName: 'STM32F4 ARM Nucleo',
    architecture: 'ARM Cortex-M4F',
    clockMhz: 180,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    powerPins: ['3V3', '5V', 'GND'],
    inputPins: ['PA0', 'PA1', 'PA2', 'PA3'],
    outputPins: ['PB0', 'PB1', 'PB2', 'PB3', 'PC13'],
    ledPin: 'PC13',
    pcbHex: '#0F3D5E',
    accentHex: '#22D3EE',
    defaultProgram:
      'PB0 = PA0\nPB1 = PA1\nPB2 = PA2 AND NOT PA3\nPB3 = TON(PA0, 1.5)\nPC13 = PA0 OR PA1 OR PA2',
    defaultFirmware: MCU_SKETCH_PRESETS.stm32_nucleo[0].code,
  },
  stm32_bluepill: {
    type: 'stm32_bluepill',
    modelName: 'STM32F103C8T6 Blue Pill',
    architecture: 'ARM Cortex-M3',
    clockMhz: 72,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    powerPins: ['3V3', '5V', 'GND'],
    inputPins: ['PA0', 'PA1', 'PA2', 'PA3'],
    outputPins: ['PB0', 'PB1', 'PB10', 'PB11', 'PC13'],
    ledPin: 'PC13',
    pcbHex: '#0F4C81',
    accentHex: '#38BDF8',
    defaultProgram:
      'PB0 = PA0\nPB1 = PA1\nPB10 = PA2 AND NOT PA3\nPB11 = TON(PA0, 1.5)\nPC13 = PA0 OR PA1 OR PA2',
    defaultFirmware: MCU_SKETCH_PRESETS.stm32_bluepill[0].code,
  },
  mcu_arduino: {
    type: 'mcu_arduino',
    modelName: 'Arduino Uno (ATmega328P)',
    architecture: 'AVR RISC 8-Bit',
    clockMhz: 16,
    logicVoltage: 5,
    logicHighThresholdV: 2.5,
    powerPins: ['5V', 'GND'],
    inputPins: ['D2', 'D3', 'D4', 'D5'],
    outputPins: ['D8', 'D9', 'D10', 'D11', 'D13'],
    ledPin: 'D13',
    pcbHex: '#0F5E63',
    accentHex: '#2DD4BF',
    defaultProgram:
      'D8 = D2\nD9 = D3\nD10 = D4 AND NOT D5\nD11 = TON(D2, 1.5)\nD13 = D2 OR D3 OR D4',
    defaultFirmware: MCU_SKETCH_PRESETS.mcu_arduino[0].code,
  },
  arduino_nano: {
    type: 'arduino_nano',
    modelName: 'Arduino Nano V3 (ATmega328P)',
    architecture: 'AVR RISC 8-Bit',
    clockMhz: 16,
    logicVoltage: 5,
    logicHighThresholdV: 2.5,
    powerPins: ['5V', 'GND'],
    inputPins: ['D2', 'D3', 'A0', 'A1'],
    outputPins: ['D6', 'D9', 'D10', 'D11', 'D13'],
    ledPin: 'D13',
    pcbHex: '#1D4ED8',
    accentHex: '#60A5FA',
    defaultProgram:
      'D6 = D2\nD9 = D3\nD10 = A0 AND NOT A1\nD11 = TON(D2, 1.5)\nD13 = D2 OR D3 OR A0',
    defaultFirmware: MCU_SKETCH_PRESETS.arduino_nano[0].code,
  },
  arduino_mega: {
    type: 'arduino_mega',
    modelName: 'Arduino Mega 2560 (ATmega2560)',
    architecture: 'AVR RISC 8-Bit',
    clockMhz: 16,
    logicVoltage: 5,
    logicHighThresholdV: 2.5,
    powerPins: ['5V', 'GND'],
    inputPins: ['D2', 'D3', 'D22', 'A0'],
    outputPins: ['D8', 'D9', 'D44', 'D46', 'D13'],
    ledPin: 'D13',
    pcbHex: '#007B83',
    accentHex: '#2DD4BF',
    defaultProgram:
      'D8 = D2\nD9 = D3\nD44 = D22 AND NOT A0\nD46 = TON(D2, 1.5)\nD13 = D2 OR D3 OR D22',
    defaultFirmware: MCU_SKETCH_PRESETS.arduino_mega[0].code,
  },
  atmega8: {
    type: 'atmega8',
    modelName: 'ATmega8A (28-Pin DIP AVR)',
    architecture: 'AVR RISC 8-Bit',
    clockMhz: 16,
    logicVoltage: 5,
    logicHighThresholdV: 2.5,
    powerPins: ['VCC', 'GND'],
    inputPins: ['PD2', 'PD3', 'PD4', 'PC0'],
    outputPins: ['PB0', 'PB1', 'PB2', 'PB3', 'PB5'],
    ledPin: 'PB5',
    pcbHex: '#18181B',
    accentHex: '#F59E0B',
    defaultProgram:
      'PB0 = PD2\nPB1 = PD3\nPB2 = PD4 AND NOT PC0\nPB3 = TON(PD2, 1.5)\nPB5 = PD2 OR PD3 OR PD4',
    defaultFirmware: MCU_SKETCH_PRESETS.atmega8[0].code,
  },
  atmega32: {
    type: 'atmega32',
    modelName: 'ATmega32A (40-Pin DIP AVR)',
    architecture: 'AVR RISC 8-Bit',
    clockMhz: 16,
    logicVoltage: 5,
    logicHighThresholdV: 2.5,
    powerPins: ['VCC', 'GND'],
    inputPins: ['PA0', 'PA1', 'PD2', 'PD3'],
    outputPins: ['PB0', 'PB1', 'PC0', 'PC1', 'PD7'],
    ledPin: 'PD7',
    pcbHex: '#18181B',
    accentHex: '#FBBF24',
    defaultProgram:
      'PB0 = PA0\nPB1 = PA1\nPC0 = PD2 AND NOT PD3\nPC1 = TON(PA0, 1.5)\nPD7 = PA0 OR PA1 OR PD2',
    defaultFirmware: MCU_SKETCH_PRESETS.atmega32[0].code,
  },
  rpi_pico: {
    type: 'rpi_pico',
    modelName: 'Raspberry Pi Pico (RP2040)',
    architecture: 'Dual ARM Cortex-M0+',
    clockMhz: 133,
    logicVoltage: 3.3,
    logicHighThresholdV: 1.8,
    powerPins: ['3V3', '5V', 'GND'],
    inputPins: ['GP2', 'GP3', 'GP4', 'GP26'],
    outputPins: ['GP14', 'GP15', 'GP16', 'GP17', 'GP25'],
    ledPin: 'GP25',
    pcbHex: '#007A3D',
    accentHex: '#34D399',
    defaultProgram:
      'GP14 = GP2\nGP15 = GP3\nGP16 = GP4 AND NOT GP26\nGP17 = TON(GP2, 1.5)\nGP25 = GP2 OR GP3 OR GP4',
    defaultFirmware: MCU_SKETCH_PRESETS.rpi_pico[0].code,
  },
};

export function isMcuBoardType(type: string): type is McuBoardType {
  return Object.prototype.hasOwnProperty.call(MCU_BOARD_SPECS, type);
}

export function getMcuBoardSpec(type: string): McuBoardSpec | null {
  return isMcuBoardType(type) ? MCU_BOARD_SPECS[type] : null;
}

/**
 * Evaluates a lightweight pin-logic expression for embedded microcontrollers.
 * Supported forms:
 * - `HIGH` / `1` / `TRUE`, `LOW` / `0` / `FALSE`
 * - `TON(PIN, seconds)` (on-delay timer)
 * - `BLINK(hz)` (square-wave oscillator)
 * - Boolean expressions with `NOT`, `!`, `AND`, `&`, `OR`, `|`, `XOR`, `^`, and pin names
 */
function evaluatePinExpression(
  exprRaw: string,
  pins: Record<string, boolean>,
  timerKey: string,
  prevTimers: Record<string, { acc: number; done: boolean; preset: number }>,
  nextTimers: Record<string, { acc: number; done: boolean; preset: number }>,
  dt: number,
  simTimeSec: number,
  advanceTimers: boolean
): boolean {
  const expr = exprRaw.trim();
  if (!expr) return false;

  // Check BLINK(hz) function
  const blinkMatch = /^BLINK\(\s*([0-9]*\.?[0-9]+)\s*\)$/i.exec(expr);
  if (blinkMatch) {
    const hz = Math.max(0.1, Math.min(20, Number(blinkMatch[1]) || 1));
    const halfPeriod = 0.5 / hz;
    return Math.floor(simTimeSec / halfPeriod) % 2 === 0;
  }

  // Check TON(expr, seconds) on-delay timer
  const tonMatch = /^TON\(\s*([^,]+)\s*,\s*([0-9]*\.?[0-9]+)\s*\)$/i.exec(expr);
  if (tonMatch) {
    const condExpr = tonMatch[1].trim();
    const preset = Math.max(0.05, Number(tonMatch[2]) || 1.0);
    const condActive = evaluatePinExpression(
      condExpr,
      pins,
      `${timerKey}_sub`,
      prevTimers,
      nextTimers,
      dt,
      simTimeSec,
      advanceTimers
    );
    const prev = prevTimers[timerKey] ?? { acc: 0, done: false, preset };
    let acc = prev.acc;
    if (advanceTimers) {
      acc = condActive ? Math.min(preset, acc + dt) : 0;
    } else if (!condActive) {
      acc = 0;
    }
    const done = condActive && acc >= preset - 1e-4;
    nextTimers[timerKey] = { acc, done, preset };
    return done;
  }

  // Tokenize boolean expression safely (recursive descent OR > XOR > AND > NOT > Atom)
  const tokens = expr
    .replace(/\(/g, ' ( ')
    .replace(/\)/g, ' ) ')
    .replace(/!/g, ' NOT ')
    .replace(/&&/g, ' AND ')
    .replace(/\|\|/g, ' OR ')
    .replace(/&/g, ' AND ')
    .replace(/\|/g, ' OR ')
    .replace(/\^/g, ' XOR ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  let pos = 0;

  const parseOr = (): boolean => {
    let val = parseXor();
    while (pos < tokens.length && tokens[pos].toUpperCase() === 'OR') {
      pos++;
      const rhs = parseXor();
      val = val || rhs;
    }
    return val;
  };

  const parseXor = (): boolean => {
    let val = parseAnd();
    while (pos < tokens.length && tokens[pos].toUpperCase() === 'XOR') {
      pos++;
      const rhs = parseAnd();
      val = val !== rhs;
    }
    return val;
  };

  const parseAnd = (): boolean => {
    let val = parseUnary();
    while (pos < tokens.length && tokens[pos].toUpperCase() === 'AND') {
      pos++;
      const rhs = parseUnary();
      val = val && rhs;
    }
    return val;
  };

  const parseUnary = (): boolean => {
    if (pos < tokens.length && tokens[pos].toUpperCase() === 'NOT') {
      pos++;
      return !parseUnary();
    }
    return parsePrimary();
  };

  const parsePrimary = (): boolean => {
    if (pos >= tokens.length) return false;
    const tok = tokens[pos++];
    if (tok === '(') {
      const inner = parseOr();
      if (pos < tokens.length && tokens[pos] === ')') pos++;
      return inner;
    }
    const upper = tok.toUpperCase();
    if (upper === '1' || upper === 'HIGH' || upper === 'TRUE' || upper === 'ON') return true;
    if (upper === '0' || upper === 'LOW' || upper === 'FALSE' || upper === 'OFF') return false;
    for (const [k, v] of Object.entries(pins)) {
      if (k.toUpperCase() === upper) return Boolean(v);
    }
    return false;
  };

  return parseOr();
}

const compiledCache = new Map<
  string,
  { program: CompiledMcuProgram | null; errors: McuFirmwareDiagnostic[]; disassembly: McuDisasmLine[] }
>();

function getCompiledFirmwareCached(boardType: McuBoardType, source: string) {
  const key = `${boardType}::${source}`;
  const existing = compiledCache.get(key);
  if (existing) return existing;
  const res = compileMcuFirmware(source, boardType);
  const disassembly = res.program ? buildProgramDisassembly(res.program) : [];
  const entry = { program: res.program, errors: res.errors, disassembly };
  if (compiledCache.size > 48) {
    const firstKey = compiledCache.keys().next().value;
    if (firstKey) compiledCache.delete(firstKey);
  }
  compiledCache.set(key, entry);
  return entry;
}

export interface McuStepInput {
  boardType: McuBoardType;
  mode: McuOperatingMode;
  program: string;
  uploadedFirmware?: string;
  firmwareRevision?: number;
  patchMode?: McuPatchMode;
  halted?: boolean;
  singleStep?: boolean;
  delayS: number;
  blinkHz: number;
  inputVoltages: Record<string, number>;
  prevMem?: McuRuntimeMemory;
  prevOutputs?: Record<string, boolean>;
  dt: number;
  simTimeSec: number;
  powered: boolean;
  advanceState: boolean;
}

/**
 * Pure deterministic MCU scan step (0 React/DOM dependencies).
 * Evaluates all GPIO inputs against board logic threshold and updates all output GPIOs,
 * onboard status LED, latch/toggle flip-flops, blinkers, and on-delay timers.
 */
export function executeMcuStep(params: McuStepInput): McuRuntimeMemory {
  const spec = MCU_BOARD_SPECS[params.boardType];
  const prevInputs = params.prevMem?.inputs ?? {};
  const prevOutputs = params.prevMem?.outputs ?? params.prevOutputs ?? {};
  const prevTimers = params.prevMem?.timers ?? {};
  const prevToggleStates = params.prevMem?.toggleStates ?? {};

  const inputs: Record<string, boolean> = {};
  for (const pin of spec.inputPins) {
    const v = params.inputVoltages[pin] ?? 0;
    inputs[pin] = params.powered && v >= spec.logicHighThresholdV;
  }

  const outputs: Record<string, boolean> = {};
  for (const pin of spec.outputPins) {
    outputs[pin] = false;
  }

  const memSpec = MCU_CPU_MEMORY_SPEC[params.boardType];

  if (!params.powered) {
    return {
      inputs,
      outputs,
      timers: {},
      prevInputs: inputs,
      toggleStates: {},
      blinkAcc: 0,
      scanCount: (params.prevMem?.scanCount ?? 0) + (params.advanceState ? 1 : 0),
      pc: 0,
      pcAddress: memSpec.flashBase,
      sp: 0,
      sramEnd: memSpec.sramEnd,
      registerWidthBits: memSpec.regWidthBits,
      registers: createEmptyRegisterBank(),
      statusFlags: createDefaultCpuStatusFlags(false),
      changedRegisters: [],
      eepromWrites: params.prevMem?.eepromWrites ? { ...params.prevMem.eepromWrites } : {},
      changedEepromAddrs: [],
      phase: 'UNPOWERED',
    };
  }

  const nextTimers: Record<string, { acc: number; done: boolean; preset: number }> = { ...prevTimers };
  const nextToggleStates: Record<string, boolean> = { ...prevToggleStates };
  let nextBlinkAcc = params.prevMem?.blinkAcc ?? 0;

  if (params.mode === 'follow') {
    for (let i = 0; i < Math.min(spec.inputPins.length, spec.outputPins.length); i++) {
      outputs[spec.outputPins[i]] = Boolean(inputs[spec.inputPins[i]]);
    }
    outputs[spec.ledPin] = spec.inputPins.some((p) => inputs[p]);
  } else if (params.mode === 'latch') {
    // Pair 0: IN0 sets OUT0, IN1 resets OUT0; IN2->OUT2, IN3->OUT3
    const set = Boolean(inputs[spec.inputPins[0]]);
    const reset = Boolean(inputs[spec.inputPins[1]]);
    let q0 = Boolean(prevOutputs[spec.outputPins[0]]);
    if (reset) q0 = false;
    else if (set) q0 = true;
    outputs[spec.outputPins[0]] = q0;
    if (spec.outputPins[1]) outputs[spec.outputPins[1]] = !q0;
    if (spec.outputPins[2] && spec.inputPins[2]) outputs[spec.outputPins[2]] = Boolean(inputs[spec.inputPins[2]]);
    if (spec.outputPins[3] && spec.inputPins[3]) outputs[spec.outputPins[3]] = Boolean(inputs[spec.inputPins[3]]);
    outputs[spec.ledPin] = q0;
  } else if (params.mode === 'toggle') {
    for (let i = 0; i < Math.min(spec.inputPins.length, spec.outputPins.length); i++) {
      const inPin = spec.inputPins[i];
      const outPin = spec.outputPins[i];
      let state = Boolean(prevToggleStates[outPin] ?? prevOutputs[outPin]);
      if (params.advanceState && inputs[inPin] && !prevInputs[inPin]) {
        state = !state;
      }
      nextToggleStates[outPin] = state;
      outputs[outPin] = state;
    }
    outputs[spec.ledPin] = spec.outputPins.some((p) => p !== spec.ledPin && outputs[p]);
  } else if (params.mode === 'timer') {
    const delay = Math.max(0.1, params.delayS || 1.5);
    const in0 = Boolean(inputs[spec.inputPins[0]]);
    const prevT = prevTimers.T0 ?? { acc: 0, done: false, preset: delay };
    let acc = prevT.acc;
    if (params.advanceState) {
      acc = in0 ? Math.min(delay, acc + params.dt) : 0;
    } else if (!in0) {
      acc = 0;
    }
    const done = in0 && acc >= delay - 1e-4;
    nextTimers.T0 = { acc, done, preset: delay };
    outputs[spec.outputPins[0]] = done;
    if (spec.outputPins[1]) outputs[spec.outputPins[1]] = in0 && !done;
    for (let i = 2; i < Math.min(spec.inputPins.length, spec.outputPins.length); i++) {
      outputs[spec.outputPins[i]] = Boolean(inputs[spec.inputPins[i]]);
    }
    outputs[spec.ledPin] = done;
  } else if (params.mode === 'blink') {
    const hz = Math.max(0.1, Math.min(20, params.blinkHz || 1.0));
    if (params.advanceState) {
      nextBlinkAcc += params.dt;
    }
    const period = 1 / hz;
    const pulse = (nextBlinkAcc % period) < period * 0.5;
    const enable = !spec.inputPins[0] || !params.inputVoltages[spec.inputPins[0]] || inputs[spec.inputPins[0]] || true;
    const gate = params.inputVoltages[spec.inputPins[1]] !== undefined ? !inputs[spec.inputPins[1]] : true;
    const active = enable && gate && pulse;
    outputs[spec.outputPins[0]] = active;
    outputs[spec.ledPin] = active;
  } else if (params.mode === 'firmware') {
    const fwSource = params.uploadedFirmware ?? spec.defaultFirmware;
    const rev = Number(params.firmwareRevision ?? 1);
    const patchMode: McuPatchMode = params.patchMode ?? 'reboot';
    const compiled = getCompiledFirmwareCached(params.boardType, fwSource);
    if (!compiled.program) {
      return {
        inputs,
        outputs,
        timers: nextTimers,
        prevInputs: inputs,
        toggleStates: nextToggleStates,
        blinkAcc: nextBlinkAcc,
        scanCount: (params.prevMem?.scanCount ?? 0) + (params.advanceState ? 1 : 0),
        firmwareErrors: compiled.errors,
        consoleLines: params.prevMem?.consoleLines ?? [],
        phase: 'FAULT',
        pc: params.prevMem?.pc ?? 0,
        pcAddress: params.prevMem?.pcAddress ?? memSpec.flashBase,
        sp: params.prevMem?.sp ?? memSpec.sramEnd,
        sramEnd: memSpec.sramEnd,
        registerWidthBits: memSpec.regWidthBits,
        registers: params.prevMem?.registers ?? createEmptyRegisterBank(),
        statusFlags: params.prevMem?.statusFlags ?? createDefaultCpuStatusFlags(true),
        changedRegisters: [],
        eepromWrites: params.prevMem?.eepromWrites ? { ...params.prevMem.eepromWrites } : {},
        changedEepromAddrs: [],
        cycleCount: params.prevMem?.cycleCount ?? 0,
        instructionCount: params.prevMem?.instructionCount ?? 0,
        disassembly: compiled.disassembly,
      };
    }

    const prevVm: McuCycleVmState | undefined = params.prevMem?.booted
      ? {
          vars: params.prevMem.vars ?? {},
          pinModes: params.prevMem.pinModes ?? {},
          outputs: prevOutputs,
          analogOutputs: params.prevMem.analogOutputs ?? {},
          pc: params.prevMem.pc ?? 0,
          pcAddress: params.prevMem.pcAddress ?? memSpec.flashBase,
          sp: params.prevMem.sp ?? memSpec.sramEnd,
          sramEnd: memSpec.sramEnd,
          registerWidthBits: memSpec.regWidthBits,
          registers:
            params.prevMem.registers && params.prevMem.registers.length === 32
              ? [...params.prevMem.registers]
              : createEmptyRegisterBank(),
          statusFlags: params.prevMem.statusFlags
            ? { ...params.prevMem.statusFlags }
            : createDefaultCpuStatusFlags(true),
          changedRegisters: params.prevMem.changedRegisters ?? [],
          eepromWrites: params.prevMem.eepromWrites ? { ...params.prevMem.eepromWrites } : {},
          changedEepromAddrs: params.prevMem.changedEepromAddrs ?? [],
          setupDone: Boolean(params.prevMem.setupDone),
          waitUntilMs: params.prevMem.waitUntilMs ?? 0,
          waitRemainingMs: params.prevMem.waitRemainingMs ?? 0,
          booted: Boolean(params.prevMem.booted),
          revision: params.prevMem.revision ?? rev,
          serialBaud: params.prevMem.serialBaud ?? 0,
          serialBuffer: params.prevMem.serialBuffer ?? '',
          consoleLines: params.prevMem.consoleLines ?? [],
          cycleCount: params.prevMem.cycleCount ?? 0,
          instructionCount: params.prevMem.instructionCount ?? 0,
          lastStepCycles: params.prevMem.lastStepCycles ?? 0,
          cyclesPerSec: params.prevMem.cyclesPerSec ?? 0,
          phase: params.prevMem.phase ?? 'FETCH_EXEC',
          segment: params.prevMem.segment ?? (params.prevMem.setupDone ? 'LOOP' : 'SETUP'),
          lastInstrText: params.prevMem.lastInstrText ?? 'NOP',
          halted: Boolean(params.halted ?? params.prevMem.halted),
          patchMode,
        }
      : undefined;

    const vmNext = executeMcuCycleSlice({
      program: compiled.program,
      boardType: params.boardType,
      revision: rev,
      patchMode,
      inputVoltages: params.inputVoltages,
      simTimeSec: params.simTimeSec,
      dtSec: params.dt,
      powered: params.powered,
      advanceState: params.advanceState,
      halted: params.halted,
      singleStep: params.singleStep,
      prevVm,
    });

    for (const pin of spec.outputPins) {
      outputs[pin] = Boolean(vmNext.outputs[pin]);
    }

    return {
      inputs,
      outputs,
      timers: nextTimers,
      prevInputs: inputs,
      toggleStates: nextToggleStates,
      blinkAcc: nextBlinkAcc,
      scanCount: (params.prevMem?.scanCount ?? 0) + (params.advanceState ? 1 : 0),
      analogOutputs: vmNext.analogOutputs,
      pinModes: vmNext.pinModes,
      vars: vmNext.vars,
      pc: vmNext.pc,
      pcAddress: vmNext.pcAddress,
      sp: vmNext.sp,
      sramEnd: vmNext.sramEnd,
      registerWidthBits: vmNext.registerWidthBits,
      registers: vmNext.registers,
      statusFlags: vmNext.statusFlags,
      changedRegisters: vmNext.changedRegisters,
      eepromWrites: vmNext.eepromWrites,
      changedEepromAddrs: vmNext.changedEepromAddrs,
      setupDone: vmNext.setupDone,
      waitUntilMs: vmNext.waitUntilMs,
      waitRemainingMs: vmNext.waitRemainingMs,
      booted: vmNext.booted,
      revision: vmNext.revision,
      serialBaud: vmNext.serialBaud,
      serialBuffer: vmNext.serialBuffer,
      consoleLines: vmNext.consoleLines,
      firmwareErrors: [],
      cycleCount: vmNext.cycleCount,
      instructionCount: vmNext.instructionCount,
      lastStepCycles: vmNext.lastStepCycles,
      cyclesPerSec: vmNext.cyclesPerSec,
      phase: vmNext.phase,
      segment: vmNext.segment,
      lastInstrText: vmNext.lastInstrText,
      halted: vmNext.halted,
      patchMode: vmNext.patchMode,
      disassembly: compiled.disassembly,
    };
  } else {
    // Custom script mode: evaluate each line `OUT_PIN = EXPR`
    const pinScope: Record<string, boolean> = { ...inputs, ...outputs };
    const lines = (params.program || spec.defaultProgram)
      .split(/\r?\n/)
      .map((l) => l.split('//')[0].split('#')[0].trim())
      .filter(Boolean);

    for (let idx = 0; idx < lines.length; idx++) {
      const eqIdx = lines[idx].indexOf('=');
      if (eqIdx === -1) continue;
      const lhsRaw = lines[idx].slice(0, eqIdx).trim().toUpperCase();
      const rhsRaw = lines[idx].slice(eqIdx + 1).trim();
      const targetPin = spec.outputPins.find((p) => p.toUpperCase() === lhsRaw);
      if (!targetPin) continue;
      const res = evaluatePinExpression(
        rhsRaw,
        pinScope,
        `RULE_${targetPin}_${idx}`,
        prevTimers,
        nextTimers,
        params.dt,
        params.simTimeSec,
        params.advanceState
      );
      outputs[targetPin] = res;
      pinScope[targetPin] = res;
    }
  }

  const nextScanCount = (params.prevMem?.scanCount ?? 0) + (params.advanceState ? 1 : 0);
  const inMask = spec.inputPins.reduce((acc, p, i) => (inputs[p] ? acc | (1 << i) : acc), 0);
  const outMask = spec.outputPins.reduce((acc, p, i) => (outputs[p] ? acc | (1 << i) : acc), 0);
  const regs = createEmptyRegisterBank();
  regs[3] = inMask;
  regs[4] = outMask;
  regs[28] = memSpec.regWidthBits === 8 ? nextScanCount & 0xff : nextScanCount >>> 0;
  const anyOut = outMask !== 0;

  return {
    inputs,
    outputs,
    timers: nextTimers,
    prevInputs: inputs,
    toggleStates: nextToggleStates,
    blinkAcc: nextBlinkAcc,
    scanCount: nextScanCount,
    pc: 0,
    pcAddress: memSpec.flashBase,
    sp: memSpec.sramEnd,
    sramEnd: memSpec.sramEnd,
    registerWidthBits: memSpec.regWidthBits,
    registers: regs,
    statusFlags: {
      ...createDefaultCpuStatusFlags(true),
      T: anyOut,
      Z: !anyOut,
    },
    changedRegisters: params.advanceState ? [3, 4, 28] : [],
  };
}
