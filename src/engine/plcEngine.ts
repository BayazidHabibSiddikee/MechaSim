import type { ForceValue } from '../plc/types';
import { PLCEngine } from '../plc/PLCEngine';
import { evaluatePlcBooleanExpr as sharedEvaluatePlcBooleanExpr } from '../plc/booleanExpression';
import { compilePlcTextProgram } from '../plc/structuredTextCompiler';
import { samplePlcInputVoltage as sharedSamplePlcInputVoltage } from '../plc/runtimeSemantics';

/**
 * Deterministic Industrial PLC Scan Engine (IEC 61131-3 inspired).
 *
 * Executes a strict 3-phase scan cycle every physics tick:
 *   1. INPUT SCAN: Sample physical voltage on I0.0..I0.7 (>=15V = TRUE, <=5V = FALSE, hysteresis between 5V–15V).
 *   2. PROGRAM EXECUTION: Evaluate Ladder / Structured Text rungs, TON/TOF timers, and CTU counters top-to-bottom.
 *   3. OUTPUT WRITE: Latch Q0.0..Q0.7 coils to drive 24V onto physical PLC output terminals.
 */

export const PLC_INPUT_PORTS = [
  'I0.0',
  'I0.1',
  'I0.2',
  'I0.3',
  'I0.4',
  'I0.5',
  'I0.6',
  'I0.7',
] as const;

export const PLC_OUTPUT_PORTS = [
  'Q0.0',
  'Q0.1',
  'Q0.2',
  'Q0.3',
  'Q0.4',
  'Q0.5',
  'Q0.6',
  'Q0.7',
] as const;

export const PLC_16_INPUT_PORTS = [
  'I0.0',
  'I0.1',
  'I0.2',
  'I0.3',
  'I0.4',
  'I0.5',
  'I0.6',
  'I0.7',
  'I1.0',
  'I1.1',
  'I1.2',
  'I1.3',
  'I1.4',
  'I1.5',
  'I1.6',
  'I1.7',
] as const;

export const PLC_16_OUTPUT_PORTS = [
  'Q0.0',
  'Q0.1',
  'Q0.2',
  'Q0.3',
  'Q0.4',
  'Q0.5',
  'Q0.6',
  'Q0.7',
  'Q1.0',
  'Q1.1',
  'Q1.2',
  'Q1.3',
  'Q1.4',
  'Q1.5',
  'Q1.6',
  'Q1.7',
] as const;

export interface PlcTimerState {
  acc: number;
  done: boolean;
  preset: number;
}

export interface PlcCounterState {
  acc: number;
  done: boolean;
  preset: number;
  prevClk: boolean;
}

export interface PlcScanMemory {
  inputs: Record<string, boolean>;
  outputs: Record<string, boolean>;
  markers: Record<string, boolean>;
  timers: Record<string, PlcTimerState>;
  counters: Record<string, PlcCounterState>;
  edges?: Record<string, boolean>;
  scanCount: number;
  errors?: string[];
}

export interface PlcProgramPreset {
  id: string;
  name: string;
  description: string;
  code: string;
}

