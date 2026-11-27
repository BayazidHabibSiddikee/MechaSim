import type { ComponentSimState } from '../types/circuit';
import type { McuBoardType } from './mcuEngine';
import type { CompiledFirmwareArtifacts } from './firmwareArtifacts';
import { BOARD_PROFILES } from './mcuFirmwareCompiler';
import { MCU_CPU_MEMORY_SPEC } from './mcuCycleSimulator';

export type McuMemoryRegionId = 'sram' | 'flash' | 'eeprom';

export type McuMemoryByteTag =
  | 'empty'
  | 'data'
  | 'code'
  | 'rodata'
  | 'stack'
  | 'uart'
  | 'pc'
  | 'eeprom_written';

export interface McuMemorySymbolEntry {
  name: string;
  region: McuMemoryRegionId;
  address: number;
  sizeBytes: number;
  tag: McuMemoryByteTag;
  valuePreview: string;
}

export interface McuMemoryWindowAnchors {
  dataStartAddr: number;
  ioStartAddr: number;
  spAddr: number;
  flashBaseAddr: number;
  rodataStartAddr: number;
  pcAddr: number;
  firstEepromWriteAddr: number;
}

export interface McuMemoryWindowSlice {
  region: McuMemoryRegionId;
  regionStart: number;
  regionEnd: number;
  regionSizeBytes: number;
  usedBytes: number;
  windowStart: number;
  windowSize: number;
  addressDigits: 4 | 8;
  bytes: number[];
  tags: McuMemoryByteTag[];
  changedOffsets: number[];
  symbols: McuMemorySymbolEntry[];
  anchors: McuMemoryWindowAnchors;
}

export interface BuildMcuMemoryWindowParams {
  boardType: McuBoardType;
  region: McuMemoryRegionId;
  windowStart?: number;
  windowSize?: number;
  mcuMemory?: ComponentSimState['mcuMemory'];
  artifacts?: CompiledFirmwareArtifacts | null;
  powered?: boolean;
}

function alignUp(value: number, alignment: number): number {
  if (alignment <= 1) return value;
  return Math.ceil(value / alignment) * alignment;
}

function formatHex(addr: number, digits: 4 | 8): string {
  return `0x${(addr >>> 0).toString(16).toUpperCase().padStart(digits, '0')}`;
}

function encodeScalarBytes(value: number | boolean | string): {
  bytes: number[];
  preview: string;
} {
  if (typeof value === 'boolean') {
    return {
      bytes: [value ? 1 : 0],
      preview: value ? 'true (0x01)' : 'false (0x00)',
    };
  }
  if (typeof value === 'number') {
    const buf = new ArrayBuffer(4);
    const view = new DataView(buf);
    if (Number.isInteger(value) && value >= -2147483648 && value <= 2147483647) {
      view.setInt32(0, value, true);
      return {
        bytes: Array.from(new Uint8Array(buf)),
        preview: `${value} (i32)`,
      };
    }
    view.setFloat32(0, value, true);
    return {
      bytes: Array.from(new Uint8Array(buf)),
      preview: `${Number.isFinite(value) ? value.toFixed(3) : String(value)} (f32)`,
    };
  }
  const str = String(value);
  const encoded: number[] = [];
  const cap = Math.min(str.length, 31);
  for (let i = 0; i < cap; i++) {
    encoded.push(str.charCodeAt(i) & 0xff);
  }
  encoded.push(0x00);
  const safeText = str.length > 18 ? `${str.slice(0, 18)}…` : str;
  return {
    bytes: encoded,
    preview: `"${safeText}"`,
  };
}

function writeUint32LE(target: Map<number, { byte: number; tag: McuMemoryByteTag }>, addr: number, val: number, tag: McuMemoryByteTag) {
  const v = val >>> 0;
  target.set(addr, { byte: v & 0xff, tag });
  target.set(addr + 1, { byte: (v >>> 8) & 0xff, tag });
  target.set(addr + 2, { byte: (v >>> 16) & 0xff, tag });
  target.set(addr + 3, { byte: (v >>> 24) & 0xff, tag });
}

