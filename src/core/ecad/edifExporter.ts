import { CircuitComponent, CircuitData } from '../../types/circuit';
import { SYMBOL_MAP } from '../../symbols/catalog';
import {
  ImportedNetComponentSpec,
  SExprNode,
  autoLayoutImportedElectricalCircuit,
  extractUnifiedEcadGraph,
  findAllSExprChildren,
  findSExprChild,
  getComponentElectricalValue,
  normalizeComponentPortLabel,
  parseSExpr,
} from './ecadNetlist';

export type EdifOrientation = 'R0' | 'R90' | 'R180' | 'R270';

export interface EdifPinDef {
  portId: string; // Matches RoboSim SYMBOL_MAP port label
  name: string; // Displayed pin name
  x: number; // Symbol-local EDIF units (10 units = 100 mil, Y-UP)
  y: number;
  bodyX: number; // Where pin stem meets symbol body
  bodyY: number;
  direction: 'INPUT' | 'OUTPUT' | 'INOUT';
}

export interface EdifSymbolDef {
  cellName: string;
  refPrefix: string;
  bounds: [number, number, number, number]; // [x1, y1, x2, y2]
  graphicsSExpr: string;
  pins: EdifPinDef[];
}

export interface EdifExportOptions {
  pxPer100Mil?: number;
}

export interface EdifExportResult {
  content: string;
  filename: string;
  instanceCount: number;
  netCount: number;
  filteredFluidCount: number;
}

export interface EdifImportResult {
  circuit: CircuitData;
  componentCount: number;
  connectionCount: number;
  warnings: string[];
}

export const EDIF_GRID = 10; // 10 EDIF units = 100 mils (0.1 inch)
export const EDIF_PAGE_W = 1100; // 11.0 inches
export const EDIF_PAGE_H = 850; // 8.5 inches

export const snapEdif10 = (v: number): number => Math.round(v / EDIF_GRID) * EDIF_GRID;
const escStr = (s: string) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');

/**
 * Converts arbitrary labels ("+24V", "I0.0", "1S1") into strict EDIF 2.0.0 identifiers.
 * Prefixes leading digits/underscores with `&` and preserves original display names via `(rename ...)`.
 */
export function toEdifName(raw: string): { id: string; decl: string } {
  const cleaned = raw.trim() || 'UNNAMED';
  let safe = cleaned.replace(/[^A-Za-z0-9_]/g, '_');
  if (/^[0-9]/.test(safe) || safe.startsWith('_')) {
    safe = `&${safe}`;
  }
  const decl = safe === cleaned ? safe : `(rename ${safe} "${escStr(cleaned)}")`;
  return { id: safe, decl };
}

/** Transforms symbol-local pin coordinates (Y-UP) by EDIF orientation + instance origin */
export function getEdifPinWorldPos(
  ox: number,
  oy: number,
  orientation: EdifOrientation,
  pin: EdifPinDef
): { x: number; y: number } {
  switch (orientation) {
    case 'R90':
      return { x: ox - pin.y, y: oy + pin.x };
    case 'R180':
      return { x: ox - pin.x, y: oy - pin.y };
    case 'R270':
      return { x: ox + pin.y, y: oy - pin.x };
    default:
      return { x: ox + pin.x, y: oy + pin.y };
  }
}

function rotationToEdifOrientation(deg: number): EdifOrientation {
  const norm = ((Math.round(deg / 90) * 90) % 360 + 360) % 360;
  if (norm === 90) return 'R90';
  if (norm === 180) return 'R180';
  if (norm === 270) return 'R270';
  return 'R0';
}

