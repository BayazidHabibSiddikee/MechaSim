import { LIMIT_SWITCH_TYPES } from '../symbols/catalog';
import { CircuitComponent } from '../types/circuit';
import { extractPhysicalIoDevices, extractProgramAddressUsage, isDualCoilValve, normalizePlcBitAddress } from './ioMapping';
import { ForceValue, LadderNode, PLCMemory, PLCProgram, ScanTelemetry } from './types';

export const MAX_TIMING_SAMPLES = 400;

export interface PlcTimingSample {
  scanIndex: number;
  timeMs: number;
  dtMs: number;
  plcRunning: boolean;
  inputs: Record<string, boolean>;
  outputs: Record<string, boolean>;
  markers: Record<string, boolean>;
  rungsActive: Record<string, boolean>;
  coilWriteStates: Record<string, { rungId: string; rungIndex: number; nodeId: string; energized: boolean }[]>;
  timers: Record<string, { elapsedMs: number; presetMs: number; q: boolean }>;
  counters: Record<string, { count: number; preset: number; q: boolean }>;
}

export type TimingTrackKind = 'DI' | 'RUNG' | 'DO' | 'MEM';

export interface TimingTrack {
  id: string;
  kind: TimingTrackKind;
  address: string;
  label: string;
  sublabel: string;
  rungId?: string;
  rungIndex?: number;
  compId?: string;
  transitions: number;
  currentHigh: boolean;
  readValue: (sample: PlcTimingSample) => boolean;
}

export type TimingFaultSeverity = 'error' | 'warning';
export type TimingFaultKind =
  | 'opposing_outputs'
  | 'double_coil_race'
  | 'sensor_paradox'
  | 'short_glitch'
  | 'sequence_stall';

export interface TimingSequenceFault {
  id: string;
  kind: TimingFaultKind;
  severity: TimingFaultSeverity;
  title: string;
  detail: string;
  startTimeMs: number;
  endTimeMs: number;
  scanIndex: number;
  sampleIndex: number;
  addresses: string[];
  rungId?: string;
  rungIndex?: number;
}

export interface TimingTransitionEvent {
  sampleIndex: number;
  scanIndex: number;
  timeMs: number;
  trackId: string;
  address: string;
  label: string;
  kind: TimingTrackKind;
  edge: 'rising' | 'falling';
}

function collectRungCoilWrites(
  node: LadderNode,
  rungId: string,
  rungIndex: number,
  nodePower: Record<string, { in: boolean; out: boolean }>,
  out: Record<string, { rungId: string; rungIndex: number; nodeId: string; energized: boolean }[]>
) {
  if (node.kind === 'SERIES') {
    for (const child of node.children) {
      collectRungCoilWrites(child, rungId, rungIndex, nodePower, out);
    }
    return;
  }
  if (node.kind === 'PARALLEL') {
    for (const branch of node.branches) {
      collectRungCoilWrites(branch, rungId, rungIndex, nodePower, out);
    }
    return;
  }
  if (node.kind === 'COIL' && node.address) {
    const addr = node.address.trim().toUpperCase();
    const pwr = nodePower[node.id];
    if (!out[addr]) out[addr] = [];
    out[addr].push({
      rungId,
      rungIndex,
      nodeId: node.id,
      energized: Boolean(pwr?.in),
    });
  }
}

/**
 * Captures an immutable scan sample combining live sensor inputs, rung power evaluation,
 * coil write states, timers/counters, and physical outputs.
 */
