import type { McuBoardType } from './mcuEngine';
import type { CpuStatusFlags } from '../types/circuit';
import {
  BOARD_PROFILES,
  CompiledMcuProgram,
  ExprNode,
  IrInstr,
  McuCompileResult,
  McuFirmwareDiagnostic,
  McuPinModeSetting,
  McuVmState,
  applyCompoundAssignOp,
  compileMcuFirmware,
  evalBuiltinMathOrBitCall,
  formatSerialArgument,
  handleMcuPeripheralCall,
  resolveMcuPinAlias,
} from './mcuFirmwareCompiler';

export type { CpuStatusFlags };

export interface CpuArchMemorySpec {
  arch: 'avr' | 'arm-cortex-m' | 'xtensa';
  regWidthBits: 8 | 32;
  flashBase: number;
  instrStrideBytes: number;
  sramBase: number;
  sramEnd: number;
  eepromSizeBytes: number;
}

export const MCU_CPU_MEMORY_SPEC: Record<McuBoardType, CpuArchMemorySpec> = {
  mcu_arduino: {
    arch: 'avr',
    regWidthBits: 8,
    flashBase: 0x00000000,
    instrStrideBytes: 2,
    sramBase: 0x00000100,
    sramEnd: 0x000008ff,
    eepromSizeBytes: 1024,
  },
  arduino_nano: {
    arch: 'avr',
    regWidthBits: 8,
    flashBase: 0x00000000,
    instrStrideBytes: 2,
    sramBase: 0x00000100,
    sramEnd: 0x000008ff,
    eepromSizeBytes: 1024,
  },
  arduino_mega: {
    arch: 'avr',
    regWidthBits: 8,
    flashBase: 0x00000000,
    instrStrideBytes: 4,
    sramBase: 0x00000200,
    sramEnd: 0x000021ff,
    eepromSizeBytes: 4096,
  },
  atmega8: {
    arch: 'avr',
    regWidthBits: 8,
    flashBase: 0x00000000,
    instrStrideBytes: 2,
    sramBase: 0x00000060,
    sramEnd: 0x0000045f,
    eepromSizeBytes: 512,
  },
  atmega32: {
    arch: 'avr',
    regWidthBits: 8,
    flashBase: 0x00000000,
    instrStrideBytes: 2,
    sramBase: 0x00000060,
    sramEnd: 0x0000085f,
    eepromSizeBytes: 1024,
  },
  stm32_nucleo: {
    arch: 'arm-cortex-m',
    regWidthBits: 32,
    flashBase: 0x08000000,
    instrStrideBytes: 4,
    sramBase: 0x20000000,
    sramEnd: 0x20020000,
    eepromSizeBytes: 4096,
  },
  stm32_bluepill: {
    arch: 'arm-cortex-m',
    regWidthBits: 32,
    flashBase: 0x08000000,
    instrStrideBytes: 4,
    sramBase: 0x20000000,
    sramEnd: 0x20005000,
    eepromSizeBytes: 2048,
  },
  rpi_pico: {
    arch: 'arm-cortex-m',
    regWidthBits: 32,
    flashBase: 0x10000000,
    instrStrideBytes: 4,
    sramBase: 0x20000000,
    sramEnd: 0x20042000,
    eepromSizeBytes: 4096,
  },
  esp32_devkit: {
    arch: 'xtensa',
    regWidthBits: 32,
    flashBase: 0x400d0000,
    instrStrideBytes: 4,
    sramBase: 0x3ffb0000,
    sramEnd: 0x40000000,
    eepromSizeBytes: 4096,
  },
  esp32_s3: {
    arch: 'xtensa',
    regWidthBits: 32,
    flashBase: 0x42000000,
    instrStrideBytes: 4,
    sramBase: 0x3fc88000,
    sramEnd: 0x3fce0000,
    eepromSizeBytes: 4096,
  },
  esp8266_nodemcu: {
    arch: 'xtensa',
    regWidthBits: 32,
    flashBase: 0x40200000,
    instrStrideBytes: 4,
    sramBase: 0x3ffe8000,
    sramEnd: 0x3fffc000,
    eepromSizeBytes: 4096,
  },
  esp32_c3: {
    arch: 'xtensa',
    regWidthBits: 32,
    flashBase: 0x42000000,
    instrStrideBytes: 4,
    sramBase: 0x3fc80000,
    sramEnd: 0x3fce0000,
    eepromSizeBytes: 4096,
  },
  esp32_c6: {
    arch: 'xtensa',
    regWidthBits: 32,
    flashBase: 0x42000000,
    instrStrideBytes: 4,
    sramBase: 0x40800000,
    sramEnd: 0x40880000,
    eepromSizeBytes: 4096,
  },
  esp32_s2: {
    arch: 'xtensa',
    regWidthBits: 32,
    flashBase: 0x40080000,
    instrStrideBytes: 4,
    sramBase: 0x3ffb0000,
    sramEnd: 0x40000000,
    eepromSizeBytes: 4096,
  },
  esp32_cam: {
    arch: 'xtensa',
    regWidthBits: 32,
    flashBase: 0x400d0000,
    instrStrideBytes: 4,
    sramBase: 0x3ffb0000,
    sramEnd: 0x40000000,
    eepromSizeBytes: 4096,
  },
  esp8266_d1_mini: {
    arch: 'xtensa',
    regWidthBits: 32,
    flashBase: 0x40200000,
    instrStrideBytes: 4,
    sramBase: 0x3ffe8000,
    sramEnd: 0x3fffc000,
    eepromSizeBytes: 4096,
  },
  arduino_pro_mini: {
    arch: 'avr',
    regWidthBits: 8,
    flashBase: 0x00000000,
    instrStrideBytes: 2,
    sramBase: 0x00000100,
    sramEnd: 0x000008ff,
    eepromSizeBytes: 1024,
  },
  arduino_leonardo: {
    arch: 'avr',
    regWidthBits: 8,
    flashBase: 0x00000000,
    instrStrideBytes: 2,
    sramBase: 0x00000100,
    sramEnd: 0x00000aff,
    eepromSizeBytes: 1024,
  },
  arduino_micro: {
    arch: 'avr',
    regWidthBits: 8,
    flashBase: 0x00000000,
    instrStrideBytes: 2,
    sramBase: 0x00000100,
    sramEnd: 0x00000aff,
    eepromSizeBytes: 1024,
  },
  arduino_uno_r4: {
    arch: 'arm-cortex-m',
    regWidthBits: 32,
    flashBase: 0x00000000,
    instrStrideBytes: 4,
    sramBase: 0x20000000,
    sramEnd: 0x20008000,
    eepromSizeBytes: 8192,
  },
  arduino_due: {
    arch: 'arm-cortex-m',
    regWidthBits: 32,
    flashBase: 0x00080000,
    instrStrideBytes: 4,
    sramBase: 0x20070000,
    sramEnd: 0x20088000,
    eepromSizeBytes: 4096,
  },
  arduino_nano_esp32: {
    arch: 'xtensa',
    regWidthBits: 32,
    flashBase: 0x42000000,
    instrStrideBytes: 4,
    sramBase: 0x3fc88000,
    sramEnd: 0x3fce0000,
    eepromSizeBytes: 4096,
  },
  stm32_blackpill: {
    arch: 'arm-cortex-m',
    regWidthBits: 32,
    flashBase: 0x08000000,
    instrStrideBytes: 4,
    sramBase: 0x20000000,
    sramEnd: 0x20020000,
    eepromSizeBytes: 4096,
  },
  stm32_nucleo_g431: {
    arch: 'arm-cortex-m',
    regWidthBits: 32,
    flashBase: 0x08000000,
    instrStrideBytes: 4,
    sramBase: 0x20000000,
    sramEnd: 0x20008000,
    eepromSizeBytes: 4096,
  },
  stm32_discovery: {
    arch: 'arm-cortex-m',
    regWidthBits: 32,
    flashBase: 0x08000000,
    instrStrideBytes: 4,
    sramBase: 0x20000000,
    sramEnd: 0x20030000,
    eepromSizeBytes: 4096,
  },
  stm32_nucleo_h7: {
    arch: 'arm-cortex-m',
    regWidthBits: 32,
    flashBase: 0x08000000,
    instrStrideBytes: 4,
    sramBase: 0x24000000,
    sramEnd: 0x24080000,
    eepromSizeBytes: 4096,
  },
};

export function createDefaultCpuStatusFlags(interruptsEnabled = false): CpuStatusFlags {
  return {
    I: interruptsEnabled,
    T: false,
    H: false,
    S: false,
    V: false,
    N: false,
    Z: false,
    C: false,
  };
}

export function createEmptyRegisterBank(): number[] {
  return Array.from({ length: 32 }, () => 0);
}

export type McuPatchMode = 'reboot' | 'hot';

export type McuCyclePhase =
  | 'UNPOWERED'
  | 'RESET'
  | 'SETUP'
  | 'FETCH_EXEC'
  | 'DELAY_WAIT'
  | 'HALTED'
  | 'FAULT'
  | 'RUN';

export interface McuDisasmLine {
  index: number;
  segment: 'SETUP' | 'LOOP';
  cycles: number;
  text: string;
}

export interface McuArchTimingProfile {
  aluCycles: number;
  branchCycles: number;
  gpioCycles: number;
  pwmCycles: number;
  adcCycles: number;
  serialCycles: number;
  defaultCyclesPerTick: number;
}

