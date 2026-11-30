import { CircuitComponent, CircuitConnection, CircuitData } from '../../types/circuit';
import { SYMBOL_MAP } from '../../symbols/catalog';
import {
  SExprNode,
  extractUnifiedEcadGraph,
  findAllSExprChildren,
  findSExprChild,
  getComponentElectricalValue,
  instantiateCatalogComponent,
  normalizeComponentPortLabel,
  parseEngineeringValue,
  parseSExpr,
} from './ecadNetlist';

export interface KiCadPinDef {
  portId: string; // Matches RoboSim SYMBOL_MAP port label
  number: string; // KiCad pin number ("1", "2", ...)
  name: string; // Displayed pin label ("A1", "I0.0", "Q0.0")
  x: number; // Symbol-local mm (Y-UP)
  y: number; // Symbol-local mm (Y-UP)
  angle: 0 | 90 | 180 | 270; // Direction pin points TOWARD symbol body
  length: number; // Standard 2.54 mm
  elecType: 'passive' | 'input' | 'output' | 'power_in' | 'bidirectional';
}

export interface KiCadSymbolDef {
  libId: string; // e.g., "FluidSim:Solenoid_Coil"
  refPrefix: string; // e.g., "Y", "S", "K", "PLC"
  isPower?: boolean;
  graphicsSExpr: string;
  pins: KiCadPinDef[];
}

export interface KiCadExportOptions {
  pxPerMm?: number;
  includePwrFlags?: boolean;
}

export interface KiCadExportResult {
  content: string;
  filename: string;
  symbolCount: number;
  wireSegmentCount: number;
  junctionCount: number;
  filteredFluidCount: number;
}

export interface KiCadImportSummary {
  circuit: CircuitData;
  componentCount: number;
  connectionCount: number;
  warnings: string[];
}

export const KICAD_GRID_MM = 2.54;

export function snapToKiCadGrid(mm: number): number {
  return Number((Math.round(mm / KICAD_GRID_MM) * KICAD_GRID_MM).toFixed(4));
}

/**
 * Converts a symbol-local pin coordinate (Y-UP) into schematic-sheet coordinates (Y-DOWN).
 * Rotation follows KiCad's counter-clockwise degree convention.
 */
export function getKiCadPinWorldPos(
  symX: number,
  symY: number,
  symAngleDeg: number,
  pin: KiCadPinDef
): { x: number; y: number } {
  const rad = (symAngleDeg * Math.PI) / 180;
  const cos = Math.round(Math.cos(rad));
  const sin = Math.round(Math.sin(rad));

  const rx = pin.x * cos - pin.y * sin;
  const ry = pin.x * sin + pin.y * cos;

  return {
    x: Number((symX + rx).toFixed(4)),
    y: Number((symY - ry).toFixed(4)), // Flip Y: symbol Y-UP -> sheet Y-DOWN
  };
}

/** Procedural 8/16-DI / 8/16-DO PLC block aligned strictly to 2.54 mm grid */
function buildPlc8i8oKiCadSymbol(ioCount: 8 | 16 = 8): KiCadSymbolDef {
  const pins: KiCadPinDef[] = [];
  const halfW = 10.16; // 8 grid units wide (20.32 mm)
  const topY = ioCount === 16 ? 22.86 : 12.7;

  pins.push(
    {
      portId: '24V',
      number: String(ioCount * 2 + 1),
      name: '+24V',
      x: 0,
      y: topY + 2.54,
      angle: 270,
      length: 2.54,
      elecType: 'power_in',
    },
    {
      portId: '0V',
      number: String(ioCount * 2 + 2),
      name: '0V',
      x: 0,
      y: -topY - 2.54,
      angle: 90,
      length: 2.54,
      elecType: 'power_in',
    }
  );

  for (let i = 0; i < ioCount; i++) {
    const y = Number((topY - 2.54 - i * 2.54).toFixed(4));
    const byte = Math.floor(i / 8);
    const bit = i % 8;
    pins.push({
      portId: `I${byte}.${bit}`,
      number: String(i + 1),
      name: `I${byte}.${bit}`,
      x: -halfW - 2.54,
      y,
      angle: 0,
      length: 2.54,
      elecType: 'input',
    });
    pins.push({
      portId: `Q${byte}.${bit}`,
      number: String(i + ioCount + 1),
      name: `Q${byte}.${bit}`,
      x: halfW + 2.54,
      y,
      angle: 180,
      length: 2.54,
      elecType: 'output',
    });
  }

  return {
    libId: ioCount === 16 ? 'FluidSim:PLC_16I16O' : 'FluidSim:PLC_8I8O',
    refPrefix: 'PLC',
    graphicsSExpr: `(rectangle (start ${-halfW} ${topY}) (end ${halfW} ${-topY}) (stroke (width 0.254) (type default)) (fill (type background)))`,
    pins,
  };
}

const PWR_FLAG_SYMBOL: KiCadSymbolDef = {
  libId: 'power:PWR_FLAG',
  refPrefix: '#FLG',
  isPower: true,
  graphicsSExpr: `(polyline (pts (xy 0 0) (xy 0 1.27) (xy -1.016 2.286) (xy 0 3.302) (xy 1.016 2.286) (xy 0 1.27)) (stroke (width 0.254) (type default)) (fill (type none)))`,
  pins: [
    {
      portId: 'pwr',
      number: '1',
      name: 'pwr',
      x: 0,
      y: 0,
      angle: 90,
      length: 0,
      elecType: 'output',
    },
  ],
};

