import { parseEngineeringValue } from '../core/ecad/ecadNetlist';

export type SpiceAnalysisKind = 'op' | 'dc' | 'ac' | 'tran';

export interface SpiceDiodeModel {
  kind: 'D';
  name: string;
  is: number;
  n: number;
  rs: number;
  bv: number;
  ibv: number;
  cjo: number;
  vj: number;
}

export interface SpiceBjtModel {
  kind: 'NPN' | 'PNP';
  name: string;
  is: number;
  bf: number;
  br: number;
  nf: number;
  nr: number;
  vaf: number;
  cje: number;
  cjc: number;
}

export interface SpiceMosfetModel {
  kind: 'NMOS' | 'PMOS';
  name: string;
  vto: number;
  kp: number;
  lambda: number;
  rd: number;
  rs: number;
  cgs: number;
  cgd: number;
}

export interface SpiceSwitchModel {
  kind: 'SW';
  name: string;
  vt: number;
  vh: number;
  ron: number;
  roff: number;
}

export type SpiceModelCard =
  | SpiceDiodeModel
  | SpiceBjtModel
  | SpiceMosfetModel
  | SpiceSwitchModel;

export interface SpicePulseSpec {
  v1: number;
  v2: number;
  td: number;
  tr: number;
  tf: number;
  pw: number;
  per: number;
}

export interface SpiceSinSpec {
  vo: number;
  va: number;
  freq: number;
  td: number;
  theta: number;
}

export interface SpicePwlPoint {
  t: number;
  v: number;
}

export interface SpiceParsedSourceSpec {
  dc: number;
  acMag: number;
  acPhaseDeg: number;
  waveform: 'dc' | 'sin' | 'pulse' | 'pwl';
  sin?: SpiceSinSpec;
  pulse?: SpicePulseSpec;
  pwl?: SpicePwlPoint[];
}

export type SpiceDeviceKind = 'R' | 'C' | 'L' | 'V' | 'I' | 'D' | 'Q' | 'M' | 'E' | 'G' | 'S';

export interface SpiceParsedDevice {
  ref: string;
  kind: SpiceDeviceKind;
  nodes: string[];
  rawValue: string;
  numericValue?: number;
  ic?: number;
  modelName?: string;
  gain?: number;
  w?: number;
  l?: number;
  source?: SpiceParsedSourceSpec;
  lineNumber: number;
}

export interface SpiceAnalysisDirective {
  kind: SpiceAnalysisKind;
  // .DC
  srcName?: string;
  start?: number;
  stop?: number;
  step?: number;
  // .AC
  sweepType?: 'DEC' | 'OCT' | 'LIN';
  points?: number;
  fStart?: number;
  fStop?: number;
  // .TRAN
  tStep?: number;
  tStop?: number;
  tStart?: number;
  tMax?: number;
  uic?: boolean;
}

export type SpiceModelFidelity =
  | 'supported'
  | 'simplified'
  | 'placeholder'
  | 'unsupported';

export interface SpiceParseDiagnostic {
  severity: 'error' | 'warning';
  code:
    | 'UNSUPPORTED_DIRECTIVE'
    | 'UNSUPPORTED_DEVICE'
    | 'MALFORMED_DEVICE'
    | 'MALFORMED_DIRECTIVE'
    | 'UNRESOLVED_MODEL'
    | 'MODEL_TYPE_MISMATCH'
    | 'SUBCKT_PIN_MISMATCH'
    | 'NESTED_SUBCKT'
    | 'UNCLOSED_SUBCKT'
    | 'UNMATCHED_ENDS'
    | 'ENDS_NAME_MISMATCH'
    | 'UNRESOLVED_SUBCKT';
  lineNumber: number;
  message: string;
}

export interface SpiceParsedDeck {
  title: string;
  devices: SpiceParsedDevice[];
  models: Map<string, SpiceModelCard>;
  directives: SpiceAnalysisDirective[];
  nodes: string[]; // non-ground unique node names
  hasGround: boolean;
  warnings: string[];
  errors: string[];
  diagnostics: SpiceParseDiagnostic[];
  unsupportedDirectives: string[];
  simulatedLines: number[];
  skippedLines: number[];
  modelFidelitySummary: Record<SpiceModelFidelity, number>;
}

export interface SpiceDcOpResult {
  converged: boolean;
  iterations: number;
  method: 'newton' | 'gmin_stepping' | 'source_stepping';
  maxResidualA: number;
  nodeVoltages: Record<string, number>; // node -> V relative to node '0'
  branchCurrents: Record<string, number>; // ref -> A (conventional positive enters pin[0], exits pin[1])
  deviceVoltages: Record<string, number>; // ref -> V(pin[0]) - V(pin[1])
}

export interface SpiceSweepTraceSeries {
  id: string;
  label: string;
  targetType: 'node_voltage' | 'branch_current' | 'device_voltage';
  targetKey: string; // node name or device ref
  unit: string;
  directionNote?: string;
  values: number[];
  phaseDeg?: number[];
  magDb?: number[];
}

export type SpiceIntegrationMethod = 'auto' | 'trapezoidal' | 'backward_euler' | 'gear2';

export interface SpiceMnaSolveOptions {
  /** Override directive extracted from netlist */
  analysis?: SpiceAnalysisDirective;
  /** Ambient temperature in Celsius (default 27 C) */
  tempC?: number;
  /** Transient numerical integration method (default 'auto') */
  integrationMethod?: SpiceIntegrationMethod;
  /** Optional saved operating point node voltages to warm-start Newton-Raphson */
  savedOpNodeVoltages?: Record<string, number>;
  /** Progress callback (0..100) */
  onProgress?: (pct: number) => void;
  /** Cooperative cancellation check */
  shouldCancel?: () => boolean;
}

export interface SpiceMnaResult {
  kind: SpiceAnalysisKind;
  title: string;
  converged: boolean;
  cancelled: boolean;
  iterations: number;
  convergenceMethod: string;
  maxResidualA: number;
  nodes: string[];
  xLabel: string;
  xUnit: string;
  xLogScale: boolean;
  xValues: number[];
  dcOp: SpiceDcOpResult;
  traces: SpiceSweepTraceSeries[];
  warnings: string[];
  errors: string[];
  /** Present on transient runs: effective internal solver step in seconds */
  internalStepS?: number;
  /** Present on transient runs: output sample interval in seconds */
  outputStepS?: number;
  /** Advisory message when display output interval is coarser than dynamic signal periods */
  samplingAdvisory?: string;
}

const DEFAULT_DIODE_MODEL: SpiceDiodeModel = {
  kind: 'D',
  name: 'DDEFAULT',
  is: 1e-14,
  n: 1.0,
  rs: 0.05,
  bv: 100,
  ibv: 1e-4,
  cjo: 2e-12,
  vj: 0.7,
};

const DEFAULT_NPN_MODEL: SpiceBjtModel = {
  kind: 'NPN',
  name: 'QDEFAULT_NPN',
  is: 1e-14,
  bf: 150,
  br: 2,
  nf: 1.0,
  nr: 1.0,
  vaf: 100,
  cje: 10e-12,
  cjc: 5e-12,
};

const DEFAULT_PNP_MODEL: SpiceBjtModel = {
  kind: 'PNP',
  name: 'QDEFAULT_PNP',
  is: 1e-14,
  bf: 120,
  br: 2,
  nf: 1.0,
  nr: 1.0,
  vaf: 80,
  cje: 10e-12,
  cjc: 5e-12,
};

const DEFAULT_NMOS_MODEL: SpiceMosfetModel = {
  kind: 'NMOS',
  name: 'MDEFAULT_NMOS',
  vto: 2.0,
  kp: 0.2,
  lambda: 0.02,
  rd: 0.05,
  rs: 0.02,
  cgs: 50e-12,
  cgd: 20e-12,
};

const DEFAULT_PMOS_MODEL: SpiceMosfetModel = {
  kind: 'PMOS',
  name: 'MDEFAULT_PMOS',
  vto: -2.0,
  kp: 0.15,
  lambda: 0.02,
  rd: 0.08,
  rs: 0.02,
  cgs: 50e-12,
  cgd: 20e-12,
};

const DEFAULT_SW_MODEL: SpiceSwitchModel = {
  kind: 'SW',
  name: 'SWDEFAULT',
  vt: 2.5,
  vh: 0.0,
  ron: 0.05,
  roff: 1e8,
};

function parseSpiceNum(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const cleaned = raw.trim().replace(/^[(=,]+|[)=,]+$/g, '');
  if (!cleaned) return fallback;
  return parseEngineeringValue(cleaned, fallback);
}

/**
 * Strict variant: returns null when the token is missing, empty, or non-numeric.
 * Used for required numeric positions where a silent fallback would produce misleading results.
 */
function parseSpiceNumStrict(raw: string | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/^[(=,]+|[)=,]+$/g, '');
  if (!cleaned) return null;
  // Must start with an optional sign then a digit or decimal point
  if (!/^[+\-]?(\d|\.)\d*/.test(cleaned)) return null;
  const result = parseEngineeringValue(cleaned, NaN);
  return Number.isFinite(result) ? result : null;
}

function normalizeNode(raw: string): string {
  const up = raw.trim().toUpperCase();
  if (up === '0' || up === 'GND' || up === '0V' || up === 'VSS_0') return '0';
  return raw.trim();
}

function parseParamPairs(text: string): Record<string, number> {
  const out: Record<string, number> = {};
  const re = /([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([^\s),]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    out[m[1].toUpperCase()] = parseSpiceNum(m[2], 0);
  }
  return out;
}

function parseSourceExpression(
  restTokens: string[]
): { spec: SpiceParsedSourceSpec; errors: string[] } {
  const joined = restTokens.join(' ').trim();
  const errors: string[] = [];
  const spec: SpiceParsedSourceSpec = {
    dc: 0,
    acMag: 0,
    acPhaseDeg: 0,
    waveform: 'dc',
  };

  // Extract AC spec if present: AC <mag> [phase]
  const acMatch = /\bAC\s+([+-]?\d[^\s)]*)(?:\s+([+-]?\d[^\s)]*))?/i.exec(joined);
  if (acMatch) {
    const mag = parseSpiceNumStrict(acMatch[1]);
    if (mag === null) {
      errors.push(`AC magnitude "${acMatch[1]}" is not a valid number.`);
    } else {
      spec.acMag = mag;
    }
    if (acMatch[2]) {
      const phase = parseSpiceNumStrict(acMatch[2]);
      if (phase === null) {
        errors.push(`AC phase "${acMatch[2]}" is not a valid number.`);
      } else {
        spec.acPhaseDeg = phase;
      }
    }
  }

  // Extract SIN(...)
  const sinMatch = /\bSIN\s*\(([^)]+)\)/i.exec(joined);
  if (sinMatch) {
    const args = sinMatch[1].trim().split(/[\s,]+/).filter(Boolean);
    if (args.length < 3) {
      errors.push(`SIN waveform requires at least 3 arguments (vo va freq), got ${args.length}: "${sinMatch[1].trim()}".`);
    } else {
      const vo = parseSpiceNumStrict(args[0]);
      const va = parseSpiceNumStrict(args[1]);
      const freqRaw = parseSpiceNumStrict(args[2]);
      if (vo === null) errors.push(`SIN vo "${args[0]}" is not a valid number.`);
      if (va === null) errors.push(`SIN va "${args[1]}" is not a valid number.`);
      if (freqRaw === null) errors.push(`SIN freq "${args[2]}" is not a valid number.`);
      if (vo !== null && va !== null && freqRaw !== null) {
        if (freqRaw <= 0) errors.push(`SIN freq must be > 0 (got ${freqRaw}).`);
        else {
          spec.waveform = 'sin';
          spec.sin = {
            vo,
            va,
            freq: freqRaw,
            td: args[3] !== undefined ? (parseSpiceNum(args[3], 0)) : 0,
            theta: args[4] !== undefined ? (parseSpiceNum(args[4], 0)) : 0,
          };
          spec.dc = vo;
          if (spec.acMag === 0) spec.acMag = va;
        }
      }
    }
  }

  // Extract PULSE(...)
  const pulseMatch = /\bPULSE\s*\(([^)]+)\)/i.exec(joined);
  if (pulseMatch) {
    const args = pulseMatch[1].trim().split(/[\s,]+/).filter(Boolean);
    if (args.length < 2) {
      errors.push(`PULSE waveform requires at least 2 arguments (v1 v2), got ${args.length}: "${pulseMatch[1].trim()}".`);
    } else {
      const v1 = parseSpiceNumStrict(args[0]);
      const v2 = parseSpiceNumStrict(args[1]);
      if (v1 === null) errors.push(`PULSE v1 "${args[0]}" is not a valid number.`);
      if (v2 === null) errors.push(`PULSE v2 "${args[1]}" is not a valid number.`);
      if (v1 !== null && v2 !== null) {
        const td  = Math.max(0,   parseSpiceNum(args[2], 0));
        const tr  = Math.max(1e-9, parseSpiceNum(args[3], 1e-6));
        const tf  = Math.max(1e-9, parseSpiceNum(args[4], 1e-6));
        const pw  = Math.max(1e-9, parseSpiceNum(args[5], 5e-4));
        const per = Math.max(pw + tr + tf + 1e-9, parseSpiceNum(args[6], 1e-3));
        spec.waveform = 'pulse';
        spec.pulse = { v1, v2, td, tr, tf, pw, per };
        spec.dc = v1;
        if (spec.acMag === 0) spec.acMag = Math.abs(v2 - v1);
      }
    }
  }

  // Extract PWL(...)
  const pwlMatch = /\bPWL\s*\(([^)]+)\)/i.exec(joined);
  if (pwlMatch) {
    const args = pwlMatch[1].trim().split(/[\s,]+/).filter(Boolean);
    if (args.length < 2) {
      errors.push(`PWL waveform requires at least 2 arguments (one time-value pair), got ${args.length}: "${pwlMatch[1].trim()}".`);
    } else {
      const pts: SpicePwlPoint[] = [];
      for (let i = 0; i + 1 < args.length; i += 2) {
        const t = parseSpiceNumStrict(args[i]);
        const v = parseSpiceNumStrict(args[i + 1]);
        if (t === null) { errors.push(`PWL time[${i}] "${args[i]}" is not a valid number.`); break; }
        if (v === null) { errors.push(`PWL value[${i + 1}] "${args[i + 1]}" is not a valid number.`); break; }
        pts.push({ t, v });
      }
      if (errors.length === 0 && pts.length > 0) {
        pts.sort((a, b) => a.t - b.t);
        spec.waveform = 'pwl';
        spec.pwl = pts;
        spec.dc = pts[0].v;
      }
    }
  }

  // Extract explicit DC value: DC <value>
  const dcMatch = /\bDC\s+(\S+)/i.exec(joined);
  if (dcMatch) {
    const dcVal = parseSpiceNumStrict(dcMatch[1]);
    if (dcVal === null) {
      errors.push(`DC value "${dcMatch[1]}" is not a valid number.`);
    } else {
      spec.dc = dcVal;
    }
  } else if (spec.waveform === 'dc' && restTokens.length > 0 && !/^(AC|SIN|PULSE|PWL)\b/i.test(restTokens[0])) {
    // Plain value token: V1 in 0 5  or  V1 in 0 1k
    const dcVal = parseSpiceNumStrict(restTokens[0]);
    if (dcVal === null) {
      errors.push(`Source value "${restTokens[0]}" is not a valid number.`);
    } else {
      spec.dc = dcVal;
    }
  }

  return { spec, errors };
}