export function capturePlcTimingSample(params: {
  scanIndex: number;
  timeMs: number;
  dtMs: number;
  plcRunning: boolean;
  memory: PLCMemory;
  program: PLCProgram;
  telemetry: ScanTelemetry;
}): PlcTimingSample {
  const { scanIndex, timeMs, dtMs, plcRunning, memory, program, telemetry } = params;

  const rungsActive: Record<string, boolean> = {};
  const coilWriteStates: PlcTimingSample['coilWriteStates'] = {};

  program.rungs.forEach((rung, idx) => {
    rungsActive[rung.id] = plcRunning && Boolean(telemetry.nodePower[rung.root.id]?.out);
    if (plcRunning) {
      collectRungCoilWrites(rung.root, rung.id, idx, telemetry.nodePower, coilWriteStates);
    }
  });

  const timers: PlcTimingSample['timers'] = {};
  for (const [k, v] of Object.entries(memory.T)) {
    timers[k] = { elapsedMs: v.elapsedMs, presetMs: v.presetMs, q: v.q };
  }

  const counters: PlcTimingSample['counters'] = {};
  for (const [k, v] of Object.entries(memory.C)) {
    counters[k] = { count: v.count, preset: v.preset, q: v.q };
  }

  return {
    scanIndex,
    timeMs,
    dtMs,
    plcRunning,
    inputs: { ...memory.I },
    outputs: { ...memory.Q },
    markers: { ...memory.M },
    rungsActive,
    coilWriteStates,
    timers,
    counters,
  };
}

function countTransitions(
  samples: PlcTimingSample[],
  reader: (s: PlcTimingSample) => boolean
): number {
  let count = 0;
  for (let i = 1; i < samples.length; i++) {
    if (reader(samples[i]) !== reader(samples[i - 1])) count++;
  }
  return count;
}

/**
 * Builds ordered waveform tracks comparing physical sensors/inputs directly against
 * active Ladder rungs, output coils, and internal timers/counters/markers.
 */
