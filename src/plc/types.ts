export type BitAddress = string; // e.g., 'I0.0', 'Q0.0', 'M0.0', 'T1.Q', 'C1.Q'
export type TimerAddress = string; // e.g., 'T1', 'T2'
export type CounterAddress = string; // e.g., 'C1', 'C2'

export type ForceValue = 'AUTO' | 'FORCE_1' | 'FORCE_0';

export type LadderNode =
  | { id: string; kind: 'SERIES'; children: LadderNode[] }
  | { id: string; kind: 'PARALLEL'; branches: LadderNode[] }
  | { id: string; kind: 'NO'; address: BitAddress }
  | { id: string; kind: 'NC'; address: BitAddress }
  | { id: string; kind: 'COIL'; address: BitAddress }
  | { id: string; kind: 'SET'; address: BitAddress }
  | { id: string; kind: 'RESET'; address: BitAddress }
  | { id: string; kind: 'TON'; address: TimerAddress; presetMs: number }
  | { id: string; kind: 'TOF'; address: TimerAddress; presetMs: number }
  | { id: string; kind: 'CTU'; address: CounterAddress; preset: number; resetExpression?: string }
  | { id: string; kind: 'CTU_RESET'; address: CounterAddress }
  | { id: string; kind: 'R_TRIG'; address: BitAddress }
  | { id: string; kind: 'F_TRIG'; address: BitAddress };

export interface PLCRung {
  id: string;
  comment?: string;
  /** Optional source-language rung condition, compiled into the shared scan runtime. */
  condition?: string;
  root: LadderNode;
}

export interface PLCProgram {
  name?: string;
  rungs: PLCRung[];
  symbolTable?: Record<string, string>;
}

export interface TimerState {
  elapsedMs: number;
  presetMs: number;
  q: boolean;
}

export interface CounterState {
  count: number;
  preset: number;
  q: boolean;
  prevIn: boolean;
}

export interface PLCMemory {
  I: Record<string, boolean>;
  Q: Record<string, boolean>;
  M: Record<string, boolean>;
  T: Record<string, TimerState>;
  C: Record<string, CounterState>;
  edges: Record<string, boolean>;
}

export interface ScanTelemetry {
  scanCount: number;
  lastScanMs: number;
  running: boolean;
  nodePower: Record<string, { in: boolean; out: boolean }>;
  /** Present when a scan is rejected or aborted; outputs are forced low. */
  error?: string;
}

export interface PLCTemplate {
  id: string;
  title: string;
  subtitle: string;
  program: PLCProgram;
}