export function evaluateSourceAtTime(
  source: SpiceParsedSourceSpec | undefined,
  t: number
): number {
  if (!source) return 0;
  if (source.waveform === 'sin' && source.sin) {
    const { vo, va, freq, td, theta } = source.sin;
    if (t <= td) return vo;
    const dt = t - td;
    const damp = theta !== 0 ? Math.exp(-dt * theta) : 1;
    return vo + va * damp * Math.sin(2 * Math.PI * freq * dt);
  }
  if (source.waveform === 'pulse' && source.pulse) {
    const { v1, v2, td, tr, tf, pw, per } = source.pulse;
    if (t < td) return v1;
    const phase = (t - td) % per;
    if (phase < tr) return v1 + (v2 - v1) * (phase / tr);
    if (phase < tr + pw) return v2;
    if (phase < tr + pw + tf) return v2 + (v1 - v2) * ((phase - tr - pw) / tf);
    return v1;
  }
  if (source.waveform === 'pwl' && source.pwl && source.pwl.length > 0) {
    const pts = source.pwl;
    if (t <= pts[0].t) return pts[0].v;
    if (t >= pts[pts.length - 1].t) return pts[pts.length - 1].v;
    for (let i = 0; i < pts.length - 1; i++) {
      if (t >= pts[i].t && t <= pts[i + 1].t) {
        const span = Math.max(1e-15, pts[i + 1].t - pts[i].t);
        return pts[i].v + ((t - pts[i].t) / span) * (pts[i + 1].v - pts[i].v);
      }
    }
  }
  return source.dc;
}

/**
 * Parses a full SPICE deck (.cir/.net) including .MODEL cards, .PARAM, .OP, .DC, .AC, .TRAN,
 * and linear/nonlinear devices (R, C, L, V, I, D, Q, M, E, G, S) plus flat subckt expansion.
 */
export function parseSpiceDeck(netlistText: string): SpiceParsedDeck {
  const rawLines = netlistText.replace(/\r/g, '').split('\n');
  const title =
    rawLines[0]?.trim().replace(/^\*+\s*/, '').trim() || 'SPICE Netlist';

  // Unfold `+` continuation lines
  const unfolded: Array<{ line: string; lineNumber: number }> = [];
  rawLines.forEach((raw, idx) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    if (trimmed.startsWith('+') && unfolded.length > 0) {
      unfolded[unfolded.length - 1].line += ` ${trimmed.slice(1).trim()}`;
    } else {
      unfolded.push({ line: trimmed, lineNumber: idx + 1 });
    }
  });

  const models = new Map<string, SpiceModelCard>();
  const params = new Map<string, number>();
  const directives: SpiceAnalysisDirective[] = [];
  const devices: SpiceParsedDevice[] = [];
  const warnings: string[] = [];
  const errors: string[] = [];
  const diagnostics: SpiceParseDiagnostic[] = [];
  const unsupportedDirectives: string[] = [];
  const simulatedLineSet = new Set<number>();
  const skippedLineSet = new Set<number>();
  const modelFidelitySummary: Record<SpiceModelFidelity, number> = {
    supported: 0,
    simplified: 0,
    placeholder: 0,
    unsupported: 0,
  };

  const addDiagnostic = (
    severity: 'error' | 'warning',
    code: SpiceParseDiagnostic['code'],
    lineNumber: number,
    message: string
  ) => {
    diagnostics.push({ severity, code, lineNumber, message });
    if (severity === 'error') {
      errors.push(`Line ${lineNumber}: ${message}`);
    } else {
      warnings.push(`Line ${lineNumber}: ${message}`);
    }
  };

  // Track .SUBCKT definitions for inline flattening
  const subckts = new Map<string, { ports: string[]; body: string[] }>();
  let activeSubckt: { name: string; ports: string[]; body: string[] } | null = null;

  for (const item of unfolded) {
    const clean = item.line.split(';')[0].trim();
    if (!clean || clean.startsWith('*')) continue;

    if (/^\.SUBCKT\b/i.test(clean)) {
      if (activeSubckt) {
        addDiagnostic(
          'error',
          'NESTED_SUBCKT',
          item.lineNumber,
          `Nested .SUBCKT "${clean}" inside "${activeSubckt.name}" is not supported.`
        );
        skippedLineSet.add(item.lineNumber);
        continue;
      }
      const toks = clean.split(/\s+/);
      if (toks.length >= 3) {
        activeSubckt = {
          name: toks[1].toUpperCase(),
          ports: toks.slice(2),
          body: [],
        };
        simulatedLineSet.add(item.lineNumber);
      } else {
        addDiagnostic(
          'error',
          'MALFORMED_DIRECTIVE',
          item.lineNumber,
          `Malformed .SUBCKT directive "${clean}" (expected name and at least one port).`
        );
        skippedLineSet.add(item.lineNumber);
      }
      continue;
    }
    if (/^\.ENDS\b/i.test(clean)) {
      if (activeSubckt) {
        const endsToks = clean.split(/\s+/);
        if (endsToks[1] && endsToks[1].toUpperCase() !== activeSubckt.name) {
          addDiagnostic(
            'error',
            'ENDS_NAME_MISMATCH',
            item.lineNumber,
            `.ENDS "${endsToks[1]}" does not match open .SUBCKT "${activeSubckt.name}".`
          );
          skippedLineSet.add(item.lineNumber);
        } else {
          simulatedLineSet.add(item.lineNumber);
        }
        subckts.set(activeSubckt.name, {
          ports: activeSubckt.ports,
          body: activeSubckt.body,
        });
        activeSubckt = null;
      } else {
        addDiagnostic(
          'error',
          'UNMATCHED_ENDS',
          item.lineNumber,
          `Unexpected .ENDS without an open .SUBCKT.`
        );
        skippedLineSet.add(item.lineNumber);
      }
      continue;
    }
    if (activeSubckt) {
      activeSubckt.body.push(clean);
      continue;
    }

    if (/^\.PARAM\b/i.test(clean)) {
      const pairs = parseParamPairs(clean.slice(6));
      for (const [k, v] of Object.entries(pairs)) {
        params.set(k, v);
      }
      continue;
    }

    if (/^\.MODEL\b/i.test(clean)) {
      const toks = clean.split(/\s+/);
      // A valid .MODEL card requires at least: .MODEL <name> <type>
      if (toks.length < 3) {
        addDiagnostic(
          'error',
          'MALFORMED_DIRECTIVE',
          item.lineNumber,
          `Malformed .MODEL directive "${clean}" — expected .MODEL <name> <type> [params].`
        );
        skippedLineSet.add(item.lineNumber);
        continue;
      }
      const KNOWN_MODEL_TYPES = /^(D|NPN|PNP|NMOS|PMOS|SW|VSWITCH)$/i;
      if (!KNOWN_MODEL_TYPES.test(toks[2])) {
        addDiagnostic(
          'error',
          'MALFORMED_DIRECTIVE',
          item.lineNumber,
          `Unknown .MODEL type "${toks[2]}" in "${clean}" — supported types: D, NPN, PNP, NMOS, PMOS, SW.`
        );
        skippedLineSet.add(item.lineNumber);
        continue;
      }
      const m = /^\.MODEL\s+(\S+)\s+(D|NPN|PNP|NMOS|PMOS|SW|VSWITCH)\b(.*)$/i.exec(clean);
      if (m) {
        const name = m[1].toUpperCase();
        const typeRaw = m[2].toUpperCase();
        const p = parseParamPairs(m[3] || '');
        if (typeRaw === 'D') {
          models.set(name, {
            kind: 'D',
            name,
            is: p.IS ?? DEFAULT_DIODE_MODEL.is,
            n: Math.max(0.5, p.N ?? DEFAULT_DIODE_MODEL.n),
            rs: Math.max(1e-4, p.RS ?? DEFAULT_DIODE_MODEL.rs),
            bv: Math.max(1, p.BV ?? DEFAULT_DIODE_MODEL.bv),
            ibv: p.IBV ?? DEFAULT_DIODE_MODEL.ibv,
            cjo: Math.max(0, p.CJO ?? DEFAULT_DIODE_MODEL.cjo),
            vj: Math.max(0.1, p.VJ ?? DEFAULT_DIODE_MODEL.vj),
          });
        } else if (typeRaw === 'NPN' || typeRaw === 'PNP') {
          const base = typeRaw === 'PNP' ? DEFAULT_PNP_MODEL : DEFAULT_NPN_MODEL;
          models.set(name, {
            kind: typeRaw,
            name,
            is: p.IS ?? base.is,
            bf: Math.max(1, p.BF ?? base.bf),
            br: Math.max(0.1, p.BR ?? base.br),
            nf: Math.max(0.5, p.NF ?? base.nf),
            nr: Math.max(0.5, p.NR ?? base.nr),
            vaf: Math.max(5, p.VAF ?? base.vaf),
            cje: Math.max(0, p.CJE ?? base.cje),
            cjc: Math.max(0, p.CJC ?? base.cjc),
          });
        } else if (typeRaw === 'NMOS' || typeRaw === 'PMOS') {
          const base = typeRaw === 'PMOS' ? DEFAULT_PMOS_MODEL : DEFAULT_NMOS_MODEL;
          models.set(name, {
            kind: typeRaw,
            name,
            vto: p.VTO ?? base.vto,
            kp: Math.max(1e-6, p.KP ?? base.kp),
            lambda: Math.max(0, p.LAMBDA ?? base.lambda),
            rd: Math.max(0, p.RD ?? base.rd),
            rs: Math.max(0, p.RS ?? base.rs),
            cgs: Math.max(0, p.CGS ?? base.cgs),
            cgd: Math.max(0, p.CGD ?? base.cgd),
          });
        } else {
          models.set(name, {
            kind: 'SW',
            name,
            vt: p.VT ?? DEFAULT_SW_MODEL.vt,
            vh: Math.max(0, p.VH ?? DEFAULT_SW_MODEL.vh),
            ron: Math.max(1e-4, p.RON ?? DEFAULT_SW_MODEL.ron),
            roff: Math.max(1e3, p.ROFF ?? DEFAULT_SW_MODEL.roff),
          });
        }
      }
      continue;
    }

    if (/^\.OP\b/i.test(clean)) {
      directives.push({ kind: 'op' });
      continue;
    }
    if (/^\.DC\b/i.test(clean)) {
      const toks = clean.split(/\s+/);
      if (toks.length >= 5) {
        const start = parseSpiceNumStrict(toks[2]);
        const stop  = parseSpiceNumStrict(toks[3]);
        const step  = parseSpiceNumStrict(toks[4]);
        if (start === null || stop === null || step === null) {
          addDiagnostic(
            'error',
            'MALFORMED_DIRECTIVE',
            item.lineNumber,
            `.DC "${clean}" — start/stop/step must be numeric (got "${toks[2]}" "${toks[3]}" "${toks[4]}").`
          );
          skippedLineSet.add(item.lineNumber);
        } else {
          directives.push({
            kind: 'dc',
            srcName: toks[1],
            start,
            stop,
            step: Math.max(1e-6, Math.abs(step)),
          });
        }
      } else {
        addDiagnostic(
          'error',
          'MALFORMED_DIRECTIVE',
          item.lineNumber,
          `Malformed .DC directive "${clean}" — expected: .DC <src> <start> <stop> <step>.`
        );
        skippedLineSet.add(item.lineNumber);
      }
      continue;
    }
    if (/^\.AC\b/i.test(clean)) {
      const toks = clean.split(/\s+/);
      if (toks.length >= 5) {
        const sw = toks[1].toUpperCase();
        const VALID_AC_SWEEP = new Set(['DEC', 'OCT', 'LIN']);
        if (!VALID_AC_SWEEP.has(sw)) {
          addDiagnostic(
            'error',
            'MALFORMED_DIRECTIVE',
            item.lineNumber,
            `Malformed .AC directive "${clean}" — sweep type must be DEC, OCT, or LIN (got "${toks[1]}").`
          );
          skippedLineSet.add(item.lineNumber);
          continue;
        }
        const pts    = parseSpiceNumStrict(toks[2]);
        const fStart = parseSpiceNumStrict(toks[3]);
        const fStop  = parseSpiceNumStrict(toks[4]);
        if (pts === null || fStart === null || fStop === null) {
          addDiagnostic(
            'error',
            'MALFORMED_DIRECTIVE',
            item.lineNumber,
            `.AC "${clean}" — pts/fstart/fstop must be numeric (got "${toks[2]}" "${toks[3]}" "${toks[4]}").`
          );
          skippedLineSet.add(item.lineNumber);
        } else {
          directives.push({
            kind: 'ac',
            sweepType: sw === 'LIN' ? 'LIN' : sw === 'OCT' ? 'OCT' : 'DEC',
            points: Math.max(2, Math.round(pts)),
            fStart: Math.max(1e-3, fStart),
            fStop:  Math.max(1,    fStop),
          });
        }
      } else {
        addDiagnostic(
          'error',
          'MALFORMED_DIRECTIVE',
          item.lineNumber,
          `Malformed .AC directive "${clean}" — expected: .AC <DEC|OCT|LIN> <pts> <fstart> <fstop>.`
        );
        skippedLineSet.add(item.lineNumber);
      }
      continue;
    }
    if (/^\.TRAN\b/i.test(clean)) {
      const toks = clean.split(/\s+/);
      if (toks.length >= 3) {
        const uic     = toks.some((t) => t.toUpperCase() === 'UIC');
        const numToks = toks.slice(1).filter((t) => t.toUpperCase() !== 'UIC');
        const tStepRaw = parseSpiceNumStrict(numToks[0]);
        const tStopRaw = parseSpiceNumStrict(numToks[1]);
        if (tStepRaw === null || tStopRaw === null) {
          addDiagnostic(
            'error',
            'MALFORMED_DIRECTIVE',
            item.lineNumber,
            `.TRAN "${clean}" — tstep and tstop must be numeric (got "${numToks[0]}" "${numToks[1] ?? ''}").`
          );
          skippedLineSet.add(item.lineNumber);
        } else {
          const tStep  = Math.max(1e-9, tStepRaw);
          const tStop  = Math.max(tStep * 2, tStopRaw);
          const tStart = numToks[2] ? Math.max(0, parseSpiceNum(numToks[2], 0)) : 0;
          const tMax   = numToks[3] ? Math.max(1e-9, parseSpiceNum(numToks[3], tStep)) : undefined;
          directives.push({ kind: 'tran', tStep, tStop, tStart, tMax, uic });
        }
      } else {
        addDiagnostic(
          'error',
          'MALFORMED_DIRECTIVE',
          item.lineNumber,
          `Malformed .TRAN directive "${clean}" — expected: .TRAN <tstep> <tstop> [tstart] [tmax] [UIC].`
        );
        skippedLineSet.add(item.lineNumber);
      }
      continue;
    }
    if (/^\.END\b/i.test(clean)) {
      simulatedLineSet.add(item.lineNumber);
      break;
    }
    if (clean.startsWith('.')) {
      const dirName = clean.split(/\s+/)[0].toUpperCase();
      unsupportedDirectives.push(dirName);
      addDiagnostic(
        'warning',
        'UNSUPPORTED_DIRECTIVE',
        item.lineNumber,
        `Unsupported SPICE directive "${dirName}" was skipped and not simulated.`
      );
      skippedLineSet.add(item.lineNumber);
      continue;
    }

    const resolveParamToken = (tok: string): string => {
      const m = /^\{(.+)\}$/.exec(tok.trim());
      if (!m) return tok;
      const key = m[1].trim().toUpperCase();
      return params.has(key) ? String(params.get(key)) : tok;
    };

    const parseElementLine = (lineStr: string, lineNo: number) => {
      const toks = lineStr.split(/\s+/).map(resolveParamToken);
      if (toks.length < 4) {
        addDiagnostic(
          'error',
          'MALFORMED_DEVICE',
          lineNo,
          `Malformed SPICE element "${lineStr}" (expected at least 4 tokens).`
        );
        skippedLineSet.add(lineNo);
        return;
      }
      const ref = toks[0];
      const prefix = ref[0].toUpperCase();

      if (prefix === 'X') {
        const subName = toks[toks.length - 1].toUpperCase();
        const sub = subckts.get(subName);
        if (sub) {
          const suppliedPins = toks.length - 2;
          if (suppliedPins !== sub.ports.length) {
            addDiagnostic(
              'error',
              'SUBCKT_PIN_MISMATCH',
              lineNo,
              `Subcircuit "${ref}" (${subName}) expects ${sub.ports.length} pins, got ${suppliedPins}.`
            );
            skippedLineSet.add(lineNo);
            return;
          }
          simulatedLineSet.add(lineNo);
          const extNodes = toks.slice(1, 1 + sub.ports.length).map(normalizeNode);
          const portMap = new Map<string, string>();
          sub.ports.forEach((p, idx) => portMap.set(p.toUpperCase(), extNodes[idx]));
          for (const bLine of sub.body) {
            const bToks = bLine.split(/\s+/);
            if (bToks.length < 4) continue;
            const bPrefix = bToks[0][0].toUpperCase();
            const nCnt = bPrefix === 'Q' ? 3 : bPrefix === 'M' || bPrefix === 'E' || bPrefix === 'G' ? 4 : 2;
            const remapped = [
              `${ref}_${bToks[0]}`,
              ...bToks.slice(1, 1 + nCnt).map((n) => portMap.get(n.toUpperCase()) ?? `${ref}_${normalizeNode(n)}`),
              ...bToks.slice(1 + nCnt),
            ];
            parseElementLine(remapped.join(' '), lineNo);
          }
        } else {
          // Unexpanded digital/IC block: stamp benign 100k monitor resistor across first two pins so topology stays visible
          addDiagnostic(
            'warning',
            'UNRESOLVED_SUBCKT',
            lineNo,
            `Subcircuit "${ref}" (${subName}) has no SPICE body; modeled as 100kΩ sensing load.`
          );
          simulatedLineSet.add(lineNo);
          modelFidelitySummary.placeholder += 1;
          devices.push({
            ref,
            kind: 'R',
            nodes: [normalizeNode(toks[1]), normalizeNode(toks[2])],
            rawValue: '100k',
            numericValue: 1e5,
            lineNumber: lineNo,
          });
        }
        return;
      }

      if (prefix === 'R' || prefix === 'C' || prefix === 'L') {
        const n1 = normalizeNode(toks[1]);
        const n2 = normalizeNode(toks[2]);
        const valTok = toks[3];
        // Reject clearly non-numeric tokens (e.g. missing value or stray label)
        const looksNumeric = /^[+\-]?[0-9.]+([eE][+\-]?[0-9]+)?[kKmMuUnNpPfFgGtTmeg]?$|^[+\-]?[0-9]+([kKmMuUnNpPfFgGtTmeg]|meg|MEG)$/i.test(valTok.trim());
        if (!looksNumeric) {
          addDiagnostic(
            'error',
            'MALFORMED_DEVICE',
            lineNo,
            `${prefix}-device "${ref}" has non-numeric value token "${valTok}" — expected a numeric value such as 1k, 10u, or 4.7m.`
          );
          skippedLineSet.add(lineNo);
          return;
        }
        const rest = toks.slice(4).join(' ');
        const icMatch = /\bIC\s*=\s*([^\s]+)/i.exec(rest);
        const fallback = prefix === 'R' ? 1000 : prefix === 'C' ? 1e-6 : 1e-3;
        const val = parseSpiceNum(valTok, fallback);
        // Reject zero or negative resistance (which would cause singular MNA matrix)
        if (prefix === 'R' && val <= 0) {
          addDiagnostic(
            'error',
            'MALFORMED_DEVICE',
            lineNo,
            `Resistor "${ref}" has zero or negative value "${valTok}" — resistance must be > 0.`
          );
          skippedLineSet.add(lineNo);
          return;
        }
        // Reject zero or negative C/L (non-physical)
        if ((prefix === 'C' || prefix === 'L') && val <= 0) {
          addDiagnostic(
            'error',
            'MALFORMED_DEVICE',
            lineNo,
            `${prefix === 'C' ? 'Capacitor' : 'Inductor'} "${ref}" has zero or negative value "${valTok}" — value must be > 0.`
          );
          skippedLineSet.add(lineNo);
          return;
        }
        devices.push({
          ref,
          kind: prefix,
          nodes: [n1, n2],
          rawValue: valTok,
          numericValue: prefix === 'R' ? Math.max(1e-6, val) : Math.max(1e-15, val),
          ic: icMatch ? parseSpiceNum(icMatch[1], 0) : undefined,
          lineNumber: lineNo,
        });
      } else if (prefix === 'V' || prefix === 'I') {
        const n1 = normalizeNode(toks[1]);
        const n2 = normalizeNode(toks[2]);
        // A voltage/current source with no value tokens is malformed
        if (toks.length < 4) {
          addDiagnostic(
            'error',
            'MALFORMED_DEVICE',
            lineNo,
            `${prefix === 'V' ? 'Voltage' : 'Current'} source "${ref}" has no value or waveform specification.`
          );
          skippedLineSet.add(lineNo);
          return;
        }
        const { spec: srcSpec, errors: srcErrors } = parseSourceExpression(toks.slice(3));
        if (srcErrors.length > 0) {
          addDiagnostic(
            'error',
            'MALFORMED_DEVICE',
            lineNo,
            `${prefix === 'V' ? 'Voltage' : 'Current'} source "${ref}" has invalid value/waveform: ${srcErrors.join('; ')}`
          );
          skippedLineSet.add(lineNo);
          return;
        }
        devices.push({
          ref,
          kind: prefix,
          nodes: [n1, n2],
          rawValue: toks.slice(3).join(' '),
          source: srcSpec,
          lineNumber: lineNo,
        });
      } else if (prefix === 'D') {
        const nA = normalizeNode(toks[1]);
        const nK = normalizeNode(toks[2]);
        const modelName = (toks[3] || 'DDEFAULT').toUpperCase();
        devices.push({
          ref,
          kind: 'D',
          nodes: [nA, nK],
          rawValue: modelName,
          modelName,
          lineNumber: lineNo,
        });
      } else if (prefix === 'Q') {
        if (toks.length < 5) {
          addDiagnostic('error', 'MALFORMED_DEVICE', lineNo, `Malformed BJT "${ref}" (expected 3 nodes and model name).`);
          skippedLineSet.add(lineNo);
          return;
        }
        const nC = normalizeNode(toks[1]);
        const nB = normalizeNode(toks[2]);
        const nE = normalizeNode(toks[3]);
        const modelName = (toks[4] || 'QDEFAULT_NPN').toUpperCase();
        devices.push({
          ref,
          kind: 'Q',
          nodes: [nC, nB, nE],
          rawValue: modelName,
          modelName,
          lineNumber: lineNo,
        });
      } else if (prefix === 'M') {
        if (toks.length < 5) {
          addDiagnostic('error', 'MALFORMED_DEVICE', lineNo, `Malformed MOSFET "${ref}" (expected at least 3 nodes and model name).`);
          skippedLineSet.add(lineNo);
          return;
        }
        const nD = normalizeNode(toks[1]);
        const nG = normalizeNode(toks[2]);
        const nS = normalizeNode(toks[3]);
        // Support 4-node (D G S B model) or 3-node (D G S model)
        const hasBody = toks.length >= 6 && !toks[4].includes('=');
        const nB = hasBody ? normalizeNode(toks[4]) : nS;
        const modelIdx = hasBody ? 5 : 4;
        const modelName = (toks[modelIdx] || 'MDEFAULT_NMOS').toUpperCase();
        const geo = parseParamPairs(toks.slice(modelIdx + 1).join(' '));
        devices.push({
          ref,
          kind: 'M',
          nodes: [nD, nG, nS, nB],
          rawValue: modelName,
          modelName,
          w: geo.W,
          l: geo.L,
          lineNumber: lineNo,
        });
      } else if (prefix === 'E' || prefix === 'G' || prefix === 'S') {
        if (toks.length < 6) {
          addDiagnostic('error', 'MALFORMED_DEVICE', lineNo, `Malformed ${prefix}-device "${ref}" (expected 4 nodes and value/model).`);
          skippedLineSet.add(lineNo);
          return;
        }
        const nP = normalizeNode(toks[1]);
        const nM = normalizeNode(toks[2]);
        const nCP = normalizeNode(toks[3]);
        const nCM = normalizeNode(toks[4]);
        const tail = toks[5];
        if (prefix === 'S') {
          devices.push({
            ref,
            kind: 'S',
            nodes: [nP, nM, nCP, nCM],
            rawValue: tail,
            modelName: tail.toUpperCase(),
            lineNumber: lineNo,
          });
        } else {
          devices.push({
            ref,
            kind: prefix,
            nodes: [nP, nM, nCP, nCM],
            rawValue: tail,
            gain: parseSpiceNum(tail, prefix === 'E' ? 1e4 : 1e-3),
            lineNumber: lineNo,
          });
        }
      } else {
        addDiagnostic(
          'error',
          'UNSUPPORTED_DEVICE',
          lineNo,
          `Unsupported SPICE device prefix "${prefix}" on "${ref}" was skipped and not simulated.`
        );
        modelFidelitySummary.unsupported += 1;
        skippedLineSet.add(lineNo);
        return;
      }
      simulatedLineSet.add(lineNo);
      modelFidelitySummary.supported += 1;
    };

    parseElementLine(clean, item.lineNumber);
  }

  if (activeSubckt) {
    addDiagnostic(
      'error',
      'UNCLOSED_SUBCKT',
      unfolded[unfolded.length - 1]?.lineNumber ?? 1,
      `Unclosed .SUBCKT "${activeSubckt.name}" (missing .ENDS).`
    );
  }

  const BUILTIN_DEFAULT_MODELS = new Set([
    'DDEFAULT',
    'QDEFAULT_NPN',
    'QDEFAULT_PNP',
    'MDEFAULT_NMOS',
    'MDEFAULT_PMOS',
    'SWDEFAULT',
  ]);
  for (const dev of devices) {
    if (
      (dev.kind === 'D' || dev.kind === 'Q' || dev.kind === 'M' || dev.kind === 'S') &&
      dev.modelName
    ) {
      const card = models.get(dev.modelName);
      if (card) {
        const expectedKinds: Record<'D' | 'Q' | 'M' | 'S', string[]> = {
          D: ['D'],
          Q: ['NPN', 'PNP'],
          M: ['NMOS', 'PMOS'],
          S: ['SW'],
        };
        if (!expectedKinds[dev.kind].includes(card.kind)) {
          addDiagnostic(
            'error',
            'MODEL_TYPE_MISMATCH',
            dev.lineNumber ?? 1,
            `Device "${dev.ref}" (${dev.kind}) references .MODEL "${dev.modelName}" of incompatible type "${card.kind}".`
          );
        }
      } else if (!BUILTIN_DEFAULT_MODELS.has(dev.modelName)) {
        addDiagnostic(
          'warning',
          'UNRESOLVED_MODEL',
          dev.lineNumber ?? 1,
          `Device "${dev.ref}" references unresolved .MODEL "${dev.modelName}"; falling back to default parameters.`
        );
        modelFidelitySummary.simplified += 1;
      }
    }
  }

  const nodeSet = new Set<string>();
  let hasGround = false;
  for (const d of devices) {
    for (const n of d.nodes) {
      if (n === '0') {
        hasGround = true;
      } else {
        nodeSet.add(n);
      }
    }
  }

  return {
    title,
    devices,
    models,
    directives,
    nodes: Array.from(nodeSet),
    hasGround,
    warnings,
    errors,
    diagnostics,
    unsupportedDirectives,
    simulatedLines: Array.from(simulatedLineSet).sort((a, b) => a - b),
    skippedLines: Array.from(skippedLineSet).sort((a, b) => a - b),
    modelFidelitySummary,
  };
}