/** Procedural 8/16-DI / 8/16-DO PLC block aligned strictly to 100-mil (10-unit) pin spacing */
function buildPlcEdifSymbol(ioCount: 8 | 16 = 8): EdifSymbolDef {
  const pins: EdifPinDef[] = [];
  const halfW = 40; // 400 mil half-width
  const topY = ioCount === 16 ? 90 : 50;

  pins.push(
    { portId: '24V', name: 'P24V', x: 0, y: topY + 10, bodyX: 0, bodyY: topY, direction: 'INOUT' },
    { portId: '0V', name: 'P0V', x: 0, y: -topY - 10, bodyX: 0, bodyY: -topY, direction: 'INOUT' }
  );

  for (let i = 0; i < ioCount; i++) {
    const y = topY - 10 - i * 10;
    const byte = Math.floor(i / 8);
    const bit = i % 8;
    pins.push({
      portId: `I${byte}.${bit}`,
      name: `I${byte}.${bit}`,
      x: -halfW - 10,
      y,
      bodyX: -halfW,
      bodyY: y,
      direction: 'INPUT',
    });
    pins.push({
      portId: `Q${byte}.${bit}`,
      name: `Q${byte}.${bit}`,
      x: halfW + 10,
      y,
      bodyX: halfW,
      bodyY: y,
      direction: 'OUTPUT',
    });
  }

  return {
    cellName: ioCount === 16 ? 'PLC_16I16O' : 'PLC_8I8O',
    refPrefix: 'PLC',
    bounds: [-halfW, -topY, halfW, topY],
    graphicsSExpr: `(figure SYMBOL (rectangle (pt ${-halfW} ${-topY}) (pt ${halfW} ${topY})))`,
    pins,
  };
}