/** Self-contained KiCad 8/9 symbol registry mapped to RoboSim catalog types */
export const KICAD_SYMBOL_LIBRARY: Record<string, KiCadSymbolDef> = {
  rail_24v: {
    libId: 'power:+24V',
    refPrefix: '#PWR',
    isPower: true,
    graphicsSExpr: `
      (polyline (pts (xy -0.762 1.27) (xy 0 2.54) (xy 0.762 1.27)) (stroke (width 0.254) (type default)) (fill (type none)))
      (polyline (pts (xy 0 0) (xy 0 2.54)) (stroke (width 0.254) (type default)) (fill (type none)))`,
    pins: [
      { portId: 'T1', number: '1', name: '+24V', x: 0, y: 0, angle: 90, length: 0, elecType: 'power_in' },
    ],
  },
  rail_0v: {
    libId: 'power:GND',
    refPrefix: '#PWR',
    isPower: true,
    graphicsSExpr: `(polyline (pts (xy 0 0) (xy 0 -1.27) (xy 1.27 -1.27) (xy 0 -2.54) (xy -1.27 -1.27) (xy 0 -1.27)) (stroke (width 0.254) (type default)) (fill (type none)))`,
    pins: [
      { portId: 'T1', number: '1', name: 'GND', x: 0, y: 0, angle: 270, length: 0, elecType: 'power_in' },
    ],
  },
  ground: {
    libId: 'power:GND',
    refPrefix: '#PWR',
    isPower: true,
    graphicsSExpr: `(polyline (pts (xy 0 0) (xy 0 -1.27) (xy 1.27 -1.27) (xy 0 -2.54) (xy -1.27 -1.27) (xy 0 -1.27)) (stroke (width 0.254) (type default)) (fill (type none)))`,
    pins: [
      { portId: 'G', number: '1', name: 'GND', x: 0, y: 0, angle: 270, length: 0, elecType: 'power_in' },
    ],
  },
  dc_supply: {
    libId: 'Device:Battery',
    refPrefix: 'V',
    graphicsSExpr: `
      (circle (center 0 0) (radius 2.54) (stroke (width 0.254) (type default)) (fill (type background)))
      (polyline (pts (xy -1.016 1.016) (xy 1.016 1.016)) (stroke (width 0.254) (type default)) (fill (type none)))
      (polyline (pts (xy 0 1.778) (xy 0 0.254)) (stroke (width 0.254) (type default)) (fill (type none)))
      (polyline (pts (xy -1.016 -1.016) (xy 1.016 -1.016)) (stroke (width 0.254) (type default)) (fill (type none)))`,
    pins: [
      { portId: '+', number: '1', name: '+', x: 0, y: 5.08, angle: 270, length: 2.54, elecType: 'passive' },
      { portId: '-', number: '2', name: '-', x: 0, y: -5.08, angle: 90, length: 2.54, elecType: 'passive' },
    ],
  },
  battery: {
    libId: 'Device:Battery_Cell',
    refPrefix: 'BT',
    graphicsSExpr: `
      (polyline (pts (xy -2.032 0.762) (xy 2.032 0.762)) (stroke (width 0.254) (type default)) (fill (type none)))
      (polyline (pts (xy -1.016 -0.762) (xy 1.016 -0.762)) (stroke (width 0.508) (type default)) (fill (type none)))`,
    pins: [
      { portId: '+', number: '1', name: '+', x: 0, y: 5.08, angle: 270, length: 2.54, elecType: 'passive' },
      { portId: '-', number: '2', name: '-', x: 0, y: -5.08, angle: 90, length: 2.54, elecType: 'passive' },
    ],
  },
  resistor: {
    libId: 'Device:R',
    refPrefix: 'R',
    graphicsSExpr: `(rectangle (start -2.54 1.016) (end 2.54 -1.016) (stroke (width 0.254) (type default)) (fill (type none)))`,
    pins: [
      { portId: '1', number: '1', name: '~', x: -5.08, y: 0, angle: 0, length: 2.54, elecType: 'passive' },
      { portId: '2', number: '2', name: '~', x: 5.08, y: 0, angle: 180, length: 2.54, elecType: 'passive' },
    ],
  },
  capacitor: {
    libId: 'Device:C',
    refPrefix: 'C',
    graphicsSExpr: `
      (polyline (pts (xy -0.762 2.032) (xy -0.762 -2.032)) (stroke (width 0.381) (type default)) (fill (type none)))
      (polyline (pts (xy 0.762 2.032) (xy 0.762 -2.032)) (stroke (width 0.381) (type default)) (fill (type none)))`,
    pins: [
      { portId: '+', number: '1', name: '~', x: -5.08, y: 0, angle: 0, length: 2.54, elecType: 'passive' },
      { portId: '-', number: '2', name: '~', x: 5.08, y: 0, angle: 180, length: 2.54, elecType: 'passive' },
    ],
  },
  inductor: {
    libId: 'Device:L',
    refPrefix: 'L',
    graphicsSExpr: `(rectangle (start -2.54 1.27) (end 2.54 -1.27) (stroke (width 0.254) (type default)) (fill (type background)))`,
    pins: [
      { portId: '1', number: '1', name: '1', x: -5.08, y: 0, angle: 0, length: 2.54, elecType: 'passive' },
      { portId: '2', number: '2', name: '2', x: 5.08, y: 0, angle: 180, length: 2.54, elecType: 'passive' },
    ],
  },
  diode: {
    libId: 'Device:D',
    refPrefix: 'D',
    graphicsSExpr: `
      (polyline (pts (xy -1.27 1.27) (xy -1.27 -1.27) (xy 1.27 0) (xy -1.27 1.27)) (stroke (width 0.254) (type default)) (fill (type none)))
      (polyline (pts (xy 1.27 1.27) (xy 1.27 -1.27)) (stroke (width 0.254) (type default)) (fill (type none)))`,
    pins: [
      { portId: 'A', number: '1', name: 'A', x: -5.08, y: 0, angle: 0, length: 2.54, elecType: 'passive' },
      { portId: 'K', number: '2', name: 'K', x: 5.08, y: 0, angle: 180, length: 2.54, elecType: 'passive' },
    ],
  },
  led_indicator: {
    libId: 'Device:LED',
    refPrefix: 'D',
    graphicsSExpr: `
      (polyline (pts (xy -1.27 1.27) (xy -1.27 -1.27) (xy 1.27 0) (xy -1.27 1.27)) (stroke (width 0.254) (type default)) (fill (type none)))
      (polyline (pts (xy 1.27 1.27) (xy 1.27 -1.27)) (stroke (width 0.254) (type default)) (fill (type none)))`,
    pins: [
      { portId: 'A', number: '1', name: 'A', x: -5.08, y: 0, angle: 0, length: 2.54, elecType: 'passive' },
      { portId: 'K', number: '2', name: 'K', x: 5.08, y: 0, angle: 180, length: 2.54, elecType: 'passive' },
    ],
  },
  switch_push: {
    libId: 'Switch:SW_Push',
    refPrefix: 'S',
    graphicsSExpr: `
      (circle (center -2.032 0) (radius 0.508) (stroke (width 0.254) (type default)) (fill (type none)))
      (circle (center 2.032 0) (radius 0.508) (stroke (width 0.254) (type default)) (fill (type none)))
      (polyline (pts (xy -1.524 0.254) (xy 2.032 1.778)) (stroke (width 0.254) (type default)) (fill (type none)))`,
    pins: [
      { portId: '1', number: '1', name: '1', x: -5.08, y: 0, angle: 0, length: 2.54, elecType: 'passive' },
      { portId: '2', number: '2', name: '2', x: 5.08, y: 0, angle: 180, length: 2.54, elecType: 'passive' },
    ],
  },
  switch_push_nc: {
    libId: 'FluidSim:Pushbutton_NC',
    refPrefix: 'S',
    graphicsSExpr: `
      (circle (center -2.032 0) (radius 0.508) (stroke (width 0.254) (type default)) (fill (type none)))
      (circle (center 2.032 0) (radius 0.508) (stroke (width 0.254) (type default)) (fill (type none)))
      (polyline (pts (xy -1.524 -0.254) (xy 2.032 -0.254)) (stroke (width 0.254) (type default)) (fill (type none)))`,
    pins: [
      { portId: '1', number: '1', name: '1', x: -5.08, y: 0, angle: 0, length: 2.54, elecType: 'passive' },
      { portId: '2', number: '2', name: '2', x: 5.08, y: 0, angle: 180, length: 2.54, elecType: 'passive' },
    ],
  },
  switch_toggle: {
    libId: 'Switch:SW_SPST',
    refPrefix: 'S',
    graphicsSExpr: `
      (circle (center -2.032 0) (radius 0.508) (stroke (width 0.254) (type default)) (fill (type none)))
      (circle (center 2.032 0) (radius 0.508) (stroke (width 0.254) (type default)) (fill (type none)))
      (polyline (pts (xy -1.524 0.254) (xy 2.032 1.778)) (stroke (width 0.254) (type default)) (fill (type none)))`,
    pins: [
      { portId: '1', number: '1', name: '1', x: -5.08, y: 0, angle: 0, length: 2.54, elecType: 'passive' },
      { portId: '2', number: '2', name: '2', x: 5.08, y: 0, angle: 180, length: 2.54, elecType: 'passive' },
    ],
  },
  limit_switch_no: {
    libId: 'FluidSim:Limit_Switch_NO',
    refPrefix: 'SQ',
    graphicsSExpr: `
      (circle (center -2.032 0) (radius 0.508) (stroke (width 0.254) (type default)) (fill (type none)))
      (circle (center 2.032 0) (radius 0.508) (stroke (width 0.254) (type default)) (fill (type none)))
      (polyline (pts (xy -1.524 0.254) (xy 2.032 1.778)) (stroke (width 0.254) (type default)) (fill (type none)))`,
    pins: [
      { portId: '1', number: '1', name: '1', x: -5.08, y: 0, angle: 0, length: 2.54, elecType: 'passive' },
      { portId: '2', number: '2', name: '2', x: 5.08, y: 0, angle: 180, length: 2.54, elecType: 'passive' },
    ],
  },
  limit_switch_nc: {
    libId: 'FluidSim:Limit_Switch_NC',
    refPrefix: 'SQ',
    graphicsSExpr: `
      (circle (center -2.032 0) (radius 0.508) (stroke (width 0.254) (type default)) (fill (type none)))
      (circle (center 2.032 0) (radius 0.508) (stroke (width 0.254) (type default)) (fill (type none)))
      (polyline (pts (xy -1.524 -0.254) (xy 2.032 -0.254)) (stroke (width 0.254) (type default)) (fill (type none)))`,
    pins: [
      { portId: '1', number: '1', name: '1', x: -5.08, y: 0, angle: 0, length: 2.54, elecType: 'passive' },
      { portId: '2', number: '2', name: '2', x: 5.08, y: 0, angle: 180, length: 2.54, elecType: 'passive' },
    ],
  },
  solenoid: {
    libId: 'FluidSim:Solenoid_Coil',
    refPrefix: 'Y',
    graphicsSExpr: `
      (rectangle (start -3.81 2.54) (end 3.81 -2.54) (stroke (width 0.254) (type default)) (fill (type background)))
      (polyline (pts (xy -1.27 2.54) (xy 1.27 -2.54)) (stroke (width 0.254) (type default)) (fill (type none)))`,
    pins: [
      { portId: 'A', number: '1', name: 'A1', x: 0, y: 5.08, angle: 270, length: 2.54, elecType: 'passive' },
      { portId: 'K', number: '2', name: 'A2', x: 0, y: -5.08, angle: 90, length: 2.54, elecType: 'passive' },
    ],
  },
  relay: {
    libId: 'Relay:Relay_Coil',
    refPrefix: 'K',
    graphicsSExpr: `(rectangle (start -3.81 2.54) (end 3.81 -2.54) (stroke (width 0.254) (type default)) (fill (type background)))`,
    pins: [
      { portId: 'A1', number: '1', name: 'A1', x: 0, y: 5.08, angle: 270, length: 2.54, elecType: 'passive' },
      { portId: 'A2', number: '2', name: 'A2', x: 0, y: -5.08, angle: 90, length: 2.54, elecType: 'passive' },
    ],
  },
  relay_contact_no: {
    libId: 'FluidSim:Relay_Contact_NO',
    refPrefix: 'K',
    graphicsSExpr: `
      (circle (center -2.032 0) (radius 0.508) (stroke (width 0.254) (type default)) (fill (type none)))
      (circle (center 2.032 0) (radius 0.508) (stroke (width 0.254) (type default)) (fill (type none)))
      (polyline (pts (xy -1.524 0.254) (xy 2.032 1.778)) (stroke (width 0.254) (type default)) (fill (type none)))`,
    pins: [
      { portId: '1', number: '1', name: '13', x: -5.08, y: 0, angle: 0, length: 2.54, elecType: 'passive' },
      { portId: '2', number: '2', name: '14', x: 5.08, y: 0, angle: 180, length: 2.54, elecType: 'passive' },
    ],
  },
  relay_contact_nc: {
    libId: 'FluidSim:Relay_Contact_NC',
    refPrefix: 'K',
    graphicsSExpr: `
      (circle (center -2.032 0) (radius 0.508) (stroke (width 0.254) (type default)) (fill (type none)))
      (circle (center 2.032 0) (radius 0.508) (stroke (width 0.254) (type default)) (fill (type none)))
      (polyline (pts (xy -1.524 -0.254) (xy 2.032 -0.254)) (stroke (width 0.254) (type default)) (fill (type none)))`,
    pins: [
      { portId: '1', number: '1', name: '21', x: -5.08, y: 0, angle: 0, length: 2.54, elecType: 'passive' },
      { portId: '2', number: '2', name: '22', x: 5.08, y: 0, angle: 180, length: 2.54, elecType: 'passive' },
    ],
  },
  lamp: {
    libId: 'FluidSim:Indicator_Lamp',
    refPrefix: 'H',
    graphicsSExpr: `
      (circle (center 0 0) (radius 2.54) (stroke (width 0.254) (type default)) (fill (type background)))
      (polyline (pts (xy -1.778 1.778) (xy 1.778 -1.778)) (stroke (width 0.254) (type default)) (fill (type none)))
      (polyline (pts (xy -1.778 -1.778) (xy 1.778 1.778)) (stroke (width 0.254) (type default)) (fill (type none)))`,
    pins: [
      { portId: 'A', number: '1', name: 'X1', x: -5.08, y: 0, angle: 0, length: 2.54, elecType: 'passive' },
      { portId: 'K', number: '2', name: 'X2', x: 5.08, y: 0, angle: 180, length: 2.54, elecType: 'passive' },
    ],
  },
  npn_transistor: {
    libId: 'Device:Q_NPN_BCE',
    refPrefix: 'Q',
    graphicsSExpr: `
      (circle (center 0 0) (radius 2.54) (stroke (width 0.254) (type default)) (fill (type background)))
      (polyline (pts (xy -0.762 1.524) (xy -0.762 -1.524)) (stroke (width 0.508) (type default)) (fill (type none)))
      (polyline (pts (xy -0.762 0.762) (xy 1.27 2.54)) (stroke (width 0.254) (type default)) (fill (type none)))
      (polyline (pts (xy -0.762 -0.762) (xy 1.27 -2.54)) (stroke (width 0.254) (type default)) (fill (type none)))`,
    pins: [
      { portId: 'B', number: '1', name: 'B', x: -5.08, y: 0, angle: 0, length: 2.54, elecType: 'input' },
      { portId: 'C', number: '2', name: 'C', x: 2.54, y: 5.08, angle: 270, length: 2.54, elecType: 'passive' },
      { portId: 'E', number: '3', name: 'E', x: 2.54, y: -5.08, angle: 90, length: 2.54, elecType: 'passive' },
    ],
  },
  nmos_fet: {
    libId: 'Device:Q_NMOS_GDS',
    refPrefix: 'Q',
    graphicsSExpr: `
      (circle (center 0 0) (radius 2.54) (stroke (width 0.254) (type default)) (fill (type background)))
      (polyline (pts (xy -1.016 1.524) (xy -1.016 -1.524)) (stroke (width 0.254) (type default)) (fill (type none)))
      (polyline (pts (xy -0.254 1.524) (xy -0.254 -1.524)) (stroke (width 0.508) (type default)) (fill (type none)))`,
    pins: [
      { portId: 'G', number: '1', name: 'G', x: -5.08, y: 0, angle: 0, length: 2.54, elecType: 'input' },
      { portId: 'D', number: '2', name: 'D', x: 2.54, y: 5.08, angle: 270, length: 2.54, elecType: 'passive' },
      { portId: 'S', number: '3', name: 'S', x: 2.54, y: -5.08, angle: 90, length: 2.54, elecType: 'passive' },
    ],
  },
  plc_8i8o: buildPlc8i8oKiCadSymbol(8),
  plc_16i16o: buildPlc8i8oKiCadSymbol(16),
};