export const MTE3205_PLC_PROGRAM = [
  '// MTE 3205 6-Cylinder Carton Packaging Machine (16 DI / 16 DO)',
  '// Sequence: A+ -> B+ -> B- -> C+ -> D+ -> D- -> C- -> E+ -> E- -> A- -> F+ -> F-',
  '// Inputs: I0.0=Start, I0.1=Stop(NC), I0.2=E-Stop(NC)',
  '// Reeds:  I0.3=a0, I0.4=a1, I0.5=b0, I0.6=b1, I0.7=c0, I1.0=c1',
  '//         I1.1=d0, I1.2=d1, I1.3=e0, I1.4=e1, I1.5=f0, I1.6=f1',
  '// Run Latch M1.7 + Safe Reset when Stop or E-Stop opens',
  'M1.7 = (I0.0 OR M1.7) AND I0.1 AND I0.2',
  'M1.6 = NOT I0.1 OR NOT I0.2',
  'RESET(M0.0, M1.6)',
  'RESET(M0.1, M1.6)',
  'RESET(M0.2, M1.6)',
  'RESET(M0.3, M1.6)',
  'RESET(M0.4, M1.6)',
  'RESET(M0.5, M1.6)',
  'RESET(M0.6, M1.6)',
  'RESET(M0.7, M1.6)',
  'RESET(M1.0, M1.6)',
  'RESET(M1.1, M1.6)',
  'RESET(M1.2, M1.6)',
  'RESET(M1.3, M1.6)',
  '// 12-Cycle Batch Counter & 6.0s Auto-Resume Pause Timer',
  'CTU(C1, M1.3 AND I1.5, 12, T1.Q)',
  'TON(T1, C1.Q AND M1.7, 6.0)',
  'CTU_RESET(C1, T1.Q)',
  '// Idle detection before launching Step 1',
  'M1.5 = M0.0 OR M0.1 OR M0.2 OR M0.3 OR M0.4 OR M0.5 OR M0.6 OR M0.7 OR M1.0 OR M1.1 OR M1.2 OR M1.3',
  '// Step 12..1 SET/RESET Sequential State Machine (bottom-up avoids single-scan cascade)',
  'RESET(M1.3, M1.3 AND I1.5)',
  'SET(M1.3, M1.2 AND I1.6)',
  'RESET(M1.2, M1.2 AND I1.6)',
  'SET(M1.2, M1.1 AND I0.3)',
  'RESET(M1.1, M1.1 AND I0.3)',
  'SET(M1.1, M1.0 AND I1.3)',
  'RESET(M1.0, M1.0 AND I1.3)',
  'SET(M1.0, M0.7 AND I1.4)',
  'RESET(M0.7, M0.7 AND I1.4)',
  'SET(M0.7, M0.6 AND I0.7)',
  'RESET(M0.6, M0.6 AND I0.7)',
  'SET(M0.6, M0.5 AND I1.1)',
  'RESET(M0.5, M0.5 AND I1.1)',
  'SET(M0.5, M0.4 AND I1.2)',
  'RESET(M0.4, M0.4 AND I1.2)',
  'SET(M0.4, M0.3 AND I1.0)',
  'RESET(M0.3, M0.3 AND I1.0)',
  'SET(M0.3, M0.2 AND I0.5)',
  'RESET(M0.2, M0.2 AND I0.5)',
  'SET(M0.2, M0.1 AND I0.6)',
  'RESET(M0.1, M0.1 AND I0.6)',
  'SET(M0.1, M0.0 AND I0.4)',
  'RESET(M0.0, M0.0 AND I0.4)',
  'SET(M0.0, M1.7 AND I1.5 AND NOT C1.Q AND NOT M1.5)',
  '// Solenoid Outputs Y1..Y12 (5/2 Bistable Valves V1..V6)',
  'Q0.0 = M0.0 AND M1.7',
  'Q0.1 = M1.1 AND M1.7',
  'Q0.2 = M0.1 AND M1.7',
  'Q0.3 = M0.2 AND M1.7',
  'Q0.4 = M0.3 AND M1.7',
  'Q0.5 = M0.6 AND M1.7',
  'Q0.6 = M0.4 AND M1.7',
  'Q0.7 = M0.5 AND M1.7',
  'Q1.0 = M0.7 AND M1.7',
  'Q1.1 = M1.0 AND M1.7',
  'Q1.2 = M1.2 AND M1.7',
  'Q1.3 = M1.3 AND M1.7',
  'Q1.4 = C1.Q',
  'Q1.5 = M1.7',
].join('\n');