/** Self-contained OrCAD/Proteus EDIF 2.0.0 graphic symbol cells */
export const EDIF_SYMBOLS: Record<string, EdifSymbolDef> = {
  rail_24v: {
    cellName: 'PWR_24V',
    refPrefix: 'PWR',
    bounds: [-10, 0, 10, 10],
    graphicsSExpr: `(figure SYMBOL (path (pointList (pt -10 10) (pt 10 10))) (path (pointList (pt 0 0) (pt 0 10))))`,
    pins: [{ portId: 'T1', name: '24V', x: 0, y: 0, bodyX: 0, bodyY: 10, direction: 'INOUT' }],
  },
  rail_0v: {
    cellName: 'PWR_GND',
    refPrefix: 'GND',
    bounds: [-10, -10, 10, 0],
    graphicsSExpr: `(figure SYMBOL (path (pointList (pt -10 -10) (pt 10 -10))) (path (pointList (pt 0 0) (pt 0 -10))))`,
    pins: [{ portId: 'T1', name: '0V', x: 0, y: 0, bodyX: 0, bodyY: -10, direction: 'INOUT' }],
  },
  ground: {
    cellName: 'PWR_GND',
    refPrefix: 'GND',
    bounds: [-10, -10, 10, 0],
    graphicsSExpr: `(figure SYMBOL (path (pointList (pt -10 -10) (pt 10 -10))) (path (pointList (pt 0 0) (pt 0 -10))))`,
    pins: [{ portId: 'G', name: '0V', x: 0, y: 0, bodyX: 0, bodyY: -10, direction: 'INOUT' }],
  },
  dc_supply: {
    cellName: 'DC_SOURCE',
    refPrefix: 'V',
    bounds: [-10, -10, 10, 10],
    graphicsSExpr: `(figure SYMBOL (rectangle (pt -10 -10) (pt 10 10)))`,
    pins: [
      { portId: '+', name: 'POS', x: 0, y: 20, bodyX: 0, bodyY: 10, direction: 'INOUT' },
      { portId: '-', name: 'NEG', x: 0, y: -20, bodyX: 0, bodyY: -10, direction: 'INOUT' },
    ],
  },
  battery: {
    cellName: 'BATTERY',
    refPrefix: 'BT',
    bounds: [-10, -10, 10, 10],
    graphicsSExpr: `(figure SYMBOL (path (pointList (pt -10 5) (pt 10 5))) (path (pointList (pt -5 -5) (pt 5 -5))))`,
    pins: [
      { portId: '+', name: 'POS', x: 0, y: 20, bodyX: 0, bodyY: 10, direction: 'INOUT' },
      { portId: '-', name: 'NEG', x: 0, y: -20, bodyX: 0, bodyY: -10, direction: 'INOUT' },
    ],
  },
  resistor: {
    cellName: 'RESISTOR',
    refPrefix: 'R',
    bounds: [-10, -10, 10, 10],
    graphicsSExpr: `(figure SYMBOL (rectangle (pt -10 -5) (pt 10 5)))`,
    pins: [
      { portId: '1', name: '1', x: -20, y: 0, bodyX: -10, bodyY: 0, direction: 'INOUT' },
      { portId: '2', name: '2', x: 20, y: 0, bodyX: 10, bodyY: 0, direction: 'INOUT' },
    ],
  },
  capacitor: {
    cellName: 'CAPACITOR',
    refPrefix: 'C',
    bounds: [-10, -10, 10, 10],
    graphicsSExpr: `(figure SYMBOL (path (pointList (pt -3 -10) (pt -3 10))) (path (pointList (pt 3 -10) (pt 3 10))))`,
    pins: [
      { portId: '+', name: '1', x: -20, y: 0, bodyX: -10, bodyY: 0, direction: 'INOUT' },
      { portId: '-', name: '2', x: 20, y: 0, bodyX: 10, bodyY: 0, direction: 'INOUT' },
    ],
  },
  inductor: {
    cellName: 'INDUCTOR',
    refPrefix: 'L',
    bounds: [-10, -10, 10, 10],
    graphicsSExpr: `(figure SYMBOL (rectangle (pt -10 -6) (pt 10 6)))`,
    pins: [
      { portId: '1', name: '1', x: -20, y: 0, bodyX: -10, bodyY: 0, direction: 'INOUT' },
      { portId: '2', name: '2', x: 20, y: 0, bodyX: 10, bodyY: 0, direction: 'INOUT' },
    ],
  },
  diode: {
    cellName: 'DIODE',
    refPrefix: 'D',
    bounds: [-10, -10, 10, 10],
    graphicsSExpr: `(figure SYMBOL (path (pointList (pt -8 -8) (pt -8 8) (pt 8 0) (pt -8 -8))) (path (pointList (pt 8 -8) (pt 8 8))))`,
    pins: [
      { portId: 'A', name: 'A', x: -20, y: 0, bodyX: -10, bodyY: 0, direction: 'INOUT' },
      { portId: 'K', name: 'K', x: 20, y: 0, bodyX: 10, bodyY: 0, direction: 'INOUT' },
    ],
  },
  led_indicator: {
    cellName: 'LED',
    refPrefix: 'D',
    bounds: [-10, -10, 10, 10],
    graphicsSExpr: `(figure SYMBOL (path (pointList (pt -8 -8) (pt -8 8) (pt 8 0) (pt -8 -8))) (path (pointList (pt 8 -8) (pt 8 8))))`,
    pins: [
      { portId: 'A', name: 'A', x: -20, y: 0, bodyX: -10, bodyY: 0, direction: 'INOUT' },
      { portId: 'K', name: 'K', x: 20, y: 0, bodyX: 10, bodyY: 0, direction: 'INOUT' },
    ],
  },
  switch_push: {
    cellName: 'SW_PUSH_NO',
    refPrefix: 'S',
    bounds: [-10, -10, 10, 10],
    graphicsSExpr: `(figure SYMBOL (path (pointList (pt -10 0) (pt 10 8))))`,
    pins: [
      { portId: '1', name: '1', x: -20, y: 0, bodyX: -10, bodyY: 0, direction: 'INOUT' },
      { portId: '2', name: '2', x: 20, y: 0, bodyX: 10, bodyY: 0, direction: 'INOUT' },
    ],
  },
  switch_push_nc: {
    cellName: 'SW_PUSH_NC',
    refPrefix: 'S',
    bounds: [-10, -10, 10, 10],
    graphicsSExpr: `(figure SYMBOL (path (pointList (pt -10 0) (pt 10 0))))`,
    pins: [
      { portId: '1', name: '1', x: -20, y: 0, bodyX: -10, bodyY: 0, direction: 'INOUT' },
      { portId: '2', name: '2', x: 20, y: 0, bodyX: 10, bodyY: 0, direction: 'INOUT' },
    ],
  },
  switch_toggle: {
    cellName: 'SW_SPST',
    refPrefix: 'S',
    bounds: [-10, -10, 10, 10],
    graphicsSExpr: `(figure SYMBOL (path (pointList (pt -10 0) (pt 10 8))))`,
    pins: [
      { portId: '1', name: '1', x: -20, y: 0, bodyX: -10, bodyY: 0, direction: 'INOUT' },
      { portId: '2', name: '2', x: 20, y: 0, bodyX: 10, bodyY: 0, direction: 'INOUT' },
    ],
  },
  limit_switch_no: {
    cellName: 'LIMIT_SW_NO',
    refPrefix: 'SQ',
    bounds: [-10, -10, 10, 10],
    graphicsSExpr: `(figure SYMBOL (path (pointList (pt -10 0) (pt 10 8))))`,
    pins: [
      { portId: '1', name: '1', x: -20, y: 0, bodyX: -10, bodyY: 0, direction: 'INOUT' },
      { portId: '2', name: '2', x: 20, y: 0, bodyX: 10, bodyY: 0, direction: 'INOUT' },
    ],
  },
  solenoid: {
    cellName: 'SOLENOID_COIL',
    refPrefix: 'Y',
    bounds: [-10, -10, 10, 10],
    graphicsSExpr: `(figure SYMBOL (rectangle (pt -10 -10) (pt 10 10)) (path (pointList (pt -10 -10) (pt 10 10))))`,
    pins: [
      { portId: 'A', name: 'A1', x: 0, y: 20, bodyX: 0, bodyY: 10, direction: 'INOUT' },
      { portId: 'K', name: 'A2', x: 0, y: -20, bodyX: 0, bodyY: -10, direction: 'INOUT' },
    ],
  },
  relay: {
    cellName: 'RELAY_COIL',
    refPrefix: 'K',
    bounds: [-10, -10, 10, 10],
    graphicsSExpr: `(figure SYMBOL (rectangle (pt -10 -10) (pt 10 10)))`,
    pins: [
      { portId: 'A1', name: 'A1', x: 0, y: 20, bodyX: 0, bodyY: 10, direction: 'INOUT' },
      { portId: 'A2', name: 'A2', x: 0, y: -20, bodyX: 0, bodyY: -10, direction: 'INOUT' },
    ],
  },
  relay_contact_no: {
    cellName: 'RELAY_NO',
    refPrefix: 'K',
    bounds: [-10, -10, 10, 10],
    graphicsSExpr: `(figure SYMBOL (path (pointList (pt -10 0) (pt 10 8))))`,
    pins: [
      { portId: '1', name: '13', x: -20, y: 0, bodyX: -10, bodyY: 0, direction: 'INOUT' },
      { portId: '2', name: '14', x: 20, y: 0, bodyX: 10, bodyY: 0, direction: 'INOUT' },
    ],
  },
  lamp: {
    cellName: 'IND_LAMP',
    refPrefix: 'H',
    bounds: [-10, -10, 10, 10],
    graphicsSExpr: `(figure SYMBOL (rectangle (pt -10 -10) (pt 10 10)) (path (pointList (pt -10 -10) (pt 10 10))) (path (pointList (pt -10 10) (pt 10 -10))))`,
    pins: [
      { portId: 'A', name: 'X1', x: -20, y: 0, bodyX: -10, bodyY: 0, direction: 'INOUT' },
      { portId: 'K', name: 'X2', x: 20, y: 0, bodyX: 10, bodyY: 0, direction: 'INOUT' },
    ],
  },
  npn_transistor: {
    cellName: 'NPN_BJT',
    refPrefix: 'Q',
    bounds: [-10, -10, 10, 10],
    graphicsSExpr: `(figure SYMBOL (rectangle (pt -10 -10) (pt 10 10)))`,
    pins: [
      { portId: 'B', name: 'B', x: -20, y: 0, bodyX: -10, bodyY: 0, direction: 'INPUT' },
      { portId: 'C', name: 'C', x: 10, y: 20, bodyX: 10, bodyY: 10, direction: 'INOUT' },
      { portId: 'E', name: 'E', x: 10, y: -20, bodyX: 10, bodyY: -10, direction: 'INOUT' },
    ],
  },
  nmos_fet: {
    cellName: 'NMOS_FET',
    refPrefix: 'Q',
    bounds: [-10, -10, 10, 10],
    graphicsSExpr: `(figure SYMBOL (rectangle (pt -10 -10) (pt 10 10)))`,
    pins: [
      { portId: 'G', name: 'G', x: -20, y: 0, bodyX: -10, bodyY: 0, direction: 'INPUT' },
      { portId: 'D', name: 'D', x: 10, y: 20, bodyX: 10, bodyY: 10, direction: 'INOUT' },
      { portId: 'S', name: 'S', x: 10, y: -20, bodyX: 10, bodyY: -10, direction: 'INOUT' },
    ],
  },
  plc_8i8o: buildPlcEdifSymbol(8),
  plc_16i16o: buildPlcEdifSymbol(16),
};