/**
 * Dynamically generates a valid, grid-snapped KiCad IC block symbol for any electrical/digital
 * catalog component not explicitly listed in KICAD_SYMBOL_LIBRARY (e.g., op-amps, MCUs, sensors).
 */
export function resolveKiCadSymbolDef(compType: string): KiCadSymbolDef {
  if (KICAD_SYMBOL_LIBRARY[compType]) {
    return KICAD_SYMBOL_LIBRARY[compType];
  }
  const cat = SYMBOL_MAP[compType];
  const rawPorts = cat?.ports ?? [
    { side: 'left', label: '1' },
    { side: 'right', label: '2' },
  ];

  const leftPorts = rawPorts.filter((p) => p.side === 'left' || p.side === 'top');
  const rightPorts = rawPorts.filter((p) => p.side === 'right' || p.side === 'bottom');
  const maxSide = Math.max(1, leftPorts.length, rightPorts.length);
  const halfH = snapToKiCadGrid(Math.max(2.54, ((maxSide + 1) * 2.54) / 2));
  const halfW = 5.08;

  const pins: KiCadPinDef[] = [];
  let pinNum = 1;

  leftPorts.forEach((p, idx) => {
    const y = snapToKiCadGrid(halfH - 2.54 * (idx + 1));
    pins.push({
      portId: p.label,
      number: String(pinNum++),
      name: p.label,
      x: -halfW - 2.54,
      y,
      angle: 0,
      length: 2.54,
      elecType: 'passive',
    });
  });

  rightPorts.forEach((p, idx) => {
    const y = snapToKiCadGrid(halfH - 2.54 * (idx + 1));
    pins.push({
      portId: p.label,
      number: String(pinNum++),
      name: p.label,
      x: halfW + 2.54,
      y,
      angle: 180,
      length: 2.54,
      elecType: 'passive',
    });
  });

  const cleanType = compType.replace(/[^A-Za-z0-9_]/g, '_');
  return {
    libId: `FluidSim:${cleanType}`,
    refPrefix: 'U',
    graphicsSExpr: `(rectangle (start ${-halfW} ${halfH}) (end ${halfW} ${-halfH}) (stroke (width 0.254) (type default)) (fill (type background)))`,
    pins,
  };
}