export function buildTimingTracks(
  program: PLCProgram,
  components: CircuitComponent[],
  samples: PlcTimingSample[],
  forces: Record<string, ForceValue> = {}
): TimingTrack[] {
  const tracks: TimingTrack[] = [];
  const devices = extractPhysicalIoDevices(components);
  const usage = extractProgramAddressUsage(program);
  const lastSample = samples[samples.length - 1];

  const deviceByAddr = new Map<string, ReturnType<typeof extractPhysicalIoDevices>[number]>();
  for (const d of devices) {
    if (d.effectiveAddress && !deviceByAddr.has(d.effectiveAddress)) {
      deviceByAddr.set(d.effectiveAddress, d);
    }
  }

  const anySampleHigh = (reader: (s: PlcTimingSample) => boolean) =>
    samples.some((s) => reader(s));

  // 1. Sensors & Physical Inputs (DI)
  const diSet = new Set<string>();
  for (const d of devices) {
    if (d.direction === 'DI' && d.effectiveAddress) diSet.add(d.effectiveAddress);
  }
  for (const addr of Object.keys(usage)) {
    if (/^I\d+\.\d+$/.test(addr)) diSet.add(addr);
  }
  for (const addr of Object.keys(forces)) {
    if (/^I\d+\.\d+$/.test(addr)) diSet.add(addr);
  }
  for (const s of samples) {
    for (const [k, v] of Object.entries(s.inputs)) {
      if (v) diSet.add(k);
    }
  }

  Array.from(diSet)
    .sort()
    .forEach((addr) => {
      const reader = (s: PlcTimingSample) => Boolean(s.inputs[addr]);
      const dev = deviceByAddr.get(addr);
      const sym = program.symbolTable?.[addr];
      const label = sym || dev?.deviceTag || dev?.compName || addr;
      const sublabel = dev ? dev.compName : 'Digital Input';
      tracks.push({
        id: `DI:${addr}`,
        kind: 'DI',
        address: addr,
        label,
        sublabel,
        compId: dev?.compId,
        transitions: countTransitions(samples, reader),
        currentHigh: lastSample ? reader(lastSample) : false,
        readValue: reader,
      });
    });

  // 2. Ladder Program Rungs (NW 1..N)
  program.rungs.forEach((rung, idx) => {
    const reader = (s: PlcTimingSample) => Boolean(s.rungsActive[rung.id]);
    tracks.push({
      id: `RUNG:${rung.id}`,
      kind: 'RUNG',
      address: `NW ${idx + 1}`,
      label: rung.comment?.trim() || `Network ${idx + 1}`,
      sublabel: 'Ladder Rung',
      rungId: rung.id,
      rungIndex: idx,
      transitions: countTransitions(samples, reader),
      currentHigh: lastSample ? reader(lastSample) : false,
      readValue: reader,
    });
  });

  // 3. Physical Outputs (DO)
  const doSet = new Set<string>();
  for (const d of devices) {
    if (d.direction === 'DO' && d.effectiveAddress) doSet.add(d.effectiveAddress);
  }
  for (const addr of Object.keys(usage)) {
    if (/^Q\d+\.\d+$/.test(addr)) doSet.add(addr);
  }
  for (const addr of Object.keys(forces)) {
    if (/^Q\d+\.\d+$/.test(addr)) doSet.add(addr);
  }
  for (const s of samples) {
    for (const [k, v] of Object.entries(s.outputs)) {
      if (v) doSet.add(k);
    }
  }

  Array.from(doSet)
    .sort()
    .forEach((addr) => {
      const reader = (s: PlcTimingSample) => Boolean(s.outputs[addr]);
      const dev = deviceByAddr.get(addr);
      const sym = program.symbolTable?.[addr];
      const label = sym || dev?.deviceTag || dev?.compName || addr;
      const sublabel = dev ? dev.compName : 'Digital Output';
      tracks.push({
        id: `DO:${addr}`,
        kind: 'DO',
        address: addr,
        label,
        sublabel,
        compId: dev?.compId,
        transitions: countTransitions(samples, reader),
        currentHigh: lastSample ? reader(lastSample) : false,
        readValue: reader,
      });
    });

  // 4. Internal Memory Bits (M) & Timer/Counter Q Outputs (T / C)
  const memSet = new Set<string>();
  for (const addr of Object.keys(usage)) {
    if (/^M\d+\.\d+$/.test(addr)) memSet.add(addr);
  }
  for (const addr of Object.keys(forces)) {
    if (/^M\d+\.\d+$/.test(addr)) memSet.add(addr);
  }
  for (const s of samples) {
    for (const [k, v] of Object.entries(s.markers)) {
      if (v) memSet.add(k);
    }
  }

  Array.from(memSet)
    .sort()
    .forEach((addr) => {
      const reader = (s: PlcTimingSample) => Boolean(s.markers[addr]);
      const sym = program.symbolTable?.[addr];
      tracks.push({
        id: `MEM:${addr}`,
        kind: 'MEM',
        address: addr,
        label: sym || addr,
        sublabel: 'Memory Bit',
        transitions: countTransitions(samples, reader),
        currentHigh: lastSample ? reader(lastSample) : false,
        readValue: reader,
      });
    });

  const timerSet = new Set<string>();
  for (const addr of Object.keys(usage)) {
    const clean = addr.replace(/\.Q$/i, '');
    if (/^T\d+$/.test(clean)) timerSet.add(clean);
  }
  for (const s of samples) {
    for (const k of Object.keys(s.timers)) timerSet.add(k);
  }
  Array.from(timerSet)
    .sort()
    .forEach((addr) => {
      const reader = (s: PlcTimingSample) => Boolean(s.timers[addr]?.q);
      const sym = program.symbolTable?.[addr];
      if (!anySampleHigh(reader) && !usage[addr] && !usage[`${addr}.Q`]) return;
      tracks.push({
        id: `MEM:${addr}.Q`,
        kind: 'MEM',
        address: `${addr}.Q`,
        label: sym || `${addr} Done`,
        sublabel: 'Timer Output',
        transitions: countTransitions(samples, reader),
        currentHigh: lastSample ? reader(lastSample) : false,
        readValue: reader,
      });
    });

  const counterSet = new Set<string>();
  for (const addr of Object.keys(usage)) {
    const clean = addr.replace(/\.Q$/i, '');
    if (/^C\d+$/.test(clean)) counterSet.add(clean);
  }
  for (const s of samples) {
    for (const k of Object.keys(s.counters)) counterSet.add(k);
  }
  Array.from(counterSet)
    .sort()
    .forEach((addr) => {
      const reader = (s: PlcTimingSample) => Boolean(s.counters[addr]?.q);
      const sym = program.symbolTable?.[addr];
      if (!anySampleHigh(reader) && !usage[addr] && !usage[`${addr}.Q`]) return;
      tracks.push({
        id: `MEM:${addr}.Q`,
        kind: 'MEM',
        address: `${addr}.Q`,
        label: sym || `${addr} Done`,
        sublabel: 'Counter Output',
        transitions: countTransitions(samples, reader),
        currentHigh: lastSample ? reader(lastSample) : false,
        readValue: reader,
      });
    });

  return tracks;
}

