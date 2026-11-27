import React, { useMemo, useState } from 'react';
import { Activity, Cpu, Pause, Play, StepForward } from 'lucide-react';
import { ComponentSimState, CpuStatusFlags } from '../types/circuit';
import { McuBoardType } from '../engine/mcuEngine';
import { MCU_CPU_MEMORY_SPEC } from '../engine/mcuCycleSimulator';

type RegisterRadix = 'hex' | 'dec' | 'bin';

const FLAG_META: Array<{
  key: keyof CpuStatusFlags;
  name: string;
  activeClass: string;
}> = [
  {
    key: 'I',
    name: 'Global Interrupt Enable',
    activeClass: 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200',
  },
  {
    key: 'T',
    name: 'Bit Copy / Transfer',
    activeClass: 'border-cyan-400/70 bg-cyan-500/20 text-cyan-200',
  },
  {
    key: 'H',
    name: 'Half Carry',
    activeClass: 'border-amber-400/70 bg-amber-500/20 text-amber-200',
  },
  {
    key: 'S',
    name: 'Sign (N XOR V)',
    activeClass: 'border-amber-400/70 bg-amber-500/20 text-amber-200',
  },
  {
    key: 'V',
    name: "Two's Complement Overflow",
    activeClass: 'border-rose-400/70 bg-rose-500/20 text-rose-200',
  },
  {
    key: 'N',
    name: 'Negative Result',
    activeClass: 'border-amber-400/70 bg-amber-500/20 text-amber-200',
  },
  {
    key: 'Z',
    name: 'Zero Flag',
    activeClass: 'border-sky-400/70 bg-sky-500/20 text-sky-200',
  },
  {
    key: 'C',
    name: 'Unsigned Carry / Borrow',
    activeClass: 'border-amber-400/70 bg-amber-500/20 text-amber-200',
  },
];

const REGISTER_ROLES: Record<number, string> = {
  0: 'ACC',
  1: 'OPB',
  2: 'DDR',
  3: 'PIN',
  4: 'PORT',
  5: 'BIT',
  6: 'ADC.L',
  7: 'ADC.H',
  8: 'PWM',
  9: 'DUTY',
  10: 'TMR0',
  11: 'TMR1',
  12: 'US0',
  13: 'US1',
  14: 'TXB',
  15: 'UART',
  24: 'RET',
  28: 'LOOP',
  29: 'DLY',
  30: 'ZL',
  31: 'ZH',
};

function getRegisterRole(idx: number): string {
  if (REGISTER_ROLES[idx]) return REGISTER_ROLES[idx];
  if (idx >= 16 && idx <= 27) return `V${idx - 16}`;
  return 'GPR';
}

function formatHexAddress(val: number, widthBits: 8 | 32): string {
  const digits = widthBits === 8 ? 4 : 8;
  return `0x${(val >>> 0).toString(16).toUpperCase().padStart(digits, '0')}`;
}

function formatRegValue(val: number, widthBits: 8 | 32, radix: RegisterRadix): string {
  const masked = widthBits === 8 ? val & 0xff : val >>> 0;
  if (radix === 'dec') {
    return String(masked);
  }
  if (radix === 'bin') {
    const lowByte = (masked & 0xff).toString(2).padStart(8, '0');
    return `${lowByte.slice(0, 4)} ${lowByte.slice(4)}`;
  }
  const hexDigits = widthBits === 8 ? 2 : 8;
  return `0x${masked.toString(16).toUpperCase().padStart(hexDigits, '0')}`;
}

function packStatusRegisterByte(flags: CpuStatusFlags): number {
  return (
    (flags.I ? 0x80 : 0) |
    (flags.T ? 0x40 : 0) |
    (flags.H ? 0x20 : 0) |
    (flags.S ? 0x10 : 0) |
    (flags.V ? 0x08 : 0) |
    (flags.N ? 0x04 : 0) |
    (flags.Z ? 0x02 : 0) |
    (flags.C ? 0x01 : 0)
  );
}

const DEFAULT_FLAGS: CpuStatusFlags = {
  I: false,
  T: false,
  H: false,
  S: false,
  V: false,
  N: false,
  Z: false,
  C: false,
};

interface CpuStatusFlagsStripProps {
  boardType: McuBoardType;
  mcuMemory?: ComponentSimState['mcuMemory'];
  onOpenCpuTab?: () => void;
}

