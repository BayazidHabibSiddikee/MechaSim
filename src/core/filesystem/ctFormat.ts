import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { CircuitComponent, CircuitConnection, CircuitData, SimMode } from '../../types/circuit';
import { PLCProgram } from '../../plc/types';
import { validateCircuitData } from '../validation/circuitSchema';
import { parsePcbDocuments } from '../ecad/pcbDocument';
import { SYMBOL_MAP, findPortOnComponent, routeOrthogonalWire } from '../../symbols/catalog';
import { FluidSimProject, FsNode } from './types';

export interface PlcFileEnvelope {
  fluidsim_format: 'FluidSIM-PLC-v1';
  savedAt: string;
  program: PLCProgram;
}

export function serializePlcFile(program: PLCProgram): string {
  const payload: PlcFileEnvelope = {
    fluidsim_format: 'FluidSIM-PLC-v1',
    savedAt: new Date().toISOString(),
    program,
  };
  return JSON.stringify(payload, null, 2);
}

export function parsePlcFile(
  rawText: string,
  fileName: string
): { ok: true; program: PLCProgram } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(rawText.trim()) as Partial<PlcFileEnvelope> & Partial<PLCProgram>;
    const candidate = parsed?.fluidsim_format === 'FluidSIM-PLC-v1' && parsed.program
      ? parsed.program
      : parsed;
    if (!candidate || typeof candidate !== 'object' || !Array.isArray(candidate.rungs)) {
      return { ok: false, error: 'Expected a valid FluidSIM PLC ladder program JSON.' };
    }
    return {
      ok: true,
      program: {
        name:
          typeof candidate.name === 'string' && candidate.name.trim()
            ? candidate.name.trim()
            : fileName.replace(/\.(plc|ld\.json|json)$/i, ''),
        symbolTable:
          candidate.symbolTable && typeof candidate.symbolTable === 'object'
            ? candidate.symbolTable
            : {},
        rungs: candidate.rungs,
      },
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Invalid JSON in .plc file' };
  }
}

export interface CtSnippetMeta {
  componentCount: number;
  connectionCount: number;
  skippedDanglingConnections?: number;
  sourceCircuit?: string;
  normalizedOrigin?: { x: number; y: number };
}

export interface CtFileEnvelope {
  fluidsim_format: 'FluidSIM-CT-v1';
  fluidsim_kind?: 'circuit' | 'snippet';
  savedAt: string;
  name: string;
  mode: SimMode;
  components: CircuitComponent[];
  connections: CircuitConnection[];
  snippet_meta?: CtSnippetMeta;
}

export function serializeCtFile(
  circuit: CircuitData,
  options?: { kind?: 'circuit' | 'snippet'; snippetMeta?: CtSnippetMeta }
): string {
  const payload: CtFileEnvelope = {
    fluidsim_format: 'FluidSIM-CT-v1',
    ...(options?.kind ? { fluidsim_kind: options.kind } : {}),
    savedAt: new Date().toISOString(),
    name: circuit.name || 'Untitled Circuit',
    mode: circuit.mode || 'hydraulic',
    components: circuit.components,
    connections: circuit.connections,
    ...(options?.snippetMeta ? { snippet_meta: options.snippetMeta } : {}),
  };
  return JSON.stringify(payload, null, 2);
}

export interface BuildCtSnippetOptions {
  name?: string;
  sourceCircuit?: string;
  fallbackMode?: SimMode;
  normalizeOrigin?: boolean;
  gridSize?: number;
}

export interface BuildCtSnippetResult {
  circuit: CircuitData;
  ctText: string;
  suggestedFileName: string;
  componentCount: number;
  connectionCount: number;
  skippedDanglingConnections: number;
}