/**
 * Analyzes captured scan history for industrial sequence race conditions & logic faults:
 * - Opposing Extend/Retract coils energized simultaneously
 * - Double-coil scan-order overwrites between rungs
 * - Mutually-exclusive home/extended reed sensor paradoxes
 * - Single-scan output glitches (sub-cycle flicker)
 * - Sequence stalls / actuator timeouts (> 5000ms without state change)
 */
export function analyzeTimingSequence(
  program: PLCProgram,
  components: CircuitComponent[],
  samples: PlcTimingSample[]
): TimingSequenceFault[] {
  if (samples.length === 0) return [];
  const faults: TimingSequenceFault[] = [];

  // 1. Identify opposing coil output pairs from physical directional valves
  const opposingPairs: Array<{ a: string; b: string; label: string }> = [];
  let foundExplicitValve = false;
  for (const c of components) {
    if (!isDualCoilValve(c.type)) continue;
    const pinA = normalizePlcBitAddress(c.properties.plc_output);
    const pinB = normalizePlcBitAddress(c.properties.plc_output_b);
    if (pinA && pinB && pinA !== pinB) {
      opposingPairs.push({ a: pinA, b: pinB, label: c.name || 'Dual-Coil Valve' });
      foundExplicitValve = true;
    }
  }
  // Standard preset convention fallback (Q0.0 Extend / Q0.1 Retract) when both are dual-coil symbols or Y1/Y2
  if (!foundExplicitValve) {
    const symA = (program.symbolTable?.['Q0.0'] ?? '').toUpperCase();
    const symB = (program.symbolTable?.['Q0.1'] ?? '').toUpperCase();
    const looksLikePair =
      symA.includes('Y1') ||
      symB.includes('Y2') ||
      (symA.includes('EXT') && symB.includes('RET'));
    if (looksLikePair) {
      opposingPairs.push({ a: 'Q0.0', b: 'Q0.1', label: 'Extend/Retract Coils' });
    }
  }

  for (const pair of opposingPairs) {
    let activeStartIdx: number | null = null;
    for (let i = 0; i < samples.length; i++) {
      const bothOn = Boolean(samples[i].outputs[pair.a]) && Boolean(samples[i].outputs[pair.b]);
      if (bothOn && activeStartIdx === null) {
        activeStartIdx = i;
      } else if (!bothOn && activeStartIdx !== null) {
        const start = samples[activeStartIdx];
        const end = samples[i - 1];
        faults.push({
          id: `opp-${pair.a}-${pair.b}-${start.scanIndex}`,
          kind: 'opposing_outputs',
          severity: 'error',
          title: `Opposing Coils Conflict (${pair.a} & ${pair.b})`,
          detail: `${pair.label} had both Extend (${pair.a}) and Retract (${pair.b}) energized simultaneously from ${(start.timeMs / 1000).toFixed(2)}s to ${(end.timeMs / 1000).toFixed(2)}s.`,
          startTimeMs: start.timeMs,
          endTimeMs: end.timeMs,
          scanIndex: start.scanIndex,
          sampleIndex: activeStartIdx,
          addresses: [pair.a, pair.b],
        });
        activeStartIdx = null;
      }
    }
    if (activeStartIdx !== null) {
      const start = samples[activeStartIdx];
      const end = samples[samples.length - 1];
      faults.push({
        id: `opp-${pair.a}-${pair.b}-${start.scanIndex}`,
        kind: 'opposing_outputs',
        severity: 'error',
        title: `Opposing Coils Conflict (${pair.a} & ${pair.b})`,
        detail: `${pair.label} had both ${pair.a} and ${pair.b} energized simultaneously starting at ${(start.timeMs / 1000).toFixed(2)}s.`,
        startTimeMs: start.timeMs,
        endTimeMs: end.timeMs,
        scanIndex: start.scanIndex,
        sampleIndex: activeStartIdx,
        addresses: [pair.a, pair.b],
      });
    }
  }

  // 2. Detect double-coil scan-order race overwrites within a single scan
  const recordedDoubleCoilKeys = new Set<string>();
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    for (const [addr, writes] of Object.entries(s.coilWriteStates)) {
      if (writes.length < 2) continue;
      // Check if writes disagree in the same scan (one rung turned ON, later rung overwrote OFF or vice versa)
      const firstOn = writes.findIndex((w) => w.energized);
      const lastWrite = writes[writes.length - 1];
      if (firstOn >= 0 && !lastWrite.energized) {
        const key = `${addr}:${writes[firstOn].rungId}->${lastWrite.rungId}`;
        if (!recordedDoubleCoilKeys.has(key)) {
          recordedDoubleCoilKeys.add(key);
          faults.push({
            id: `dcr-${addr}-${s.scanIndex}`,
            kind: 'double_coil_race',
            severity: 'error',
            title: `Double-Coil Overwrite on ${addr}`,
            detail: `NW ${writes[firstOn].rungIndex + 1} energized ${addr}, but NW ${lastWrite.rungIndex + 1} overwrote it to 0 in the same scan (#${s.scanIndex}).`,
            startTimeMs: s.timeMs,
            endTimeMs: s.timeMs,
            scanIndex: s.scanIndex,
            sampleIndex: i,
            addresses: [addr],
            rungId: lastWrite.rungId,
            rungIndex: lastWrite.rungIndex,
          });
        }
      }
    }
  }

  // 3. Detect mutually-exclusive home/extended reed switch paradoxes
  const reedDevices = extractPhysicalIoDevices(components).filter(
    (d) => LIMIT_SWITCH_TYPES.has(d.compType) && Boolean(d.effectiveAddress)
  );
  const homeAddr =
    reedDevices.find((d) => d.deviceTag.toLowerCase() === 'a0')?.effectiveAddress ??
    ((program.symbolTable?.['I0.2'] ?? '').toLowerCase().includes('a0') ? 'I0.2' : '');
  const extAddr =
    reedDevices.find((d) => d.deviceTag.toLowerCase() === 'a1')?.effectiveAddress ??
    ((program.symbolTable?.['I0.3'] ?? '').toLowerCase().includes('a1') ? 'I0.3' : '');

  if (homeAddr && extAddr && homeAddr !== extAddr) {
    let paradoxIdx: number | null = null;
    for (let i = 0; i < samples.length; i++) {
      const both = Boolean(samples[i].inputs[homeAddr]) && Boolean(samples[i].inputs[extAddr]);
      if (both && paradoxIdx === null) {
        paradoxIdx = i;
      } else if (!both && paradoxIdx !== null) {
        const start = samples[paradoxIdx];
        const end = samples[i - 1];
        faults.push({
          id: `paradox-${homeAddr}-${extAddr}-${start.scanIndex}`,
          kind: 'sensor_paradox',
          severity: 'warning',
          title: `Overlapping Limit Sensors (${homeAddr} & ${extAddr})`,
          detail: `Home (${homeAddr}) and Extended (${extAddr}) sensors read HIGH simultaneously from ${(start.timeMs / 1000).toFixed(2)}s to ${(end.timeMs / 1000).toFixed(2)}s.`,
          startTimeMs: start.timeMs,
          endTimeMs: end.timeMs,
          scanIndex: start.scanIndex,
          sampleIndex: paradoxIdx,
          addresses: [homeAddr, extAddr],
        });
        paradoxIdx = null;
      }
    }
    if (paradoxIdx !== null) {
      const start = samples[paradoxIdx];
      const end = samples[samples.length - 1];
      faults.push({
        id: `paradox-${homeAddr}-${extAddr}-${start.scanIndex}`,
        kind: 'sensor_paradox',
        severity: 'warning',
        title: `Overlapping Limit Sensors (${homeAddr} & ${extAddr})`,
        detail: `Home (${homeAddr}) and Extended (${extAddr}) sensors both read HIGH starting at ${(start.timeMs / 1000).toFixed(2)}s.`,
        startTimeMs: start.timeMs,
        endTimeMs: end.timeMs,
        scanIndex: start.scanIndex,
        sampleIndex: paradoxIdx,
        addresses: [homeAddr, extAddr],
      });
    }
  }

  // 4. Detect 1-scan transient output glitches (race pulse on Q0.x)
  const outputKeys = new Set<string>();
  for (const s of samples) {
    for (const k of Object.keys(s.outputs)) outputKeys.add(k);
  }
  for (const qAddr of Array.from(outputKeys).sort()) {
    for (let i = 1; i < samples.length - 1; i++) {
      const prev = Boolean(samples[i - 1].outputs[qAddr]);
      const cur = Boolean(samples[i].outputs[qAddr]);
      const next = Boolean(samples[i + 1].outputs[qAddr]);
      if (!prev && cur && !next) {
        faults.push({
          id: `glitch-${qAddr}-${samples[i].scanIndex}`,
          kind: 'short_glitch',
          severity: 'warning',
          title: `Single-Scan Output Glitch (${qAddr})`,
          detail: `${qAddr} pulsed HIGH for 1 scan (#${samples[i].scanIndex} at ${(samples[i].timeMs / 1000).toFixed(2)}s) and immediately dropped — verify rung interlocks or edge triggers.`,
          startTimeMs: samples[i].timeMs,
          endTimeMs: samples[i].timeMs,
          scanIndex: samples[i].scanIndex,
          sampleIndex: i,
          addresses: [qAddr],
        });
      }
    }
  }

  // 5. Detect sequence stalls (outputs energized for > 5000ms without any I/O state change)
  if (samples.length >= 2) {
    let lastChangeIdx = 0;
    const statesEqual = (a: PlcTimingSample, b: PlcTimingSample) => {
      for (const k of new Set([...Object.keys(a.inputs), ...Object.keys(b.inputs)])) {
        if (Boolean(a.inputs[k]) !== Boolean(b.inputs[k])) return false;
      }
      for (const k of new Set([...Object.keys(a.outputs), ...Object.keys(b.outputs)])) {
        if (Boolean(a.outputs[k]) !== Boolean(b.outputs[k])) return false;
      }
      return true;
    };

    for (let i = 1; i < samples.length; i++) {
      if (!statesEqual(samples[i - 1], samples[i])) {
        lastChangeIdx = i;
      }
    }

    const tail = samples[samples.length - 1];
    const idleAnchor = samples[lastChangeIdx];
    const stalledDurationMs = tail.timeMs - idleAnchor.timeMs;
    const activeOutputs = Object.entries(tail.outputs)
      .filter(([, v]) => v)
      .map(([k]) => k);

    if (stalledDurationMs >= 5000 && activeOutputs.length > 0 && tail.plcRunning) {
      faults.push({
        id: `stall-${idleAnchor.scanIndex}`,
        kind: 'sequence_stall',
        severity: 'warning',
        title: `Sequence Stall (${(stalledDurationMs / 1000).toFixed(1)}s Idle)`,
        detail: `Output${activeOutputs.length > 1 ? 's' : ''} ${activeOutputs.join(', ')} stayed energized for ${(stalledDurationMs / 1000).toFixed(1)}s with no sensor transition — check actuator air/oil supply or next limit switch.`,
        startTimeMs: idleAnchor.timeMs,
        endTimeMs: tail.timeMs,
        scanIndex: idleAnchor.scanIndex,
        sampleIndex: lastChangeIdx,
        addresses: activeOutputs,
      });
    }
  }

  return faults;
}

/**
 * Extracts chronological rising/falling edge events across visible tracks for step-by-step sequence debugging.
 */
export function extractTimingTransitions(
  samples: PlcTimingSample[],
  tracks: TimingTrack[],
  maxEvents = 80
): TimingTransitionEvent[] {
  if (samples.length < 2) return [];
  const events: TimingTransitionEvent[] = [];

  for (let i = 1; i < samples.length; i++) {
    const prev = samples[i - 1];
    const cur = samples[i];
    for (const track of tracks) {
      const pVal = track.readValue(prev);
      const cVal = track.readValue(cur);
      if (pVal !== cVal) {
        events.push({
          sampleIndex: i,
          scanIndex: cur.scanIndex,
          timeMs: cur.timeMs,
          trackId: track.id,
          address: track.address,
          label: track.label,
          kind: track.kind,
          edge: cVal ? 'rising' : 'falling',
        });
      }
    }
  }

  return events.slice(-maxEvents).reverse();
}