// ---------- Dense Linear Algebra (Real & Complex) ----------

function solveRealLinearSystem(A: Float64Array[], b: Float64Array): Float64Array | null {
  const n = b.length;
  if (n === 0) return new Float64Array(0);
  const M = A.map((row) => new Float64Array(row));
  const rhs = new Float64Array(b);

  for (let k = 0; k < n; k++) {
    let maxRow = k;
    let maxVal = Math.abs(M[k][k]);
    for (let i = k + 1; i < n; i++) {
      const val = Math.abs(M[i][k]);
      if (val > maxVal) {
        maxVal = val;
        maxRow = i;
      }
    }
    if (maxVal < 1e-18 || !Number.isFinite(maxVal)) {
      return null;
    }
    if (maxRow !== k) {
      const tmpRow = M[k];
      M[k] = M[maxRow];
      M[maxRow] = tmpRow;
      const tmpB = rhs[k];
      rhs[k] = rhs[maxRow];
      rhs[maxRow] = tmpB;
    }

    const pivot = M[k][k];
    for (let i = k + 1; i < n; i++) {
      const factor = M[i][k] / pivot;
      if (factor === 0) continue;
      M[i][k] = 0;
      const rowI = M[i];
      const rowK = M[k];
      for (let j = k + 1; j < n; j++) {
        rowI[j] -= factor * rowK[j];
      }
      rhs[i] -= factor * rhs[k];
    }
  }

  const x = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let sum = rhs[i];
    const rowI = M[i];
    for (let j = i + 1; j < n; j++) {
      sum -= rowI[j] * x[j];
    }
    x[i] = sum / rowI[i];
    if (!Number.isFinite(x[i])) return null;
  }
  return x;
}

function solveComplexLinearSystem(
  Are: Float64Array[],
  Aim: Float64Array[],
  bre: Float64Array,
  bim: Float64Array
): { re: Float64Array; im: Float64Array } | null {
  const n = bre.length;
  if (n === 0) return { re: new Float64Array(0), im: new Float64Array(0) };
  const Mr = Are.map((r) => new Float64Array(r));
  const Mi = Aim.map((r) => new Float64Array(r));
  const rr = new Float64Array(bre);
  const ri = new Float64Array(bim);

  for (let k = 0; k < n; k++) {
    let maxRow = k;
    let maxMagSq = Mr[k][k] * Mr[k][k] + Mi[k][k] * Mi[k][k];
    for (let i = k + 1; i < n; i++) {
      const magSq = Mr[i][k] * Mr[i][k] + Mi[i][k] * Mi[i][k];
      if (magSq > maxMagSq) {
        maxMagSq = magSq;
        maxRow = i;
      }
    }
    if (maxMagSq < 1e-34 || !Number.isFinite(maxMagSq)) {
      return null;
    }
    if (maxRow !== k) {
      [Mr[k], Mr[maxRow]] = [Mr[maxRow], Mr[k]];
      [Mi[k], Mi[maxRow]] = [Mi[maxRow], Mi[k]];
      [rr[k], rr[maxRow]] = [rr[maxRow], rr[k]];
      [ri[k], ri[maxRow]] = [ri[maxRow], ri[k]];
    }

    const pr = Mr[k][k];
    const pi = Mi[k][k];
    const denom = pr * pr + pi * pi;

    for (let i = k + 1; i < n; i++) {
      const ar = Mr[i][k];
      const ai = Mi[i][k];
      if (ar === 0 && ai === 0) continue;
      // factor = a / p
      const fr = (ar * pr + ai * pi) / denom;
      const fi = (ai * pr - ar * pi) / denom;
      Mr[i][k] = 0;
      Mi[i][k] = 0;
      for (let j = k + 1; j < n; j++) {
        const kr = Mr[k][j];
        const ki = Mi[k][j];
        Mr[i][j] -= fr * kr - fi * ki;
        Mi[i][j] -= fr * ki + fi * kr;
      }
      rr[i] -= fr * rr[k] - fi * ri[k];
      ri[i] -= fr * ri[k] + fi * rr[k];
    }
  }

  const xr = new Float64Array(n);
  const xi = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let sr = rr[i];
    let si = ri[i];
    for (let j = i + 1; j < n; j++) {
      const mr = Mr[i][j];
      const mi = Mi[i][j];
      sr -= mr * xr[j] - mi * xi[j];
      si -= mr * xi[j] + mi * xr[j];
    }
    const pr = Mr[i][i];
    const pi = Mi[i][i];
    const denom = pr * pr + pi * pi;
    xr[i] = (sr * pr + si * pi) / denom;
    xi[i] = (si * pr - sr * pi) / denom;
    if (!Number.isFinite(xr[i]) || !Number.isFinite(xi[i])) return null;
  }
  return { re: xr, im: xi };
}