export const MCU_ARCH_TIMING: Record<McuBoardType, McuArchTimingProfile> = {
  mcu_arduino: {
    aluCycles: 1,
    branchCycles: 2,
    gpioCycles: 2,
    pwmCycles: 4,
    adcCycles: 13,
    serialCycles: 16,
    defaultCyclesPerTick: 2000,
  },
  arduino_nano: {
    aluCycles: 1,
    branchCycles: 2,
    gpioCycles: 2,
    pwmCycles: 4,
    adcCycles: 13,
    serialCycles: 16,
    defaultCyclesPerTick: 2000,
  },
  arduino_mega: {
    aluCycles: 1,
    branchCycles: 2,
    gpioCycles: 2,
    pwmCycles: 4,
    adcCycles: 13,
    serialCycles: 16,
    defaultCyclesPerTick: 2000,
  },
  atmega8: {
    aluCycles: 1,
    branchCycles: 2,
    gpioCycles: 2,
    pwmCycles: 4,
    adcCycles: 13,
    serialCycles: 16,
    defaultCyclesPerTick: 2000,
  },
  atmega32: {
    aluCycles: 1,
    branchCycles: 2,
    gpioCycles: 2,
    pwmCycles: 4,
    adcCycles: 13,
    serialCycles: 16,
    defaultCyclesPerTick: 2000,
  },
  stm32_nucleo: {
    aluCycles: 1,
    branchCycles: 1,
    gpioCycles: 1,
    pwmCycles: 2,
    adcCycles: 8,
    serialCycles: 10,
    defaultCyclesPerTick: 3200,
  },
  stm32_bluepill: {
    aluCycles: 1,
    branchCycles: 1,
    gpioCycles: 1,
    pwmCycles: 2,
    adcCycles: 8,
    serialCycles: 10,
    defaultCyclesPerTick: 2600,
  },
  rpi_pico: {
    aluCycles: 1,
    branchCycles: 1,
    gpioCycles: 1,
    pwmCycles: 2,
    adcCycles: 8,
    serialCycles: 10,
    defaultCyclesPerTick: 2800,
  },
  esp32_devkit: {
    aluCycles: 1,
    branchCycles: 1,
    gpioCycles: 1,
    pwmCycles: 2,
    adcCycles: 8,
    serialCycles: 10,
    defaultCyclesPerTick: 3600,
  },
  esp32_s3: {
    aluCycles: 1,
    branchCycles: 1,
    gpioCycles: 1,
    pwmCycles: 2,
    adcCycles: 8,
    serialCycles: 10,
    defaultCyclesPerTick: 3600,
  },
  esp8266_nodemcu: {
    aluCycles: 1,
    branchCycles: 1,
    gpioCycles: 2,
    pwmCycles: 3,
    adcCycles: 10,
    serialCycles: 12,
    defaultCyclesPerTick: 2400,
  },
  esp32_c3: {
    aluCycles: 1,
    branchCycles: 1,
    gpioCycles: 1,
    pwmCycles: 2,
    adcCycles: 8,
    serialCycles: 10,
    defaultCyclesPerTick: 3200,
  },
  esp32_c6: {
    aluCycles: 1,
    branchCycles: 1,
    gpioCycles: 1,
    pwmCycles: 2,
    adcCycles: 8,
    serialCycles: 10,
    defaultCyclesPerTick: 3200,
  },
  esp32_s2: {
    aluCycles: 1,
    branchCycles: 1,
    gpioCycles: 1,
    pwmCycles: 2,
    adcCycles: 8,
    serialCycles: 10,
    defaultCyclesPerTick: 3400,
  },
  esp32_cam: {
    aluCycles: 1,
    branchCycles: 1,
    gpioCycles: 1,
    pwmCycles: 2,
    adcCycles: 8,
    serialCycles: 10,
    defaultCyclesPerTick: 3600,
  },
  esp8266_d1_mini: {
    aluCycles: 1,
    branchCycles: 1,
    gpioCycles: 2,
    pwmCycles: 3,
    adcCycles: 10,
    serialCycles: 12,
    defaultCyclesPerTick: 2400,
  },
  arduino_pro_mini: {
    aluCycles: 1,
    branchCycles: 2,
    gpioCycles: 2,
    pwmCycles: 4,
    adcCycles: 13,
    serialCycles: 16,
    defaultCyclesPerTick: 1800,
  },
  arduino_leonardo: {
    aluCycles: 1,
    branchCycles: 2,
    gpioCycles: 2,
    pwmCycles: 4,
    adcCycles: 13,
    serialCycles: 16,
    defaultCyclesPerTick: 2000,
  },
  arduino_micro: {
    aluCycles: 1,
    branchCycles: 2,
    gpioCycles: 2,
    pwmCycles: 4,
    adcCycles: 13,
    serialCycles: 16,
    defaultCyclesPerTick: 2000,
  },
  arduino_uno_r4: {
    aluCycles: 1,
    branchCycles: 1,
    gpioCycles: 1,
    pwmCycles: 2,
    adcCycles: 8,
    serialCycles: 10,
    defaultCyclesPerTick: 2800,
  },
  arduino_due: {
    aluCycles: 1,
    branchCycles: 1,
    gpioCycles: 1,
    pwmCycles: 2,
    adcCycles: 8,
    serialCycles: 10,
    defaultCyclesPerTick: 3000,
  },
  arduino_nano_esp32: {
    aluCycles: 1,
    branchCycles: 1,
    gpioCycles: 1,
    pwmCycles: 2,
    adcCycles: 8,
    serialCycles: 10,
    defaultCyclesPerTick: 3600,
  },
  stm32_blackpill: {
    aluCycles: 1,
    branchCycles: 1,
    gpioCycles: 1,
    pwmCycles: 2,
    adcCycles: 8,
    serialCycles: 10,
    defaultCyclesPerTick: 2800,
  },
  stm32_nucleo_g431: {
    aluCycles: 1,
    branchCycles: 1,
    gpioCycles: 1,
    pwmCycles: 2,
    adcCycles: 8,
    serialCycles: 10,
    defaultCyclesPerTick: 3200,
  },
  stm32_discovery: {
    aluCycles: 1,
    branchCycles: 1,
    gpioCycles: 1,
    pwmCycles: 2,
    adcCycles: 8,
    serialCycles: 10,
    defaultCyclesPerTick: 3400,
  },
  stm32_nucleo_h7: {
    aluCycles: 1,
    branchCycles: 1,
    gpioCycles: 1,
    pwmCycles: 2,
    adcCycles: 6,
    serialCycles: 8,
    defaultCyclesPerTick: 4800,
  },
};

export function formatIrExpr(node: ExprNode): string {
  switch (node.kind) {
    case 'lit':
      return typeof node.value === 'string' ? `"${node.value}"` : String(node.value);
    case 'var':
      return node.name;
    case 'index':
      return `${node.array}[${formatIrExpr(node.index)}]`;
    case 'seq':
      return node.exprs.map(formatIrExpr).join(', ');
    case 'unary':
      return `${node.op}${formatIrExpr(node.expr)}`;
    case 'update': {
      const target = node.indexExpr ? `${node.name}[${formatIrExpr(node.indexExpr)}]` : node.name;
      return node.prefix ? `${node.op}${target}` : `${target}${node.op}`;
    }
    case 'assign': {
      const target = node.indexExpr ? `${node.name}[${formatIrExpr(node.indexExpr)}]` : node.name;
      return `${target} ${node.op} ${formatIrExpr(node.expr)}`;
    }
    case 'ternary':
      return `${formatIrExpr(node.cond)} ? ${formatIrExpr(node.whenTrue)} : ${formatIrExpr(node.whenFalse)}`;
    case 'binary':
      return `${formatIrExpr(node.left)} ${node.op} ${formatIrExpr(node.right)}`;
    case 'call':
      return `${node.callee}(${node.args.map(formatIrExpr).join(', ')})`;
  }
}

export function getExprCycleCost(node: ExprNode, timing: McuArchTimingProfile): number {
  switch (node.kind) {
    case 'lit':
    case 'var':
      return 0;
    case 'index':
      return timing.aluCycles + getExprCycleCost(node.index, timing);
    case 'seq':
      return node.exprs.reduce((sum, e) => sum + getExprCycleCost(e, timing), 0);
    case 'unary':
      return timing.aluCycles + getExprCycleCost(node.expr, timing);
    case 'update':
      return timing.aluCycles + (node.indexExpr ? getExprCycleCost(node.indexExpr, timing) : 0);
    case 'assign':
      return (
        timing.aluCycles +
        getExprCycleCost(node.expr, timing) +
        (node.indexExpr ? getExprCycleCost(node.indexExpr, timing) : 0)
      );
    case 'ternary':
      return (
        timing.branchCycles +
        getExprCycleCost(node.cond, timing) +
        Math.max(getExprCycleCost(node.whenTrue, timing), getExprCycleCost(node.whenFalse, timing))
      );
    case 'binary':
      return (
        timing.aluCycles +
        getExprCycleCost(node.left, timing) +
        getExprCycleCost(node.right, timing)
      );
    case 'call': {
      const argCost = node.args.reduce((sum, a) => sum + getExprCycleCost(a, timing), 0);
      const fn = node.callee;
      if (fn === 'digitalRead' || fn === 'digitalWrite' || fn === 'pinMode') {
        return timing.gpioCycles + argCost;
      }
      if (fn === 'analogRead') return timing.adcCycles + argCost;
      if (fn === 'analogWrite' || fn === 'ledcWrite') return timing.pwmCycles + argCost;
      if (fn.startsWith('Serial.')) return timing.serialCycles + argCost;
      if (fn.startsWith('EEPROM.')) {
        if (fn === 'EEPROM.read' || fn === 'EEPROM.length') {
          return timing.aluCycles * 4 + argCost;
        }
        return timing.serialCycles + 8 + argCost;
      }
      return timing.aluCycles * 2 + argCost;
    }
  }
}