interface KiCadSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');

function makeDeterministicUuid(seedIdx: number, salt: string): string {
  const hex = (n: number, len: number) =>
    ((n >>> 0) ^ 0x5a3c9e1b).toString(16).padStart(len, '0').slice(0, len);
  let hash = 2166136261;
  for (let i = 0; i < salt.length; i++) {
    hash ^= salt.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const a = hex(hash + seedIdx * 31, 8);
  const b = hex(hash ^ (seedIdx * 97), 4);
  const c = `4${hex(seedIdx + 17, 3)}`;
  const d = `8${hex(hash ^ 0x1234, 3)}`;
  const e = `${hex(hash + seedIdx * 131, 8)}${hex(seedIdx * 257, 4)}`;
  return `${a}-${b}-${c}-${d}-${e}`;
}

function serializeKiCadLibSymbol(def: KiCadSymbolDef): string {
  const shortName = def.libId.includes(':') ? def.libId.split(':')[1] : def.libId;
  const powerTag = def.isPower ? '\n      (power)' : '';

  const pinLines = def.pins
    .map(
      (p) =>
        `        (pin ${p.elecType} line (at ${p.x} ${p.y} ${p.angle}) (length ${p.length})\n` +
        `          (name "${esc(p.name)}" (effects (font (size 1.27 1.27))))\n` +
        `          (number "${esc(p.number)}" (effects (font (size 1.27 1.27))))\n` +
        `        )`
    )
    .join('\n');

  return `    (symbol "${esc(def.libId)}"${powerTag}
      (pin_names (offset 1.016))
      (exclude_from_sim no)
      (in_bom ${def.isPower ? 'no' : 'yes'})
      (on_board ${def.isPower ? 'no' : 'yes'})
      (property "Reference" "${esc(def.refPrefix)}" (at 0 3.81 0) (effects (font (size 1.27 1.27))${def.isPower ? ' (hide yes)' : ''}))
      (property "Value" "${esc(shortName)}" (at 0 -3.81 0) (effects (font (size 1.27 1.27))))
      (property "Footprint" "" (at 0 0 0) (effects (font (size 1.27 1.27)) (hide yes)))
      (property "Datasheet" "" (at 0 0 0) (effects (font (size 1.27 1.27)) (hide yes)))
      (symbol "${esc(shortName)}_0_1"
        ${def.graphicsSExpr.trim()}
      )
      (symbol "${esc(shortName)}_1_1"
${pinLines}
      )
    )`;
}

/** Finds all coordinates where 3+ wire endpoints meet OR a wire terminates on another segment's interior */
export function detectKiCadJunctions(segments: KiCadSegment[]): Array<{ x: number; y: number }> {
  const pointCounts = new Map<string, { x: number; y: number; count: number }>();
  const bump = (x: number, y: number) => {
    const k = `${x},${y}`;
    const entry = pointCounts.get(k) ?? { x, y, count: 0 };
    entry.count++;
    pointCounts.set(k, entry);
  };

  for (const s of segments) {
    bump(s.x1, s.y1);
    bump(s.x2, s.y2);
  }

  const junctions = new Map<string, { x: number; y: number }>();

  for (const [k, v] of pointCounts) {
    if (v.count >= 3) junctions.set(k, { x: v.x, y: v.y });
  }

  for (const pt of pointCounts.values()) {
    for (const s of segments) {
      const onHoriz =
        s.y1 === s.y2 &&
        pt.y === s.y1 &&
        pt.x > Math.min(s.x1, s.x2) &&
        pt.x < Math.max(s.x1, s.x2);
      const onVert =
        s.x1 === s.x2 &&
        pt.x === s.x1 &&
        pt.y > Math.min(s.y1, s.y2) &&
        pt.y < Math.max(s.y1, s.y2);
      if (onHoriz || onVert) {
        junctions.set(`${pt.x},${pt.y}`, { x: pt.x, y: pt.y });
      }
    }
  }

  return Array.from(junctions.values());
}

/**
 * Generates a complete, self-contained KiCad 8/9 `.kicad_sch` (version 20231120) file
 * from a RoboSim circuit, filtering out pure hydraulic/pneumatic components.
 */
export function exportCircuitToKiCadSch(
  circuit: CircuitData,
  options: KiCadExportOptions = {}
): KiCadExportResult {
  const pxPerMm = options.pxPerMm ?? 8;
  const includePwrFlags = options.includePwrFlags ?? true;
  const graph = extractUnifiedEcadGraph(circuit);

  let uuidSeq = 1;
  const nextUuid = (salt: string) => makeDeterministicUuid(uuidSeq++, salt);
  const rootUuid = nextUuid(`root:${graph.title}`);
  const projectName = graph.title.replace(/[^A-Za-z0-9_-]/g, '_') || 'RoboSim_Project';

  const originOffsetX = 50.8;
  const originOffsetY = 38.1;

  const usedLibDefs = new Map<string, KiCadSymbolDef>();
  const placedPins = new Map<string, { x: number; y: number }>();
  const symbolBlocks: string[] = [];

  let pwrIndex = 1;
  let flgIndex = 1;
  const refCounters = new Map<string, number>();
  let has24VRailPin: { x: number; y: number } | null = null;
  let hasGndRailPin: { x: number; y: number } | null = null;

  for (const comp of graph.electricalComponents) {
    const def = resolveKiCadSymbolDef(comp.type);
    usedLibDefs.set(def.libId, def);

    const sx = snapToKiCadGrid(comp.x / pxPerMm + originOffsetX);
    const sy = snapToKiCadGrid(comp.y / pxPerMm + originOffsetY);
    const angle = ((Math.round(comp.rotation / 90) * 90) % 360 + 360) % 360;

    let ref: string;
    if (def.isPower) {
      ref = `#PWR0${pwrIndex++}`;
    } else {
      const explicitTag = String(comp.properties?.tag ?? '').trim();
      if (explicitTag && /^[A-Za-z][A-Za-z0-9_]*$/.test(explicitTag)) {
        ref = explicitTag;
      } else {
        const nextNum = (refCounters.get(def.refPrefix) ?? 0) + 1;
        refCounters.set(def.refPrefix, nextNum);
        ref = `${def.refPrefix}${nextNum}`;
      }
    }

    const val = getComponentElectricalValue(comp);
    const pinUuidLines: string[] = [];

    for (const pin of def.pins) {
      const world = getKiCadPinWorldPos(sx, sy, angle, pin);
      placedPins.set(`${comp.id}::${pin.portId}`, world);
      pinUuidLines.push(`    (pin "${esc(pin.number)}" (uuid "${nextUuid(`${comp.id}:${pin.number}`)}"))`);

      if (comp.type === 'rail_24v' && !has24VRailPin) has24VRailPin = world;
      if ((comp.type === 'rail_0v' || comp.type === 'ground') && !hasGndRailPin) {
        hasGndRailPin = world;
      }
    }

    // For multi-terminal power rails (rail_24v / rail_0v), map T1..T4 all to the single KiCad power pin
    if ((comp.type === 'rail_24v' || comp.type === 'rail_0v') && def.pins[0]) {
      const world = getKiCadPinWorldPos(sx, sy, angle, def.pins[0]);
      for (const lbl of ['T1', 'T2', 'T3', 'T4', 'out', 'in']) {
        placedPins.set(`${comp.id}::${lbl}`, world);
      }
    }

    symbolBlocks.push(`  (symbol
    (lib_id "${esc(def.libId)}")
    (at ${sx} ${sy} ${angle})
    (unit 1)
    (exclude_from_sim no)
    (in_bom ${def.isPower ? 'no' : 'yes'})
    (on_board ${def.isPower ? 'no' : 'yes'})
    (dnp no)
    (uuid "${nextUuid(`sym:${comp.id}`)}")
    (property "Reference" "${esc(ref)}" (at ${sx} ${Number((sy - 5.08).toFixed(4))} 0) (effects (font (size 1.27 1.27))${def.isPower ? ' (hide yes)' : ''}))
    (property "Value" "${esc(val)}" (at ${sx} ${Number((sy + 5.08).toFixed(4))} 0) (effects (font (size 1.27 1.27))))
    (property "Footprint" "" (at ${sx} ${sy} 0) (effects (font (size 1.27 1.27)) (hide yes)))
    (property "Datasheet" "" (at ${sx} ${sy} 0) (effects (font (size 1.27 1.27)) (hide yes)))
${pinUuidLines.join('\n')}
    (instances
      (project "${esc(projectName)}"
        (path "/${rootUuid}"
          (reference "${esc(ref)}")
          (unit 1)
        )
      )
    )
  )`);
  }

  // Optional KiCad power:PWR_FLAG markers so ERC reports zero power_pin_not_driven warnings
  if (includePwrFlags && (has24VRailPin || hasGndRailPin)) {
    usedLibDefs.set(PWR_FLAG_SYMBOL.libId, PWR_FLAG_SYMBOL);
    const emitFlag = (pt: { x: number; y: number }, tag: string) => {
      const ref = `#FLG0${flgIndex++}`;
      symbolBlocks.push(`  (symbol
    (lib_id "power:PWR_FLAG")
    (at ${pt.x} ${pt.y} 0)
    (unit 1)
    (exclude_from_sim no)
    (in_bom no)
    (on_board no)
    (dnp no)
    (uuid "${nextUuid(`pwrflag:${tag}`)}")
    (property "Reference" "${ref}" (at ${pt.x} ${Number((pt.y - 2.54).toFixed(4))} 0) (effects (font (size 1.27 1.27)) (hide yes)))
    (property "Value" "PWR_FLAG" (at ${pt.x} ${Number((pt.y + 2.54).toFixed(4))} 0) (effects (font (size 1.27 1.27))))
    (property "Footprint" "" (at ${pt.x} ${pt.y} 0) (effects (font (size 1.27 1.27)) (hide yes)))
    (property "Datasheet" "" (at ${pt.x} ${pt.y} 0) (effects (font (size 1.27 1.27)) (hide yes)))
    (pin "1" (uuid "${nextUuid(`pwrflag_pin:${tag}`)}"))
    (instances
      (project "${esc(projectName)}"
        (path "/${rootUuid}"
          (reference "${ref}")
          (unit 1)
        )
      )
    )
  )`);
    };
    if (has24VRailPin) emitFlag(has24VRailPin, '24v');
    if (hasGndRailPin) emitFlag(hasGndRailPin, 'gnd');
  }

  // Convert electrical connections into orthogonal KiCad wire segments
  const compMap = new Map<string, CircuitComponent>(
    graph.electricalComponents.map((c) => [c.id, c])
  );
  const wireSegments: KiCadSegment[] = [];

  for (const conn of graph.electricalConnections) {
    const fromComp = compMap.get(conn.from_component);
    const toComp = compMap.get(conn.to_component);
    if (!fromComp || !toComp) continue;

    const fromLbl = normalizeComponentPortLabel(fromComp, conn.from_port);
    const toLbl = normalizeComponentPortLabel(toComp, conn.to_port);
    const pStart = placedPins.get(`${fromComp.id}::${fromLbl}`);
    const pEnd = placedPins.get(`${toComp.id}::${toLbl}`);
    if (!pStart || !pEnd) continue;

    const pts: Array<{ x: number; y: number }> = [pStart];

    if (conn.waypoints && conn.waypoints.length > 0) {
      for (const wp of conn.waypoints) {
        pts.push({
          x: snapToKiCadGrid(wp.x / pxPerMm + originOffsetX),
          y: snapToKiCadGrid(wp.y / pxPerMm + originOffsetY),
        });
      }
    } else if (pStart.x !== pEnd.x && pStart.y !== pEnd.y) {
      pts.push({ x: pEnd.x, y: pStart.y });
    }
    pts.push(pEnd);

    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      if (a.x === b.x && a.y === b.y) continue;
      wireSegments.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y });
    }
  }

  const junctions = detectKiCadJunctions(wireSegments);
  const junctionBlocks = junctions.map(
    (j, idx) =>
      `  (junction (at ${j.x} ${j.y}) (diameter 0) (color 0 0 0 0)\n    (uuid "${nextUuid(`junc:${idx}`)}")\n  )`
  );

  const wireBlocks = wireSegments.map(
    (w, idx) =>
      `  (wire (pts (xy ${w.x1} ${w.y1}) (xy ${w.x2} ${w.y2}))\n` +
      `    (stroke (width 0) (type default))\n` +
      `    (uuid "${nextUuid(`wire:${idx}`)}")\n  )`
  );

  const libSymbolsSection = Array.from(usedLibDefs.values())
    .map(serializeKiCadLibSymbol)
    .join('\n');
  const today = new Date().toISOString().slice(0, 10);

  const content = `(kicad_sch
  (version 20231120)
  (generator "robosim_fluidsim_studio")
  (generator_version "1.0")
  (uuid "${rootUuid}")
  (paper "A4")
  (title_block
    (title "${esc(graph.title)}")
    (date "${today}")
  )
  (lib_symbols
${libSymbolsSection}
  )
${junctionBlocks.join('\n')}
${wireBlocks.join('\n')}
${symbolBlocks.join('\n')}
  (sheet_instances
    (path "/" (page "1"))
  )
)
`;

  return {
    content,
    filename: `${projectName}.kicad_sch`,
    symbolCount: graph.electricalComponents.length,
    wireSegmentCount: wireSegments.length,
    junctionCount: junctions.length,
    filteredFluidCount: graph.filteredFluidCount,
  };
}

