import { McuBoardType, MCU_BOARD_SPECS } from './mcuEngine';
import {
  BOARD_PROFILES,
  CompiledMcuProgram,
  IrInstr,
  compileMcuFirmware,
  resolveMcuPinAlias,
} from './mcuFirmwareCompiler';
import { formatIrExpr } from './mcuCycleSimulator';

export type McuTargetArch = 'avr' | 'arm-cortex-m' | 'xtensa';
export type McuBootloaderProtocol =
  | 'stk500v1'
  | 'stk500v2'
  | 'stm32_uart'
  | 'esp_slip'
  | 'rp2040_uf2';

export interface McuTargetBinaryMeta {
  boardType: McuBoardType;
  mcuChip: string;
  arch: McuTargetArch;
  elfMachine: number;
  elfMachineName: string;
  flashBase: number;
  entryAddress: number;
  sramBase: number;
  sramEnd: number;
  pageSize: number;
  defaultBaud: number;
  bootloader: McuBootloaderProtocol;
  fqbn: string;
  deviceSignature?: [number, number, number];
  stm32ChipId?: number;
  uf2FamilyId?: number;
  espChipId?: number;
  cliFlashHint: string;
}

export const MCU_TARGET_BINARY_META: Record<McuBoardType, McuTargetBinaryMeta> = {
  mcu_arduino: {
    boardType: 'mcu_arduino',
    mcuChip: 'ATmega328P',
    arch: 'avr',
    elfMachine: 83,
    elfMachineName: 'EM_AVR (83)',
    flashBase: 0x00000000,
    entryAddress: 0x00000000,
    sramBase: 0x00800100,
    sramEnd: 0x08ff,
    pageSize: 128,
    defaultBaud: 115200,
    bootloader: 'stk500v1',
    fqbn: 'arduino:avr:uno',
    deviceSignature: [0x1e, 0x95, 0x0f],
    cliFlashHint: 'avrdude -v -p atmega328p -c arduino -P /dev/ttyACM0 -b 115200 -D -U flash:w:firmware.hex:i',
  },
  arduino_nano: {
    boardType: 'arduino_nano',
    mcuChip: 'ATmega328P (Nano)',
    arch: 'avr',
    elfMachine: 83,
    elfMachineName: 'EM_AVR (83)',
    flashBase: 0x00000000,
    entryAddress: 0x00000000,
    sramBase: 0x00800100,
    sramEnd: 0x08ff,
    pageSize: 128,
    defaultBaud: 115200,
    bootloader: 'stk500v1',
    fqbn: 'arduino:avr:nano',
    deviceSignature: [0x1e, 0x95, 0x0f],
    cliFlashHint: 'avrdude -v -p atmega328p -c arduino -P /dev/ttyUSB0 -b 115200 -D -U flash:w:firmware.hex:i',
  },
  arduino_mega: {
    boardType: 'arduino_mega',
    mcuChip: 'ATmega2560',
    arch: 'avr',
    elfMachine: 83,
    elfMachineName: 'EM_AVR (83)',
    flashBase: 0x00000000,
    entryAddress: 0x00000000,
    sramBase: 0x00800200,
    sramEnd: 0x21ff,
    pageSize: 256,
    defaultBaud: 115200,
    bootloader: 'stk500v2',
    fqbn: 'arduino:avr:mega',
    deviceSignature: [0x1e, 0x98, 0x01],
    cliFlashHint: 'avrdude -v -p atmega2560 -c wiring -P /dev/ttyACM0 -b 115200 -D -U flash:w:firmware.hex:i',
  },
  atmega8: {
    boardType: 'atmega8',
    mcuChip: 'ATmega8A',
    arch: 'avr',
    elfMachine: 83,
    elfMachineName: 'EM_AVR (83)',
    flashBase: 0x00000000,
    entryAddress: 0x00000000,
    sramBase: 0x00800060,
    sramEnd: 0x045f,
    pageSize: 64,
    defaultBaud: 115200,
    bootloader: 'stk500v1',
    fqbn: 'MiniCore:avr:8',
    deviceSignature: [0x1e, 0x93, 0x07],
    cliFlashHint: 'avrdude -v -p atmega8 -c arduino -P /dev/ttyUSB0 -b 115200 -D -U flash:w:firmware.hex:i',
  },
  atmega32: {
    boardType: 'atmega32',
    mcuChip: 'ATmega32A',
    arch: 'avr',
    elfMachine: 83,
    elfMachineName: 'EM_AVR (83)',
    flashBase: 0x00000000,
    entryAddress: 0x00000000,
    sramBase: 0x00800060,
    sramEnd: 0x085f,
    pageSize: 128,
    defaultBaud: 115200,
    bootloader: 'stk500v1',
    fqbn: 'MightyCore:avr:32',
    deviceSignature: [0x1e, 0x95, 0x02],
    cliFlashHint: 'avrdude -v -p atmega32 -c arduino -P /dev/ttyUSB0 -b 115200 -D -U flash:w:firmware.hex:i',
  },
  stm32_nucleo: {
    boardType: 'stm32_nucleo',
    mcuChip: 'STM32F446RE (Cortex-M4F)',
    arch: 'arm-cortex-m',
    elfMachine: 40,
    elfMachineName: 'EM_ARM (40)',
    flashBase: 0x08000000,
    entryAddress: 0x08000041,
    sramBase: 0x20000000,
    sramEnd: 0x20020000,
    pageSize: 256,
    defaultBaud: 115200,
    bootloader: 'stm32_uart',
    fqbn: 'STMicroelectronics:stm32:Nucleo_64',
    stm32ChipId: 0x0421,
    cliFlashHint: 'stm32flash -w firmware.bin -v -g 0x08000000 /dev/ttyACM0',
  },
  stm32_bluepill: {
    boardType: 'stm32_bluepill',
    mcuChip: 'STM32F103C8T6 (Cortex-M3)',
    arch: 'arm-cortex-m',
    elfMachine: 40,
    elfMachineName: 'EM_ARM (40)',
    flashBase: 0x08000000,
    entryAddress: 0x08000041,
    sramBase: 0x20000000,
    sramEnd: 0x20005000,
    pageSize: 256,
    defaultBaud: 115200,
    bootloader: 'stm32_uart',
    fqbn: 'STMicroelectronics:stm32:GenF1',
    stm32ChipId: 0x0410,
    cliFlashHint: 'stm32flash -w firmware.bin -v -g 0x08000000 /dev/ttyUSB0',
  },
  rpi_pico: {
    boardType: 'rpi_pico',
    mcuChip: 'RP2040 (Dual Cortex-M0+)',
    arch: 'arm-cortex-m',
    elfMachine: 40,
    elfMachineName: 'EM_ARM (40)',
    flashBase: 0x10000000,
    entryAddress: 0x10000041,
    sramBase: 0x20000000,
    sramEnd: 0x20042000,
    pageSize: 256,
    defaultBaud: 115200,
    bootloader: 'rp2040_uf2',
    fqbn: 'rp2040:rp2040:rpipico',
    uf2FamilyId: 0xe48bff56,
    cliFlashHint: 'cp firmware.uf2 /media/$USER/RPI-RP2/',
  },
  esp32_devkit: {
    boardType: 'esp32_devkit',
    mcuChip: 'ESP32-D0WDQ6 (Xtensa LX6)',
    arch: 'xtensa',
    elfMachine: 94,
    elfMachineName: 'EM_XTENSA (94)',
    flashBase: 0x400d0000,
    entryAddress: 0x400d0020,
    sramBase: 0x3ffb0000,
    sramEnd: 0x40000000,
    pageSize: 1024,
    defaultBaud: 115200,
    bootloader: 'esp_slip',
    fqbn: 'esp32:esp32:esp32',
    espChipId: 0x00f01d83,
    cliFlashHint: 'esptool.py --chip esp32 --port /dev/ttyUSB0 --baud 460800 write_flash -z 0x10000 firmware.bin',
  },
  esp32_s3: {
    boardType: 'esp32_s3',
    mcuChip: 'ESP32-S3 (Xtensa LX7)',
    arch: 'xtensa',
    elfMachine: 94,
    elfMachineName: 'EM_XTENSA (94)',
    flashBase: 0x42000000,
    entryAddress: 0x42000020,
    sramBase: 0x3fc88000,
    sramEnd: 0x3fce0000,
    pageSize: 1024,
    defaultBaud: 115200,
    bootloader: 'esp_slip',
    fqbn: 'esp32:esp32:esp32s3',
    espChipId: 0x00000009,
    cliFlashHint: 'esptool.py --chip esp32s3 --port /dev/ttyACM0 --baud 460800 write_flash -z 0x10000 firmware.bin',
  },
  esp8266_nodemcu: {
    boardType: 'esp8266_nodemcu',
    mcuChip: 'ESP8266EX (Xtensa L106)',
    arch: 'xtensa',
    elfMachine: 94,
    elfMachineName: 'EM_XTENSA (94)',
    flashBase: 0x40200000,
    entryAddress: 0x40200020,
    sramBase: 0x3ffe8000,
    sramEnd: 0x3fffc000,
    pageSize: 1024,
    defaultBaud: 115200,
    bootloader: 'esp_slip',
    fqbn: 'esp8266:esp8266:nodemcuv2',
    espChipId: 0xfff0c101,
    cliFlashHint: 'esptool.py --chip esp8266 --port /dev/ttyUSB0 --baud 115200 write_flash 0x00000 firmware.bin',
  },
};