export function getInstructionCycleCost(instr: IrInstr, boardType: McuBoardType): number {
  const timing = MCU_ARCH_TIMING[boardType];
  switch (instr.op) {
    case 'EXPR':
      return Math.max(1, timing.aluCycles + getExprCycleCost(instr.expr, timing));
    case 'JUMP':
      return timing.branchCycles;
    case 'JUMP_IF_FALSE':
      return Math.max(1, timing.branchCycles + getExprCycleCost(instr.cond, timing));
    case 'DELAY':
      return Math.max(1, timing.aluCycles + getExprCycleCost(instr.msExpr, timing));
  }
}

export function formatIrInstruction(
  instr: IrInstr,
  index: number,
  segment: 'SETUP' | 'LOOP',
  boardType: McuBoardType
): McuDisasmLine {
  const cycles = getInstructionCycleCost(instr, boardType);
  let text = '';
  switch (instr.op) {
    case 'EXPR':
      text = formatIrExpr(instr.expr);
      break;
    case 'JUMP':
      text = instr.target >= 999999 ? 'RET' : `JMP @L${String(instr.target).padStart(3, '0')}`;
      break;
    case 'JUMP_IF_FALSE':
      text = `JIF !(${formatIrExpr(instr.cond)}) -> @L${String(instr.target).padStart(3, '0')}`;
      break;
    case 'DELAY':
      text = `DELAY ${formatIrExpr(instr.msExpr)} ms`;
      break;
  }
  return { index, segment, cycles, text };
}

export function buildProgramDisassembly(program: CompiledMcuProgram): McuDisasmLine[] {
  const out: McuDisasmLine[] = [];
  program.setupInstrs.forEach((ins, idx) => {
    out.push(formatIrInstruction(ins, idx, 'SETUP', program.boardType));
  });
  program.loopInstrs.forEach((ins, idx) => {
    out.push(formatIrInstruction(ins, idx, 'LOOP', program.boardType));
  });
  return out;
}

export interface FirmwarePatchSpec {
  mode: 'full' | 'replace' | 'defines';
  fullCode?: string;
  replacements?: Array<{ search: string; replace: string }>;
  defines?: Record<string, string | number | boolean>;
}

export interface FirmwarePatchResult {
  patchedCode: string;
  changed: boolean;
  compileResult: McuCompileResult;
}

/**
 * Applies a firmware patch (full replacement, targeted search/replace block, or #define tuning)
 * and immediately compiles it for the target MCU board.
 */
export function applyFirmwarePatch(
  baseCode: string,
  patch: FirmwarePatchSpec,
  boardType: McuBoardType
): FirmwarePatchResult {
  let nextCode = baseCode;
  if (patch.mode === 'full' && typeof patch.fullCode === 'string') {
    nextCode = patch.fullCode;
  } else if (patch.mode === 'replace' && Array.isArray(patch.replacements)) {
    for (const rep of patch.replacements) {
      if (rep.search && nextCode.includes(rep.search)) {
        nextCode = nextCode.split(rep.search).join(rep.replace);
      }
    }
  } else if (patch.mode === 'defines' && patch.defines) {
    const lines = nextCode.split(/\r?\n/);
    const applied = new Set<string>();
    const updatedLines = lines.map((line) => {
      const match = /^\s*#define\s+([A-Za-z_]\w*)\s+(.+)$/.exec(line);
      if (match && Object.prototype.hasOwnProperty.call(patch.defines, match[1])) {
        applied.add(match[1]);
        const val = patch.defines![match[1]];
        return `#define ${match[1]} ${String(val)}`;
      }
      return line;
    });
    const prepends: string[] = [];
    for (const [k, v] of Object.entries(patch.defines)) {
      if (!applied.has(k)) {
        prepends.push(`#define ${k} ${String(v)}`);
      }
    }
    nextCode = prepends.length > 0 ? `${prepends.join('\n')}\n${updatedLines.join('\n')}` : updatedLines.join('\n');
  }

  const compileResult = compileMcuFirmware(nextCode, boardType);
  return {
    patchedCode: nextCode,
    changed: nextCode !== baseCode,
    compileResult,
  };
}

export interface McuCycleVmState extends McuVmState {
  pcAddress: number;
  sp: number;
  sramEnd: number;
  registerWidthBits: 8 | 32;
  registers: number[];
  statusFlags: CpuStatusFlags;
  changedRegisters: number[];
  eepromWrites: Record<number, number>;
  changedEepromAddrs: number[];
  cycleCount: number;
  instructionCount: number;
  lastStepCycles: number;
  cyclesPerSec: number;
  phase: McuCyclePhase;
  segment: 'SETUP' | 'LOOP';
  lastInstrText: string;
  halted: boolean;
  waitRemainingMs: number;
  patchMode: McuPatchMode;
}

export interface McuCycleSliceInput {
  program: CompiledMcuProgram;
  boardType: McuBoardType;
  revision: number;
  patchMode?: McuPatchMode;
  inputVoltages: Record<string, number>;
  simTimeSec: number;
  dtSec?: number;
  powered: boolean;
  advanceState: boolean;
  halted?: boolean;
  singleStep?: boolean;
  maxCycles?: number;
  maxInstructions?: number;
  prevVm?: McuCycleVmState;
}

function toNum(v: number | boolean | string): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v === 'boolean') return v ? 1 : 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function toBool(v: number | boolean | string): boolean {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  return v.length > 0 && v !== '0' && v.toLowerCase() !== 'false' && v.toUpperCase() !== 'LOW';
}

export function createInitialCycleVmState(
  revision: number,
  patchMode: McuPatchMode = 'reboot',
  boardType: McuBoardType = 'mcu_arduino'
): McuCycleVmState {
  const memSpec = MCU_CPU_MEMORY_SPEC[boardType];
  return {
    vars: {},
    pinModes: {},
    outputs: {},
    analogOutputs: {},
    pc: 0,
    pcAddress: memSpec.flashBase,
    sp: 0,
    sramEnd: memSpec.sramEnd,
    registerWidthBits: memSpec.regWidthBits,
    registers: createEmptyRegisterBank(),
    statusFlags: createDefaultCpuStatusFlags(false),
    changedRegisters: [],
    eepromWrites: {},
    changedEepromAddrs: [],
    setupDone: false,
    waitUntilMs: 0,
    booted: false,
    revision,
    serialBaud: 0,
    serialBuffer: '',
    consoleLines: [],
    cycleCount: 0,
    instructionCount: 0,
    lastStepCycles: 0,
    cyclesPerSec: 0,
    phase: 'UNPOWERED',
    segment: 'SETUP',
    lastInstrText: 'NOP',
    halted: false,
    waitRemainingMs: 0,
    patchMode,
  };
}

/**
 * Deterministic Fetch -> Decode -> Execute instruction cycle simulator for a single MCU.
 * Tracks CPU cycle costs, PC, Stack Pointer (SP), R0-R31 register bank, hardware status flags,
 * non-volatile EEPROM writes, active segment (SETUP/LOOP), live hot-patching, and single-stepping.
 */
