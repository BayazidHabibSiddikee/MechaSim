import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Crosshair, Search } from 'lucide-react';
import { ComponentSimState } from '../types/circuit';
import { McuBoardType } from '../engine/mcuEngine';
import { CompiledFirmwareArtifacts } from '../engine/firmwareArtifacts';
import {
  McuMemoryByteTag,
  McuMemoryRegionId,
  buildMcuMemoryWindow,
} from '../engine/mcuMemoryInspector';

interface McuMemoryViewerProps {
  boardType: McuBoardType;
  mcuMemory?: ComponentSimState['mcuMemory'];
  artifacts?: CompiledFirmwareArtifacts | null;
  powered: boolean;
  compact?: boolean;
  expanded?: boolean;
}

const PAGE_BYTES = 256;

function formatAddr(addr: number, digits: 4 | 8): string {
  return `0x${(addr >>> 0).toString(16).toUpperCase().padStart(digits, '0')}`;
}

function formatByteHex(byteVal: number): string {
  return (byteVal & 0xff).toString(16).toUpperCase().padStart(2, '0');
}

function formatSizeKb(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(bytes % 1024 === 0 ? 0 : 1)} KB`;
  return `${bytes} B`;
}

const TAG_BYTE_CLASS: Record<McuMemoryByteTag, string> = {
  empty: 'text-slate-600',
  data: 'text-sky-300 bg-sky-500/12',
  code: 'text-indigo-200 bg-indigo-500/10',
  rodata: 'text-violet-300 bg-violet-500/12',
  stack: 'text-amber-300 bg-amber-500/14',
  uart: 'text-emerald-300 bg-emerald-500/12',
  pc: 'text-cyan-100 bg-cyan-500/35 ring-1 ring-cyan-400 font-semibold',
  eeprom_written: 'text-emerald-200 bg-emerald-500/20 font-semibold',
};

const TAG_SYMBOL_CLASS: Record<McuMemoryByteTag, string> = {
  empty: 'text-slate-400',
  data: 'text-sky-300',
  code: 'text-indigo-300',
  rodata: 'text-violet-300',
  stack: 'text-amber-300',
  uart: 'text-emerald-300',
  pc: 'text-cyan-300',
  eeprom_written: 'text-emerald-300',
};

export const McuMemoryViewer: React.FC<McuMemoryViewerProps> = ({
  boardType,
  mcuMemory,
  artifacts,
  powered,
  compact = false,
  expanded = false,
}) => {
  const [region, setRegion] = useState<McuMemoryRegionId>('sram');
  const [windowStartByRegion, setWindowStartByRegion] = useState<
    Partial<Record<McuMemoryRegionId, number>>
  >({});
  const [followActive, setFollowActive] = useState(true);
  const [addrInput, setAddrInput] = useState('');
  const [addrError, setAddrError] = useState<string | null>(null);
  const [selectedAddress, setSelectedAddress] = useState<number | null>(null);

  const prevSnapshotRef = useRef<{
    boardType: McuBoardType;
    region: McuMemoryRegionId;
    windowStart: number;
    bytes: number[];
  } | null>(null);

  // Reset per-board window offsets when switching boards
  useEffect(() => {
    setWindowStartByRegion({});
    setSelectedAddress(null);
    setAddrError(null);
    prevSnapshotRef.current = null;
  }, [boardType]);

  // Precompute summary headers for all 3 regions so tab readouts stay live
  const sramSummary = useMemo(
    () =>
      buildMcuMemoryWindow({
        boardType,
        region: 'sram',
        windowStart: windowStartByRegion.sram,
        windowSize: PAGE_BYTES,
        mcuMemory,
        artifacts,
        powered,
      }),
    [boardType, windowStartByRegion.sram, mcuMemory, artifacts, powered]
  );

  const flashSummary = useMemo(
    () =>
      buildMcuMemoryWindow({
        boardType,
        region: 'flash',
        windowStart: windowStartByRegion.flash,
        windowSize: PAGE_BYTES,
        mcuMemory,
        artifacts,
        powered,
      }),
    [boardType, windowStartByRegion.flash, mcuMemory, artifacts, powered]
  );

  const eepromSummary = useMemo(
    () =>
      buildMcuMemoryWindow({
        boardType,
        region: 'eeprom',
        windowStart: windowStartByRegion.eeprom,
        windowSize: PAGE_BYTES,
        mcuMemory,
        artifacts,
        powered,
      }),
    [boardType, windowStartByRegion.eeprom, mcuMemory, artifacts, powered]
  );

  const activeBaseSlice =
    region === 'sram' ? sramSummary : region === 'flash' ? flashSummary : eepromSummary;

  // When Follow PC/SP is enabled, keep the active cursor in view (Flash PC or SRAM Stack/Data)
  const effectiveWindowStart = useMemo(() => {
    if (!followActive) return activeBaseSlice.windowStart;
    if (region === 'flash' && powered) {
      const pcOffset = activeBaseSlice.anchors.pcAddr - activeBaseSlice.regionStart;
      return activeBaseSlice.regionStart + Math.floor(Math.max(0, pcOffset) / PAGE_BYTES) * PAGE_BYTES;
    }
    if (region === 'eeprom' && eepromSummary.usedBytes > 0) {
      const eeOffset = activeBaseSlice.anchors.firstEepromWriteAddr;
      return activeBaseSlice.regionStart + Math.floor(Math.max(0, eeOffset) / PAGE_BYTES) * PAGE_BYTES;
    }
    return activeBaseSlice.windowStart;
  }, [activeBaseSlice, eepromSummary.usedBytes, followActive, powered, region]);

  const activeSlice = useMemo(() => {
    if (effectiveWindowStart === activeBaseSlice.windowStart) {
      return activeBaseSlice;
    }
    return buildMcuMemoryWindow({
      boardType,
      region,
      windowStart: effectiveWindowStart,
      windowSize: PAGE_BYTES,
      mcuMemory,
      artifacts,
      powered,
    });
  }, [activeBaseSlice, artifacts, boardType, effectiveWindowStart, mcuMemory, powered, region]);

  // Detect byte-level diffs across simulation ticks inside the visible window
  const diffOffsetSet = useMemo(() => {
    const out = new Set<number>(activeSlice.changedOffsets);
    const prev = prevSnapshotRef.current;
    if (
      prev &&
      prev.boardType === boardType &&
      prev.region === region &&
      prev.windowStart === activeSlice.windowStart &&
      prev.bytes.length === activeSlice.bytes.length
    ) {
      for (let i = 0; i < activeSlice.bytes.length; i++) {
        if (prev.bytes[i] !== activeSlice.bytes[i]) {
          out.add(i);
        }
      }
    }
    return out;
  }, [activeSlice, boardType, region]);

  useEffect(() => {
    prevSnapshotRef.current = {
      boardType,
      region,
      windowStart: activeSlice.windowStart,
      bytes: [...activeSlice.bytes],
    };
  }, [activeSlice, boardType, region]);

  const jumpToAddress = (targetAddr: number, disableFollow = false) => {
    if (disableFollow) setFollowActive(false);
    const clamped = Math.max(
      activeSlice.regionStart,
      Math.min(activeSlice.regionEnd, Math.floor(targetAddr))
    );
    const pageAligned =
      activeSlice.regionStart +
      Math.floor((clamped - activeSlice.regionStart) / PAGE_BYTES) * PAGE_BYTES;
    setWindowStartByRegion((prev) => ({ ...prev, [region]: pageAligned }));
    setSelectedAddress(clamped);
    setAddrError(null);
  };

  const handleManualJump = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = addrInput.trim();
    if (!trimmed) return;
    const parsed = trimmed.toLowerCase().startsWith('0x')
      ? parseInt(trimmed, 16)
      : /^[0-9a-f]+$/i.test(trimmed)
        ? parseInt(trimmed, 16)
        : NaN;
    if (!Number.isFinite(parsed)) {
      setAddrError('Enter hex address (e.g. 0x0100)');
      return;
    }
    if (parsed < activeSlice.regionStart || parsed > activeSlice.regionEnd) {
      setAddrError(
        `Range ${formatAddr(activeSlice.regionStart, activeSlice.addressDigits)}..${formatAddr(
          activeSlice.regionEnd,
          activeSlice.addressDigits
        )}`
      );
      return;
    }
    jumpToAddress(parsed, true);
  };

  const rows = useMemo(() => {
    const result: Array<{ offset: number; addr: number; length: number }> = [];
    for (let offset = 0; offset < activeSlice.bytes.length; offset += 16) {
      result.push({
        offset,
        addr: activeSlice.windowStart + offset,
        length: Math.min(16, activeSlice.bytes.length - offset),
      });
    }
    return result;
  }, [activeSlice]);

  const canPrev = activeSlice.windowStart > activeSlice.regionStart;
  const canNext =
    activeSlice.windowStart + activeSlice.windowSize - 1 < activeSlice.regionEnd;

  const regionTabs: Array<{
    id: McuMemoryRegionId;
    label: string;
    detail: string;
  }> = [
    {
      id: 'sram',
      label: 'SRAM',
      detail: `${sramSummary.usedBytes}/${formatSizeKb(sramSummary.regionSizeBytes)}`,
    },
    {
      id: 'flash',
      label: 'Flash',
      detail: `${flashSummary.usedBytes}/${formatSizeKb(flashSummary.regionSizeBytes)}`,
    },
    {
      id: 'eeprom',
      label: 'EEPROM',
      detail: `${eepromSummary.usedBytes}/${eepromSummary.regionSizeBytes} B`,
    },
  ];

  const heightClass = expanded ? 'h-64' : 'h-48';

  return (
    <div
      className={`${heightClass} rounded border border-[var(--fs-border-strong)] bg-[#080d15] flex flex-col overflow-hidden`}
      data-testid="mcu-memory-viewer"
    >
      {/* Top Bar: Region Tabs + Anchors + Address Navigation */}
      <div className="px-2.5 py-1.5 border-b border-slate-800 bg-[#0b1220] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1 flex-wrap">
          {regionTabs.map((tab) => {
            const active = region === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setRegion(tab.id);
                  setAddrError(null);
                }}
                className={`px-2 py-0.5 rounded border text-[10px] font-mono tabular-nums cursor-pointer transition-colors ${
                  active
                    ? 'border-cyan-500/60 bg-cyan-500/20 text-cyan-200 font-semibold'
                    : 'border-slate-800 bg-[#080d15] text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label} <span className="text-slate-400">({tab.detail})</span>
              </button>
            );
          })}

          <span className="text-slate-700 mx-0.5">|</span>

          {region === 'sram' && (
            <>
              <button
                type="button"
                onClick={() => jumpToAddress(activeSlice.anchors.dataStartAddr, true)}
                className="px-1.5 py-0.5 rounded border border-slate-800 bg-[#080d15] hover:border-sky-500/50 text-[10px] font-mono text-sky-300 cursor-pointer"
              >
                .data
              </button>
              <button
                type="button"
                onClick={() => jumpToAddress(activeSlice.anchors.ioStartAddr, true)}
                className="px-1.5 py-0.5 rounded border border-slate-800 bg-[#080d15] hover:border-emerald-500/50 text-[10px] font-mono text-emerald-300 cursor-pointer"
              >
                UART/IO
              </button>
              <button
                type="button"
                onClick={() => jumpToAddress(activeSlice.anchors.spAddr, true)}
                className="px-1.5 py-0.5 rounded border border-slate-800 bg-[#080d15] hover:border-amber-500/50 text-[10px] font-mono text-amber-300 cursor-pointer"
              >
                Stack SP
              </button>
            </>
          )}

          {region === 'flash' && (
            <>
              <button
                type="button"
                onClick={() => jumpToAddress(activeSlice.anchors.flashBaseAddr, true)}
                className="px-1.5 py-0.5 rounded border border-slate-800 bg-[#080d15] hover:border-indigo-500/50 text-[10px] font-mono text-indigo-300 cursor-pointer"
              >
                .text
              </button>
              <button
                type="button"
                onClick={() => jumpToAddress(activeSlice.anchors.rodataStartAddr, true)}
                className="px-1.5 py-0.5 rounded border border-slate-800 bg-[#080d15] hover:border-violet-500/50 text-[10px] font-mono text-violet-300 cursor-pointer"
              >
                .rodata
              </button>
              <button
                type="button"
                onClick={() => jumpToAddress(activeSlice.anchors.pcAddr, false)}
                className="px-1.5 py-0.5 rounded border border-slate-800 bg-[#080d15] hover:border-cyan-500/50 text-[10px] font-mono text-cyan-300 cursor-pointer"
              >
                PC
              </button>
            </>
          )}

          {region === 'eeprom' && (
            <>
              <button
                type="button"
                onClick={() => jumpToAddress(0x0000, true)}
                className="px-1.5 py-0.5 rounded border border-slate-800 bg-[#080d15] hover:border-slate-600 text-[10px] font-mono text-slate-300 cursor-pointer"
              >
                0x0000
              </button>
              {eepromSummary.usedBytes > 0 && (
                <button
                  type="button"
                  onClick={() => jumpToAddress(activeSlice.anchors.firstEepromWriteAddr, true)}
                  className="px-1.5 py-0.5 rounded border border-slate-800 bg-[#080d15] hover:border-emerald-500/50 text-[10px] font-mono text-emerald-300 cursor-pointer"
                >
                  Written ({formatAddr(activeSlice.anchors.firstEepromWriteAddr, 4)})
                </button>
              )}
            </>
          )}
        </div>

        {/* Right Address Jump + Paging + Follow Toggle */}
        <div className="flex items-center gap-1.5 font-mono text-[10px] tabular-nums">
          <form onSubmit={handleManualJump} className="flex items-center gap-1">
            <div className="relative flex items-center">
              <Search className="w-2.5 h-2.5 text-slate-500 absolute left-1.5 pointer-events-none" />
              <input
                type="text"
                value={addrInput}
                onChange={(e) => {
                  setAddrInput(e.target.value);
                  if (addrError) setAddrError(null);
                }}
                placeholder={formatAddr(activeSlice.regionStart, activeSlice.addressDigits)}
                aria-label="Jump to hex memory address"
                className="w-24 pl-5 pr-1.5 py-0.5 rounded border border-slate-800 bg-[#080d15] text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-cyan-500/60"
              />
            </div>
            <button
              type="submit"
              className="px-1.5 py-0.5 rounded border border-slate-700 bg-slate-800/80 hover:bg-slate-700 text-slate-200 cursor-pointer"
            >
              Go
            </button>
          </form>

          <button
            type="button"
            disabled={!canPrev}
            onClick={() =>
              jumpToAddress(Math.max(activeSlice.regionStart, activeSlice.windowStart - PAGE_BYTES), true)
            }
            title="Previous 256 bytes"
            className="p-0.5 rounded border border-slate-800 bg-[#080d15] text-slate-300 hover:border-slate-600 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <span className="text-slate-400">
            {formatAddr(activeSlice.windowStart, activeSlice.addressDigits)}
          </span>
          <button
            type="button"
            disabled={!canNext}
            onClick={() =>
              jumpToAddress(
                Math.min(activeSlice.regionEnd, activeSlice.windowStart + PAGE_BYTES),
                true
              )
            }
            title="Next 256 bytes"
            className="p-0.5 rounded border border-slate-800 bg-[#080d15] text-slate-300 hover:border-slate-600 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            aria-pressed={followActive}
            onClick={() => setFollowActive((v) => !v)}
            title="Automatically follow active Flash PC or written EEPROM page"
            className={`flex items-center gap-1 px-1.5 py-0.5 rounded border cursor-pointer ${
              followActive
                ? 'border-cyan-500/55 bg-cyan-500/15 text-cyan-200'
                : 'border-slate-800 bg-[#080d15] text-slate-400 hover:text-slate-200'
            }`}
          >
            <Crosshair className="w-2.5 h-2.5" />
            <span>Follow</span>
          </button>
        </div>
      </div>

      {addrError && (
        <div className="px-2.5 py-0.5 bg-rose-500/15 border-b border-rose-500/40 text-rose-300 font-mono text-[10px] shrink-0">
          {addrError}
        </div>
      )}

      {/* Main Content Split: 16-byte Hex/ASCII Matrix + Live Symbol Address Map */}
      <div
        className={`flex-1 min-h-0 grid ${
          compact ? 'grid-cols-1' : 'grid-cols-1 lg:grid-cols-12'
        } divide-y lg:divide-y-0 lg:divide-x divide-slate-800 overflow-hidden`}
      >
        {/* Hex + ASCII Dump */}
        <div
          className={`${
            compact ? '' : 'lg:col-span-8'
          } overflow-auto px-2.5 py-1.5 font-mono text-[11px] leading-[1.45] tabular-nums`}
        >
          <div className="text-[9px] uppercase tracking-wider text-slate-500 pb-1 mb-1 border-b border-slate-800/80 flex items-center justify-between">
            <span>
              {region.toUpperCase()} {formatAddr(activeSlice.regionStart, activeSlice.addressDigits)}..
              {formatAddr(activeSlice.regionEnd, activeSlice.addressDigits)} ({formatSizeKb(activeSlice.regionSizeBytes)})
            </span>
            <span className="text-slate-400">
              <span className="text-sky-300">.data</span> ·{' '}
              <span className="text-amber-300">stack</span> ·{' '}
              <span className="text-emerald-300">uart/ee</span> ·{' '}
              <span className="text-cyan-300">pc</span>
            </span>
          </div>

          <div className="space-y-0.5 min-w-[540px]">
            {rows.map((row) => (
              <div key={row.addr} className="flex items-center gap-2 hover:bg-white/[0.02] px-1 rounded">
                <span className="text-slate-500 shrink-0">
                  {formatAddr(row.addr, activeSlice.addressDigits)}
                </span>

                <div className="flex items-center gap-1 shrink-0">
                  {Array.from({ length: 16 }, (_, col) => {
                    if (col >= row.length) {
                      return (
                        <span
                          key={col}
                          className={`w-[17px] text-center ${col === 7 ? 'mr-1.5' : ''}`}
                        >
                          {'  '}
                        </span>
                      );
                    }
                    const idx = row.offset + col;
                    const byteAddr = activeSlice.windowStart + idx;
                    const byteVal = activeSlice.bytes[idx];
                    const tag = activeSlice.tags[idx];
                    const changed = diffOffsetSet.has(idx);
                    const selected = selectedAddress === byteAddr;
                    return (
                      <span role=\"button\" tabIndex={0}
                        key={col}
                        onClick={() => setSelectedAddress(byteAddr)}
                        title={`${formatAddr(byteAddr, activeSlice.addressDigits)} = 0x${formatByteHex(
                          byteVal
                        )} (${byteVal}) [${tag}]`}
                        className={`w-[17px] text-center rounded-[2px] cursor-pointer ${
                          col === 7 ? 'mr-1.5' : ''
                        } ${TAG_BYTE_CLASS[tag]} ${
                          changed ? 'outline outline-1 outline-amber-400/90' : ''
                        } ${selected ? 'ring-1 ring-white/90' : ''}`}
                      >
                        {formatByteHex(byteVal)}
                      </span>
                    );
                  })}
                </div>

                <span className="text-slate-600 select-none">|</span>
                <span className="text-slate-300 tracking-tight whitespace-pre">
                  {Array.from({ length: row.length }, (_, col) => {
                    const b = activeSlice.bytes[row.offset + col];
                    return b >= 0x20 && b <= 0x7e ? String.fromCharCode(b) : '.';
                  }).join('')}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Live Symbol / Allocation Table */}
        <div
          className={`${
            compact ? 'hidden' : 'lg:col-span-4'
          } overflow-y-auto px-2.5 py-1.5 font-mono text-[10px] space-y-1 tabular-nums bg-[#060a11]`}
        >
          <div className="text-[9px] uppercase tracking-wider text-slate-400 pb-1 border-b border-slate-800/80 flex items-center justify-between">
            <span>{region.toUpperCase()} Symbol Map</span>
            <span>{activeSlice.symbols.length} entries</span>
          </div>

          {activeSlice.symbols.length === 0 ? (
            <div className="text-slate-600 py-2">
              {region === 'eeprom'
                ? 'No EEPROM cells written (all erased 0xFF).'
                : 'No allocated symbols in this region yet.'}
            </div>
          ) : (
            activeSlice.symbols.map((sym, idx) => (
              <button
                key={`${sym.name}_${sym.address}_${idx}`}
                type="button"
                onClick={() => jumpToAddress(sym.address, true)}
                className="w-full text-left px-1.5 py-1 rounded border border-transparent hover:border-slate-700 hover:bg-slate-800/40 flex items-center justify-between gap-2 cursor-pointer"
              >
                <div className="min-w-0">
                  <div className={`font-semibold truncate ${TAG_SYMBOL_CLASS[sym.tag]}`}>
                    {sym.name}
                  </div>
                  <div className="text-[9px] text-slate-500">
                    {formatAddr(sym.address, activeSlice.addressDigits)} · {sym.sizeBytes} B
                  </div>
                </div>
                <span className="text-slate-300 truncate max-w-[115px] text-right">
                  {sym.valuePreview}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