function inferSnippetMode(components: CircuitComponent[], fallbackMode: SimMode): SimMode {
  const domains = new Set<SimMode>();
  for (const comp of components) {
    const domain = SYMBOL_MAP[comp.type]?.domain;
    if (domain === 'hydraulic' || domain === 'pneumatic' || domain === 'electrical') {
      domains.add(domain);
    }
  }
  if (domains.size === 1) {
    return Array.from(domains)[0];
  }
  if (domains.size > 1) {
    return 'master';
  }
  return fallbackMode;
}

export function buildCtSnippetSlug(rawName: string): string {
  const slug = rawName
    .trim()
    .toLowerCase()
    .replace(/\.(snippet\.ct|ct|json|fct)$/i, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return slug || 'circuit_snippet';
}

/**
 * Extracts a user-defined selection of components and wires into a self-contained,
 * schema-validated `.ct` snippet file ready for reuse across projects.
 */
export function buildCtSnippetFromSelection(
  allComponents: CircuitComponent[],
  allConnections: CircuitConnection[],
  selectedCompIds: string[],
  selectedConnIds: string[],
  options: BuildCtSnippetOptions = {}
): BuildCtSnippetResult {
  const compIdSet = new Set(selectedCompIds);
  const selectedComps = allComponents.filter((c) => compIdSet.has(c.id));

  if (selectedComps.length === 0) {
    throw new Error('Select at least one component to export a .ct snippet.');
  }

  const connIdSet = new Set(selectedConnIds);
  const includedConns: CircuitConnection[] = [];
  let skippedDanglingConnections = 0;

  if (connIdSet.size > 0) {
    for (const conn of allConnections) {
      if (!connIdSet.has(conn.id)) continue;
      if (compIdSet.has(conn.from_component) && compIdSet.has(conn.to_component)) {
        includedConns.push(conn);
      } else {
        skippedDanglingConnections += 1;
      }
    }
  } else {
    for (const conn of allConnections) {
      if (compIdSet.has(conn.from_component) && compIdSet.has(conn.to_component)) {
        includedConns.push(conn);
      }
    }
  }

  const gridSize = Math.max(10, options.gridSize ?? 20);
  const normalizeOrigin = options.normalizeOrigin ?? true;

  let dx = 0;
  let dy = 0;
  if (normalizeOrigin) {
    let minX = Infinity;
    let minY = Infinity;
    for (const c of selectedComps) {
      minX = Math.min(minX, c.x);
      minY = Math.min(minY, c.y);
    }
    for (const conn of includedConns) {
      for (const pt of conn.points) {
        minX = Math.min(minX, pt.x);
        minY = Math.min(minY, pt.y);
      }
    }
    if (Number.isFinite(minX) && Number.isFinite(minY)) {
      const targetOrigin = 80;
      dx = Math.round((targetOrigin - minX) / gridSize) * gridSize;
      dy = Math.round((targetOrigin - minY) / gridSize) * gridSize;
    }
  }

  const clonedComponents: CircuitComponent[] = selectedComps.map((c) => ({
    ...c,
    x: c.x + dx,
    y: c.y + dy,
    properties: { ...(c.properties ?? {}) },
  }));

  const shiftPt = (pt: { x: number; y: number }) => ({
    x: pt.x + dx,
    y: pt.y + dy,
  });

  const clonedConnections: CircuitConnection[] = includedConns.map((conn) => ({
    ...conn,
    points: conn.points.map(shiftPt),
    ...(conn.waypoints ? { waypoints: conn.waypoints.map(shiftPt) } : {}),
    ...(conn.from_junction ? { from_junction: shiftPt(conn.from_junction) } : {}),
    ...(conn.to_junction ? { to_junction: shiftPt(conn.to_junction) } : {}),
  }));

  const snippetName =
    options.name?.trim() ||
    (options.sourceCircuit?.trim() ? `${options.sourceCircuit.trim()} Snippet` : 'Circuit Snippet');
  const inferredMode = inferSnippetMode(clonedComponents, options.fallbackMode ?? 'hydraulic');

  const rawCircuit: CircuitData = {
    name: snippetName,
    mode: inferredMode,
    components: clonedComponents,
    connections: clonedConnections,
  };

  const validated = validateCircuitData(rawCircuit);
  const circuit = validated.valid && validated.data ? validated.data : rawCircuit;

  const snippetMeta: CtSnippetMeta = {
    componentCount: circuit.components.length,
    connectionCount: circuit.connections.length,
    ...(skippedDanglingConnections > 0 ? { skippedDanglingConnections } : {}),
    ...(options.sourceCircuit?.trim() ? { sourceCircuit: options.sourceCircuit.trim() } : {}),
    ...(normalizeOrigin ? { normalizedOrigin: { x: 80, y: 80 } } : {}),
  };

  const ctText = serializeCtFile(circuit, {
    kind: 'snippet',
    snippetMeta,
  });

  return {
    circuit,
    ctText,
    suggestedFileName: `${buildCtSnippetSlug(snippetName)}.snippet.ct`,
    componentCount: circuit.components.length,
    connectionCount: circuit.connections.length,
    skippedDanglingConnections,
  };
}

/**
 * Maps legacy Festo FluidSIM ASCII .ct symbol class names into FluidSim Studio ISO 1219 symbol IDs.
 */
const FESTO_CT_SYMBOL_MAP: Record<string, string> = {
  pump: 'gear_pump',
  hydraulicpump: 'gear_pump',
  tank: 'tank',
  reservoir: 'tank',
  compressor: 'compressor',
  airsource: 'air_supply',
  airsupply: 'air_supply',
  silencer: 'silencer',
  exhaust: 'silencer',
  doubleactingcylinder: 'cylinder_double',
  singleactingcylinder: 'cylinder_single',
  pneumaticcylinder: 'pneu_cylinder_double',
  valve42: 'valve_4_2',
  '4/2wayvalve': 'valve_4_2',
  valve43: 'valve_4_3',
  '4/3wayvalve': 'valve_4_3',
  valve32: 'valve_3_2',
  '3/2wayvalve': 'valve_3_2',
  valve52: 'valve_5_2',
  '5/2wayvalve': 'valve_5_2',
  reliefvalve: 'relief_valve',
  pressurereliefvalve: 'relief_valve',
  throttle: 'throttle',
  onewayflowcontrol: 'one_way_flow_control',
  checkvalve: 'check_valve',
  pressuregauge: 'pressure_gauge',
  manometer: 'pressure_gauge',
  accumulator: 'accumulator',
  hydraulicmotor: 'motor',
  dcsupply: 'dc_supply',
  '24v': 'dc_supply',
  '0v': 'ground',
  ground: 'ground',
  relay: 'relay',
  solenoid: 'solenoid',
  valvesolenoid: 'solenoid',
  switch: 'switch_toggle',
  pushbutton: 'switch_push',
  lamp: 'lamp',
};

function mapFestoType(rawType: string): string | null {
  const key = rawType.toLowerCase().replace(/[^a-z0-9/]/g, '');
  if (SYMBOL_MAP[rawType]) return rawType;
  if (FESTO_CT_SYMBOL_MAP[key]) return FESTO_CT_SYMBOL_MAP[key];
  if (key.includes('cylinder') && key.includes('single')) return 'cylinder_single';
  if (key.includes('cylinder')) return 'cylinder_double';
  if (key.includes('4/3') || key.includes('43')) return 'valve_4_3';
  if (key.includes('4/2') || key.includes('42')) return 'valve_4_2';
  if (key.includes('5/2') || key.includes('52')) return 'valve_5_2';
  if (key.includes('3/2') || key.includes('32')) return 'valve_3_2';
  if (key.includes('pump')) return 'gear_pump';
  if (key.includes('compressor')) return 'compressor';
  if (key.includes('tank')) return 'tank';
  if (key.includes('relief')) return 'relief_valve';
  if (key.includes('gauge') || key.includes('manometer')) return 'pressure_gauge';
  if (key.includes('throttle')) return 'throttle';
  if (key.includes('solenoid')) return 'solenoid';
  if (key.includes('relay')) return 'relay';
  return null;
}

/**
 * Parses either a modern FluidSim Studio .ct / .json schematic OR a legacy Festo FluidSIM
 * INI/text .ct circuit file.
 */
export function parseCtFile(
  rawText: string,
  fileName: string,
  options?: { allowLegacyFesto?: boolean }
):
  | { ok: true; data: CircuitData; formatNote?: string; isSnippet?: boolean }
  | { ok: false; error: string } {
  const trimmed = rawText.trim();
  const baseName = fileName.replace(/\.(snippet\.ct|ct|json|fct)$/i, '');

  // 1. Modern JSON / FluidSIM-CT-v1 format
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      const res = validateCircuitData(parsed);
      if (!res.valid || !res.data) {
        return { ok: false, error: res.errors.slice(0, 2).join('; ') };
      }
      const rawObj = parsed as { fluidsim_kind?: unknown };
      const isSnippet =
        rawObj.fluidsim_kind === 'snippet' || /\.snippet\.ct$/i.test(fileName.trim());
      return {
        ok: true,
        data: { ...res.data, name: res.data.name || baseName },
        ...(isSnippet ? { isSnippet: true } : {}),
      };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Invalid JSON in .ct file' };
    }
  }

  // 2. Legacy Festo FluidSIM ASCII/INI .ct parser ([FluidSIM] / [Component ...] / [Connection ...])
  if (/\[FluidSIM\]|\[Component|Festo|FluidSIM/i.test(trimmed)) {
    if (options?.allowLegacyFesto === false) {
      return {
        ok: false,
        error: 'Legacy Festo ASCII .ct/.fct parser add-on is disabled. Enable it in Add-ons Manager.',
      };
    }
    const lines = trimmed.split(/\r?\n/);
    let mode: SimMode = /pneumatic/i.test(trimmed)
      ? 'pneumatic'
      : /electrical/i.test(trimmed)
        ? 'electrical'
        : 'hydraulic';
    const components: CircuitComponent[] = [];
    const rawLinks: Array<{ from: string; fromPort: string; to: string; toPort: string }> = [];

    let section = '';
    let curComp: Partial<CircuitComponent> & { rawType?: string } = {};
    let curConn: Partial<{ from: string; fromPort: string; to: string; toPort: string }> = {};

    const flushSection = () => {
      if (section.startsWith('component') && curComp.rawType) {
        const mapped = mapFestoType(curComp.rawType);
        if (mapped) {
          const def = SYMBOL_MAP[mapped];
          const [dw, dh] = def.defaultSize ?? [80, 60];
          const id = curComp.id || `c_${components.length + 1}`;
          components.push({
            id,
            type: mapped,
            name: curComp.name || `${def.shortName} ${components.length + 1}`,
            x: Number.isFinite(curComp.x) ? Number(curComp.x) : 120 + components.length * 110,
            y: Number.isFinite(curComp.y) ? Number(curComp.y) : 200,
            width: dw,
            height: dh,
            rotation: 0,
            properties: { ...def.defaults },
          });
        }
      } else if (
        section.startsWith('connection') &&
        curConn.from &&
        curConn.to &&
        curConn.fromPort &&
        curConn.toPort
      ) {
        rawLinks.push({
          from: curConn.from,
          fromPort: curConn.fromPort,
          to: curConn.to,
          toPort: curConn.toPort,
        });
      }
      curComp = {};
      curConn = {};
    };

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith(';') || line.startsWith('#')) continue;
      if (line.startsWith('[') && line.endsWith(']')) {
        flushSection();
        section = line.slice(1, -1).trim().toLowerCase();
        continue;
      }
      const eq = line.indexOf('=');
      if (eq < 0) continue;
      const k = line.slice(0, eq).trim().toLowerCase();
      const v = line.slice(eq + 1).trim();

      if (section === 'fluidsim' || section === 'circuit') {
        const lowerMode = v.toLowerCase();
        if (
          k === 'mode' &&
          (lowerMode === 'pneumatic' ||
            lowerMode === 'hydraulic' ||
            lowerMode === 'electrical' ||
            lowerMode === 'master')
        ) {
          mode = lowerMode as SimMode;
        }
      } else if (section.startsWith('component')) {
        if (k === 'id') curComp.id = v;
        else if (k === 'type' || k === 'symbol' || k === 'class') curComp.rawType = v;
        else if (k === 'name' || k === 'label') curComp.name = v;
        else if (k === 'x') curComp.x = Math.round(Number(v) / 20) * 20;
        else if (k === 'y') curComp.y = Math.round(Number(v) / 20) * 20;
      } else if (section.startsWith('connection')) {
        if (k === 'from') curConn.from = v;
        else if (k === 'from_port' || k === 'fromport') curConn.fromPort = v;
        else if (k === 'to') curConn.to = v;
        else if (k === 'to_port' || k === 'toport') curConn.toPort = v;
      }
    }
    flushSection();

    if (components.length > 0) {
      const compMap = new Map(components.map((c) => [c.id, c]));
      const connections: CircuitConnection[] = [];
      for (const link of rawLinks) {
        const fc = compMap.get(link.from);
        const tc = compMap.get(link.to);
        if (!fc || !tc) continue;
        const fp = findPortOnComponent(fc, link.fromPort);
        const tp = findPortOnComponent(tc, link.toPort);
        if (!fp || !tp) continue;
        connections.push({
          id: `conn_${connections.length + 1}`,
          from_component: fc.id,
          from_port: fp.label,
          to_component: tc.id,
          to_port: tp.label,
          points: routeOrthogonalWire(fp.pos, tp.pos, fp.side, tp.side),
        });
      }
      return {
        ok: true,
        data: { name: baseName, mode, components, connections },
        formatNote: `Imported Festo FluidSIM .ct diagram (${components.length} components, ${connections.length} lines).`,
      };
    }
  }

  return {
    ok: false,
    error: 'Unrecognized .ct file format. Expected FluidSIM-CT JSON or Festo FluidSIM INI .ct text.',
  };
}