export function executeMcuCycleSlice(params: McuCycleSliceInput): McuCycleVmState {
  const profile = BOARD_PROFILES[params.boardType];
  const timing = MCU_ARCH_TIMING[params.boardType];
  const memSpec = MCU_CPU_MEMORY_SPEC[params.boardType];
  const patchMode: McuPatchMode = params.patchMode ?? 'reboot';

  if (!params.powered) {
    const unpowered = createInitialCycleVmState(params.revision, patchMode, params.boardType);
    if (params.prevVm?.eepromWrites) {
      unpowered.eepromWrites = { ...params.prevVm.eepromWrites };
    }
    return unpowered;
  }

  const prev = params.prevVm;
  const revChanged = Boolean(prev && prev.booted && prev.revision !== params.revision);
  const canHotPatch = revChanged && patchMode === 'hot' && Boolean(prev?.setupDone);
  const needsReboot = !prev || !prev.booted || (revChanged && !canHotPatch);

  const state: McuCycleVmState = needsReboot
    ? {
        ...createInitialCycleVmState(params.revision, patchMode, params.boardType),
        booted: true,
        sp: memSpec.sramEnd,
        statusFlags: createDefaultCpuStatusFlags(true),
        eepromWrites: prev?.eepromWrites ? { ...prev.eepromWrites } : {},
        phase: params.program.setupInstrs.length > 0 ? 'SETUP' : 'FETCH_EXEC',
        segment: params.program.setupInstrs.length > 0 ? 'SETUP' : 'LOOP',
        halted: Boolean(params.halted),
      }
    : {
        vars: { ...prev!.vars },
        pinModes: { ...prev!.pinModes },
        outputs: { ...prev!.outputs },
        analogOutputs: { ...prev!.analogOutputs },
        pc: canHotPatch
          ? Math.min(prev!.pc, Math.max(0, params.program.loopInstrs.length - 1))
          : prev!.pc,
        pcAddress: prev!.pcAddress ?? memSpec.flashBase,
        sp: prev!.sp && prev!.sp > 0 ? prev!.sp : memSpec.sramEnd,
        sramEnd: memSpec.sramEnd,
        registerWidthBits: memSpec.regWidthBits,
        registers:
          prev!.registers && prev!.registers.length === 32
            ? [...prev!.registers]
            : createEmptyRegisterBank(),
        statusFlags: prev!.statusFlags
          ? { ...prev!.statusFlags, I: true }
          : createDefaultCpuStatusFlags(true),
        changedRegisters: [],
        eepromWrites: prev!.eepromWrites ? { ...prev!.eepromWrites } : {},
        changedEepromAddrs: [],
        setupDone: canHotPatch ? true : prev!.setupDone,
        waitUntilMs: canHotPatch ? 0 : prev!.waitUntilMs,
        booted: true,
        revision: params.revision,
        serialBaud: prev!.serialBaud ?? 0,
        serialBuffer: prev!.serialBuffer,
        consoleLines: [...prev!.consoleLines],
        cycleCount: prev!.cycleCount ?? 0,
        instructionCount: prev!.instructionCount ?? 0,
        lastStepCycles: 0,
        cyclesPerSec: prev!.cyclesPerSec ?? 0,
        phase: prev!.phase ?? 'FETCH_EXEC',
        segment: prev!.setupDone ? 'LOOP' : 'SETUP',
        lastInstrText: prev!.lastInstrText ?? 'NOP',
        halted: params.halted ?? prev!.halted ?? false,
        waitRemainingMs: 0,
        patchMode,
      };

  for (const pin of profile.outputPins) {
    if (state.outputs[pin] === undefined) state.outputs[pin] = false;
  }

  const simTimeMs = Math.round(params.simTimeSec * 1000);
  const frameStep = memSpec.regWidthBits === 8 ? 2 : 4;
  const regMask = memSpec.regWidthBits === 8 ? 0xff : 0xffffffff;
  const msbMask = memSpec.regWidthBits === 8 ? 0x80 : 0x80000000;
  const changedRegs = new Set<number>();
  const changedEeprom = new Set<number>();

  const clampSp = (nextSp: number) =>
    Math.max(memSpec.sramBase, Math.min(memSpec.sramEnd, nextSp));

  const writeReg = (idx: number, rawVal: number) => {
    const regIdx = Math.max(0, Math.min(31, idx));
    const masked =
      memSpec.regWidthBits === 8
        ? Math.trunc(rawVal) & 0xff
        : (Math.trunc(rawVal) >>> 0);
    if (state.registers[regIdx] !== masked) {
      changedRegs.add(regIdx);
    } else {
      changedRegs.add(regIdx);
    }
    state.registers[regIdx] = masked;
    return masked;
  };

  const updateAluFlags = (lhsRaw: number, rhsRaw: number, resultRaw: number, isSub: boolean) => {
    const a = Math.trunc(lhsRaw) & regMask;
    const b = Math.trunc(rhsRaw) & regMask;
    const r = Math.trunc(resultRaw) & regMask;
    const zero = r === 0;
    const negative = (r & msbMask) !== 0;
    let carry = false;
    let overflow = false;
    let halfCarry = false;

    if (isSub) {
      carry = (a >>> 0) < (b >>> 0);
      overflow = (((a ^ b) & (a ^ r)) & msbMask) !== 0;
      halfCarry = (a & 0x0f) < (b & 0x0f);
    } else {
      const fullSum = (a >>> 0) + (b >>> 0);
      carry = memSpec.regWidthBits === 8 ? fullSum > 0xff : fullSum > 0xffffffff;
      overflow = (((~(a ^ b)) & (a ^ r)) & msbMask) !== 0;
      halfCarry = ((a & 0x0f) + (b & 0x0f)) > 0x0f;
    }

    state.statusFlags.Z = zero;
    state.statusFlags.N = negative;
    state.statusFlags.C = carry;
    state.statusFlags.V = overflow;
    state.statusFlags.H = halfCarry;
    state.statusFlags.S = negative !== overflow;
  };

  const syncLogicFlags = (val: number) => {
    const masked = Math.trunc(val) & regMask;
    state.statusFlags.Z = masked === 0;
    state.statusFlags.N = (masked & msbMask) !== 0;
    state.statusFlags.V = false;
    state.statusFlags.S = state.statusFlags.N;
  };

  const varRegisterSlot = (name: string): number => {
    const existingKeys = Object.keys(state.vars);
    const idx = existingKeys.indexOf(name);
    if (idx >= 0) return 16 + (idx % 12);
    return 16 + (existingKeys.length % 12);
  };

  const computePcAddress = (isLoop: boolean, pcIdx: number) => {
    const linearIdx = (isLoop ? params.program.setupInstrs.length : 0) + Math.max(0, pcIdx);
    return memSpec.flashBase + linearIdx * memSpec.instrStrideBytes;
  };

  if (revChanged) {
    const notice = canHotPatch
      ? `[${(simTimeMs / 1000).toFixed(2)}s] [HOT-PATCH rev #${params.revision}] Live patched ${params.program.programBytes}B without reset`
      : `[${(simTimeMs / 1000).toFixed(2)}s] [FLASH rev #${params.revision}] Uploaded ${params.program.programBytes}B Flash · rebooted`;
    state.consoleLines.push(notice);
    if (state.consoleLines.length > 250) {
      state.consoleLines = state.consoleLines.slice(-250);
    }
  }

  state.pcAddress = computePcAddress(state.segment === 'LOOP', state.pc);

  if (!params.advanceState && !params.singleStep) {
    if (state.halted) state.phase = 'HALTED';
    state.changedRegisters = prev?.changedRegisters ? [...prev.changedRegisters] : [];
    state.changedEepromAddrs = prev?.changedEepromAddrs ? [...prev.changedEepromAddrs] : [];
    return state;
  }

  if (state.halted && !params.singleStep) {
    state.phase = 'HALTED';
    state.lastStepCycles = 0;
    state.cyclesPerSec = 0;
    return state;
  }

  if (!params.singleStep && simTimeMs < state.waitUntilMs - 0.5) {
    state.phase = 'DELAY_WAIT';
    state.waitRemainingMs = Math.max(0, Math.round(state.waitUntilMs - simTimeMs));
    state.lastInstrText = `WAIT delay (${state.waitRemainingMs} ms rem)`;
    state.lastStepCycles = 1;
    state.cycleCount += 1;
    state.sp = clampSp(memSpec.sramEnd - frameStep * 3);
    writeReg(10, simTimeMs);
    writeReg(11, simTimeMs >> 8);
    const dt = Math.max(0.001, params.dtSec ?? 0.02);
    state.cyclesPerSec = Math.round(1 / dt);
    state.changedRegisters = Array.from(changedRegs).sort((a, b) => a - b);
    return state;
  }
  state.waitUntilMs = 0;
  state.waitRemainingMs = 0;
  state.sp = clampSp(memSpec.sramEnd - (state.setupDone ? frameStep : frameStep * 2));

  const appendSerial = (text: string, newline: boolean) => {
    state.serialBuffer += text;
    if (newline || state.serialBuffer.includes('\n')) {
      const combined = state.serialBuffer + (newline ? '\n' : '');
      const parts = combined.split('\n');
      state.serialBuffer = parts.pop() ?? '';
      for (const line of parts) {
        const ts = `[${(simTimeMs / 1000).toFixed(2)}s] ${line}`;
        state.consoleLines.push(ts);
      }
      if (state.consoleLines.length > 250) {
        state.consoleLines = state.consoleLines.slice(-250);
      }
    }
  };

  const evalPinArg = (node: ExprNode | undefined): string | null => {
    if (!node) return null;
    if (node.kind === 'var') {
      const direct = resolveMcuPinAlias(node.name, params.boardType);
      if (direct && state.vars[node.name] === undefined) return direct;
      if (state.vars[node.name] !== undefined) {
        return resolveMcuPinAlias(String(state.vars[node.name]), params.boardType);
      }
      return direct;
    }
    const v = evalExpr(node);
    return resolveMcuPinAlias(String(v), params.boardType);
  };

  let callDepth = 0;

  const resolveVarKey = (name: string, indexExpr?: ExprNode): string => {
    if (!indexExpr) return name;
    const idx = Math.max(0, Math.floor(toNum(evalExpr(indexExpr))));
    return `__arr_${name}_${idx}`;
  };

  const evalExpr = (node: ExprNode): number | boolean | string => {
    switch (node.kind) {
      case 'lit':
        return node.value;
      case 'seq': {
        let last: number | boolean | string = 0;
        for (const e of node.exprs) last = evalExpr(e);
        return last;
      }
      case 'index': {
        const idx = Math.max(0, Math.floor(toNum(evalExpr(node.index))));
        const val = state.vars[`__arr_${node.array}_${idx}`] ?? 0;
        writeReg(24, toNum(val));
        return val;
      }
      case 'var': {
        const alias = resolveMcuPinAlias(node.name, params.boardType);
        if (alias && state.vars[node.name] === undefined) return alias;
        return state.vars[node.name] ?? 0;
      }
      case 'unary': {
        const v = evalExpr(node.expr);
        if (node.op === '!') return !toBool(v);
        if (node.op === '-') return -toNum(v);
        if (node.op === '~') {
          const inv = ~Math.trunc(toNum(v));
          writeReg(24, inv);
          syncLogicFlags(inv);
          return inv;
        }
        if (node.op === '(int)') {
          const tr = Math.trunc(toNum(v));
          writeReg(24, tr);
          return tr;
        }
        return +toNum(v);
      }
      case 'update': {
        const key = resolveVarKey(node.name, node.indexExpr);
        const cur = toNum(state.vars[key] ?? 0);
        const next = node.op === '++' ? cur + 1 : cur - 1;
        state.vars[key] = next;
        const regSlot = varRegisterSlot(key);
        writeReg(regSlot, next);
        writeReg(24, next);
        updateAluFlags(cur, 1, next, node.op === '--');
        return node.prefix ? next : cur;
      }
      case 'assign': {
        const key = resolveVarKey(node.name, node.indexExpr);
        const rhs = evalExpr(node.expr);
        if (node.op === '=') {
          state.vars[key] = rhs;
          const rNum = toNum(rhs);
          const regSlot = varRegisterSlot(key);
          writeReg(regSlot, rNum);
          writeReg(24, rNum);
          syncLogicFlags(rNum);
          return rhs;
        }
        const cur = toNum(state.vars[key] ?? 0);
        const rNum = toNum(rhs);
        const updated = applyCompoundAssignOp(node.op, cur, rNum);
        state.vars[key] = updated;
        const regSlot = varRegisterSlot(key);
        writeReg(1, rNum);
        writeReg(regSlot, updated);
        writeReg(24, updated);
        updateAluFlags(cur, rNum, updated, node.op === '-=');
        return updated;
      }
      case 'ternary':
        return toBool(evalExpr(node.cond)) ? evalExpr(node.whenTrue) : evalExpr(node.whenFalse);
      case 'binary': {
        if (node.op === '&&') {
          const res = toBool(evalExpr(node.left)) && toBool(evalExpr(node.right));
          writeReg(0, res ? 1 : 0);
          syncLogicFlags(res ? 1 : 0);
          return res;
        }
        if (node.op === '||') {
          const res = toBool(evalExpr(node.left)) || toBool(evalExpr(node.right));
          writeReg(0, res ? 1 : 0);
          syncLogicFlags(res ? 1 : 0);
          return res;
        }
        const l = evalExpr(node.left);
        const r = evalExpr(node.right);
        if (node.op === '+' && (typeof l === 'string' || typeof r === 'string')) {
          return `${String(l)}${String(r)}`;
        }
        const ln = toNum(l);
        const rn = toNum(r);
        writeReg(0, ln);
        writeReg(1, rn);
        switch (node.op) {
          case '+': {
            const res = ln + rn;
            writeReg(24, res);
            updateAluFlags(ln, rn, res, false);
            return res;
          }
          case '-': {
            const res = ln - rn;
            writeReg(24, res);
            updateAluFlags(ln, rn, res, true);
            return res;
          }
          case '*': {
            const res = ln * rn;
            writeReg(24, res);
            updateAluFlags(ln, rn, res, false);
            return res;
          }
          case '/': {
            const res = rn !== 0 ? ln / rn : 0;
            writeReg(24, res);
            syncLogicFlags(res);
            return res;
          }
          case '%': {
            const res = rn !== 0 ? ln % rn : 0;
            writeReg(24, res);
            syncLogicFlags(res);
            return res;
          }
          case '&': {
            const res = Math.trunc(ln) & Math.trunc(rn);
            writeReg(24, res);
            syncLogicFlags(res);
            return res;
          }
          case '|': {
            const res = Math.trunc(ln) | Math.trunc(rn);
            writeReg(24, res);
            syncLogicFlags(res);
            return res;
          }
          case '^': {
            const res = Math.trunc(ln) ^ Math.trunc(rn);
            writeReg(24, res);
            syncLogicFlags(res);
            return res;
          }
          case '<<': {
            const res = Math.trunc(ln) << (Math.trunc(rn) & 31);
            writeReg(24, res);
            syncLogicFlags(res);
            return res;
          }
          case '>>': {
            const res = Math.trunc(ln) >> (Math.trunc(rn) & 31);
            writeReg(24, res);
            syncLogicFlags(res);
            return res;
          }
          case '==': {
            const eq = typeof l === 'string' && typeof r === 'string' ? l === r : ln === rn;
            updateAluFlags(ln, rn, ln - rn, true);
            state.statusFlags.Z = eq;
            return eq;
          }
          case '!=': {
            const neq = typeof l === 'string' && typeof r === 'string' ? l !== r : ln !== rn;
            updateAluFlags(ln, rn, ln - rn, true);
            state.statusFlags.Z = !neq;
            return neq;
          }
          case '<':
            updateAluFlags(ln, rn, ln - rn, true);
            return ln < rn;
          case '<=':
            updateAluFlags(ln, rn, ln - rn, true);
            return ln <= rn;
          case '>':
            updateAluFlags(ln, rn, ln - rn, true);
            return ln > rn;
          case '>=':
            updateAluFlags(ln, rn, ln - rn, true);
            return ln >= rn;
          default:
            return 0;
        }
      }
      case 'call': {
        const fn = node.callee;
        state.sp = clampSp(memSpec.sramEnd - frameStep * 2);
        if (fn === 'millis') {
          writeReg(10, simTimeMs);
          writeReg(11, simTimeMs >> 8);
          writeReg(24, simTimeMs);
          return simTimeMs;
        }
        if (fn === 'micros') {
          const us = simTimeMs * 1000;
          writeReg(12, us);
          writeReg(13, us >> 8);
          writeReg(24, us);
          return us;
        }
        if (fn === 'pinMode') {
          const pin = evalPinArg(node.args[0]);
          const modeVal = String(node.args[1] ? evalExpr(node.args[1]) : 'OUTPUT').toUpperCase();
          if (pin) {
            state.pinModes[pin] =
              modeVal === 'INPUT' || modeVal === 'INPUT_PULLUP' ? modeVal : 'OUTPUT';
            const modeBits = Object.values(state.pinModes).reduce(
              (acc, m, idx) => (m === 'OUTPUT' ? acc | (1 << (idx % 8)) : acc),
              0
            );
            writeReg(2, modeBits);
          }
          return 0;
        }
        if (fn === 'digitalWrite') {
          const pin = evalPinArg(node.args[0]);
          const high = node.args[1] ? toBool(evalExpr(node.args[1])) : false;
          if (pin) {
            state.outputs[pin] = high;
            delete state.analogOutputs[pin];
            delete state.vars[`__toneFreq_${pin}`];
            const outMask = profile.outputPins.reduce(
              (acc, p, idx) => (state.outputs[p] ? acc | (1 << (idx % 8)) : acc),
              0
            );
            writeReg(4, outMask);
            writeReg(5, high ? 1 : 0);
            state.statusFlags.T = high;
            state.statusFlags.Z = !high;
          }
          return 0;
        }
        if (fn === 'analogWrite' || fn === 'ledcWrite') {
          const pin = evalPinArg(node.args[0]);
          const duty = Math.max(0, Math.min(255, toNum(node.args[1] ? evalExpr(node.args[1]) : 0)));
          if (pin) {
            const vOut = Number(((duty / 255) * profile.logicVoltage).toFixed(3));
            state.analogOutputs[pin] = vOut;
            state.outputs[pin] = duty >= 16;
            writeReg(8, Math.round(duty));
            writeReg(9, Math.round((duty / 255) * 100));
            syncLogicFlags(Math.round(duty));
          }
          return 0;
        }
        if (fn === 'digitalRead') {
          const pin = evalPinArg(node.args[0]);
          if (!pin) return 0;
          let bit = 0;
          if (state.pinModes[pin] === 'OUTPUT') {
            bit = state.outputs[pin] ? 1 : 0;
          } else {
            const rawV = params.inputVoltages[pin];
            if (state.pinModes[pin] === 'INPUT_PULLUP' && rawV === undefined) {
              bit = 1;
            } else {
              bit = (rawV ?? 0) >= profile.logicHighThresholdV ? 1 : 0;
            }
          }
          const inMask = profile.inputPins.reduce(
            (acc, p, idx) =>
              (params.inputVoltages[p] ?? 0) >= profile.logicHighThresholdV ? acc | (1 << (idx % 8)) : acc,
            0
          );
          writeReg(3, inMask);
          writeReg(24, bit);
          state.statusFlags.T = bit === 1;
          state.statusFlags.Z = bit === 0;
          return bit;
        }
        if (fn === 'analogRead') {
          const pin = evalPinArg(node.args[0]);
          if (!pin) return 0;
          const v = Math.max(0, Math.min(profile.logicVoltage, params.inputVoltages[pin] ?? 0));
          const adcVal = Math.round((v / profile.logicVoltage) * profile.adcMax);
          writeReg(6, adcVal);
          writeReg(7, adcVal >> 8);
          writeReg(24, adcVal);
          syncLogicFlags(adcVal);
          return adcVal;
        }
        if (fn === 'Serial.begin') {
          const baud = node.args[0] ? Math.round(toNum(evalExpr(node.args[0]))) : 115200;
          state.serialBaud = baud > 0 ? baud : 115200;
          writeReg(14, state.serialBaud & 0xff);
          writeReg(15, (state.serialBaud >> 8) & 0xff);
          return 0;
        }
        if (fn === 'Serial.print' || fn === 'Serial.println') {
          const val = node.args[0] ? evalExpr(node.args[0]) : '';
          const fmt = node.args[1] ? evalExpr(node.args[1]) : undefined;
          const text = formatSerialArgument(val, fmt);
          appendSerial(text, fn === 'Serial.println');
          const lastByte = text.length > 0 ? text.charCodeAt(text.length - 1) : 0x0a;
          writeReg(14, lastByte);
          writeReg(15, (state.registers[15] + text.length + (fn === 'Serial.println' ? 1 : 0)) | 0);
          state.statusFlags.T = true;
          return 0;
        }
        if (fn === 'map' && node.args.length >= 5) {
          const x = toNum(evalExpr(node.args[0]));
          const inMin = toNum(evalExpr(node.args[1]));
          const inMax = toNum(evalExpr(node.args[2]));
          const outMin = toNum(evalExpr(node.args[3]));
          const outMax = toNum(evalExpr(node.args[4]));
          const mapped = inMax === inMin ? outMin : ((x - inMin) * (outMax - outMin)) / (inMax - inMin) + outMin;
          writeReg(24, mapped);
          syncLogicFlags(mapped);
          return mapped;
        }
        if (fn === 'constrain' && node.args.length >= 3) {
          const x = toNum(evalExpr(node.args[0]));
          const lo = toNum(evalExpr(node.args[1]));
          const hi = toNum(evalExpr(node.args[2]));
          const clamped = Math.max(lo, Math.min(hi, x));
          writeReg(24, clamped);
          return clamped;
        }
        if (fn === 'min' && node.args.length >= 2) {
          const res = Math.min(toNum(evalExpr(node.args[0])), toNum(evalExpr(node.args[1])));
          writeReg(24, res);
          return res;
        }
        if (fn === 'max' && node.args.length >= 2) {
          const res = Math.max(toNum(evalExpr(node.args[0])), toNum(evalExpr(node.args[1])));
          writeReg(24, res);
          return res;
        }
        if (fn === 'abs' && node.args.length >= 1) {
          const res = Math.abs(toNum(evalExpr(node.args[0])));
          writeReg(24, res);
          syncLogicFlags(res);
          return res;
        }
        if (fn === 'EEPROM.begin' || fn === 'EEPROM.commit') {
          writeReg(24, 1);
          return 1;
        }
        if (fn === 'EEPROM.length') {
          writeReg(24, memSpec.eepromSizeBytes);
          return memSpec.eepromSizeBytes;
        }
        if (fn === 'EEPROM.read' && node.args.length >= 1) {
          const addr = Math.max(0, Math.floor(toNum(evalExpr(node.args[0])))) % memSpec.eepromSizeBytes;
          const val = state.eepromWrites[addr] ?? 0xff;
          writeReg(6, val);
          writeReg(24, val);
          syncLogicFlags(val);
          return val;
        }
        if ((fn === 'EEPROM.write' || fn === 'EEPROM.update') && node.args.length >= 2) {
          const addr = Math.max(0, Math.floor(toNum(evalExpr(node.args[0])))) % memSpec.eepromSizeBytes;
          const byteVal = Math.trunc(toNum(evalExpr(node.args[1]))) & 0xff;
          const prevByte = state.eepromWrites[addr] ?? 0xff;
          if (fn === 'EEPROM.write' || prevByte !== byteVal) {
            state.eepromWrites[addr] = byteVal;
            changedEeprom.add(addr);
          }
          writeReg(6, byteVal);
          writeReg(24, byteVal);
          state.statusFlags.T = true;
          return 0;
        }
        if (fn.endsWith('.attach') && node.args.length >= 1) {
          const objName = fn.slice(0, -'.attach'.length);
          const pin = evalPinArg(node.args[0]);
          if (pin) {
            state.vars[`__servoPin_${objName}`] = pin;
            state.pinModes[pin] = 'OUTPUT';
          }
          writeReg(24, 1);
          return 0;
        }
        if (fn.endsWith('.write') && node.args.length >= 1) {
          const objName = fn.slice(0, -'.write'.length);
          const rawPin = state.vars[`__servoPin_${objName}`];
          const pin = typeof rawPin === 'string' && rawPin ? rawPin : null;
          const deg = Math.max(0, Math.min(180, toNum(evalExpr(node.args[0]))));
          if (pin) {
            state.analogOutputs[pin] = Number(((deg / 180) * profile.logicVoltage).toFixed(3));
            state.outputs[pin] = deg > 0;
            state.vars[`__servoAngle_${objName}`] = deg;
            state.vars[`__servoPinDeg_${pin}`] = deg;
          }
          writeReg(24, Math.round(deg));
          syncLogicFlags(deg);
          return deg;
        }
        if (fn.endsWith('.read')) {
          const objName = fn.slice(0, -'.read'.length);
          const deg = toNum(state.vars[`__servoAngle_${objName}`] ?? 90);
          writeReg(24, Math.round(deg));
          return deg;
        }
        if (fn === 'tone' && node.args.length >= 1) {
          const pin = evalPinArg(node.args[0]);
          const freqRaw = node.args[1] ? toNum(evalExpr(node.args[1])) : 1000;
          const freqHz = Number.isFinite(freqRaw) && freqRaw > 0 ? Math.max(20, Math.min(20000, freqRaw)) : 1000;
          if (pin) {
            state.pinModes[pin] = 'OUTPUT';
            state.outputs[pin] = true;
            state.analogOutputs[pin] = Number((profile.logicVoltage * 0.5).toFixed(3));
            state.vars[`__toneFreq_${pin}`] = freqHz;
          }
          return 0;
        }
        if (fn === 'noTone' && node.args.length >= 1) {
          const pin = evalPinArg(node.args[0]);
          if (pin) {
            state.outputs[pin] = false;
            delete state.analogOutputs[pin];
            delete state.vars[`__toneFreq_${pin}`];
          }
          return 0;
        }
        const builtinRes = evalBuiltinMathOrBitCall(fn, () => node.args.map((a) => evalExpr(a)), state.vars);
        if (builtinRes.handled) {
          writeReg(24, toNum(builtinRes.result));
          return builtinRes.result;
        }
        const userFn = params.program.functions?.[fn];
        if (userFn && callDepth < 8) {
          const argValues = node.args.map((a) => evalExpr(a));
          const savedVars: Record<string, number | boolean | string | undefined> = {};
          const savedRet = state.vars.__retVal;
          userFn.params.forEach((pName, pIdx) => {
            savedVars[pName] = state.vars[pName];
            state.vars[pName] = argValues[pIdx] ?? 0;
          });
          state.vars.__retVal = 0;
          callDepth++;
          let fnPc = 0;
          let fnBudget = 200;
          while (fnPc < userFn.instrs.length && fnBudget-- > 0) {
            const fIns = userFn.instrs[fnPc];
            if (fIns.op === 'EXPR') {
              evalExpr(fIns.expr);
              fnPc++;
            } else if (fIns.op === 'JUMP') {
              fnPc = fIns.target;
            } else if (fIns.op === 'JUMP_IF_FALSE') {
              fnPc = toBool(evalExpr(fIns.cond)) ? fnPc + 1 : fIns.target;
            } else if (fIns.op === 'DELAY') {
              const ms = Math.max(0, toNum(evalExpr(fIns.msExpr)));
              if (ms > 0) state.waitUntilMs = Math.max(state.waitUntilMs, simTimeMs + ms);
              fnPc++;
            }
          }
          callDepth--;
          const retResult = state.vars.__retVal ?? 0;
          if (savedRet === undefined) delete state.vars.__retVal;
          else state.vars.__retVal = savedRet;
          userFn.params.forEach((pName) => {
            if (savedVars[pName] === undefined) delete state.vars[pName];
            else state.vars[pName] = savedVars[pName]!;
          });
          writeReg(24, toNum(retResult));
          return retResult;
        }
        const evaluatedArgs = node.args.map((a) => evalExpr(a));
        const peripheralRes = handleMcuPeripheralCall(fn, evaluatedArgs, state.vars);
        if (peripheralRes.handled) {
          return peripheralRes.result;
        }
        return 0;
      }
    }
  };

  let instrBudget = params.singleStep ? 1 : Math.max(1, params.maxInstructions ?? 400);
  let cycleBudget = params.singleStep ? 999 : Math.max(1, params.maxCycles ?? timing.defaultCyclesPerTick);
  let stepCycles = 0;

  const runSegment = (instrs: IrInstr[], isLoop: boolean): 'SETUP_DONE' | 'LOOP_END' | 'YIELD_DELAY' | 'BUDGET_EXHAUSTED' => {
    while (instrBudget > 0 && cycleBudget > 0) {
      if (state.pc >= instrs.length) {
        if (!isLoop) {
          state.setupDone = true;
          state.pc = 0;
          state.segment = 'LOOP';
          state.sp = clampSp(memSpec.sramEnd - frameStep);
          state.pcAddress = computePcAddress(true, 0);
          return 'SETUP_DONE';
        }
        state.pc = 0;
        state.segment = 'LOOP';
        state.sp = clampSp(memSpec.sramEnd - frameStep);
        state.pcAddress = computePcAddress(true, 0);
        writeReg(28, (state.registers[28] ?? 0) + 1);
        return 'LOOP_END';
      }

      const pcNow = state.pc;
      const ins = instrs[pcNow];
      const cost = getInstructionCycleCost(ins, params.boardType);
      const formatted = formatIrInstruction(ins, pcNow, isLoop ? 'LOOP' : 'SETUP', params.boardType);
      state.lastInstrText = `${formatted.segment}[${pcNow}] ${formatted.text}`;
      state.segment = isLoop ? 'LOOP' : 'SETUP';
      state.pcAddress = computePcAddress(isLoop, pcNow);
      state.sp = clampSp(memSpec.sramEnd - (isLoop ? frameStep * 2 : frameStep));
      writeReg(30, state.pcAddress);
      writeReg(31, state.pcAddress >> 8);

      instrBudget--;
      cycleBudget -= cost;
      stepCycles += cost;
      state.cycleCount += cost;
      state.instructionCount += 1;

      if (ins.op === 'EXPR') {
        evalExpr(ins.expr);
        state.pc++;
      } else if (ins.op === 'JUMP') {
        state.pc = ins.target;
        state.sp = clampSp(memSpec.sramEnd - frameStep);
      } else if (ins.op === 'JUMP_IF_FALSE') {
        const cond = toBool(evalExpr(ins.cond));
        state.statusFlags.Z = !cond;
        state.pc = cond ? state.pc + 1 : ins.target;
      } else if (ins.op === 'DELAY') {
        const ms = Math.max(0, toNum(evalExpr(ins.msExpr)));
        state.pc++;
        if (ms > 0) {
          state.waitUntilMs = simTimeMs + ms;
          state.waitRemainingMs = Math.round(ms);
          state.phase = 'DELAY_WAIT';
          state.sp = clampSp(memSpec.sramEnd - frameStep * 3);
          writeReg(29, Math.round(ms));
          state.pcAddress = computePcAddress(isLoop, state.pc);
          return 'YIELD_DELAY';
        }
      }
      state.pcAddress = computePcAddress(isLoop, state.pc);
    }
    return 'BUDGET_EXHAUSTED';
  };

  if (!state.setupDone) {
    state.phase = 'SETUP';
    state.segment = 'SETUP';
    const res = runSegment(params.program.setupInstrs, false);
    if (res === 'YIELD_DELAY' || res === 'BUDGET_EXHAUSTED') {
      state.lastStepCycles = stepCycles;
      const dt = Math.max(0.001, params.dtSec ?? 0.02);
      state.cyclesPerSec = Math.round(stepCycles / dt);
      state.changedRegisters = Array.from(changedRegs).sort((a, b) => a - b);
      state.changedEepromAddrs = Array.from(changedEeprom).sort((a, b) => a - b);
      if (state.halted) state.phase = 'HALTED';
      return state;
    }
  }

  if (params.program.loopInstrs.length > 0 && (!params.singleStep || instrBudget > 0)) {
    state.phase = 'FETCH_EXEC';
    state.segment = 'LOOP';
    runSegment(params.program.loopInstrs, true);
  }

  if (state.halted) {
    state.phase = 'HALTED';
  }
  state.lastStepCycles = stepCycles;
  const dt = Math.max(0.001, params.dtSec ?? 0.02);
  state.cyclesPerSec = Math.round(stepCycles / dt);
  state.changedRegisters = Array.from(changedRegs).sort((a, b) => a - b);
  state.changedEepromAddrs = Array.from(changedEeprom).sort((a, b) => a - b);
  return state;
}