export const PLC_PROGRAM_PRESETS: PlcProgramPreset[] = [
  {
    id: 'auto_cycle_a',
    name: 'A+ A- Auto Cycle (Reed a0 / a1)',
    description:
      'I0.0=Start, I0.1=E-Stop(NC), I0.2=a0(0%), I0.3=a1(100%) -> Q0.0=Y1(Extend), Q0.1=Y2(Retract)',
    code: [
      '// Electro-Pneumatic Auto Cycle (A+ / A-)',
      '// I0.0: Start | I0.1: E-Stop (NC) | I0.2: Reed a0 | I0.3: Reed a1',
      'M0 = (I0.0 OR M0) AND I0.1',
      'Q0.0 = M0 AND I0.2 AND NOT I0.3',
      'TON(T1, M0 AND I0.3, 1.0)',
      'Q0.1 = M0 AND T1',
      'Q0.2 = M0',
    ].join('\n'),
  },
  {
    id: 'start_stop_latch',
    name: 'Start / Stop Seal-In + Timed Dwell',
    description: 'Classic industrial seal-in coil on M0 with 1.5s TON dwell before automatic return',
    code: [
      '// Seal-In Start/Stop with TON Dwell',
      'M0 = (I0.0 OR M0) AND I0.1 AND NOT T1',
      'Q0.0 = M0',
      'TON(T1, M0 AND I0.3, 1.5)',
      'Q0.1 = NOT M0 AND I0.1',
    ].join('\n'),
  },
  {
    id: 'ab_sequence',
    name: 'A+ B+ A- B- Two-Cylinder Sequence',
    description:
      'I0.0=Start, I0.1=E-Stop, I0.2=a0, I0.3=a1, I0.4=b0, I0.5=b1 -> Q0.0=Y1(A+), Q0.1=Y2(A-), Q0.2=Y3(B+), Q0.3=Y4(B-)',
    code: [
      '// Sequential A+ B+ A- B- Step Chain',
      'M0 = (I0.0 OR M0) AND I0.1',
      'M1 = (M0 AND I0.2 AND I0.4 AND NOT M2) OR (M1 AND NOT I0.3 AND M0)',
      'M2 = (M0 AND I0.3 AND I0.4 AND NOT M3) OR (M2 AND NOT I0.5 AND M0)',
      'M3 = (M0 AND I0.3 AND I0.5 AND NOT M4) OR (M3 AND NOT I0.2 AND M0)',
      'M4 = (M0 AND I0.2 AND I0.5) OR (M4 AND NOT I0.4 AND M0)',
      'Q0.0 = M1',
      'Q0.2 = M2',
      'Q0.1 = M3',
      'Q0.3 = M4',
    ].join('\n'),
  },
  {
    id: 'batch_counter',
    name: '3-Cycle Batch Counter (CTU)',
    description: 'Counts 3 full cylinder extensions on I0.3 (a1), lights Q0.3 Batch Done lamp',
    code: [
      '// 3-Part Batch Counter (Reset on I0.4)',
      'M0 = (I0.0 OR M0) AND I0.1 AND NOT C1',
      'Q0.0 = M0 AND I0.2 AND NOT I0.3',
      'Q0.1 = M0 AND I0.3',
      'CTU(C1, I0.3, 3, I0.4)',
      'Q0.3 = C1',
    ].join('\n'),
  },
  {
    id: 'mte3205_carton_machine',
    name: 'MTE 3205 6-Cyl Carton Machine (16I/16O)',
    description:
      '12-step A+ B+ B- C+ D+ D- C- E+ E- A- F+ F- sequence with 12-cycle CTU C1 and 6.0s TON T1 pause',
    code: MTE3205_PLC_PROGRAM,
  },
];

export const DEFAULT_PLC_PROGRAM = PLC_PROGRAM_PRESETS[0].code;

export function createEmptyPlcMemory(
  inputPorts: readonly string[] = PLC_INPUT_PORTS,
  outputPorts: readonly string[] = PLC_OUTPUT_PORTS,
  forces: Record<string, ForceValue> = {}
): PlcScanMemory {
  const inputs: Record<string, boolean> = {};
  const outputs: Record<string, boolean> = {};
  const markers: Record<string, boolean> = {};
  for (const p of inputPorts) inputs[p] = false;
  for (const p of outputPorts) outputs[p] = false;
  for (let i = 0; i < 8; i++) markers[`M${i}`] = false;
  for (let i = 0; i < 16; i++) markers[`M${Math.floor(i / 8)}.${i % 8}`] = false;
  return {
    inputs,
    outputs,
    markers,
    timers: {},
    counters: {},
    edges: {},
    scanCount: 0,
  };
}

/**
 * Sample physical voltage at a 24V industrial digital input with IEC 61131-2 Type 1 hysteresis:
 *   V >= 15V => TRUE
 *   V <= 5V  => FALSE
 *   5V..15V  => hold previous state
 */
export function samplePlcInputVoltage(voltage: number, prev: boolean): boolean {
  return sharedSamplePlcInputVoltage(voltage, prev);
}

/** Tokenize and recursively evaluate a boolean expression over I0.x..I1.x, Q0.x..Q1.x, M0..M7 / M0.x..M1.x, T1(.Q), C1(.Q), R_TRIG(sym), F_TRIG(sym). */
export function evaluatePlcBooleanExpr(
  expr: string,
  lookup: (symbol: string) => boolean,
  edgeEval?: (kind: 'R_TRIG' | 'F_TRIG', symbol: string, index: number) => boolean
): boolean {
  return sharedEvaluatePlcBooleanExpr(expr, lookup, edgeEval);
}

/**
 * Execute a text PLC program by compiling it to the same Ladder AST and scan
 * engine used by the standalone PLC workspace.
 */
