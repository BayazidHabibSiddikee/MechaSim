import { CircuitComponent, SimulationSnapshot } from '../types/circuit';
import { extractPhysicalIoDevices } from './ioMapping';
import { ForceValue, LadderNode, PLCMemory, PLCProgram } from './types';

export type PlcWatchDomain = 'I' | 'Q' | 'M';

export interface PlcWatchEntry {
  address: string;
  domain: PlcWatchDomain;
  value: boolean;
  force: ForceValue;
  alias?: string;
  referencedInProgram: boolean;
  rungNumbers: number[];
  deviceLabel?: string;
  deviceActive?: boolean;
  deviceDetail?: string;
}

export interface PlcWatchTransition {
  id: string;
  scanCount: number;
  address: string;
  domain: PlcWatchDomain;
  alias?: string;
  prev: boolean;
  next: boolean;
  source: 'scan' | 'force';
}

function comparePlcAddresses(a: string, b: string): number {
  const ma = /^([IQMTC])(\d+)(?:\.(\d+))?/i.exec(a);
  const mb = /^([IQMTC])(\d+)(?:\.(\d+))?/i.exec(b);
  if (ma && mb && ma[1] === mb[1]) {
    const major = Number(ma[2]) - Number(mb[2]);
    if (major !== 0) return major;
    return Number(ma[3] ?? 0) - Number(mb[3] ?? 0);
  }
  return a.localeCompare(b);
}

function collectNodeAddresses(node: LadderNode, out: Set<string>): void {
  if (node.kind === 'SERIES') {
    for (const child of node.children) collectNodeAddresses(child, out);
    return;
  }
  if (node.kind === 'PARALLEL') {
    for (const branch of node.branches) collectNodeAddresses(branch, out);
    return;
  }
  if ('address' in node && typeof node.address === 'string') {
    const clean = node.address.trim().toUpperCase().replace(/\.Q$/i, '');
    if (clean) out.add(clean);
  }
}

/**
 * Collects 1-based rung indices referencing each PLC address (I/Q/M/T/C) in `program`.
 */
export function collectProgramBitReferences(program: PLCProgram): Record<string, number[]> {
  const refs: Record<string, number[]> = {};
  program.rungs.forEach((rung, idx) => {
    const addrs = new Set<string>();
    collectNodeAddresses(rung.root, addrs);
    for (const addr of addrs) {
      if (!refs[addr]) refs[addr] = [];
      refs[addr].push(idx + 1);
    }
  });
  return refs;
}

/**
 * Builds sorted live watch entries for Inputs (I), Outputs (Q), and Internal Bits (M),
 * enriching every bit with live scan memory, force overrides, symbol aliases, rung references,
 * and coupled 2D physical device metadata.
 */
export function buildPlcWatchEntries({
  program,
  memory,
  forces,
  components = [],
  simSnapshot = null,
}: {
  program: PLCProgram;
  memory: PLCMemory;
  forces: Record<string, ForceValue>;
  components?: CircuitComponent[];
  simSnapshot?: SimulationSnapshot | null;
}): {
  inputs: PlcWatchEntry[];
  outputs: PlcWatchEntry[];
  internals: PlcWatchEntry[];
} {
  const rungRefs = collectProgramBitReferences(program);
  const devices = extractPhysicalIoDevices(components, simSnapshot);
  const deviceByAddr = new Map<string, { label: string; active: boolean; detail: string }>();

  for (const dev of devices) {
    if (!dev.effectiveAddress) continue;
    const existing = deviceByAddr.get(dev.effectiveAddress);
    const label = `${dev.compName} · ${dev.portName}`;
    if (!existing) {
      deviceByAddr.set(dev.effectiveAddress, {
        label,
        active: dev.isLiveActive,
        detail: dev.liveDetail,
      });
    } else {
      deviceByAddr.set(dev.effectiveAddress, {
        label: `${existing.label}, ${dev.compName}`,
        active: existing.active || dev.isLiveActive,
        detail: existing.detail || dev.liveDetail,
      });
    }
  }

  const inputKeys = new Set<string>(Object.keys(memory.I));
  const outputKeys = new Set<string>(Object.keys(memory.Q));
  const internalKeys = new Set<string>(Object.keys(memory.M));

  // Ensure standard byte 0..1 slots are always visible even with empty/partial memory snapshots
  for (let i = 0; i < 8; i++) {
    inputKeys.add(`I0.${i}`);
    outputKeys.add(`Q0.${i}`);
    internalKeys.add(`M0.${i}`);
  }

  const extraSources = [
    ...Object.keys(program.symbolTable ?? {}),
    ...Object.keys(rungRefs),
    ...Object.keys(forces),
    ...Array.from(deviceByAddr.keys()),
  ];

  for (const raw of extraSources) {
    const addr = raw.trim().toUpperCase();
    if (/^I\d+\.\d+$/.test(addr)) inputKeys.add(addr);
    else if (/^Q\d+\.\d+$/.test(addr)) outputKeys.add(addr);
    else if (/^M\d+\.\d+$/.test(addr)) internalKeys.add(addr);
  }

  const toEntries = (keys: Set<string>, domain: PlcWatchDomain, map: Record<string, boolean>) =>
    Array.from(keys)
      .sort(comparePlcAddresses)
      .map((address): PlcWatchEntry => {
        const rungs = rungRefs[address] ?? [];
        const dev = deviceByAddr.get(address);
        return {
          address,
          domain,
          value: Boolean(map[address]),
          force: forces[address] ?? 'AUTO',
          alias: program.symbolTable?.[address],
          referencedInProgram: rungs.length > 0,
          rungNumbers: rungs,
          deviceLabel: dev?.label,
          deviceActive: dev?.active,
          deviceDetail: dev?.detail,
        };
      });

  return {
    inputs: toEntries(inputKeys, 'I', memory.I),
    outputs: toEntries(outputKeys, 'Q', memory.Q),
    internals: toEntries(internalKeys, 'M', memory.M),
  };
}