/** Mapping from KiCad lib_id strings back into native RoboSim catalog component types */
const KICAD_LIBID_TO_ROBOSIM: Record<string, string> = {
  'Device:R': 'resistor',
  'Device:R_Small': 'resistor',
  'Device:R_US': 'resistor',
  'Device:C': 'capacitor',
  'Device:C_Small': 'capacitor',
  'Device:C_Polarized': 'cap_electrolytic',
  'Device:L': 'inductor',
  'Device:L_Small': 'inductor',
  'Device:D': 'diode',
  'Device:D_Schottky': 'schottky_diode',
  'Device:D_Zener': 'zener_diode',
  'Device:LED': 'led_indicator',
  'Device:Battery': 'dc_supply',
  'Device:Battery_Cell': 'battery',
  'Device:Q_NPN_BCE': 'npn_transistor',
  'Device:Q_NPN_CBE': 'npn_transistor',
  'Device:Q_PNP_BCE': 'pnp_transistor',
  'Device:Q_NMOS_GDS': 'nmos_fet',
  'Device:Q_PMOS_GDS': 'pmos_fet',
  'Switch:SW_Push': 'switch_push',
  'Switch:SW_SPST': 'switch_toggle',
  'Switch:SW_SPDT': 'spdt_switch',
  'Relay:Relay_SPDT': 'relay',
  'Relay:Relay_Coil': 'relay',
  'power:+24V': 'rail_24v',
  'power:+12V': 'dc_supply',
  'power:+5V': 'dc_supply',
  'power:VCC': 'rail_24v',
  'power:GND': 'ground',
  'power:0V': 'rail_0v',
  'FluidSim:Pushbutton_NO': 'switch_push',
  'FluidSim:Pushbutton_NC': 'switch_push_nc',
  'FluidSim:Limit_Switch_NO': 'limit_switch_no',
  'FluidSim:Limit_Switch_NC': 'limit_switch_nc',
  'FluidSim:Solenoid_Coil': 'solenoid',
  'FluidSim:Relay_Contact_NO': 'relay_contact_no',
  'FluidSim:Relay_Contact_NC': 'relay_contact_nc',
  'FluidSim:Indicator_Lamp': 'lamp',
  'FluidSim:PLC_8I8O': 'plc_8i8o',
  'FluidSim:PLC_16I16O': 'plc_16i16o',
};

