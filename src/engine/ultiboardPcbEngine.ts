import { CircuitComponent, CircuitConnection } from '../types/circuit';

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
  ruleCode: 'CLEARANCE' | 'EDGE_DIST' | 'UNROUTED_NET' | 'DRILL_OVERLAP';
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
}

export interface GerberFileArtifact {
  filename: string;
  layerLabel: string;
  format: 'RS-274X' | 'Excellon' | 'CSV';
  content: string;
  sizeBytes: number;
}

export function createDefaultPcbBoardConfig(boardName = 'RoboSim_Mechatronics_PCB'): PcbBoardConfig {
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
  };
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
  if (
    t === 'arduino_uno' ||
    t === 'arduino_nano' ||
    t === 'arduino_mega' ||
    t === 'esp32_devkit' ||
    t === 'stm32_bluepill' ||
    t === 'rp2040_pico' ||
    t === 'plc_controller'
  ) {
    const ports = ['5V', '3V3', 'VCC', 'GND', 'D2', 'D3', 'D4', 'D7', 'D8', 'D9', 'D12', 'D13', 'A0', 'A1', 'GPIO2', 'GPIO4', 'GPIO12', 'GPIO18', 'GPIO21', 'GPIO22', 'SDA', 'SCL'];
    const pinDefs = ports.slice(0, 14).map((lbl, idx) => {
      const col = idx < 7 ? -7.62 : 7.62;
      const row = ((idx % 7) - 3) * 2.54;
      return {
        portLabel: lbl,
        dx: col,
        dy: row,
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
      bodyH: 20.5,
      pinDefs,
    };
  }

  if (t === 'lcd_1602') {
    const ports = ['VSS', 'VDD', 'RS', 'EN', 'D4', 'D5', 'D6', 'D7', 'IN', 'GND'];
    const pinDefs = ports.slice(0, 8).map((lbl, idx) => ({
      portLabel: lbl,
      dx: (idx - 3.5) * 2.54,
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

  if (t === 'oled_display') {
    const ports = ['VCC', 'GND', 'SCL', 'SDA'];
    const pinDefs = ports.map((lbl, idx) => ({
      portLabel: lbl,
      dx: (idx - 1.5) * 2.54,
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
    t === 'timer_555' ||
    t === 'optocoupler' ||
    t.startsWith('logic_') ||
    t === 'sr_latch' ||
    t === 'd_flipflop' ||
    t === 'counter'
  ) {
    const ports = ['IN+', 'IN-', 'VCC', 'GND', 'OUT', 'A', 'B', 'Y'];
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

  if (
    t === 'npn_transistor' ||
    t === 'pnp_transistor' ||
    t === 'nmos_transistor' ||
    t === 'pmos_transistor' ||
    t === 'thyristor' ||
    t === 'voltage_regulator'
  ) {
    const ports =
      t === 'nmos_transistor' || t === 'pmos_transistor'
        ? ['G', 'D', 'S']
        : t === 'voltage_regulator'
          ? ['IN', 'GND', 'OUT']
          : ['B', 'C', 'E'];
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
      prefix: 'Q',
      bodyW: 10.5,
      bodyH: 8.5,
      pinDefs,
    };
  }

  if (t === 'relay' || t === 'contactor') {
    const ports = ['A1', 'A2', 'COM', 'NO', 'NC'];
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
    t === 'capacitor' ||
    t === 'inductor' ||
    t === 'diode' ||
    t === 'zener_diode' ||
    t === 'led_indicator' ||
    t === 'fuse'
  ) {
    const prefix =
      t === 'resistor'
        ? 'R'
        : t === 'capacitor'
          ? 'C'
          : t === 'inductor'
            ? 'L'
            : t === 'fuse'
              ? 'F'
              : 'D';
    const ports =
      t === 'diode' || t === 'zener_diode' || t === 'led_indicator' ? ['A', 'K'] : ['p1', 'p2'];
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
    t === 'dc_supply' || t === 'battery' || t === 'ac_source'
      ? 'J'
      : t === 'buzzer' || t === 'speaker'
        ? 'LS'
        : 'X';
  return {
    style: 'TERM-2',
    prefix,
    bodyW: 10.0,
    bodyH: 7.2,
    pinDefs: [
      { portLabel: 'p1', dx: -2.54, dy: 0, drill: 1.1, w: 2.0, h: 2.0, shape: 'rect' },
      { portLabel: 'p2', dx: 2.54, dy: 0, drill: 1.1, w: 2.0, h: 2.0, shape: 'circle' },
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

  // Fallback synthetic components if canvas is empty so PCB preview is always populated
  const effectiveComponents: CircuitComponent[] =
    components.length > 0
      ? components
      : [
          {
            id: 'pcb_vcc',
            type: 'dc_supply',
            name: '24V Supply',
            x: 100,
            y: 100,
            width: 56,
            height: 56,
            rotation: 0,
            properties: { voltage: 24 },
          },
          {
            id: 'pcb_mcu',
            type: 'arduino_uno',
            name: 'MCU1',
            x: 240,
            y: 140,
            width: 140,
            height: 110,
            rotation: 0,
            properties: {},
          },
          {
            id: 'pcb_q1',
            type: 'npn_transistor',
            name: 'Q1 Driver',
            x: 420,
            y: 140,
            width: 64,
            height: 64,
            rotation: 0,
            properties: {},
          },
          {
            id: 'pcb_r1',
            type: 'resistor',
            name: 'R1 Base',
            x: 340,
            y: 220,
            width: 64,
            height: 32,
            rotation: 0,
            properties: { resistance: 1000 },
          },
          {
            id: 'pcb_c1',
            type: 'capacitor',
            name: 'C1 Bypass',
            x: 420,
            y: 220,
            width: 56,
            height: 44,
            rotation: 0,
            properties: { capacitance: 10 },
          },
          {
            id: 'pcb_k1',
            type: 'relay',
            name: 'K1 Relay',
            x: 520,
            y: 140,
            width: 68,
            height: 58,
            rotation: 0,
            properties: {},
          },
        ];

  // Auto-place components on a structured grid inside the board courtyard
  const cols = Math.max(2, Math.min(4, Math.ceil(Math.sqrt(effectiveComponents.length))));
  const rows = Math.max(1, Math.ceil(effectiveComponents.length / cols));
  const marginMm = 14;
  const usableW = Math.max(40, config.widthMm - marginMm * 2);
  const usableH = Math.max(30, config.heightMm - marginMm * 2);

  const prefixCounts: Record<string, number> = {};
  const footprints: PcbFootprint[] = effectiveComponents.map((comp, idx) => {
    const pkg = classifyPackageForComponent(comp, config.preferSmdPassives);
    prefixCounts[pkg.prefix] = (prefixCounts[pkg.prefix] ?? 0) + 1;
    const designator = `${pkg.prefix}${prefixCounts[pkg.prefix]}`;

    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const cellW = usableW / cols;
    const cellH = usableH / rows;

    const rawX = marginMm + (col + 0.5) * cellW;
    const rawY = marginMm + (row + 0.5) * cellH;
    // Snap footprint center to 1.27 mm half-pitch grid
    const xMm = Number((Math.round(rawX / 1.27) * 1.27).toFixed(2));
    const yMm = Number((Math.round(rawY / 1.27) * 1.27).toFixed(2));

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

  const resolvePadForPort = (compId: string, portLabel: string, fallbackIdx = 0): PcbPad | null => {
    const fp = fpByCompId.get(compId);
    if (!fp || fp.pads.length === 0) return null;
    const exact = fp.pads.find(
      (p) => p.portLabel.toLowerCase() === portLabel.toLowerCase()
    );
    if (exact) return exact;
    return fp.pads[fallbackIdx % fp.pads.length];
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

  if (connections.length > 0) {
    connections.forEach((conn, idx) => {
      const pA = resolvePadForPort(conn.from_component, conn.from_port, idx);
      const pB = resolvePadForPort(conn.to_component, conn.to_port, idx + 1);
      if (pA && pB && pA.id !== pB.id) {
        parent.set(pA.id, findRoot(pA.id));
        parent.set(pB.id, findRoot(pB.id));
        unionPads(pA.id, pB.id);
      }
    });
  } else {
    // Synthesize clean reference connections between adjacent footprints
    for (let i = 0; i < footprints.length - 1; i++) {
      const pA = footprints[i].pads[0];
      const pB = footprints[i + 1].pads[0];
      if (pA && pB) {
        parent.set(pA.id, findRoot(pA.id));
        parent.set(pB.id, findRoot(pB.id));
        unionPads(pA.id, pB.id);
      }
      const gA = footprints[i].pads[1];
      const gB = footprints[i + 1].pads[1];
      if (gA && gB) {
        parent.set(gA.id, findRoot(gA.id));
        parent.set(gB.id, findRoot(gB.id));
        unionPads(gA.id, gB.id);
      }
    }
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
  let viaCounter = 1;

  nets.forEach((net, netIdx) => {
    const traceW = net.isPowerOrGround
      ? config.powerTraceWidthMm
      : config.signalTraceWidthMm;

    for (let i = 0; i < net.padIds.length - 1; i++) {
      const pStart = padById.get(net.padIds[i]);
      const pEnd = padById.get(net.padIds[i + 1]);
      if (!pStart || !pEnd) continue;

      const dx = pEnd.xMm - pStart.xMm;
      const dy = pEnd.yMm - pStart.yMm;
      const dist = Math.hypot(dx, dy);

      // Assign predominant horizontal routes to F.Cu (Top Red) and vertical/long routes to B.Cu (Bottom Blue) with via transition
      const useTwoLayerVia = dist > 38 && netIdx % 2 === 1;
      const primaryLayer: PcbCopperLayer =
        Math.abs(dx) >= Math.abs(dy) ? 'F.Cu' : netIdx % 2 === 0 ? 'F.Cu' : 'B.Cu';

      if (useTwoLayerVia) {
        const midX = Number(((pStart.xMm + pEnd.xMm) / 2).toFixed(2));
        const midY = Number(((pStart.yMm + pEnd.yMm) / 2).toFixed(2));

        traces.push({
          id: `trk_${traceCounter++}`,
          netName: net.netName,
          layer: 'F.Cu',
          widthMm: traceW,
          points: buildChamferedSegmentPoints(
            pStart.xMm,
            pStart.yMm,
            midX,
            midY,
            config.routingAngleMode
          ),
        });

        vias.push({
          id: `via_${viaCounter++}`,
          netName: net.netName,
          xMm: midX,
          yMm: midY,
          outerDiaMm: config.viaOuterMm,
          drillDiaMm: config.viaDrillMm,
        });

        traces.push({
          id: `trk_${traceCounter++}`,
          netName: net.netName,
          layer: 'B.Cu',
          widthMm: traceW,
          points: buildChamferedSegmentPoints(
            midX,
            midY,
            pEnd.xMm,
            pEnd.yMm,
            config.routingAngleMode
          ),
        });
      } else {
        traces.push({
          id: `trk_${traceCounter++}`,
          netName: net.netName,
          layer: primaryLayer,
          widthMm: traceW,
          points: buildChamferedSegmentPoints(
            pStart.xMm,
            pStart.yMm,
            pEnd.xMm,
            pEnd.yMm,
            config.routingAngleMode
          ),
        });
      }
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
  });

  return {
    config,
    footprints,
    nets,
    traces,
    vias,
    mountingHoles,
    drc,
  };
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

  for (const trk of layout.traces) {
    for (let i = 0; i < trk.points.length - 1; i++) {
      const a = trk.points[i];
      const b = trk.points[i + 1];
      totalTraceLengthMm += Math.hypot(b.xMm - a.xMm, b.yMm - a.yMm);
    }
  }

  // Check pad-to-edge clearance (>= 1.5 mm)
  for (const fp of layout.footprints) {
    for (const pad of fp.pads) {
      if (
        pad.xMm < 1.5 ||
        pad.yMm < 1.5 ||
        pad.xMm > layout.config.widthMm - 1.5 ||
        pad.yMm > layout.config.heightMm - 1.5
      ) {
        violations.push({
          id: `drc_edge_${pad.id}`,
          severity: 'error',
          ruleCode: 'EDGE_DIST',
          message: `Pad ${fp.designator}:${pad.portLabel} is closer than 1.5 mm to board edge.`,
          xMm: pad.xMm,
          yMm: pad.yMm,
        });
      }
    }
  }

  // Check pad-to-pad clearance across different footprints
  for (let i = 0; i < layout.footprints.length; i++) {
    for (let j = i + 1; j < layout.footprints.length; j++) {
      const fpA = layout.footprints[i];
      const fpB = layout.footprints[j];
      const centerDist = Math.hypot(fpA.xMm - fpB.xMm, fpA.yMm - fpB.yMm);
      const minCenterDist = (fpA.widthMm + fpB.widthMm) * 0.35;
      if (centerDist < minCenterDist) {
        violations.push({
          id: `drc_clr_${fpA.compId}_${fpB.compId}`,
          severity: 'warning',
          ruleCode: 'CLEARANCE',
          message: `Courtyard proximity between ${fpA.designator} and ${fpB.designator} (${centerDist.toFixed(1)} mm).`,
          xMm: Number(((fpA.xMm + fpB.xMm) / 2).toFixed(2)),
          yMm: Number(((fpA.yMm + fpB.yMm) / 2).toFixed(2)),
        });
      }
    }
  }

  const errorCount = violations.filter((v) => v.severity === 'error').length;
  const warningCount = violations.filter((v) => v.severity === 'warning').length;
  const totalNetCount = layout.nets.length;
  const routedNetCount = layout.nets.filter((n) =>
    layout.traces.some((t) => t.netName === n.netName)
  ).length;
  const routedCompletionPct =
    totalNetCount === 0 ? 100 : Number(((routedNetCount / totalNetCount) * 100).toFixed(1));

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
      `G04 RoboSim Ultiboard RS-274X Gerber — ${desc}*`,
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
    `G04 RoboSim Ultiboard RS-274X Gerber — Top Silkscreen (F.SilkS)*`,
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
    `G04 RoboSim Ultiboard RS-274X Gerber — Top Solder Mask (F.Mask)*`,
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
    `G04 RoboSim Ultiboard RS-274X Gerber — Board Outline (Edge.Cuts)*`,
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
    `; RoboSim Ultiboard Excellon NC Drill File`,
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