export const CpuStatusFlagsStrip: React.FC<CpuStatusFlagsStripProps> = ({
  boardType,
  mcuMemory,
  onOpenCpuTab,
}) => {
  const memSpec = MCU_CPU_MEMORY_SPEC[boardType];
  const flags = mcuMemory?.statusFlags ?? DEFAULT_FLAGS;
  const pcAddr = mcuMemory?.pcAddress ?? memSpec.flashBase;
  const spAddr = mcuMemory?.sp ?? 0;

  return (
    <button
      type="button"
      onClick={onOpenCpuTab}
      title="Open full CPU Register Bank (PC, SP, R0-R31) & Status Flags"
      className="hidden xl:flex items-center gap-2 px-2 py-0.5 rounded border border-[var(--fs-border)] bg-[#080d15] hover:border-cyan-500/45 transition-colors font-mono text-[10px] tabular-nums cursor-pointer"
    >
      <span className="text-slate-400">
        PC <span className="text-cyan-300">{formatHexAddress(pcAddr, memSpec.regWidthBits)}</span>
      </span>
      <span className="text-slate-600">·</span>
      <span className="text-slate-400">
        SP <span className="text-amber-300">{formatHexAddress(spAddr, memSpec.regWidthBits)}</span>
      </span>
      <span className="text-slate-600">·</span>
      <span className="flex items-center gap-0.5" aria-label="CPU Status Flags">
        {FLAG_META.map((f) => {
          const on = Boolean(flags[f.key]);
          return (
            <span
              key={f.key}
              title={`${f.key}: ${f.name} (${on ? '1' : '0'})`}
              className={`inline-flex items-center justify-center w-3.5 h-3.5 rounded-[2px] border text-[9px] font-bold leading-none ${
                on
                  ? f.activeClass
                  : 'border-slate-800 bg-slate-900/70 text-slate-600'
              }`}
            >
              {f.key}
            </span>
          );
        })}
      </span>
    </button>
  );
};

interface CpuStateTrackerProps {
  boardType: McuBoardType;
  architecture: string;
  clockMhz: number;
  powered: boolean;
  halted: boolean;
  simRunning: boolean;
  mcuMemory?: ComponentSimState['mcuMemory'];
  disassembly?: ComponentSimState['mcuDisassembly'];
  compact?: boolean;
  onToggleHalt?: () => void;
  onStepInstruction?: () => void;
}