/**
 * Exports an entire FluidSIM project workspace (folders, .ct circuits, imported CAD assets,
 * and telemetry exports) into a standard FluidSIM `.prj` ZIP archive.
 */
export function exportPrjArchive(project: FluidSimProject): Uint8Array {
  const files: Record<string, Uint8Array> = {};

  const manifest = {
    fluidsim_project_format: 'FluidSIM-PRJ-v1',
    id: project.id,
    name: project.name,
    fileName: project.fileName,
    version: project.version,
    createdAt: project.createdAt,
    updatedAt: new Date().toISOString(),
    openTabIds: project.openTabIds,
    activeTabId: project.activeTabId,
    openPlcTabIds: project.openPlcTabIds ?? [],
    activePlcTabId: project.activePlcTabId ?? null,
    pcbDocuments: project.pcbDocuments ?? {},
    nodes: Object.values(project.nodes).map((n) => ({
      id: n.id,
      parentId: n.parentId,
      name: n.name,
      kind: n.kind,
      extension: n.extension,
      updatedAt: n.updatedAt,
      sizeBytes: n.sizeBytes,
      simMode: n.simMode,
      ...(n.kind === 'plc' && n.plcSaved !== undefined ? { plcSaved: n.plcSaved } : {}),
    })),
  };

  files['project.json'] = strToU8(JSON.stringify(manifest, null, 2));

  const getPath = (node: FsNode): string => {
    const parts: string[] = [node.name];
    let cur = node.parentId ? project.nodes[node.parentId] : undefined;
    while (cur) {
      parts.unshift(cur.name);
      cur = cur.parentId ? project.nodes[cur.parentId] : undefined;
    }
    return parts.join('/');
  };

  for (const node of Object.values(project.nodes)) {
    if (node.kind === 'circuit' && node.circuitData) {
      const path = getPath(node);
      files[path] = strToU8(serializeCtFile(node.circuitData));
    } else if (node.kind === 'plc' && node.plcProgram) {
      const path = getPath(node);
      files[path] = strToU8(serializePlcFile(node.plcProgram));
    } else if (node.kind === 'cad' && node.cadModel) {
      const path = `${getPath(node)}.cad.json`;
      files[path] = strToU8(JSON.stringify(node.cadModel));
    } else if (node.kind === 'telemetry' && node.textContent !== undefined) {
      const path = getPath(node);
      files[path] = strToU8(node.textContent);
    }
  }

  return zipSync(files);
}