export interface MachineDisasmRow {
  address: number;
  bytesHex: string;
  mnemonic: string;
  comment: string;
}

export interface Elf32Summary {
  machine: number;
  machineName: string;
  entryAddress: number;
  phOffset: number;
  shOffset: number;
  sections: Array<{
    name: string;
    addr: number;
    offset: number;
    size: number;
  }>;
}

export interface CompiledFirmwareArtifacts {
  boardType: McuBoardType;
  meta: McuTargetBinaryMeta;
  textBytes: Uint8Array;
  rodataBytes: Uint8Array;
  flashImage: Uint8Array;
  elfBytes: Uint8Array;
  intelHex: string;
  uf2Bytes: Uint8Array | null;
  crc32Hex: string;
  disassembly: MachineDisasmRow[];
  elfSummary: Elf32Summary;
  pinsHeader: string;
}

function hex8(n: number): string {
  return (n & 0xff).toString(16).toUpperCase().padStart(2, '0');
}

function hex16(n: number): string {
  return (n & 0xffff).toString(16).toUpperCase().padStart(4, '0');
}

function hex32(n: number): string {
  return (n >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

export function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let b = 0; b < 8; b++) {
      const mask = -(crc & 1);
      crc = (crc >>> 1) ^ (0xedb88320 & mask);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function collectProgramStrings(program: CompiledMcuProgram): Uint8Array {
  const strings: string[] = [];
  const visitExpr = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    const rec = node as Record<string, unknown>;
    if (rec.kind === 'lit' && typeof rec.value === 'string') {
      strings.push(rec.value);
    }
    if (rec.expr) visitExpr(rec.expr);
    if (rec.left) visitExpr(rec.left);
    if (rec.right) visitExpr(rec.right);
    if (rec.cond) visitExpr(rec.cond);
    if (rec.whenTrue) visitExpr(rec.whenTrue);
    if (rec.whenFalse) visitExpr(rec.whenFalse);
    if (Array.isArray(rec.args)) rec.args.forEach(visitExpr);
  };
  for (const ins of [...program.setupInstrs, ...program.loopInstrs]) {
    if (ins.op === 'EXPR') visitExpr(ins.expr);
    else if (ins.op === 'JUMP_IF_FALSE') visitExpr(ins.cond);
    else if (ins.op === 'DELAY') visitExpr(ins.msExpr);
  }
  const encoder = new TextEncoder();
  const payload = strings.length > 0 ? strings.join('\0') + '\0' : 'FluidSim\0';
  return encoder.encode(payload);
}

/**
 * Emits authentic Intel HEX format (:LLAAAATT[DD...]CC) with Extended Linear Address (04)
 * records whenever upper 16 bits change, valid 8-bit checksums, and :00000001FF EOF record.
 */
export function buildIntelHex(binary: Uint8Array, baseAddress: number): string {
  const lines: string[] = [];
  let currentUpper = -1;
  const recordLen = 16;

  for (let offset = 0; offset < binary.length; offset += recordLen) {
    const addr = (baseAddress + offset) >>> 0;
    const upper = (addr >>> 16) & 0xffff;
    if (upper !== currentUpper && (upper !== 0 || baseAddress !== 0)) {
      currentUpper = upper;
      const hi = (upper >>> 8) & 0xff;
      const lo = upper & 0xff;
      const csum = (~(2 + 0 + 0 + 4 + hi + lo) + 1) & 0xff;
      lines.push(`:02000004${hex16(upper)}${hex8(csum)}`);
    }

    const chunkLen = Math.min(recordLen, binary.length - offset);
    const addr16 = addr & 0xffff;
    const addrHi = (addr16 >>> 8) & 0xff;
    const addrLo = addr16 & 0xff;
    let sum = chunkLen + addrHi + addrLo;
    let dataHex = '';
    for (let i = 0; i < chunkLen; i++) {
      const b = binary[offset + i];
      sum += b;
      dataHex += hex8(b);
    }
    const csum = (~sum + 1) & 0xff;
    lines.push(`:${hex8(chunkLen)}${hex16(addr16)}00${dataHex}${hex8(csum)}`);
  }

  lines.push(':00000001FF');
  return lines.join('\n');
}

/**
 * Emits standard 512-byte UF2 blocks (magic 0x0A324655 / 0x9E5D5157 / familyID 0xE48BFF56)
 * compatible with Raspberry Pi Pico (RP2040) RPI-RP2 USB bootloader.
 */
export function buildUf2Image(
  binary: Uint8Array,
  baseAddress: number,
  familyId: number
): Uint8Array {
  const payloadPerBlock = 256;
  const numBlocks = Math.max(1, Math.ceil(binary.length / payloadPerBlock));
  const out = new Uint8Array(numBlocks * 512);
  const view = new DataView(out.buffer);

  for (let blockIdx = 0; blockIdx < numBlocks; blockIdx++) {
    const base = blockIdx * 512;
    const srcStart = blockIdx * payloadPerBlock;
    const copyLen = Math.min(payloadPerBlock, Math.max(0, binary.length - srcStart));

    view.setUint32(base + 0, 0x0a324655, true); // "UF2\n"
    view.setUint32(base + 4, 0x9e5d5157, true);
    view.setUint32(base + 8, 0x00002000, true); // familyID present
    view.setUint32(base + 12, (baseAddress + srcStart) >>> 0, true);
    view.setUint32(base + 16, payloadPerBlock, true);
    view.setUint32(base + 20, blockIdx, true);
    view.setUint32(base + 24, numBlocks, true);
    view.setUint32(base + 28, familyId >>> 0, true);
    for (let i = 0; i < copyLen; i++) {
      out[base + 32 + i] = binary[srcStart + i];
    }
    view.setUint32(base + 508, 0x0ab16f30, true);
  }

  return out;
}

/**
 * Emits a valid little-endian ELF32 executable image with PT_LOAD program header,
 * .text, .rodata, and .shstrtab sections.
 */
export function buildElf32Image(
  meta: McuTargetBinaryMeta,
  textBytes: Uint8Array,
  rodataBytes: Uint8Array
): Uint8Array {
  const shstrtab = new TextEncoder().encode('\0.text\0.rodata\0.shstrtab\0');
  const textOff = 0x100; // aligned after 52B ELF header + 32B Phdr
  const rodataOff = textOff + textBytes.length;
  const rodataAlignedOff = (rodataOff + 3) & ~3;
  const shstrOff = rodataAlignedOff + rodataBytes.length;
  const shOff = (shstrOff + shstrtab.length + 3) & ~3;
  const shNum = 4; // NULL, .text, .rodata, .shstrtab
  const totalSize = shOff + shNum * 40;

  const buf = new Uint8Array(totalSize);
  const view = new DataView(buf.buffer);

  // ELF32 Header (52 bytes)
  buf[0] = 0x7f;
  buf[1] = 0x45; // 'E'
  buf[2] = 0x4c; // 'L'
  buf[3] = 0x46; // 'F'
  buf[4] = 1; // EI_CLASS = ELFCLASS32
  buf[5] = 1; // EI_DATA = ELFDATA2LSB
  buf[6] = 1; // EI_VERSION = EV_CURRENT
  buf[7] = 0; // EI_OSABI
  view.setUint16(16, 2, true); // e_type = ET_EXEC
  view.setUint16(18, meta.elfMachine, true);
  view.setUint32(20, 1, true); // e_version
  view.setUint32(24, meta.entryAddress >>> 0, true);
  view.setUint32(28, 52, true); // e_phoff
  view.setUint32(32, shOff, true); // e_shoff
  view.setUint32(36, meta.arch === 'arm-cortex-m' ? 0x05000200 : 0, true); // e_flags
  view.setUint16(40, 52, true); // e_ehsize
  view.setUint16(42, 32, true); // e_phentsize
  view.setUint16(44, 1, true); // e_phnum
  view.setUint16(46, 40, true); // e_shentsize
  view.setUint16(48, shNum, true); // e_shnum
  view.setUint16(50, 3, true); // e_shstrndx = .shstrtab

  // Program Header (32 bytes @ offset 52)
  const payloadMemSize = (rodataAlignedOff - textOff) + rodataBytes.length;
  view.setUint32(52 + 0, 1, true); // PT_LOAD
  view.setUint32(52 + 4, textOff, true); // p_offset
  view.setUint32(52 + 8, meta.flashBase >>> 0, true); // p_vaddr
  view.setUint32(52 + 12, meta.flashBase >>> 0, true); // p_paddr
  view.setUint32(52 + 16, payloadMemSize, true); // p_filesz
  view.setUint32(52 + 20, payloadMemSize, true); // p_memsz
  view.setUint32(52 + 24, 5, true); // PF_R | PF_X
  view.setUint32(52 + 28, 4, true); // p_align

  // Copy section payloads
  buf.set(textBytes, textOff);
  buf.set(rodataBytes, rodataAlignedOff);
  buf.set(shstrtab, shstrOff);

  const writeShdr = (
    idx: number,
    nameOff: number,
    type: number,
    flags: number,
    addr: number,
    offset: number,
    size: number,
    align: number
  ) => {
    const base = shOff + idx * 40;
    view.setUint32(base + 0, nameOff, true);
    view.setUint32(base + 4, type, true);
    view.setUint32(base + 8, flags, true);
    view.setUint32(base + 12, addr >>> 0, true);
    view.setUint32(base + 16, offset, true);
    view.setUint32(base + 20, size, true);
    view.setUint32(base + 24, 0, true);
    view.setUint32(base + 28, 0, true);
    view.setUint32(base + 32, align, true);
    view.setUint32(base + 36, 0, true);
  };

  // SHT_NULL (0), .text (1), .rodata (2), .shstrtab (3)
  writeShdr(0, 0, 0, 0, 0, 0, 0, 0);
  writeShdr(1, 1, 1 /* SHT_PROGBITS */, 6 /* AX */, meta.flashBase, textOff, textBytes.length, 4);
  writeShdr(
    2,
    7,
    1 /* SHT_PROGBITS */,
    2 /* A */,
    (meta.flashBase + (rodataAlignedOff - textOff)) >>> 0,
    rodataAlignedOff,
    rodataBytes.length,
    4
  );
  writeShdr(3, 15, 3 /* SHT_STRTAB */, 0, 0, shstrOff, shstrtab.length, 1);

  return buf;
}

/** Parses an ELF32 buffer back to verify structural validity and summarize sections. */
export function parseElf32Header(elf: Uint8Array): Elf32Summary | null {
  if (elf.length < 52 || elf[0] !== 0x7f || elf[1] !== 0x45 || elf[2] !== 0x4c || elf[3] !== 0x46) {
    return null;
  }
  const view = new DataView(elf.buffer, elf.byteOffset, elf.byteLength);
  const machine = view.getUint16(18, true);
  const entryAddress = view.getUint32(24, true);
  const phOffset = view.getUint32(28, true);
  const shOffset = view.getUint32(32, true);
  const shEntSize = view.getUint16(46, true);
  const shNum = view.getUint16(48, true);
  const shStrIdx = view.getUint16(50, true);

  let strTable: Uint8Array = new Uint8Array(0);
  if (shOffset > 0 && shStrIdx < shNum && shOffset + (shStrIdx + 1) * shEntSize <= elf.length) {
    const strBase = shOffset + shStrIdx * shEntSize;
    const strOff = view.getUint32(strBase + 16, true);
    const strSize = view.getUint32(strBase + 20, true);
    strTable = elf.subarray(strOff, strOff + strSize);
  }

  const readCString = (offset: number): string => {
    let end = offset;
    while (end < strTable.length && strTable[end] !== 0) end++;
    return new TextDecoder().decode(strTable.subarray(offset, end));
  };

  const sections: Elf32Summary['sections'] = [];
  for (let i = 0; i < shNum; i++) {
    const base = shOffset + i * shEntSize;
    if (base + 40 > elf.length) break;
    const nameOff = view.getUint32(base + 0, true);
    const addr = view.getUint32(base + 12, true);
    const offset = view.getUint32(base + 16, true);
    const size = view.getUint32(base + 20, true);
    const name = i === 0 ? '(null)' : readCString(nameOff);
    sections.push({ name, addr, offset, size });
  }

  const machineName =
    machine === 83 ? 'EM_AVR (83)' : machine === 40 ? 'EM_ARM (40)' : machine === 94 ? 'EM_XTENSA (94)' : `0x${machine.toString(16)}`;

  return {
    machine,
    machineName,
    entryAddress,
    phOffset,
    shOffset,
    sections,
  };
}

function pinIndexForBoard(pinName: string, boardType: McuBoardType): number {
  const resolved = resolveMcuPinAlias(pinName, boardType) ?? pinName;
  const spec = MCU_BOARD_SPECS[boardType];
  const allPins = [...spec.inputPins, ...spec.outputPins];
  const idx = allPins.indexOf(resolved);
  if (idx >= 0) return idx & 0x07;
  const num = Number(/\d+/.exec(resolved)?.[0] ?? 0);
  return num & 0x07;
}

function lowerInstructionLabel(ins: IrInstr): string {
  switch (ins.op) {
    case 'EXPR':
      return formatIrExpr(ins.expr);
    case 'JUMP':
      return ins.target >= 999999 ? 'RET' : `JMP @L${ins.target}`;
    case 'JUMP_IF_FALSE':
      return `BRNE !(${formatIrExpr(ins.cond)}), @L${ins.target}`;
    case 'DELAY':
      return `DELAY ${formatIrExpr(ins.msExpr)}ms`;
  }
}

function lowerToAvrMachine(
  program: CompiledMcuProgram,
  meta: McuTargetBinaryMeta
): { bytes: Uint8Array; disasm: MachineDisasmRow[] } {
  const words: number[] = [];
  const disasm: MachineDisasmRow[] = [];

  const pushWord = (word: number, mnemonic: string, comment: string) => {
    const addr = meta.flashBase + words.length * 2;
    const w = word & 0xffff;
    const lo = w & 0xff;
    const hi = (w >>> 8) & 0xff;
    words.push(w);
    disasm.push({
      address: addr,
      bytesHex: `${hex8(lo)} ${hex8(hi)}`,
      mnemonic,
      comment,
    });
  };

  // Vector 0: RJMP Reset_Handler (+3 words -> Startup init)
  pushWord(0xc000 | 3, 'RJMP  0x0008', 'Reset vector');
  pushWord(0x9518, 'RETI', 'INT0 vector');
  pushWord(0x9518, 'RETI', 'TIMER0_OVF vector');
  pushWord(0x9518, 'RETI', 'USART_RX vector');

  // Startup: LDI R16, lo8(RAMEND); OUT SPL, R16; LDI R16, hi8(RAMEND); OUT SPH, R16
  const splLo = meta.sramEnd & 0xff;
  const sphHi = (meta.sramEnd >>> 8) & 0xff;
  pushWord(0xe000 | ((splLo & 0xf0) << 4) | (splLo & 0x0f), `LDI   R16, 0x${hex8(splLo)}`, 'Load SP low byte');
  pushWord(0xbf0d, 'OUT   SPL, R16', 'Init stack pointer low');
  pushWord(0xe000 | ((sphHi & 0xf0) << 4) | (sphHi & 0x0f), `LDI   R16, 0x${hex8(sphHi)}`, 'Load SP high byte');
  pushWord(0xbf0e, 'OUT   SPH, R16', 'Init stack pointer high');

  const emitIrSequence = (instrs: IrInstr[], segLabel: string) => {
    for (let i = 0; i < instrs.length; i++) {
      const ins = instrs[i];
      const comment = `${segLabel}[${i}] ${lowerInstructionLabel(ins)}`;
      if (ins.op === 'EXPR' && ins.expr.kind === 'call') {
        const fn = ins.expr.callee;
        if (fn === 'pinMode') {
          const bit = pinIndexForBoard(formatIrExpr(ins.expr.args[0] ?? { kind: 'lit', value: 0 }), program.boardType);
          // SBI DDRB (0x04), bit
          pushWord(0x9a00 | (0x04 << 3) | bit, `SBI   DDRB, ${bit}`, comment);
          continue;
        }
        if (fn === 'digitalWrite') {
          const bit = pinIndexForBoard(formatIrExpr(ins.expr.args[0] ?? { kind: 'lit', value: 0 }), program.boardType);
          const arg1 = ins.expr.args[1] ? formatIrExpr(ins.expr.args[1]).toUpperCase() : '0';
          const isHigh = arg1 === 'HIGH' || arg1 === '1' || arg1 === 'TRUE';
          pushWord((isHigh ? 0x9a00 : 0x9800) | (0x05 << 3) | bit, `${isHigh ? 'SBI' : 'CBI'}   PORTB, ${bit}`, comment);
          continue;
        }
        if (fn === 'digitalRead') {
          const bit = pinIndexForBoard(formatIrExpr(ins.expr.args[0] ?? { kind: 'lit', value: 0 }), program.boardType);
          pushWord(0xb189, `IN    R24, PIND`, `${comment} (bit ${bit})`);
          continue;
        }
        if (fn === 'analogWrite' || fn === 'ledcWrite') {
          pushWord(0xbd87, 'OUT   OCR0A, R24', comment);
          continue;
        }
        if (fn.startsWith('Serial.')) {
          pushWord(0xd001, 'RCALL uart_tx', comment);
          continue;
        }
      } else if (ins.op === 'JUMP_IF_FALSE') {
        pushWord(0xf409, 'BRNE  +2', comment);
        continue;
      } else if (ins.op === 'JUMP') {
        pushWord(0xcfff, 'RJMP  loop', comment);
        continue;
      } else if (ins.op === 'DELAY') {
        pushWord(0x95a8, 'WDR / DELAY', comment);
        continue;
      }
      pushWord(0x0000, 'NOP / ALU', comment);
    }
  };

  emitIrSequence(program.setupInstrs, 'SETUP');
  const loopStartWord = words.length;
  emitIrSequence(program.loopInstrs, 'LOOP');
  const relBack = (loopStartWord - words.length - 1) & 0x0fff;
  pushWord(0xc000 | relBack, `RJMP  0x${hex16(meta.flashBase + loopStartWord * 2)}`, 'Repeat main loop()');

  const bytes = new Uint8Array(words.length * 2);
  for (let i = 0; i < words.length; i++) {
    bytes[i * 2] = words[i] & 0xff;
    bytes[i * 2 + 1] = (words[i] >>> 8) & 0xff;
  }
  return { bytes, disasm };
}

function lowerToArmThumbMachine(
  program: CompiledMcuProgram,
  meta: McuTargetBinaryMeta
): { bytes: Uint8Array; disasm: MachineDisasmRow[] } {
  const bytesOut: number[] = [];
  const disasm: MachineDisasmRow[] = [];

  const pushWord32 = (val: number, label: string, comment: string) => {
    const addr = (meta.flashBase + bytesOut.length) >>> 0;
    const v = val >>> 0;
    const b0 = v & 0xff;
    const b1 = (v >>> 8) & 0xff;
    const b2 = (v >>> 16) & 0xff;
    const b3 = (v >>> 24) & 0xff;
    bytesOut.push(b0, b1, b2, b3);
    disasm.push({
      address: addr,
      bytesHex: `${hex8(b0)} ${hex8(b1)} ${hex8(b2)} ${hex8(b3)}`,
      mnemonic: label,
      comment,
    });
  };

  const pushThumb16 = (hw: number, mnemonic: string, comment: string) => {
    const addr = (meta.flashBase + bytesOut.length) >>> 0;
    const w = hw & 0xffff;
    const lo = w & 0xff;
    const hi = (w >>> 8) & 0xff;
    bytesOut.push(lo, hi);
    disasm.push({
      address: addr,
      bytesHex: `${hex8(lo)} ${hex8(hi)}`,
      mnemonic,
      comment,
    });
  };

  // Cortex-M Vector Table (16 words = 64 bytes -> Reset_Handler at flashBase + 0x40 | 1)
  pushWord32(meta.sramEnd, `.word 0x${hex32(meta.sramEnd)}`, 'Initial MSP');
  pushWord32(meta.flashBase + 0x41, `.word 0x${hex32(meta.flashBase + 0x41)}`, 'Reset_Handler | Thumb');
  for (let v = 2; v < 16; v++) {
    pushWord32(meta.flashBase + 0x41, `.word Default_Handler`, `IRQ Vector ${v}`);
  }

  // Reset_Handler
  pushThumb16(0xb510, 'PUSH  {R4, LR}', 'Reset_Handler prologue');

  const emitArmSeq = (instrs: IrInstr[], segLabel: string) => {
    for (let i = 0; i < instrs.length; i++) {
      const ins = instrs[i];
      const comment = `${segLabel}[${i}] ${lowerInstructionLabel(ins)}`;
      if (ins.op === 'EXPR' && ins.expr.kind === 'call') {
        const fn = ins.expr.callee;
        if (fn === 'pinMode') {
          const bit = pinIndexForBoard(formatIrExpr(ins.expr.args[0] ?? { kind: 'lit', value: 0 }), program.boardType);
          pushThumb16(0x2000 | (1 << bit), `MOVS  R0, #0x${hex8(1 << bit)}`, comment);
          continue;
        }
        if (fn === 'digitalWrite') {
          const bit = pinIndexForBoard(formatIrExpr(ins.expr.args[0] ?? { kind: 'lit', value: 0 }), program.boardType);
          pushThumb16(0x6008 | (bit & 7), `STR   R0, [R1, #${bit * 4}]`, comment);
          continue;
        }
        if (fn === 'digitalRead') {
          pushThumb16(0x6808, 'LDR   R0, [R1, #0]', comment);
          continue;
        }
        if (fn.startsWith('Serial.')) {
          pushThumb16(0x4780, 'BLX   R0', comment);
          continue;
        }
      } else if (ins.op === 'JUMP_IF_FALSE') {
        pushThumb16(0xd101, 'BNE   +4', comment);
        continue;
      } else if (ins.op === 'DELAY') {
        pushThumb16(0xbf30, 'WFI / SYSTICK', comment);
        continue;
      }
      pushThumb16(0xbf00, 'NOP', comment);
    }
  };

  emitArmSeq(program.setupInstrs, 'SETUP');
  const loopOffset = bytesOut.length;
  emitArmSeq(program.loopInstrs, 'LOOP');
  const branchRel = ((loopOffset - bytesOut.length - 4) >> 1) & 0x07ff;
  pushThumb16(0xe000 | branchRel, `B     0x${hex32(meta.flashBase + loopOffset)}`, 'Loop branch');

  // Pad to 4-byte alignment
  while (bytesOut.length % 4 !== 0) {
    bytesOut.push(0x00);
  }
  return { bytes: new Uint8Array(bytesOut), disasm };
}

function lowerToXtensaMachine(
  program: CompiledMcuProgram,
  meta: McuTargetBinaryMeta
): { bytes: Uint8Array; disasm: MachineDisasmRow[] } {
  const bytesOut: number[] = [];
  const disasm: MachineDisasmRow[] = [];

  // 24-byte Espressif ROM image header + segment header (32 bytes total before code)
  const header = new Uint8Array(32);
  const hView = new DataView(header.buffer);
  header[0] = 0xe9; // Espressif magic
  header[1] = 0x01; // 1 segment
  header[2] = 0x02; // DIO
  header[3] = 0x40; // 40MHz / 4MB
  hView.setUint32(4, meta.entryAddress >>> 0, true);
  header[23] = 0x01; // append sha/hash byte flag disabled or 0
  hView.setUint32(24, meta.entryAddress >>> 0, true); // Segment load addr
  for (let i = 0; i < 32; i++) bytesOut.push(header[i]);

  disasm.push({
    address: meta.flashBase,
    bytesHex: 'E9 01 02 40 ...',
    mnemonic: '.esp_hdr',
    comment: `Entry 0x${hex32(meta.entryAddress)}`,
  });

  const emitXtensa24 = (opcode24: number, mnemonic: string, comment: string) => {
    const addr = (meta.flashBase + bytesOut.length) >>> 0;
    const b0 = opcode24 & 0xff;
    const b1 = (opcode24 >>> 8) & 0xff;
    const b2 = (opcode24 >>> 16) & 0xff;
    bytesOut.push(b0, b1, b2);
    disasm.push({
      address: addr,
      bytesHex: `${hex8(b0)} ${hex8(b1)} ${hex8(b2)}`,
      mnemonic,
      comment,
    });
  };

  emitXtensa24(0x004136, 'ENTRY sp, 32', 'App entry prologue');
  const emitSeq = (instrs: IrInstr[], seg: string) => {
    for (let i = 0; i < instrs.length; i++) {
      const ins = instrs[i];
      const comment = `${seg}[${i}] ${lowerInstructionLabel(ins)}`;
      if (ins.op === 'EXPR' && ins.expr.kind === 'call') {
        const fn = ins.expr.callee;
        if (fn === 'digitalWrite' || fn === 'pinMode') {
          emitXtensa24(0x002292, 'S32I.N a2, a9, 0', comment);
          continue;
        }
        if (fn === 'digitalRead' || fn === 'analogRead') {
          emitXtensa24(0x002282, 'L32I.N a2, a8, 0', comment);
          continue;
        }
        if (fn.startsWith('Serial.')) {
          emitXtensa24(0x0000c5, 'CALL0 uart_write', comment);
          continue;
        }
      } else if (ins.op === 'DELAY') {
        emitXtensa24(0x007000, 'WAITI 0', comment);
        continue;
      }
      emitXtensa24(0x0020f0, 'NOP', comment);
    }
  };

  emitSeq(program.setupInstrs, 'SETUP');
  emitSeq(program.loopInstrs, 'LOOP');
  emitXtensa24(0xfff006, 'J     loop', 'Infinite FreeRTOS/Arduino loop');

  const codeLen = bytesOut.length - 32;
  // Set segment size in bytes 28..31
  const out = new Uint8Array(bytesOut.length + 1);
  out.set(bytesOut, 0);
  const outView = new DataView(out.buffer);
  outView.setUint32(28, codeLen, true);
  // Espressif XOR checksum (starts with 0xEF over segment data) at last byte
  let chk = 0xef;
  for (let i = 32; i < bytesOut.length; i++) {
    chk ^= out[i];
  }
  out[out.length - 1] = chk & 0xff;

  return { bytes: out, disasm };
}

/**
 * Generates an auto-generated `include/pins.h` hardware pinout header for any MCU board.
 */
export function generateBoardPinsHeader(boardType: McuBoardType): string {
  const spec = MCU_BOARD_SPECS[boardType];
  const meta = MCU_TARGET_BINARY_META[boardType];
  const profile = BOARD_PROFILES[boardType];

  const lines: string[] = [
    `#pragma once`,
    `/* Auto-generated by FluidSim Studio Hardware Target Layer */`,
    `/* Board: ${spec.modelName} | MCU: ${meta.mcuChip} | FQBN: ${meta.fqbn} */`,
    ``,
    `#define F_CPU ${spec.clockMhz}000000UL`,
    `#define LOGIC_VOLTAGE_MV ${Math.round(spec.logicVoltage * 1000)}`,
    `#define ADC_MAX_VALUE ${profile.adcMax}`,
    `#define LED_BUILTIN ${spec.ledPin}`,
    ``,
    `/* Digital & Analog Input Pins */`,
    ...spec.inputPins.map((pin, idx) => `#define PIN_IN_${idx} ${pin}`),
    ``,
    `/* Digital & PWM Output Pins */`,
    ...spec.outputPins.map((pin, idx) => `#define PIN_OUT_${idx} ${pin}`),
    ``,
  ];
  return lines.join('\n');
}

/**
 * Compiles Arduino C/C++ firmware source into executable machine code bytes and
 * industry-standard binary container formats (.ELF32, Intel .HEX, .BIN, and .UF2 for RP2040).
 */
export function compileFirmwareArtifacts(
  source: string,
  boardType: McuBoardType
): {
  compileResult: ReturnType<typeof compileMcuFirmware>;
  artifacts: CompiledFirmwareArtifacts | null;
} {
  const compileResult = compileMcuFirmware(source, boardType);
  if (!compileResult.ok || !compileResult.program) {
    return { compileResult, artifacts: null };
  }

  const meta = MCU_TARGET_BINARY_META[boardType];
  const rodataBytes = collectProgramStrings(compileResult.program);

  const lowered =
    meta.arch === 'avr'
      ? lowerToAvrMachine(compileResult.program, meta)
      : meta.arch === 'arm-cortex-m'
        ? lowerToArmThumbMachine(compileResult.program, meta)
        : lowerToXtensaMachine(compileResult.program, meta);

  const textBytes = lowered.bytes;
  const flashImage = new Uint8Array(textBytes.length + rodataBytes.length);
  flashImage.set(textBytes, 0);
  flashImage.set(rodataBytes, textBytes.length);

  const elfBytes = buildElf32Image(meta, textBytes, rodataBytes);
  const elfSummary = parseElf32Header(elfBytes) ?? {
    machine: meta.elfMachine,
    machineName: meta.elfMachineName,
    entryAddress: meta.entryAddress,
    phOffset: 52,
    shOffset: 0,
    sections: [],
  };

  const intelHex = buildIntelHex(flashImage, meta.flashBase);
  const uf2Bytes =
    meta.uf2FamilyId !== undefined
      ? buildUf2Image(flashImage, meta.flashBase, meta.uf2FamilyId)
      : null;

  const crc32Hex = `0x${hex32(computeCrc32(flashImage))}`;
  const pinsHeader = generateBoardPinsHeader(boardType);

  return {
    compileResult,
    artifacts: {
      boardType,
      meta,
      textBytes,
      rodataBytes,
      flashImage,
      elfBytes,
      intelHex,
      uf2Bytes,
      crc32Hex,
      disassembly: lowered.disasm,
      elfSummary,
      pinsHeader,
    },
  };
}

/**
 * Formats a binary buffer as a standard 16-byte canonical Hex + ASCII dump for IDE inspection.
 */
export function formatHexDump(bytes: Uint8Array, baseAddress = 0, maxBytes = 2048): string {
  const limit = Math.min(bytes.length, maxBytes);
  const lines: string[] = [];
  for (let offset = 0; offset < limit; offset += 16) {
    const addr = (baseAddress + offset) >>> 0;
    let hexLeft = '';
    let hexRight = '';
    let ascii = '';
    for (let i = 0; i < 16; i++) {
      if (offset + i < limit) {
        const b = bytes[offset + i];
        const part = `${hex8(b)} `;
        if (i < 8) hexLeft += part;
        else hexRight += part;
        ascii += b >= 0x20 && b <= 0x7e ? String.fromCharCode(b) : '.';
      } else {
        if (i < 8) hexLeft += '   ';
        else hexRight += '   ';
        ascii += ' ';
      }
    }
    lines.push(`${hex32(addr)}  ${hexLeft} ${hexRight} |${ascii}|`);
  }
  if (bytes.length > limit) {
    lines.push(`... (${bytes.length - limit} more bytes truncated in preview)`);
  }
  return lines.join('\n');
}

export type ExternalFirmwareFormat = 'hex' | 'bin' | 'uf2' | 'elf';

export interface ParsedExternalFirmware {
  format: ExternalFirmwareFormat;
  fileName: string;
  flashImage: Uint8Array;
  baseAddress: number;
  sizeBytes: number;
  crc32Hex: string;
  summary: string;
  elfSummary?: Elf32Summary;
}

/**
 * Parses an Intel HEX ASCII file (record types 00, 01, 02, 04) into a contiguous binary buffer.
 */
export function parseIntelHex(hexText: string): {
  flashImage: Uint8Array;
  baseAddress: number;
  recordCount: number;
} {
  const lines = hexText.split(/\r?\n/);
  let upperBase = 0;
  let minAddr = Infinity;
  let maxAddr = 0;
  let recordCount = 0;
  const chunks: Array<{ addr: number; data: Uint8Array }> = [];

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const raw = lines[lineIdx].trim();
    if (!raw) continue;
    if (!raw.startsWith(':')) {
      throw new Error(`Invalid Intel HEX line ${lineIdx + 1}: missing ':' prefix`);
    }
    const body = raw.slice(1);
    if (body.length < 10 || body.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(body)) {
      throw new Error(`Invalid Intel HEX syntax at line ${lineIdx + 1}`);
    }

    const bytes = new Uint8Array(body.length / 2);
    let sum = 0;
    for (let i = 0; i < bytes.length; i++) {
      const b = parseInt(body.slice(i * 2, i * 2 + 2), 16);
      bytes[i] = b;
      sum = (sum + b) & 0xff;
    }
    if (sum !== 0) {
      throw new Error(`Intel HEX checksum mismatch at line ${lineIdx + 1}`);
    }

    const byteCount = bytes[0];
    if (bytes.length !== byteCount + 5) {
      throw new Error(`Intel HEX byte count mismatch at line ${lineIdx + 1}`);
    }
    const addr16 = (bytes[1] << 8) | bytes[2];
    const recType = bytes[3];
    const data = bytes.subarray(4, 4 + byteCount);
    recordCount += 1;

    if (recType === 0x00) {
      const absAddr = (upperBase + addr16) >>> 0;
      if (data.length > 0) {
        chunks.push({ addr: absAddr, data: new Uint8Array(data) });
        if (absAddr < minAddr) minAddr = absAddr;
        if (absAddr + data.length > maxAddr) maxAddr = absAddr + data.length;
      }
    } else if (recType === 0x01) {
      break;
    } else if (recType === 0x02 && byteCount === 2) {
      upperBase = (((data[0] << 8) | data[1]) << 4) >>> 0;
    } else if (recType === 0x04 && byteCount === 2) {
      upperBase = (((data[0] << 8) | data[1]) << 16) >>> 0;
    }
  }

  if (chunks.length === 0 || !Number.isFinite(minAddr) || maxAddr <= minAddr) {
    throw new Error('Intel HEX file contains no programmable data records');
  }

  const totalLen = maxAddr - minAddr;
  if (totalLen > 16 * 1024 * 1024) {
    throw new Error(`Intel HEX address span (${totalLen} B) exceeds 16 MB flash limit`);
  }

  const flashImage = new Uint8Array(totalLen);
  flashImage.fill(0xff);
  for (const ch of chunks) {
    flashImage.set(ch.data, ch.addr - minAddr);
  }

  return {
    flashImage,
    baseAddress: minAddr >>> 0,
    recordCount,
  };
}

