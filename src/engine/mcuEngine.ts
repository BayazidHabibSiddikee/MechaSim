import {
  CompiledMcuProgram,
  MCU_SKETCH_PRESETS,
  McuFirmwareDiagnostic,
  McuPinModeSetting,
  McuVmState,
  compileMcuFirmware,
  executeMcuFirmwareStep,
} from './mcuFirmwareCompiler';

export type McuBoardType = 'esp32_devkit' | 'stm32_nucleo' | 'mcu_arduino';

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
  setupDone?: boolean;
  waitUntilMs?: number;
  booted?: boolean;
  revision?: number;
  serialBuffer?: string;
  consoleLines?: string[];
  firmwareErrors?: McuFirmwareDiagnostic[];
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
};

export function isMcuBoardType(type: string): type is McuBoardType {
  return type === 'esp32_devkit' || type === 'stm32_nucleo' || type === 'mcu_arduino';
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

const compiledCache = new Map<string, { program: CompiledMcuProgram | null; errors: McuFirmwareDiagnostic[] }>();

function getCompiledFirmwareCached(boardType: McuBoardType, source: string) {
  const key = `${boardType}::${source}`;
  const existing = compiledCache.get(key);
  if (existing) return existing;
  const res = compileMcuFirmware(source, boardType);
  const entry = { program: res.program, errors: res.errors };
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

  if (!params.powered) {
    return {
      inputs,
      outputs,
      timers: {},
      prevInputs: inputs,
      toggleStates: {},
      blinkAcc: 0,
      scanCount: (params.prevMem?.scanCount ?? 0) + (params.advanceState ? 1 : 0),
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
      };
    }

    const prevVm: McuVmState | undefined = params.prevMem?.booted
      ? {
          vars: params.prevMem.vars ?? {},
          pinModes: params.prevMem.pinModes ?? {},
          outputs: prevOutputs,
          analogOutputs: params.prevMem.analogOutputs ?? {},
          pc: params.prevMem.pc ?? 0,
          setupDone: Boolean(params.prevMem.setupDone),
          waitUntilMs: params.prevMem.waitUntilMs ?? 0,
          booted: Boolean(params.prevMem.booted),
          revision: params.prevMem.revision ?? rev,
          serialBuffer: params.prevMem.serialBuffer ?? '',
          consoleLines: params.prevMem.consoleLines ?? [],
        }
      : undefined;

    const vmNext = executeMcuFirmwareStep({
      program: compiled.program,
      boardType: params.boardType,
      revision: rev,
      inputVoltages: params.inputVoltages,
      simTimeSec: params.simTimeSec,
      powered: params.powered,
      advanceState: params.advanceState,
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
      setupDone: vmNext.setupDone,
      waitUntilMs: vmNext.waitUntilMs,
      booted: vmNext.booted,
      revision: vmNext.revision,
      serialBuffer: vmNext.serialBuffer,
      consoleLines: vmNext.consoleLines,
      firmwareErrors: [],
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

  return {
    inputs,
    outputs,
    timers: nextTimers,
    prevInputs: inputs,
    toggleStates: nextToggleStates,
    blinkAcc: nextBlinkAcc,
    scanCount: (params.prevMem?.scanCount ?? 0) + (params.advanceState ? 1 : 0),
  };
}