/**
 * Imports a FluidSIM `.prj` ZIP archive (or JSON `.prj` bundle) back into a FluidSimProject.
 */
export function importPrjArchive(buffer: ArrayBuffer, fileName: string): FluidSimProject {
  const bytes = new Uint8Array(buffer);

  // Check if ZIP magic (PK\x03\x04)
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const unzipped = unzipSync(bytes);
    const manifestBytes = unzipped['project.json'];
    if (!manifestBytes) {
      throw new Error('Invalid .prj archive: missing project.json manifest.');
    }
    const manifest = JSON.parse(strFromU8(manifestBytes)) as {
      id?: string;
      name?: string;
      fileName?: string;
      version?: string;
      createdAt?: string;
      updatedAt?: string;
      openTabIds?: string[];
      activeTabId?: string | null;
      openPlcTabIds?: string[];
      activePlcTabId?: string | null;
      pcbDocuments?: FluidSimProject['pcbDocuments'];
      nodes?: FsNode[];
    };

    const nodes: Record<string, FsNode> = {};
    for (const n of manifest.nodes ?? []) {
      nodes[n.id] = { ...n };
    }

    const getPath = (node: FsNode): string => {
      const parts: string[] = [node.name];
      let cur = node.parentId ? nodes[node.parentId] : undefined;
      while (cur) {
        parts.unshift(cur.name);
        cur = cur.parentId ? nodes[cur.parentId] : undefined;
      }
      return parts.join('/');
    };

    for (const node of Object.values(nodes)) {
      if (node.kind === 'circuit') {
        const entry = unzipped[getPath(node)];
        if (entry) {
          const parsed = parseCtFile(strFromU8(entry), node.name);
          if (parsed.ok) node.circuitData = parsed.data;
        }
      } else if (node.kind === 'plc') {
        const entry = unzipped[getPath(node)];
        if (entry) {
          const parsed = parsePlcFile(strFromU8(entry), node.name);
          if (parsed.ok) node.plcProgram = parsed.program;
        }
      } else if (node.kind === 'cad') {
        const entry = unzipped[`${getPath(node)}.cad.json`];
        if (entry) {
          node.cadModel = JSON.parse(strFromU8(entry));
        }
      } else if (node.kind === 'telemetry') {
        const entry = unzipped[getPath(node)];
        if (entry) {
          node.textContent = strFromU8(entry);
        }
      }
    }

    return {
      id: manifest.id || `prj_${Date.now()}`,
      name: manifest.name || fileName.replace(/\.prj$/i, ''),
      fileName: manifest.fileName || fileName,
      version: manifest.version || '1.0',
      createdAt: manifest.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      nodes,
      openTabIds: manifest.openTabIds ?? [],
      activeTabId: manifest.activeTabId ?? null,
      openPlcTabIds: manifest.openPlcTabIds ?? [],
      activePlcTabId: manifest.activePlcTabId ?? null,
      pcbDocuments: parsePcbDocuments(manifest.pcbDocuments),
    };
  }

  // Fallback: direct JSON .prj file
  const raw = JSON.parse(new TextDecoder().decode(bytes)) as FluidSimProject;
  if (!raw || typeof raw !== 'object' || !raw.nodes) {
    throw new Error('Invalid .prj file: expected FluidSIM .prj archive or project JSON.');
  }
  return { ...raw, pcbDocuments: parsePcbDocuments(raw.pcbDocuments) };
}
