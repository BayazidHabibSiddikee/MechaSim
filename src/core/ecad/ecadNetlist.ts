import {
  CircuitComponent,
  CircuitConnection,
  CircuitData,
  Point,
} from '../../types/circuit';
import { SYMBOL_MAP } from '../../symbols/catalog';

export type SExprNode = string | SExprNode[];

/**
 * Pure TypeScript recursive S-expression parser supporting both KiCad (.kicad_sch)
 * and EDIF 2.0.0 (.edf) syntax with escaped quoted strings and nested lists.
 */
export function parseSExpr(input: string): SExprNode[] {
  const tokens: string[] = [];
  const len = input.length;
  let i = 0;

  while (i < len) {
    const ch = input[i];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      i++;
      continue;
    }
    if (ch === '(' || ch === ')') {
      tokens.push(ch);
      i++;
      continue;
    }
    if (ch === '"') {
      let str = '"';
      i++;
      while (i < len) {
        const c = input[i];
        if (c === '\\' && i + 1 < len) {
          str += input[i + 1];
          i += 2;
          continue;
        }
        if (c === '"') {
          str += '"';
          i++;
          break;
        }
        str += c;
        i++;
      }
      tokens.push(str);
      continue;
    }
    let atom = '';
    while (i < len) {
      const c = input[i];
      if (c === ' ' || c === '\t' || c === '\r' || c === '\n' || c === '(' || c === ')') {
        break;
      }
      atom += c;
      i++;
    }
    if (atom.length > 0) tokens.push(atom);
  }

  let cursor = 0;
  function parseList(): SExprNode[] {
    const list: SExprNode[] = [];
    cursor++; // skip '('
    while (cursor < tokens.length && tokens[cursor] !== ')') {
      if (tokens[cursor] === '(') {
        list.push(parseList());
      } else {
        list.push(unquoteSExprAtom(tokens[cursor++]));
      }
    }
    if (cursor < tokens.length && tokens[cursor] === ')') {
      cursor++;
    }
    return list;
  }

  const roots: SExprNode[] = [];
  while (cursor < tokens.length) {
    if (tokens[cursor] === '(') {
      roots.push(parseList());
    } else if (tokens[cursor] === ')') {
      cursor++;
    } else {
      roots.push(unquoteSExprAtom(tokens[cursor++]));
    }
  }
  return roots;
}

export function unquoteSExprAtom(token: string): string {
  if (token.length >= 2 && token.startsWith('"') && token.endsWith('"')) {
    return token.slice(1, -1);
  }
  return token;
}

export function findSExprChild(
  node: SExprNode[],
  head: string
): SExprNode[] | undefined {
  for (let i = 1; i < node.length; i++) {
    const child = node[i];
    if (Array.isArray(child) && child[0] === head) {
      return child;
    }
  }
  return undefined;
}

export function findAllSExprChildren(
  node: SExprNode[],
  head: string
): SExprNode[][] {
  const out: SExprNode[][] = [];
  for (let i = 1; i < node.length; i++) {
    const child = node[i];
    if (Array.isArray(child) && child[0] === head) {
      out.push(child);
    }
  }
  return out;
}

/** Returns true if a component belongs to the electrical / PLC / digital ECAD subgraph. */
export function isEcadElectricalComponent(comp: CircuitComponent): boolean {
  const def = SYMBOL_MAP[comp.type];
  if (!def) {
    // Allow unknown generic electrical blocks
    return true;
  }
  return def.domain === 'electrical' || def.domain === 'digital';
}

export interface UnifiedEcadNet {
  id: string;
  name: string;
  isPower24V: boolean;
  isGround: boolean;
  endpoints: Array<{ compId: string; portLabel: string }>;
  connections: CircuitConnection[];
}