// ---------- Nonlinear Device Companion Models & Limiting ----------

function limitJunctionVoltage(vNew: number, vOld: number, vCrit: number, vt: number): number {
  if (vNew > vCrit && Math.abs(vNew - vOld) > 2 * vt) {
    if (vOld > 0) {
      const arg = 1 + (vNew - vOld) / vt;
      if (arg > 0) {
        return vOld + vt * Math.log(arg);
      }
      return vCrit;
    }
    return vt * Math.log(Math.max(1, vNew / vt));
  }
  return vNew;
}

function clampExpArg(arg: number): number {
  return Math.max(-60, Math.min(40, arg));
}

function resolveDiodeModel(deck: SpiceParsedDeck, name?: string): SpiceDiodeModel {
  if (name) {
    const m = deck.models.get(name.toUpperCase());
    if (m && m.kind === 'D') return m;
  }
  return DEFAULT_DIODE_MODEL;
}

function resolveBjtModel(deck: SpiceParsedDeck, name?: string): SpiceBjtModel {
  if (name) {
    const m = deck.models.get(name.toUpperCase());
    if (m && (m.kind === 'NPN' || m.kind === 'PNP')) return m;
  }
  if (name && /2907|3906|557|PNP/i.test(name)) return DEFAULT_PNP_MODEL;
  return DEFAULT_NPN_MODEL;
}

function resolveMosfetModel(deck: SpiceParsedDeck, name?: string): SpiceMosfetModel {
  if (name) {
    const m = deck.models.get(name.toUpperCase());
    if (m && (m.kind === 'NMOS' || m.kind === 'PMOS')) return m;
  }
  if (name && /9540|9530|PMOS/i.test(name)) return DEFAULT_PMOS_MODEL;
  return DEFAULT_NMOS_MODEL;
}

function resolveSwitchModel(deck: SpiceParsedDeck, name?: string): SpiceSwitchModel {
  if (name) {
    const m = deck.models.get(name.toUpperCase());
    if (m && m.kind === 'SW') return m;
  }
  return DEFAULT_SW_MODEL;
}

interface DiodeEval {
  id: number;
  gd: number;
  ieq: number;
  vdLimited: number;
}

function evalShockleyDiode(
  vdRaw: number,
  vdPrev: number,
  model: SpiceDiodeModel,
  vt: number,
  gmin: number
): DiodeEval {
  const nVt = model.n * vt;
  const vCrit = nVt * Math.log(Math.max(10, nVt / (Math.SQRT2 * model.is)));
  const vd = limitJunctionVoltage(vdRaw, vdPrev, vCrit, nVt);

  // Include soft series resistance damping by bounding effective slope via RS
  const expVal = Math.exp(clampExpArg(vd / nVt));
  let id = model.is * (expVal - 1) + vd * gmin;
  let gd = (model.is / nVt) * expVal + gmin;

  // Reverse breakdown region if Vd < -BV
  if (vd < -model.bv) {
    const vRev = -(vd + model.bv);
    const expRev = Math.exp(clampExpArg(vRev / nVt));
    id -= model.ibv * (expRev - 1);
    gd += (model.ibv / nVt) * expRev;
  }

  // Account for series resistance RS smoothly via implicit vj + id(vj)*rs = vd Newton solve
  if (model.rs > 1e-4 && vd > 0) {
    // Logarithmic analytical initial estimate avoids huge exp overflow at high forward Vd
    const iMaxEst = Math.max(model.is * 10, vd / model.rs);
    const vjLog = nVt * Math.log(Math.max(1, iMaxEst / model.is));
    let vj = Math.max(0, Math.min(vd, vjLog));
    for (let k = 0; k < 15; k++) {
      const ej = Math.exp(clampExpArg(vj / nVt));
      const ij = model.is * (ej - 1);
      const gj = (model.is / nVt) * ej;
      const f = vj + ij * model.rs - vd;
      if (Math.abs(f) < 1e-11) break;
      const df = 1 + gj * model.rs;
      const step = f / df;
      // Clamp upward step to 2*nVt for monotonic Shockley convergence
      const clampedStep = step < -2 * nVt ? -2 * nVt : step;
      vj -= clampedStep;
    }
    const ej = Math.exp(clampExpArg(vj / nVt));
    const gj = (model.is / nVt) * ej;
    id = model.is * (ej - 1) + vd * gmin;
    gd = gj / (1 + gj * model.rs) + gmin;
  }

  const ieq = id - gd * vd;
  return { id, gd, ieq, vdLimited: vd };
}

interface BjtEval {
  ic: number;
  ib: number;
  ie: number;
  gpi: number;
  gmu: number;
  gm: number;
  go: number;
  ieqC: number;
  ieqB: number;
  vbeLimited: number;
  vbcLimited: number;
}

function evalEbersMollBjt(
  vbeRaw: number,
  vbcRaw: number,
  vbePrev: number,
  vbcPrev: number,
  model: SpiceBjtModel,
  vt: number,
  gmin: number
): BjtEval {
  const polarity = model.kind === 'PNP' ? -1 : 1;
  const nfVt = model.nf * vt;
  const nrVt = model.nr * vt;
  const vCrit = nfVt * Math.log(Math.max(10, nfVt / (Math.SQRT2 * model.is)));

  const vbe = limitJunctionVoltage(polarity * vbeRaw, polarity * vbePrev, vCrit, nfVt);
  const vbc = limitJunctionVoltage(polarity * vbcRaw, polarity * vbcPrev, vCrit, nrVt);

  const expBe = Math.exp(clampExpArg(vbe / nfVt));
  const expBc = Math.exp(clampExpArg(vbc / nrVt));

  const iff = model.is * (expBe - 1);
  const ir = model.is * (expBc - 1);
  const gff = (model.is / nfVt) * expBe;
  const grr = (model.is / nrVt) * expBc;

  // Early effect factor (1 + Vce / VAF)
  const vce = vbe - vbc;
  const qb = Math.max(0.2, 1 - vbc / model.vaf);
  const earlyFactor = Math.max(0.5, 1 + Math.max(-0.5 * model.vaf, vce) / model.vaf);

  const icInt = ((iff - ir) / qb) * earlyFactor - ir / model.br + vce * gmin;
  const ibInt = iff / model.bf + ir / model.br + (vbe + vbc) * gmin;

  const gpi = gff / model.bf + gmin;
  const gmu = grr / model.br + gmin;
  const gm = (gff / qb) * earlyFactor;
  const go = ((iff - ir) / (qb * model.vaf)) + grr / qb + gmin;

  const ic = polarity * icInt;
  const ib = polarity * ibInt;
  const ie = -(ic + ib);

  // Linearized Norton currents in device terminal frame (C, B, E)
  // Ic = gm*Vbe + go*Vce - gmu*Vbc + ieqC
  // Ib = gpi*Vbe + gmu*Vbc + ieqB
  const vbeTerm = polarity * vbe;
  const vbcTerm = polarity * vbc;
  const vceTerm = vbeTerm - vbcTerm;
  const ieqC = ic - (gm * vbeTerm + go * vceTerm - gmu * vbcTerm);
  const ieqB = ib - (gpi * vbeTerm + gmu * vbcTerm);

  return {
    ic,
    ib,
    ie,
    gpi,
    gmu,
    gm,
    go,
    ieqC,
    ieqB,
    vbeLimited: vbeTerm,
    vbcLimited: vbcTerm,
  };
}

interface MosfetEval {
  id: number; // Drain-to-Source current (+ enters D, exits S)
  gm: number;
  gds: number;
  ieq: number;
  reversed: boolean;
}

function evalLevel1Mosfet(
  vgsRaw: number,
  vdsRaw: number,
  model: SpiceMosfetModel,
  w = 1e-4,
  l = 1e-4,
  gmin = 1e-12
): MosfetEval {
  const polarity = model.kind === 'PMOS' ? -1 : 1;
  const vgs = polarity * vgsRaw;
  const vds = polarity * vdsRaw;
  const vth = polarity * model.vto;
  const beta = model.kp * (w / Math.max(1e-7, l));

  // Support inverted D/S symmetrically if vds < 0
  const reversed = vds < 0;
  const vdsEff = reversed ? -vds : vds;
  const vgsEff = reversed ? vgs - vds : vgs;
  const vov = vgsEff - vth;

  let idAbs = 0;
  let gm = 0;
  let gds = gmin;

  if (vov <= 0) {
    // Subthreshold weak inversion smooth floor for convergence
    const vSub = Math.exp(clampExpArg(vov / 0.05));
    const satSub = 1 - Math.exp(-vdsEff / 0.026);
    idAbs = 1e-9 * vSub * satSub + vdsEff * gmin;
    gm = (1e-9 / 0.05) * vSub * satSub;
    gds = (1e-9 / 0.026) * vSub * Math.exp(-vdsEff / 0.026) + gmin;
  } else if (vdsEff < vov) {
    // Triode / Linear region
    const mod = 1 + model.lambda * vdsEff;
    idAbs = beta * (vov * vdsEff - 0.5 * vdsEff * vdsEff) * mod + vdsEff * gmin;
    gm = beta * vdsEff * mod;
    gds = beta * (vov - vdsEff) * mod + beta * (vov * vdsEff - 0.5 * vdsEff * vdsEff) * model.lambda + gmin;
  } else {
    // Saturation region
    const mod = 1 + model.lambda * vdsEff;
    idAbs = 0.5 * beta * vov * vov * mod + vdsEff * gmin;
    gm = beta * vov * mod;
    gds = 0.5 * beta * vov * vov * model.lambda + gmin;
  }

  const idSigned = polarity * (reversed ? -idAbs : idAbs);
  const gmEff = gm;
  const gdsEff = Math.max(gmin, gds);
  // Forward: Id = gm*(Vg-Vs) + gds*(Vd-Vs) + ieq
  // Reversed: Id = -gm*(Vg-Vd) + gds*(Vd-Vs) + ieq
  const vgdRaw = vgsRaw - vdsRaw;
  const ieq = reversed
    ? idSigned - (-gmEff * vgdRaw + gdsEff * vdsRaw)
    : idSigned - (gmEff * vgsRaw + gdsEff * vdsRaw);

  return { id: idSigned, gm: gmEff, gds: gdsEff, ieq, reversed };
}

// ---------- MNA System Assembly & Solvers ----------

interface MnaIndexMap {
  nodeIndex: Map<string, number>; // non-ground node -> 0..N-1
  vsrcIndex: Map<string, number>; // V/E ref -> row N..N+Kv-1
  indIndex: Map<string, number>; // L ref -> row N+Kv..N+Kv+Kl-1
  numNodes: number;
  numBranchRows: number;
  totalSize: number;
}

function buildMnaIndexMap(deck: SpiceParsedDeck): MnaIndexMap {
  const nodeIndex = new Map<string, number>();
  deck.nodes.forEach((n, idx) => nodeIndex.set(n, idx));
  const numNodes = deck.nodes.length;

  const vsrcIndex = new Map<string, number>();
  const indIndex = new Map<string, number>();
  let branchCursor = numNodes;

  for (const d of deck.devices) {
    if (d.kind === 'V' || d.kind === 'E') {
      vsrcIndex.set(d.ref, branchCursor++);
    }
  }
  for (const d of deck.devices) {
    if (d.kind === 'L') {
      indIndex.set(d.ref, branchCursor++);
    }
  }

  return {
    nodeIndex,
    vsrcIndex,
    indIndex,
    numNodes,
    numBranchRows: branchCursor - numNodes,
    totalSize: branchCursor,
  };
}

function idxOf(map: MnaIndexMap, node: string): number {
  if (node === '0') return -1;
  return map.nodeIndex.get(node) ?? -1;
}

function stampConductance(A: Float64Array[], n1: number, n2: number, g: number) {
  if (n1 >= 0) A[n1][n1] += g;
  if (n2 >= 0) A[n2][n2] += g;
  if (n1 >= 0 && n2 >= 0) {
    A[n1][n2] -= g;
    A[n2][n1] -= g;
  }
}

function stampCurrent(b: Float64Array, nFrom: number, nTo: number, iVal: number) {
  if (nFrom >= 0) b[nFrom] -= iVal;
  if (nTo >= 0) b[nTo] += iVal;
}

interface TranCompanionState {
  capPrevV: Map<string, number>;
  capPrevV2: Map<string, number>;
  capPrevI: Map<string, number>;
  indPrevV: Map<string, number>;
  indPrevI: Map<string, number>;
  indPrevI2: Map<string, number>;
}

type StepIntegrationKind = 'backward_euler' | 'trapezoidal' | 'gear2';

interface SolveStepOptions {
  time?: number;
  dt?: number;
  useTrapezoidal?: boolean;
  integrationKind?: StepIntegrationKind;
  tranState?: TranCompanionState;
  gmin: number;
  sourceScale: number;
  tempC: number;
  dcOverrideValues?: Map<string, number>;
  initialGuess?: Float64Array;
  maxIter?: number;
}

interface StepSolveOutcome {
  converged: boolean;
  iterations: number;
  maxResidualA: number;
  x: Float64Array;
}

