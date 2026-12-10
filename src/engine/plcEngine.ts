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
  outputPorts: readonly string[] = PLC_OUTPUT_PORTS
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
  const safeVoltage = Number.isFinite(voltage) ? voltage : 0;
  if (safeVoltage >= 15) return true;
  if (safeVoltage <= 5) return false;
  return prev;
}

/** Tokenize and recursively evaluate a boolean expression over I0.x..I1.x, Q0.x..Q1.x, M0..M7 / M0.x..M1.x, T1(.Q), C1(.Q), R_TRIG(sym), F_TRIG(sym). */
export function evaluatePlcBooleanExpr(
  expr: string,
  lookup: (symbol: string) => boolean,
  edgeEval?: (kind: 'R_TRIG' | 'F_TRIG', symbol: string, index: number) => boolean
): boolean {
  const tokens: string[] = [];
  const regex =
    /\s*(\(|\)|,|R_TRIG|F_TRIG|AND|OR|XOR|NOT|[!&|^~]|[IQM][0-7]\.[0-7]|[MTC]\d+(?:\.Q)?|TRUE|FALSE|1|0)\s*/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(expr)) !== null) {
    tokens.push(match[1].toUpperCase());
  }

  let pos = 0;
  let edgeCallIndex = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parseOr = (): boolean => {
    let left = parseXor();
    while (peek() === 'OR' || peek() === '|') {
      consume();
      const right = parseXor();
      left = left || right;
    }
    return left;
  };

  const parseXor = (): boolean => {
    let left = parseAnd();
    while (peek() === 'XOR' || peek() === '^') {
      consume();
      const right = parseAnd();
      left = left !== right;
    }
    return left;
  };

  const parseAnd = (): boolean => {
    let left = parseUnary();
    while (peek() === 'AND' || peek() === '&') {
      consume();
      const right = parseUnary();
      left = left && right;
    }
    return left;
  };

  const parseUnary = (): boolean => {
    if (peek() === 'NOT' || peek() === '!' || peek() === '~') {
      consume();
      return !parseUnary();
    }
    if (peek() === 'R_TRIG' || peek() === 'F_TRIG') {
      const kind = consume() as 'R_TRIG' | 'F_TRIG';
      if (peek() === '(') consume();
      const sym = consume() ?? 'FALSE';
      if (peek() === ')') consume();
      const idx = edgeCallIndex++;
      if (edgeEval) return edgeEval(kind, sym, idx);
      return lookup(sym);
    }
    if (peek() === '(') {
      consume();
      const val = parseOr();
      if (peek() === ')') consume();
      return val;
    }
    const tok = consume();
    if (!tok) return false;
    if (tok === 'TRUE' || tok === '1') return true;
    if (tok === 'FALSE' || tok === '0') return false;
    return lookup(tok);
  };

  return parseOr();
}

/**
 * Execute one deterministic PLC scan cycle:
 *   Step 1: Sample input voltages (I0.0..I0.7 or I0.0..I1.7)
 *   Step 2: Execute program lines top-to-bottom (TON, TOF, CTU, CTU_RESET, SET, RESET, boolean assignments)
 *   Step 3: Return updated memory snapshot (outputs drive 24V onto Q0.0..Q1.7)
 */
