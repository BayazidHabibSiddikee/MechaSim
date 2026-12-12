import { CircuitComponent, CircuitConnection } from '../types/circuit';
import { SYMBOL_MAP, findPortOnComponent, routeOrthogonalWire } from '../symbols/catalog';
import { LintWarning } from './editorUtils';
import { LadderNode, PLCProgram } from './types';

export type Plc2DStationBundle =
  | 'pneumatic_stage'
  | 'hydraulic_stage'
  | 'plc_io'
  | 'plc_only';

export type Plc2DDeployTarget = 'update_existing' | 'append_canvas' | 'replace_canvas';

export interface PlcBuildReadiness {
  compiledCode: string;
  lineCount: number;
  usedInputs: string[];
  usedOutputs: string[];
  usedMarkers: string[];
  usedTimers: string[];
  usedCounters: string[];
  recommendedModel: 'plc_8i8o' | 'plc_16i16o';
  errors: LintWarning[];
  warnings: LintWarning[];
  existingPlcs: CircuitComponent[];
}

export interface BuildPlcDeploymentOptions {
  program: PLCProgram;
  plcModel: 'plc_8i8o' | 'plc_16i16o';
  bundle: Plc2DStationBundle;
  target: Plc2DDeployTarget;
  targetPlcId?: string;
  existingComponents: CircuitComponent[];
  existingConnections: CircuitConnection[];
}

export interface BuildPlcDeploymentResult {
  components: CircuitComponent[];
  connections: CircuitConnection[];
  plcId: string;
  plcModel: 'plc_8i8o' | 'plc_16i16o';
  compiledCode: string;
  recommendedSimMode?: 'pneumatic' | 'hydraulic';
  summary: string;
}

const SIDE_EFFECT_KINDS = new Set<LadderNode['kind']>([
  'TON',
  'TOF',
  'CTU',
  'CTU_RESET',
  'COIL',
  'SET',
  'RESET',
]);

function hasSideEffects(node: LadderNode): boolean {
  if (SIDE_EFFECT_KINDS.has(node.kind)) return true;
  if (node.kind === 'SERIES') return node.children.some(hasSideEffects);
  if (node.kind === 'PARALLEL') return node.branches.some(hasSideEffects);
  return false;
}

function andExpr(a: string, b: string): string {
  if (!a) return b;
  if (!b) return a;
  return `${a} AND ${b}`;
}

function wrapParensIfCompound(expr: string): string {
  if (!expr) return 'TRUE';
  if (/\s+(AND|OR|XOR)\s+/i.test(expr)) return `(${expr})`;
  return expr;
}

function normalizeAddr(addr: string, fallback: string): string {
  const clean = addr.trim().toUpperCase();
  return clean || fallback;
}