function solveNonlinearMnaStep(
  deck: SpiceParsedDeck,
  idxMap: MnaIndexMap,
  opts: SolveStepOptions
): StepSolveOutcome {
  const N = idxMap.totalSize;
  const vt = 0.02585199 * ((opts.tempC + 273.15) / 300.15);
  const maxIter = opts.maxIter ?? 75;
  const x = opts.initialGuess ? new Float64Array(opts.initialGuess) : new Float64Array(N);

  const prevDiodeVd = new Map<string, number>();
  const prevBjtV = new Map<string, { vbe: number; vbc: number }>();

  let lastResidual = Infinity;
  let iter = 0;

  for (iter = 1; iter <= maxIter; iter++) {
    const A = Array.from({ length: N }, () => new Float64Array(N));
    const b = new Float64Array(N);

    // Subtle node-to-ground gmin stabilizes floating nodes while preserving exact matrix conditioning
    for (let i = 0; i < idxMap.numNodes; i++) {
      A[i][i] += opts.gmin;
    }

    for (const dev of deck.devices) {
      if (dev.kind === 'R') {
        const n1 = idxOf(idxMap, dev.nodes[0]);
        const n2 = idxOf(idxMap, dev.nodes[1]);
        const g = 1 / Math.max(1e-6, dev.numericValue ?? 1000);
        stampConductance(A, n1, n2, g);
      } else if (dev.kind === 'C') {
        const n1 = idxOf(idxMap, dev.nodes[0]);
        const n2 = idxOf(idxMap, dev.nodes[1]);
        const C = dev.numericValue ?? 1e-6;
        if (opts.dt && opts.dt > 0) {
          const intKind: StepIntegrationKind =
            opts.integrationKind ?? (opts.useTrapezoidal ? 'trapezoidal' : 'backward_euler');
          if (intKind === 'gear2' && opts.tranState) {
            const gEq = (1.5 * C) / opts.dt;
            const vPrev = opts.tranState.capPrevV.get(dev.ref) ?? 0;
            const vPrev2 = opts.tranState.capPrevV2.get(dev.ref) ?? vPrev;
            const iEq = -(C / (2 * opts.dt)) * (4 * vPrev - vPrev2);
            stampConductance(A, n1, n2, gEq);
            stampCurrent(b, n1, n2, iEq);
          } else if (intKind === 'trapezoidal' && opts.tranState) {
            const gEq = (2 * C) / opts.dt;
            const vPrev = opts.tranState.capPrevV.get(dev.ref) ?? 0;
            const iPrev = opts.tranState.capPrevI.get(dev.ref) ?? 0;
            const iEq = -(gEq * vPrev + iPrev);
            stampConductance(A, n1, n2, gEq);
            stampCurrent(b, n1, n2, iEq);
          } else {
            const gEq = C / opts.dt;
            const vPrev = opts.tranState?.capPrevV.get(dev.ref) ?? 0;
            const iEq = -gEq * vPrev;
            stampConductance(A, n1, n2, gEq);
            stampCurrent(b, n1, n2, iEq);
          }
        } else {
          // DC OP: Capacitor is open circuit (gmin bleed)
          stampConductance(A, n1, n2, opts.gmin);
        }
      } else if (dev.kind === 'L') {
        const n1 = idxOf(idxMap, dev.nodes[0]);
        const n2 = idxOf(idxMap, dev.nodes[1]);
        const row = idxMap.indIndex.get(dev.ref)!;
        const L = dev.numericValue ?? 1e-3;
        if (n1 >= 0) {
          A[n1][row] += 1;
          A[row][n1] += 1;
        }
        if (n2 >= 0) {
          A[n2][row] -= 1;
          A[row][n2] -= 1;
        }
        if (opts.dt && opts.dt > 0) {
          const intKind: StepIntegrationKind =
            opts.integrationKind ?? (opts.useTrapezoidal ? 'trapezoidal' : 'backward_euler');
          if (intKind === 'gear2' && opts.tranState) {
            const rEq = (1.5 * L) / opts.dt;
            const iPrev = opts.tranState.indPrevI.get(dev.ref) ?? 0;
            const iPrev2 = opts.tranState.indPrevI2.get(dev.ref) ?? iPrev;
            A[row][row] -= rEq;
            b[row] -= (L / (2 * opts.dt)) * (4 * iPrev - iPrev2);
          } else if (intKind === 'trapezoidal' && opts.tranState) {
            const rEq = (2 * L) / opts.dt;
            const vPrev = opts.tranState.indPrevV.get(dev.ref) ?? 0;
            const iPrev = opts.tranState.indPrevI.get(dev.ref) ?? 0;
            A[row][row] -= rEq;
            b[row] -= vPrev + rEq * iPrev;
          } else {
            const rEq = L / opts.dt;
            const iPrev = opts.tranState?.indPrevI.get(dev.ref) ?? 0;
            A[row][row] -= rEq;
            b[row] -= rEq * iPrev;
          }
        } else {
          // DC OP: Inductor has tiny winding resistance 1e-6 Ohm
          A[row][row] -= 1e-6;
        }
      } else if (dev.kind === 'V') {
        const n1 = idxOf(idxMap, dev.nodes[0]);
        const n2 = idxOf(idxMap, dev.nodes[1]);
        const row = idxMap.vsrcIndex.get(dev.ref)!;
        if (n1 >= 0) {
          A[n1][row] += 1;
          A[row][n1] += 1;
        }
        if (n2 >= 0) {
          A[n2][row] -= 1;
          A[row][n2] -= 1;
        }
        let val =
          opts.dcOverrideValues?.has(dev.ref)
            ? opts.dcOverrideValues.get(dev.ref)!
            : opts.time !== undefined
              ? evaluateSourceAtTime(dev.source, opts.time)
              : (dev.source?.dc ?? 0);
        val *= opts.sourceScale;
        b[row] += val;
      } else if (dev.kind === 'I') {
        const n1 = idxOf(idxMap, dev.nodes[0]);
        const n2 = idxOf(idxMap, dev.nodes[1]);
        let val =
          opts.dcOverrideValues?.has(dev.ref)
            ? opts.dcOverrideValues.get(dev.ref)!
            : opts.time !== undefined
              ? evaluateSourceAtTime(dev.source, opts.time)
              : (dev.source?.dc ?? 0);
        val *= opts.sourceScale;
        stampCurrent(b, n1, n2, val);
      } else if (dev.kind === 'E') {
        // VCVS: V(nP) - V(nM) = gain * (V(nCP) - V(nCM))
        const nP = idxOf(idxMap, dev.nodes[0]);
        const nM = idxOf(idxMap, dev.nodes[1]);
        const nCP = idxOf(idxMap, dev.nodes[2]);
        const nCM = idxOf(idxMap, dev.nodes[3]);
        const row = idxMap.vsrcIndex.get(dev.ref)!;
        const gain = dev.gain ?? 1e4;
        if (nP >= 0) {
          A[nP][row] += 1;
          A[row][nP] += 1;
        }
        if (nM >= 0) {
          A[nM][row] -= 1;
          A[row][nM] -= 1;
        }
        if (nCP >= 0) A[row][nCP] -= gain;
        if (nCM >= 0) A[row][nCM] += gain;
      } else if (dev.kind === 'G') {
        // VCCS: I(nP -> nM) = gain * (V(nCP) - V(nCM))
        const nP = idxOf(idxMap, dev.nodes[0]);
        const nM = idxOf(idxMap, dev.nodes[1]);
        const nCP = idxOf(idxMap, dev.nodes[2]);
        const nCM = idxOf(idxMap, dev.nodes[3]);
        const gm = dev.gain ?? 1e-3;
        if (nP >= 0 && nCP >= 0) A[nP][nCP] += gm;
        if (nP >= 0 && nCM >= 0) A[nP][nCM] -= gm;
        if (nM >= 0 && nCP >= 0) A[nM][nCP] -= gm;
        if (nM >= 0 && nCM >= 0) A[nM][nCM] += gm;
      } else if (dev.kind === 'S') {
        const n1 = idxOf(idxMap, dev.nodes[0]);
        const n2 = idxOf(idxMap, dev.nodes[1]);
        const nCP = idxOf(idxMap, dev.nodes[2]);
        const nCM = idxOf(idxMap, dev.nodes[3]);
        const vCtrl = (nCP >= 0 ? x[nCP] : 0) - (nCM >= 0 ? x[nCM] : 0);
        const swModel = resolveSwitchModel(deck, dev.modelName);
        const rSw = vCtrl >= swModel.vt ? swModel.ron : swModel.roff;
        stampConductance(A, n1, n2, 1 / rSw);
      } else if (dev.kind === 'D') {
        const nA = idxOf(idxMap, dev.nodes[0]);
        const nK = idxOf(idxMap, dev.nodes[1]);
        const vd = (nA >= 0 ? x[nA] : 0) - (nK >= 0 ? x[nK] : 0);
        const prev = prevDiodeVd.get(dev.ref) ?? vd;
        const dModel = resolveDiodeModel(deck, dev.modelName);
        const ev = evalShockleyDiode(vd, prev, dModel, vt, opts.gmin);
        prevDiodeVd.set(dev.ref, ev.vdLimited);
        stampConductance(A, nA, nK, ev.gd);
        stampCurrent(b, nA, nK, ev.ieq);
      } else if (dev.kind === 'Q') {
        const nC = idxOf(idxMap, dev.nodes[0]);
        const nB = idxOf(idxMap, dev.nodes[1]);
        const nE = idxOf(idxMap, dev.nodes[2]);
        const vC = nC >= 0 ? x[nC] : 0;
        const vB = nB >= 0 ? x[nB] : 0;
        const vE = nE >= 0 ? x[nE] : 0;
        const prev = prevBjtV.get(dev.ref) ?? { vbe: vB - vE, vbc: vB - vC };
        const qModel = resolveBjtModel(deck, dev.modelName);
        const ev = evalEbersMollBjt(vB - vE, vB - vC, prev.vbe, prev.vbc, qModel, vt, opts.gmin);
        prevBjtV.set(dev.ref, { vbe: ev.vbeLimited, vbc: ev.vbcLimited });

        // Base-Emitter conductance gpi
        stampConductance(A, nB, nE, ev.gpi);
        // Base-Collector conductance gmu
        stampConductance(A, nB, nC, ev.gmu);
        // Collector-Emitter output conductance go
        stampConductance(A, nC, nE, ev.go);
        // Transconductance gm: Ic += gm * (Vb - Ve), Ie -= gm * (Vb - Ve)
        if (nC >= 0 && nB >= 0) A[nC][nB] += ev.gm;
        if (nC >= 0 && nE >= 0) A[nC][nE] -= ev.gm;
        if (nE >= 0 && nB >= 0) A[nE][nB] -= ev.gm;
        if (nE >= 0 && nE >= 0) A[nE][nE] += ev.gm;

        // Norton RHS currents: ieqC (C->E), ieqB (B->E adjusted for B->C)
        stampCurrent(b, nC, nE, ev.ieqC);
        stampCurrent(b, nB, nE, ev.ieqB);
      } else if (dev.kind === 'M') {
        const nD = idxOf(idxMap, dev.nodes[0]);
        const nG = idxOf(idxMap, dev.nodes[1]);
        const nS = idxOf(idxMap, dev.nodes[2]);
        const vD = nD >= 0 ? x[nD] : 0;
        const vG = nG >= 0 ? x[nG] : 0;
        const vS = nS >= 0 ? x[nS] : 0;
        const mModel = resolveMosfetModel(deck, dev.modelName);
        const ev = evalLevel1Mosfet(vG - vS, vD - vS, mModel, dev.w, dev.l, opts.gmin);

        // Gate high-impedance bleed so floating gate gets deterministic potential
        stampConductance(A, nG, nS, opts.gmin);
        // Drain-Source conductance gds
        stampConductance(A, nD, nS, ev.gds);
        if (!ev.reversed) {
          // Forward: Id += gm * (Vg - Vs)
          if (nD >= 0 && nG >= 0) A[nD][nG] += ev.gm;
          if (nD >= 0 && nS >= 0) A[nD][nS] -= ev.gm;
          if (nS >= 0 && nG >= 0) A[nS][nG] -= ev.gm;
          if (nS >= 0 && nS >= 0) A[nS][nS] += ev.gm;
        } else {
          // Reversed: Id += -gm * (Vg - Vd)
          if (nD >= 0 && nG >= 0) A[nD][nG] -= ev.gm;
          if (nD >= 0 && nD >= 0) A[nD][nD] += ev.gm;
          if (nS >= 0 && nG >= 0) A[nS][nG] += ev.gm;
          if (nS >= 0 && nD >= 0) A[nS][nD] -= ev.gm;
        }
        stampCurrent(b, nD, nS, ev.ieq);
      }
    }

    const xNext = solveRealLinearSystem(A, b);
    if (!xNext) {
      return { converged: false, iterations: iter, maxResidualA: lastResidual, x };
    }

    // Check Newton-Raphson convergence criteria (VNTOL + RELTOL)
    let maxDiff = 0;
    let maxRes = 0;
    let maxNodeStep = 0;
    let maxNodeMag = 0;
    for (let i = 0; i < N; i++) {
      const diff = Math.abs(xNext[i] - x[i]);
      const tol = i < idxMap.numNodes ? 1e-5 + 1e-3 * Math.max(Math.abs(xNext[i]), Math.abs(x[i])) : 1e-9 + 1e-3 * Math.max(Math.abs(xNext[i]), Math.abs(x[i]));
      maxDiff = Math.max(maxDiff, diff / tol);
      if (i < idxMap.numNodes) {
        maxNodeStep = Math.max(maxNodeStep, diff);
        maxNodeMag = Math.max(maxNodeMag, Math.abs(x[i]));
      }

      // Compute A*xNext - b residual
      let ax = 0;
      const row = A[i];
      for (let j = 0; j < N; j++) ax += row[j] * xNext[j];
      maxRes = Math.max(maxRes, Math.abs(ax - b[i]));
    }
    lastResidual = maxRes;

    const hasNonlinear = deck.devices.some(
      (d) => d.kind === 'D' || d.kind === 'Q' || d.kind === 'M' || d.kind === 'S'
    );

    // SPICE-standard Newton step damping for nonlinear devices (prevents MOSFET/BJT overshoot across saturation/triode)
    let alpha = 1.0;
    if (hasNonlinear) {
      const maxAllowedStep = Math.max(2.0, 0.4 * maxNodeMag);
      if (maxNodeStep > maxAllowedStep) {
        alpha = Math.min(alpha, maxAllowedStep / maxNodeStep);
      }
      // Guard MOSFET drain-source voltage against huge zero-crossing overshoot in a single NR step
      for (const dev of deck.devices) {
        if (dev.kind !== 'M') continue;
        const nD = idxOf(idxMap, dev.nodes[0]);
        const nS = idxOf(idxMap, dev.nodes[2]);
        const vdsOld = (nD >= 0 ? x[nD] : 0) - (nS >= 0 ? x[nS] : 0);
        const vdsNew = (nD >= 0 ? xNext[nD] : 0) - (nS >= 0 ? xNext[nS] : 0);
        const dvds = vdsNew - vdsOld;
        if (Math.abs(vdsOld) > 0.15 && vdsOld * vdsNew < 0 && Math.abs(dvds) > 0.25) {
          // Stop cleanly inside the triode region (80% toward 0V) before entering opposite quadrant
          const safeAlpha = (0.8 * Math.abs(vdsOld)) / Math.abs(dvds);
          alpha = Math.min(alpha, Math.max(0.02, safeAlpha));
        }
      }
    } else if (maxDiff > 50) {
      alpha = 0.5;
    }

    for (let i = 0; i < N; i++) {
      x[i] = x[i] + alpha * (xNext[i] - x[i]);
    }

    if (maxDiff <= 1.0 && alpha === 1.0 && iter >= 1) {
      if (iter === 1) {
        if (!hasNonlinear) {
          return { converged: true, iterations: iter, maxResidualA: maxRes, x };
        }
      } else {
        return { converged: true, iterations: iter, maxResidualA: maxRes, x };
      }
    }
  }

  return { converged: false, iterations: iter - 1, maxResidualA: lastResidual, x };
}

function solveDcOperatingPointWithContinuation(
  deck: SpiceParsedDeck,
  idxMap: MnaIndexMap,
  tempC: number,
  dcOverrideValues?: Map<string, number>,
  initialGuess?: Float64Array
): { outcome: StepSolveOutcome; method: 'newton' | 'gmin_stepping' | 'source_stepping' } {
  // 1. Direct Newton-Raphson
  const direct = solveNonlinearMnaStep(deck, idxMap, {
    gmin: 1e-12,
    sourceScale: 1,
    tempC,
    dcOverrideValues,
    initialGuess,
    maxIter: 80,
  });
  if (direct.converged) {
    return { outcome: direct, method: 'newton' };
  }

  // 2. GMIN Stepping Continuation (1e-2 -> 1e-12 S)
  let guess: Float64Array = new Float64Array(idxMap.totalSize);
  let totalIters = direct.iterations;
  let lastOutcome = direct;
  let gminOk = true;
  for (const g of [1e-2, 1e-4, 1e-6, 1e-8, 1e-10, 1e-12]) {
    const step = solveNonlinearMnaStep(deck, idxMap, {
      gmin: g,
      sourceScale: 1,
      tempC,
      dcOverrideValues,
      initialGuess: guess,
      maxIter: 60,
    });
    totalIters += step.iterations;
    lastOutcome = step;
    if (!step.converged) {
      gminOk = false;
      break;
    }
    guess = step.x;
  }
  if (gminOk) {
    return {
      outcome: { ...lastOutcome, iterations: totalIters },
      method: 'gmin_stepping',
    };
  }

  // 3. Source Stepping Continuation (0.05 -> 1.0)
  guess = new Float64Array(idxMap.totalSize);
  let srcOk = true;
  for (const scale of [0.05, 0.15, 0.35, 0.65, 1.0]) {
    const step = solveNonlinearMnaStep(deck, idxMap, {
      gmin: 1e-11,
      sourceScale: scale,
      tempC,
      dcOverrideValues,
      initialGuess: guess,
      maxIter: 60,
    });
    totalIters += step.iterations;
    lastOutcome = step;
    if (!step.converged) {
      srcOk = false;
      break;
    }
    guess = step.x;
  }
  return {
    outcome: { ...lastOutcome, converged: srcOk, iterations: totalIters },
    method: 'source_stepping',
  };
}

