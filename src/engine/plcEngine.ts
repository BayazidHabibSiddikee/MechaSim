/**
 * Deterministic Industrial PLC Scan Engine (IEC 61131-3 inspired).
 *
 * Executes a strict 3-phase scan cycle every physics tick:
 *   1. INPUT SCAN: Sample physical voltage on I0.0..I0.7 (>15V = TRUE, <5V = FALSE, hysteresis between 5V–15V).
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
  scanCount: number;
}

export interface PlcProgramPreset {
  id: string;
  name: string;
  description: string;
  code: string;
}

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
];

export const DEFAULT_PLC_PROGRAM = PLC_PROGRAM_PRESETS[0].code;

export function createEmptyPlcMemory(): PlcScanMemory {
  const inputs: Record<string, boolean> = {};
  const outputs: Record<string, boolean> = {};
  const markers: Record<string, boolean> = {};
  for (const p of PLC_INPUT_PORTS) inputs[p] = false;
  for (const p of PLC_OUTPUT_PORTS) outputs[p] = false;
  for (let i = 0; i < 8; i++) markers[`M${i}`] = false;
  return {
    inputs,
    outputs,
    markers,
    timers: {},
    counters: {},
    scanCount: 0,
  };
}

/**
 * Sample physical voltage at a 24V industrial digital input with IEC 61131-2 Type 1 hysteresis:
 *   V > 15V  => TRUE
 *   V < 5V   => FALSE
 *   5V..15V  => hold previous state
 */
export function samplePlcInputVoltage(voltage: number, prev: boolean): boolean {
  if (voltage > 15) return true;
  if (voltage < 5) return false;
  return prev;
}

/** Tokenize and recursively evaluate a boolean expression over I0.x, Q0.x, M0..M7, T1..T8, C1..C8. */
export function evaluatePlcBooleanExpr(
  expr: string,
  lookup: (symbol: string) => boolean
): boolean {
  const tokens: string[] = [];
  const regex = /\s*(\(|\)|AND|OR|XOR|NOT|[!&|^~]|[IQ][0-7]\.[0-7]|[MTC]\d+|TRUE|FALSE|1|0)\s*/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(expr)) !== null) {
    tokens.push(match[1].toUpperCase());
  }

  let pos = 0;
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
 *   Step 1: Sample input voltages (I0.0..I0.7)
 *   Step 2: Execute program lines top-to-bottom (TON, TOF, CTU, boolean assignments to M/Q)
 *   Step 3: Return updated memory snapshot (outputs drive 24V onto Q0.0..Q0.7)
 */
export function executePlcScanCycle(
  programCode: string,
  inputVoltages: Record<string, number>,
  prevMemory: PlcScanMemory | undefined,
  dt: number,
  powered = true,
  advanceTimers = true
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
        scanCount: prevMemory.scanCount,
      }
    : createEmptyPlcMemory();

  // If PLC 24V power is absent, all outputs drop safely to 0V
  if (!powered) {
    for (const p of PLC_INPUT_PORTS) mem.inputs[p] = false;
    for (const p of PLC_OUTPUT_PORTS) mem.outputs[p] = false;
    return mem;
  }

  // Step 1: Sample physical I0.x ports (>15V = 1, <5V = 0)
  for (const port of PLC_INPUT_PORTS) {
    const v = inputVoltages[port] ?? 0;
    mem.inputs[port] = samplePlcInputVoltage(v, Boolean(mem.inputs[port]));
  }

  const lookup = (sym: string): boolean => {
    if (sym.startsWith('I')) return Boolean(mem.inputs[sym]);
    if (sym.startsWith('Q')) return Boolean(mem.outputs[sym]);
    if (sym.startsWith('M')) return Boolean(mem.markers[sym]);
    if (sym.startsWith('T')) return Boolean(mem.timers[sym]?.done);
    if (sym.startsWith('C')) return Boolean(mem.counters[sym]?.done);
    return false;
  };

  // Step 2: Execute Structured Text / Ladder rungs strictly top-to-bottom
  const lines = (programCode || DEFAULT_PLC_PROGRAM).split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.replace(/\/\/.*$/, '').replace(/#.*$/, '').trim();
    if (!line) continue;

    // TON(T1, <cond>, <seconds>)
    const tonMatch = line.match(/^TON\s*\(\s*(T\d+)\s*,\s*(.+?)\s*,\s*([\d.]+)\s*\)$/i);
    if (tonMatch) {
      const id = tonMatch[1].toUpperCase();
      const enable = evaluatePlcBooleanExpr(tonMatch[2], lookup);
      const preset = Math.max(0.05, Number(tonMatch[3]) || 1.0);
      const cur = mem.timers[id] ?? { acc: 0, done: false, preset };
      cur.preset = preset;
      if (advanceTimers) {
        if (enable) {
          cur.acc = Math.min(preset, Number((cur.acc + dt).toFixed(4)));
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
      const enable = evaluatePlcBooleanExpr(tofMatch[2], lookup);
      const preset = Math.max(0.05, Number(tofMatch[3]) || 1.0);
      const cur = mem.timers[id] ?? { acc: preset, done: false, preset };
      cur.preset = preset;
      if (enable) {
        cur.acc = 0;
        cur.done = true;
      } else {
        if (advanceTimers) {
          cur.acc = Math.min(preset, Number((cur.acc + dt).toFixed(4)));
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
      const clk = evaluatePlcBooleanExpr(ctuMatch[2], lookup);
      const preset = Math.max(1, parseInt(ctuMatch[3], 10) || 1);
      const rst = ctuMatch[4] ? evaluatePlcBooleanExpr(ctuMatch[4], lookup) : false;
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

    // Standard rung assignment: Q0.0 = <expr>  or  M0 = <expr>
    const assignMatch = line.match(/^([QM][0-7](?:\.[0-7])?)\s*:?=\s*(.+)$/i);
    if (assignMatch) {
      const target = assignMatch[1].toUpperCase();
      const val = evaluatePlcBooleanExpr(assignMatch[2], lookup);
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