function compileLadderNode(
  node: LadderNode,
  incomingExpr: string
): { nextExpr: string; statements: string[] } {
  switch (node.kind) {
    case 'NO': {
      const addr = normalizeAddr(node.address, 'I0.0');
      return { nextExpr: andExpr(incomingExpr, addr), statements: [] };
    }
    case 'NC': {
      const addr = normalizeAddr(node.address, 'I0.1');
      return { nextExpr: andExpr(incomingExpr, `NOT ${addr}`), statements: [] };
    }
    case 'R_TRIG': {
      const addr = normalizeAddr(node.address, 'I0.0');
      return { nextExpr: andExpr(incomingExpr, `R_TRIG(${addr})`), statements: [] };
    }
    case 'F_TRIG': {
      const addr = normalizeAddr(node.address, 'I0.0');
      return { nextExpr: andExpr(incomingExpr, `F_TRIG(${addr})`), statements: [] };
    }
    case 'TON': {
      const addr = normalizeAddr(node.address, 'T1');
      const secs = Number(Math.max(0.05, (node.presetMs || 1000) / 1000).toFixed(3));
      const cond = incomingExpr || 'TRUE';
      return {
        nextExpr: `${addr}.Q`,
        statements: [`TON(${addr}, ${cond}, ${secs})`],
      };
    }
    case 'TOF': {
      const addr = normalizeAddr(node.address, 'T2');
      const secs = Number(Math.max(0.05, (node.presetMs || 1000) / 1000).toFixed(3));
      const cond = incomingExpr || 'TRUE';
      return {
        nextExpr: `${addr}.Q`,
        statements: [`TOF(${addr}, ${cond}, ${secs})`],
      };
    }
    case 'CTU': {
      const addr = normalizeAddr(node.address, 'C1');
      const preset = Math.max(1, Math.round(node.preset || 1));
      const cond = incomingExpr || 'TRUE';
      return {
        nextExpr: `${addr}.Q`,
        statements: [`CTU(${addr}, ${cond}, ${preset})`],
      };
    }
    case 'CTU_RESET': {
      const addr = normalizeAddr(node.address, 'C1');
      const cond = incomingExpr || 'TRUE';
      return {
        nextExpr: incomingExpr,
        statements: [`CTU_RESET(${addr}, ${cond})`],
      };
    }
    case 'COIL': {
      const addr = normalizeAddr(node.address, 'Q0.0');
      const cond = incomingExpr || 'TRUE';
      return {
        nextExpr: incomingExpr,
        statements: [`${addr} = ${cond}`],
      };
    }
    case 'SET': {
      const addr = normalizeAddr(node.address, 'M0.0');
      const cond = incomingExpr || 'TRUE';
      return {
        nextExpr: incomingExpr,
        statements: [`SET(${addr}, ${cond})`],
      };
    }
    case 'RESET': {
      const addr = normalizeAddr(node.address, 'M0.0');
      const cond = incomingExpr || 'TRUE';
      return {
        nextExpr: incomingExpr,
        statements: [`RESET(${addr}, ${cond})`],
      };
    }
    case 'SERIES': {
      let curExpr = incomingExpr;
      const statements: string[] = [];
      for (const child of node.children) {
        const res = compileLadderNode(child, curExpr);
        statements.push(...res.statements);
        curExpr = res.nextExpr;
      }
      return { nextExpr: curExpr, statements };
    }
    case 'PARALLEL': {
      if (node.branches.length === 0) {
        return { nextExpr: incomingExpr, statements: [] };
      }
      const anySideEffect = node.branches.some(hasSideEffects);
      if (!anySideEffect) {
        const branchExprs = node.branches
          .map((b) => compileLadderNode(b, '').nextExpr)
          .filter(Boolean)
          .map((e) => wrapParensIfCompound(e));
        if (branchExprs.length === 0) {
          return { nextExpr: incomingExpr, statements: [] };
        }
        const combined =
          branchExprs.length === 1 ? branchExprs[0] : `(${branchExprs.join(' OR ')})`;
        return {
          nextExpr: andExpr(incomingExpr, combined),
          statements: [],
        };
      }

      const statements: string[] = [];
      const outExprs: string[] = [];
      for (const branch of node.branches) {
        const res = compileLadderNode(branch, incomingExpr);
        statements.push(...res.statements);
        if (res.nextExpr) outExprs.push(wrapParensIfCompound(res.nextExpr));
      }
      return {
        nextExpr:
          outExprs.length === 0
            ? incomingExpr
            : outExprs.length === 1
              ? outExprs[0]
              : `(${outExprs.join(' OR ')})`,
        statements,
      };
    }
  }
}

/**
 * Compile a graphical IEC 61131-3 PLCProgram into deterministic scan-cycle instructions
 * executed natively by 2D `plc_8i8o` and `plc_16i16o` controller blocks.
 */
export function compileLadderProgramToPlcCode(program: PLCProgram): string {
  const lines: string[] = [
    `// ${program.name?.trim() || 'IEC 61131-3 Ladder PLC'}`,
  ];

  if (!program.rungs.length) {
    lines.push('// Add ladder rungs to generate PLC scan instructions');
    return lines.join('\n');
  }

  program.rungs.forEach((rung, idx) => {
    const comment = rung.comment?.trim();
    lines.push(comment ? `// Rung ${idx + 1}: ${comment}` : `// Rung ${idx + 1}`);
    const compiled = compileLadderNode(rung.root, '');
    if (compiled.statements.length > 0) {
      lines.push(...compiled.statements);
    } else if (compiled.nextExpr) {
      lines.push(`// Condition only: ${compiled.nextExpr}`);
    }
  });

  return lines.join('\n');
}

function comparePlcBitAddr(a: string, b: string): number {
  const ma = a.match(/^([IQMTC])(\d+)(?:\.(\d+))?/i);
  const mb = b.match(/^([IQMTC])(\d+)(?:\.(\d+))?/i);
  if (!ma || !mb) return a.localeCompare(b);
  const wordDiff = Number(ma[2]) - Number(mb[2]);
  if (wordDiff !== 0) return wordDiff;
  return Number(ma[3] ?? 0) - Number(mb[3] ?? 0);
}