function extractNodeAndBranchValues(
  deck: SpiceParsedDeck,
  idxMap: MnaIndexMap,
  x: Float64Array,
  tempC: number,
  options?: {
    dt?: number;
    useTrapezoidal?: boolean;
    integrationKind?: StepIntegrationKind;
    tranState?: TranCompanionState;
    time?: number;
    dcOverrideValues?: Map<string, number>;
  }
): {
  nodeVoltages: Record<string, number>;
  branchCurrents: Record<string, number>;
  deviceVoltages: Record<string, number>;
} {
  const nodeVoltages: Record<string, number> = { '0': 0 };
  for (const n of deck.nodes) {
    const idx = idxMap.nodeIndex.get(n);
    nodeVoltages[n] = idx !== undefined ? x[idx] : 0;
  }

  const branchCurrents: Record<string, number> = {};
  const deviceVoltages: Record<string, number> = {};
  const vt = 0.02585199 * ((tempC + 273.15) / 300.15);

  for (const dev of deck.devices) {
    const v1 = nodeVoltages[dev.nodes[0]] ?? 0;
    const v2 = nodeVoltages[dev.nodes[1]] ?? 0;
    const vDiff = v1 - v2;
    deviceVoltages[dev.ref] = vDiff;

    if (dev.kind === 'R') {
      branchCurrents[dev.ref] = vDiff / Math.max(1e-6, dev.numericValue ?? 1000);
    } else if (dev.kind === 'C') {
      const C = dev.numericValue ?? 1e-6;
      if (options?.dt && options.dt > 0 && options.tranState) {
        const vPrev = options.tranState.capPrevV.get(dev.ref) ?? 0;
        const intKind: StepIntegrationKind =
          options.integrationKind ?? (options.useTrapezoidal ? 'trapezoidal' : 'backward_euler');
        if (intKind === 'gear2') {
          const vPrev2 = options.tranState.capPrevV2.get(dev.ref) ?? vPrev;
          branchCurrents[dev.ref] =
            ((1.5 * C) / options.dt) * vDiff - (C / (2 * options.dt)) * (4 * vPrev - vPrev2);
        } else if (intKind === 'trapezoidal') {
          const iPrev = options.tranState.capPrevI.get(dev.ref) ?? 0;
          branchCurrents[dev.ref] = ((2 * C) / options.dt) * (vDiff - vPrev) - iPrev;
        } else {
          branchCurrents[dev.ref] = (C / options.dt) * (vDiff - vPrev);
        }
      } else {
        branchCurrents[dev.ref] = vDiff * 1e-12;
      }
    } else if (dev.kind === 'L') {
      const row = idxMap.indIndex.get(dev.ref);
      branchCurrents[dev.ref] = row !== undefined ? x[row] : 0;
    } else if (dev.kind === 'V' || dev.kind === 'E') {
      const row = idxMap.vsrcIndex.get(dev.ref);
      branchCurrents[dev.ref] = row !== undefined ? x[row] : 0;
    } else if (dev.kind === 'I') {
      branchCurrents[dev.ref] =
        options?.dcOverrideValues?.has(dev.ref)
          ? options.dcOverrideValues.get(dev.ref)!
          : options?.time !== undefined
            ? evaluateSourceAtTime(dev.source, options.time)
            : (dev.source?.dc ?? 0);
    } else if (dev.kind === 'D') {
      const ev = evalShockleyDiode(vDiff, vDiff, resolveDiodeModel(deck, dev.modelName), vt, 1e-12);
      branchCurrents[dev.ref] = ev.id;
    } else if (dev.kind === 'Q') {
      const vC = nodeVoltages[dev.nodes[0]] ?? 0;
      const vB = nodeVoltages[dev.nodes[1]] ?? 0;
      const vE = nodeVoltages[dev.nodes[2]] ?? 0;
      const ev = evalEbersMollBjt(vB - vE, vB - vC, vB - vE, vB - vC, resolveBjtModel(deck, dev.modelName), vt, 1e-12);
      deviceVoltages[dev.ref] = vC - vE;
      branchCurrents[dev.ref] = ev.ic; // Ic (Collector -> Emitter)
    } else if (dev.kind === 'M') {
      const vD = nodeVoltages[dev.nodes[0]] ?? 0;
      const vG = nodeVoltages[dev.nodes[1]] ?? 0;
      const vS = nodeVoltages[dev.nodes[2]] ?? 0;
      const ev = evalLevel1Mosfet(vG - vS, vD - vS, resolveMosfetModel(deck, dev.modelName), dev.w, dev.l, 1e-12);
      deviceVoltages[dev.ref] = vD - vS;
      branchCurrents[dev.ref] = ev.id; // Id (Drain -> Source)
    } else if (dev.kind === 'S') {
      const vCP = nodeVoltages[dev.nodes[2]] ?? 0;
      const vCM = nodeVoltages[dev.nodes[3]] ?? 0;
      const sw = resolveSwitchModel(deck, dev.modelName);
      branchCurrents[dev.ref] = vDiff / (vCP - vCM >= sw.vt ? sw.ron : sw.roff);
    } else if (dev.kind === 'G') {
      const vCP = nodeVoltages[dev.nodes[2]] ?? 0;
      const vCM = nodeVoltages[dev.nodes[3]] ?? 0;
      branchCurrents[dev.ref] = (dev.gain ?? 1e-3) * (vCP - vCM);
    }
  }

  return { nodeVoltages, branchCurrents, deviceVoltages };
}

function getBranchDirectionNote(dev: SpiceParsedDevice): string {
  switch (dev.kind) {
    case 'D':
      return `${dev.nodes[0]}(A) → ${dev.nodes[1]}(K)`;
    case 'Q':
      return `Ic: ${dev.nodes[0]}(C) → ${dev.nodes[2]}(E)`;
    case 'M':
      return `Id: ${dev.nodes[0]}(D) → ${dev.nodes[2]}(S)`;
    case 'V':
      return `I(${dev.nodes[0]}(+) → ${dev.nodes[1]}(-))`;
    default:
      return `${dev.nodes[0]} → ${dev.nodes[1]}`;
  }
}

function solveAcSmallSignal(
  deck: SpiceParsedDeck,
  idxMap: MnaIndexMap,
  dcX: Float64Array,
  tempC: number,
  directive: SpiceAnalysisDirective,
  dcOp: SpiceDcOpResult,
  options: SpiceMnaSolveOptions
): SpiceMnaResult {
  const sweepType = directive.sweepType ?? 'DEC';
  const ptsSpec = directive.points ?? 20;
  const fStart = Math.max(1e-2, directive.fStart ?? 10);
  const fStop = Math.max(fStart * 1.1, directive.fStop ?? 1e6);

  const freqs: number[] = [];
  if (sweepType === 'LIN') {
    const n = Math.max(2, ptsSpec);
    for (let i = 0; i < n; i++) {
      freqs.push(fStart + ((fStop - fStart) * i) / (n - 1));
    }
  } else if (sweepType === 'OCT') {
    const octaves = Math.log2(fStop / fStart);
    const total = Math.max(2, Math.round(octaves * ptsSpec));
    for (let i = 0; i <= total; i++) {
      freqs.push(fStart * Math.pow(2, (octaves * i) / total));
    }
  } else {
    // DEC
    const decades = Math.log10(fStop / fStart);
    const total = Math.max(2, Math.round(decades * ptsSpec));
    for (let i = 0; i <= total; i++) {
      freqs.push(fStart * Math.pow(10, (decades * i) / total));
    }
  }

  const N = idxMap.totalSize;
  const vt = 0.02585199 * ((tempC + 273.15) / 300.15);

  // Check if at least one AC stimulus exists; if none, auto-flag and excite first voltage source
  const hasExplicitAc = deck.devices.some((d) => (d.kind === 'V' || d.kind === 'I') && (d.source?.acMag ?? 0) > 0);
  const warnings = [...deck.warnings];
  let fallbackAcRef: string | null = null;
  if (!hasExplicitAc) {
    const firstV = deck.devices.find((d) => d.kind === 'V');
    if (firstV) {
      fallbackAcRef = firstV.ref;
      warnings.push(`No explicit AC stimulus found; injecting 1V AC small-signal excitation on ${firstV.ref} for Bode sweep.`);
    } else {
      warnings.push('No voltage or current source present to inject AC small-signal excitation.');
    }
  }

  // Linearize nonlinear devices once around DC OP
  const diodeOps = new Map<string, DiodeEval>();
  const bjtOps = new Map<string, BjtEval>();
  const mosOps = new Map<string, MosfetEval>();

  for (const dev of deck.devices) {
    if (dev.kind === 'D') {
      const nA = idxOf(idxMap, dev.nodes[0]);
      const nK = idxOf(idxMap, dev.nodes[1]);
      const vd = (nA >= 0 ? dcX[nA] : 0) - (nK >= 0 ? dcX[nK] : 0);
      diodeOps.set(dev.ref, evalShockleyDiode(vd, vd, resolveDiodeModel(deck, dev.modelName), vt, 1e-12));
    } else if (dev.kind === 'Q') {
      const nC = idxOf(idxMap, dev.nodes[0]);
      const nB = idxOf(idxMap, dev.nodes[1]);
      const nE = idxOf(idxMap, dev.nodes[2]);
      const vC = nC >= 0 ? dcX[nC] : 0;
      const vB = nB >= 0 ? dcX[nB] : 0;
      const vE = nE >= 0 ? dcX[nE] : 0;
      bjtOps.set(
        dev.ref,
        evalEbersMollBjt(vB - vE, vB - vC, vB - vE, vB - vC, resolveBjtModel(deck, dev.modelName), vt, 1e-12)
      );
    } else if (dev.kind === 'M') {
      const nD = idxOf(idxMap, dev.nodes[0]);
      const nG = idxOf(idxMap, dev.nodes[1]);
      const nS = idxOf(idxMap, dev.nodes[2]);
      const vD = nD >= 0 ? dcX[nD] : 0;
      const vG = nG >= 0 ? dcX[nG] : 0;
      const vS = nS >= 0 ? dcX[nS] : 0;
      mosOps.set(dev.ref, evalLevel1Mosfet(vG - vS, vD - vS, resolveMosfetModel(deck, dev.modelName), dev.w, dev.l, 1e-12));
    }
  }

  const nodeMagDb = new Map<string, number[]>();
  const nodeMagV = new Map<string, number[]>();
  const nodePhase = new Map<string, number[]>();
  for (const n of deck.nodes) {
    nodeMagDb.set(n, []);
    nodeMagV.set(n, []);
    nodePhase.set(n, []);
  }

  const branchMagMa = new Map<string, number[]>();
  for (const dev of deck.devices) {
    branchMagMa.set(dev.ref, []);
  }

  let cancelled = false;
  for (let fi = 0; fi < freqs.length; fi++) {
    if (options.shouldCancel?.()) {
      cancelled = true;
      break;
    }
    if (fi % 10 === 0) {
      options.onProgress?.(Math.round((fi / freqs.length) * 100));
    }
    const omega = 2 * Math.PI * freqs[fi];
    const Ar = Array.from({ length: N }, () => new Float64Array(N));
    const Ai = Array.from({ length: N }, () => new Float64Array(N));
    const br = new Float64Array(N);
    const bi = new Float64Array(N);

    for (let i = 0; i < idxMap.numNodes; i++) {
      Ar[i][i] += 1e-12;
    }

    const stampRealG = (n1: number, n2: number, g: number) => {
      if (n1 >= 0) Ar[n1][n1] += g;
      if (n2 >= 0) Ar[n2][n2] += g;
      if (n1 >= 0 && n2 >= 0) {
        Ar[n1][n2] -= g;
        Ar[n2][n1] -= g;
      }
    };
    const stampImagB = (n1: number, n2: number, bSus: number) => {
      if (n1 >= 0) Ai[n1][n1] += bSus;
      if (n2 >= 0) Ai[n2][n2] += bSus;
      if (n1 >= 0 && n2 >= 0) {
        Ai[n1][n2] -= bSus;
        Ai[n2][n1] -= bSus;
      }
    };

    for (const dev of deck.devices) {
      if (dev.kind === 'R') {
        stampRealG(idxOf(idxMap, dev.nodes[0]), idxOf(idxMap, dev.nodes[1]), 1 / Math.max(1e-6, dev.numericValue ?? 1000));
      } else if (dev.kind === 'C') {
        stampImagB(idxOf(idxMap, dev.nodes[0]), idxOf(idxMap, dev.nodes[1]), omega * (dev.numericValue ?? 1e-6));
      } else if (dev.kind === 'L') {
        const n1 = idxOf(idxMap, dev.nodes[0]);
        const n2 = idxOf(idxMap, dev.nodes[1]);
        const row = idxMap.indIndex.get(dev.ref)!;
        if (n1 >= 0) {
          Ar[n1][row] += 1;
          Ar[row][n1] += 1;
        }
        if (n2 >= 0) {
          Ar[n2][row] -= 1;
          Ar[row][n2] -= 1;
        }
        Ai[row][row] -= omega * (dev.numericValue ?? 1e-3);
      } else if (dev.kind === 'V') {
        const n1 = idxOf(idxMap, dev.nodes[0]);
        const n2 = idxOf(idxMap, dev.nodes[1]);
        const row = idxMap.vsrcIndex.get(dev.ref)!;
        if (n1 >= 0) {
          Ar[n1][row] += 1;
          Ar[row][n1] += 1;
        }
        if (n2 >= 0) {
          Ar[n2][row] -= 1;
          Ar[row][n2] -= 1;
        }
        const mag = dev.ref === fallbackAcRef ? 1 : (dev.source?.acMag ?? 0);
        const rad = ((dev.source?.acPhaseDeg ?? 0) * Math.PI) / 180;
        br[row] += mag * Math.cos(rad);
        bi[row] += mag * Math.sin(rad);
      } else if (dev.kind === 'I') {
        const n1 = idxOf(idxMap, dev.nodes[0]);
        const n2 = idxOf(idxMap, dev.nodes[1]);
        const mag = dev.source?.acMag ?? 0;
        const rad = ((dev.source?.acPhaseDeg ?? 0) * Math.PI) / 180;
        const ir = mag * Math.cos(rad);
        const ii = mag * Math.sin(rad);
        if (n1 >= 0) {
          br[n1] -= ir;
          bi[n1] -= ii;
        }
        if (n2 >= 0) {
          br[n2] += ir;
          bi[n2] += ii;
        }
      } else if (dev.kind === 'E') {
        const nP = idxOf(idxMap, dev.nodes[0]);
        const nM = idxOf(idxMap, dev.nodes[1]);
        const nCP = idxOf(idxMap, dev.nodes[2]);
        const nCM = idxOf(idxMap, dev.nodes[3]);
        const row = idxMap.vsrcIndex.get(dev.ref)!;
        const gain = dev.gain ?? 1e4;
        if (nP >= 0) {
          Ar[nP][row] += 1;
          Ar[row][nP] += 1;
        }
        if (nM >= 0) {
          Ar[nM][row] -= 1;
          Ar[row][nM] -= 1;
        }
        if (nCP >= 0) Ar[row][nCP] -= gain;
        if (nCM >= 0) Ar[row][nCM] += gain;
      } else if (dev.kind === 'G') {
        const nP = idxOf(idxMap, dev.nodes[0]);
        const nM = idxOf(idxMap, dev.nodes[1]);
        const nCP = idxOf(idxMap, dev.nodes[2]);
        const nCM = idxOf(idxMap, dev.nodes[3]);
        const gm = dev.gain ?? 1e-3;
        if (nP >= 0 && nCP >= 0) Ar[nP][nCP] += gm;
        if (nP >= 0 && nCM >= 0) Ar[nP][nCM] -= gm;
        if (nM >= 0 && nCP >= 0) Ar[nM][nCP] -= gm;
        if (nM >= 0 && nCM >= 0) Ar[nM][nCM] += gm;
      } else if (dev.kind === 'D') {
        const nA = idxOf(idxMap, dev.nodes[0]);
        const nK = idxOf(idxMap, dev.nodes[1]);
        const op = diodeOps.get(dev.ref)!;
        const dMod = resolveDiodeModel(deck, dev.modelName);
        stampRealG(nA, nK, op.gd);
        stampImagB(nA, nK, omega * dMod.cjo);
      } else if (dev.kind === 'Q') {
        const nC = idxOf(idxMap, dev.nodes[0]);
        const nB = idxOf(idxMap, dev.nodes[1]);
        const nE = idxOf(idxMap, dev.nodes[2]);
        const op = bjtOps.get(dev.ref)!;
        const qMod = resolveBjtModel(deck, dev.modelName);
        stampRealG(nB, nE, op.gpi);
        stampRealG(nB, nC, op.gmu);
        stampRealG(nC, nE, op.go);
        stampImagB(nB, nE, omega * qMod.cje);
        stampImagB(nB, nC, omega * qMod.cjc);
        if (nC >= 0 && nB >= 0) Ar[nC][nB] += op.gm;
        if (nC >= 0 && nE >= 0) Ar[nC][nE] -= op.gm;
        if (nE >= 0 && nB >= 0) Ar[nE][nB] -= op.gm;
        if (nE >= 0 && nE >= 0) Ar[nE][nE] += op.gm;
      } else if (dev.kind === 'M') {
        const nD = idxOf(idxMap, dev.nodes[0]);
        const nG = idxOf(idxMap, dev.nodes[1]);
        const nS = idxOf(idxMap, dev.nodes[2]);
        const op = mosOps.get(dev.ref)!;
        const mMod = resolveMosfetModel(deck, dev.modelName);
        stampRealG(nD, nS, op.gds);
        stampImagB(nG, nS, omega * mMod.cgs);
        stampImagB(nG, nD, omega * mMod.cgd);
        if (!op.reversed) {
          if (nD >= 0 && nG >= 0) Ar[nD][nG] += op.gm;
          if (nD >= 0 && nS >= 0) Ar[nD][nS] -= op.gm;
          if (nS >= 0 && nG >= 0) Ar[nS][nG] -= op.gm;
          if (nS >= 0 && nS >= 0) Ar[nS][nS] += op.gm;
        } else {
          if (nD >= 0 && nG >= 0) Ar[nD][nG] -= op.gm;
          if (nD >= 0 && nD >= 0) Ar[nD][nD] += op.gm;
          if (nS >= 0 && nG >= 0) Ar[nS][nG] += op.gm;
          if (nS >= 0 && nD >= 0) Ar[nS][nD] -= op.gm;
        }
      } else if (dev.kind === 'S') {
        const n1 = idxOf(idxMap, dev.nodes[0]);
        const n2 = idxOf(idxMap, dev.nodes[1]);
        const sw = resolveSwitchModel(deck, dev.modelName);
        const nCP = idxOf(idxMap, dev.nodes[2]);
        const nCM = idxOf(idxMap, dev.nodes[3]);
        const vCtrl = (nCP >= 0 ? dcX[nCP] : 0) - (nCM >= 0 ? dcX[nCM] : 0);
        stampRealG(n1, n2, 1 / (vCtrl >= sw.vt ? sw.ron : sw.roff));
      }
    }

    const sol = solveComplexLinearSystem(Ar, Ai, br, bi);
    if (!sol) {
      for (const n of deck.nodes) {
        nodeMagDb.get(n)!.push(-120);
        nodeMagV.get(n)!.push(0);
        nodePhase.get(n)!.push(0);
      }
      for (const dev of deck.devices) {
        branchMagMa.get(dev.ref)!.push(0);
      }
      continue;
    }

    const getV = (node: string): [number, number] => {
      if (node === '0') return [0, 0];
      const idx = idxMap.nodeIndex.get(node);
      return idx !== undefined ? [sol.re[idx], sol.im[idx]] : [0, 0];
    };

    for (const n of deck.nodes) {
      const [vr, vi] = getV(n);
      const mag = Math.hypot(vr, vi);
      const db = 20 * Math.log10(Math.max(1e-9, mag));
      const deg = (Math.atan2(vi, vr) * 180) / Math.PI;
      nodeMagDb.get(n)!.push(db);
      nodeMagV.get(n)!.push(mag);
      nodePhase.get(n)!.push(deg);
    }

    for (const dev of deck.devices) {
      const [v1r, v1i] = getV(dev.nodes[0]);
      const [v2r, v2i] = getV(dev.nodes[1]);
      const dr = v1r - v2r;
      const di = v1i - v2i;
      let iMagA = 0;
      if (dev.kind === 'R') {
        iMagA = Math.hypot(dr, di) / Math.max(1e-6, dev.numericValue ?? 1000);
      } else if (dev.kind === 'C') {
        iMagA = omega * (dev.numericValue ?? 1e-6) * Math.hypot(dr, di);
      } else if (dev.kind === 'L') {
        const row = idxMap.indIndex.get(dev.ref)!;
        iMagA = Math.hypot(sol.re[row], sol.im[row]);
      } else if (dev.kind === 'V' || dev.kind === 'E') {
        const row = idxMap.vsrcIndex.get(dev.ref)!;
        iMagA = Math.hypot(sol.re[row], sol.im[row]);
      } else if (dev.kind === 'D') {
        const op = diodeOps.get(dev.ref)!;
        iMagA = op.gd * Math.hypot(dr, di);
      } else if (dev.kind === 'Q') {
        const op = bjtOps.get(dev.ref)!;
        const [vBr, vBi] = getV(dev.nodes[1]);
        const [vEr, vEi] = getV(dev.nodes[2]);
        const vbeR = vBr - vEr;
        const vbeI = vBi - vEi;
        const icR = op.gm * vbeR + op.go * dr;
        const icI = op.gm * vbeI + op.go * di;
        iMagA = Math.hypot(icR, icI);
      } else if (dev.kind === 'M') {
        const op = mosOps.get(dev.ref)!;
        const [vGr, vGi] = getV(dev.nodes[1]);
        const [vSr, vSi] = getV(dev.nodes[2]);
        const [vDr, vDi] = getV(dev.nodes[0]);
        const idR = op.gm * (vGr - vSr) + op.gds * (vDr - vSr);
        const idI = op.gm * (vGi - vSi) + op.gds * (vDi - vSi);
        iMagA = Math.hypot(idR, idI);
      }
      branchMagMa.get(dev.ref)!.push(iMagA * 1000);
    }
  }

  options.onProgress?.(100);

  const traces: SpiceSweepTraceSeries[] = [];
  for (const n of deck.nodes) {
    traces.push({
      id: `node:${n}`,
      label: `V(${n})`,
      targetType: 'node_voltage',
      targetKey: n,
      unit: 'dB',
      values: nodeMagDb.get(n) ?? [],
      magDb: nodeMagDb.get(n) ?? [],
      phaseDeg: nodePhase.get(n) ?? [],
    });
  }
  for (const dev of deck.devices) {
    traces.push({
      id: `branch:${dev.ref}`,
      label: `I(${dev.ref})`,
      targetType: 'branch_current',
      targetKey: dev.ref,
      unit: 'mA',
      directionNote: getBranchDirectionNote(dev),
      values: branchMagMa.get(dev.ref) ?? [],
    });
  }

  return {
    kind: 'ac',
    title: deck.title,
    converged: dcOp.converged && !cancelled,
    cancelled,
    iterations: dcOp.iterations,
    convergenceMethod: dcOp.method,
    maxResidualA: dcOp.maxResidualA,
    nodes: deck.nodes,
    xLabel: 'Frequency',
    xUnit: 'Hz',
    xLogScale: sweepType !== 'LIN',
    xValues: freqs.slice(0, traces[0]?.values.length ?? freqs.length),
    dcOp,
    traces,
    warnings,
    errors: [],
  };
}