export interface UnifiedEcadGraph {
  title: string;
  electricalComponents: CircuitComponent[];
  filteredFluidCount: number;
  electricalConnections: CircuitConnection[];
  nets: UnifiedEcadNet[];
  endpointToNetName: Map<string, string>;
  /** Netlist integrity warnings: disconnected components, isolated pins, duplicate wires */
  warnings: string[];
}

/**
 * Resolves a component port string (which may be stored as "side:label", "label", or "side")
 * into its canonical port label from SYMBOL_MAP.
 */
export function normalizeComponentPortLabel(
  comp: CircuitComponent,
  rawPort: string
): string {
  const def = SYMBOL_MAP[comp.type];
  if (!def || def.ports.length === 0) return rawPort;

  // Exact `${side}:${label}` format
  if (rawPort.includes(':')) {
    const parts = rawPort.split(':');
    const lbl = parts.slice(1).join(':');
    const match = def.ports.find((p) => `${p.side}:${p.label}` === rawPort || p.label === lbl);
    if (match) return match.label;
  }

  // Exact label match
  const byLabel = def.ports.find((p) => p.label === rawPort);
  if (byLabel) return byLabel.label;

  // Side match
  const bySide = def.ports.find((p) => p.side === rawPort);
  if (bySide) return bySide.label;

  return rawPort;
}

/**
 * Extracts the unified internal electrical/PLC netlist from a RoboSim circuit.
 * Pure hydraulic/pneumatic cylinders, valves, pumps, tanks, and hoses are filtered out
 * cleanly at the electro-pneumatic Tag Boundary (solenoids Y1/Y2, reed switches a0/a1, PLC I/O).
 */
