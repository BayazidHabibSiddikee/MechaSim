import { CircuitComponent, CircuitConnection } from '../types/circuit';
import { SYMBOL_MAP } from '../symbols/catalog';

export type PcbCopperLayer = 'F.Cu' | 'B.Cu';
export type PcbPackageStyle =
  | 'DIP-8'
  | 'DIP-28'
  | 'SOIC-8'
  | 'TO-220'
  | 'AXIAL-0.4'
  | 'SMD-0805'
  | 'HDR-16'
  | 'HDR-4'
  | 'TERM-2'
  | 'TERM-4'
  | 'RELAY-5P';

export interface PcbPad {
  id: string;
  pinNumber: number;
  portLabel: string;
  netName: string | null;
  xMm: number; // absolute board coordinate in mm
  yMm: number; // absolute board coordinate in mm
  shape: 'circle' | 'rect' | 'oval';
  widthMm: number;
  heightMm: number;
  drillMm: number; // 0 for SMD pad, >0 for plated through-hole
  copperLayers?: PcbCopperLayer[];
}

export interface PcbFootprint {
  compId: string;
  designator: string;
  compName: string;
  compType: string;
  packageStyle: PcbPackageStyle;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  rotationDeg: number;
  pads: PcbPad[];
}

export interface PcbTraceSegment {
  id: string;
  netName: string;
  layer: PcbCopperLayer;
  widthMm: number;
  points: Array<{ xMm: number; yMm: number }>;
}

export interface PcbManualRoute {
  id: string;
  fromPadId: string;
  toPadId: string;
  layer: PcbCopperLayer;
  waypoints?: Array<{ xMm: number; yMm: number }>;
}

export interface PcbVia {
  id: string;
  netName: string;
  xMm: number;
  yMm: number;
  outerDiaMm: number;
  drillDiaMm: number;
}

export interface PcbMountingHole {
  id: string;
  xMm: number;
  yMm: number;
  drillDiaMm: number;
  annularDiaMm: number;
}

export interface PcbDrcViolation {
  id: string;
  severity: 'error' | 'warning';
  ruleCode:
    | 'CLEARANCE'
    | 'COPPER_CLEARANCE'
    | 'BOARD_CLEARANCE'
    | 'EDGE_DIST'
    | 'UNROUTED_NET'
    | 'DRILL_OVERLAP'
    | 'EMPTY_DESIGN';
  message: string;
  xMm: number;
  yMm: number;
}

export interface PcbDrcReport {
  passed: boolean;
  errorCount: number;
  warningCount: number;
  routedNetCount: number;
  totalNetCount: number;
  routedCompletionPct: number;
  totalTraceLengthMm: number;
  viaCount: number;
  violations: PcbDrcViolation[];
}

export interface PcbBoardConfig {
  boardName: string;
  widthMm: number;
  heightMm: number;
  gridPitchMm: number;
  signalTraceWidthMm: number;
  powerTraceWidthMm: number;
  clearanceMinMm: number;
  viaOuterMm: number;
  viaDrillMm: number;
  preferSmdPassives: boolean;
  routingAngleMode: '45deg' | 'orthogonal';
  excludeFluidComponents?: boolean;
}

export interface PcbLayoutResult {
  config: PcbBoardConfig;
  footprints: PcbFootprint[];
  nets: Array<{
    netName: string;
    isPowerOrGround: boolean;
    padIds: string[];
  }>;
  traces: PcbTraceSegment[];
  vias: PcbVia[];
  mountingHoles: PcbMountingHole[];
  drc: PcbDrcReport;
  filteredFluidCount?: number;
  unmappedConnections?: string[];
  unroutedRoutes?: string[];
}

export interface GerberFileArtifact {
  filename: string;
  layerLabel: string;
  format: 'RS-274X' | 'Excellon' | 'CSV';
  content: string;
  sizeBytes: number;
}

export function isFluidOnlyComponent(comp: CircuitComponent): boolean {
  const sym = SYMBOL_MAP[comp.type];
  if (sym) {
    return sym.domain === 'hydraulic' || sym.domain === 'pneumatic';
  }
  const t = comp.type.toLowerCase();
  return (
    t.startsWith('pneu_') ||
    t.startsWith('hyd_') ||
    t.includes('cylinder') ||
    t.includes('valve') ||
    t.includes('pump') ||
    t === 'tank' ||
    t === 'reservoir' ||
    t === 'compressor' ||
    t === 'accumulator' ||
    t === 'silencer' ||
    t === 'muffler' ||
    t === 'manifold' ||
    t === 'pressure_gauge' ||
    t === 'flow_meter'
  );
}

export function createDefaultPcbBoardConfig(boardName = 'MechaSim_Mechatronics_PCB'): PcbBoardConfig {
  return {
    boardName,
    widthMm: 120,
    heightMm: 85,
    gridPitchMm: 2.54,
    signalTraceWidthMm: 0.35,
    powerTraceWidthMm: 0.65,
    clearanceMinMm: 0.2,
    viaOuterMm: 0.9,
    viaDrillMm: 0.45,
    preferSmdPassives: false,
    routingAngleMode: '45deg',
    excludeFluidComponents: false,
  };
}

function padExistsOnLayer(pad: PcbPad, layer: PcbCopperLayer): boolean {
  return pad.copperLayers
    ? pad.copperLayers.includes(layer)
    : pad.drillMm > 0 || layer === 'F.Cu';
}

interface RouteQueueItem {
  node: number;
  estimate: number;
}

class RouteQueue {
  private readonly items: RouteQueueItem[] = [];

  get size(): number {
    return this.items.length;
  }

  push(item: RouteQueueItem): void {
    let index = this.items.length;
    this.items.push(item);
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (this.items[parent].estimate <= item.estimate) break;
      this.items[index] = this.items[parent];
      index = parent;
    }
    this.items[index] = item;
  }

  pop(): RouteQueueItem | undefined {
    if (this.items.length === 0) return undefined;
    const result = this.items[0];
    const tail = this.items.pop()!;
    if (this.items.length > 0) {
      let index = 0;
      while (true) {
        const left = index * 2 + 1;
        if (left >= this.items.length) break;
        const right = left + 1;
        const child = right < this.items.length && this.items[right].estimate < this.items[left].estimate ? right : left;
        if (this.items[child].estimate >= tail.estimate) break;
        this.items[index] = this.items[child];
        index = child;
      }
      this.items[index] = tail;
    }
    return result;
  }
}

interface PcbRouteSearchInput {
  start: { xMm: number; yMm: number };
  end: { xMm: number; yMm: number };
  config: PcbBoardConfig;
  layer: PcbCopperLayer;
  netName: string;
  widthMm: number;
  blockedPads: PcbPad[];
  traces: PcbTraceSegment[];
  vias: PcbVia[];
  mountingHoles: PcbMountingHole[];
}