export const CpuStateTracker: React.FC<CpuStateTrackerProps> = ({
  boardType,
  architecture,
  clockMhz,
  powered,
  halted,
  simRunning,
  mcuMemory,
  disassembly = [],
  compact = false,
  onToggleHalt,
  onStepInstruction,
}) => {
  const [radix, setRadix] = useState<RegisterRadix>('hex');
  const [onlyNonZero, setOnlyNonZero] = useState(false);

  const memSpec = MCU_CPU_MEMORY_SPEC[boardType];
  const regWidthBits = mcuMemory?.registerWidthBits ?? memSpec.regWidthBits;
  const registers = useMemo(() => {
    const raw = mcuMemory?.registers;
    if (raw && raw.length === 32) return raw;
    return Array.from({ length: 32 }, () => 0);
  }, [mcuMemory?.registers]);

  const changedSet = useMemo(
    () => new Set<number>(mcuMemory?.changedRegisters ?? []),
    [mcuMemory?.changedRegisters]
  );

  const flags = mcuMemory?.statusFlags ?? DEFAULT_FLAGS;
  const sregByte = packStatusRegisterByte(flags);
  const pcIndex = mcuMemory?.pc ?? 0;
  const pcAddress = mcuMemory?.pcAddress ?? memSpec.flashBase;
  const spAddress = mcuMemory?.sp ?? (powered ? memSpec.sramEnd : 0);
  const sramEnd = mcuMemory?.sramEnd ?? memSpec.sramEnd;
  const stackUsedBytes = spAddress > 0 && sramEnd >= spAddress ? sramEnd - spAddress : 0;
  const segment = mcuMemory?.segment ?? 'SETUP';
  const phase = mcuMemory?.phase ?? (powered ? (simRunning ? 'FETCH_EXEC' : 'SETUP') : 'UNPOWERED');
  const cycleCount = mcuMemory?.cycleCount ?? 0;
  const instructionCount = mcuMemory?.instructionCount ?? 0;
  const cyclesPerSec = mcuMemory?.cyclesPerSec ?? 0;
  const lastInstrText = mcuMemory?.lastInstrText ?? 'NOP';

  const visibleRegisters = useMemo(() => {
    const entries = registers.map((value, index) => ({
      index,
      value,
      changed: changedSet.has(index),
      role: getRegisterRole(index),
    }));
    if (!onlyNonZero) return entries;
    return entries.filter((r) => r.value !== 0 || r.changed);
  }, [registers, changedSet, onlyNonZero]);

  const varEntries = useMemo(() => Object.entries(mcuMemory?.vars ?? {}), [mcuMemory?.vars]);

  return (
    <div
      data-testid="cpu-state-tracker"
      className={`${
        compact ? 'h-56' : 'h-64'
      } rounded border border-[var(--fs-border-strong)] bg-[#080d15] flex flex-col overflow-hidden text-[11px]`}
    >
      {/* Top CPU Core Telemetry & Special Registers Bar */}
      <div className="px-2.5 py-1.5 border-b border-slate-800 bg-[#0b1220] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums text-[10px]">
          <span className="flex items-center gap-1.5 text-slate-200 font-semibold">
            <Cpu className="w-3.5 h-3.5 text-cyan-400" />
            <span>{architecture}</span>
            <span className="text-slate-500">·</span>
            <span className="text-slate-400">{clockMhz} MHz</span>
            <span className="text-slate-500">·</span>
            <span
              className={
                phase === 'UNPOWERED' || phase === 'FAULT'
                  ? 'text-rose-300'
                  : halted || phase === 'HALTED'
                    ? 'text-amber-300'
                    : 'text-emerald-300'
              }
            >
              {phase}
            </span>
          </span>

          <span className="text-slate-400">
            PC{' '}
            <span data-testid="cpu-pc-value" className="text-cyan-300 font-semibold">
              {formatHexAddress(pcAddress, regWidthBits)}
            </span>{' '}
            <span className="text-slate-500">
              ({segment}[{String(pcIndex).padStart(2, '0')}])
            </span>
          </span>

          <span className="text-slate-400">
            SP{' '}
            <span data-testid="cpu-sp-value" className="text-amber-300 font-semibold">
              {formatHexAddress(spAddress, regWidthBits)}
            </span>{' '}
            <span className="text-slate-500">(-{stackUsedBytes} B)</span>
          </span>

          <span className="text-slate-400 hidden sm:inline">
            CYC <span className="text-slate-200">{cycleCount.toLocaleString()}</span> · INST{' '}
            <span className="text-slate-200">{instructionCount.toLocaleString()}</span>
            {cyclesPerSec > 0 ? ` · ${cyclesPerSec.toLocaleString()} cyc/s` : ''}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center rounded border border-slate-700/80 bg-[#070b12] p-0.5 text-[10px] font-mono">
            {(['hex', 'dec', 'bin'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setRadix(mode)}
                className={`px-1.5 py-0.5 rounded uppercase transition-colors cursor-pointer ${
                  radix === mode ? 'bg-cyan-500/20 text-cyan-200 font-semibold' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setOnlyNonZero((v) => !v)}
            className={`px-2 py-0.5 rounded border text-[10px] font-mono transition-colors cursor-pointer ${
              onlyNonZero
                ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                : 'border-slate-700/80 bg-[#0b1220] text-slate-300 hover:text-white'
            }`}
          >
            {onlyNonZero ? `Active (${visibleRegisters.length}/32)` : 'R0-R31 (32)'}
          </button>

          {onToggleHalt && (
            <button
              type="button"
              onClick={onToggleHalt}
              className="flex items-center gap-1 px-2 py-0.5 rounded border border-slate-700 bg-[#0b1220] hover:bg-slate-800 text-[10px] text-slate-200 cursor-pointer"
            >
              {halted ? <Play className="w-2.5 h-2.5 text-emerald-400" /> : <Pause className="w-2.5 h-2.5 text-amber-400" />}
              <span>{halted ? 'Resume' : 'Halt'}</span>
            </button>
          )}

          {onStepInstruction && (
            <button
              type="button"
              onClick={onStepInstruction}
              className="flex items-center gap-1 px-2 py-0.5 rounded border border-slate-700 bg-[#0b1220] hover:bg-slate-800 text-[10px] text-cyan-200 cursor-pointer"
            >
              <StepForward className="w-2.5 h-2.5 text-cyan-400" />
              <span>Step</span>
            </button>
          )}
        </div>
      </div>

      {/* Status Flags (SREG / xPSR) & Executed Instruction Strip */}
      <div className="px-2.5 py-1.5 border-b border-slate-800/80 bg-[#09101b] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="CPU Status Flags">
          <span className="font-mono text-[10px] text-slate-400 uppercase tracking-wide mr-0.5">
            {regWidthBits === 8 ? 'SREG' : 'PSR'}{' '}
            <span className="text-slate-200 tabular-nums">
              0x{sregByte.toString(16).toUpperCase().padStart(2, '0')}
            </span>
          </span>
          {FLAG_META.map((flag) => {
            const active = Boolean(flags[flag.key]);
            return (
              <div
                key={flag.key}
                data-testid={`cpu-flag-${flag.key}`}
                data-active={active ? 'true' : 'false'}
                title={`${flag.key} — ${flag.name}: ${active ? 'SET (1)' : 'CLEAR (0)'}`}
                className={`flex items-center gap-1 px-1.5 py-0.5 rounded border font-mono text-[10px] tabular-nums transition-colors ${
                  active
                    ? flag.activeClass
                    : 'border-slate-800 bg-[#060a11] text-slate-500'
                }`}
              >
                <span className="font-bold">{flag.key}</span>
                <span className="text-[9px] opacity-85">{active ? '1' : '0'}</span>
              </div>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 font-mono text-[10px] text-slate-300 truncate max-w-[420px]">
          <Activity className="w-3 h-3 text-cyan-400 shrink-0" />
          <span className="text-slate-500 shrink-0">EXEC:</span>
          <span className="truncate text-cyan-200" title={lastInstrText}>
            {lastInstrText}
          </span>
        </div>
      </div>

      {/* Main Split: R0-R31 Register Bank + Live PC Instruction Stream / SRAM Watch */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
        {/* R0-R31 Register Bank */}
        <div className="lg:col-span-8 overflow-y-auto p-2 border-b lg:border-b-0 lg:border-r border-slate-800/80">
          {visibleRegisters.length === 0 ? (
            <div className="h-full flex items-center justify-center text-[11px] font-mono text-slate-500">
              All 32 general-purpose registers are 0x00. Step or run simulation to observe register writes.
            </div>
          ) : (
            <div
              data-testid="cpu-register-bank"
              className="grid grid-cols-4 sm:grid-cols-8 gap-1 font-mono tabular-nums"
            >
              {visibleRegisters.map(({ index, value, changed, role }) => {
                const nonZero = value !== 0;
                return (
                  <div
                    key={index}
                    data-testid={`cpu-reg-R${index}`}
                    data-changed={changed ? 'true' : 'false'}
                    title={`R${index} (${role}): ${value} (0x${(value >>> 0).toString(16).toUpperCase()})`}
                    className={`rounded border px-1.5 py-1 transition-colors ${
                      changed
                        ? 'border-cyan-400/75 bg-cyan-500/15 text-cyan-100'
                        : nonZero
                          ? 'border-amber-500/35 bg-amber-500/10 text-amber-100'
                          : 'border-slate-800/90 bg-[#050910] text-slate-400'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-[9px] leading-tight">
                      <span className={changed ? 'text-cyan-300 font-bold' : 'text-slate-400 font-semibold'}>
                        R{index}
                      </span>
                      <span className="text-[8px] text-slate-500 truncate">{role}</span>
                    </div>
                    <div
                      className={`text-[10px] leading-tight mt-0.5 truncate ${
                        changed
                          ? 'text-cyan-200 font-semibold'
                          : nonZero
                            ? 'text-amber-200'
                            : 'text-slate-500'
                      }`}
                    >
                      {formatRegValue(value, regWidthBits, radix)}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Synchronized Next Instruction Window & SRAM Watch */}
        <div className="lg:col-span-4 overflow-y-auto p-2 font-mono text-[10px] tabular-nums space-y-2 bg-[#060a12]">
          <div>
            <div className="text-[9px] uppercase tracking-wider text-slate-400 mb-1 flex items-center justify-between">
              <span>Instruction Pipeline (PC)</span>
              <span className="text-slate-500">{disassembly.length} ops</span>
            </div>
            <div className="space-y-0.5 max-h-24 overflow-y-auto">
              {disassembly.length === 0 ? (
                <div className="text-slate-500">No compiled instructions.</div>
              ) : (
                disassembly.map((row, idx) => {
                  const isCurrent = row.segment === segment && row.index === pcIndex;
                  return (
                    <div
                      key={`${row.segment}_${row.index}_${idx}`}
                      className={`flex items-center justify-between gap-1.5 px-1.5 py-0.5 rounded ${
                        isCurrent ? 'bg-cyan-500/20 text-cyan-200 font-semibold' : 'text-slate-400'
                      }`}
                    >
                      <span className="truncate">
                        {isCurrent ? '▶ ' : '  '}
                        {row.segment[0]}[{String(row.index).padStart(2, '0')}] {row.text}
                      </span>
                      <span className="text-[9px] text-slate-500 shrink-0">{row.cycles}c</span>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="border-t border-slate-800/80 pt-1.5">
            <div className="text-[9px] uppercase tracking-wider text-slate-400 mb-1">
              Mapped SRAM Symbols ({varEntries.length})
            </div>
            {varEntries.length === 0 ? (
              <div className="text-slate-600 text-[9px]">No firmware variables allocated</div>
            ) : (
              <div className="space-y-0.5">
                {varEntries.map(([name, val]) => (
                  <div key={name} className="flex items-center justify-between gap-2 text-[10px]">
                    <span className="text-slate-400 truncate">{name}</span>
                    <span className="text-amber-300 truncate">{String(val)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