/**
 * Create a clean 1-rung blank IEC 61131-3 starter program so users can build from scratch.
 */
export function createBlankPlcProgram(name = 'Custom PLC Program'): PLCProgram {
  const uid = Math.random().toString(36).slice(2, 7);
  return {
    name,
    symbolTable: {
      'I0.0': 'START_IN',
      'Q0.0': 'OUT_Y1',
    },
    rungs: [
      {
        id: `rung-${uid}`,
        comment: 'Network 1',
        root: {
          id: `ser-${uid}`,
          kind: 'SERIES',
          children: [
            { id: `no-${uid}`, kind: 'NO', address: 'I0.0' },
            { id: `coil-${uid}`, kind: 'COIL', address: 'Q0.0' },
          ],
        },
      },
    ],
  };
}

export function analyzePlcBuildReadiness(
  program: PLCProgram,
  warnings: LintWarning[],
  components: CircuitComponent[]
): PlcBuildReadiness {
  const inputs = new Set<string>();
  const outputs = new Set<string>();
  const markers = new Set<string>();
  const timers = new Set<string>();
  const counters = new Set<string>();

  const recordAddr = (raw: string) => {
    const clean = raw.trim().toUpperCase().replace(/\.Q$/i, '');
    if (/^I\d+\.\d+$/.test(clean)) inputs.add(clean);
    else if (/^Q\d+\.\d+$/.test(clean)) outputs.add(clean);
    else if (/^M\d+(?:\.\d+)?$/.test(clean)) markers.add(clean);
    else if (/^T\d+$/.test(clean)) timers.add(clean);
    else if (/^C\d+$/.test(clean)) counters.add(clean);
  };

  const walk = (node: LadderNode) => {
    if (node.kind === 'SERIES') {
      node.children.forEach(walk);
      return;
    }
    if (node.kind === 'PARALLEL') {
      node.branches.forEach(walk);
      return;
    }
    recordAddr(node.address);
  };

  program.rungs.forEach((r) => walk(r.root));

  const usedInputs = Array.from(inputs).sort(comparePlcBitAddr);
  const usedOutputs = Array.from(outputs).sort(comparePlcBitAddr);
  const usedMarkers = Array.from(markers).sort(comparePlcBitAddr);
  const usedTimers = Array.from(timers).sort(comparePlcBitAddr);
  const usedCounters = Array.from(counters).sort(comparePlcBitAddr);

  const needs16 =
    usedInputs.some((a) => !a.startsWith('I0.')) ||
    usedOutputs.some((a) => !a.startsWith('Q0.')) ||
    usedInputs.length > 8 ||
    usedOutputs.length > 8;

  const compiledCode = compileLadderProgramToPlcCode(program);
  const lineCount = compiledCode
    .split(/\r?\n/)
    .filter((l) => l.trim() && !l.trim().startsWith('//')).length;

  return {
    compiledCode,
    lineCount,
    usedInputs,
    usedOutputs,
    usedMarkers,
    usedTimers,
    usedCounters,
    recommendedModel: needs16 ? 'plc_16i16o' : 'plc_8i8o',
    errors: warnings.filter((w) => w.severity === 'error'),
    warnings: warnings.filter((w) => w.severity === 'warning'),
    existingPlcs: components.filter(
      (c) => c.type === 'plc_8i8o' || c.type === 'plc_16i16o'
    ),
  };
}

function makeBuildId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function makeComp(
  id: string,
  type: string,
  name: string,
  x: number,
  y: number,
  overrides: Record<string, number | string | boolean> = {},
  sizeOverride?: [number, number]
): CircuitComponent {
  const def = SYMBOL_MAP[type];
  const [w, h] = sizeOverride ?? def?.defaultSize ?? [80, 56];
  return {
    id,
    type,
    name,
    x: Math.round(x / 20) * 20,
    y: Math.round(y / 20) * 20,
    width: w,
    height: h,
    rotation: 0,
    properties: { ...(def?.defaults ?? {}), ...overrides },
  };
}