/** Grid A* route that keeps trace-width and clearance envelopes away from existing copper and pads. */
function routePcbPath(input: PcbRouteSearchInput): Array<{ xMm: number; yMm: number }> | null {
  const { config, start, end, widthMm } = input;
  const endpointClearsBoardEdge = (point: { xMm: number; yMm: number }) => {
    const endpoint = point as { xMm: number; yMm: number; widthMm?: number; heightMm?: number };
    const halfWidth = (endpoint.widthMm ?? widthMm) / 2;
    const halfHeight = (endpoint.heightMm ?? widthMm) / 2;
    return endpoint.xMm - halfWidth >= config.clearanceMinMm &&
      endpoint.yMm - halfHeight >= config.clearanceMinMm &&
      endpoint.xMm + halfWidth <= config.widthMm - config.clearanceMinMm &&
      endpoint.yMm + halfHeight <= config.heightMm - config.clearanceMinMm;
  };
  // Grid indices are clamped for array safety; they must not turn an off-board
  // pad into a routable endpoint at the nearest board edge.
  if (!endpointClearsBoardEdge(start) || !endpointClearsBoardEdge(end)) return null;
  const step = Math.max(0.5, Math.min(0.635, config.gridPitchMm / 4));
  const columns = Math.floor(config.widthMm / step) + 1;
  const rows = Math.floor(config.heightMm / step) + 1;
  const count = columns * rows;
  const blocked = new Uint8Array(count);
  const halfCellDiagonal = Math.SQRT2 * step / 2;
  const routeRadius = widthMm / 2;
  const baseMargin = config.clearanceMinMm + routeRadius + halfCellDiagonal;
  const nodeId = (column: number, row: number) => row * columns + column;
  const pointAt = (node: number) => ({
    xMm: (node % columns) * step,
    yMm: Math.floor(node / columns) * step,
  });
  const rasterize = (
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
    contains: (x: number, y: number) => boolean
  ) => {
    const firstColumn = Math.max(0, Math.floor(minX / step));
    const lastColumn = Math.min(columns - 1, Math.ceil(maxX / step));
    const firstRow = Math.max(0, Math.floor(minY / step));
    const lastRow = Math.min(rows - 1, Math.ceil(maxY / step));
    for (let row = firstRow; row <= lastRow; row += 1) {
      for (let column = firstColumn; column <= lastColumn; column += 1) {
        const x = column * step;
        const y = row * step;
        if (contains(x, y)) blocked[nodeId(column, row)] = 1;
      }
    }
  };
  const pointSegmentDistance = (
    x: number,
    y: number,
    a: { xMm: number; yMm: number },
    b: { xMm: number; yMm: number }
  ) => {
    const dx = b.xMm - a.xMm;
    const dy = b.yMm - a.yMm;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared < 1e-12) return Math.hypot(x - a.xMm, y - a.yMm);
    const t = Math.max(0, Math.min(1, ((x - a.xMm) * dx + (y - a.yMm) * dy) / lengthSquared));
    return Math.hypot(x - (a.xMm + t * dx), y - (a.yMm + t * dy));
  };

  // Keep trace centerlines inside the actual copper-to-edge envelope.
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const x = column * step;
      const y = row * step;
      if (
        x < baseMargin || y < baseMargin ||
        x > config.widthMm - baseMargin || y > config.heightMm - baseMargin
      ) blocked[nodeId(column, row)] = 1;
    }
  }

  for (const pad of input.blockedPads) {
    const margin = config.clearanceMinMm + routeRadius + halfCellDiagonal;
    const halfWidth = pad.widthMm / 2 + margin;
    const halfHeight = pad.heightMm / 2 + margin;
    rasterize(
      pad.xMm - halfWidth,
      pad.yMm - halfHeight,
      pad.xMm + halfWidth,
      pad.yMm + halfHeight,
      (x, y) => Math.abs(x - pad.xMm) <= halfWidth && Math.abs(y - pad.yMm) <= halfHeight
    );
  }
  for (const trace of input.traces) {
    if (trace.layer !== input.layer || trace.netName === input.netName) continue;
    const margin = config.clearanceMinMm + routeRadius + trace.widthMm / 2 + halfCellDiagonal;
    for (let index = 0; index < trace.points.length - 1; index += 1) {
      const a = trace.points[index];
      const b = trace.points[index + 1];
      rasterize(
        Math.min(a.xMm, b.xMm) - margin,
        Math.min(a.yMm, b.yMm) - margin,
        Math.max(a.xMm, b.xMm) + margin,
        Math.max(a.yMm, b.yMm) + margin,
        (x, y) => pointSegmentDistance(x, y, a, b) <= margin
      );
    }
  }
  for (const via of input.vias) {
    if (via.netName === input.netName) continue;
    const margin = via.outerDiaMm / 2 + baseMargin;
    rasterize(
      via.xMm - margin,
      via.yMm - margin,
      via.xMm + margin,
      via.yMm + margin,
      (x, y) => Math.hypot(x - via.xMm, y - via.yMm) <= margin
    );
  }
  for (const hole of input.mountingHoles) {
    const margin = hole.drillDiaMm / 2 + baseMargin;
    rasterize(
      hole.xMm - margin,
      hole.yMm - margin,
      hole.xMm + margin,
      hole.yMm + margin,
      (x, y) => Math.hypot(x - hole.xMm, y - hole.yMm) <= margin
    );
  }

  const startColumn = Math.max(0, Math.min(columns - 1, Math.round(start.xMm / step)));
  const startRow = Math.max(0, Math.min(rows - 1, Math.round(start.yMm / step)));
  const endColumn = Math.max(0, Math.min(columns - 1, Math.round(end.xMm / step)));
  const endRow = Math.max(0, Math.min(rows - 1, Math.round(end.yMm / step)));
  const startNode = nodeId(startColumn, startRow);
  const endNode = nodeId(endColumn, endRow);
  if (startNode === endNode) return [start, end];
  if (blocked[startNode] || blocked[endNode]) return null;

  const distances = new Float64Array(count);
  distances.fill(Infinity);
  distances[startNode] = 0;
  const parents = new Int32Array(count);
  parents.fill(-1);
  const closed = new Uint8Array(count);
  const queue = new RouteQueue();
  const goalX = endColumn * step;
  const goalY = endRow * step;
  const heuristic = (column: number, row: number) => {
    const dx = Math.abs(goalX - column * step) / step;
    const dy = Math.abs(goalY - row * step) / step;
    return config.routingAngleMode === '45deg'
      ? Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy)
      : dx + dy;
  };
  queue.push({ node: startNode, estimate: heuristic(startColumn, startRow) });
  const moves: Array<[number, number, number]> = config.routingAngleMode === '45deg'
    ? [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]]
    : [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1]];
  while (queue.size > 0) {
    const current = queue.pop()!;
    if (closed[current.node]) continue;
    if (current.node === endNode) break;
    closed[current.node] = 1;
    const column = current.node % columns;
    const row = Math.floor(current.node / columns);
    for (const [dx, dy, cost] of moves) {
      const nextColumn = column + dx;
      const nextRow = row + dy;
      if (nextColumn < 0 || nextRow < 0 || nextColumn >= columns || nextRow >= rows) continue;
      const next = nodeId(nextColumn, nextRow);
      if (blocked[next] || closed[next]) continue;
      if (dx && dy && (blocked[nodeId(column + dx, row)] || blocked[nodeId(column, row + dy)])) continue;
      const score = distances[current.node] + cost;
      if (score >= distances[next]) continue;
      distances[next] = score;
      parents[next] = current.node;
      queue.push({ node: next, estimate: score + heuristic(nextColumn, nextRow) });
    }
  }
  if (parents[endNode] < 0) return null;

  const reversed: number[] = [];
  for (let node = endNode; node >= 0; node = parents[node]) {
    reversed.push(node);
    if (node === startNode) break;
  }
  reversed.reverse();
  const compressed: Array<{ xMm: number; yMm: number }> = [];
  for (let index = 0; index < reversed.length; index += 1) {
    const point = pointAt(reversed[index]);
    const previous = index > 0 ? pointAt(reversed[index - 1]) : null;
    const next = index + 1 < reversed.length ? pointAt(reversed[index + 1]) : null;
    if (previous && next) {
      const before = [Math.sign(point.xMm - previous.xMm), Math.sign(point.yMm - previous.yMm)];
      const after = [Math.sign(next.xMm - point.xMm), Math.sign(next.yMm - point.yMm)];
      if (before[0] === after[0] && before[1] === after[1]) continue;
    }
    compressed.push({ xMm: Number(point.xMm.toFixed(3)), yMm: Number(point.yMm.toFixed(3)) });
  }
  return [start, ...compressed, end].filter((point, index, points) =>
    index === 0 || Math.hypot(point.xMm - points[index - 1].xMm, point.yMm - points[index - 1].yMm) > 0.02
  );
}

function getCatalogPorts(compType: string): string[] {
  const sym = SYMBOL_MAP[compType];
  if (!sym || !sym.ports || sym.ports.length === 0) return [];
  return sym.ports.map((p) => p.label);
}