export function extractUnifiedEcadGraph(circuit: CircuitData): UnifiedEcadGraph {
  const electricalComponents: CircuitComponent[] = [];
  const compMap = new Map<string, CircuitComponent>();
  let filteredFluidCount = 0;

  for (const comp of circuit.components) {
    if (isEcadElectricalComponent(comp)) {
      electricalComponents.push(comp);
      compMap.set(comp.id, comp);
    } else {
      filteredFluidCount++;
    }
  }

  const electricalConnections = circuit.connections.filter(
    (c) => compMap.has(c.from_component) && compMap.has(c.to_component)
  );

  // Union-Find to merge point-to-point wires into disjoint multi-pin nets
  const parent = new Map<string, string>();
  const find = (k: string): string => {
    const p = parent.get(k);
    if (!p || p === k) {
      parent.set(k, k);
      return k;
    }
    const r = find(p);
    parent.set(k, r);
    return r;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };

  // Internal bus tie for multi-terminal power rails (rail_24v / rail_0v)
  for (const comp of electricalComponents) {
    if (comp.type === 'rail_24v' || comp.type === 'rail_0v') {
      const def = SYMBOL_MAP[comp.type];
      if (def && def.ports.length > 1) {
        const firstKey = `${comp.id}::${def.ports[0].label}`;
        for (let i = 1; i < def.ports.length; i++) {
          union(firstKey, `${comp.id}::${def.ports[i].label}`);
        }
      }
    }
  }

  // Merge all electrical connections
  for (const conn of electricalConnections) {
    const fromComp = compMap.get(conn.from_component)!;
    const toComp = compMap.get(conn.to_component)!;
    const fromLabel = normalizeComponentPortLabel(fromComp, conn.from_port);
    const toLabel = normalizeComponentPortLabel(toComp, conn.to_port);
    union(`${fromComp.id}::${fromLabel}`, `${toComp.id}::${toLabel}`);
  }

  // Group endpoints & connections by Union-Find root
  const grouped = new Map<
    string,
    { endpoints: Set<string>; connections: CircuitConnection[] }
  >();

  for (const conn of electricalConnections) {
    const fromComp = compMap.get(conn.from_component)!;
    const toComp = compMap.get(conn.to_component)!;
    const fromLabel = normalizeComponentPortLabel(fromComp, conn.from_port);
    const toLabel = normalizeComponentPortLabel(toComp, conn.to_port);
    const kA = `${fromComp.id}::${fromLabel}`;
    const kB = `${toComp.id}::${toLabel}`;
    const root = find(kA);
    const grp = grouped.get(root) ?? { endpoints: new Set<string>(), connections: [] };
    grp.endpoints.add(kA);
    grp.endpoints.add(kB);
    grp.connections.push(conn);
    grouped.set(root, grp);
  }

  const nets: UnifiedEcadNet[] = [];
  const endpointToNetName = new Map<string, string>();
  let netCounter = 1;
  let usedGndName = false;
  let usedVccName = false;

  for (const grp of grouped.values()) {
    const endpoints: Array<{ compId: string; portLabel: string }> = [];
    let isGround = false;
    let isPower24V = false;

    for (const key of grp.endpoints) {
      const sep = key.indexOf('::');
      const compId = key.slice(0, sep);
      const portLabel = key.slice(sep + 2);
      endpoints.push({ compId, portLabel });
      const comp = compMap.get(compId);
      if (!comp) continue;

      if (
        comp.type === 'ground' ||
        comp.type === 'rail_0v' ||
        ((comp.type === 'dc_supply' || comp.type === 'battery') && portLabel === '-')
      ) {
        isGround = true;
      }
      if (
        comp.type === 'rail_24v' ||
        ((comp.type === 'dc_supply' || comp.type === 'battery') && portLabel === '+')
      ) {
        isPower24V = true;
      }
    }

    let name: string;
    if (isGround && !usedGndName) {
      name = 'GND';
      usedGndName = true;
    } else if (isPower24V && !isGround && !usedVccName) {
      name = 'VCC_24V';
      usedVccName = true;
    } else {
      name = `N${String(netCounter++).padStart(4, '0')}`;
    }

    nets.push({
      id: `net_${nets.length + 1}`,
      name,
      isPower24V,
      isGround,
      endpoints,
      connections: grp.connections,
    });

    for (const ep of endpoints) {
      endpointToNetName.set(`${ep.compId}::${ep.portLabel}`, name);
    }
  }

  // ── Netlist integrity checks ──────────────────────────────────────────────
  const integrityWarnings: string[] = [];

  // 1. Disconnected components: electrical components with no connections on any port.
  const connectedCompIds = new Set<string>();
  for (const conn of electricalConnections) {
    connectedCompIds.add(conn.from_component);
    connectedCompIds.add(conn.to_component);
  }
  for (const comp of electricalComponents) {
    // Passive supply/ground rails are single-node stubs by design — skip them.
    const isPassiveRail =
      comp.type === 'ground' || comp.type === 'rail_0v' || comp.type === 'rail_24v';
    if (!isPassiveRail && !connectedCompIds.has(comp.id)) {
      const def = SYMBOL_MAP[comp.type];
      if (def && def.ports.length > 0) {
        integrityWarnings.push(
          `Component "${comp.name || comp.id}" (${comp.type}) has no connections — it will be isolated in the netlist.`
        );
      }
    }
  }

  // 2. Duplicate connections: two wires connecting the exact same pair of ports.
  const seenConnKeys = new Set<string>();
  for (const conn of electricalConnections) {
    const key = [
      `${conn.from_component}::${conn.from_port}`,
      `${conn.to_component}::${conn.to_port}`,
    ]
      .sort()
      .join('||');
    if (seenConnKeys.has(key)) {
      integrityWarnings.push(
        `Duplicate wire between "${conn.from_component}:${conn.from_port}" \u2194 "${conn.to_component}:${conn.to_port}" — only the first connection is effective.`
      );
    } else {
      seenConnKeys.add(key);
    }
  }

  // 3. Unconnected pins: ports of connected components that have no net assignment.
  for (const comp of electricalComponents) {
    if (!connectedCompIds.has(comp.id)) continue; // already warned as fully disconnected above
    const def = SYMBOL_MAP[comp.type];
    if (!def || def.ports.length === 0) continue;
    const isPassiveRail =
      comp.type === 'ground' || comp.type === 'rail_0v' || comp.type === 'rail_24v';
    if (isPassiveRail) continue;
    for (const port of def.ports) {
      const key = `${comp.id}::${port.label}`;
      if (!endpointToNetName.has(key)) {
        integrityWarnings.push(
          `Pin "${comp.name || comp.id}:${port.label}" is unconnected — it has no net assignment.`
        );
      }
    }
  }

  return {
    title: circuit.name || 'RoboSim_Electrical_Export',
    electricalComponents,
    filteredFluidCount,
    electricalConnections,
    nets,
    endpointToNetName,
    warnings: integrityWarnings,
  };
}