export interface McuCoordinatorConfig {
  id: string;
  boardType: McuBoardType;
  firmware: string;
  revision: number;
  patchMode?: McuPatchMode;
  autoPower?: boolean;
  halted?: boolean;
}

export interface McuCycleInstanceSnapshot {
  id: string;
  boardType: McuBoardType;
  powered: boolean;
  inputs: Record<string, boolean>;
  outputs: Record<string, boolean>;
  analogOutputs: Record<string, number>;
  pinModes: Record<string, McuPinModeSetting>;
  vars: Record<string, number | boolean | string>;
  pc: number;
  pcAddress: number;
  sp: number;
  sramEnd: number;
  registerWidthBits: 8 | 32;
  registers: number[];
  statusFlags: CpuStatusFlags;
  changedRegisters: number[];
  eepromWrites: Record<number, number>;
  changedEepromAddrs: number[];
  setupDone: boolean;
  waitUntilMs: number;
  waitRemainingMs: number;
  booted: boolean;
  revision: number;
  patchMode: McuPatchMode;
  serialBaud: number;
  serialBuffer: string;
  consoleLines: string[];
  firmwareErrors: McuFirmwareDiagnostic[];
  cycleCount: number;
  instructionCount: number;
  lastStepCycles: number;
  cyclesPerSec: number;
  phase: McuCyclePhase;
  segment: 'SETUP' | 'LOOP';
  lastInstrText: string;
  halted: boolean;
  programBytes: number;
  sramBytes: number;
  maxFlashBytes: number;
  maxSramBytes: number;
  disassembly: McuDisasmLine[];
  lastInputVoltages: Record<string, number>;
}

