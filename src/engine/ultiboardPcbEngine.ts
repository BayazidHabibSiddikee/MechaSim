import { CircuitComponent, CircuitConnection } from '../types/circuit';
import { SYMBOL_MAP } from '../symbols/catalog';
import { findPcbCopperClearanceWarnings } from '../core/ecad/pcbCopperDiagnostics';
import { findObstacleAwarePcbRoute } from '../core/ecad/pcbObstacleRouter';
import { padCopperBoundarySamples, pointToPadCopperDistance } from '../core/ecad/pcbGeometry';

export type PcbCopperLayer = 'F.Cu' | 'B.Cu';
export type PcbPackageStyle =
  | 'DIP-8'
  | 'DIP-28'
  | 'SOIC-8'
  | 'TO-220'
  | 'AXIAL-0.4'
  | 'SMD-0805'
  | 'HDR-16'
  | 'HDR-8'
  | 'HDR-4'
  | 'TERM-2'
  | 'RELAY-5P'
  | 'RELAY-8P'
  | 'MCU-MODULE';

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
  rotationDeg?: number; // pad orientation in board coordinates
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

export interface PcbUnmappedPin {
  id: string;
  connectionId: string;
  componentId: string;
  componentName: string;
  portLabel: string;
}

export interface PcbDrcViolation {
  id: string;
  severity: 'error' | 'warning';
  ruleCode: 'CLEARANCE' | 'EDGE_DIST' | 'UNROUTED_NET' | 'UNMAPPED_PIN' | 'DRILL_OVERLAP' | 'COPPER_CLEARANCE' | 'ANNULAR_RING';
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
  /** Minimum radial annular ring for plated pads and vias, in mm. */
  minAnnularRingMm?: number;
  preferSmdPassives: boolean;
  routingAngleMode: '45deg' | 'orthogonal';
  excludeFluidComponents?: boolean;
}

export interface PcbOutlineLoop {
  id: string;
  points: Array<{ xMm: number; yMm: number }>;
}