/** Returns a concise human-readable electrical value string for a RoboSim component. */
export function getComponentElectricalValue(comp: CircuitComponent): string {
  const p = comp.properties ?? {};
  switch (comp.type) {
    case 'resistor':
    case 'potentiometer':
    case 'thermistor_ntc':
    case 'photoresistor_ldr': {
      const r = Number(p.resistance_ohm ?? p.resistance ?? 1000);
      if (r >= 1e6) return `${Number((r / 1e6).toFixed(2))}M`;
      if (r >= 1e3) return `${Number((r / 1e3).toFixed(2))}k`;
      return `${r}`;
    }
    case 'capacitor':
    case 'cap_electrolytic':
    case 'cap_variable': {
      const uf = Number(p.capacitance_uf ?? p.capacitance ?? 10);
      return `${uf}u`;
    }
    case 'inductor': {
      const mh = Number(p.inductance_mh ?? p.inductance ?? 10);
      return `${mh}m`;
    }
    case 'dc_supply':
    case 'battery': {
      const v = Number(p.voltage ?? 24);
      return `${v}V`;
    }
    case 'ac_source':
    case 'function_generator': {
      const v = Number(p.voltage_rms ?? p.amplitude ?? 12);
      const hz = Number(p.frequency_hz ?? p.frequency ?? 50);
      return `SIN(0 ${(v * Math.SQRT2).toFixed(1)} ${hz})`;
    }
    case 'rail_24v':
      return '+24V';
    case 'rail_0v':
    case 'ground':
      return 'GND';
    case 'solenoid':
      return String(p.tag || 'Y1');
    case 'relay':
    case 'relay_contact_no':
    case 'relay_contact_nc':
      return String(p.tag || 'K1');
    case 'limit_switch_no':
    case 'limit_switch_nc':
      return String(p.tag || 'a0');
    case 'npn_transistor':
      return String(p.model || '2N2222');
    case 'pnp_transistor':
      return String(p.model || '2N2907');
    case 'nmos_fet':
      return String(p.model || 'IRF540N');
    case 'pmos_fet':
      return String(p.model || 'IRF9540');
    case 'diode':
    case 'ideal_diode':
      return String(p.model || '1N4148');
    case 'schottky_diode':
      return String(p.model || '1N5819');
    case 'zener_diode':
      return String(p.model || '1N4733A');
    case 'led_indicator':
      return String(p.color || 'LED');
    default:
      return String(p.tag || p.value || comp.type);
  }
}