function solveTransient(
  deck: SpiceParsedDeck,
  idxMap: MnaIndexMap,
  dcX: Float64Array,
  tempC: number,
  directive: SpiceAnalysisDirective,
  dcOp: SpiceDcOpResult,
  options: SpiceMnaSolveOptions
): SpiceMnaResult {
  const tStop = Math.max(1e-6, directive.tStop ?? 0.02);
  const tStart = Math.max(0, directive.tStart ?? 0);
  const rawStep = Math.max(1e-8, directive.tStep ?? tStop / 200);
  // Output waveform resolution (60..500 samples for clean UI rendering)
  const targetCount = Math.max(80, Math.min(500, Math.round(tStop / rawStep)));
  const dtOut = tStop / targetCount;

  // Inspect dynamic sources (SIN / PULSE) & user tMax so internal solver timestep captures fast dynamics accurately
  let minSignalPeriodS = Infinity;
  let minFeatureStepS = Infinity;
  for (const dev of deck.devices) {
    const src = dev.source;
    if (!src) continue;
    if (src.waveform === 'sin' && src.sin && src.sin.freq > 0) {
      const per = 1 / src.sin.freq;
      minSignalPeriodS = Math.min(minSignalPeriodS, per);
      minFeatureStepS = Math.min(minFeatureStepS, per / 24);
    } else if (src.waveform === 'pulse' && src.pulse) {
      const per = src.pulse.per;
      if (per > 0 && per < tStop * 10) {
        minSignalPeriodS = Math.min(minSignalPeriodS, per);
        minFeatureStepS = Math.min(minFeatureStepS, per / 24);
      }
      const fastEdge = Math.min(
        src.pulse.tr > 0 ? src.pulse.tr : Infinity,
        src.pulse.tf > 0 ? src.pulse.tf : Infinity
      );
      if (Number.isFinite(fastEdge) && fastEdge > 1e-8) {
        minFeatureStepS = Math.min(minFeatureStepS, Math.max(fastEdge / 2, tStop / 4000));
      }
    }
  }

  let dtDesired = dtOut;
  if (directive.tMax && directive.tMax > 0) {
    dtDesired = Math.min(dtDesired, directive.tMax);
  }
  if (Number.isFinite(minFeatureStepS)) {
    dtDesired = Math.min(dtDesired, Math.max(tStop / 4000, minFeatureStepS));
  }
  const subSteps = Math.max(1, Math.min(25, Math.ceil(dtOut / Math.max(1e-9, dtDesired))));
  const dtInternal = dtOut / subSteps;

  const warnings = [...deck.warnings];
  let samplingAdvisory: string | undefined;
  if (Number.isFinite(minSignalPeriodS) && dtOut > minSignalPeriodS / 4) {
    const fMaxKHz = 1 / (minSignalPeriodS * 1000);
    samplingAdvisory = `Output display interval (${(dtOut * 1e6).toFixed(1)} µs) under-samples ${fMaxKHz.toFixed(2)} kHz excitation (period ${(minSignalPeriodS * 1e6).toFixed(1)} µs). Internal solver used ${(dtInternal * 1e6).toFixed(2)} µs sub-steps; reduce Stop Time for full waveform detail.`;
    warnings.push(samplingAdvisory);
  }

  const requestedMethod: SpiceIntegrationMethod = options.integrationMethod ?? 'auto';

  const tranState: TranCompanionState = {
    capPrevV: new Map(),
    capPrevV2: new Map(),
    capPrevI: new Map(),
    indPrevV: new Map(),
    indPrevI: new Map(),
    indPrevI2: new Map(),
  };

  let curX: Float64Array = new Float64Array(dcX);
  if (directive.uic) {
    curX.fill(0);
    for (const dev of deck.devices) {
      if (dev.kind === 'C') {
        const icV = dev.ic ?? 0;
        tranState.capPrevV.set(dev.ref, icV);
        tranState.capPrevV2.set(dev.ref, icV);
        tranState.capPrevI.set(dev.ref, 0);
      } else if (dev.kind === 'L') {
        const icI = dev.ic ?? 0;
        tranState.indPrevI.set(dev.ref, icI);
        tranState.indPrevI2.set(dev.ref, icI);
        tranState.indPrevV.set(dev.ref, 0);
      }
    }
    // Solve consistent t=0 network under UIC where C/L hold their initial IC= voltage/current
    const uicInitRes = solveNonlinearMnaStep(deck, idxMap, {
      time: 0,
      dt: Math.min(1e-12, dtInternal * 1e-6),
      integrationKind: 'backward_euler',
      tranState,
      gmin: 1e-12,
      sourceScale: 1,
      tempC,
      initialGuess: curX,
      maxIter: 60,
    });
    if (uicInitRes.converged) {
      curX = uicInitRes.x;
    }
  } else {
    for (const dev of deck.devices) {
      if (dev.kind === 'C') {
        const n1 = idxOf(idxMap, dev.nodes[0]);
        const n2 = idxOf(idxMap, dev.nodes[1]);
        const v0 = (n1 >= 0 ? dcX[n1] : 0) - (n2 >= 0 ? dcX[n2] : 0);
        const initV = dev.ic ?? v0;
        tranState.capPrevV.set(dev.ref, initV);
        tranState.capPrevV2.set(dev.ref, initV);
        tranState.capPrevI.set(dev.ref, 0);
      } else if (dev.kind === 'L') {
        const row = idxMap.indIndex.get(dev.ref)!;
        const initI = dev.ic ?? dcX[row];
        tranState.indPrevI.set(dev.ref, initI);
        tranState.indPrevI2.set(dev.ref, initI);
        tranState.indPrevV.set(dev.ref, 0);
      }
    }
  }

  const times: number[] = [];
  const nodeSeries = new Map<string, number[]>();
  const branchSeries = new Map<string, number[]>();
  const devVoltSeries = new Map<string, number[]>();
  for (const n of deck.nodes) nodeSeries.set(n, []);
  for (const d of deck.devices) {
    branchSeries.set(d.ref, []);
    devVoltSeries.set(d.ref, []);
  }

  let totalIters = dcOp.iterations;
  let maxResidualA = dcOp.maxResidualA;
  let allConverged = dcOp.converged;
  let cancelled = false;

  // Record t = 0 if tStart === 0
  if (tStart === 0) {
    const initExt = extractNodeAndBranchValues(deck, idxMap, curX, tempC, { time: 0 });
    times.push(0);
    for (const n of deck.nodes) nodeSeries.get(n)!.push(initExt.nodeVoltages[n] ?? 0);
    for (const d of deck.devices) {
      branchSeries.get(d.ref)!.push((initExt.branchCurrents[d.ref] ?? 0) * 1000);
      devVoltSeries.get(d.ref)!.push(initExt.deviceVoltages[d.ref] ?? 0);
    }
  }

  let globalInternalStep = 0;
  for (let step = 1; step <= targetCount; step++) {
    if (options.shouldCancel?.()) {
      cancelled = true;
      break;
    }
    if (step % 15 === 0) {
      options.onProgress?.(Math.round((step / targetCount) * 100));
    }

    let extAtOut: ReturnType<typeof extractNodeAndBranchValues> | null = null;
    for (let sub = 1; sub <= subSteps; sub++) {
      globalInternalStep++;
      const t = (step - 1) * dtOut + sub * dtInternal;
      let intKind: StepIntegrationKind = 'backward_euler';
      if (requestedMethod === 'backward_euler') {
        intKind = 'backward_euler';
      } else if (requestedMethod === 'gear2') {
        intKind = globalInternalStep > 1 ? 'gear2' : 'backward_euler';
      } else {
        // 'auto' or 'trapezoidal': Backward Euler on step 1 to avoid trapezoidal ringing, then Trapezoidal
        intKind = globalInternalStep > 1 ? 'trapezoidal' : 'backward_euler';
      }

      let res = solveNonlinearMnaStep(deck, idxMap, {
        time: t,
        dt: dtInternal,
        integrationKind: intKind,
        tranState,
        gmin: 1e-12,
        sourceScale: 1,
        tempC,
        initialGuess: curX,
        maxIter: 60,
      });

      if (!res.converged) {
        // Fallback with Backward Euler and slightly looser gmin if needed
        intKind = 'backward_euler';
        res = solveNonlinearMnaStep(deck, idxMap, {
          time: t,
          dt: dtInternal,
          integrationKind: 'backward_euler',
          tranState,
          gmin: 1e-9,
          sourceScale: 1,
          tempC,
          initialGuess: curX,
          maxIter: 80,
        });
        if (!res.converged) {
          allConverged = false;
          warnings.push(`Transient Newton step did not fully converge at t = ${(t * 1000).toFixed(3)} ms.`);
        }
      }

      totalIters += res.iterations;
      maxResidualA = Math.max(maxResidualA, res.maxResidualA);
      curX = res.x;

      extAtOut = extractNodeAndBranchValues(deck, idxMap, curX, tempC, {
        dt: dtInternal,
        integrationKind: intKind,
        tranState,
        time: t,
      });

      // Shift companion history (n-2 <= n-1 <= n)
      for (const dev of deck.devices) {
        if (dev.kind === 'C') {
          const prev1 = tranState.capPrevV.get(dev.ref) ?? 0;
          tranState.capPrevV2.set(dev.ref, prev1);
          tranState.capPrevV.set(dev.ref, extAtOut.deviceVoltages[dev.ref] ?? 0);
          tranState.capPrevI.set(dev.ref, extAtOut.branchCurrents[dev.ref] ?? 0);
        } else if (dev.kind === 'L') {
          const prevI1 = tranState.indPrevI.get(dev.ref) ?? 0;
          tranState.indPrevI2.set(dev.ref, prevI1);
          tranState.indPrevV.set(dev.ref, extAtOut.deviceVoltages[dev.ref] ?? 0);
          tranState.indPrevI.set(dev.ref, extAtOut.branchCurrents[dev.ref] ?? 0);
        }
      }
    }

    const tOut = step * dtOut;
    if (tOut >= tStart && extAtOut) {
      times.push(tOut * 1000); // ms for display
      for (const n of deck.nodes) nodeSeries.get(n)!.push(extAtOut.nodeVoltages[n] ?? 0);
      for (const d of deck.devices) {
        branchSeries.get(d.ref)!.push((extAtOut.branchCurrents[d.ref] ?? 0) * 1000);
        devVoltSeries.get(d.ref)!.push(extAtOut.deviceVoltages[d.ref] ?? 0);
      }
    }
  }

  options.onProgress?.(100);

  const traces: SpiceSweepTraceSeries[] = [];
  for (const n of deck.nodes) {
    traces.push({
      id: `node:${n}`,
      label: `V(${n})`,
      targetType: 'node_voltage',
      targetKey: n,
      unit: 'V',
      values: nodeSeries.get(n) ?? [],
    });
  }
  for (const dev of deck.devices) {
    traces.push({
      id: `branch:${dev.ref}`,
      label: `I(${dev.ref})`,
      targetType: 'branch_current',
      targetKey: dev.ref,
      unit: 'mA',
      directionNote: getBranchDirectionNote(dev),
      values: branchSeries.get(dev.ref) ?? [],
    });
    traces.push({
      id: `devv:${dev.ref}`,
      label: `V(${dev.ref})`,
      targetType: 'device_voltage',
      targetKey: dev.ref,
      unit: 'V',
      directionNote: getBranchDirectionNote(dev),
      values: devVoltSeries.get(dev.ref) ?? [],
    });
  }

  const convMethodTag =
    requestedMethod === 'gear2'
      ? 'gear2_bdf_nr'
      : requestedMethod === 'backward_euler'
        ? 'backward_euler_nr'
        : 'trapezoidal_be_nr';

  return {
    kind: 'tran',
    title: deck.title,
    converged: allConverged && !cancelled,
    cancelled,
    iterations: totalIters,
    convergenceMethod: convMethodTag,
    maxResidualA,
    nodes: deck.nodes,
    xLabel: 'Time',
    xUnit: 'ms',
    xLogScale: false,
    xValues: times,
    dcOp,
    traces,
    warnings,
    errors: [],
    internalStepS: dtInternal,
    outputStepS: dtOut,
    samplingAdvisory,
  };
}