/** Procedurally creates a 100-mil-aligned EDIF cell for any remaining electrical catalog part */
export function resolveEdifSymbolDef(compType: string): EdifSymbolDef {
  if (EDIF_SYMBOLS[compType]) return EDIF_SYMBOLS[compType];
  const cat = SYMBOL_MAP[compType];
  const rawPorts = cat?.ports ?? [
    { side: 'left', label: '1' },
    { side: 'right', label: '2' },
  ];

  const leftPorts = rawPorts.filter((p) => p.side === 'left' || p.side === 'top');
  const rightPorts = rawPorts.filter((p) => p.side === 'right' || p.side === 'bottom');
  const maxSide = Math.max(1, leftPorts.length, rightPorts.length);
  const halfH = snapEdif10(Math.max(10, ((maxSide + 1) * 10) / 2));
  const halfW = 20;

  const pins: EdifPinDef[] = [];
  leftPorts.forEach((p, idx) => {
    const y = snapEdif10(halfH - (idx + 1) * 10);
    pins.push({
      portId: p.label,
      name: p.label,
      x: -halfW - 10,
      y,
      bodyX: -halfW,
      bodyY: y,
      direction: 'INOUT',
    });
  });
  rightPorts.forEach((p, idx) => {
    const y = snapEdif10(halfH - (idx + 1) * 10);
    pins.push({
      portId: p.label,
      name: p.label,
      x: halfW + 10,
      y,
      bodyX: halfW,
      bodyY: y,
      direction: 'INOUT',
    });
  });

  const safeCell = toEdifName(compType.toUpperCase()).id;
  return {
    cellName: safeCell,
    refPrefix: 'U',
    bounds: [-halfW, -halfH, halfW, halfH],
    graphicsSExpr: `(figure SYMBOL (rectangle (pt ${-halfW} ${-halfH}) (pt ${halfW} ${halfH})))`,
    pins,
  };
}