interface McuCoordinatorEntry {
  config: McuCoordinatorConfig;
  compileResult: McuCompileResult;
  disassembly: McuDisasmLine[];
  vm: McuCycleVmState;
  lastInputVoltages: Record<string, number>;
  lastInputs: Record<string, boolean>;
  powered: boolean;
}

/**
 * Pure multi-MCU parallel instruction cycle coordinator.
 * Runs inside the dedicated Web Worker thread in browsers or synchronously in Node/Vitest.
 */
export class McuCycleCoordinator {
  private entries = new Map<string, McuCoordinatorEntry>();

  syncBoard(config: McuCoordinatorConfig): McuCycleInstanceSnapshot {
    const existing = this.entries.get(config.id);
    if (
      existing &&
      existing.config.boardType === config.boardType &&
      existing.config.firmware === config.firmware &&
      existing.config.revision === config.revision
    ) {
      existing.config = { ...config };
      if (config.halted !== undefined) {
        existing.vm.halted = config.halted;
        if (config.halted) existing.vm.phase = 'HALTED';
      }
      if (config.patchMode) {
        existing.vm.patchMode = config.patchMode;
      }
      return this.toSnapshot(existing);
    }

    const compiled = compileMcuFirmware(config.firmware, config.boardType);
    const disasm = compiled.program ? buildProgramDisassembly(compiled.program) : [];
    const patchMode = config.patchMode ?? 'reboot';

    if (!existing) {
      const vm = createInitialCycleVmState(config.revision, patchMode, config.boardType);
      vm.halted = Boolean(config.halted);
      if (!compiled.ok) vm.phase = 'FAULT';
      const entry: McuCoordinatorEntry = {
        config: { ...config },
        compileResult: compiled,
        disassembly: disasm,
        vm,
        lastInputVoltages: {},
        lastInputs: {},
        powered: config.autoPower !== false,
      };
      this.entries.set(config.id, entry);
      return this.toSnapshot(entry);
    }

    // Firmware or revision changed on existing board
    const memSpec = MCU_CPU_MEMORY_SPEC[config.boardType];
    const canHot = patchMode === 'hot' && existing.vm.booted && existing.vm.setupDone && compiled.ok;
    if (!canHot && compiled.ok) {
      existing.vm.setupDone = false;
      existing.vm.pc = 0;
      existing.vm.pcAddress = memSpec.flashBase;
      existing.vm.sp = memSpec.sramEnd;
      existing.vm.waitUntilMs = 0;
      existing.vm.segment = 'SETUP';
      existing.vm.phase = 'SETUP';
    } else if (!compiled.ok) {
      existing.vm.phase = 'FAULT';
    } else if (compiled.program) {
      existing.vm.pc = Math.min(existing.vm.pc, Math.max(0, compiled.program.loopInstrs.length - 1));
      existing.vm.pcAddress =
        memSpec.flashBase +
        (compiled.program.setupInstrs.length + existing.vm.pc) * memSpec.instrStrideBytes;
    }
    existing.vm.patchMode = patchMode;
    if (config.halted !== undefined) {
      existing.vm.halted = config.halted;
    }
    existing.config = { ...config };
    existing.compileResult = compiled;
    existing.disassembly = disasm;
    return this.toSnapshot(existing);
  }