function connectPorts(
  comps: CircuitComponent[],
  fromCompId: string,
  fromPort: string,
  toCompId: string,
  toPort: string
): CircuitConnection | null {
  const compA = comps.find((c) => c.id === fromCompId);
  const compB = comps.find((c) => c.id === toCompId);
  if (!compA || !compB) return null;
  const pA = findPortOnComponent(compA, fromPort);
  const pB = findPortOnComponent(compB, toPort);
  if (!pA || !pB) return null;
  return {
    id: makeBuildId('wire'),
    from_component: fromCompId,
    from_port: pA.label,
    to_component: toCompId,
    to_port: pB.label,
    points: routeOrthogonalWire(pA.pos, pB.pos, pA.side, pB.side, comps, 20),
  };
}

function inferInputFieldDevice(
  addr: string,
  alias: string | undefined
): {
  type: 'switch_toggle' | 'switch_push' | 'estop_nc' | 'limit_switch_no';
  name: string;
  props: Record<string, number | string | boolean>;
} {
  const sym = (alias ?? '').toUpperCase();
  if (sym.includes('ESTOP') || sym.includes('E-STOP') || sym.includes('E_STOP') || sym.includes('STOP')) {
    return {
      type: 'estop_nc',
      name: alias ? `${alias} (${addr})` : `E-Stop ${addr} (NC)`,
      props: { actuated: false, tag: alias || 'S0' },
    };
  }
  if (sym.includes('A0') || sym.includes('HOME') || sym.includes('RETRACT_LIM')) {
    return {
      type: 'limit_switch_no',
      name: alias ? `${alias} (${addr})` : `Reed a0 (${addr})`,
      props: { tag: 'a0', cylinder_tag: '1A1', trigger_pos: 0.04, tolerance: 0.08 },
    };
  }
  if (sym.includes('A1') || sym.includes('EXT_LIM')) {
    return {
      type: 'limit_switch_no',
      name: alias ? `${alias} (${addr})` : `Reed a1 (${addr})`,
      props: { tag: 'a1', cylinder_tag: '1A1', trigger_pos: 0.96, tolerance: 0.08 },
    };
  }
  if (sym.includes('PB') || sym.includes('PUSH') || sym.includes('BTN')) {
    return {
      type: 'switch_push',
      name: alias ? `${alias} (${addr})` : `Push ${addr}`,
      props: { actuated: false },
    };
  }
  return {
    type: 'switch_toggle',
    name: alias ? `${alias} (${addr})` : `Input ${addr}`,
    props: { actuated: false },
  };
}

function inferOutputFieldDevice(
  addr: string,
  idx: number,
  alias: string | undefined,
  includeFluidStage: boolean
): {
  type: 'solenoid' | 'lamp';
  name: string;
  props: Record<string, number | string | boolean>;
  solTag?: string;
} {
  const sym = (alias ?? '').toUpperCase();
  const explicitLamp =
    sym.includes('LAMP') ||
    sym.includes('LED') ||
    sym.includes('DONE') ||
    sym.includes('PAUSE') ||
    sym.includes('PILOT');
  const explicitSolenoid =
    sym.includes('SOL') ||
    /^Y\d+/.test(sym) ||
    sym.includes('EXT') ||
    sym.includes('RET') ||
    (includeFluidStage && (idx === 0 || idx === 1) && !explicitLamp);

  if (!explicitLamp && (explicitSolenoid || idx === 0)) {
    const tagMatch = sym.match(/\b(Y\d+)\b/i);
    const solTag = tagMatch ? tagMatch[1].toUpperCase() : `Y${idx + 1}`;
    return {
      type: 'solenoid',
      name: alias ? `${alias} (${solTag})` : `Solenoid ${solTag} (${addr})`,
      props: { tag: solTag, resistance: 24 },
      solTag,
    };
  }

  return {
    type: 'lamp',
    name: alias ? `${alias} (${addr})` : `Indicator ${addr}`,
    props: { resistance: 48 },
  };
}

/**
 * Build a ready-to-simulate 2D PLC controller (plus optional 24V/0V rails, field I/O,
 * and Pneumatic or Hydraulic power stage) from a Ladder Editor PLCProgram.
 */