function serializeEdifPartCell(def: EdifSymbolDef): string {
  const portDecls = def.pins
    .map((p) => {
      const pn = toEdifName(p.name);
      return `          (port ${pn.decl} (direction ${p.direction}))`;
    })
    .join('\n');

  const portImpls = def.pins
    .map((p) => {
      const pn = toEdifName(p.name);
      return (
        `          (portImplementation ${pn.id}\n` +
        `            (connectLocation (figure PIN (dot (pt ${p.x} ${p.y}))))\n` +
        `            (figure PIN (path (pointList (pt ${p.x} ${p.y}) (pt ${p.bodyX} ${p.bodyY}))))\n` +
        `          )`
      );
    })
    .join('\n');

  const [x1, y1, x2, y2] = def.bounds;

  return `    (cell ${def.cellName}
      (cellType GENERIC)
      (view Normal
        (viewType GRAPHIC)
        (interface
${portDecls}
          (designator "${escStr(def.refPrefix)}?")
          (symbol
            (boundingBox (rectangle (pt ${x1} ${y1}) (pt ${x2} ${y2})))
            ${def.graphicsSExpr}
${portImpls}
          )
        )
      )
    )`;
}

/**
 * Generates an OrCAD v9.2/v17.2 compatible EDIF 2.0.0 schematic (`.edf`) ready for
 * Proteus `File -> Import ECAD files` (passing Parse, Import, and Netlist Verification).
 */