function classifyPackageForComponent(
  comp: CircuitComponent,
  preferSmdPassives: boolean
): {
  style: PcbPackageStyle;
  prefix: string;
  bodyW: number;
  bodyH: number;
  pinDefs: Array<{ portLabel: string; dx: number; dy: number; drill: number; w: number; h: number; shape: 'circle' | 'rect' | 'oval' }>;
} {
  const t = comp.type;
  const catalogPorts = getCatalogPorts(t);

  if (
    t === 'mcu_arduino' ||
    t === 'arduino_uno' ||
    t === 'arduino_nano' ||
    t === 'arduino_mega' ||
    t === 'esp32_devkit' ||
    t === 'esp32_s3' ||
    t === 'esp8266_nodemcu' ||
    t === 'stm32_nucleo' ||
    t === 'stm32_bluepill' ||
    t === 'rpi_pico' ||
    t === 'rp2040_pico' ||
    t === 'plc_8i8o' ||
    t === 'plc_controller'
  ) {
    const fallbackPorts = [
      '5V', '3V3', 'VCC', 'GND', 'D2', 'D3', 'D4', 'D7', 'D8', 'D9', 'D12', 'D13', 'A0', 'A1',
      'GPIO2', 'GPIO4', 'GPIO12', 'GPIO18', 'GPIO21', 'GPIO22', 'SDA', 'SCL',
    ];
    const ports = catalogPorts.length >= 4 ? catalogPorts : fallbackPorts;
    const half = Math.ceil(ports.length / 2);
    const pinDefs = ports.map((lbl, idx) => {
      const col = idx < half ? -7.62 : 7.62;
      const row = ((idx % half) - (half - 1) / 2) * 2.54;
      return {
        portLabel: lbl,
        dx: col,
        dy: Number(row.toFixed(2)),
        drill: 0.9,
        w: 1.6,
        h: 1.6,
        shape: (idx === 0 ? 'rect' : 'circle') as 'rect' | 'circle',
      };
    });
    return {
      style: 'DIP-28',
      prefix: 'U',
      bodyW: 20.0,
      bodyH: Math.max(18.0, Number((half * 2.54 + 3.2).toFixed(1))),
      pinDefs,
    };
  }

  if (t === 'lcd_1602') {
    const ports = (
      catalogPorts.length >= 4
        ? catalogPorts
        : ['VSS', 'VDD', 'RS', 'EN', 'D4', 'D5', 'D6', 'D7', 'IN', 'GND']
    ).slice(0, 8);
    const pinDefs = ports.map((lbl, idx) => ({
      portLabel: lbl,
      dx: Number(((idx - (ports.length - 1) / 2) * 2.54).toFixed(2)),
      dy: -4.0,
      drill: 0.9,
      w: 1.6,
      h: 1.6,
      shape: (idx === 0 ? 'rect' : 'circle') as 'rect' | 'circle',
    }));
    return {
      style: 'HDR-16',
      prefix: 'DS',
      bodyW: 23.0,
      bodyH: 12.0,
      pinDefs,
    };
  }

  if (t === 'oled_display' || t === 'oled_ssd1306') {
    const ports = (catalogPorts.length >= 2 ? catalogPorts : ['VCC', 'GND', 'SCL', 'SDA']).slice(0, 6);
    const pinDefs = ports.map((lbl, idx) => ({
      portLabel: lbl,
      dx: Number(((idx - (ports.length - 1) / 2) * 2.54).toFixed(2)),
      dy: -3.5,
      drill: 0.9,
      w: 1.6,
      h: 1.6,
      shape: (idx === 0 ? 'rect' : 'circle') as 'rect' | 'circle',
    }));
    return {
      style: 'HDR-4',
      prefix: 'DS',
      bodyW: 14.0,
      bodyH: 10.5,
      pinDefs,
    };
  }

  if (
    t === 'op_amp' ||
    t === 'opamp_lm358' ||
    t === 'opamp_741' ||
    t === 'comparator_lm393' ||
    t === 'timer_555' ||
    t === 'ne555_timer' ||
    t === 'optocoupler' ||
    t === 'h_bridge_l298n' ||
    t === 'shift_register_595' ||
    t === 'adc_12bit' ||
    t === 'dac_12bit' ||
    t.startsWith('logic_') ||
    t.startsWith('gate_') ||
    t.endsWith('_gate') ||
    t === 'sr_latch' ||
    t === 'd_flipflop' ||
    t === 'counter'
  ) {
    const basePorts =
      catalogPorts.length >= 2 ? catalogPorts.slice(0, 8) : ['IN+', 'IN-', 'VCC', 'GND', 'OUT', 'A', 'B', 'Y'];
    const ports = [...basePorts];
    while (ports.length < 8) ports.push(`NC${ports.length + 1}`);
    const pinDefs = ports.map((lbl, idx) => {
      const col = idx < 4 ? -3.81 : 3.81;
      const row = ((idx % 4) - 1.5) * 2.54;
      return {
        portLabel: lbl,
        dx: col,
        dy: row,
        drill: preferSmdPassives ? 0 : 0.8,
        w: 1.5,
        h: 1.4,
        shape: (idx === 0 ? 'rect' : 'oval') as 'rect' | 'oval',
      };
    });
    return {
      style: preferSmdPassives ? 'SOIC-8' : 'DIP-8',
      prefix: 'U',
      bodyW: 10.2,
      bodyH: 11.4,
      pinDefs,
    };
  }

  if (t === 'rail_24v' || t === 'rail_0v') {
    const ports = (catalogPorts.length >= 4 ? catalogPorts.slice(0, 4) : ['T1', 'T2', 'T3', 'T4']);
    return {
      style: 'TERM-4',
      prefix: 'J',
      bodyW: 23.0,
      bodyH: 8.0,
      pinDefs: ports.map((portLabel, index) => ({
        portLabel,
        dx: Number(((index - (ports.length - 1) / 2) * 5.08).toFixed(2)),
        dy: 0,
        drill: 1.1,
        w: 2.0,
        h: 2.0,
        shape: (index === 0 ? 'rect' : 'circle') as 'rect' | 'circle',
      })),
    };
  }

  if (
    t === 'npn_transistor' ||
    t === 'pnp_transistor' ||
    t === 'bjt_npn' ||
    t === 'bjt_pnp' ||
    t === 'nmos_transistor' ||
    t === 'pmos_transistor' ||
    t === 'nmos_fet' ||
    t === 'pmos_fet' ||
    t === 'igbt' ||
    t === 'thyristor' ||
    t === 'scr_thyristor' ||
    t === 'triac' ||
    t === 'voltage_regulator' ||
    t === 'ldo_regulator'
  ) {
    const fallbackPorts =
      t === 'nmos_transistor' || t === 'pmos_transistor' || t === 'nmos_fet' || t === 'pmos_fet'
        ? ['G', 'D', 'S']
        : t === 'voltage_regulator' || t === 'ldo_regulator'
          ? ['IN', 'GND', 'OUT']
          : ['B', 'C', 'E'];
    const ports = (catalogPorts.length >= 3 ? catalogPorts.slice(0, 3) : fallbackPorts);
    const pinDefs = ports.map((lbl, idx) => ({
      portLabel: lbl,
      dx: (idx - 1) * 2.54,
      dy: 2.0,
      drill: 0.95,
      w: 1.7,
      h: 1.7,
      shape: (idx === 0 ? 'rect' : 'circle') as 'rect' | 'circle',
    }));
    return {
      style: 'TO-220',
      prefix: t === 'voltage_regulator' || t === 'ldo_regulator' ? 'U' : 'Q',
      bodyW: 10.5,
      bodyH: 8.5,
      pinDefs,
    };
  }

  if (t === 'relay' || t === 'relay_spdt' || t === 'relay_dpdt' || t === 'contactor') {
    const fallbackPorts = ['A1', 'A2', 'COM', 'NO', 'NC'];
    const ports = catalogPorts.length >= 4 ? catalogPorts.slice(0, 5) : fallbackPorts;
    while (ports.length < 5) ports.push(fallbackPorts[ports.length] ?? `P${ports.length + 1}`);
    const pinDefs = [
      { portLabel: ports[0], dx: -5.08, dy: -2.54, drill: 1.0, w: 1.8, h: 1.8, shape: 'rect' as const },
      { portLabel: ports[1], dx: -5.08, dy: 2.54, drill: 1.0, w: 1.8, h: 1.8, shape: 'circle' as const },
      { portLabel: ports[2], dx: 0, dy: 0, drill: 1.0, w: 1.8, h: 1.8, shape: 'circle' as const },
      { portLabel: ports[3], dx: 5.08, dy: -2.54, drill: 1.0, w: 1.8, h: 1.8, shape: 'circle' as const },
      { portLabel: ports[4], dx: 5.08, dy: 2.54, drill: 1.0, w: 1.8, h: 1.8, shape: 'circle' as const },
    ];
    return {
      style: 'RELAY-5P',
      prefix: 'K',
      bodyW: 15.0,
      bodyH: 11.0,
      pinDefs,
    };
  }

  if (
    t === 'resistor' ||
    t === 'potentiometer' ||
    t === 'thermistor' ||
    t === 'ldr' ||
    t === 'capacitor' ||
    t === 'cap_electrolytic' ||
    t === 'inductor' ||
    t === 'diode' ||
    t === 'zener_diode' ||
    t === 'schottky_diode' ||
    t === 'ideal_diode' ||
    t === 'photodiode' ||
    t === 'led_indicator' ||
    t === 'fuse'
  ) {
    const prefix =
      t === 'resistor' || t === 'potentiometer' || t === 'thermistor' || t === 'ldr'
        ? 'R'
        : t === 'capacitor' || t === 'cap_electrolytic'
          ? 'C'
          : t === 'inductor'
            ? 'L'
            : t === 'fuse'
              ? 'F'
              : 'D';
    const fallbackPorts =
      t === 'diode' ||
      t === 'zener_diode' ||
      t === 'schottky_diode' ||
      t === 'ideal_diode' ||
      t === 'photodiode' ||
      t === 'led_indicator'
        ? ['A', 'K']
        : ['p1', 'p2'];
    const ports = catalogPorts.length >= 2 ? catalogPorts.slice(0, 2) : fallbackPorts;
    if (preferSmdPassives) {
      return {
        style: 'SMD-0805',
        prefix,
        bodyW: 5.2,
        bodyH: 3.4,
        pinDefs: [
          { portLabel: ports[0], dx: -1.6, dy: 0, drill: 0, w: 1.4, h: 1.6, shape: 'rect' },
          { portLabel: ports[1], dx: 1.6, dy: 0, drill: 0, w: 1.4, h: 1.6, shape: 'rect' },
        ],
      };
    }
    return {
      style: 'AXIAL-0.4',
      prefix,
      bodyW: 11.5,
      bodyH: 4.5,
      pinDefs: [
        { portLabel: ports[0], dx: -3.81, dy: 0, drill: 0.8, w: 1.6, h: 1.6, shape: 'rect' },
        { portLabel: ports[1], dx: 3.81, dy: 0, drill: 0.8, w: 1.6, h: 1.6, shape: 'circle' },
      ],
    };
  }

  // Default 2-pin industrial terminal block for power supplies, sensors, solenoids, switches, actuators
  const prefix =
    t === 'dc_supply' || t === 'battery' || t === 'ac_source' || t === 'rail_24v' || t === 'rail_0v'
      ? 'J'
      : t === 'buzzer' || t === 'speaker'
        ? 'LS'
        : t === 'solenoid' || t === 'relay_coil'
          ? 'Y'
          : 'X';
  const fallbackPorts =
    t === 'dc_supply' || t === 'battery' ? ['+', '-'] : t === 'ground' ? ['G', 'GND'] : ['p1', 'p2'];
  const ports =
    catalogPorts.length >= 2
      ? catalogPorts.slice(0, 2)
      : catalogPorts.length === 1
        ? [catalogPorts[0], 'GND']
        : fallbackPorts;
  return {
    style: 'TERM-2',
    prefix,
    bodyW: 10.0,
    bodyH: 7.2,
    pinDefs: [
      { portLabel: ports[0], dx: -2.54, dy: 0, drill: 1.1, w: 2.0, h: 2.0, shape: 'rect' },
      { portLabel: ports[1], dx: 2.54, dy: 0, drill: 1.1, w: 2.0, h: 2.0, shape: 'circle' },
    ],
  };
}

/**
 * Builds a complete Ultiboard 2-layer PCB layout, netlist, auto-routed copper traces,
 * plated vias, and DRC verification report from a schematic circuit.
 */