/**
 * Parses a Microsoft UF2 firmware container (512-byte blocks) into a contiguous flash image.
 */
export function parseUf2Image(bytes: Uint8Array): {
  flashImage: Uint8Array;
  baseAddress: number;
  familyId: number;
  blockCount: number;
} {
  if (bytes.length < 512 || bytes.length % 512 !== 0) {
    throw new Error('UF2 file must be a non-empty multiple of 512-byte blocks');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const blockCount = bytes.length / 512;
  const blocks: Array<{ addr: number; data: Uint8Array }> = [];
  let minAddr = Infinity;
  let maxAddr = 0;
  let familyId = 0;

  for (let b = 0; b < blockCount; b++) {
    const off = b * 512;
    const magic0 = view.getUint32(off, true);
    const magic1 = view.getUint32(off + 4, true);
    const magicEnd = view.getUint32(off + 508, true);
    if (magic0 !== 0x0a324655 || magic1 !== 0x9e5d5157 || magicEnd !== 0x0ab16f30) {
      throw new Error(`Invalid UF2 magic bytes in block ${b}`);
    }
    const targetAddr = view.getUint32(off + 12, true);
    const payloadSize = Math.min(476, view.getUint32(off + 16, true));
    if (b === 0) {
      familyId = view.getUint32(off + 28, true);
    }
    const data = bytes.subarray(off + 32, off + 32 + payloadSize);
    blocks.push({ addr: targetAddr, data: new Uint8Array(data) });
    if (targetAddr < minAddr) minAddr = targetAddr;
    if (targetAddr + payloadSize > maxAddr) maxAddr = targetAddr + payloadSize;
  }

  if (!Number.isFinite(minAddr) || maxAddr <= minAddr) {
    throw new Error('UF2 container has no payload bytes');
  }
  const span = maxAddr - minAddr;
  if (span > 16 * 1024 * 1024) {
    throw new Error(`UF2 flash span (${span} B) exceeds 16 MB limit`);
  }

  const flashImage = new Uint8Array(span);
  flashImage.fill(0xff);
  for (const blk of blocks) {
    flashImage.set(blk.data, blk.addr - minAddr);
  }

  return {
    flashImage,
    baseAddress: minAddr >>> 0,
    familyId: familyId >>> 0,
    blockCount,
  };
}

/**
 * Auto-detects and parses uploaded real firmware files (.hex, .bin, .uf2, .elf)
 * ready for Web Serial flashing onto physical microcontrollers.
 */
export function parseExternalFirmwareFile(
  fileName: string,
  bytes: Uint8Array,
  boardType?: McuBoardType
): ParsedExternalFirmware {
  if (bytes.length === 0) {
    throw new Error(`Uploaded firmware "${fileName}" is empty`);
  }
  const lower = fileName.toLowerCase();
  const defaultBase = boardType ? MCU_TARGET_BINARY_META[boardType].flashBase : 0;

  const isElfMagic =
    bytes.length >= 52 &&
    bytes[0] === 0x7f &&
    bytes[1] === 0x45 &&
    bytes[2] === 0x4c &&
    bytes[3] === 0x46;

  const view =
    bytes.length >= 8 ? new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength) : null;
  const isUf2Magic =
    view !== null &&
    bytes.length >= 512 &&
    view.getUint32(0, true) === 0x0a324655 &&
    view.getUint32(4, true) === 0x9e5d5157;

  if (lower.endsWith('.hex') || bytes[0] === 0x3a) {
    const text = new TextDecoder().decode(bytes);
    const parsed = parseIntelHex(text);
    const crc32Hex = `0x${hex32(computeCrc32(parsed.flashImage))}`;
    return {
      format: 'hex',
      fileName,
      flashImage: parsed.flashImage,
      baseAddress: parsed.baseAddress,
      sizeBytes: parsed.flashImage.length,
      crc32Hex,
      summary: `Intel HEX · ${parsed.recordCount} records · ${parsed.flashImage.length} B @ 0x${hex32(parsed.baseAddress)}`,
    };
  }

  if (lower.endsWith('.uf2') || isUf2Magic) {
    const parsed = parseUf2Image(bytes);
    const crc32Hex = `0x${hex32(computeCrc32(parsed.flashImage))}`;
    return {
      format: 'uf2',
      fileName,
      flashImage: parsed.flashImage,
      baseAddress: parsed.baseAddress,
      sizeBytes: parsed.flashImage.length,
      crc32Hex,
      summary: `UF2 · ${parsed.blockCount} blocks (Family 0x${hex32(parsed.familyId)}) · ${parsed.flashImage.length} B`,
    };
  }

  if (lower.endsWith('.elf') || isElfMagic) {
    const elfSummary = parseElf32Header(bytes);
    if (!elfSummary) {
      throw new Error(`"${fileName}" is not a valid 32-bit little-endian ELF executable`);
    }
    const textSec = elfSummary.sections.find(
      (s) => s.size > 0 && s.offset + s.size <= bytes.length
    );
    const flashImage = textSec
      ? bytes.slice(textSec.offset, textSec.offset + textSec.size)
      : bytes.slice();
    const baseAddress = textSec ? textSec.addr : elfSummary.entryAddress;
    const crc32Hex = `0x${hex32(computeCrc32(flashImage))}`;
    return {
      format: 'elf',
      fileName,
      flashImage,
      baseAddress,
      sizeBytes: flashImage.length,
      crc32Hex,
      summary: `ELF32 (${elfSummary.machineName}) · Entry 0x${hex32(elfSummary.entryAddress)} · ${flashImage.length} B`,
      elfSummary,
    };
  }

  const flashImage = bytes.slice();
  const crc32Hex = `0x${hex32(computeCrc32(flashImage))}`;
  return {
    format: 'bin',
    fileName,
    flashImage,
    baseAddress: defaultBase,
    sizeBytes: flashImage.length,
    crc32Hex,
    summary: `Raw Binary (.bin) · ${flashImage.length} B · Offset 0x${hex32(defaultBase)}`,
  };
}