export function exportCircuitToEdif(
  circuit: CircuitData,
  options: EdifExportOptions = {}
): EdifExportResult {
  const pxPer100Mil = options.pxPer100Mil ?? 20;
  const graph = extractUnifiedEcadGraph(circuit);
  const now = new Date();
  const designName = toEdifName(graph.title || 'RoboSim_Design');

  // Convert 2D canvas coordinates (Y-DOWN) -> EDIF schematic coordinates (Y-UP, 10-unit grid)
  const canvasToEdif = (x: number, y: number) => ({
    x: snapEdif10((x / pxPer100Mil) * EDIF_GRID + 120),
    y: snapEdif10(EDIF_PAGE_H - 120 - (y / pxPer100Mil) * EDIF_GRID),
  });

  const usedCells = new Map<string, EdifSymbolDef>();
  const compLookup = new Map<
    string,
    {
      instId: string;
      type: string;
      pinMap: Map<string, { edifPortId: string; world: { x: number; y: number } }>;
    }
  >();

  const instanceBlocks: string[] = [];
  const refCounters = new Map<string, number>();

  for (const comp of graph.electricalComponents) {
    const def = resolveEdifSymbolDef(comp.type);
    usedCells.set(def.cellName, def);

    const explicitTag = String(comp.properties?.tag ?? '').trim();
    const nextNum = (refCounters.get(def.refPrefix) ?? 0) + 1;
    refCounters.set(def.refPrefix, nextNum);
    const refLabel =
      explicitTag && /^[A-Za-z0-9_]+$/.test(explicitTag)
        ? explicitTag
        : `${def.refPrefix}${nextNum}`;

    const instName = toEdifName(refLabel);
    const val = getComponentElectricalValue(comp);
    const origin = canvasToEdif(comp.x, comp.y);
    const orient = rotationToEdifOrientation(comp.rotation);

    const pinMap = new Map<string, { edifPortId: string; world: { x: number; y: number } }>();
    for (const pin of def.pins) {
      const pn = toEdifName(pin.name);
      pinMap.set(pin.portId, {
        edifPortId: pn.id,
        world: getEdifPinWorldPos(origin.x, origin.y, orient, pin),
      });
    }
    if ((comp.type === 'rail_24v' || comp.type === 'rail_0v') && def.pins[0]) {
      const firstInfo = pinMap.get(def.pins[0].portId);
      if (firstInfo) {
        for (const lbl of ['T1', 'T2', 'T3', 'T4', 'out', 'in']) {
          pinMap.set(lbl, firstInfo);
        }
      }
    }

    compLookup.set(comp.id, { instId: instName.id, type: comp.type, pinMap });

    instanceBlocks.push(
      `          (instance ${instName.decl}\n` +
        `            (viewRef Normal (cellRef ${def.cellName} (libraryRef PARTS_LIB)))\n` +
        `            (transform (orientation ${orient}) (origin (pt ${origin.x} ${origin.y})))\n` +
        `            (designator "${escStr(refLabel)}")\n` +
        `            (property Value (string "${escStr(val)}"))\n` +
        `          )`
    );
  }

  // Emit disjoint multi-pin EDIF nets merged via Union-Find
  const compMap = new Map<string, CircuitComponent>(
    graph.electricalComponents.map((c) => [c.id, c])
  );
  const netBlocks: string[] = [];

  for (const net of graph.nets) {
    const portRefs: string[] = [];
    const seenPortRefs = new Set<string>();

    for (const ep of net.endpoints) {
      const info = compLookup.get(ep.compId);
      const pinInfo = info?.pinMap.get(ep.portLabel);
      if (!info || !pinInfo) continue;
      const dedupKey = `${info.instId}:${pinInfo.edifPortId}`;
      if (seenPortRefs.has(dedupKey)) continue;
      seenPortRefs.add(dedupKey);
      portRefs.push(`              (portRef ${pinInfo.edifPortId} (instanceRef ${info.instId}))`);
    }

    if (portRefs.length < 2) continue;

    const wireFigures: string[] = [];
    for (const conn of net.connections) {
      const fromComp = compMap.get(conn.from_component);
      const toComp = compMap.get(conn.to_component);
      if (!fromComp || !toComp) continue;
      const fromLbl = normalizeComponentPortLabel(fromComp, conn.from_port);
      const toLbl = normalizeComponentPortLabel(toComp, conn.to_port);

      const start = compLookup.get(fromComp.id)?.pinMap.get(fromLbl)?.world;
      const end = compLookup.get(toComp.id)?.pinMap.get(toLbl)?.world;
      if (!start || !end) continue;

      const pts: Array<{ x: number; y: number }> = [start];
      if (conn.waypoints?.length) {
        for (const wp of conn.waypoints) pts.push(canvasToEdif(wp.x, wp.y));
      } else if (start.x !== end.x && start.y !== end.y) {
        pts.push({ x: end.x, y: start.y }); // Orthogonal L-bend
      }
      pts.push(end);

      const ptList = pts.map((p) => `(pt ${p.x} ${p.y})`).join(' ');
      wireFigures.push(`            (figure WIRE (path (pointList ${ptList})))`);
    }

    const netName = toEdifName(net.name);
    netBlocks.push(
      `          (net ${netName.decl}\n` +
        `            (joined\n` +
        `${portRefs.join('\n')}\n` +
        `            )\n` +
        `${wireFigures.join('\n')}\n` +
        `          )`
    );
  }

  const techBlock = `    (technology
      (numberDefinition
        (scale distance 1 (e 254 -6) (unit DISTANCE))
      )
      (figureGroup PIN (color 100 0 0) (pathWidth 1))
      (figureGroup WIRE (color 0 100 0) (pathWidth 1))
      (figureGroup SYMBOL (color 0 0 100) (pathWidth 1))
      (figureGroup TEXT (color 100 100 100) (textHeight 10))
    )`;

  const partCells = Array.from(usedCells.values()).map(serializeEdifPartCell).join('\n');

  const content = `(edif ${designName.decl}
  (edifVersion 2 0 0)
  (edifLevel 0)
  (keywordMap (keywordLevel 0))
  (status
    (written
      (timeStamp ${now.getUTCFullYear()} ${now.getUTCMonth() + 1} ${now.getUTCDate()} ${now.getUTCHours()} ${now.getUTCMinutes()} ${now.getUTCSeconds()})
      (program "RoboSim FluidSim Studio" (version "1.0"))
    )
  )
  (library PARTS_LIB
    (edifLevel 0)
${techBlock}
${partCells}
  )
  (library DESIGN_LIB
    (edifLevel 0)
${techBlock}
    (cell ${designName.id}
      (cellType GENERIC)
      (view SCHEMATIC1
        (viewType SCHEMATIC)
        (interface)
        (contents
          (page PAGE1
            (pageSize (rectangle (pt 0 0) (pt ${EDIF_PAGE_W} ${EDIF_PAGE_H})))
${instanceBlocks.join('\n')}
${netBlocks.join('\n')}
          )
        )
      )
    )
  )
  (design ${designName.id}
    (cellRef ${designName.id} (libraryRef DESIGN_LIB))
  )
)
`;

  const safeFile = graph.title.replace(/[^A-Za-z0-9_-]/g, '_') || 'RoboSim_Proteus';
  return {
    content,
    filename: `${safeFile}.edf`,
    instanceCount: instanceBlocks.length,
    netCount: netBlocks.length,
    filteredFluidCount: graph.filteredFluidCount,
  };
}