/**
 * Filters watch entries by search query, active-only, or program-referenced scope,
 * keeping pinned addresses first.
 */
export function filterPlcWatchEntries(
  entries: PlcWatchEntry[],
  options: {
    query?: string;
    onlyActive?: boolean;
    onlyUsed?: boolean;
    pinnedAddresses?: Set<string>;
  }
): PlcWatchEntry[] {
  const q = (options.query ?? '').trim().toLowerCase();
  const pinned = options.pinnedAddresses;

  const filtered = entries.filter((entry) => {
    if (options.onlyActive && !entry.value && entry.force === 'AUTO') {
      return false;
    }
    if (
      options.onlyUsed &&
      !entry.referencedInProgram &&
      !entry.alias &&
      !entry.deviceLabel &&
      !entry.value &&
      entry.force === 'AUTO' &&
      !(pinned && pinned.has(entry.address))
    ) {
      return false;
    }
    if (!q) return true;
    return (
      entry.address.toLowerCase().includes(q) ||
      (entry.alias?.toLowerCase().includes(q) ?? false) ||
      (entry.deviceLabel?.toLowerCase().includes(q) ?? false)
    );
  });

  if (!pinned || pinned.size === 0) return filtered;

  return [...filtered].sort((a, b) => {
    const pa = pinned.has(a.address) ? 0 : 1;
    const pb = pinned.has(b.address) ? 0 : 1;
    if (pa !== pb) return pa - pb;
    return comparePlcAddresses(a.address, b.address);
  });
}

/**
 * Diffs two PLCMemory snapshots and emits real edge transitions observed across scans or force overrides.
 */
export function diffPlcWatchMemory(
  prevMemory: PLCMemory | null,
  nextMemory: PLCMemory,
  scanCount: number,
  symbolTable?: Record<string, string>,
  forces?: Record<string, ForceValue>
): PlcWatchTransition[] {
  if (!prevMemory) return [];

  const transitions: PlcWatchTransition[] = [];
  const domains: Array<{ domain: PlcWatchDomain; prevMap: Record<string, boolean>; nextMap: Record<string, boolean> }> = [
    { domain: 'I', prevMap: prevMemory.I, nextMap: nextMemory.I },
    { domain: 'Q', prevMap: prevMemory.Q, nextMap: nextMemory.Q },
    { domain: 'M', prevMap: prevMemory.M, nextMap: nextMemory.M },
  ];

  for (const { domain, prevMap, nextMap } of domains) {
    const keys = new Set<string>([...Object.keys(prevMap), ...Object.keys(nextMap)]);
    const sorted = Array.from(keys).sort(comparePlcAddresses);
    for (const address of sorted) {
      const prevVal = Boolean(prevMap[address]);
      const nextVal = Boolean(nextMap[address]);
      if (prevVal === nextVal) continue;
      const force = forces?.[address] ?? 'AUTO';
      transitions.push({
        id: `wt_${scanCount}_${address}_${nextVal ? 1 : 0}_${Math.random().toString(36).slice(2, 6)}`,
        scanCount,
        address,
        domain,
        alias: symbolTable?.[address],
        prev: prevVal,
        next: nextVal,
        source: force !== 'AUTO' ? 'force' : 'scan',
      });
    }
  }

  return transitions;
}