  removeMissing(activeIds: Set<string>) {
    for (const id of this.entries.keys()) {
      if (!activeIds.has(id)) {
        this.entries.delete(id);
      }
    }
  }

  applyPatch(
    mcuId: string,
    patch: FirmwarePatchSpec,
    revision: number,
    patchMode: McuPatchMode = 'hot'
  ): { snapshot: McuCycleInstanceSnapshot | null; patchResult: FirmwarePatchResult | null } {
    const entry = this.entries.get(mcuId);
    if (!entry) return { snapshot: null, patchResult: null };

    const patchResult = applyFirmwarePatch(entry.config.firmware, patch, entry.config.boardType);
    if (!patchResult.compileResult.ok) {
      entry.compileResult = patchResult.compileResult;
      entry.vm.phase = 'FAULT';
      return { snapshot: this.toSnapshot(entry), patchResult };
    }

    entry.config = {
      ...entry.config,
      firmware: patchResult.patchedCode,
      revision,
      patchMode,
    };
    entry.compileResult = patchResult.compileResult;
    entry.disassembly = patchResult.compileResult.program
      ? buildProgramDisassembly(patchResult.compileResult.program)
      : [];

    const memSpec = MCU_CPU_MEMORY_SPEC[entry.config.boardType];
    if (patchMode === 'reboot') {
      entry.vm.setupDone = false;
      entry.vm.pc = 0;
      entry.vm.pcAddress = memSpec.flashBase;
      entry.vm.sp = memSpec.sramEnd;
      entry.vm.waitUntilMs = 0;
      entry.vm.segment = 'SETUP';
      entry.vm.phase = 'SETUP';
    } else if (patchResult.compileResult.program) {
      entry.vm.pc = Math.min(
        entry.vm.pc,
        Math.max(0, patchResult.compileResult.program.loopInstrs.length - 1)
      );
      entry.vm.pcAddress =
        memSpec.flashBase +
        (patchResult.compileResult.program.setupInstrs.length + entry.vm.pc) * memSpec.instrStrideBytes;
    }
    entry.vm.revision = revision;
    entry.vm.patchMode = patchMode;
    const progB = patchResult.compileResult.programBytes;
    entry.vm.consoleLines = [
      ...entry.vm.consoleLines.slice(-248),
      patchMode === 'hot'
        ? `[HOT-PATCH rev #${revision}] Live patched ${progB}B without reset`
        : `[FLASH rev #${revision}] Uploaded ${progB}B Flash · rebooted`,
    ];

    return { snapshot: this.toSnapshot(entry), patchResult };
  }