const EDIF_CELL_TO_ROBOSIM: Record<string, string> = {
  PWR_24V: 'rail_24v',
  PWR_GND: 'ground',
  DC_SOURCE: 'dc_supply',
  BATTERY: 'battery',
  RESISTOR: 'resistor',
  CAPACITOR: 'capacitor',
  INDUCTOR: 'inductor',
  DIODE: 'diode',
  LED: 'led_indicator',
  SW_PUSH_NO: 'switch_push',
  SW_PUSH_NC: 'switch_push_nc',
  SW_SPST: 'switch_toggle',
  LIMIT_SW_NO: 'limit_switch_no',
  SOLENOID_COIL: 'solenoid',
  RELAY_COIL: 'relay',
  RELAY_NO: 'relay_contact_no',
  IND_LAMP: 'lamp',
  NPN_BJT: 'npn_transistor',
  NMOS_FET: 'nmos_fet',
  PLC_8I8O: 'plc_8i8o',
  PLC_16I16O: 'plc_16i16o',
};

function extractEdifIdentifier(node: SExprNode | undefined): string {
  if (typeof node === 'string') return node;
  if (Array.isArray(node) && node[0] === 'rename' && typeof node[1] === 'string') {
    return node[1];
  }
  return 'UNNAMED';
}

function extractEdifDisplayName(node: SExprNode | undefined): string {
  if (typeof node === 'string') return node;
  if (Array.isArray(node) && node[0] === 'rename') {
    return typeof node[2] === 'string' ? node[2] : typeof node[1] === 'string' ? node[1] : 'UNNAMED';
  }
  return 'UNNAMED';
}

/**
 * Parses an OrCAD / Proteus EDIF 2.0.0 `.edf` schematic back into a RoboSim electrical circuit.
 */