export function buildPcbLayoutFromCircuit(
  components: CircuitComponent[],
  connections: CircuitConnection[],
  rawConfig: Partial<PcbBoardConfig> = {}
): PcbLayoutResult {
  const config: PcbBoardConfig = {
    ...createDefaultPcbBoardConfig(),
    ...rawConfig,
  };

  const fluidComponentsCount = components.filter(isFluidOnlyComponent).length;
  const candidateComponents = config.excludeFluidComponents
    ? components.filter((c) => !isFluidOnlyComponent(c))
    : components;
  const filteredFluidCount = config.excludeFluidComponents ? fluidComponentsCount : 0;

  // Never substitute a fictional circuit into a user design. An empty or
  // filtered source stays empty and is flagged by DRC below.
  const effectiveComponents = candidateComponents;

  const marginMm = 14;
  const cellGapMm = 3;
  const prefixCounts: Record<string, number> = {};
  const placementInputs = effectiveComponents.map((comp) => {
    const pkg = classifyPackageForComponent(comp, config.preferSmdPassives);
    prefixCounts[pkg.prefix] = (prefixCounts[pkg.prefix] ?? 0) + 1;
    const designator = `${pkg.prefix}${prefixCounts[pkg.prefix]}`;
    const envelopeX = Math.max(
      pkg.bodyW / 2 + 0.25,
      ...pkg.pinDefs.map((pad) => Math.abs(pad.dx) + pad.w / 2 + config.clearanceMinMm)
    );
    const envelopeY = Math.max(
      pkg.bodyH / 2 + 0.25,
      ...pkg.pinDefs.map((pad) => Math.abs(pad.dy) + pad.h / 2 + config.clearanceMinMm)
    );
    return { comp, pkg, designator, envelopeX, envelopeY };
  });
  // Select columns from actual package and pad envelopes. The component-count
  // square-root heuristic can put tall MCUs in too many rows and push pads off
  // the board even when a single wider row would fit safely.
  const maxColumns = Math.max(1, Math.min(6, placementInputs.length));
  const usableWidth = Math.max(1, config.widthMm - marginMm * 2);
  const usableHeight = Math.max(1, config.heightMm - marginMm * 2);
  const arrangements = Array.from({ length: maxColumns }, (_, index) => index + 1).map((cols) => {
    const rows = Math.max(1, Math.ceil(placementInputs.length / cols));
    const columnWidths = Array.from({ length: cols }, (_, col) => Math.max(
      0,
      ...placementInputs.filter((_, itemIndex) => itemIndex % cols === col).map((item) => item.envelopeX * 2)
    ));
    const rowHeights = Array.from({ length: rows }, (_, row) => Math.max(
      0,
      ...placementInputs.slice(row * cols, (row + 1) * cols).map((item) => item.envelopeY * 2)
    ));
    const gridWidth = columnWidths.reduce((sum, width) => sum + width, 0) + cellGapMm * Math.max(0, cols - 1);
    const gridHeight = rowHeights.reduce((sum, height) => sum + height, 0) + cellGapMm * Math.max(0, rows - 1);
    const overflow = Math.max(0, gridWidth - usableWidth) * config.heightMm +
      Math.max(0, gridHeight - usableHeight) * config.widthMm;
    const aspectPenalty = Math.abs(Math.log(
      Math.max(1, gridWidth) / Math.max(1, gridHeight) / (usableWidth / usableHeight)
    ));
    return { cols, rows, columnWidths, rowHeights, gridWidth, gridHeight, score: overflow * 100 + aspectPenalty };
  });
  const { cols, rows, columnWidths, rowHeights, gridWidth, gridHeight } = arrangements.reduce((best, item) =>
    item.score < best.score ? item : best
  );
  const gridStartX = Math.max(marginMm, (config.widthMm - gridWidth) / 2);
  const gridStartY = Math.max(marginMm, (config.heightMm - gridHeight) / 2);
  const columnCenters = columnWidths.map((width, col) => {
    const before = columnWidths.slice(0, col).reduce((sum, item) => sum + item, 0) + col * cellGapMm;
    return gridStartX + before + width / 2;
  });
  const rowCenters = rowHeights.map((height, row) => {
    const before = rowHeights.slice(0, row).reduce((sum, item) => sum + item, 0) + row * cellGapMm;
    return gridStartY + before + height / 2;
  });

  const footprints: PcbFootprint[] = placementInputs.map(({ comp, pkg, designator }, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    // Snap to the common 1.27 mm half-pitch grid without clamping distinct parts
    // onto the same point when the configured board is too small.
    const xMm = Number((Math.round(columnCenters[col] / 1.27) * 1.27).toFixed(2));
    const yMm = Number((Math.round(rowCenters[row] / 1.27) * 1.27).toFixed(2));

    const pads: PcbPad[] = pkg.pinDefs.map((pd, pIdx) => ({
      id: `${comp.id}:pad_${pIdx + 1}`,
      pinNumber: pIdx + 1,
      portLabel: pd.portLabel,
      netName: null,
      xMm: Number((xMm + pd.dx).toFixed(2)),
      yMm: Number((yMm + pd.dy).toFixed(2)),
      shape: pd.shape,
      widthMm: pd.w,
      heightMm: pd.h,
      drillMm: pd.drill,
      copperLayers: pd.drill > 0 ? ['F.Cu', 'B.Cu'] : ['F.Cu'],
    }));

    return {
      compId: comp.id,
      designator,
      compName: comp.name || designator,
      compType: comp.type,
      packageStyle: pkg.style,
      xMm,
      yMm,
      widthMm: pkg.bodyW,
      heightMm: pkg.bodyH,
      rotationDeg: 0,
      pads,
    };
  });

  // Map component ports to pads and group into electrical nets
  const fpByCompId = new Map(footprints.map((fp) => [fp.compId, fp]));
  const padById = new Map<string, PcbPad>();
  for (const fp of footprints) {
    for (const pad of fp.pads) {
      padById.set(pad.id, pad);
    }
  }

  const PORT_ALIAS_GROUPS: string[][] = [
    ['1', 'p1', '+', 'pos', 'a', 'a1', 'in', 't1', 'l'],
    ['2', 'p2', '-', 'neg', 'k', 'a2', 'out', 'n'],
    ['g', 'gnd', '0v', 'vss'],
    ['vcc', '5v', '3v3', 'vdd', '+24v', '24v'],
  ];

  const resolvePadForPort = (compId: string, portLabel: string): PcbPad | null => {
    const fp = fpByCompId.get(compId);
    if (!fp || fp.pads.length === 0) return null;
    const target = portLabel.trim().toLowerCase();
    const exact = fp.pads.find((p) => p.portLabel.trim().toLowerCase() === target);
    if (exact) return exact;
    const aliasGroup = PORT_ALIAS_GROUPS.find((grp) => grp.includes(target));
    if (aliasGroup) {
      const aliased = fp.pads.find((p) => aliasGroup.includes(p.portLabel.trim().toLowerCase()));
      if (aliased) return aliased;
    }
    return null;
  };

  // Disjoint-set union for connected pads
  const parent = new Map<string, string>();
  const findRoot = (id: string): string => {
    const p = parent.get(id) ?? id;
    if (p === id) return id;
    const r = findRoot(p);
    parent.set(id, r);
    return r;
  };
  const unionPads = (a: string, b: string) => {
    const ra = findRoot(a);
    const rb = findRoot(b);
    if (ra !== rb) parent.set(rb, ra);
  };

  // The multi-terminal rail symbols represent one shared bus. Their generated
  // four-position connector pads therefore belong to the same electrical net.
  for (const footprint of footprints) {
    if (footprint.compType !== 'rail_24v' && footprint.compType !== 'rail_0v') continue;
    const [firstPad, ...otherPads] = footprint.pads;
    if (!firstPad) continue;
    parent.set(firstPad.id, firstPad.id);
    otherPads.forEach((pad) => {
      parent.set(pad.id, pad.id);
      unionPads(firstPad.id, pad.id);
    });
  }

  const validConnections = connections.filter(
    (conn) => fpByCompId.has(conn.from_component) && fpByCompId.has(conn.to_component)
  );
  const validConnectionIds = new Set(validConnections.map((connection) => connection.id));
  const unmappedConnections = connections
    .filter((connection) => !validConnectionIds.has(connection.id))
    .map((connection) => connection.id);

  if (validConnections.length > 0) {
    validConnections.forEach((conn) => {
      const pA = resolvePadForPort(conn.from_component, conn.from_port);
      const pB = resolvePadForPort(conn.to_component, conn.to_port);
      if (pA && pB && pA.id !== pB.id) {
        parent.set(pA.id, findRoot(pA.id));
        parent.set(pB.id, findRoot(pB.id));
        unionPads(pA.id, pB.id);
      } else {
        unmappedConnections.push(conn.id);
      }
    });
  }

  const netGroups = new Map<string, string[]>();
  for (const padId of parent.keys()) {
    const root = findRoot(padId);
    const list = netGroups.get(root) ?? [];
    list.push(padId);
    netGroups.set(root, list);
  }

  const nets: PcbLayoutResult['nets'] = [];
  let netCounter = 1;
  for (const padIds of netGroups.values()) {
    if (padIds.length < 2) continue;
    const sampleLabels = padIds
      .map((id) => padById.get(id)?.portLabel.toUpperCase() ?? '')
      .join(' ');
    const isGnd =
      sampleLabels.includes('GND') || sampleLabels.includes('VSS') || sampleLabels.includes('0V');
    const isPwr =
      sampleLabels.includes('VCC') ||
      sampleLabels.includes('5V') ||
      sampleLabels.includes('3V3') ||
      sampleLabels.includes('24V') ||
      sampleLabels.includes('VDD');
    const netName = isGnd
      ? `GND_${netCounter}`
      : isPwr
        ? `VCC_${netCounter}`
        : `NET_${String(netCounter).padStart(3, '0')}`;
    netCounter += 1;

    for (const pid of padIds) {
      const pad = padById.get(pid);
      if (pad) pad.netName = netName;
    }

    nets.push({
      netName,
      isPowerOrGround: isGnd || isPwr,
      padIds,
    });
  }

  // Auto-route 2-layer copper traces (F.Cu & B.Cu) with 45° chamfer or Manhattan knees + plated vias
  const traces: PcbTraceSegment[] = [];
  const vias: PcbVia[] = [];
  let traceCounter = 1;
  const unroutedRoutes: string[] = [];

  nets.forEach((net) => {
    const traceW = net.isPowerOrGround
      ? config.powerTraceWidthMm
      : config.signalTraceWidthMm;

    for (let i = 0; i < net.padIds.length - 1; i++) {
      const pStart = padById.get(net.padIds[i]);
      const pEnd = padById.get(net.padIds[i + 1]);
      if (!pStart || !pEnd) continue;

      const blockedPads = footprints
        .flatMap((footprint) => footprint.pads)
        .filter((pad) => pad.id !== pStart.id && pad.id !== pEnd.id && pad.netName !== net.netName);
      const canUseBottom = [pStart, pEnd].every((pad) =>
        pad.copperLayers ? pad.copperLayers.includes('B.Cu') : pad.drillMm > 0
      );
      const layerChoices: PcbCopperLayer[] = canUseBottom ? ['F.Cu', 'B.Cu'] : ['F.Cu'];
      let routed: { layer: PcbCopperLayer; points: Array<{ xMm: number; yMm: number }> } | null = null;
      for (const layer of layerChoices) {
        const layerPads = blockedPads.filter((pad) => padExistsOnLayer(pad, layer));
        const points = routePcbPath({
          start: pStart,
          end: pEnd,
          config,
          layer,
          netName: net.netName,
          widthMm: traceW,
          blockedPads: layerPads,
          traces,
          vias,
          mountingHoles: [
            { id: 'mh_1', xMm: 5, yMm: 5, drillDiaMm: 3.2, annularDiaMm: 6 },
            { id: 'mh_2', xMm: config.widthMm - 5, yMm: 5, drillDiaMm: 3.2, annularDiaMm: 6 },
            { id: 'mh_3', xMm: 5, yMm: config.heightMm - 5, drillDiaMm: 3.2, annularDiaMm: 6 },
            { id: 'mh_4', xMm: config.widthMm - 5, yMm: config.heightMm - 5, drillDiaMm: 3.2, annularDiaMm: 6 },
          ],
        });
        if (points) {
          routed = { layer, points };
          break;
        }
      }
      if (!routed) {
        unroutedRoutes.push(`${net.netName}:${pStart.id}->${pEnd.id}`);
        continue;
      }
      traces.push({
        id: `trk_${traceCounter++}`,
        netName: net.netName,
        layer: routed.layer,
        widthMm: traceW,
        points: routed.points,
      });
    }
  });

  // 4 M3 corner mounting holes
  const holeInset = 5.0;
  const mountingHoles: PcbMountingHole[] = [
    { id: 'mh_1', xMm: holeInset, yMm: holeInset, drillDiaMm: 3.2, annularDiaMm: 6.0 },
    { id: 'mh_2', xMm: config.widthMm - holeInset, yMm: holeInset, drillDiaMm: 3.2, annularDiaMm: 6.0 },
    { id: 'mh_3', xMm: holeInset, yMm: config.heightMm - holeInset, drillDiaMm: 3.2, annularDiaMm: 6.0 },
    {
      id: 'mh_4',
      xMm: config.widthMm - holeInset,
      yMm: config.heightMm - holeInset,
      drillDiaMm: 3.2,
      annularDiaMm: 6.0,
    },
  ];

  const drc = runPcbDrc({
    config,
    footprints,
    nets,
    traces,
    vias,
    mountingHoles,
    unmappedConnections,
    unroutedRoutes,
  });

  return {
    config,
    footprints,
    nets,
    traces,
    vias,
    mountingHoles,
    drc,
    filteredFluidCount,
    unmappedConnections,
    unroutedRoutes,
  };
}

/** Rebuilds obstacle-aware copper from edited pad positions and reruns geometric DRC. */
export function reroutePcbLayoutAfterPlacement(
  layout: PcbLayoutResult,
  footprints: PcbFootprint[]
): PcbLayoutResult {
  const padById = new Map(footprints.flatMap((footprint) => footprint.pads.map((pad) => [pad.id, pad] as const)));
  const allPads = footprints.flatMap((footprint) => footprint.pads);
  const traces: PcbTraceSegment[] = [];
  const vias: PcbVia[] = [];
  const unroutedRoutes: string[] = [];
  let traceCounter = 1;

  for (const net of layout.nets) {
    const widthMm = net.isPowerOrGround
      ? layout.config.powerTraceWidthMm
      : layout.config.signalTraceWidthMm;
    for (let index = 0; index < net.padIds.length - 1; index += 1) {
      const start = padById.get(net.padIds[index]);
      const end = padById.get(net.padIds[index + 1]);
      if (!start || !end) continue;
      const blockedPads = allPads.filter(
        (pad) => pad.id !== start.id && pad.id !== end.id && pad.netName !== net.netName
      );
      const canUseBottom = [start, end].every((pad) =>
        pad.copperLayers ? pad.copperLayers.includes('B.Cu') : pad.drillMm > 0
      );
      const layers: PcbCopperLayer[] = canUseBottom ? ['F.Cu', 'B.Cu'] : ['F.Cu'];
      let routed: { layer: PcbCopperLayer; points: Array<{ xMm: number; yMm: number }> } | null = null;
      for (const layer of layers) {
        const layerPads = blockedPads.filter((pad) => padExistsOnLayer(pad, layer));
        const points = routePcbPath({
          start,
          end,
          config: layout.config,
          layer,
          netName: net.netName,
          widthMm,
          blockedPads: layerPads,
          traces,
          vias,
          mountingHoles: layout.mountingHoles,
        });
        if (points) {
          routed = { layer, points };
          break;
        }
      }
      if (!routed) {
        unroutedRoutes.push(`${net.netName}:${start.id}->${end.id}`);
        continue;
      }
      traces.push({
        id: `trk_${traceCounter++}`,
        netName: net.netName,
        layer: routed.layer,
        widthMm,
        points: routed.points,
      });
    }
  }

  const drc = runPcbDrc({
    config: layout.config,
    footprints,
    nets: layout.nets,
    traces,
    vias,
    mountingHoles: layout.mountingHoles,
    unmappedConnections: layout.unmappedConnections,
    unroutedRoutes,
  });
  return { ...layout, footprints, traces, vias, drc, unroutedRoutes };
}