export interface PcbCopperZonePolygon {
  id: string;
  layer: PcbCopperLayer;
  netName: string;
  points: Array<{ xMm: number; yMm: number }>;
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
  usingSyntheticFallback?: boolean;
  /** Electrical connection endpoints that could not be mapped to a physical footprint pad. */
  unmappedPins?: PcbUnmappedPin[];
  /** Imported fabrication features that the current model cannot preserve safely. */
  fabricationBlockers?: string[];
  /** Closed Edge.Cuts loops in board-local millimeters, including cut-outs. */
  boardOutlineLoops?: PcbOutlineLoop[];
  /** Filled KiCad copper-zone islands, including generated thermal-relief geometry. */
  copperZones?: PcbCopperZonePolygon[];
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
    minAnnularRingMm: 0.15,
    preferSmdPassives: false,
    routingAngleMode: '45deg',
    excludeFluidComponents: false,
  };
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
    // Preserve the complete board pinout. Truncating to 16 pads silently lost
    // power/GND and higher GPIO pins, which could make an invalid PCB appear routed.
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
      style: 'MCU-MODULE',
      prefix: 'U',
      bodyW: 20.0,
      bodyH: Math.max(18.0, Number((half * 2.54 + 3.2).toFixed(1))),
      pinDefs,
    };
  }

  if (t === 'lcd_1602' || t === 'lcd_16x2') {
    const ports = catalogPorts.length >= 4
      ? catalogPorts.slice(0, 8)
      : ['VCC', 'GND', 'RS', 'EN', 'D4', 'D5', 'D6', 'D7'];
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
      style: 'HDR-8',
      prefix: 'DS',
      bodyW: Math.max(14.0, Number((ports.length * 2.54 + 2).toFixed(1))),
      bodyH: 8.0,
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

  if (t === 'relay_module') {
    const ports = catalogPorts.length >= 8
      ? catalogPorts.slice(0, 8)
      : ['VCC', 'GND', 'IN1', 'IN2', 'COM1', 'NO1', 'COM2', 'NO2'];
    const pinDefs = ports.map((portLabel, idx) => ({
      portLabel,
      dx: idx < 4 ? -5.08 : 5.08,
      dy: (((idx % 4) - 1.5) * 2.54),
      drill: 0.9,
      w: 1.6,
      h: 1.6,
      shape: (idx === 0 ? 'rect' : 'circle') as 'rect' | 'circle',
    }));
    return {
      style: 'RELAY-8P',
      prefix: 'K',
      bodyW: 14.0,
      bodyH: 13.0,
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

  // Fallback synthetic components if canvas is empty (or all parts were filtered out) so PCB preview is always populated
  const effectiveComponents: CircuitComponent[] =
    candidateComponents.length > 0
      ? candidateComponents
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

  // Auto-place components on a structured grid inside the board courtyard with edge-safe clamping
  const cols = Math.max(2, Math.min(6, Math.ceil(Math.sqrt(effectiveComponents.length * (config.widthMm / Math.max(40, config.heightMm))))));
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
    // Compute max pad offset so clamping guarantees >= 2.2mm pad-to-edge clearance
    const maxPadDx = pkg.pinDefs.reduce((m, pd) => Math.max(m, Math.abs(pd.dx)), 0);
    const maxPadDy = pkg.pinDefs.reduce((m, pd) => Math.max(m, Math.abs(pd.dy)), 0);
    const minCenterX = Math.min(config.widthMm / 2, maxPadDx + 2.54);
    const maxCenterX = Math.max(config.widthMm / 2, config.widthMm - maxPadDx - 2.54);
    const minCenterY = Math.min(config.heightMm / 2, maxPadDy + 2.54);
    const maxCenterY = Math.max(config.heightMm / 2, config.heightMm - maxPadDy - 2.54);

    // Snap footprint center to 1.27 mm half-pitch grid, clamped inside safe keep-in zone
    const snappedX = Math.round(rawX / 1.27) * 1.27;
    const snappedY = Math.round(rawY / 1.27) * 1.27;
    const xMm = Number(Math.max(minCenterX, Math.min(maxCenterX, snappedX)).toFixed(2));
    const yMm = Number(Math.max(minCenterY, Math.min(maxCenterY, snappedY)).toFixed(2));

    const rotationDeg = Number(comp.rotation ?? 0);
    const rotationRad = (rotationDeg * Math.PI) / 180;
    const pads: PcbPad[] = pkg.pinDefs.map((pd, pIdx) => ({
      id: `${comp.id}:pad_${pIdx + 1}`,
      pinNumber: pIdx + 1,
      portLabel: pd.portLabel,
      netName: null,
      xMm: Number((xMm + pd.dx * Math.cos(rotationRad) - pd.dy * Math.sin(rotationRad)).toFixed(3)),
      yMm: Number((yMm + pd.dx * Math.sin(rotationRad) + pd.dy * Math.cos(rotationRad)).toFixed(3)),
      shape: pd.shape,
      widthMm: pd.w,
      heightMm: pd.h,
      drillMm: pd.drill,
      rotationDeg,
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
      rotationDeg,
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
    ['1', 'p1'],
    ['2', 'p2'],
    ['g', 'gnd', '0v', 'vss'],
  ];

  const unmappedPins: PcbUnmappedPin[] = [];
  const resolvePadForPort = (compId: string, portLabel: string): PcbPad | null => {
    const fp = fpByCompId.get(compId);
    if (!fp || fp.pads.length === 0) return null;
    const target = portLabel.trim().toLowerCase();
    const exact = fp.pads.find((p) => p.portLabel.trim().toLowerCase() === target);
    if (exact) return exact;
    const aliasGroup = PORT_ALIAS_GROUPS.find((grp) => grp.includes(target));
    if (!aliasGroup) return null;

    // An alias is safe only when it identifies exactly one physical pad.
    // Ambiguous or unknown aliases must never be guessed by array position.
    const aliased = fp.pads.filter((p) => aliasGroup.includes(p.portLabel.trim().toLowerCase()));
    return aliased.length === 1 ? aliased[0] : null;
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

  const validConnections = connections.filter(
    (conn) => fpByCompId.has(conn.from_component) && fpByCompId.has(conn.to_component)
  );

  if (validConnections.length > 0) {
    validConnections.forEach((conn) => {
      const fromFootprint = fpByCompId.get(conn.from_component);
      const toFootprint = fpByCompId.get(conn.to_component);
      const pA = resolvePadForPort(conn.from_component, conn.from_port);
      const pB = resolvePadForPort(conn.to_component, conn.to_port);

      if (!pA && fromFootprint) {
        unmappedPins.push({
          id: `unmapped_${conn.id}_from`,
          connectionId: conn.id,
          componentId: conn.from_component,
          componentName: fromFootprint.compName,
          portLabel: conn.from_port,
        });
      }
      if (!pB && toFootprint) {
        unmappedPins.push({
          id: `unmapped_${conn.id}_to`,
          connectionId: conn.id,
          componentId: conn.to_component,
          componentName: toFootprint.compName,
          portLabel: conn.to_port,
        });
      }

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

  // Obstacle-aware A* autorouting. Each accepted route becomes an obstacle for later nets.
  // SMD pads are top-layer only; through-hole endpoint pairs may use either copper layer.
  const traces: PcbTraceSegment[] = [];
  const vias: PcbVia[] = [];
  const allPads = footprints.flatMap((footprint) => footprint.pads);

  // Route the longest and widest connections first. This reserves open channels
  // for difficult/high-current nets instead of letting short easy routes fragment
  // the board before the constrained nets are considered.
  const routeRequests = nets.flatMap((net) => {
    const traceW = net.isPowerOrGround ? config.powerTraceWidthMm : config.signalTraceWidthMm;
    const pads = net.padIds
      .map((padId) => padById.get(padId))
      .filter((pad): pad is PcbPad => Boolean(pad));
    if (pads.length < 2) return [];

    // A net with fanout greater than two should be routed as a geometric tree,
    // not as an arbitrary chain in schematic connection order. Prim's MST
    // minimizes the initial copper skeleton and keeps local branches local.
    const connected = [pads[0]];
    const remaining = new Map(pads.slice(1).map((pad) => [pad.id, pad]));
    const requests: Array<{
      net: typeof nets[number];
      traceW: number;
      pStart: PcbPad;
      pEnd: PcbPad;
      distance: number;
    }> = [];
    while (remaining.size > 0) {
      let best:
        | { pStart: PcbPad; pEnd: PcbPad; distance: number }
        | null = null;
      for (const pStart of connected) {
        for (const pEnd of remaining.values()) {
          const distance = Math.hypot(pEnd.xMm - pStart.xMm, pEnd.yMm - pStart.yMm);
          if (
            !best ||
            distance < best.distance - 1e-9 ||
            (Math.abs(distance - best.distance) <= 1e-9 &&
              `${pStart.id}:${pEnd.id}`.localeCompare(`${best.pStart.id}:${best.pEnd.id}`) < 0)
          ) {
            best = { pStart, pEnd, distance };
          }
        }
      }
      if (!best) break;
      requests.push({ net, traceW, ...best });
      connected.push(best.pEnd);
      remaining.delete(best.pEnd.id);
    }
    return requests;
  }).sort((a, b) =>
    b.traceW - a.traceW ||
    b.distance - a.distance ||
    a.net.netName.localeCompare(b.net.netName)
  );

  const keepouts = mountingHoles.map((hole) => ({
    xMm: hole.xMm,
    yMm: hole.yMm,
    radiusMm: hole.annularDiaMm / 2,
  }));
  const findBestRoute = (
    request: (typeof routeRequests)[number],
    existing: PcbTraceSegment[]
  ): { layer: PcbCopperLayer; points: Array<{ xMm: number; yMm: number }> } | null => {
    const throughHolePair = request.pStart.drillMm > 0 && request.pEnd.drillMm > 0;
    const layerLoad = (layer: PcbCopperLayer) =>
      existing.filter((trace) => trace.layer === layer).length;
    const routeOnLayer = (layer: PcbCopperLayer) =>
      findObstacleAwarePcbRoute({
        widthMm: config.widthMm,
        heightMm: config.heightMm,
        gridPitchMm: config.gridPitchMm,
        clearanceMm: config.clearanceMinMm,
        traceWidthMm: request.traceW,
        routingAngleMode: config.routingAngleMode,
        layer,
        netName: request.net.netName,
        start: request.pStart,
        end: request.pEnd,
        pads: allPads,
        traces: existing,
        vias,
        keepouts,
      });
    const front = routeOnLayer('F.Cu');
    if (!throughHolePair) {
      return front ? { layer: 'F.Cu', points: front } : null;
    }
    if (!front) {
      const back = routeOnLayer('B.Cu');
      return back ? { layer: 'B.Cu', points: back } : null;
    }

    const length = (points: Array<{ xMm: number; yMm: number }>) =>
      points.slice(1).reduce((sum, point, index) =>
        sum + Math.hypot(point.xMm - points[index].xMm, point.yMm - points[index].yMm), 0);
    const frontLoad = layerLoad('F.Cu');
    const backLoad = layerLoad('B.Cu');
    const frontLength = length(front);
    const directDistance = Math.max(0.1, request.distance);

    // Most short and uncongested nets can safely stay on F.Cu without solving
    // a second full A* search. Probe B.Cu only when the front route is notably
    // detoured or the front layer is materially more congested.
    if (frontLoad <= backLoad + 3 && frontLength <= directDistance * 1.35 + 2) {
      return { layer: 'F.Cu', points: front };
    }

    const back = routeOnLayer('B.Cu');
    if (!back) return { layer: 'F.Cu', points: front };
    const frontCost = frontLength + frontLoad * 12;
    const backCost = length(back) + backLoad * 12;
    return backCost < frontCost
      ? { layer: 'B.Cu', points: back }
      : { layer: 'F.Cu', points: front };
  };

  type PlannedPcbRoute = { request: (typeof routeRequests)[number]; trace: PcbTraceSegment };
  const routeWithOrder = (requests: typeof routeRequests, allowRipUp: boolean): PcbTraceSegment[] => {
    const planned: PlannedPcbRoute[] = [];
    let traceId = 1;
    let ripUpBudget = allowRipUp ? 6 : 0;
    // At most one two-track recovery attempt per full route pass. This keeps
    // bounded rip-up from multiplying A* work for every unroutable branch.
    let pairRipUpBudget = allowRipUp ? 1 : 0;
    for (const request of requests) {
      const route = findBestRoute(request, planned.map((item) => item.trace));
      if (route) {
        planned.push({
          request,
          trace: {
            id: `trk_${traceId++}`,
            netName: request.net.netName,
            layer: route.layer,
            widthMm: request.traceW,
            points: route.points,
          },
        });
        continue;
      }

      // Bounded one-track rip-up: remove one recent blocker, route the
      // constrained connection, then restore that blocker on either layer.
      let swapped = false;
      for (const blocker of ripUpBudget > 0 ? [...planned].reverse().slice(0, 6) : []) {
        if (blocker.request.net.netName === request.net.netName) continue;
        ripUpBudget--;
        const withoutBlocker = planned.filter((item) => item.trace.id !== blocker.trace.id);
        const newRoute = findBestRoute(request, withoutBlocker.map((item) => item.trace));
        if (!newRoute) continue;
        const newTrace: PcbTraceSegment = {
          id: `trk_${traceId++}`,
          netName: request.net.netName,
          layer: newRoute.layer,
          widthMm: request.traceW,
          points: newRoute.points,
        };
        const reroutedBlocker = findBestRoute(blocker.request, [
          ...withoutBlocker.map((item) => item.trace),
          newTrace,
        ]);
        if (!reroutedBlocker) {
          traceId--;
          continue;
        }
        const restoredTrace: PcbTraceSegment = {
          ...blocker.trace,
          layer: reroutedBlocker.layer,
          points: reroutedBlocker.points,
        };
        planned.splice(0, planned.length, ...withoutBlocker, {
          request, trace: newTrace,
        }, {
          request: blocker.request, trace: restoredTrace,
        });
        swapped = true;
        break;
      }
      // Bounded two-track rip-up for a difficult endpoint pair. If a single
      // blocker is not enough, temporarily remove two recent tracks, route the
      // constrained net, then restore both blockers in both possible orders.
      // This is a deterministic congestion recovery step, not full shove routing.
      if (!swapped && pairRipUpBudget > 0) {
        pairRipUpBudget--;
        const recent = [...planned].reverse().slice(0, 6);
        let pairTried = false;
        for (let first = 0; first < recent.length && !pairTried; first++) {
          for (let second = first + 1; second < recent.length && !pairTried; second++) {
            const blockerA = recent[first], blockerB = recent[second];
            if (
              blockerA.request.net.netName === request.net.netName ||
              blockerB.request.net.netName === request.net.netName ||
              blockerA.request.net.netName === blockerB.request.net.netName
            ) continue;
            pairTried = true;
            const removedIds = new Set([blockerA.trace.id, blockerB.trace.id]);
            const withoutBlockers = planned.filter((item) => !removedIds.has(item.trace.id));
            const replacementRoute = findBestRoute(request, withoutBlockers.map((item) => item.trace));
            if (!replacementRoute) continue;
            const replacementTrace: PcbTraceSegment = {
              id: `trk_${traceId++}`,
              netName: request.net.netName,
              layer: replacementRoute.layer,
              widthMm: request.traceW,
              points: replacementRoute.points,
            };
            const initialPlan: PlannedPcbRoute[] = [
              ...withoutBlockers,
              { request, trace: replacementTrace },
            ];
            const restorationOrders = [
              [blockerA, blockerB],
              [blockerB, blockerA],
            ];
            let restoredPlan: PlannedPcbRoute[] | null = null;
            for (const order of restorationOrders) {
              const staged = [...initialPlan];
              let valid = true;
              for (const blocker of order) {
                const routeAgain = findBestRoute(blocker.request, staged.map((item) => item.trace));
                if (!routeAgain) {
                  valid = false;
                  break;
                }
                staged.push({
                  request: blocker.request,
                  trace: {
                    ...blocker.trace,
                    layer: routeAgain.layer,
                    points: routeAgain.points,
                  },
                });
              }
              if (valid) {
                restoredPlan = staged;
                break;
              }
            }
            if (restoredPlan) {
              planned.splice(0, planned.length, ...restoredPlan);
              swapped = true;
            } else {
              traceId--;
            }
          }
        }
      }
      if (!swapped) continue;
    }
    return planned.map((item) => item.trace);
  };

  const totalLength = (items: PcbTraceSegment[]) => items.reduce((sum, trace) =>
    sum + trace.points.slice(1).reduce((length, point, index) =>
      length + Math.hypot(point.xMm - trace.points[index].xMm, point.yMm - trace.points[index].yMm), 0), 0);
  const rankRoutePass = (candidate: PcbTraceSegment[], current: PcbTraceSegment[]) =>
    candidate.length > current.length ||
    (candidate.length === current.length && totalLength(candidate) < totalLength(current));

  // Deterministic multi-pass rip-up/re-route. Net fanout is important: routing
  // a long pair from a high-fanout rail early may reserve a corridor that later
  // pairs can share, while a distance-only order can fragment that same rail.
  const endpointEscapePressure = (pad: PcbPad, netName: string) =>
    allPads.reduce((score, other) => {
      if (other.id === pad.id || other.netName === netName) return score;
      const distance = Math.hypot(other.xMm - pad.xMm, other.yMm - pad.yMm);
      return score + (distance < 5 ? (5 - distance) / 5 : 0);
    }, 0);
  const constrainedFirst = [...routeRequests].sort((a, b) =>
    (endpointEscapePressure(b.pStart, b.net.netName) + endpointEscapePressure(b.pEnd, b.net.netName)) -
    (endpointEscapePressure(a.pStart, a.net.netName) + endpointEscapePressure(a.pEnd, a.net.netName)) ||
    b.traceW - a.traceW ||
    b.distance - a.distance ||
    a.net.netName.localeCompare(b.net.netName)
  );
  const routeOrders = [
    constrainedFirst,
    // Long links get priority in one pass so the board reserves corridors
    // before local routing fills them.
    [...routeRequests].sort((a, b) =>
      b.net.padIds.length - a.net.padIds.length ||
      b.traceW - a.traceW ||
      b.distance - a.distance ||
      a.net.netName.localeCompare(b.net.netName)
    ),
    // Alternate short-branch-first ordering for multi-drop power/ground nets.
    // This grows local copper trees before attempting their long feeder links.
    [...routeRequests].sort((a, b) =>
      b.net.padIds.length - a.net.padIds.length ||
      b.traceW - a.traceW ||
      a.distance - b.distance ||
      a.net.netName.localeCompare(b.net.netName)
    ),
    routeRequests,
  ];
  const seenOrderKeys = new Set<string>();
  let bestRoutePass: PcbTraceSegment[] = [];
  for (const order of routeOrders) {
    const key = order.map((item) => `${item.net.netName}:${item.pStart.id}:${item.pEnd.id}`).join('|');
    if (seenOrderKeys.has(key)) continue;
    seenOrderKeys.add(key);
    const candidate = routeWithOrder(order, seenOrderKeys.size <= 2);
    if (rankRoutePass(candidate, bestRoutePass)) bestRoutePass = candidate;
    if (bestRoutePass.length === routeRequests.length) break;
  }
    traces.push(...bestRoutePass);

  const drc = runPcbDrc({
    config,
    footprints,
    nets,
    traces,
    vias,
    mountingHoles,
    unmappedPins,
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
    usingSyntheticFallback: candidateComponents.length === 0 || validConnections.length === 0,
    unmappedPins,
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

function pointToSegmentDistanceMm(
  point: { xMm: number; yMm: number },
  start: { xMm: number; yMm: number },
  end: { xMm: number; yMm: number }
): number {
  const dx = end.xMm - start.xMm;
  const dy = end.yMm - start.yMm;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq <= 1e-12) return Math.hypot(point.xMm - start.xMm, point.yMm - start.yMm);
  const t = Math.max(
    0,
    Math.min(1, ((point.xMm - start.xMm) * dx + (point.yMm - start.yMm) * dy) / lengthSq)
  );
  const closestX = start.xMm + t * dx;
  const closestY = start.yMm + t * dy;
  return Math.hypot(point.xMm - closestX, point.yMm - closestY);
}

function isPcbNetFullyRouted(
  net: PcbLayoutResult['nets'][number],
  layout: Omit<PcbLayoutResult, 'drc'>
): boolean {
  if (net.padIds.length < 2) return true;

  const padsById = new Map<string, PcbPad>();
  for (const footprint of layout.footprints) {
    for (const pad of footprint.pads) padsById.set(pad.id, pad);
  }
  const pads = net.padIds.map((id) => padsById.get(id));
  if (pads.some((pad) => !pad)) return false;

  const traces = layout.traces.filter(
    (trace) => trace.netName === net.netName && trace.points.length >= 2
  );
  if (traces.length === 0) return false;

  const parent = new Map<string, string>();
  const find = (id: string): string => {
    const p = parent.get(id) ?? id;
    if (p === id) return id;
    const root = find(p);
    parent.set(id, root);
    return root;
  };
  const add = (id: string) => {
    if (!parent.has(id)) parent.set(id, id);
  };
  const union = (a: string, b: string) => {
    add(a);
    add(b);
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) parent.set(rootB, rootA);
  };
  const pointKey = (layer: PcbCopperLayer, point: { xMm: number; yMm: number }) =>
    `${layer}:${point.xMm.toFixed(3)}:${point.yMm.toFixed(3)}`;

  for (const trace of traces) {
    for (let i = 1; i < trace.points.length; i++) {
      union(
        pointKey(trace.layer, trace.points[i - 1]),
        pointKey(trace.layer, trace.points[i])
      );
    }
  }

  // A plated via connects the same copper coordinate on both board layers.
  for (const via of layout.vias.filter((item) => item.netName === net.netName)) {
    const topKey = pointKey('F.Cu', via);
    const bottomKey = pointKey('B.Cu', via);
    union(topKey, bottomKey);

    // Imported tracks may pass through a via without listing it as a polyline
    // vertex. Join only the via's own net and layer when the copper overlaps.
    for (const trace of traces) {
      for (let i = 1; i < trace.points.length; i++) {
        if (
          pointToSegmentDistanceMm(via, trace.points[i - 1], trace.points[i]) <=
          via.outerDiaMm / 2 + trace.widthMm / 2 + 0.03
        ) {
          union(pointKey(trace.layer, trace.points[0]), pointKey(trace.layer, via));
        }
      }
    }
  }

  const padRoots: string[] = [];
  for (const pad of pads as PcbPad[]) {
    const padNode = `PAD:${pad.id}`;
    add(padNode);
    const padRadius = Math.max(pad.widthMm, pad.heightMm) / 2;
    let connected = false;

    for (const trace of traces) {
      // Surface-mount pads are copper-accessible only from the top layer.
      if (pad.drillMm === 0 && trace.layer !== 'F.Cu') continue;
      for (let i = 1; i < trace.points.length; i++) {
        const distance = pointToSegmentDistanceMm(
          pad,
          trace.points[i - 1],
          trace.points[i]
        );
        if (distance <= padRadius + trace.widthMm / 2 + 0.03) {
          union(padNode, pointKey(trace.layer, trace.points[0]));
          connected = true;
          break;
        }
      }
      // Plated through-hole pads can join copper on both board layers, so
      // continue checking tracks after the first contact. SMD pads are
      // restricted to F.Cu by the layer guard above.
    }

    if (!connected) return false;
    padRoots.push(padNode);
  }

  const connectedRoot = find(padRoots[0]);
  return padRoots.every((padNode) => find(padNode) === connectedRoot);
}

function pointInsideOutlineSet(
  point: { xMm: number; yMm: number },
  loops: PcbOutlineLoop[]
): boolean {
  let inside = false;
  for (const loop of loops) {
    const points = loop.points;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const a = points[i], b = points[j];
      const crosses = (a.yMm > point.yMm) !== (b.yMm > point.yMm) &&
        point.xMm < ((b.xMm - a.xMm) * (point.yMm - a.yMm)) / ((b.yMm - a.yMm) || 1e-12) + a.xMm;
      if (crosses) inside = !inside;
    }
  }
  return inside;
}

function distanceToOutlineSet(
  point: { xMm: number; yMm: number },
  loops: PcbOutlineLoop[]
): number {
  let minimum = Number.POSITIVE_INFINITY;
  for (const loop of loops) {
    for (let i = 1; i < loop.points.length; i++) {
      minimum = Math.min(minimum, pointToSegmentDistanceMm(point, loop.points[i - 1], loop.points[i]));
    }
    if (loop.points.length > 2 &&
        Math.hypot(loop.points[0].xMm - loop.points[loop.points.length - 1].xMm,
          loop.points[0].yMm - loop.points[loop.points.length - 1].yMm) > 0.001) {
      minimum = Math.min(minimum, pointToSegmentDistanceMm(
        point, loop.points[loop.points.length - 1], loop.points[0]
      ));
    }
  }
  return minimum;
}

function samplePadBoundary(pad: PcbPad): Array<{ xMm: number; yMm: number }> {
  return padCopperBoundarySamples(pad);
}

export function runPcbDrc(
  layout: Omit<PcbLayoutResult, 'drc'>
): PcbDrcReport {
  const violations: PcbDrcViolation[] = [];
  let totalTraceLengthMm = 0;

  const footprintById = new Map(layout.footprints.map((fp) => [fp.compId, fp]));
  for (const pin of layout.unmappedPins ?? []) {
    const footprint = footprintById.get(pin.componentId);
    violations.push({
      id: `drc_unmapped_${pin.id}`,
      severity: 'error',
      ruleCode: 'UNMAPPED_PIN',
      message: `Cannot map schematic port ${pin.componentName}.${pin.portLabel} to a physical PCB pad (connection ${pin.connectionId}).`,
      xMm: footprint?.xMm ?? layout.config.widthMm / 2,
      yMm: footprint?.yMm ?? layout.config.heightMm / 2,
    });
  }

  for (const trk of layout.traces) {
    for (let i = 0; i < trk.points.length - 1; i++) {
      const a = trk.points[i];
      const b = trk.points[i + 1];
      totalTraceLengthMm += Math.hypot(b.xMm - a.xMm, b.yMm - a.yMm);
    }
  }

  // Imported copper must also respect the board-edge keep-in, not only pad centers.
  for (const trace of layout.traces) {
    const edgeClearance = layout.config.clearanceMinMm + trace.widthMm / 2;
    for (let i = 1; i < trace.points.length; i++) {
      const a = trace.points[i - 1], b = trace.points[i];
      const minimumX = Math.min(a.xMm, b.xMm), maximumX = Math.max(a.xMm, b.xMm);
      const minimumY = Math.min(a.yMm, b.yMm), maximumY = Math.max(a.yMm, b.yMm);
      if (
        minimumX < edgeClearance || minimumY < edgeClearance ||
        maximumX > layout.config.widthMm - edgeClearance ||
        maximumY > layout.config.heightMm - edgeClearance
      ) {
        violations.push({
          id: `drc_edge_track_${trace.id}_${i}`,
          severity: 'error',
          ruleCode: 'EDGE_DIST',
          message: `Track ${trace.id} violates board-edge copper keep-in.`,
          xMm: (a.xMm + b.xMm) / 2,
          yMm: (a.yMm + b.yMm) / 2,
        });
      }
    }
  }

  // Check the actual rotated pad extents against the board-edge keep-in distance.
  for (const fp of layout.footprints) {
    for (const pad of fp.pads) {
      const angle = ((pad.rotationDeg ?? fp.rotationDeg ?? 0) * Math.PI) / 180;
      const halfW = pad.widthMm / 2, halfH = pad.heightMm / 2;
      const extentX = Math.abs(Math.cos(angle)) * halfW + Math.abs(Math.sin(angle)) * halfH;
      const extentY = Math.abs(Math.sin(angle)) * halfW + Math.abs(Math.cos(angle)) * halfH;
      if (
        pad.xMm - extentX < 1.5 ||
        pad.yMm - extentY < 1.5 ||
        pad.xMm + extentX > layout.config.widthMm - 1.5 ||
        pad.yMm + extentY > layout.config.heightMm - 1.5
      ) {
        violations.push({
          id: `drc_edge_${pad.id}`,
          severity: 'error',
          ruleCode: 'EDGE_DIST',
          message: `Pad ${fp.designator}:${pad.portLabel} copper outline is closer than 1.5 mm to board edge.`,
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

  // If KiCad supplied a non-rectangular outline, validate actual copper geometry
  // against the closed Edge.Cuts loops instead of trusting only the bounding box.
  if (layout.boardOutlineLoops?.length) {
    for (const trace of layout.traces) {
      const edgeClearance = layout.config.clearanceMinMm + trace.widthMm / 2;
      for (let index = 1; index < trace.points.length; index++) {
        const a = trace.points[index - 1], b = trace.points[index];
        const length = Math.hypot(b.xMm - a.xMm, b.yMm - a.yMm);
        const samples = Math.max(1, Math.ceil(length / 0.5));
        let failed = false;
        for (let sample = 0; sample <= samples; sample++) {
          const t = sample / samples;
          const point = {
            xMm: a.xMm + (b.xMm - a.xMm) * t,
            yMm: a.yMm + (b.yMm - a.yMm) * t,
          };
          if (
            !pointInsideOutlineSet(point, layout.boardOutlineLoops) ||
            distanceToOutlineSet(point, layout.boardOutlineLoops) < edgeClearance
          ) {
            failed = true;
            break;
          }
        }
        if (failed) {
          violations.push({
            id: `drc_custom_outline_track_${trace.id}_${index}`,
            severity: 'error',
            ruleCode: 'EDGE_DIST',
            message: `Track ${trace.id} violates custom Edge.Cuts copper clearance.`,
            xMm: (a.xMm + b.xMm) / 2,
            yMm: (a.yMm + b.yMm) / 2,
          });
        }
      }
    }
    for (const footprint of layout.footprints) {
      for (const pad of footprint.pads) {
        const clearance = 1.5;
        const failed = samplePadBoundary(pad).some((point) =>
          !pointInsideOutlineSet(point, layout.boardOutlineLoops!) ||
          distanceToOutlineSet(point, layout.boardOutlineLoops!) < clearance
        );
        if (failed) {
          violations.push({
            id: `drc_custom_outline_pad_${pad.id}`,
            severity: 'error',
            ruleCode: 'EDGE_DIST',
            message: `Pad ${footprint.designator}:${pad.portLabel} violates custom Edge.Cuts copper clearance.`,
            xMm: pad.xMm,
            yMm: pad.yMm,
          });
        }
      }
    }
    for (const via of layout.vias) {
      const edgeClearance = via.outerDiaMm / 2 + layout.config.clearanceMinMm;
      if (
        !pointInsideOutlineSet(via, layout.boardOutlineLoops) ||
        distanceToOutlineSet(via, layout.boardOutlineLoops) < edgeClearance
      ) {
        violations.push({
          id: `drc_custom_outline_via_${via.id}`,
          severity: 'error',
          ruleCode: 'EDGE_DIST',
          message: `Via ${via.id} violates custom Edge.Cuts copper clearance.`,
          xMm: via.xMm,
          yMm: via.yMm,
        });
      }
    }
    for (const hole of layout.mountingHoles) {
      const edgeClearance = hole.drillDiaMm / 2 + 1.5;
      if (
        !pointInsideOutlineSet(hole, layout.boardOutlineLoops) ||
        distanceToOutlineSet(hole, layout.boardOutlineLoops) < edgeClearance
      ) {
        violations.push({
          id: `drc_custom_outline_hole_${hole.id}`,
          severity: 'error',
          ruleCode: 'EDGE_DIST',
          message: `Mounting hole ${hole.id} violates custom Edge.Cuts drill clearance.`,
          xMm: hole.xMm,
          yMm: hole.yMm,
        });
      }
    }
  }

  // Mounting holes are non-plated mechanical keepouts on both copper layers.
  for (const hole of layout.mountingHoles) {
    const holeRadius = hole.drillDiaMm / 2;
    const holeEdgeClearance = 1.5;
    if (
      hole.xMm - holeRadius < holeEdgeClearance ||
      hole.yMm - holeRadius < holeEdgeClearance ||
      hole.xMm + holeRadius > layout.config.widthMm - holeEdgeClearance ||
      hole.yMm + holeRadius > layout.config.heightMm - holeEdgeClearance
    ) {
      violations.push({
        id: `drc_hole_edge_${hole.id}`,
        severity: 'error',
        ruleCode: 'EDGE_DIST',
        message: `Mounting hole ${hole.id} violates the 1.5 mm board-edge drill clearance.`,
        xMm: hole.xMm,
        yMm: hole.yMm,
      });
    }
    const keepoutRadius = hole.annularDiaMm / 2;
    for (const footprint of layout.footprints) {
      for (const pad of footprint.pads) {
        const copperGap = pointToPadCopperDistance(hole, {
          xMm: pad.xMm, yMm: pad.yMm, shape: pad.shape,
          widthMm: pad.widthMm, heightMm: pad.heightMm, rotationDeg: pad.rotationDeg,
        }) - keepoutRadius;
        if (copperGap < layout.config.clearanceMinMm) {
          violations.push({
            id: `drc_hole_pad_${hole.id}_${pad.id}`,
            severity: 'error',
            ruleCode: 'COPPER_CLEARANCE',
            message: `Pad ${footprint.designator}:${pad.portLabel} violates mounting-hole keepout ${hole.id} (${copperGap.toFixed(2)} mm copper gap).`,
            xMm: hole.xMm,
            yMm: hole.yMm,
          });
        }
        if (pad.drillMm > 0 &&
            Math.hypot(hole.xMm - pad.xMm, hole.yMm - pad.yMm) <
              (hole.drillDiaMm + pad.drillMm) / 2 + 0.15) {
          violations.push({
            id: `drc_hole_drill_${hole.id}_${pad.id}`,
            severity: 'error',
            ruleCode: 'DRILL_OVERLAP',
            message: `Drill for pad ${footprint.designator}:${pad.portLabel} overlaps mounting hole ${hole.id}.`,
            xMm: (hole.xMm + pad.xMm) / 2,
            yMm: (hole.yMm + pad.yMm) / 2,
          });
        }
      }
    }
    for (const trace of layout.traces) {
      for (let i = 1; i < trace.points.length; i++) {
        const gap = pointToSegmentDistanceMm(hole, trace.points[i - 1], trace.points[i]) -
          keepoutRadius - trace.widthMm / 2;
        if (gap < layout.config.clearanceMinMm) {
          violations.push({
            id: `drc_hole_track_${hole.id}_${trace.id}_${i}`,
            severity: 'error',
            ruleCode: 'COPPER_CLEARANCE',
            message: `Track ${trace.id} violates mounting-hole keepout ${hole.id} (${gap.toFixed(2)} mm copper gap).`,
            xMm: hole.xMm,
            yMm: hole.yMm,
          });
        }
      }
    }
    for (const via of layout.vias) {
      const centerDistance = Math.hypot(hole.xMm - via.xMm, hole.yMm - via.yMm);
      const gap = centerDistance - keepoutRadius - via.outerDiaMm / 2;
      if (gap < layout.config.clearanceMinMm) {
        violations.push({
          id: `drc_hole_via_${hole.id}_${via.id}`,
          severity: 'error',
          ruleCode: 'COPPER_CLEARANCE',
          message: `Via ${via.id} violates mounting-hole keepout ${hole.id} (${gap.toFixed(2)} mm copper gap).`,
          xMm: hole.xMm,
          yMm: hole.yMm,
        });
      }
      if (centerDistance < (hole.drillDiaMm + via.drillDiaMm) / 2) {
        violations.push({
          id: `drc_hole_via_drill_${hole.id}_${via.id}`,
          severity: 'error',
          ruleCode: 'DRILL_OVERLAP',
          message: `Drill for via ${via.id} overlaps mounting hole ${hole.id}.`,
          xMm: (hole.xMm + via.xMm) / 2,
          yMm: (hole.yMm + via.yMm) / 2,
        });
      }
    }
  }

  // Use the board's fabrication profile when supplied; legacy boards retain the
  // conservative 0.15 mm default. This is a configurable project rule, not a
  // universal board-house guarantee.
  const configuredAnnularRing = layout.config.minAnnularRingMm;
  const minAnnularRingMm = Number.isFinite(configuredAnnularRing) && configuredAnnularRing! >= 0
    ? configuredAnnularRing!
    : 0.15;
  for (const via of layout.vias) {
    const ring = (via.outerDiaMm - via.drillDiaMm) / 2;
    if (ring + 1e-9 < minAnnularRingMm) {
      violations.push({
        id: `drc_annular_via_${via.id}`,
        severity: 'error',
        ruleCode: 'ANNULAR_RING',
        message: `Via ${via.id} has ${ring.toFixed(3)} mm radial annular ring; minimum is ${minAnnularRingMm.toFixed(2)} mm.`,
        xMm: via.xMm,
        yMm: via.yMm,
      });
    }
  }
  for (const footprint of layout.footprints) {
    for (const pad of footprint.pads) {
      if (pad.drillMm <= 0) continue;
      const ring = (Math.min(pad.widthMm, pad.heightMm) - pad.drillMm) / 2;
      if (ring + 1e-9 < minAnnularRingMm) {
        violations.push({
          id: `drc_annular_pad_${pad.id}`,
          severity: 'error',
          ruleCode: 'ANNULAR_RING',
          message: `Pad ${footprint.designator}:${pad.portLabel} has ${ring.toFixed(3)} mm minimum radial annular ring; minimum is ${minAnnularRingMm.toFixed(2)} mm.`,
          xMm: pad.xMm,
          yMm: pad.yMm,
        });
      }
    }
  }

  // Check for overlapping plated drill hits between pads and vias.
  const drilledPads = layout.footprints.flatMap((footprint) => footprint.pads
    .filter((pad) => pad.drillMm > 0)
    .map((pad) => ({ ...pad, designator: footprint.designator })));
  const addDrillOverlap = (
    id: string, description: string,
    a: { xMm: number; yMm: number; drillMm: number },
    b: { xMm: number; yMm: number; drillMm: number }
  ) => {
    if (Math.hypot(a.xMm - b.xMm, a.yMm - b.yMm) >= (a.drillMm + b.drillMm) / 2) return;
    violations.push({
      id,
      severity: 'error',
      ruleCode: 'DRILL_OVERLAP',
      message: description,
      xMm: (a.xMm + b.xMm) / 2,
      yMm: (a.yMm + b.yMm) / 2,
    });
  };
  for (let i = 0; i < layout.mountingHoles.length; i++) {
    for (let j = i + 1; j < layout.mountingHoles.length; j++) {
      const a = layout.mountingHoles[i], b = layout.mountingHoles[j];
      addDrillOverlap(
        `drc_drill_hole_${a.id}_${b.id}`,
        `Mounting-hole drills ${a.id} and ${b.id} overlap.`,
        { xMm: a.xMm, yMm: a.yMm, drillMm: a.drillDiaMm },
        { xMm: b.xMm, yMm: b.yMm, drillMm: b.drillDiaMm }
      );
    }
  }
  for (let i = 0; i < drilledPads.length; i++) {
    for (let j = i + 1; j < drilledPads.length; j++) {
      const a = drilledPads[i], b = drilledPads[j];
      addDrillOverlap(
        `drc_drill_pad_${a.id}_${b.id}`,
        `Drilled pads ${a.designator}:${a.portLabel} and ${b.designator}:${b.portLabel} overlap.`,
        a, b
      );
    }
    for (const via of layout.vias) {
      addDrillOverlap(
        `drc_drill_pad_via_${drilledPads[i].id}_${via.id}`,
        `Drill for via ${via.id} overlaps pad ${drilledPads[i].designator}:${drilledPads[i].portLabel}.`,
        drilledPads[i],
        { xMm: via.xMm, yMm: via.yMm, drillMm: via.drillDiaMm }
      );
    }
  }
  for (let i = 0; i < layout.vias.length; i++) {
    for (let j = i + 1; j < layout.vias.length; j++) {
      const a = layout.vias[i], b = layout.vias[j];
      addDrillOverlap(
        `drc_drill_via_${a.id}_${b.id}`,
        `Drills for vias ${a.id} and ${b.id} overlap.`,
        { xMm: a.xMm, yMm: a.yMm, drillMm: a.drillDiaMm },
        { xMm: b.xMm, yMm: b.yMm, drillMm: b.drillDiaMm }
      );
    }
  }

  // Keep copper diagnostics as an independent post-route check. The autorouter avoids known
  // obstacles, but this final pass catches geometry/model gaps before fabrication export.
  violations.push(...findPcbCopperClearanceWarnings(layout));

  const totalNetCount = layout.nets.length;
  // Connectivity is expensive (it builds a DSU over copper geometry), so
  // evaluate it once per net and reuse the result for both metrics and DRC.
  const routedStatusByNet = new Map(
    layout.nets.map((net) => [net.netName, isPcbNetFullyRouted(net, layout)] as const)
  );
  const routedNetCount = [...routedStatusByNet.values()].filter(Boolean).length;

  for (const net of layout.nets) {
    if (routedStatusByNet.get(net.netName)) continue;
    const firstPad = layout.footprints
      .flatMap((fp) => fp.pads)
      .find((pad) => net.padIds.includes(pad.id));
    violations.push({
      id: `drc_unrouted_${net.netName}`,
      severity: 'error',
      ruleCode: 'UNROUTED_NET',
      message: `Net ${net.netName} is not electrically continuous across all ${net.padIds.length} assigned pads.`,
      xMm: firstPad?.xMm ?? layout.config.widthMm / 2,
      yMm: firstPad?.yMm ?? layout.config.heightMm / 2,
    });
  }

  const errorCount = violations.filter((v) => v.severity === 'error').length;
  const warningCount = violations.filter((v) => v.severity === 'warning').length;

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
 * Exports RS-274X copper, per-pad top/bottom solder masks, silkscreen and board outline,
 * separate plated/non-plated Excellon drill files, and Pick-and-Place centroid data.
 */
export function assertPcbLayoutExportEligible(layout: PcbLayoutResult): void {
  if (layout.usingSyntheticFallback) {
    throw new Error(
      'Fabrication export blocked: layout is a synthetic demonstration board, not derived from a real schematic.'
    );
  }
  if ((layout.unmappedPins?.length ?? 0) > 0) {
    throw new Error(
      `Fabrication export blocked: ${layout.unmappedPins!.length} schematic pin(s) could not be mapped to physical pads.`
    );
  }
  if ((layout.fabricationBlockers?.length ?? 0) > 0) {
    throw new Error(
      `Fabrication export blocked: ${layout.fabricationBlockers!.join(' ')}`
    );
  }
  if (!layout.drc.passed || layout.drc.errorCount > 0) {
    throw new Error(
      `Fabrication export blocked: DRC failed with ${layout.drc.errorCount} error(s).`
    );
  }
  const copperClearanceIssues = layout.drc.violations.filter(
    (violation) => violation.ruleCode === 'COPPER_CLEARANCE'
  );
  if (copperClearanceIssues.length > 0) {
    throw new Error(
      `Fabrication export blocked: ${copperClearanceIssues.length} copper-clearance violation(s) must be resolved before manufacturing.`
    );
  }
}

export function exportGerberBundle(layout: PcbLayoutResult): GerberFileArtifact[] {
  assertPcbLayoutExportEligible(layout);
  // Assign a distinct aperture to every actual trace width.
  const uniqueWidths = Array.from(
    new Set(layout.traces.map((trace) => Number(trace.widthMm.toFixed(3))))
  ).sort((a, b) => a - b);
  const traceApertureMap = new Map<string, number>();
  uniqueWidths.forEach((width, index) => traceApertureMap.set(width.toFixed(3), 10 + index));
  const padApertureKey = (pad: PcbPad) =>
    `${pad.shape}:${Number(pad.widthMm.toFixed(3)).toFixed(3)}:${Number(pad.heightMm.toFixed(3)).toFixed(3)}`;
  const uniquePadApertures = Array.from(new Map(
    layout.footprints.flatMap((fp) => fp.pads).map((pad) => [padApertureKey(pad), {
      key: padApertureKey(pad),
      shape: pad.shape,
      widthMm: pad.widthMm,
      heightMm: pad.heightMm,
    }])
  ).values());
  const padApertureMap = new Map(uniquePadApertures.map((pad, index) => [pad.key, 10 + uniqueWidths.length + index]));
  const D_VIA = 10 + uniqueWidths.length + uniquePadApertures.length;

  const buildCopperGerber = (layer: PcbCopperLayer, ext: string, desc: string): GerberFileArtifact => {
    const lines: string[] = [
      `G04 MechaSim Ultiboard RS-274X Gerber — ${desc}*`,
      `G04 Board: ${layout.config.boardName} (${layout.config.widthMm}x${layout.config.heightMm} mm)*`,
      `%FSLAX24Y24*%`,
      `%MOMM*%`,
      `%LPD*%`,
    ];
    for (const [width, dCode] of traceApertureMap) {
      lines.push(`%ADD${dCode}C,${width}*%`);
    }
    for (const pad of uniquePadApertures) {
      const dCode = padApertureMap.get(pad.key)!;
      const width = Number(pad.widthMm.toFixed(3)).toFixed(3);
      const height = Number(pad.heightMm.toFixed(3)).toFixed(3);
      const shapeCode = pad.shape === 'rect' ? 'R' : pad.shape === 'oval' ? 'O' : 'C';
      const dimensions = shapeCode === 'C' ? Number(Math.max(pad.widthMm, pad.heightMm).toFixed(3)).toFixed(3) : `${width}X${height}`;
      lines.push(`%ADD${dCode}${shapeCode},${dimensions}*%`);
    }
    lines.push(`%ADD${D_VIA}C,${layout.config.viaOuterMm.toFixed(3)}*%`);
    const D_ZONE = D_VIA + 1;
    if ((layout.copperZones ?? []).some((zone) => zone.layer === layer)) {
      lines.push(`%ADD${D_ZONE}C,0.100*%`);
    }

    // Flash pads using each pad's actual copper aperture and orientation.
    for (const fp of layout.footprints) {
      for (const pad of fp.pads) {
        // SMD pads only on F.Cu
        if (pad.drillMm === 0 && layer !== 'F.Cu') continue;
        const dCode = padApertureMap.get(padApertureKey(pad));
        if (dCode === undefined) throw new Error(`Missing Gerber aperture for pad ${pad.id}.`);
        lines.push(`D${dCode}*`);
        const rotation = ((pad.rotationDeg ?? fp.rotationDeg ?? 0) % 360 + 360) % 360;
        if (pad.shape !== 'circle' && rotation !== 0) {
          lines.push(`%LR${rotation}*%`);
          // Layer rotation affects both the aperture and its coordinates. Emit
          // the inverse-rotated center so the flash remains at the pad's world
          // position while its rectangular/obround aperture rotates in place.
          const angle = (rotation * Math.PI) / 180;
          const localX = pad.xMm * Math.cos(angle) + pad.yMm * Math.sin(angle);
          const localY = -pad.xMm * Math.sin(angle) + pad.yMm * Math.cos(angle);
          lines.push(`X${mmToGerberCoord(localX)}Y${mmToGerberCoord(localY)}D03*`);
          lines.push('%LR0*%');
        } else {
          lines.push(`X${mmToGerberCoord(pad.xMm)}Y${mmToGerberCoord(pad.yMm)}D03*`);
        }
      }
    }

    // Flash vias
    for (const via of layout.vias) {
      lines.push(`D${D_VIA}*`);
      lines.push(`X${mmToGerberCoord(via.xMm)}Y${mmToGerberCoord(via.yMm)}D03*`);
    }

    // Draw copper traces on this layer
    for (const trk of layout.traces) {
      if (trk.layer !== layer || trk.points.length < 2) continue;
      const widthKey = Number(trk.widthMm.toFixed(3)).toFixed(3);
      const dCode = traceApertureMap.get(widthKey);
      if (dCode === undefined) throw new Error(`Missing Gerber aperture for trace width ${widthKey} mm.`);
      lines.push(`D${dCode}*`);
      lines.push(
        `X${mmToGerberCoord(trk.points[0].xMm)}Y${mmToGerberCoord(trk.points[0].yMm)}D02*`
      );
      for (let i = 1; i < trk.points.length; i++) {
        lines.push(
          `X${mmToGerberCoord(trk.points[i].xMm)}Y${mmToGerberCoord(trk.points[i].yMm)}D01*`
        );
      }
    }

    // KiCad filled_polygon islands already encode the final zone copper shape,
    // including clearances and generated thermal spokes. Emit each island as
    // an RS-274X region rather than approximating it with an aperture stroke.
    for (const zone of layout.copperZones ?? []) {
      if (zone.layer !== layer || zone.points.length < 3) continue;
      const points = zone.points;
      lines.push(`D${D_ZONE}*`, 'G36*');
      lines.push(`X${mmToGerberCoord(points[0].xMm)}Y${mmToGerberCoord(points[0].yMm)}D02*`);
      for (let index = 1; index < points.length; index++) {
        lines.push(`X${mmToGerberCoord(points[index].xMm)}Y${mmToGerberCoord(points[index].yMm)}D01*`);
      }
      const first = points[0], last = points[points.length - 1];
      if (Math.hypot(last.xMm - first.xMm, last.yMm - first.yMm) > 0.001) {
        lines.push(`X${mmToGerberCoord(first.xMm)}Y${mmToGerberCoord(first.yMm)}D01*`);
      }
      lines.push('G37*');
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
    const angle = (-fp.rotationDeg * Math.PI) / 180;
    const corners = [
      [-fp.widthMm / 2, -fp.heightMm / 2],
      [fp.widthMm / 2, -fp.heightMm / 2],
      [fp.widthMm / 2, fp.heightMm / 2],
      [-fp.widthMm / 2, fp.heightMm / 2],
    ].map(([localX, localY]) => ({
      xMm: fp.xMm + localX * Math.cos(angle) - localY * Math.sin(angle),
      yMm: fp.yMm + localX * Math.sin(angle) + localY * Math.cos(angle),
    }));
    silkLines.push(`X${mmToGerberCoord(corners[0].xMm)}Y${mmToGerberCoord(corners[0].yMm)}D02*`);
    for (let index = 1; index <= corners.length; index++) {
      const corner = corners[index % corners.length];
      silkLines.push(`X${mmToGerberCoord(corner.xMm)}Y${mmToGerberCoord(corner.yMm)}D01*`);
    }
  }
  silkLines.push('M02*');
  const silkContent = silkLines.join('\n');

  // Solder-mask openings follow each copper pad's real shape and dimensions.
  // A 0.10 mm expansion is applied per side; SMD pads are top-side only,
  // while through-hole pads expose both sides.
  const buildSolderMaskGerber = (layer: 'F.Mask' | 'B.Mask'): GerberFileArtifact => {
    const maskPads = layout.footprints.flatMap((fp) => fp.pads
      .filter((pad) => pad.drillMm > 0 || layer === 'F.Mask')
      .map((pad) => ({
        ...pad,
        widthMm: pad.widthMm + 0.2,
        heightMm: pad.heightMm + 0.2,
      })));
    const key = (pad: PcbPad) => `${pad.shape}:${pad.widthMm.toFixed(3)}:${pad.heightMm.toFixed(3)}`;
    const apertures = Array.from(new Map(maskPads.map((pad) => [key(pad), {
      key: key(pad), shape: pad.shape, widthMm: pad.widthMm, heightMm: pad.heightMm,
    }])).values());
    const dCodes = new Map(apertures.map((pad, index) => [pad.key, index + 10]));
    const lines = [
      `G04 MechaSim Ultiboard RS-274X Gerber — ${layer === 'F.Mask' ? 'Top' : 'Bottom'} Solder Mask (${layer})*`,
      '%FSLAX24Y24*%', '%MOMM*%', '%LPD*%',
    ];
    for (const aperture of apertures) {
      const code = aperture.shape === 'rect' ? 'R' : aperture.shape === 'oval' ? 'O' : 'C';
      const dimensions = code === 'C'
        ? Math.max(aperture.widthMm, aperture.heightMm).toFixed(3)
        : `${aperture.widthMm.toFixed(3)}X${aperture.heightMm.toFixed(3)}`;
      lines.push(`%ADD${dCodes.get(aperture.key)}${code},${dimensions}*%`);
    }
    for (const pad of maskPads) {
      const rotation = ((pad.rotationDeg ?? 0) % 360 + 360) % 360;
      lines.push(`D${dCodes.get(key(pad))}*`);
      if (pad.shape !== 'circle' && rotation !== 0) {
        lines.push(`%LR${rotation}*%`);
        const angle = (rotation * Math.PI) / 180;
        const localX = pad.xMm * Math.cos(angle) + pad.yMm * Math.sin(angle);
        const localY = -pad.xMm * Math.sin(angle) + pad.yMm * Math.cos(angle);
        lines.push(`X${mmToGerberCoord(localX)}Y${mmToGerberCoord(localY)}D03*`);
        lines.push('%LR0*%');
      } else {
        lines.push(`X${mmToGerberCoord(pad.xMm)}Y${mmToGerberCoord(pad.yMm)}D03*`);
      }
    }
    lines.push('M02*');
    const content = lines.join('\n');
    return {
      filename: `${layout.config.boardName}_${layer === 'F.Mask' ? 'Top' : 'Bottom'}SolderMask.${layer === 'F.Mask' ? 'GTS' : 'GBS'}`,
      layerLabel: `${layer === 'F.Mask' ? 'Top' : 'Bottom'} Solder Mask (${layer})`,
      format: 'RS-274X',
      content,
      sizeBytes: content.length,
    };
  };

  // Board Outline (.GKO). Imported closed loops are preserved as drawn;
  // native MechaSim boards without imported geometry use the rectangular board.
  const outlineLines = [
    `G04 MechaSim Ultiboard RS-274X Gerber — Board Outline (Edge.Cuts)*`,
    '%FSLAX24Y24*%',
    '%MOMM*%',
    '%LPD*%',
    '%ADD10C,0.200*%',
    'D10*',
  ];
  const outlineLoops = layout.boardOutlineLoops?.length
    ? layout.boardOutlineLoops
    : [{
        id: 'board-rectangle',
        points: [
          { xMm: 0, yMm: 0 },
          { xMm: layout.config.widthMm, yMm: 0 },
          { xMm: layout.config.widthMm, yMm: layout.config.heightMm },
          { xMm: 0, yMm: layout.config.heightMm },
          { xMm: 0, yMm: 0 },
        ],
      }];
  for (const loop of outlineLoops) {
    if (loop.points.length < 3) continue;
    outlineLines.push(`X${mmToGerberCoord(loop.points[0].xMm)}Y${mmToGerberCoord(loop.points[0].yMm)}D02*`);
    for (let index = 1; index < loop.points.length; index++) {
      outlineLines.push(`X${mmToGerberCoord(loop.points[index].xMm)}Y${mmToGerberCoord(loop.points[index].yMm)}D01*`);
    }
    const first = loop.points[0], last = loop.points[loop.points.length - 1];
    if (Math.hypot(last.xMm - first.xMm, last.yMm - first.yMm) > 0.001) {
      outlineLines.push(`X${mmToGerberCoord(first.xMm)}Y${mmToGerberCoord(first.yMm)}D01*`);
    }
  }
  outlineLines.push('M02*');
  const outlineContent = outlineLines.join('\n');

  // Keep plated and non-plated holes in separate Excellon files.
  const platedDrills = [
    ...layout.footprints.flatMap((fp) => fp.pads.filter((pad) => pad.drillMm > 0).map((pad) => ({
      diameter: pad.drillMm, xMm: pad.xMm, yMm: pad.yMm,
    }))),
    ...layout.vias.map((via) => ({ diameter: via.drillDiaMm, xMm: via.xMm, yMm: via.yMm })),
  ];
  const nonPlatedDrills = layout.mountingHoles.map((hole) => ({
    diameter: hole.drillDiaMm, xMm: hole.xMm, yMm: hole.yMm,
  }));
  const buildDrillArtifact = (
    operations: Array<{ diameter: number; xMm: number; yMm: number }>,
    kind: 'PTH' | 'NPTH'
  ): GerberFileArtifact => {
    const diameters = Array.from(new Set(
      operations.map((item) => Number(item.diameter.toFixed(3)).toFixed(3))
    )).sort((a, b) => Number(a) - Number(b));
    const tools = new Map(diameters.map((diameter, index) => [diameter, index + 1]));
    const lines = [
      'M48',
      `; MechaSim Ultiboard ${kind} Excellon NC Drill File`,
      'METRIC,TZ',
      ...diameters.map((diameter, index) => `T${String(index + 1).padStart(2, '0')}C${diameter}`),
      '%', 'G90', 'G05',
    ];
    for (const operation of operations) {
      const tool = tools.get(Number(operation.diameter.toFixed(3)).toFixed(3));
      if (!tool) continue;
      lines.push(`T${String(tool).padStart(2, '0')}`);
      lines.push(`X${operation.xMm.toFixed(3)}Y${operation.yMm.toFixed(3)}`);
    }
    lines.push('T00', 'M30');
    const content = lines.join('\n');
    return {
      filename: `${layout.config.boardName}_${kind}.DRL`,
      layerLabel: kind === 'PTH' ? 'Plated Through-Holes & Vias' : 'Non-Plated Mounting Holes',
      format: 'Excellon',
      content,
      sizeBytes: content.length,
    };
  };
  const pthDrillArtifact = buildDrillArtifact(platedDrills, 'PTH');
  const npthDrillArtifact = buildDrillArtifact(nonPlatedDrills, 'NPTH');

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
    buildSolderMaskGerber('F.Mask'),
    buildSolderMaskGerber('B.Mask'),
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
    pthDrillArtifact,
    npthDrillArtifact,
    {
      filename: `${layout.config.boardName}_PickAndPlace_CPL.csv`,
      layerLabel: 'Pick & Place Centroid Assembly',
      format: 'CSV',
      content: cplContent,
      sizeBytes: cplContent.length,
    },
  ];
}