export function importEdifToCircuit(edifText: string, pxPer100Mil = 20): EdifImportResult {
  const warnings: string[] = [];
  const roots = parseSExpr(edifText);
  const edifRoot = roots.find((r): r is SExprNode[] => Array.isArray(r) && r[0] === 'edif');
  if (!edifRoot) {
    throw new Error('Invalid EDIF 2.0 file: missing top-level (edif ...) S-expression.');
  }

  const title = extractEdifDisplayName(edifRoot[1]) || 'Imported EDIF Schematic';
  const libraries = findAllSExprChildren(edifRoot, 'library');

  const specs: ImportedNetComponentSpec[] = [];
  const instIdToSpec = new Map<string, ImportedNetComponentSpec>();
  const instIdToPortLookup = new Map<string, Map<string, string>>(); // edifPortId -> RoboSim portLabel

  // Walk libraries -> cells -> views -> contents -> pages to collect instances & nets
  const netNodes: SExprNode[][] = [];

  for (const lib of libraries) {
    for (const cell of findAllSExprChildren(lib, 'cell')) {
      for (const view of findAllSExprChildren(cell, 'view')) {
        const contents = findSExprChild(view, 'contents');
        if (!contents) continue;
        const pages = findAllSExprChildren(contents, 'page');
        const containers = pages.length > 0 ? pages : [contents];

        for (const container of containers) {
          for (const inst of findAllSExprChildren(container, 'instance')) {
            const instId = extractEdifIdentifier(inst[1]);
            const instDisplay = extractEdifDisplayName(inst[1]);
            const viewRef = findSExprChild(inst, 'viewRef');
            const cellRef = viewRef ? findSExprChild(viewRef, 'cellRef') : undefined;
            const cellName = cellRef ? extractEdifIdentifier(cellRef[1]) : 'RESISTOR';

            const compType = EDIF_CELL_TO_ROBOSIM[cellName.toUpperCase()] ?? 'resistor';
            const def = resolveEdifSymbolDef(compType);

            const transform = findSExprChild(inst, 'transform');
            const origin = transform ? findSExprChild(transform, 'origin') : undefined;
            const pt = origin ? findSExprChild(origin, 'pt') : undefined;
            const edifX = pt ? Number(pt[1]) : undefined;
            const edifY = pt ? Number(pt[2]) : undefined;

            const orientNode = transform ? findSExprChild(transform, 'orientation') : undefined;
            const orientStr = orientNode && typeof orientNode[1] === 'string' ? orientNode[1] : 'R0';
            const rotation =
              orientStr === 'R90' ? 90 : orientStr === 'R180' ? 180 : orientStr === 'R270' ? 270 : 0;

            const designatorNode = findSExprChild(inst, 'designator');
            const ref =
              designatorNode && typeof designatorNode[1] === 'string'
                ? designatorNode[1]
                : instDisplay;

            const spec: ImportedNetComponentSpec = {
              id: `edif_${specs.length + 1}`,
              ref,
              type: compType,
              properties: { edifCell: cellName },
              pinNets: [],
              x:
                edifX !== undefined && Number.isFinite(edifX)
                  ? Math.round((((edifX - 120) / EDIF_GRID) * pxPer100Mil) / 20) * 20
                  : undefined,
              y:
                edifY !== undefined && Number.isFinite(edifY)
                  ? Math.round((((EDIF_PAGE_H - 120 - edifY) / EDIF_GRID) * pxPer100Mil) / 20) * 20
                  : undefined,
              rotation,
            };

            const portLookup = new Map<string, string>();
            for (const pin of def.pins) {
              portLookup.set(toEdifName(pin.name).id.toUpperCase(), pin.portId);
              portLookup.set(pin.portId.toUpperCase(), pin.portId);
            }
            instIdToPortLookup.set(instId, portLookup);
            instIdToSpec.set(instId, spec);
            specs.push(spec);
          }

          for (const net of findAllSExprChildren(container, 'net')) {
            netNodes.push(net);
          }
        }
      }
    }
  }

  for (const net of netNodes) {
    const netName = extractEdifDisplayName(net[1]);
    const joined = findSExprChild(net, 'joined');
    if (!joined) continue;

    for (const pref of findAllSExprChildren(joined, 'portRef')) {
      const edifPortId = extractEdifIdentifier(pref[1]);
      const instRefNode = findSExprChild(pref, 'instanceRef');
      if (!instRefNode) continue;
      const instId = extractEdifIdentifier(instRefNode[1]);
      const spec = instIdToSpec.get(instId);
      const lookup = instIdToPortLookup.get(instId);
      if (!spec || !lookup) continue;
      const portLabel = lookup.get(edifPortId.toUpperCase()) ?? edifPortId;
      spec.pinNets.push({ portLabel, netName });
    }
  }

  if (specs.length === 0) {
    warnings.push('No schematic instances were found inside the EDIF 2.0 file.');
  }

  const circuit = autoLayoutImportedElectricalCircuit(title, specs);

  return {
    circuit,
    componentCount: circuit.components.length,
    connectionCount: circuit.connections.length,
    warnings,
  };
}