function mapKiCadLibIdToRoboSimType(libId: string): string {
  if (KICAD_LIBID_TO_ROBOSIM[libId]) return KICAD_LIBID_TO_ROBOSIM[libId];
  const short = libId.includes(':') ? libId.split(':')[1] : libId;
  if (SYMBOL_MAP[short]) return short;
  const lower = libId.toLowerCase();
  if (lower.includes('plc_16') || lower.includes('16i16o')) return 'plc_16i16o';
  if (lower.includes('plc')) return 'plc_8i8o';
  if (lower.includes('solenoid')) return 'solenoid';
  if (lower.includes('relay')) return 'relay';
  if (lower.includes('lamp')) return 'lamp';
  if (lower.includes('led')) return 'led_indicator';
  if (lower.includes('switch') || lower.includes('sw_')) return 'switch_push';
  if (lower.includes('gnd')) return 'ground';
  if (lower.includes('24v') || lower.includes('vcc')) return 'rail_24v';
  if (lower.includes('cap') || lower.endsWith(':c')) return 'capacitor';
  if (lower.includes('ind') || lower.endsWith(':l')) return 'inductor';
  if (lower.includes('diode') || lower.endsWith(':d')) return 'diode';
  if (lower.includes('npn')) return 'npn_transistor';
  if (lower.includes('nmos') || lower.includes('mosfet')) return 'nmos_fet';
  if (lower.includes('opamp') || lower.includes('lm358')) return 'opamp_lm358';
  return 'resistor';
}