/** Rebuilds explicitly routed same-net pad connections after automatic routing. */
export function applyManualPcbRoutes(layout: PcbLayoutResult, routes: PcbManualRoute[]): PcbLayoutResult {
  if (!routes.length) return layout;
  const pads = new Map(layout.footprints.flatMap((footprint) => footprint.pads.map((pad) => [pad.id, pad] as const)));
  const traces = [...layout.traces];
  const unroutedRoutes = [...(layout.unroutedRoutes ?? [])];
  for (const route of routes) {
    if (!route.id || route.fromPadId === route.toPadId || !['F.Cu', 'B.Cu'].includes(route.layer)) continue;
    const start = pads.get(route.fromPadId);
    const end = pads.get(route.toPadId);
    if (!start || !end || !start.netName || start.netName !== end.netName) continue;
    if (!padExistsOnLayer(start, route.layer) || !padExistsOnLayer(end, route.layer)) continue;
    const net = layout.nets.find((item) => item.netName === start.netName &&
      item.padIds.includes(start.id) && item.padIds.includes(end.id));
    if (!net) continue;
    const pairId = `${net.netName}:${start.id}->${end.id}`;
    const reversePairId = `${net.netName}:${end.id}->${start.id}`;
    const isEndpoint = (point: { xMm: number; yMm: number }, pad: PcbPad) =>
      Math.hypot(point.xMm - pad.xMm, point.yMm - pad.yMm) <= 0.02;
    const replaced = traces.findIndex((trace) => trace.netName === net.netName &&
      ((isEndpoint(trace.points[0], start) && isEndpoint(trace.points[trace.points.length - 1], end)) ||
        (isEndpoint(trace.points[0], end) && isEndpoint(trace.points[trace.points.length - 1], start))));
    const otherTraces = traces.filter((_, index) => index !== replaced);
    const widthMm = net.isPowerOrGround ? layout.config.powerTraceWidthMm : layout.config.signalTraceWidthMm;
    const otherPads = layout.footprints.flatMap((footprint) => footprint.pads)
      .filter((pad) => pad.id !== start.id && pad.id !== end.id && pad.netName !== net.netName && padExistsOnLayer(pad, route.layer));
    const routeStops = [...(route.waypoints ?? []), end];
    if (routeStops.some((point) => !Number.isFinite(point.xMm) || !Number.isFinite(point.yMm) ||
      point.xMm < 0 || point.yMm < 0 || point.xMm > layout.config.widthMm || point.yMm > layout.config.heightMm)) continue;
    const points: Array<{ xMm: number; yMm: number }> = [];
    let legStart: { xMm: number; yMm: number } = start;
    let validPath = true;
    for (const legEnd of routeStops) {
      const leg = routePcbPath({
        start: legStart, end: legEnd, config: layout.config, layer: route.layer, netName: net.netName, widthMm,
        blockedPads: otherPads, traces: otherTraces, vias: layout.vias, mountingHoles: layout.mountingHoles,
      });
      if (!leg) {
        validPath = false;
        break;
      }
      points.push(...(points.length ? leg.slice(1) : leg));
      legStart = legEnd;
    }
    if (!validPath) continue;
    if (replaced >= 0) traces.splice(replaced, 1);
    const manualTraceId = `manual_${route.id.replace(/[^A-Za-z0-9_-]/g, '_')}`;
    if (traces.some((trace) => trace.id === manualTraceId)) {
      const existingManual = traces.findIndex((trace) => trace.id === manualTraceId);
      if (existingManual >= 0) traces.splice(existingManual, 1);
    }
    traces.push({ id: manualTraceId, netName: net.netName, layer: route.layer, widthMm, points });
    const failedIndex = unroutedRoutes.findIndex((id) => id === pairId || id === reversePairId);
    if (failedIndex >= 0) unroutedRoutes.splice(failedIndex, 1);
  }
  const withoutDrc = { ...layout, traces, unroutedRoutes };
  const drc = runPcbDrc(withoutDrc);
  return { ...withoutDrc, drc };
}

function buildChamferedSegmentPoints(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  mode: '45deg' | 'orthogonal'
): Array<{ xMm: number; yMm: number }> {
  const dx = x2 - x1;
  const dy = y2 - y1;
  if (Math.abs(dx) < 0.1 || Math.abs(dy) < 0.1) {
    return [
      { xMm: Number(x1.toFixed(2)), yMm: Number(y1.toFixed(2)) },
      { xMm: Number(x2.toFixed(2)), yMm: Number(y2.toFixed(2)) },
    ];
  }

  if (mode === 'orthogonal') {
    return [
      { xMm: Number(x1.toFixed(2)), yMm: Number(y1.toFixed(2)) },
      { xMm: Number(x2.toFixed(2)), yMm: Number(y1.toFixed(2)) },
      { xMm: Number(x2.toFixed(2)), yMm: Number(y2.toFixed(2)) },
    ];
  }

  // 45-degree Ultiboard chamfered routing
  const diag = Math.min(Math.abs(dx), Math.abs(dy));
  const sx = dx >= 0 ? 1 : -1;
  const sy = dy >= 0 ? 1 : -1;

  if (Math.abs(dx) >= Math.abs(dy)) {
    const kneeX = x1 + sx * (Math.abs(dx) - diag);
    return [
      { xMm: Number(x1.toFixed(2)), yMm: Number(y1.toFixed(2)) },
      { xMm: Number(kneeX.toFixed(2)), yMm: Number(y1.toFixed(2)) },
      { xMm: Number(x2.toFixed(2)), yMm: Number(y2.toFixed(2)) },
    ];
  } else {
    const kneeY = y1 + sy * (Math.abs(dy) - diag);
    return [
      { xMm: Number(x1.toFixed(2)), yMm: Number(y1.toFixed(2)) },
      { xMm: Number(x1.toFixed(2)), yMm: Number(kneeY.toFixed(2)) },
      { xMm: Number(x2.toFixed(2)), yMm: Number(y2.toFixed(2)) },
    ];
  }
}