export function executePlcScanCycle(
  programCode: string,
  inputVoltages: Record<string, number>,
  prevMemory: PlcScanMemory | undefined,
  dt: number,
  powered = true,
  advanceTimers = true,
  inputPorts: readonly string[] = PLC_INPUT_PORTS,
  outputPorts: readonly string[] = PLC_OUTPUT_PORTS,
  forces: Record<string, ForceValue> = {}
): PlcScanMemory {
  const previous = prevMemory
    ? {
        inputs: { ...prevMemory.inputs },
        outputs: { ...prevMemory.outputs },
        markers: { ...prevMemory.markers },
        timers: Object.fromEntries(Object.entries(prevMemory.timers).map(([key, value]) => [key, { ...value }])),
        counters: Object.fromEntries(Object.entries(prevMemory.counters).map(([key, value]) => [key, { ...value }])),
        edges: { ...(prevMemory.edges ?? {}) },
        scanCount: prevMemory.scanCount,
      }
    : createEmptyPlcMemory(inputPorts, outputPorts);

  const runtime = new PLCEngine(inputPorts.length, outputPorts.length);
  runtime.memory.I = Object.fromEntries(inputPorts.map((address) => [address, Boolean(previous.inputs[address])]));
  runtime.memory.Q = Object.fromEntries(outputPorts.map((address) => [address, Boolean(previous.outputs[address])]));
  runtime.memory.M = { ...runtime.memory.M, ...previous.markers };
  runtime.memory.T = Object.fromEntries(
    Object.entries(previous.timers).map(([address, timer]) => {
      const rawPresetMs = Number(timer.preset) * 1000;
      const presetMs = Number.isFinite(rawPresetMs)
        ? Math.min(Number.MAX_SAFE_INTEGER, Math.max(10, rawPresetMs))
        : 50;
      const rawElapsedMs = Number(timer.acc) * 1000;
      const elapsedMs = Number.isFinite(rawElapsedMs)
        ? Math.min(presetMs, Math.max(0, rawElapsedMs))
        : 0;
      return [address.trim().toUpperCase(), {
        elapsedMs,
        presetMs,
        q: Number.isFinite(rawElapsedMs) && Boolean(timer.done),
      }];
    })
  );
  runtime.memory.C = Object.fromEntries(
    Object.entries(previous.counters).map(([address, counter]) => {
      const rawCount = Number(counter.acc);
      const count = Number.isFinite(rawCount)
        ? Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.trunc(rawCount)))
        : 0;
      const rawPreset = Number(counter.preset);
      const preset = Number.isFinite(rawPreset)
        ? Math.min(Number.MAX_SAFE_INTEGER, Math.max(1, Math.trunc(rawPreset)))
        : 1;
      return [address.trim().toUpperCase(), {
        count,
        preset,
        q: count >= preset,
        prevIn: Boolean(counter.prevClk),
      }];
    })
  );
  runtime.memory.edges = { ...(previous.edges ?? {}) };
  // Each physical PLC receives only its own component-scoped simulation force table.
  for (const [address, mode] of Object.entries(forces)) {
    runtime.setForce(address, mode);
  }
  runtime.lastTelemetry = {
    scanCount: previous.scanCount,
    lastScanMs: 0,
    running: false,
    nodePower: {},
  };

  const toLegacyMemory = (errors?: string[]): PlcScanMemory => {
    const runtimeErrors = errors?.length
      ? errors
      : runtime.lastTelemetry.error
        ? [runtime.lastTelemetry.error]
        : undefined;
    return {
      inputs: { ...runtime.memory.I },
      outputs: { ...runtime.memory.Q },
      markers: { ...runtime.memory.M },
      timers: Object.fromEntries(
        Object.entries(runtime.memory.T).map(([address, timer]) => [address, {
          acc: timer.elapsedMs / 1000,
          done: timer.q,
          preset: timer.presetMs / 1000,
        }])
      ),
      counters: Object.fromEntries(
        Object.entries(runtime.memory.C).map(([address, counter]) => [address, {
          acc: counter.count,
          done: counter.q,
          preset: counter.preset,
          prevClk: counter.prevIn,
        }])
      ),
      edges: { ...runtime.memory.edges },
      scanCount: runtime.lastTelemetry.scanCount,
      ...(runtimeErrors?.length ? { errors: runtimeErrors } : {}),
    };
  };

  if (!powered) {
    runtime.powerDown();
    return toLegacyMemory();
  }

  const compiled = compilePlcTextProgram(programCode || DEFAULT_PLC_PROGRAM, {
    inputPorts,
    outputPorts,
  });
  if (compiled.diagnostics.length > 0) {
    runtime.powerDown();
    return toLegacyMemory(compiled.diagnostics.map((item) => `Line ${item.line}: ${item.message}`));
  }

  runtime.start();
  runtime.scan(compiled.program, inputVoltages, Number.isFinite(dt) ? dt * 1000 : 0, advanceTimers);
  return toLegacyMemory();
}