function deriveImportedPropsFromValue(
  type: string,
  ref: string,
  value: string,
  libId: string
): Record<string, number | string | boolean> {
  const props: Record<string, number | string | boolean> = {
    kicadLibId: libId,
  };
  if (type === 'resistor') {
    props.resistance_ohm = Math.max(1, parseEngineeringValue(value, 1000));
  } else if (type === 'capacitor' || type === 'cap_electrolytic') {
    const farads = parseEngineeringValue(value, 10e-6);
    props.capacitance_uf = Number((farads * 1e6).toPrecision(4));
  } else if (type === 'inductor') {
    const henries = parseEngineeringValue(value, 10e-3);
    props.inductance_mh = Number((henries * 1e3).toPrecision(4));
  } else if (type === 'dc_supply' || type === 'battery') {
    props.voltage = Math.max(1, parseEngineeringValue(value, 24));
  } else if (
    type === 'solenoid' ||
    type === 'relay' ||
    type === 'relay_contact_no' ||
    type === 'relay_contact_nc' ||
    type === 'limit_switch_no' ||
    type === 'limit_switch_nc'
  ) {
    props.tag = value && !value.includes(':') ? value : ref;
  }
  return props;
}

/**
 * Full 2D Round-Trip KiCad v6–v9 `.kicad_sch` Importer in pure TypeScript.
 * Parses embedded symbols, coordinates, orientations, properties, and orthogonal wire networks,
 * snapping wire endpoints back to the closest symbol pins to restore complete electrical connectivity.
 */