export function runPcbDrc(
  layout: Omit<PcbLayoutResult, 'drc'>
): PcbDrcReport {
  const violations: PcbDrcViolation[] = [];
  let totalTraceLengthMm = 0;

  if (layout.footprints.length === 0) {
    violations.push({
      id: 'drc_empty_design',
      severity: 'error',
      ruleCode: 'EMPTY_DESIGN',
      message: 'No PCB-capable components remain in the source schematic. Add electronic parts or disable fluid-symbol filtering before designing a board.',
      xMm: layout.config.widthMm / 2,
      yMm: layout.config.heightMm / 2,
    });
  } else if (layout.nets.length === 0) {
    violations.push({
      id: 'drc_no_connected_nets',
      severity: 'error',
      ruleCode: 'UNROUTED_NET',
      message: 'No connected schematic nets were found. Draw and verify wires in the source schematic before routing a PCB.',
      xMm: layout.config.widthMm / 2,
      yMm: layout.config.heightMm / 2,
    });
  }

  for (const connectionId of layout.unmappedConnections ?? []) {
    violations.push({
      id: `drc_unmapped_connection_${connectionId}`,
      severity: 'error',
      ruleCode: 'UNROUTED_NET',
      message: `Schematic connection ${connectionId} could not be matched to known footprint pads; verify the footprint pin mapping before export.`,
      xMm: layout.config.widthMm / 2,
      yMm: layout.config.heightMm / 2,
    });
  }

  for (const trk of layout.traces) {
    for (let i = 0; i < trk.points.length - 1; i++) {
      const a = trk.points[i];
      const b = trk.points[i + 1];
      totalTraceLengthMm += Math.hypot(b.xMm - a.xMm, b.yMm - a.yMm);
    }
  }

  const pointToSegmentDistance = (
    point: { xMm: number; yMm: number },
    a: { xMm: number; yMm: number },
    b: { xMm: number; yMm: number }
  ): number => {
    const dx = b.xMm - a.xMm;
    const dy = b.yMm - a.yMm;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared < 1e-12) return Math.hypot(point.xMm - a.xMm, point.yMm - a.yMm);
    const t = Math.max(
      0,
      Math.min(1, ((point.xMm - a.xMm) * dx + (point.yMm - a.yMm) * dy) / lengthSquared)
    );
    return Math.hypot(point.xMm - (a.xMm + t * dx), point.yMm - (a.yMm + t * dy));
  };
  const orient = (
    a: { xMm: number; yMm: number },
    b: { xMm: number; yMm: number },
    c: { xMm: number; yMm: number }
  ): number => (b.xMm - a.xMm) * (c.yMm - a.yMm) - (b.yMm - a.yMm) * (c.xMm - a.xMm);
  const segmentsIntersect = (
    a: { xMm: number; yMm: number },
    b: { xMm: number; yMm: number },
    c: { xMm: number; yMm: number },
    d: { xMm: number; yMm: number }
  ): boolean => {
    const o1 = orient(a, b, c);
    const o2 = orient(a, b, d);
    const o3 = orient(c, d, a);
    const o4 = orient(c, d, b);
    const eps = 1e-9;
    return (
      (o1 * o2 < -eps && o3 * o4 < -eps) ||
      pointToSegmentDistance(c, a, b) < eps ||
      pointToSegmentDistance(d, a, b) < eps ||
      pointToSegmentDistance(a, c, d) < eps ||
      pointToSegmentDistance(b, c, d) < eps
    );
  };
  const segmentDistance = (
    a: { xMm: number; yMm: number },
    b: { xMm: number; yMm: number },
    c: { xMm: number; yMm: number },
    d: { xMm: number; yMm: number }
  ): number =>
    segmentsIntersect(a, b, c, d)
      ? 0
      : Math.min(
          pointToSegmentDistance(a, c, d),
          pointToSegmentDistance(b, c, d),
          pointToSegmentDistance(c, a, b),
          pointToSegmentDistance(d, a, b)
        );
  const pointToPadDistance = (
    point: { xMm: number; yMm: number },
    pad: PcbPad
  ): number => {
    const halfW = Math.max(0, pad.widthMm) / 2;
    const halfH = Math.max(0, pad.heightMm) / 2;
    const dx = Math.max(0, Math.abs(point.xMm - pad.xMm) - halfW);
    const dy = Math.max(0, Math.abs(point.yMm - pad.yMm) - halfH);
    return Math.hypot(dx, dy);
  };
  const segmentToPadDistance = (
    a: { xMm: number; yMm: number },
    b: { xMm: number; yMm: number },
    pad: PcbPad
  ): number => {
    const left = pad.xMm - Math.max(0, pad.widthMm) / 2;
    const right = pad.xMm + Math.max(0, pad.widthMm) / 2;
    const top = pad.yMm - Math.max(0, pad.heightMm) / 2;
    const bottom = pad.yMm + Math.max(0, pad.heightMm) / 2;
    const inside = (p: { xMm: number; yMm: number }) =>
      p.xMm >= left && p.xMm <= right && p.yMm >= top && p.yMm <= bottom;
    if (inside(a) || inside(b)) return 0;
    const corners = [
      { xMm: left, yMm: top },
      { xMm: right, yMm: top },
      { xMm: right, yMm: bottom },
      { xMm: left, yMm: bottom },
    ];
    let distance = Math.min(pointToPadDistance(a, pad), pointToPadDistance(b, pad));
    for (let index = 0; index < corners.length; index += 1) {
      distance = Math.min(
        distance,
        segmentDistance(a, b, corners[index], corners[(index + 1) % corners.length])
      );
    }
    return distance;
  };

  // Trace presence alone is not evidence of a complete net. Build physical
  // copper connectivity from pad touches, same-layer track joins, and vias.
  const parent = new Map<string, string>();
  const find = (node: string): string => {
    const current = parent.get(node);
    if (current === undefined) {
      parent.set(node, node);
      return node;
    }
    if (current === node) return node;
    const root = find(current);
    parent.set(node, root);
    return root;
  };
  const union = (first: string, second: string): void => {
    const firstRoot = find(first);
    const secondRoot = find(second);
    if (firstRoot !== secondRoot) parent.set(secondRoot, firstRoot);
  };
  const padNode = (padId: string) => `pad:${padId}`;
  const traceNode = (traceIndex: number) => `trace:${traceIndex}`;
  const viaNode = (viaId: string) => `via:${viaId}`;
  const connectivityPads = layout.footprints.flatMap((footprint) => footprint.pads);
  const connectivityTracks = layout.traces.flatMap((trace, traceIndex) => trace.points.slice(0, -1).map((point, index) => ({
    trace,
    traceIndex,
    start: point,
    end: trace.points[index + 1],
  })));
  for (const track of connectivityTracks) find(traceNode(track.traceIndex));
  for (const via of layout.vias) find(viaNode(via.id));

  for (const track of connectivityTracks) {
    for (const pad of connectivityPads) {
      if (pad.netName !== track.trace.netName || !padExistsOnLayer(pad, track.trace.layer)) continue;
      if (segmentToPadDistance(track.start, track.end, pad) <= track.trace.widthMm / 2 + 0.01) {
        union(traceNode(track.traceIndex), padNode(pad.id));
      }
    }
    for (const via of layout.vias) {
      if (via.netName === track.trace.netName && pointToSegmentDistance(via, track.start, track.end) <=
          via.outerDiaMm / 2 + track.trace.widthMm / 2 + 0.01) {
        union(traceNode(track.traceIndex), viaNode(via.id));
      }
    }
  }
  for (let first = 0; first < connectivityTracks.length; first += 1) {
    const a = connectivityTracks[first];
    for (let second = first + 1; second < connectivityTracks.length; second += 1) {
      const b = connectivityTracks[second];
      if (a.traceIndex === b.traceIndex || a.trace.netName !== b.trace.netName || a.trace.layer !== b.trace.layer) continue;
      if (segmentDistance(a.start, a.end, b.start, b.end) <= (a.trace.widthMm + b.trace.widthMm) / 2 + 0.01) {
        union(traceNode(a.traceIndex), traceNode(b.traceIndex));
      }
    }
  }
  for (const via of layout.vias) {
    for (const pad of connectivityPads) {
      if (pad.netName === via.netName && (['F.Cu', 'B.Cu'] as const).some((layer) => padExistsOnLayer(pad, layer)) &&
          pointToPadDistance(via, pad) <= via.outerDiaMm / 2 + 0.01) {
        union(viaNode(via.id), padNode(pad.id));
      }
    }
  }
  for (let first = 0; first < layout.vias.length; first += 1) {
    const a = layout.vias[first];
    for (let second = first + 1; second < layout.vias.length; second += 1) {
      const b = layout.vias[second];
      if (a.netName === b.netName && Math.hypot(a.xMm - b.xMm, a.yMm - b.yMm) <=
          (a.outerDiaMm + b.outerDiaMm) / 2 + 0.01) {
        union(viaNode(a.id), viaNode(b.id));
      }
    }
  }

  const disconnectedNetNames = new Set<string>();
  for (const net of layout.nets) {
    const netPads = net.padIds.map((padId) => connectivityPads.find((pad) => pad.id === padId)).filter((pad): pad is PcbPad => Boolean(pad));
    if (net.padIds.length === 1 && netPads.length === 1) continue;
    const roots = new Set(netPads.map((pad) => find(padNode(pad.id))));
    net.padIds.forEach((padId, index) => {
      if (!connectivityPads.some((pad) => pad.id === padId)) roots.add(`missing:${net.netName}:${index}`);
    });
    if (net.padIds.length > 0 && roots.size === 1) continue;
    disconnectedNetNames.add(net.netName);
    const position = netPads.reduce((sum, pad) => ({ xMm: sum.xMm + pad.xMm / netPads.length, yMm: sum.yMm + pad.yMm / netPads.length }), { xMm: 0, yMm: 0 });
    violations.push({
      id: `drc_connectivity_${net.netName.replace(/[^A-Za-z0-9_-]/g, '_')}`,
      severity: 'error',
      ruleCode: 'UNROUTED_NET',
      message: `Net ${net.netName} has ${roots.size} separate copper groups; connect every pad through traces and vias before fabrication export.`,
      xMm: Number(position.xMm.toFixed(2)),
      yMm: Number(position.yMm.toFixed(2)),
    });
  }

  // Check copper pad-to-edge clearance using the pad's actual bounding dimensions.
  for (const fp of layout.footprints) {
    for (const pad of fp.pads) {
      if (
        pad.xMm - pad.widthMm / 2 < layout.config.clearanceMinMm ||
        pad.yMm - pad.heightMm / 2 < layout.config.clearanceMinMm ||
        pad.xMm + pad.widthMm / 2 > layout.config.widthMm - layout.config.clearanceMinMm ||
        pad.yMm + pad.heightMm / 2 > layout.config.heightMm - layout.config.clearanceMinMm
      ) {
        violations.push({
          id: `drc_edge_${pad.id}`,
          severity: 'error',
          ruleCode: 'EDGE_DIST',
          message: `Pad ${fp.designator}:${pad.portLabel} violates the configured copper-to-edge clearance of ${layout.config.clearanceMinMm.toFixed(2)} mm.`,
          xMm: pad.xMm,
          yMm: pad.yMm,
        });
      }
    }
  }

  for (const routeId of layout.unroutedRoutes ?? []) {
    violations.push({
      id: `drc_route_failed_${routeId.replace(/[^A-Za-z0-9_-]/g, '_')}`,
      severity: 'error',
      ruleCode: 'UNROUTED_NET',
      message: `The obstacle-aware router could not find a legal copper path for ${routeId}. Adjust placement, clearances, or board size and route again.`,
      xMm: layout.config.widthMm / 2,
      yMm: layout.config.heightMm / 2,
    });
  }

  // Check pad-to-pad copper clearance, including pads on the same footprint.
  const pads = layout.footprints.flatMap((fp) =>
    fp.pads.map((pad) => ({ footprint: fp, pad }))
  );
  for (let first = 0; first < pads.length; first += 1) {
    for (let second = first + 1; second < pads.length; second += 1) {
      const a = pads[first];
      const b = pads[second];
      if (a.pad.netName !== null && a.pad.netName === b.pad.netName) continue;
      if (!(['F.Cu', 'B.Cu'] as const).some((layer) => padExistsOnLayer(a.pad, layer) && padExistsOnLayer(b.pad, layer))) continue;
      const dx = Math.max(
        0,
        Math.abs(a.pad.xMm - b.pad.xMm) - (a.pad.widthMm + b.pad.widthMm) / 2
      );
      const dy = Math.max(
        0,
        Math.abs(a.pad.yMm - b.pad.yMm) - (a.pad.heightMm + b.pad.heightMm) / 2
      );
      const gap = Math.hypot(dx, dy);
      if (gap + 1e-6 >= layout.config.clearanceMinMm) continue;
      const marker = `${a.pad.id}_${b.pad.id}`;
      violations.push({
        id: `drc_pad_clearance_${marker}`,
        severity: 'error',
        ruleCode: 'COPPER_CLEARANCE',
        message: `Pads ${a.footprint.designator}:${a.pad.portLabel} and ${b.footprint.designator}:${b.pad.portLabel} are only ${gap.toFixed(3)} mm apart; ${layout.config.clearanceMinMm.toFixed(3)} mm is required.`,
        xMm: Number(((a.pad.xMm + b.pad.xMm) / 2).toFixed(2)),
        yMm: Number(((a.pad.yMm + b.pad.yMm) / 2).toFixed(2)),
      });
    }
  }

  // Detect unlike-net copper crossings and insufficient track-to-pad clearance.
  const copperTracks = layout.traces.flatMap((trace) =>
    trace.points.slice(0, -1).map((point, index) => ({
      trace,
      a: point,
      b: trace.points[index + 1],
      segmentIndex: index,
    }))
  );
  for (let first = 0; first < copperTracks.length; first += 1) {
    const a = copperTracks[first];
    for (let second = first + 1; second < copperTracks.length; second += 1) {
      const b = copperTracks[second];
      if (a.trace.layer !== b.trace.layer || a.trace.netName === b.trace.netName) continue;
      const required = (a.trace.widthMm + b.trace.widthMm) / 2 + layout.config.clearanceMinMm;
      const gap = segmentDistance(a.a, a.b, b.a, b.b);
      if (gap + 1e-6 >= required) continue;
      violations.push({
        id: `drc_track_clearance_${a.trace.id}_${a.segmentIndex}_${b.trace.id}_${b.segmentIndex}`,
        severity: 'error',
        ruleCode: 'COPPER_CLEARANCE',
        message: `Tracks ${a.trace.id} (${a.trace.netName}) and ${b.trace.id} (${b.trace.netName}) violate copper clearance: ${gap.toFixed(3)} mm gap, ${required.toFixed(3)} mm required.`,
        xMm: Number(((a.a.xMm + a.b.xMm + b.a.xMm + b.b.xMm) / 4).toFixed(2)),
        yMm: Number(((a.a.yMm + a.b.yMm + b.a.yMm + b.b.yMm) / 4).toFixed(2)),
      });
    }
    for (const { footprint, pad } of pads) {
      if (pad.netName === a.trace.netName) continue;
      if (!padExistsOnLayer(pad, a.trace.layer)) continue;
      const gap = segmentToPadDistance(a.a, a.b, pad) - a.trace.widthMm / 2;
      if (gap + 1e-6 >= layout.config.clearanceMinMm) continue;
      violations.push({
        id: `drc_track_pad_clearance_${a.trace.id}_${a.segmentIndex}_${pad.id}`,
        severity: 'error',
        ruleCode: 'COPPER_CLEARANCE',
        message: `Track ${a.trace.id} (${a.trace.netName}) violates clearance to pad ${footprint.designator}:${pad.portLabel}: ${Math.max(0, gap).toFixed(3)} mm gap, ${layout.config.clearanceMinMm.toFixed(3)} mm required.`,
        xMm: pad.xMm,
        yMm: pad.yMm,
      });
    }
  }

  // Vias are copper on both layers and must clear pads, tracks, holes, and board edges.
  for (let index = 0; index < layout.vias.length; index += 1) {
    const via = layout.vias[index];
    const viaRadius = via.outerDiaMm / 2;
    const viaEdgeGap = Math.min(
      via.xMm,
      via.yMm,
      layout.config.widthMm - via.xMm,
      layout.config.heightMm - via.yMm
    ) - viaRadius;
    if (viaEdgeGap + 1e-6 < layout.config.clearanceMinMm) {
      violations.push({
        id: `drc_via_edge_${via.id}`,
        severity: 'error',
        ruleCode: 'BOARD_CLEARANCE',
        message: `Via ${via.id} violates copper-to-edge clearance: ${Math.max(0, viaEdgeGap).toFixed(3)} mm available, ${layout.config.clearanceMinMm.toFixed(3)} mm required.`,
        xMm: via.xMm,
        yMm: via.yMm,
      });
    }
    for (const { footprint, pad } of pads) {
      if (pad.netName === via.netName) continue;
      const gap = pointToPadDistance(via, pad) - viaRadius;
      if (gap + 1e-6 >= layout.config.clearanceMinMm) continue;
      violations.push({
        id: `drc_via_pad_clearance_${via.id}_${pad.id}`,
        severity: 'error',
        ruleCode: 'COPPER_CLEARANCE',
        message: `Via ${via.id} (${via.netName}) violates clearance to pad ${footprint.designator}:${pad.portLabel}: ${Math.max(0, gap).toFixed(3)} mm gap, ${layout.config.clearanceMinMm.toFixed(3)} mm required.`,
        xMm: via.xMm,
        yMm: via.yMm,
      });
    }
    for (const track of copperTracks) {
      if (track.trace.netName === via.netName) continue;
      const gap = pointToSegmentDistance(via, track.a, track.b) - viaRadius - track.trace.widthMm / 2;
      if (gap + 1e-6 >= layout.config.clearanceMinMm) continue;
      violations.push({
        id: `drc_via_track_clearance_${via.id}_${track.trace.id}_${track.segmentIndex}`,
        severity: 'error',
        ruleCode: 'COPPER_CLEARANCE',
        message: `Via ${via.id} (${via.netName}) violates clearance to track ${track.trace.id} (${track.trace.netName}): ${Math.max(0, gap).toFixed(3)} mm gap, ${layout.config.clearanceMinMm.toFixed(3)} mm required.`,
        xMm: via.xMm,
        yMm: via.yMm,
      });
    }
    for (let otherIndex = index + 1; otherIndex < layout.vias.length; otherIndex += 1) {
      const other = layout.vias[otherIndex];
      const centerDistance = Math.hypot(via.xMm - other.xMm, via.yMm - other.yMm);
      if (via.netName === other.netName) continue;
      const gap = centerDistance - viaRadius - other.outerDiaMm / 2;
      if (gap + 1e-6 >= layout.config.clearanceMinMm) continue;
      violations.push({
        id: `drc_via_clearance_${via.id}_${other.id}`,
        severity: 'error',
        ruleCode: 'COPPER_CLEARANCE',
        message: `Vias ${via.id} and ${other.id} violate copper clearance: ${Math.max(0, gap).toFixed(3)} mm gap, ${layout.config.clearanceMinMm.toFixed(3)} mm required.`,
        xMm: Number(((via.xMm + other.xMm) / 2).toFixed(2)),
        yMm: Number(((via.yMm + other.yMm) / 2).toFixed(2)),
      });
    }
    for (const hole of layout.mountingHoles) {
      const gap = Math.hypot(via.xMm - hole.xMm, via.yMm - hole.yMm) - viaRadius - hole.drillDiaMm / 2;
      if (gap + 1e-6 >= layout.config.clearanceMinMm) continue;
      violations.push({
        id: `drc_via_hole_clearance_${via.id}_${hole.id}`,
        severity: 'error',
        ruleCode: 'DRILL_OVERLAP',
        message: `Via ${via.id} overlaps mounting-hole keepout ${hole.id}.`,
        xMm: via.xMm,
        yMm: via.yMm,
      });
    }
  }

  // Check copper-to-board-edge clearance for every routed segment.
  for (const track of copperTracks) {
    const edgeGap = Math.min(
      track.a.xMm,
      track.a.yMm,
      layout.config.widthMm - track.a.xMm,
      layout.config.heightMm - track.a.yMm,
      track.b.xMm,
      track.b.yMm,
      layout.config.widthMm - track.b.xMm,
      layout.config.heightMm - track.b.yMm
    ) - track.trace.widthMm / 2;
    if (edgeGap + 1e-6 >= layout.config.clearanceMinMm) continue;
    violations.push({
      id: `drc_track_edge_${track.trace.id}_${track.segmentIndex}`,
      severity: 'error',
      ruleCode: 'BOARD_CLEARANCE',
      message: `Track ${track.trace.id} violates copper-to-edge clearance: ${Math.max(0, edgeGap).toFixed(3)} mm available, ${layout.config.clearanceMinMm.toFixed(3)} mm required.`,
      xMm: Number(((track.a.xMm + track.b.xMm) / 2).toFixed(2)),
      yMm: Number(((track.a.yMm + track.b.yMm) / 2).toFixed(2)),
    });
    for (const hole of layout.mountingHoles) {
      const gap = pointToSegmentDistance(hole, track.a, track.b) - hole.drillDiaMm / 2 - track.trace.widthMm / 2;
      if (gap + 1e-6 >= layout.config.clearanceMinMm) continue;
      violations.push({
        id: `drc_track_hole_clearance_${track.trace.id}_${track.segmentIndex}_${hole.id}`,
        severity: 'error',
        ruleCode: 'DRILL_OVERLAP',
        message: `Track ${track.trace.id} intersects mounting-hole keepout ${hole.id}.`,
        xMm: hole.xMm,
        yMm: hole.yMm,
      });
    }
  }

  const courtyardCorners = (footprint: PcbFootprint) => {
    const halfWidth = Math.max(0, footprint.widthMm) / 2 + 0.25;
    const halfHeight = Math.max(0, footprint.heightMm) / 2 + 0.25;
    const angle = (footprint.rotationDeg * Math.PI) / 180;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    return [
      { xMm: -halfWidth, yMm: -halfHeight },
      { xMm: halfWidth, yMm: -halfHeight },
      { xMm: halfWidth, yMm: halfHeight },
      { xMm: -halfWidth, yMm: halfHeight },
    ].map((point) => ({
      xMm: footprint.xMm + point.xMm * cos - point.yMm * sin,
      yMm: footprint.yMm + point.xMm * sin + point.yMm * cos,
    }));
  };
  const courtyardsOverlap = (
    first: ReturnType<typeof courtyardCorners>,
    second: ReturnType<typeof courtyardCorners>
  ): boolean => {
    for (const polygon of [first, second]) {
      for (let index = 0; index < polygon.length; index += 1) {
        const start = polygon[index];
        const end = polygon[(index + 1) % polygon.length];
        const axisX = -(end.yMm - start.yMm);
        const axisY = end.xMm - start.xMm;
        const length = Math.hypot(axisX, axisY);
        if (length < 1e-9) continue;
        const unitX = axisX / length;
        const unitY = axisY / length;
        const firstProjection = first.map((point) => point.xMm * unitX + point.yMm * unitY);
        const secondProjection = second.map((point) => point.xMm * unitX + point.yMm * unitY);
        const firstMin = Math.min(...firstProjection);
        const firstMax = Math.max(...firstProjection);
        const secondMin = Math.min(...secondProjection);
        const secondMax = Math.max(...secondProjection);
        if (firstMax <= secondMin + 1e-6 || secondMax <= firstMin + 1e-6) return false;
      }
    }
    return true;
  };
  const pointInCourtyard = (
    point: { xMm: number; yMm: number },
    footprint: PcbFootprint
  ): boolean => {
    const angle = (footprint.rotationDeg * Math.PI) / 180;
    const dx = point.xMm - footprint.xMm;
    const dy = point.yMm - footprint.yMm;
    const localX = dx * Math.cos(angle) + dy * Math.sin(angle);
    const localY = -dx * Math.sin(angle) + dy * Math.cos(angle);
    return (
      Math.abs(localX) <= Math.max(0, footprint.widthMm) / 2 + 0.25 + 1e-6 &&
      Math.abs(localY) <= Math.max(0, footprint.heightMm) / 2 + 0.25 + 1e-6
    );
  };

  // KiCad's generated courtyard is the body rectangle expanded by 0.25 mm.
  // Use rotated polygon overlap so tall packages cannot pass on center distance alone.
  const footprintCourtyards = layout.footprints.map((footprint) => ({
    footprint,
    corners: courtyardCorners(footprint),
  }));
  for (let first = 0; first < footprintCourtyards.length; first += 1) {
    const a = footprintCourtyards[first];
    for (let second = first + 1; second < footprintCourtyards.length; second += 1) {
      const b = footprintCourtyards[second];
      if (courtyardsOverlap(a.corners, b.corners)) {
        violations.push({
          id: `drc_courtyard_overlap_${a.footprint.compId}_${b.footprint.compId}`,
          severity: 'error',
          ruleCode: 'CLEARANCE',
          message: `Footprint courtyards for ${a.footprint.designator} and ${b.footprint.designator} overlap; move one part to preserve assembly clearance.`,
          xMm: Number(((a.footprint.xMm + b.footprint.xMm) / 2).toFixed(2)),
          yMm: Number(((a.footprint.yMm + b.footprint.yMm) / 2).toFixed(2)),
        });
      }
      for (const pad of a.footprint.pads) {
        if (pad.drillMm <= 0 || !pointInCourtyard(pad, b.footprint)) continue;
        violations.push({
          id: `drc_drill_courtyard_${pad.id}_${b.footprint.compId}`,
          severity: 'error',
          ruleCode: 'DRILL_OVERLAP',
          message: `Through-hole pad ${a.footprint.designator}:${pad.portLabel} lies inside ${b.footprint.designator}'s courtyard; move one part to preserve assembly clearance.`,
          xMm: pad.xMm,
          yMm: pad.yMm,
        });
      }
      for (const pad of b.footprint.pads) {
        if (pad.drillMm <= 0 || !pointInCourtyard(pad, a.footprint)) continue;
        violations.push({
          id: `drc_drill_courtyard_${pad.id}_${a.footprint.compId}`,
          severity: 'error',
          ruleCode: 'DRILL_OVERLAP',
          message: `Through-hole pad ${b.footprint.designator}:${pad.portLabel} lies inside ${a.footprint.designator}'s courtyard; move one part to preserve assembly clearance.`,
          xMm: pad.xMm,
          yMm: pad.yMm,
        });
      }
    }
  }

  const errorCount = violations.filter((v) => v.severity === 'error').length;
  const warningCount = violations.filter((v) => v.severity === 'warning').length;
  const totalNetCount = layout.nets.length;
  const routeFailedNets = new Set(
    (layout.unroutedRoutes ?? []).map((route) => route.slice(0, route.indexOf(':')))
  );
  const routedNetCount = layout.nets.filter((net) =>
    !routeFailedNets.has(net.netName) && !disconnectedNetNames.has(net.netName)
  ).length;
  const routedCompletionPct =
    totalNetCount === 0 || (layout.unmappedConnections?.length ?? 0) > 0
      ? 0
      : Number(((routedNetCount / totalNetCount) * 100).toFixed(1));

  return {
    passed: errorCount === 0 && routedNetCount === totalNetCount,
    errorCount,
    warningCount,
    routedNetCount,
    totalNetCount,
    routedCompletionPct,
    totalTraceLengthMm: Number(totalTraceLengthMm.toFixed(1)),
    viaCount: layout.vias.length,
    violations,
  };
}