/** Parses engineering / SPICE suffix strings ("10k", "4.7uF", "2.52E-9", "14.34F", "100mH", "24V") into a base SI number. */
export function parseEngineeringValue(raw: string, fallback: number): number {
  const cleaned = raw.trim().replace(/(ohm|ohms|Ω|v|hz|h|a)$/i, '').trim();
  const match = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)\s*([a-zA-Zµ]*)$/i.exec(cleaned);
  if (!match) return fallback;
  const num = Number(match[1]);
  if (!Number.isFinite(num)) return fallback;
  const suffix = match[2].toLowerCase();
  switch (suffix) {
    case 'f':
    case 'ff':
      return num * 1e-15;
    case 'p':
    case 'pf':
      return num * 1e-12;
    case 'n':
    case 'nf':
    case 'nh':
      return num * 1e-9;
    case 'u':
    case 'µ':
    case 'uf':
    case 'uh':
      return num * 1e-6;
    case 'm':
    case 'mh':
    case 'mf':
      return num * 1e-3;
    case 'mil':
      return num * 25.4e-6;
    case 'k':
    case 'kohm':
      return num * 1e3;
    case 'meg':
    case 'mohm':
      return num * 1e6;
    case 'g':
      return num * 1e9;
    case 't':
      return num * 1e12;
    default:
      return num;
  }
}

export interface ImportedNetComponentSpec {
  id: string;
  ref: string;
  type: string;
  properties: Record<string, number | string | boolean>;
  /** Net names connected to each port index (in SYMBOL_MAP port order) */
  pinNets: Array<{ portLabel: string; netName: string }>;
  /** Optional explicit 2D coordinates (present for KiCad & EDIF, omitted for SPICE) */
  x?: number;
  y?: number;
  rotation?: number;
}

/**
 * Creates a clean, grid-snapped CircuitComponent using SYMBOL_MAP dimensions and defaults.
 */
export function instantiateCatalogComponent(
  id: string,
  type: string,
  name: string,
  x: number,
  y: number,
  rotation = 0,
  extraProps: Record<string, number | string | boolean> = {}
): CircuitComponent {
  const def = SYMBOL_MAP[type] ?? SYMBOL_MAP.resistor;
  const width = def?.defaultSize?.[0] ?? 64;
  const height = def?.defaultSize?.[1] ?? 44;
  return {
    id,
    type: def ? def.id : 'resistor',
    name,
    x: Math.round(x / 20) * 20,
    y: Math.round(y / 20) * 20,
    width,
    height,
    rotation: ((Math.round(rotation / 90) * 90) % 360 + 360) % 360,
    properties: {
      ...(def?.defaults ?? {}),
      ...extraProps,
    },
  };
}

function classifyLayoutColumn(type: string): number {
  if (
    type === 'dc_supply' ||
    type === 'battery' ||
    type === 'ac_source' ||
    type === 'rail_24v' ||
    type === 'function_generator'
  ) {
    return 0;
  }
  if (
    type === 'switch_push' ||
    type === 'switch_push_nc' ||
    type === 'switch_toggle' ||
    type === 'limit_switch_no' ||
    type === 'limit_switch_nc' ||
    type === 'estop_nc' ||
    type === 'relay_contact_no' ||
    type === 'relay_contact_nc'
  ) {
    return 1;
  }
  if (
    type === 'resistor' ||
    type === 'capacitor' ||
    type === 'inductor' ||
    type === 'diode' ||
    type === 'schottky_diode' ||
    type === 'zener_diode' ||
    type === 'npn_transistor' ||
    type === 'pnp_transistor' ||
    type === 'nmos_fet' ||
    type === 'pmos_fet' ||
    type === 'opamp_lm358' ||
    type === 'opamp_741' ||
    type === 'plc_8i8o' ||
    type === 'plc_16i16o' ||
    type === 'plc'
  ) {
    return 2;
  }
  if (type === 'ground' || type === 'rail_0v') {
    return 4;
  }
  return 3; // Loads: solenoid, relay, lamp, led_indicator, buzzer, dc_motor
}

/**
 * Deterministic layered orthogonal 2D auto-layout engine for imported netlists (SPICE .cir / EDIF).
 * Places components in clean signal-flow columns (Sources -> Inputs -> Processing -> Loads -> GND),
 * instantiates dedicated ground symbols for node "0" / "GND", and builds point-to-point connections.
 */