  stepAll(
    inputsByMcu: Record<string, { inputVoltages: Record<string, number>; powered: boolean }>,
    dtSec: number,
    simTimeMs: number
  ): Record<string, McuCycleInstanceSnapshot> {
    const result: Record<string, McuCycleInstanceSnapshot> = {};
    for (const [id, entry] of this.entries.entries()) {
      const inp = inputsByMcu[id];
      const inputVoltages = inp?.inputVoltages ?? entry.lastInputVoltages;
      const powered = inp?.powered ?? entry.powered;
      entry.lastInputVoltages = { ...inputVoltages };
      entry.powered = powered;

      const profile = BOARD_PROFILES[entry.config.boardType];
      const nextInputs: Record<string, boolean> = {};
      for (const pin of profile.gpioPins) {
        const rawV = inputVoltages[pin];
        const effV =
          rawV !== undefined
            ? rawV
            : entry.vm.pinModes[pin] === 'INPUT_PULLUP'
              ? profile.logicVoltage
              : 0;
        nextInputs[pin] = powered && effV >= profile.logicHighThresholdV;
      }
      entry.lastInputs = nextInputs;

      if (!entry.compileResult.program) {
        entry.vm.phase = powered ? 'FAULT' : 'UNPOWERED';
        result[id] = this.toSnapshot(entry);
        continue;
      }

      entry.vm = executeMcuCycleSlice({
        program: entry.compileResult.program,
        boardType: entry.config.boardType,
        revision: entry.config.revision,
        patchMode: entry.config.patchMode ?? 'reboot',
        inputVoltages,
        simTimeSec: simTimeMs / 1000,
        dtSec,
        powered,
        advanceState: true,
        halted: entry.vm.halted,
        prevVm: entry.vm,
      });

      result[id] = this.toSnapshot(entry);
    }
    return result;
  }

  stepSingleInstruction(
    mcuId: string,
    simTimeMs: number,
    inputVoltagesOverride?: Record<string, number>
  ): McuCycleInstanceSnapshot | null {
    const entry = this.entries.get(mcuId);
    if (!entry) return null;
    if (inputVoltagesOverride) {
      entry.lastInputVoltages = { ...inputVoltagesOverride };
    }
    if (!entry.compileResult.program) {
      entry.vm.phase = 'FAULT';
      return this.toSnapshot(entry);
    }
    entry.vm = executeMcuCycleSlice({
      program: entry.compileResult.program,
      boardType: entry.config.boardType,
      revision: entry.config.revision,
      patchMode: entry.config.patchMode ?? 'reboot',
      inputVoltages: entry.lastInputVoltages,
      simTimeSec: simTimeMs / 1000,
      dtSec: 0.02,
      powered: entry.powered,
      advanceState: true,
      halted: entry.vm.halted,
      singleStep: true,
      prevVm: entry.vm,
    });
    return this.toSnapshot(entry);
  }

  setHalted(mcuId: string, halted: boolean): McuCycleInstanceSnapshot | null {
    const entry = this.entries.get(mcuId);
    if (!entry) return null;
    entry.config.halted = halted;
    entry.vm.halted = halted;
    if (halted) {
      entry.vm.phase = 'HALTED';
    } else if (entry.compileResult.program) {
      entry.vm.phase = entry.vm.setupDone ? 'FETCH_EXEC' : 'SETUP';
    }
    return this.toSnapshot(entry);
  }

  clearSerial(mcuId: string): McuCycleInstanceSnapshot | null {
    const entry = this.entries.get(mcuId);
    if (!entry) return null;
    entry.vm.serialBuffer = '';
    entry.vm.consoleLines = [];
    return this.toSnapshot(entry);
  }

  hardResetBoard(mcuId: string, simTimeMs = 0): McuCycleInstanceSnapshot | null {
    const entry = this.entries.get(mcuId);
    if (!entry) return null;
    const prevLines = entry.vm.consoleLines ?? [];
    const eeprom = entry.vm.eepromWrites ? { ...entry.vm.eepromWrites } : {};
    const memSpec = MCU_CPU_MEMORY_SPEC[entry.config.boardType];
    entry.vm = createInitialCycleVmState(
      entry.config.revision,
      entry.config.patchMode ?? 'reboot',
      entry.config.boardType
    );
    entry.vm.booted = true;
    entry.vm.eepromWrites = eeprom;
    entry.vm.halted = Boolean(entry.config.halted);
    entry.vm.phase = 'RESET';
    entry.vm.lastInstrText = 'RST';
    entry.vm.consoleLines = [
      ...prevLines.slice(-248),
      `[${(simTimeMs / 1000).toFixed(2)}s] [HARD RESET] EN/RST signal pulse -> PC reset to 0x${memSpec.flashBase.toString(16)}`,
    ];
    return this.toSnapshot(entry);
  }

  getSnapshot(mcuId: string): McuCycleInstanceSnapshot | null {
    const entry = this.entries.get(mcuId);
    return entry ? this.toSnapshot(entry) : null;
  }

  getAllSnapshots(): Record<string, McuCycleInstanceSnapshot> {
    const out: Record<string, McuCycleInstanceSnapshot> = {};
    for (const [id, entry] of this.entries.entries()) {
      out[id] = this.toSnapshot(entry);
    }
    return out;
  }

  reset() {
    for (const entry of this.entries.values()) {
      entry.vm = createInitialCycleVmState(
        entry.config.revision,
        entry.config.patchMode ?? 'reboot',
        entry.config.boardType
      );
      entry.vm.halted = Boolean(entry.config.halted);
    }
  }

  private toSnapshot(entry: McuCoordinatorEntry): McuCycleInstanceSnapshot {
    const profile = BOARD_PROFILES[entry.config.boardType];
    return {
      id: entry.config.id,
      boardType: entry.config.boardType,
      powered: entry.powered,
      inputs: { ...entry.lastInputs },
      outputs: { ...entry.vm.outputs },
      analogOutputs: { ...entry.vm.analogOutputs },
      pinModes: { ...entry.vm.pinModes },
      vars: { ...entry.vm.vars },
      pc: entry.vm.pc,
      pcAddress: entry.vm.pcAddress,
      sp: entry.vm.sp,
      sramEnd: entry.vm.sramEnd,
      registerWidthBits: entry.vm.registerWidthBits,
      registers: [...entry.vm.registers],
      statusFlags: { ...entry.vm.statusFlags },
      changedRegisters: [...entry.vm.changedRegisters],
      eepromWrites: { ...entry.vm.eepromWrites },
      changedEepromAddrs: [...entry.vm.changedEepromAddrs],
      setupDone: entry.vm.setupDone,
      waitUntilMs: entry.vm.waitUntilMs,
      waitRemainingMs: entry.vm.waitRemainingMs,
      booted: entry.vm.booted,
      revision: entry.vm.revision,
      patchMode: entry.vm.patchMode,
      serialBaud: entry.vm.serialBaud ?? 0,
      serialBuffer: entry.vm.serialBuffer,
      consoleLines: [...entry.vm.consoleLines],
      firmwareErrors: [...entry.compileResult.errors],
      cycleCount: entry.vm.cycleCount,
      instructionCount: entry.vm.instructionCount,
      lastStepCycles: entry.vm.lastStepCycles,
      cyclesPerSec: entry.vm.cyclesPerSec,
      phase: entry.vm.phase,
      segment: entry.vm.segment,
      lastInstrText: entry.vm.lastInstrText,
      halted: entry.vm.halted,
      programBytes: entry.compileResult.programBytes,
      sramBytes: entry.compileResult.sramBytes,
      maxFlashBytes: profile.maxFlashBytes,
      maxSramBytes: profile.maxSramBytes,
      disassembly: entry.disassembly,
      lastInputVoltages: { ...entry.lastInputVoltages },
    };
  }
}