function mmToGerberCoord(valMm: number): string {
  // FSLAX24Y24 in mm: 1 mm = 10000 units (4 decimal places)
  const units = Math.round(valMm * 10000);
  return String(units);
}

/**
 * Exports industry-standard RS-274X Extended Gerber files (.GTL, .GBL, .GTS, .GTO, .GKO),
 * Excellon NC Drill (.DRL), and Pick-and-Place Centroid (.CSV) for PCB fabrication.
 */
export function exportGerberBundle(layout: PcbLayoutResult): GerberFileArtifact[] {
  const buildCopperGerber = (layer: PcbCopperLayer, ext: string, desc: string): GerberFileArtifact => {
    const lines: string[] = [
      `G04 MechaSim Ultiboard RS-274X Gerber — ${desc}*`,
      `G04 Board: ${layout.config.boardName} (${layout.config.widthMm}x${layout.config.heightMm} mm)*`,
      `%FSLAX24Y24*%`,
      `%MOMM*%`,
      `%LPD*%`,
      `%ADD10C,${layout.config.signalTraceWidthMm.toFixed(3)}*%`,
      `%ADD11C,${layout.config.powerTraceWidthMm.toFixed(3)}*%`,
      `%ADD12C,1.600*%`,
      `%ADD13R,1.600X1.600*%`,
      `%ADD14C,${layout.config.viaOuterMm.toFixed(3)}*%`,
    ];

    // Flash pads
    for (const fp of layout.footprints) {
      for (const pad of fp.pads) {
        // SMD pads only on F.Cu
        if (pad.drillMm === 0 && layer !== 'F.Cu') continue;
        lines.push(pad.shape === 'rect' ? 'D13*' : 'D12*');
        lines.push(`X${mmToGerberCoord(pad.xMm)}Y${mmToGerberCoord(pad.yMm)}D03*`);
      }
    }

    // Flash vias
    for (const via of layout.vias) {
      lines.push('D14*');
      lines.push(`X${mmToGerberCoord(via.xMm)}Y${mmToGerberCoord(via.yMm)}D03*`);
    }

    // Draw copper traces on this layer
    for (const trk of layout.traces) {
      if (trk.layer !== layer || trk.points.length < 2) continue;
      const isPwr = trk.widthMm >= layout.config.powerTraceWidthMm;
      lines.push(isPwr ? 'D11*' : 'D10*');
      lines.push(
        `X${mmToGerberCoord(trk.points[0].xMm)}Y${mmToGerberCoord(trk.points[0].yMm)}D02*`
      );
      for (let i = 1; i < trk.points.length; i++) {
        lines.push(
          `X${mmToGerberCoord(trk.points[i].xMm)}Y${mmToGerberCoord(trk.points[i].yMm)}D01*`
        );
      }
    }

    lines.push('M02*');
    const content = lines.join('\n');
    return {
      filename: `${layout.config.boardName}_${ext}`,
      layerLabel: desc,
      format: 'RS-274X',
      content,
      sizeBytes: content.length,
    };
  };

  // Top Silkscreen (.GTO)
  const silkLines: string[] = [
    `G04 MechaSim Ultiboard RS-274X Gerber — Top Silkscreen (F.SilkS)*`,
    `%FSLAX24Y24*%`,
    `%MOMM*%`,
    `%LPD*%`,
    `%ADD10C,0.150*%`,
    `D10*`,
  ];
  for (const fp of layout.footprints) {
    const x1 = fp.xMm - fp.widthMm / 2;
    const y1 = fp.yMm - fp.heightMm / 2;
    const x2 = fp.xMm + fp.widthMm / 2;
    const y2 = fp.yMm + fp.heightMm / 2;
    silkLines.push(`X${mmToGerberCoord(x1)}Y${mmToGerberCoord(y1)}D02*`);
    silkLines.push(`X${mmToGerberCoord(x2)}Y${mmToGerberCoord(y1)}D01*`);
    silkLines.push(`X${mmToGerberCoord(x2)}Y${mmToGerberCoord(y2)}D01*`);
    silkLines.push(`X${mmToGerberCoord(x1)}Y${mmToGerberCoord(y2)}D01*`);
    silkLines.push(`X${mmToGerberCoord(x1)}Y${mmToGerberCoord(y1)}D01*`);
  }
  silkLines.push('M02*');
  const silkContent = silkLines.join('\n');

  // Top Solder Mask (.GTS)
  const maskLines: string[] = [
    `G04 MechaSim Ultiboard RS-274X Gerber — Top Solder Mask (F.Mask)*`,
    `%FSLAX24Y24*%`,
    `%MOMM*%`,
    `%LPD*%`,
    `%ADD12C,1.750*%`,
    `D12*`,
  ];
  for (const fp of layout.footprints) {
    for (const pad of fp.pads) {
      maskLines.push(`X${mmToGerberCoord(pad.xMm)}Y${mmToGerberCoord(pad.yMm)}D03*`);
    }
  }
  maskLines.push('M02*');
  const maskContent = maskLines.join('\n');

  // Board Outline (.GKO)
  const wCoord = mmToGerberCoord(layout.config.widthMm);
  const hCoord = mmToGerberCoord(layout.config.heightMm);
  const outlineContent = [
    `G04 MechaSim Ultiboard RS-274X Gerber — Board Outline (Edge.Cuts)*`,
    `%FSLAX24Y24*%`,
    `%MOMM*%`,
    `%LPD*%`,
    `%ADD10C,0.200*%`,
    `D10*`,
    `X0Y0D02*`,
    `X${wCoord}Y0D01*`,
    `X${wCoord}Y${hCoord}D01*`,
    `X0Y${hCoord}D01*`,
    `X0Y0D01*`,
    `M02*`,
  ].join('\n');

  // Excellon NC Drill (.DRL)
  const drillLines: string[] = [
    `M48`,
    `; MechaSim Ultiboard Excellon NC Drill File`,
    `METRIC,TZ`,
    `T01C0.850`,
    `T02C${layout.config.viaDrillMm.toFixed(3)}`,
    `T03C3.200`,
    `%`,
    `G90`,
    `G05`,
    `T01`,
  ];
  for (const fp of layout.footprints) {
    for (const pad of fp.pads) {
      if (pad.drillMm > 0) {
        drillLines.push(`X${pad.xMm.toFixed(3)}Y${pad.yMm.toFixed(3)}`);
      }
    }
  }
  if (layout.vias.length > 0) {
    drillLines.push('T02');
    for (const via of layout.vias) {
      drillLines.push(`X${via.xMm.toFixed(3)}Y${via.yMm.toFixed(3)}`);
    }
  }
  drillLines.push('T03');
  for (const mh of layout.mountingHoles) {
    drillLines.push(`X${mh.xMm.toFixed(3)}Y${mh.yMm.toFixed(3)}`);
  }
  drillLines.push('T00', 'M30');
  const drillContent = drillLines.join('\n');

  // Pick & Place Centroid CSV
  const cplLines: string[] = [
    `Designator,Component,Package,Mid X (mm),Mid Y (mm),Layer,Rotation`,
    ...layout.footprints.map(
      (fp) =>
        `${fp.designator},"${fp.compName}",${fp.packageStyle},${fp.xMm.toFixed(2)},${fp.yMm.toFixed(2)},Top,${fp.rotationDeg}`
    ),
  ];
  const cplContent = cplLines.join('\n');

  return [
    buildCopperGerber('F.Cu', 'TopCopper.GTL', 'Top Copper (F.Cu)'),
    buildCopperGerber('B.Cu', 'BottomCopper.GBL', 'Bottom Copper (B.Cu)'),
    {
      filename: `${layout.config.boardName}_TopSolderMask.GTS`,
      layerLabel: 'Top Solder Mask (F.Mask)',
      format: 'RS-274X',
      content: maskContent,
      sizeBytes: maskContent.length,
    },
    {
      filename: `${layout.config.boardName}_TopSilkscreen.GTO`,
      layerLabel: 'Top Silkscreen (F.SilkS)',
      format: 'RS-274X',
      content: silkContent,
      sizeBytes: silkContent.length,
    },
    {
      filename: `${layout.config.boardName}_BoardOutline.GKO`,
      layerLabel: 'Board Outline (Edge.Cuts)',
      format: 'RS-274X',
      content: outlineContent,
      sizeBytes: outlineContent.length,
    },
    {
      filename: `${layout.config.boardName}_NCDrill.DRL`,
      layerLabel: 'Excellon Plated & Mounting Holes',
      format: 'Excellon',
      content: drillContent,
      sizeBytes: drillContent.length,
    },
    {
      filename: `${layout.config.boardName}_PickAndPlace_CPL.csv`,
      layerLabel: 'Pick & Place Centroid Assembly',
      format: 'CSV',
      content: cplContent,
      sizeBytes: cplContent.length,
    },
  ];
}