export function buildMcuMemoryWindow(params: BuildMcuMemoryWindowParams): McuMemoryWindowSlice {
  const memSpec = MCU_CPU_MEMORY_SPEC[params.boardType];
  const profile = BOARD_PROFILES[params.boardType];
  const addressDigits: 4 | 8 = memSpec.regWidthBits === 8 ? 4 : 8;
  const pageSize = Math.max(16, Math.min(1024, Math.floor((params.windowSize ?? 256) / 16) * 16));
  const mcu = params.mcuMemory;
  const powered = params.powered ?? true;

  const pcAddr = mcu?.pcAddress ?? memSpec.flashBase;
  const spRaw = mcu?.sp && mcu.sp > 0 ? mcu.sp : memSpec.sramEnd;
  const spAddr = Math.max(memSpec.sramBase, Math.min(memSpec.sramEnd, spRaw));
  const eepromWrites = mcu?.eepromWrites ?? {};
  const writtenEepromAddrs = Object.keys(eepromWrites)
    .map((k) => Number(k))
    .filter((n) => Number.isInteger(n) && n >= 0 && n < memSpec.eepromSizeBytes)
    .sort((a, b) => a - b);
  const firstEepromWriteAddr = writtenEepromAddrs[0] ?? 0;

  const textLen = params.artifacts?.textBytes.length ?? 0;
  const rodataLen = params.artifacts?.rodataBytes.length ?? 0;
  const rodataStartAddr = memSpec.flashBase + textLen;

  const sramAnchors = {
    dataStartAddr: memSpec.sramBase,
    ioStartAddr: memSpec.sramBase + 0x20,
    spAddr,
  };

  if (params.region === 'sram') {
    const regionStart = memSpec.sramBase;
    const regionEnd = memSpec.sramEnd;
    const regionSizeBytes = Math.max(1, regionEnd - regionStart + 1);
    const symbols: McuMemorySymbolEntry[] = [];
    const sramOverlay = new Map<number, { byte: number; tag: McuMemoryByteTag }>();

    // 1. Place compiled/runtime globals & sketch variables in .data/.bss starting at sramBase
    let cursor = regionStart;
    const varEntries = Object.entries(mcu?.vars ?? {});
    for (const [name, val] of varEntries) {
      const { bytes: encoded, preview } = encodeScalarBytes(val);
      if (cursor + encoded.length > regionEnd) break;
      const varAddr = cursor;
      for (let i = 0; i < encoded.length; i++) {
        sramOverlay.set(varAddr + i, { byte: encoded[i], tag: 'data' });
      }
      symbols.push({
        name,
        region: 'sram',
        address: varAddr,
        sizeBytes: encoded.length,
        tag: 'data',
        valuePreview: preview,
      });
      cursor = varAddr + encoded.length;
    }
    const dataUsedBytes = cursor - regionStart;

    // 2. Place MMIO / UART TX ring buffer mirror cleanly on a 16-byte boundary after .data
    const ioStartAddr = Math.min(
      regionEnd,
      Math.max(regionStart + 0x20, alignUp(cursor, 16))
    );
    sramAnchors.ioStartAddr = ioStartAddr;

    const regs = mcu?.registers ?? [];
    const serialBaud = mcu?.serialBaud ?? 0;
    const cycleCount = mcu?.cycleCount ?? 0;
    const consoleTail =
      mcu?.serialBuffer && mcu.serialBuffer.length > 0
        ? mcu.serialBuffer
        : mcu?.consoleLines && mcu.consoleLines.length > 0
          ? mcu.consoleLines[mcu.consoleLines.length - 1]
          : '';
    const uartText = consoleTail.slice(-16);

    const ioBlockEnd = ioStartAddr + 27;
    let ioUsedBytes = 0;
    if (ioBlockEnd < spAddr || !powered) {
      if (ioBlockEnd <= regionEnd) {
        sramOverlay.set(ioStartAddr + 0, { byte: (regs[2] ?? 0) & 0xff, tag: 'uart' });
        sramOverlay.set(ioStartAddr + 1, { byte: (regs[3] ?? 0) & 0xff, tag: 'uart' });
        sramOverlay.set(ioStartAddr + 2, { byte: (regs[4] ?? 0) & 0xff, tag: 'uart' });
        sramOverlay.set(ioStartAddr + 3, { byte: (regs[8] ?? 0) & 0xff, tag: 'uart' });
        writeUint32LE(sramOverlay, ioStartAddr + 4, serialBaud, 'uart');
        writeUint32LE(sramOverlay, ioStartAddr + 8, cycleCount, 'uart');
        for (let i = 0; i < 16; i++) {
          const ch = i < uartText.length ? uartText.charCodeAt(i) & 0xff : 0x00;
          sramOverlay.set(ioStartAddr + 12 + i, { byte: ch, tag: 'uart' });
        }
        ioUsedBytes = 28;
        symbols.push(
          {
            name: 'GPIO_MMIO',
            region: 'sram',
            address: ioStartAddr,
            sizeBytes: 4,
            tag: 'uart',
            valuePreview: `DDR:${((regs[2] ?? 0) & 0xff).toString(16).padStart(2, '0')} PORT:${((regs[4] ?? 0) & 0xff).toString(16).padStart(2, '0')}`,
          },
          {
            name: 'UART_BAUD',
            region: 'sram',
            address: ioStartAddr + 4,
            sizeBytes: 4,
            tag: 'uart',
            valuePreview: serialBaud > 0 ? `${serialBaud} bps` : 'Disabled',
          },
          {
            name: 'UART_TX_RING',
            region: 'sram',
            address: ioStartAddr + 12,
            sizeBytes: 16,
            tag: 'uart',
            valuePreview: uartText ? `"${uartText}"` : '(idle)',
          }
        );
      }
    }

    // 3. Populate live descending Hardware Stack [spAddr .. sramEnd]
    let stackDepth = 0;
    if (powered && spAddr >= regionStart && spAddr <= regionEnd) {
      stackDepth = regionEnd - spAddr + 1;
      const frameBytes = memSpec.regWidthBits === 8 ? 2 : 4;
      for (let addr = spAddr; addr <= regionEnd; addr++) {
        const rel = addr - spAddr;
        let byteVal = 0xa5;
        if (rel < frameBytes) {
          byteVal = ((pcAddr >>> (rel * 8)) & 0xff);
        } else if (rel < frameBytes + 4) {
          byteVal = (regs[28 + (rel - frameBytes)] ?? 0) & 0xff;
        }
        sramOverlay.set(addr, { byte: byteVal, tag: 'stack' });
      }
      symbols.push({
        name: 'STACK_SP',
        region: 'sram',
        address: spAddr,
        sizeBytes: stackDepth,
        tag: 'stack',
        valuePreview: `${formatHex(spAddr, addressDigits)} (${stackDepth} B)`,
      });
    }

    const maxStart = Math.max(regionStart, regionEnd - pageSize + 1);
    const rawStart = params.windowStart ?? regionStart;
    const alignedOffset = Math.floor(Math.max(0, rawStart - regionStart) / 16) * 16;
    const windowStart = Math.min(maxStart, regionStart + alignedOffset);
    const windowSize = Math.min(pageSize, Math.max(1, regionEnd - windowStart + 1));

    const bytes: number[] = new Array(windowSize);
    const tags: McuMemoryByteTag[] = new Array(windowSize);
    for (let i = 0; i < windowSize; i++) {
      const cell = sramOverlay.get(windowStart + i);
      bytes[i] = cell ? cell.byte : 0x00;
      tags[i] = cell ? cell.tag : 'empty';
    }

    return {
      region: 'sram',
      regionStart,
      regionEnd,
      regionSizeBytes,
      usedBytes: Math.min(regionSizeBytes, dataUsedBytes + ioUsedBytes + stackDepth),
      windowStart,
      windowSize,
      addressDigits,
      bytes,
      tags,
      changedOffsets: [],
      symbols,
      anchors: {
        ...sramAnchors,
        flashBaseAddr: memSpec.flashBase,
        rodataStartAddr,
        pcAddr,
        firstEepromWriteAddr,
      },
    };
  }

  if (params.region === 'flash') {
    const regionSizeBytes = profile.maxFlashBytes;
    const regionStart = memSpec.flashBase;
    const regionEnd = regionStart + regionSizeBytes - 1;
    const flashImage = params.artifacts?.flashImage ?? new Uint8Array(0);
    const symbols: McuMemorySymbolEntry[] = [];

    if (params.artifacts) {
      for (const sec of params.artifacts.elfSummary.sections) {
        if (sec.size <= 0 || sec.name === '(null)' || sec.name === '.shstrtab') continue;
        symbols.push({
          name: sec.name,
          region: 'flash',
          address: sec.addr,
          sizeBytes: sec.size,
          tag: sec.name === '.rodata' ? 'rodata' : 'code',
          valuePreview: `${sec.size} B`,
        });
      }
    }

    if (powered) {
      symbols.unshift({
        name: 'PC_ACTIVE',
        region: 'flash',
        address: pcAddr,
        sizeBytes: memSpec.instrStrideBytes,
        tag: 'pc',
        valuePreview: mcu?.lastInstrText ?? `PC ${formatHex(pcAddr, addressDigits)}`,
      });
    }

    const maxStart = Math.max(regionStart, regionEnd - pageSize + 1);
    const rawStart = params.windowStart ?? regionStart;
    const alignedOffset = Math.floor(Math.max(0, rawStart - regionStart) / 16) * 16;
    const windowStart = Math.min(maxStart, regionStart + alignedOffset);
    const windowSize = Math.min(pageSize, Math.max(1, regionEnd - windowStart + 1));

    const bytes: number[] = new Array(windowSize);
    const tags: McuMemoryByteTag[] = new Array(windowSize);
    const pcEnd = pcAddr + memSpec.instrStrideBytes;

    for (let i = 0; i < windowSize; i++) {
      const addr = windowStart + i;
      const imgOffset = addr - regionStart;
      if (imgOffset >= 0 && imgOffset < flashImage.length) {
        bytes[i] = flashImage[imgOffset];
        if (powered && addr >= pcAddr && addr < pcEnd) {
          tags[i] = 'pc';
        } else if (imgOffset < textLen) {
          tags[i] = 'code';
        } else {
          tags[i] = 'rodata';
        }
      } else {
        bytes[i] = 0xff;
        tags[i] = powered && addr >= pcAddr && addr < pcEnd ? 'pc' : 'empty';
      }
    }

    return {
      region: 'flash',
      regionStart,
      regionEnd,
      regionSizeBytes,
      usedBytes: flashImage.length,
      windowStart,
      windowSize,
      addressDigits,
      bytes,
      tags,
      changedOffsets: [],
      symbols,
      anchors: {
        ...sramAnchors,
        flashBaseAddr: memSpec.flashBase,
        rodataStartAddr,
        pcAddr,
        firstEepromWriteAddr,
      },
    };
  }

  // EEPROM non-volatile address space (0x0000 .. eepromSizeBytes - 1, erased state = 0xFF)
  const regionStart = 0x0000;
  const regionSizeBytes = memSpec.eepromSizeBytes;
  const regionEnd = regionStart + regionSizeBytes - 1;
  const changedEepromSet = new Set(mcu?.changedEepromAddrs ?? []);

  const maxStart = Math.max(regionStart, regionEnd - pageSize + 1);
  const rawStart = params.windowStart ?? regionStart;
  const alignedOffset = Math.floor(Math.max(0, rawStart - regionStart) / 16) * 16;
  const windowStart = Math.min(maxStart, regionStart + alignedOffset);
  const windowSize = Math.min(pageSize, Math.max(1, regionEnd - windowStart + 1));

  const bytes: number[] = new Array(windowSize);
  const tags: McuMemoryByteTag[] = new Array(windowSize);
  const changedOffsets: number[] = [];

  for (let i = 0; i < windowSize; i++) {
    const addr = windowStart + i;
    if (Object.prototype.hasOwnProperty.call(eepromWrites, addr)) {
      bytes[i] = eepromWrites[addr] & 0xff;
      tags[i] = 'eeprom_written';
    } else {
      bytes[i] = 0xff;
      tags[i] = 'empty';
    }
    if (changedEepromSet.has(addr)) {
      changedOffsets.push(i);
    }
  }

  const symbols: McuMemorySymbolEntry[] = writtenEepromAddrs.map((addr) => {
    const v = eepromWrites[addr] & 0xff;
    const ascii = v >= 0x20 && v <= 0x7e ? ` '${String.fromCharCode(v)}'` : '';
    return {
      name: `EE_${formatHex(addr, 4)}`,
      region: 'eeprom',
      address: addr,
      sizeBytes: 1,
      tag: 'eeprom_written',
      valuePreview: `0x${v.toString(16).toUpperCase().padStart(2, '0')} (${v})${ascii}`,
    };
  });

  return {
    region: 'eeprom',
    regionStart,
    regionEnd,
    regionSizeBytes,
    usedBytes: writtenEepromAddrs.length,
    windowStart,
    windowSize,
    addressDigits: 4,
    bytes,
    tags,
    changedOffsets,
    symbols,
    anchors: {
      ...sramAnchors,
      flashBaseAddr: memSpec.flashBase,
      rodataStartAddr,
      pcAddr,
      firstEepromWriteAddr,
    },
  };
}