export function autoLayoutImportedElectricalCircuit(
  title: string,
  specs: ImportedNetComponentSpec[]
): CircuitData {
  const components: CircuitComponent[] = [];
  const columnBuckets = new Map<number, ImportedNetComponentSpec[]>();

  for (const spec of specs) {
    const col = classifyLayoutColumn(spec.type);
    const list = columnBuckets.get(col) ?? [];
    list.push(spec);
    columnBuckets.set(col, list);
  }

  // Place each component on a clean 20px grid
  const placedMap = new Map<string, CircuitComponent>();
  const colXSpacing = 200;
  const rowYSpacing = 120;
  const startX = 120;
  const startY = 120;

  for (const [colIdx, list] of columnBuckets.entries()) {
    list.forEach((spec, rowIdx) => {
      const hasExplicitPos = Number.isFinite(spec.x) && Number.isFinite(spec.y);
      const x = hasExplicitPos ? (spec.x as number) : startX + colIdx * colXSpacing;
      const y = hasExplicitPos ? (spec.y as number) : startY + rowIdx * rowYSpacing;
      const comp = instantiateCatalogComponent(
        spec.id,
        spec.type,
        spec.ref,
        x,
        y,
        spec.rotation ?? 0,
        spec.properties
      );
      components.push(comp);
      placedMap.set(comp.id, comp);
    });
  }

  // Group all pin endpoints by net name
  const netEndpoints = new Map<string, Array<{ compId: string; portLabel: string }>>();
  let hasGroundNet = false;
  let existingGroundCompId: string | null = null;

  for (const comp of components) {
    if (comp.type === 'ground' || comp.type === 'rail_0v') {
      existingGroundCompId = comp.id;
    }
  }

  for (const spec of specs) {
    for (const pin of spec.pinNets) {
      const normNet = pin.netName.trim().toUpperCase();
      if (!normNet) continue;
      const canonical = normNet === '0' || normNet === 'GND' || normNet === '0V' ? '0' : normNet;
      if (canonical === '0') hasGroundNet = true;
      const list = netEndpoints.get(canonical) ?? [];
      list.push({ compId: spec.id, portLabel: pin.portLabel });
      netEndpoints.set(canonical, list);
    }
  }

  // Map SPICE node "0" directly to a RoboSim ground symbol if none exists
  if (hasGroundNet && !existingGroundCompId) {
    const gndId = 'imp_gnd_0';
    const maxY = components.reduce((m, c) => Math.max(m, c.y), startY);
    const gndComp = instantiateCatalogComponent(
      gndId,
      'ground',
      'GND (0V)',
      startX + 240,
      maxY + 120,
      0
    );
    components.push(gndComp);
    placedMap.set(gndId, gndComp);
    const gndEps = netEndpoints.get('0') ?? [];
    gndEps.push({ compId: gndId, portLabel: 'G' });
    netEndpoints.set('0', gndEps);
  }

  // Chain endpoints in each net into orthogonal connections
  const connections: CircuitConnection[] = [];
  let connIdx = 1;

  for (const eps of netEndpoints.values()) {
    if (eps.length < 2) continue;
    // Sort endpoints left-to-right then top-to-bottom to keep daisy-chain wiring clean
    const sorted = [...eps].sort((a, b) => {
      const ca = placedMap.get(a.compId);
      const cb = placedMap.get(b.compId);
      if (!ca || !cb) return 0;
      if (ca.x !== cb.x) return ca.x - cb.x;
      return ca.y - cb.y;
    });

    for (let i = 0; i < sorted.length - 1; i++) {
      const a = sorted[i];
      const b = sorted[i + 1];
      if (a.compId === b.compId && a.portLabel === b.portLabel) continue;
      connections.push({
        id: `ecad_conn_${connIdx++}`,
        from_component: a.compId,
        from_port: a.portLabel,
        to_component: b.compId,
        to_port: b.portLabel,
        points: [],
      });
    }
  }

  return {
    name: title,
    mode: 'electrical',
    components,
    connections,
  };
}