export function importKiCadSchematic(
  fileText: string,
  pxPerMm = 8
): KiCadImportSummary {
  const warnings: string[] = [];
  const roots = parseSExpr(fileText);
  const schRoot = roots.find((r): r is SExprNode[] => Array.isArray(r) && r[0] === 'kicad_sch');
  if (!schRoot) {
    throw new Error('Invalid KiCad schematic: missing top-level (kicad_sch ...) S-expression.');
  }

  const titleBlock = findSExprChild(schRoot, 'title_block');
  const titleNode = titleBlock ? findSExprChild(titleBlock, 'title') : undefined;
  const title =
    titleNode && typeof titleNode[1] === 'string' && titleNode[1].trim()
      ? titleNode[1].trim()
      : 'Imported KiCad Schematic';

  const symbolNodes = findAllSExprChildren(schRoot, 'symbol');
  const wireNodes = findAllSExprChildren(schRoot, 'wire');

  const components: CircuitComponent[] = [];
  const pinWorldLookup: Array<{
    compId: string;
    portLabel: string;
    x: number;
    y: number;
  }> = [];

  // Normalize sheet coordinates so imported schematics sit comfortably near (100, 80)
  const rawCoords: Array<{ x: number; y: number }> = [];
  for (const sym of symbolNodes) {
    const atNode = findSExprChild(sym, 'at');
    if (atNode && atNode.length >= 3) {
      const x = Number(atNode[1]);
      const y = Number(atNode[2]);
      if (Number.isFinite(x) && Number.isFinite(y)) rawCoords.push({ x, y });
    }
  }
  const minMmX = rawCoords.length > 0 ? Math.min(...rawCoords.map((c) => c.x)) : 0;
  const minMmY = rawCoords.length > 0 ? Math.min(...rawCoords.map((c) => c.y)) : 0;

  let idx = 1;
  for (const sym of symbolNodes) {
    const libIdNode = findSExprChild(sym, 'lib_id');
    const libId = libIdNode && typeof libIdNode[1] === 'string' ? libIdNode[1] : '';
    if (!libId || libId === 'power:PWR_FLAG') continue;

    const atNode = findSExprChild(sym, 'at');
    const mmX = atNode ? Number(atNode[1]) || 0 : 0;
    const mmY = atNode ? Number(atNode[2]) || 0 : 0;
    const angle = atNode && atNode.length >= 4 ? Number(atNode[3]) || 0 : 0;

    let ref = `U${idx}`;
    let value = '';
    for (const prop of findAllSExprChildren(sym, 'property')) {
      const k = typeof prop[1] === 'string' ? prop[1] : '';
      const v = typeof prop[2] === 'string' ? prop[2] : '';
      if (k === 'Reference' && v) ref = v;
      if (k === 'Value' && v) value = v;
    }

    const compType = mapKiCadLibIdToRoboSimType(libId);
    const id = `kicad_${idx++}`;
    const canvasX = Math.round(((mmX - minMmX) * pxPerMm + 120) / 20) * 20;
    const canvasY = Math.round(((mmY - minMmY) * pxPerMm + 100) / 20) * 20;
    const displayName = ref.startsWith('#PWR') ? value || compType : `${ref} (${value || compType})`;

    const comp = instantiateCatalogComponent(
      id,
      compType,
      displayName,
      canvasX,
      canvasY,
      angle,
      deriveImportedPropsFromValue(compType, ref, value, libId)
    );
    components.push(comp);

    // Compute world mm pin locations using our KiCad symbol library for exact wire endpoint snapping
    const def = resolveKiCadSymbolDef(compType);
    for (const pin of def.pins) {
      const w = getKiCadPinWorldPos(mmX, mmY, angle, pin);
      pinWorldLookup.push({ compId: id, portLabel: pin.portId, x: w.x, y: w.y });
    }
  }

  // Build wire connectivity graph in KiCad mm space via Union-Find on rounded coordinates
  const ptKey = (x: number, y: number) => `${Math.round(x * 100)},${Math.round(y * 100)}`;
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

  const wireEndpoints: Array<{ x: number; y: number }> = [];
  for (const wire of wireNodes) {
    const ptsNode = findSExprChild(wire, 'pts');
    if (!ptsNode) continue;
    const xyNodes = findAllSExprChildren(ptsNode, 'xy');
    for (let i = 0; i < xyNodes.length - 1; i++) {
      const x1 = Number(xyNodes[i][1]);
      const y1 = Number(xyNodes[i][2]);
      const x2 = Number(xyNodes[i + 1][1]);
      const y2 = Number(xyNodes[i + 1][2]);
      if ([x1, y1, x2, y2].every(Number.isFinite)) {
        union(ptKey(x1, y1), ptKey(x2, y2));
        wireEndpoints.push({ x: x1, y: y1 }, { x: x2, y: y2 });
      }
    }
  }

  // Snap each component pin to any matching wire endpoint within 0.6 mm tolerance
  const netPins = new Map<string, Array<{ compId: string; portLabel: string }>>();
  for (const pin of pinWorldLookup) {
    let matchedKey: string | null = null;
    const exact = ptKey(pin.x, pin.y);
    if (parent.has(exact)) {
      matchedKey = exact;
    } else {
      for (const wp of wireEndpoints) {
        if (Math.hypot(wp.x - pin.x, wp.y - pin.y) <= 0.65) {
          matchedKey = ptKey(wp.x, wp.y);
          break;
        }
      }
    }
    if (matchedKey) {
      const root = find(matchedKey);
      const bucket = netPins.get(root) ?? [];
      bucket.push({ compId: pin.compId, portLabel: pin.portLabel });
      netPins.set(root, bucket);
    }
  }

  const connections: CircuitConnection[] = [];
  let connSeq = 1;
  for (const pins of netPins.values()) {
    if (pins.length < 2) continue;
    for (let i = 0; i < pins.length - 1; i++) {
      if (pins[i].compId === pins[i + 1].compId && pins[i].portLabel === pins[i + 1].portLabel) {
        continue;
      }
      connections.push({
        id: `kicad_conn_${connSeq++}`,
        from_component: pins[i].compId,
        from_port: pins[i].portLabel,
        to_component: pins[i + 1].compId,
        to_port: pins[i + 1].portLabel,
        points: [],
      });
    }
  }

  if (components.length === 0) {
    warnings.push('No recognized electrical symbols were found in the KiCad schematic.');
  }

  return {
    circuit: {
      name: title,
      mode: 'electrical',
      components,
      connections,
    },
    componentCount: components.length,
    connectionCount: connections.length,
    warnings,
  };
}