function solveDcSweep(
  deck: SpiceParsedDeck,
  idxMap: MnaIndexMap,
  tempC: number,
  directive: SpiceAnalysisDirective,
  dcOp: SpiceDcOpResult,
  options: SpiceMnaSolveOptions
): SpiceMnaResult {
  const firstSrc = deck.devices.find((d) => d.kind === 'V' || d.kind === 'I');
  const srcName = directive.srcName || firstSrc?.ref || 'V1';
  const targetSrc = deck.devices.find((d) => d.ref.toUpperCase() === srcName.toUpperCase()) ?? firstSrc;
  const warnings = [...deck.warnings];
  if (!targetSrc) {
    return {
      kind: 'dc',
      title: deck.title,
      converged: false,
      cancelled: false,
      iterations: dcOp.iterations,
      convergenceMethod: dcOp.method,
      maxResidualA: dcOp.maxResidualA,
      nodes: deck.nodes,
      xLabel: 'Sweep Source',
      xUnit: 'V',
      xLogScale: false,
      xValues: [],
      dcOp,
      traces: [],
      warnings,
      errors: [`DC sweep source "${srcName}" was not found in the circuit netlist.`],
    };
  }

  const start = directive.start ?? 0;
  const stop = directive.stop ?? Math.max(5, targetSrc.source?.dc ?? 12);
  const rawStep = Math.max(1e-4, Math.abs(directive.step ?? (Math.abs(stop - start) / 60 || 0.25)));
  const count = Math.max(5, Math.min(200, Math.round(Math.abs(stop - start) / rawStep) + 1));

  const xValues: number[] = [];
  const nodeSeries = new Map<string, number[]>();
  const branchSeries = new Map<string, number[]>();
  const devVoltSeries = new Map<string, number[]>();
  for (const n of deck.nodes) nodeSeries.set(n, []);
  for (const d of deck.devices) {
    branchSeries.set(d.ref, []);
    devVoltSeries.set(d.ref, []);
  }

  let guess: Float64Array | undefined;
  let totalIters = dcOp.iterations;
  let maxRes = dcOp.maxResidualA;
  let allConv = dcOp.converged;
  let cancelled = false;

  for (let i = 0; i < count; i++) {
    if (options.shouldCancel?.()) {
      cancelled = true;
      break;
    }
    if (i % 10 === 0) options.onProgress?.(Math.round((i / count) * 100));

    const vSweep = start + ((stop - start) * i) / Math.max(1, count - 1);
    const override = new Map<string, number>([[targetSrc.ref, vSweep]]);
    const { outcome } = solveDcOperatingPointWithContinuation(deck, idxMap, tempC, override, guess);
    totalIters += outcome.iterations;
    maxRes = Math.max(maxRes, outcome.maxResidualA);
    if (!outcome.converged) allConv = false;
    guess = outcome.x;

    const ext = extractNodeAndBranchValues(deck, idxMap, outcome.x, tempC, { dcOverrideValues: override });
    xValues.push(vSweep);
    for (const n of deck.nodes) nodeSeries.get(n)!.push(ext.nodeVoltages[n] ?? 0);
    for (const d of deck.devices) {
      branchSeries.get(d.ref)!.push((ext.branchCurrents[d.ref] ?? 0) * 1000);
      devVoltSeries.get(d.ref)!.push(ext.deviceVoltages[d.ref] ?? 0);
    }
  }

  options.onProgress?.(100);

  const traces: SpiceSweepTraceSeries[] = [];
  for (const n of deck.nodes) {
    traces.push({
      id: `node:${n}`,
      label: `V(${n})`,
      targetType: 'node_voltage',
      targetKey: n,
      unit: 'V',
      values: nodeSeries.get(n) ?? [],
    });
  }
  for (const dev of deck.devices) {
    traces.push({
      id: `branch:${dev.ref}`,
      label: `I(${dev.ref})`,
      targetType: 'branch_current',
      targetKey: dev.ref,
      unit: 'mA',
      directionNote: getBranchDirectionNote(dev),
      values: branchSeries.get(dev.ref) ?? [],
    });
    traces.push({
      id: `devv:${dev.ref}`,
      label: `V(${dev.ref})`,
      targetType: 'device_voltage',
      targetKey: dev.ref,
      unit: 'V',
      directionNote: getBranchDirectionNote(dev),
      values: devVoltSeries.get(dev.ref) ?? [],
    });
  }

  return {
    kind: 'dc',
    title: deck.title,
    converged: allConv && !cancelled,
    cancelled,
    iterations: totalIters,
    convergenceMethod: dcOp.method,
    maxResidualA: maxRes,
    nodes: deck.nodes,
    xLabel: `${targetSrc.ref} Sweep`,
    xUnit: targetSrc.kind === 'I' ? 'A' : 'V',
    xLogScale: false,
    xValues,
    dcOp,
    traces,
    warnings,
    errors: [],
  };
}

/**
 * Genuine SPICE-compatible MNA + Newton-Raphson solver executing .OP, .DC, .AC, and .TRAN
 * directly against parsed SPICE netlists. Pure TypeScript with zero React or DOM imports.
 */
export function solveSpiceDeck(
  netlistText: string,
  options: SpiceMnaSolveOptions = {}
): SpiceMnaResult {
  const deck = parseSpiceDeck(netlistText);
  const tempC = options.tempC ?? 27;
  const activeDirective: SpiceAnalysisDirective =
    options.analysis ??
    deck.directives[0] ?? {
      kind: 'op',
    };

  if (deck.errors.length > 0) {
    return {
      kind: activeDirective.kind,
      title: deck.title,
      converged: false,
      cancelled: false,
      iterations: 0,
      convergenceMethod: 'none',
      maxResidualA: 0,
      nodes: deck.nodes,
      xLabel: '',
      xUnit: '',
      xLogScale: false,
      xValues: [],
      dcOp: {
        converged: false,
        iterations: 0,
        method: 'newton',
        maxResidualA: 0,
        nodeVoltages: {},
        branchCurrents: {},
        deviceVoltages: {},
      },
      traces: [],
      warnings: deck.warnings,
      errors: deck.errors,
    };
  }

  if (deck.devices.length === 0) {
    return {
      kind: activeDirective.kind,
      title: deck.title,
      converged: false,
      cancelled: false,
      iterations: 0,
      convergenceMethod: 'none',
      maxResidualA: 0,
      nodes: [],
      xLabel: '',
      xUnit: '',
      xLogScale: false,
      xValues: [],
      dcOp: {
        converged: false,
        iterations: 0,
        method: 'newton',
        maxResidualA: 0,
        nodeVoltages: { '0': 0 },
        branchCurrents: {},
        deviceVoltages: {},
      },
      traces: [],
      warnings: deck.warnings,
      errors: ['No electrical SPICE elements found in netlist. Add electrical components and wires first.'],
    };
  }

  if (!deck.hasGround) {
    return {
      kind: activeDirective.kind,
      title: deck.title,
      converged: false,
      cancelled: false,
      iterations: 0,
      convergenceMethod: 'none',
      maxResidualA: 0,
      nodes: deck.nodes,
      xLabel: '',
      xUnit: '',
      xLogScale: false,
      xValues: [],
      dcOp: {
        converged: false,
        iterations: 0,
        method: 'newton',
        maxResidualA: 0,
        nodeVoltages: {},
        branchCurrents: {},
        deviceVoltages: {},
      },
      traces: [],
      warnings: deck.warnings,
      errors: [
        "No ground reference node ('0' / GND) found in circuit. Connect a Ground symbol or 0V rail to establish a SPICE 0V reference.",
      ],
    };
  }

  const idxMap = buildMnaIndexMap(deck);
  let dcInitialGuess: Float64Array | undefined;
  if (options.savedOpNodeVoltages) {
    dcInitialGuess = new Float64Array(idxMap.totalSize);
    for (const [node, volts] of Object.entries(options.savedOpNodeVoltages)) {
      const idx = idxMap.nodeIndex.get(node);
      if (idx !== undefined && Number.isFinite(volts)) {
        dcInitialGuess[idx] = volts;
      }
    }
  }
  const { outcome, method } = solveDcOperatingPointWithContinuation(
    deck,
    idxMap,
    tempC,
    undefined,
    dcInitialGuess
  );
  const dcExt = extractNodeAndBranchValues(deck, idxMap, outcome.x, tempC);

  const dcOp: SpiceDcOpResult = {
    converged: outcome.converged,
    iterations: outcome.iterations,
    method,
    maxResidualA: outcome.maxResidualA,
    nodeVoltages: dcExt.nodeVoltages,
    branchCurrents: dcExt.branchCurrents,
    deviceVoltages: dcExt.deviceVoltages,
  };

  if (!outcome.converged && activeDirective.kind !== 'dc') {
    return {
      kind: activeDirective.kind,
      title: deck.title,
      converged: false,
      cancelled: false,
      iterations: outcome.iterations,
      convergenceMethod: method,
      maxResidualA: outcome.maxResidualA,
      nodes: deck.nodes,
      xLabel: '',
      xUnit: '',
      xLogScale: false,
      xValues: [],
      dcOp,
      traces: [],
      warnings: deck.warnings,
      errors: [
        `DC operating point (.OP) failed to converge after ${outcome.iterations} Newton-Raphson iterations (max KCL residual ${outcome.maxResidualA.toExponential(2)} A). Check for shorted voltage sources or floating nodes.`,
      ],
    };
  }

  if (activeDirective.kind === 'op') {
    options.onProgress?.(100);
    const traces: SpiceSweepTraceSeries[] = [
      ...deck.nodes.map((n) => ({
        id: `node:${n}`,
        label: `V(${n})`,
        targetType: 'node_voltage' as const,
        targetKey: n,
        unit: 'V',
        values: [dcOp.nodeVoltages[n] ?? 0],
      })),
      ...deck.devices.map((d) => ({
        id: `branch:${d.ref}`,
        label: `I(${d.ref})`,
        targetType: 'branch_current' as const,
        targetKey: d.ref,
        unit: 'mA',
        directionNote: getBranchDirectionNote(d),
        values: [(dcOp.branchCurrents[d.ref] ?? 0) * 1000],
      })),
    ];
    return {
      kind: 'op',
      title: deck.title,
      converged: dcOp.converged,
      cancelled: false,
      iterations: dcOp.iterations,
      convergenceMethod: method,
      maxResidualA: dcOp.maxResidualA,
      nodes: deck.nodes,
      xLabel: 'Operating Point',
      xUnit: 'DC',
      xLogScale: false,
      xValues: [0],
      dcOp,
      traces,
      warnings: deck.warnings,
      errors: [],
    };
  }

  if (activeDirective.kind === 'ac') {
    return solveAcSmallSignal(deck, idxMap, outcome.x, tempC, activeDirective, dcOp, options);
  }

  if (activeDirective.kind === 'tran') {
    return solveTransient(deck, idxMap, outcome.x, tempC, activeDirective, dcOp, options);
  }

  return solveDcSweep(deck, idxMap, tempC, activeDirective, dcOp, options);
}