export function executePlcScanCycle(
  programCode: string,
  inputVoltages: Record<string, number>,
  prevMemory: PlcScanMemory | undefined,
  dt: number,
  powered = true,
  advanceTimers = true,
  inputPorts: readonly string[] = PLC_INPUT_PORTS,
  outputPorts: readonly string[] = PLC_OUTPUT_PORTS
): PlcScanMemory {
  const mem: PlcScanMemory = prevMemory
    ? {
        inputs: { ...prevMemory.inputs },
        outputs: { ...prevMemory.outputs },
        markers: { ...prevMemory.markers },
        timers: Object.fromEntries(
          Object.entries(prevMemory.timers).map(([k, v]) => [k, { ...v }])
        ),
        counters: Object.fromEntries(
          Object.entries(prevMemory.counters).map(([k, v]) => [k, { ...v }])
        ),
        edges: { ...(prevMemory.edges ?? {}) },
        scanCount: prevMemory.scanCount,
      }
    : createEmptyPlcMemory(inputPorts, outputPorts);

  for (const p of inputPorts) {
    if (!(p in mem.inputs)) mem.inputs[p] = false;
  }
  for (const p of outputPorts) {
    if (!(p in mem.outputs)) mem.outputs[p] = false;
  }

  // A loss of the PLC's 24V supply is a cold power-down, not a paused scan.
  // This engine has no retentive-memory configuration, so clear all volatile
  // process state as well as the physical I/O image. Otherwise a latched marker,
  // active timer, or completed counter could re-energize an output on power-up.
  if (!powered) {
    const safeMemory = createEmptyPlcMemory(inputPorts, outputPorts);
    safeMemory.scanCount = mem.scanCount;
    return safeMemory;
  }

  // Reject invalid elapsed time, cap long scheduler stalls, and never allow
  // timers to run backwards. One second is the maximum accepted simulation step.
  const elapsedSeconds = Number.isFinite(dt) ? Math.min(Math.max(0, dt), 1) : 0;

  // Step 1: Sample physical input ports (>=15V = 1, <=5V = 0)
  for (const port of inputPorts) {
    const v = inputVoltages[port] ?? 0;
    mem.inputs[port] = samplePlcInputVoltage(v, Boolean(mem.inputs[port]));
  }

  const lookup = (sym: string): boolean => {
    const clean = sym.replace(/\.Q$/i, '');
    if (clean.startsWith('I')) return Boolean(mem.inputs[clean]);
    if (clean.startsWith('Q')) return Boolean(mem.outputs[clean]);
    if (clean.startsWith('M')) return Boolean(mem.markers[clean]);
    if (clean.startsWith('T')) return Boolean(mem.timers[clean]?.done);
    if (clean.startsWith('C')) return Boolean(mem.counters[clean]?.done);
    return false;
  };

  let lineNo = 0;
  const makeEdgeEval = (curLine: number) => (kind: 'R_TRIG' | 'F_TRIG', sym: string, idx: number) => {
    const key = `${curLine}:${idx}:${kind}:${sym}`;
    const prev = Boolean(mem.edges?.[key]);
    const cur = sym === 'TRUE' || sym === '1' ? true : sym === 'FALSE' || sym === '0' ? false : lookup(sym);
    if (advanceTimers) {
      if (!mem.edges) mem.edges = {};
      mem.edges[key] = cur;
    }
    return kind === 'R_TRIG' ? cur && !prev : !cur && prev;
  };

  // Step 2: Execute Structured Text / Ladder rungs strictly top-to-bottom
  const lines = (programCode || DEFAULT_PLC_PROGRAM).split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.replace(/\/\/.*$/, '').replace(/#.*$/, '').trim();
    if (!line) continue;
    lineNo += 1;
    const edgeEval = makeEdgeEval(lineNo);

    // TON(T1, <cond>, <seconds>)
    const tonMatch = line.match(/^TON\s*\(\s*(T\d+)\s*,\s*(.+?)\s*,\s*([\d.]+)\s*\)$/i);
    if (tonMatch) {
      const id = tonMatch[1].toUpperCase();
      const enable = evaluatePlcBooleanExpr(tonMatch[2], lookup, edgeEval);
      const preset = Math.max(0.05, Number(tonMatch[3]) || 1.0);
      const cur = mem.timers[id] ?? { acc: 0, done: false, preset };
      cur.preset = preset;
      if (advanceTimers) {
        if (enable) {
          cur.acc = Math.min(preset, Number((cur.acc + elapsedSeconds).toFixed(4)));
        } else {
          cur.acc = 0;
        }
      }
      cur.done = enable && cur.acc >= preset - 1e-4;
      mem.timers[id] = cur;
      continue;
    }

    // TOF(T2, <cond>, <seconds>)
    const tofMatch = line.match(/^TOF\s*\(\s*(T\d+)\s*,\s*(.+?)\s*,\s*([\d.]+)\s*\)$/i);
    if (tofMatch) {
      const id = tofMatch[1].toUpperCase();
      const enable = evaluatePlcBooleanExpr(tofMatch[2], lookup, edgeEval);
      const preset = Math.max(0.05, Number(tofMatch[3]) || 1.0);
      const cur = mem.timers[id] ?? { acc: preset, done: false, preset };
      cur.preset = preset;
      if (enable) {
        cur.acc = 0;
        cur.done = true;
      } else {
        if (advanceTimers) {
          cur.acc = Math.min(preset, Number((cur.acc + elapsedSeconds).toFixed(4)));
        }
        cur.done = cur.acc < preset - 1e-4;
      }
      mem.timers[id] = cur;
      continue;
    }

    // CTU(C1, <clockExpr>, <preset>, <resetExpr?>)
    const ctuMatch = line.match(/^CTU\s*\(\s*(C\d+)\s*,\s*(.+?)\s*,\s*(\d+)(?:\s*,\s*(.+?))?\s*\)$/i);
    if (ctuMatch) {
      const id = ctuMatch[1].toUpperCase();
      const clk = evaluatePlcBooleanExpr(ctuMatch[2], lookup, edgeEval);
      const preset = Math.max(1, parseInt(ctuMatch[3], 10) || 1);
      const rst = ctuMatch[4] ? evaluatePlcBooleanExpr(ctuMatch[4], lookup, edgeEval) : false;
      const cur = mem.counters[id] ?? { acc: 0, done: false, preset, prevClk: false };
      cur.preset = preset;
      if (rst) {
        cur.acc = 0;
      } else if (advanceTimers && clk && !cur.prevClk) {
        cur.acc += 1;
      }
      if (advanceTimers) {
        cur.prevClk = clk;
      }
      cur.done = cur.acc >= preset;
      mem.counters[id] = cur;
      continue;
    }

    // CTU_RESET(C1, <cond>)
    const ctuResetMatch = line.match(/^CTU_RESET\s*\(\s*(C\d+)\s*,\s*(.+?)\s*\)$/i);
    if (ctuResetMatch) {
      const id = ctuResetMatch[1].toUpperCase();
      const cond = evaluatePlcBooleanExpr(ctuResetMatch[2], lookup, edgeEval);
      const cur = mem.counters[id] ?? { acc: 0, done: false, preset: 1, prevClk: false };
      if (advanceTimers && cond) {
        cur.acc = 0;
        cur.done = false;
      }
      mem.counters[id] = cur;
      continue;
    }

    // SET(<target>, <cond>) / RESET(<target>, <cond>)
    const setResetMatch = line.match(/^(SET|RESET)\s*\(\s*([QM][0-7](?:\.[0-7])?)\s*,\s*(.+?)\s*\)$/i);
    if (setResetMatch) {
      const op = setResetMatch[1].toUpperCase();
      const target = setResetMatch[2].toUpperCase();
      const cond = evaluatePlcBooleanExpr(setResetMatch[3], lookup, edgeEval);
      if (advanceTimers && cond) {
        if (target.startsWith('Q')) {
          mem.outputs[target] = op === 'SET';
        } else if (target.startsWith('M')) {
          mem.markers[target] = op === 'SET';
        }
      }
      continue;
    }

    // Standard rung assignment: Q0.0 = <expr>  or  M0 = <expr> or M0.0 = <expr>
    const assignMatch = line.match(/^([QM][0-7](?:\.[0-7])?)\s*:?=\s*(.+)$/i);
    if (assignMatch) {
      const target = assignMatch[1].toUpperCase();
      const val = evaluatePlcBooleanExpr(assignMatch[2], lookup, edgeEval);
      if (target.startsWith('Q')) {
        mem.outputs[target] = val;
      } else if (target.startsWith('M')) {
        mem.markers[target] = val;
      }
    }
  }

  if (advanceTimers) {
    mem.scanCount += 1;
  }
  return mem;
}