export function buildPlcDeploymentFor2D(
  options: BuildPlcDeploymentOptions
): BuildPlcDeploymentResult {
  const {
    program,
    plcModel,
    bundle,
    target,
    targetPlcId,
    existingComponents,
    existingConnections,
  } = options;

  const readiness = analyzePlcBuildReadiness(program, [], existingComponents);
  const compiledCode = readiness.compiledCode;
  const programName = program.name?.trim() || 'IEC 61131-3 PLC';

  // 1. Update an existing 2D PLC block in place
  if (target === 'update_existing' && targetPlcId) {
    const targetComp = existingComponents.find((c) => c.id === targetPlcId);
    if (targetComp) {
      const nextComps = existingComponents.map((c) => {
        if (c.id !== targetPlcId) return c;
        const targetDef = SYMBOL_MAP[plcModel];
        const [defW, defH] = targetDef?.defaultSize ?? [280, 100];
        return {
          ...c,
          type: plcModel,
          name: programName,
          width: plcModel === 'plc_16i16o' ? Math.max(c.width, defW) : defW,
          height: plcModel === 'plc_16i16o' ? Math.max(c.height, defH) : defH,
          properties: {
            ...c.properties,
            program: compiledCode,
            auto_power: true,
          },
        };
      });

      const nextConns = existingConnections.map((conn) => {
        if (conn.from_component !== targetPlcId && conn.to_component !== targetPlcId) {
          return conn;
        }
        const compA = nextComps.find((c) => c.id === conn.from_component);
        const compB = nextComps.find((c) => c.id === conn.to_component);
        if (!compA || !compB) return conn;
        const pA = findPortOnComponent(compA, conn.from_port);
        const pB = findPortOnComponent(compB, conn.to_port);
        if (!pA || !pB) return conn;
        return {
          ...conn,
          points: routeOrthogonalWire(pA.pos, pB.pos, pA.side, pB.side, nextComps, 20),
        };
      });

      return {
        components: nextComps,
        connections: nextConns,
        plcId: targetPlcId,
        plcModel,
        compiledCode,
        summary: `Built & updated "${programName}" on ${targetComp.name} (${plcModel === 'plc_16i16o' ? '16I/16O' : '8I/8O'})`,
      };
    }
  }

  // 2. Build a new 2D PLC station (either fresh sheet or appended next to existing components)
  const baseComps = target === 'append_canvas' ? [...existingComponents] : [];
  const baseConns = target === 'append_canvas' ? [...existingConnections] : [];

  let originX = 60;
  const originY = 40;
  if (target === 'append_canvas' && baseComps.length > 0) {
    const maxRight = Math.max(...baseComps.map((c) => c.x + c.width));
    originX = Math.ceil((maxRight + 120) / 20) * 20;
  }

  const plcId = makeBuildId('plc');

  if (bundle === 'plc_only') {
    const plcComp = makeComp(plcId, plcModel, programName, originX, originY + 120, {
      program: compiledCode,
      auto_power: true,
    });
    return {
      components: [...baseComps, plcComp],
      connections: baseConns,
      plcId,
      plcModel,
      compiledCode,
      summary: `Built ${plcModel === 'plc_16i16o' ? '16I/16O' : '8I/8O'} PLC "${programName}" on 2D canvas`,
    };
  }

  const maxSlots = plcModel === 'plc_16i16o' ? 16 : 8;
  const inputsToWire = (
    readiness.usedInputs.length > 0 ? readiness.usedInputs : ['I0.0', 'I0.1']
  ).slice(0, maxSlots);
  const outputsToWire = (
    readiness.usedOutputs.length > 0 ? readiness.usedOutputs : ['Q0.0']
  ).slice(0, maxSlots);

  const includeFluidStage = bundle === 'pneumatic_stage' || bundle === 'hydraulic_stage';
  const symbolTable = program.symbolTable ?? {};

  const slotCount = Math.max(inputsToWire.length, outputsToWire.length, 4);
  const busWidth = Math.max(440, slotCount * 100);
  const rail24Id = makeBuildId('rail24');
  const rail0Id = makeBuildId('rail0');

  const plcDef = SYMBOL_MAP[plcModel];
  const [plcW, plcH] = plcDef?.defaultSize ?? [280, 100];
  const plcX = originX + Math.max(80, Math.round((busWidth - plcW) / 2 / 20) * 20);
  const plcY = originY + 200;

  const builtComps: CircuitComponent[] = [];
  const builtConns: CircuitConnection[] = [];

  const rail24Comp = makeComp(
    rail24Id,
    'rail_24v',
    '+24V Control Bus',
    originX,
    originY,
    { voltage: 24, running: true },
    [busWidth, 32]
  );
  const plcComp = makeComp(plcId, plcModel, programName, plcX, plcY, {
    program: compiledCode,
    auto_power: true,
  });
  const rail0Comp = makeComp(
    rail0Id,
    'rail_0v',
    '0V Return Bus',
    originX,
    originY + 460,
    {},
    [busWidth, 32]
  );

  builtComps.push(rail24Comp, plcComp, rail0Comp);

  // Input field devices row
  const inputComps: Array<{ id: string; port: string }> = [];
  inputsToWire.forEach((addr, idx) => {
    const dev = inferInputFieldDevice(addr, symbolTable[addr]);
    const id = makeBuildId('in');
    const devX = originX + idx * 100;
    const devY = originY + 80;
    builtComps.push(makeComp(id, dev.type, dev.name, devX, devY, dev.props));
    inputComps.push({ id, port: addr });
  });

  // Output field devices row
  const outputComps: Array<{ id: string; port: string; solTag?: string }> = [];
  outputsToWire.forEach((addr, idx) => {
    const dev = inferOutputFieldDevice(addr, idx, symbolTable[addr], includeFluidStage);
    const id = makeBuildId('out');
    const devX = originX + 20 + idx * 110;
    const devY = originY + 360;
    builtComps.push(makeComp(id, dev.type, dev.name, devX, devY, dev.props));
    outputComps.push({ id, port: addr, solTag: dev.solTag });
  });

  // Optional Pneumatic or Hydraulic Power Stage coupled via Solenoid tags (Y1 / Y2) and Cylinder 1A1
  const solenoidTags = outputComps
    .map((o) => o.solTag)
    .filter((t): t is string => Boolean(t));
  const hasY2 = solenoidTags.includes('Y2');
  const stageX = originX + busWidth + 100;

  const fluidWireSpecs: Array<[string, string, string, string]> = [];

  if (bundle === 'pneumatic_stage') {
    const cylId = makeBuildId('cyl');
    const valveId = makeBuildId('v52');
    const airId = makeBuildId('air');
    const sil1Id = makeBuildId('sil1');
    const sil2Id = makeBuildId('sil2');
    const gaugeId = makeBuildId('pg');

    builtComps.push(
      makeComp(cylId, 'pneu_cylinder_double', 'Cylinder 1A1', stageX + 60, originY + 60, {
        tag: '1A1',
        bore: 40,
        stroke: 150,
        rod_diameter: 16,
        mass: 1.5,
        friction: 12,
      }, [140, 60]),
      makeComp(
        valveId,
        hasY2 ? 'valve_5_2_bistable' : 'valve_5_2',
        hasY2 ? '5/2 Bistable Valve (Y1/Y2)' : '5/2 Solenoid Valve (Y1)',
        stageX + 60,
        originY + 220,
        hasY2
          ? {
              actuated: false,
              valve_pos: 0,
              actuation: 'double_solenoid',
              left_operator: 'solenoid',
              right_operator: 'solenoid',
              solenoid_a: 'Y1',
              solenoid_b: 'Y2',
            }
          : {
              actuated: false,
              valve_pos: 0,
              actuation: 'solenoid',
              left_operator: 'solenoid',
              right_operator: 'spring',
              solenoid_a: 'Y1',
            },
        [120, 56]
      ),
      makeComp(airId, 'air_supply', 'Air Supply (6 bar)', stageX + 80, originY + 380, {
        running: true,
        pressure: 6,
        flow_rate: 800,
      }),
      makeComp(sil1Id, 'silencer', 'Exhaust R', stageX - 20, originY + 380),
      makeComp(sil2Id, 'silencer', 'Exhaust S', stageX + 180, originY + 380),
      makeComp(gaugeId, 'pressure_gauge', 'Supply Gauge', stageX + 240, originY + 220, {
        range_max: 12,
      })
    );

    fluidWireSpecs.push(
      [airId, 'P', valveId, 'P'],
      [airId, 'P', gaugeId, 'P'],
      [valveId, 'R', sil1Id, 'T'],
      [valveId, 'S', sil2Id, 'T'],
      [valveId, 'A', cylId, 'A'],
      [valveId, 'B', cylId, 'B']
    );
  } else if (bundle === 'hydraulic_stage') {
    const cylId = makeBuildId('hcyl');
    const valveId = makeBuildId('v42');
    const rvId = makeBuildId('rv');
    const pumpId = makeBuildId('pump');
    const tankId = makeBuildId('tank');
    const gaugeId = makeBuildId('hpg');

    builtComps.push(
      makeComp(cylId, 'cylinder_double', 'Hydraulic Cylinder 1A1', stageX + 60, originY + 60, {
        tag: '1A1',
        bore: 50,
        stroke: 200,
        rod_diameter: 20,
        mass: 5,
      }, [140, 64]),
      makeComp(
        valveId,
        'valve_4_2',
        hasY2 ? '4/2 Double-Solenoid Valve (Y1/Y2)' : '4/2 Solenoid Valve (Y1)',
        stageX + 80,
        originY + 200,
        hasY2
          ? {
              actuated: false,
              valve_pos: 0,
              actuation: 'double_solenoid',
              left_operator: 'solenoid',
              right_operator: 'solenoid',
              solenoid_a: 'Y1',
              solenoid_b: 'Y2',
            }
          : {
              actuated: false,
              valve_pos: 0,
              actuation: 'solenoid',
              left_operator: 'solenoid',
              right_operator: 'spring',
              solenoid_a: 'Y1',
            },
        [108, 56]
      ),
      makeComp(rvId, 'relief_valve', 'Relief Valve (120 bar)', stageX - 40, originY + 280, {
        set_pressure: 120,
        flow_max: 50,
      }, [80, 60]),
      makeComp(pumpId, 'gear_pump', 'Hydraulic Pump', stageX + 80, originY + 340, {
        running: true,
        pressure_max: 150,
        flow_rate: 30,
      }, [72, 64]),
      makeComp(tankId, 'tank', 'Hydraulic Tank', stageX + 200, originY + 360, {
        volume: 50,
      }),
      makeComp(gaugeId, 'pressure_gauge', 'System Gauge', stageX + 240, originY + 200, {
        range_max: 250,
      })
    );

    fluidWireSpecs.push(
      [pumpId, 'P', valveId, 'P'],
      [pumpId, 'P', rvId, 'P'],
      [pumpId, 'P', gaugeId, 'P'],
      [rvId, 'T', tankId, 'T'],
      [valveId, 'T', tankId, 'T'],
      [pumpId, 'T', tankId, 'T'],
      [valveId, 'A', cylId, 'A'],
      [valveId, 'B', cylId, 'B']
    );
  }

  const allComps = [...baseComps, ...builtComps];

  const pushWire = (aId: string, aPort: string, bId: string, bPort: string) => {
    const conn = connectPorts(allComps, aId, aPort, bId, bPort);
    if (conn) builtConns.push(conn);
  };

  // Wire PLC power rails
  pushWire(rail24Id, 'T1', plcId, '24V');
  pushWire(plcId, '0V', rail0Id, 'T1');

  // Wire field inputs (+24V -> switch/reed -> PLC I0.x)
  inputComps.forEach((inp, idx) => {
    const railPort = `T${(idx % 4) + 1}`;
    pushWire(rail24Id, railPort, inp.id, '1');
    pushWire(inp.id, '2', plcId, inp.port);
  });

  // Wire field outputs (PLC Q0.x -> solenoid/lamp -> 0V)
  outputComps.forEach((out, idx) => {
    const railPort = `T${(idx % 4) + 1}`;
    pushWire(plcId, out.port, out.id, 'A');
    pushWire(out.id, 'K', rail0Id, railPort);
  });

  // Wire Pneumatic / Hydraulic power stage
  for (const [aId, aPort, bId, bPort] of fluidWireSpecs) {
    pushWire(aId, aPort, bId, bPort);
  }

  const stageLabel =
    bundle === 'pneumatic_stage'
      ? ' + Pneumatic Stage'
      : bundle === 'hydraulic_stage'
        ? ' + Hydraulic Stage'
        : ' + 24V/0V Field I/O';

  return {
    components: allComps,
    connections: [...baseConns, ...builtConns],
    plcId,
    plcModel,
    compiledCode,
    recommendedSimMode:
      bundle === 'pneumatic_stage'
        ? 'pneumatic'
        : bundle === 'hydraulic_stage'
          ? 'hydraulic'
          : undefined,
    summary: `Built "${programName}" (${plcModel === 'plc_16i16o' ? '16I/16O' : '8I/8O'}${stageLabel}) in 2D`,
  };
}
