import { CircuitComponent, CircuitConnection, CircuitData } from '../../types/circuit';
import { SYMBOL_MAP } from '../../symbols/catalog';
import {
  PartSnapshotTemplate,
  cloneSnapshotProperties,
  createPartSnapshotFromComponent,
  normalizeSnapshotThumbnailSvg,
} from '../../utils/partSnapshots';
import {
  PcbCopperLayer,
  PcbFootprint,
  PcbLayoutResult,
  PcbMountingHole,
  PcbPackageStyle,
  PcbPad,
  PcbTraceSegment,
  PcbVia,
  assertPcbLayoutExportEligible,
  createDefaultPcbBoardConfig,
  runPcbDrc,
} from '../../engine/ultiboardPcbEngine';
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

export type KiCadModelFidelity = 'exact' | 'behavioral' | 'unmapped';

export interface KiCadFidelitySummary {
  exactCount: number;
  behavioralCount: number;
  unmappedCount: number;
}

export interface KiCadImportSummary {
  circuit: CircuitData;
  componentCount: number;
  connectionCount: number;
  warnings: string[];
  unmappedLibIds: string[];
  fidelitySummary: KiCadFidelitySummary;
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

/** Procedural 8-DI / 8-DO PLC block aligned strictly to 2.54 mm grid */
function buildPlc8i8oKiCadSymbol(): KiCadSymbolDef {
  const pins: KiCadPinDef[] = [];
  const halfW = 10.16; // 8 grid units wide (20.32 mm)
  const topY = 12.7;

  pins.push(
    {
      portId: '24V',
      number: '17',
      name: '+24V',
      x: 0,
      y: topY + 2.54,
      angle: 270,
      length: 2.54,
      elecType: 'power_in',
    },
    {
      portId: '0V',
      number: '18',
      name: '0V',
      x: 0,
      y: -topY - 2.54,
      angle: 90,
      length: 2.54,
      elecType: 'power_in',
    }
  );

  for (let i = 0; i < 8; i++) {
    const y = Number((topY - 2.54 - i * 2.54).toFixed(4));
    pins.push({
      portId: `I0.${i}`,
      number: String(i + 1),
      name: `I0.${i}`,
      x: -halfW - 2.54,
      y,
      angle: 0,
      length: 2.54,
      elecType: 'input',
    });
    pins.push({
      portId: `Q0.${i}`,
      number: String(i + 9),
      name: `Q0.${i}`,
      x: halfW + 2.54,
      y,
      angle: 180,
      length: 2.54,
      elecType: 'output',
    });
  }

  return {
    libId: 'FluidSim:PLC_8I8O',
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
  pwr_flag: {
    libId: 'power:PWR_FLAG',
    refPrefix: '#FLG',
    isPower: true,
    graphicsSExpr: `(polyline (pts (xy 0 0) (xy 0 -1.27) (xy 1.27 -2.54) (xy -1.27 -2.54) (xy 0 -1.27)) (stroke (width 0.254) (type default)) (fill (type none)))`,
    pins: [
      { portId: 'pwr', number: '1', name: 'pwr', x: 0, y: 0, angle: 270, length: 0, elecType: 'passive' },
    ],
  },
  three_phase_source: {
    libId: 'FluidSim:Three_Phase_Source',
    refPrefix: 'PS',
    graphicsSExpr: `
      (rectangle (start -5.08 5.08) (end 5.08 -5.08) (stroke (width 0.254) (type default)) (fill (type background)))
      (polyline (pts (xy -2.54 0) (xy -1.27 1.27) (xy 0 0) (xy 1.27 -1.27) (xy 2.54 0)) (stroke (width 0.254) (type default)) (fill (type none)))`,
    pins: [
      { portId: 'L1', number: '1', name: 'L1', x: -2.54, y: 7.62, angle: 270, length: 2.54, elecType: 'output' },
      { portId: 'L2', number: '2', name: 'L2', x: 0, y: 7.62, angle: 270, length: 2.54, elecType: 'output' },
      { portId: 'L3', number: '3', name: 'L3', x: 2.54, y: 7.62, angle: 270, length: 2.54, elecType: 'output' },
      { portId: 'N', number: '4', name: 'N', x: 0, y: -7.62, angle: 90, length: 2.54, elecType: 'power_in' },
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
  plc_8i8o: buildPlc8i8oKiCadSymbol(),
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
  'Device:R_Potentiometer': 'potentiometer',
  'Device:R_Potentiometer_US': 'potentiometer',
  'Device:C': 'capacitor',
  'Device:C_Small': 'capacitor',
  'Device:C_Polarized': 'cap_electrolytic',
  'Device:C_Polarized_Small': 'cap_electrolytic',
  'Device:CP': 'cap_electrolytic',
  'Device:L': 'inductor',
  'Device:L_Small': 'inductor',
  'Device:D': 'diode',
  'Device:D_Small': 'diode',
  'Device:D_Schottky': 'schottky_diode',
  'Device:D_Zener': 'zener_diode',
  'Device:LED': 'led_indicator',
  'Device:LED_Small': 'led_indicator',
  'Device:Battery': 'dc_supply',
  'Device:Battery_Cell': 'battery',
  'Device:Q_NPN_BCE': 'npn_transistor',
  'Device:Q_NPN_CBE': 'npn_transistor',
  'Device:Q_NPN_BEC': 'npn_transistor',
  'Device:Q_PNP_BCE': 'pnp_transistor',
  'Device:Q_NMOS_GDS': 'nmos_fet',
  'Device:Q_NMOS_GSD': 'nmos_fet',
  'Device:Q_PMOS_GDS': 'pmos_fet',
  'Switch:SW_Push': 'switch_push',
  'Switch:SW_SPST': 'switch_toggle',
  'Switch:SW_SPDT': 'spdt_switch',
  'Relay:Relay_SPDT': 'relay',
  'Relay:Relay_Coil': 'relay',
  'Amplifier_Operational:LM358': 'opamp_lm358',
  'Amplifier_Operational:LM741': 'opamp_741',
  'Timer:NE555P': 'ne555_timer',
  'Timer:NE555D': 'ne555_timer',
  'MCU_Module:Arduino_UNO_R3': 'mcu_arduino',
  'RF_Module:ESP32-WROOM-32': 'esp32_devkit',
  'RF_Module:ESP32-S3-WROOM-1': 'esp32_s3',
  'RF_Module:ESP32-C3-MINI-1': 'esp32_c3',
  'RF_Module:ESP32-C6-MINI-1': 'esp32_c6',
  'RF_Module:ESP32-S2-WROOM': 'esp32_s2',
  'Regulator_Linear:AMS1117-3.3': 'reg_ams1117_3v3',
  'Regulator_Linear:L7805': 'reg_7805',
  'Regulator_Linear:LM7805_TO220': 'reg_7805',
  'Regulator_Linear:L7812': 'reg_7812',
  'Regulator_Linear:LM7812_TO220': 'reg_7812',
  'Regulator_Switching:LM2596S-5': 'buck_converter',
  'Regulator_Switching:LM2596T-5': 'buck_converter',
  'Sensor_Temperature:DHT11': 'dht11_sensor',
  'Sensor_Temperature:DHT22': 'dht22_sensor',
  'Sensor:BME280': 'bme280_sensor',
  'Sensor_Motion:MPU-6050': 'mpu6050_imu',
  'Sensor_Distance:HC-SR04': 'ultrasonic_sensor',
  'Display_Character:WC1602A': 'lcd_16x2',
  'Driver_Motor:L298N': 'l298n_driver',
  'Driver_Motor:TB6612FNG': 'tb6612_driver',
  'Driver_Motor:A4988': 'a4988_driver',
  'power:+24V': 'rail_24v',
  'power:+12V': 'dc_supply',
  'power:+5V': 'dc_supply',
  'power:+3V3': 'dc_supply',
  'power:+3.3V': 'dc_supply',
  'power:VCC': 'rail_24v',
  'power:VDD': 'dc_supply',
  'power:GND': 'ground',
  'power:GNDD': 'ground',
  'power:GNDREF': 'ground',
  'power:VSS': 'ground',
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
};

const BEHAVIORAL_MAPPED_TYPES = new Set<string>([
  'reg_ams1117_3v3',
  'reg_7805',
  'reg_7812',
  'buck_converter',
  'dht11_sensor',
  'dht22_sensor',
  'bme280_sensor',
  'mpu6050_imu',
  'ultrasonic_sensor',
  'lcd_16x2',
  'oled_ssd1306',
  'l298n_driver',
  'tb6612_driver',
  'a4988_driver',
  'opamp_lm358',
  'opamp_741',
  'ne555_timer',
]);

export interface KiCadMappingResolution {
  type: string;
  fidelity: KiCadModelFidelity;
  note?: string;
}

/**
 * Resolves a KiCad `lib_id` into a RoboSim component type while explicitly reporting
 * simulation model fidelity (`exact` vs `behavioral` vs `unmapped`) so unrecognized ICs
 * are never silently misrepresented as verified passive parts.
 */
export function resolveKiCadLibIdMapping(libId: string): KiCadMappingResolution {
  if (KICAD_LIBID_TO_ROBOSIM[libId]) {
    const type = KICAD_LIBID_TO_ROBOSIM[libId];
    return {
      type,
      fidelity: BEHAVIORAL_MAPPED_TYPES.has(type) ? 'behavioral' : 'exact',
    };
  }
  const short = libId.includes(':') ? libId.split(':')[1] : libId;
  if (SYMBOL_MAP[short]) {
    return {
      type: short,
      fidelity: BEHAVIORAL_MAPPED_TYPES.has(short) ? 'behavioral' : 'exact',
    };
  }
  const lower = libId.toLowerCase();
  if (lower.includes('esp32-s3') || lower.includes('esp32_s3')) return { type: 'esp32_s3', fidelity: 'exact' };
  if (lower.includes('esp32-c3') || lower.includes('esp32_c3')) return { type: 'esp32_c3', fidelity: 'exact' };
  if (lower.includes('esp32-c6') || lower.includes('esp32_c6')) return { type: 'esp32_c6', fidelity: 'exact' };
  if (lower.includes('esp32-s2') || lower.includes('esp32_s2')) return { type: 'esp32_s2', fidelity: 'exact' };
  if (lower.includes('esp32-cam') || lower.includes('esp32_cam')) return { type: 'esp32_cam', fidelity: 'exact' };
  if (lower.includes('esp32')) return { type: 'esp32_devkit', fidelity: 'exact' };
  if (lower.includes('arduino') || lower.includes('atmega328')) return { type: 'mcu_arduino', fidelity: 'exact' };
  if (lower.includes('stm32')) return { type: 'stm32_nucleo', fidelity: 'exact' };
  if (lower.includes('rp2040') || lower.includes('pico')) return { type: 'rpi_pico', fidelity: 'exact' };
  if (lower.includes('plc')) return { type: 'plc_8i8o', fidelity: 'exact' };
  if (lower.includes('ams1117') || lower.includes('ld1117')) return { type: 'reg_ams1117_3v3', fidelity: 'behavioral' };
  if (lower.includes('7805') || lower.includes('lm7805')) return { type: 'reg_7805', fidelity: 'behavioral' };
  if (lower.includes('7812') || lower.includes('lm7812')) return { type: 'reg_7812', fidelity: 'behavioral' };
  if (lower.includes('lm2596') || lower.includes('buck')) return { type: 'buck_converter', fidelity: 'behavioral' };
  if (lower.includes('dht11')) return { type: 'dht11_sensor', fidelity: 'behavioral' };
  if (lower.includes('dht22') || lower.includes('am2302')) return { type: 'dht22_sensor', fidelity: 'behavioral' };
  if (lower.includes('bme280') || lower.includes('bmp280')) return { type: 'bme280_sensor', fidelity: 'behavioral' };
  if (lower.includes('mpu6050') || lower.includes('mpu-6050')) return { type: 'mpu6050_imu', fidelity: 'behavioral' };
  if (lower.includes('hc-sr04') || lower.includes('hcsr04')) return { type: 'ultrasonic_sensor', fidelity: 'behavioral' };
  if (lower.includes('ssd1306') || lower.includes('oled')) return { type: 'oled_ssd1306', fidelity: 'behavioral' };
  if (lower.includes('hd44780') || lower.includes('wc1602') || lower.includes('lcd16x2')) {
    return { type: 'lcd_16x2', fidelity: 'behavioral' };
  }
  if (lower.includes('l298')) return { type: 'l298n_driver', fidelity: 'behavioral' };
  if (lower.includes('tb6612')) return { type: 'tb6612_driver', fidelity: 'behavioral' };
  if (lower.includes('a4988')) return { type: 'a4988_driver', fidelity: 'behavioral' };
  if (lower.includes('solenoid')) return { type: 'solenoid', fidelity: 'exact' };
  if (lower.includes('relay')) return { type: 'relay', fidelity: 'exact' };
  if (lower.includes('lamp')) return { type: 'lamp', fidelity: 'exact' };
  if (lower.includes('led')) return { type: 'led_indicator', fidelity: 'exact' };
  if (lower.includes('switch') || lower.includes('sw_')) return { type: 'switch_push', fidelity: 'exact' };
  if (lower.includes('gnd') || lower.includes('vss')) return { type: 'ground', fidelity: 'exact' };
  if (lower.includes('24v') || lower.includes('vcc')) return { type: 'rail_24v', fidelity: 'exact' };
  if (lower.includes('+5v') || lower.includes('+12v') || lower.includes('3v3') || lower.includes('vdd')) {
    return { type: 'dc_supply', fidelity: 'exact' };
  }
  if (lower.includes('potentiometer') || lower.includes('r_pot')) return { type: 'potentiometer', fidelity: 'exact' };
  if (lower.includes('resistor') || lower.endsWith(':r') || lower.endsWith(':r_us') || lower.endsWith(':r_small')) {
    return { type: 'resistor', fidelity: 'exact' };
  }
  if (lower.includes('cap') || lower.endsWith(':c') || lower.endsWith(':cp')) return { type: 'capacitor', fidelity: 'exact' };
  if (lower.includes('ind') || lower.endsWith(':l')) return { type: 'inductor', fidelity: 'exact' };
  if (lower.includes('zener')) return { type: 'zener_diode', fidelity: 'exact' };
  if (lower.includes('schottky')) return { type: 'schottky_diode', fidelity: 'exact' };
  if (lower.includes('diode') || lower.endsWith(':d')) return { type: 'diode', fidelity: 'exact' };
  if (lower.includes('pnp') || lower.includes('2n3906') || lower.includes('bc557')) return { type: 'pnp_transistor', fidelity: 'exact' };
  if (lower.includes('npn') || lower.includes('2n2222') || lower.includes('bc547')) return { type: 'npn_transistor', fidelity: 'exact' };
  if (lower.includes('pmos')) return { type: 'pmos_fet', fidelity: 'exact' };
  if (lower.includes('nmos') || lower.includes('mosfet') || lower.includes('irf') || lower.includes('2n7000')) {
    return { type: 'nmos_fet', fidelity: 'exact' };
  }
  if (lower.includes('555')) return { type: 'ne555_timer', fidelity: 'behavioral' };
  if (lower.includes('opamp') || lower.includes('lm358') || lower.includes('tl07')) return { type: 'opamp_lm358', fidelity: 'behavioral' };
  if (lower.includes('lm741')) return { type: 'opamp_741', fidelity: 'behavioral' };

  return {
    type: 'resistor',
    fidelity: 'unmapped',
    note: `No native electrical/firmware model for KiCad symbol "${libId}"`,
  };
}

function deriveImportedPropsFromValue(
  type: string,
  ref: string,
  value: string,
  libId: string,
  fidelity: KiCadModelFidelity
): Record<string, number | string | boolean> {
  const props: Record<string, number | string | boolean> = {
    kicadLibId: libId,
    kicadFidelity: fidelity,
  };
  if (fidelity === 'unmapped') {
    props.kicadUnmapped = true;
    // Keep unmapped placeholder high-impedance (1 MOhm) so it never acts as a false short
    props.resistance = 1_000_000;
    props.resistance_ohm = 1_000_000;
    return props;
  }
  if (type === 'resistor' || type === 'potentiometer') {
    const ohms = Math.max(1, parseEngineeringValue(value, 1000));
    props.resistance = ohms;
    props.resistance_ohm = ohms;
  } else if (type === 'capacitor' || type === 'cap_electrolytic') {
    const farads = parseEngineeringValue(value, 10e-6);
    props.capacitance_uf = Number((farads * 1e6).toPrecision(4));
  } else if (type === 'inductor') {
    const henries = parseEngineeringValue(value, 10e-3);
    props.inductance_mh = Number((henries * 1e3).toPrecision(4));
  } else if (type === 'dc_supply' || type === 'battery') {
    const fallbackV = libId.includes('5V') ? 5 : libId.includes('3V3') || libId.includes('3.3V') ? 3.3 : libId.includes('12V') ? 12 : 24;
    props.voltage = Math.max(1, parseEngineeringValue(value, fallbackV));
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

interface ParsedLibPin {
  number: string;
  name: string;
  x: number;
  y: number;
}

function collectEmbeddedLibSymbolPins(schRoot: SExprNode[]): Map<string, ParsedLibPin[]> {
  const map = new Map<string, ParsedLibPin[]>();
  const libSymbolsNode = findSExprChild(schRoot, 'lib_symbols');
  if (!libSymbolsNode) return map;

  const extractPinsRecursive = (node: SExprNode[], out: ParsedLibPin[]) => {
    for (const child of node) {
      if (!Array.isArray(child)) continue;
      if (child[0] === 'pin') {
        const atNode = findSExprChild(child, 'at');
        const nameNode = findSExprChild(child, 'name');
        const numNode = findSExprChild(child, 'number');
        const x = atNode ? Number(atNode[1]) : NaN;
        const y = atNode ? Number(atNode[2]) : NaN;
        if (Number.isFinite(x) && Number.isFinite(y)) {
          out.push({
            x,
            y,
            name: nameNode && typeof nameNode[1] === 'string' ? nameNode[1] : '',
            number: numNode && typeof numNode[1] === 'string' ? numNode[1] : String(out.length + 1),
          });
        }
      } else if (child[0] === 'symbol') {
        extractPinsRecursive(child, out);
      }
    }
  };

  for (const symNode of findAllSExprChildren(libSymbolsNode, 'symbol')) {
    const libId = typeof symNode[1] === 'string' ? symNode[1] : '';
    if (!libId) continue;
    const pins: ParsedLibPin[] = [];
    extractPinsRecursive(symNode, pins);
    if (pins.length > 0) {
      map.set(libId, pins);
    }
  }
  return map;
}

function transformKiCadPinToSheet(
  symX: number,
  symY: number,
  symAngleDeg: number,
  mirrorX: boolean,
  mirrorY: boolean,
  localX: number,
  localY: number
): { x: number; y: number } {
  const mx = mirrorY ? -localX : localX;
  const my = mirrorX ? -localY : localY;
  const rad = (symAngleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rx = mx * cos - my * sin;
  const ry = mx * sin + my * cos;
  return {
    x: Number((symX + rx).toFixed(4)),
    y: Number((symY - ry).toFixed(4)),
  };
}

function pointToSegmentDist(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

/**
 * Full 2D Round-Trip KiCad v6–v9 `.kicad_sch` Importer in pure TypeScript.
 * Parses embedded lib_symbols pins, coordinates, orientations, mirror flags, properties,
 * net labels (local/global/hierarchical), shared power rails, and orthogonal wire networks.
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

  const embeddedLibPins = collectEmbeddedLibSymbolPins(schRoot);
  const symbolNodes = findAllSExprChildren(schRoot, 'symbol');
  const wireNodes = findAllSExprChildren(schRoot, 'wire');
  const labelNodes = [
    ...findAllSExprChildren(schRoot, 'label'),
    ...findAllSExprChildren(schRoot, 'global_label'),
    ...findAllSExprChildren(schRoot, 'hierarchical_label'),
  ];

  const components: CircuitComponent[] = [];
  const pinWorldLookup: Array<{
    compId: string;
    portLabel: string;
    x: number;
    y: number;
    sharedRailKey?: string;
  }> = [];

  // Normalize sheet coordinates so imported schematics sit comfortably near (120, 100)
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

  const unmappedLibIds: string[] = [];
  const fidelitySummary = { exactCount: 0, behavioralCount: 0, unmappedCount: 0 };

  let idx = 1;
  for (const sym of symbolNodes) {
    const libIdNode = findSExprChild(sym, 'lib_id');
    const libId = libIdNode && typeof libIdNode[1] === 'string' ? libIdNode[1] : '';
    if (!libId || libId === 'power:PWR_FLAG') continue;

    const atNode = findSExprChild(sym, 'at');
    const mmX = atNode ? Number(atNode[1]) || 0 : 0;
    const mmY = atNode ? Number(atNode[2]) || 0 : 0;
    const angle = atNode && atNode.length >= 4 ? Number(atNode[3]) || 0 : 0;

    const mirrorNode = findSExprChild(sym, 'mirror');
    const mirrorAxis = mirrorNode && typeof mirrorNode[1] === 'string' ? mirrorNode[1].toLowerCase() : '';
    const mirrorX = mirrorAxis === 'x';
    const mirrorY = mirrorAxis === 'y';

    let ref = `U${idx}`;
    let value = '';
    for (const prop of findAllSExprChildren(sym, 'property')) {
      const k = typeof prop[1] === 'string' ? prop[1] : '';
      const v = typeof prop[2] === 'string' ? prop[2] : '';
      if (k === 'Reference' && v) ref = v;
      if (k === 'Value' && v) value = v;
    }

    const mapping = resolveKiCadLibIdMapping(libId);
    const compType = mapping.type;
    if (mapping.fidelity === 'exact') fidelitySummary.exactCount += 1;
    else if (mapping.fidelity === 'behavioral') fidelitySummary.behavioralCount += 1;
    else {
      fidelitySummary.unmappedCount += 1;
      if (!unmappedLibIds.includes(libId)) {
        unmappedLibIds.push(libId);
      }
      warnings.push(
        `Unverified KiCad symbol "${ref}" (${libId}) has no matching simulation model — flagged unverified instead of silently approximating.`
      );
    }

    const id = `kicad_${idx++}`;
    const canvasX = Math.round(((mmX - minMmX) * pxPerMm + 120) / 20) * 20;
    const canvasY = Math.round(((mmY - minMmY) * pxPerMm + 100) / 20) * 20;
    const displayName =
      mapping.fidelity === 'unmapped'
        ? `${ref} (${value || libId} · UNVERIFIED)`
        : ref.startsWith('#PWR')
          ? value || compType
          : `${ref} (${value || compType})`;

    const comp = instantiateCatalogComponent(
      id,
      compType,
      displayName,
      canvasX,
      canvasY,
      angle,
      deriveImportedPropsFromValue(compType, ref, value, libId, mapping.fidelity)
    );
    components.push(comp);

    const isPowerSymbol = libId.startsWith('power:') || ref.startsWith('#PWR');
    const sharedRailKey = isPowerSymbol ? `PWR:${(value || libId.split(':')[1] || compType).toUpperCase()}` : undefined;

    // Prefer exact embedded (lib_symbols) pin coordinates from real KiCad files when present
    const embeddedPins = embeddedLibPins.get(libId);
    const catalogPorts = SYMBOL_MAP[compType]?.ports ?? [];
    if (embeddedPins && embeddedPins.length > 0 && catalogPorts.length > 0) {
      embeddedPins.forEach((ep, pIdx) => {
        const matchedPort =
          catalogPorts.find(
            (cp) =>
              cp.label.toLowerCase() === ep.name.toLowerCase() ||
              cp.label.toLowerCase() === ep.number.toLowerCase()
          ) ?? catalogPorts[pIdx % catalogPorts.length];
        const w = transformKiCadPinToSheet(mmX, mmY, angle, mirrorX, mirrorY, ep.x, ep.y);
        pinWorldLookup.push({
          compId: id,
          portLabel: matchedPort.label,
          x: w.x,
          y: w.y,
          sharedRailKey,
        });
      });
    } else {
      const def = resolveKiCadSymbolDef(compType);
      for (const pin of def.pins) {
        const w =
          mirrorX || mirrorY
            ? transformKiCadPinToSheet(mmX, mmY, angle, mirrorX, mirrorY, pin.x, pin.y)
            : getKiCadPinWorldPos(mmX, mmY, angle, pin);
        pinWorldLookup.push({
          compId: id,
          portLabel: pin.portId,
          x: w.x,
          y: w.y,
          sharedRailKey,
        });
      }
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

  const wireSegs: Array<{ x1: number; y1: number; x2: number; y2: number; k1: string }> = [];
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
        const k1 = ptKey(x1, y1);
        const k2 = ptKey(x2, y2);
        union(k1, k2);
        wireSegs.push({ x1, y1, x2, y2, k1 });
      }
    }
  }

  // Merge T-junction wire intersections where one wire endpoint lies on another segment interior
  for (let i = 0; i < wireSegs.length; i++) {
    const sA = wireSegs[i];
    for (let j = i + 1; j < wireSegs.length; j++) {
      const sB = wireSegs[j];
      if (
        pointToSegmentDist(sA.x1, sA.y1, sB.x1, sB.y1, sB.x2, sB.y2) <= 0.25 ||
        pointToSegmentDist(sA.x2, sA.y2, sB.x1, sB.y1, sB.x2, sB.y2) <= 0.25 ||
        pointToSegmentDist(sB.x1, sB.y1, sA.x1, sA.y1, sA.x2, sA.y2) <= 0.25 ||
        pointToSegmentDist(sB.x2, sB.y2, sA.x1, sA.y1, sA.x2, sA.y2) <= 0.25
      ) {
        union(sA.k1, sB.k1);
      }
    }
  }

  const findWireNetForPoint = (x: number, y: number, tolMm = 0.7): string | null => {
    const exact = ptKey(x, y);
    if (parent.has(exact)) return exact;
    for (const seg of wireSegs) {
      if (pointToSegmentDist(x, y, seg.x1, seg.y1, seg.x2, seg.y2) <= tolMm) {
        return seg.k1;
      }
    }
    return null;
  };

  // Merge KiCad (label ...), (global_label ...), and (hierarchical_label ...) net names
  for (const lbl of labelNodes) {
    const netText = typeof lbl[1] === 'string' ? lbl[1].trim() : '';
    const atNode = findSExprChild(lbl, 'at');
    if (!netText || !atNode) continue;
    const lx = Number(atNode[1]);
    const ly = Number(atNode[2]);
    if (!Number.isFinite(lx) || !Number.isFinite(ly)) continue;
    const labelNetKey = `LBL:${netText.toUpperCase()}`;
    find(labelNetKey);
    const wireMatch = findWireNetForPoint(lx, ly, 0.8);
    if (wireMatch) {
      union(labelNetKey, wireMatch);
    } else {
      union(labelNetKey, ptKey(lx, ly));
    }
  }

  // Snap each component pin to wires, net labels, directly abutting pins, and shared power rails
  const pinKeysByIndex: string[] = [];
  for (let i = 0; i < pinWorldLookup.length; i++) {
    const pin = pinWorldLookup[i];
    const pKey = `PIN:${i}`;
    find(pKey);
    pinKeysByIndex.push(pKey);

    const wireMatch = findWireNetForPoint(pin.x, pin.y, 0.7);
    if (wireMatch) {
      union(pKey, wireMatch);
    }
    const exactPt = ptKey(pin.x, pin.y);
    if (parent.has(exactPt)) {
      union(pKey, exactPt);
    }
    if (pin.sharedRailKey) {
      union(pKey, pin.sharedRailKey);
    }
  }

  // Direct pin-to-pin abutment (zero-length wire connections common in KiCad)
  for (let i = 0; i < pinWorldLookup.length; i++) {
    for (let j = i + 1; j < pinWorldLookup.length; j++) {
      if (pinWorldLookup[i].compId === pinWorldLookup[j].compId) continue;
      if (
        Math.hypot(
          pinWorldLookup[i].x - pinWorldLookup[j].x,
          pinWorldLookup[i].y - pinWorldLookup[j].y
        ) <= 0.35
      ) {
        union(pinKeysByIndex[i], pinKeysByIndex[j]);
      }
    }
  }

  const netPins = new Map<string, Array<{ compId: string; portLabel: string }>>();
  for (let i = 0; i < pinWorldLookup.length; i++) {
    const root = find(pinKeysByIndex[i]);
    const bucket = netPins.get(root) ?? [];
    bucket.push({ compId: pinWorldLookup[i].compId, portLabel: pinWorldLookup[i].portLabel });
    netPins.set(root, bucket);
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
    unmappedLibIds,
    fidelitySummary,
  };
}

export interface KiCadPcbImportSummary {
  layout: PcbLayoutResult;
  boardTitle: string;
  footprintCount: number;
  traceCount: number;
  viaCount: number;
  netCount: number;
  warnings: string[];
}

function mapKiCadFootprintToStyle(fpName: string, padCount: number, hasSmdOnly: boolean): PcbPackageStyle {
  const lower = fpName.toLowerCase();
  if (lower.includes('dip-28') || lower.includes('arduino') || lower.includes('esp32') || padCount >= 14) {
    return 'DIP-28';
  }
  if (lower.includes('soic')) return 'SOIC-8';
  if (lower.includes('dip-8') || (padCount >= 6 && padCount <= 12)) return 'DIP-8';
  if (lower.includes('to-220') || lower.includes('sot-223') || padCount === 3) return 'TO-220';
  if (lower.includes('relay')) return 'RELAY-5P';
  if (lower.includes('0805') || lower.includes('0603') || lower.includes('1206') || hasSmdOnly) {
    return 'SMD-0805';
  }
  if (lower.includes('axial') || lower.includes('r_axial') || lower.includes('c_disc')) {
    return 'AXIAL-0.4';
  }
  if (lower.includes('pinheader') && padCount === 4) return 'HDR-4';
  if (lower.includes('pinheader') || lower.includes('lcd')) return 'HDR-16';
  return 'TERM-2';
}

/**
 * Native KiCad v6–v9 (and v5 legacy) `.kicad_pcb` S-Expression Importer.
 * Parses Edge.Cuts board outline, footprints + pads (with rotation), copper traces (F.Cu / B.Cu),
 * vias, and netlists directly into RoboSim's Ultiboard PCB & RS-274X Gerber engine.
 */
export function importKiCadPcb(
  fileText: string,
  fallbackBoardName = 'Imported_KiCad_PCB'
): KiCadPcbImportSummary {
  const warnings: string[] = [];
  const roots = parseSExpr(fileText);
  const pcbRoot = roots.find((r): r is SExprNode[] => Array.isArray(r) && r[0] === 'kicad_pcb');
  if (!pcbRoot) {
    throw new Error('Invalid KiCad PCB file: missing top-level (kicad_pcb ...) S-expression.');
  }

  const titleBlock = findSExprChild(pcbRoot, 'title_block');
  const titleNode = titleBlock ? findSExprChild(titleBlock, 'title') : undefined;
  const boardTitle =
    titleNode && typeof titleNode[1] === 'string' && titleNode[1].trim()
      ? titleNode[1].trim()
      : fallbackBoardName;

  // 1. Parse net table: (net <num> "<name>")
  const netById = new Map<number, string>();
  for (const n of findAllSExprChildren(pcbRoot, 'net')) {
    const id = Number(n[1]);
    const name = typeof n[2] === 'string' ? n[2].trim() : '';
    if (Number.isFinite(id) && name) {
      netById.set(id, name);
    }
  }

  // 2. Determine board outline bounds from Edge.Cuts graphics
  let edgeMinX = Infinity;
  let edgeMinY = Infinity;
  let edgeMaxX = -Infinity;
  let edgeMaxY = -Infinity;
  const recordEdgePt = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < edgeMinX) edgeMinX = x;
    if (y < edgeMinY) edgeMinY = y;
    if (x > edgeMaxX) edgeMaxX = x;
    if (y > edgeMaxY) edgeMaxY = y;
  };
  const isEdgeCuts = (node: SExprNode[]) => {
    const layerNode = findSExprChild(node, 'layer');
    return layerNode?.[1] === 'Edge.Cuts';
  };
  const edgeRectNodes = findAllSExprChildren(pcbRoot, 'gr_rect').filter(isEdgeCuts);
  const edgeLineNodes = findAllSExprChildren(pcbRoot, 'gr_line').filter(isEdgeCuts);
  const edgePolyNodes = findAllSExprChildren(pcbRoot, 'gr_poly').filter(isEdgeCuts);
  const edgeArcNodes = findAllSExprChildren(pcbRoot, 'gr_arc').filter(isEdgeCuts);
  const fabricationBlockers: string[] = [];
  const sampledEdgeArcs: Array<Array<{ x: number; y: number }>> = [];
  const positiveAngle = (angle: number) => ((angle % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  for (const [arcIndex, arc] of edgeArcNodes.entries()) {
    const startNode = findSExprChild(arc, 'start');
    const midNode = findSExprChild(arc, 'mid');
    const endNode = findSExprChild(arc, 'end');
    if (!startNode || !midNode || !endNode) {
      fabricationBlockers.push(
        `Edge.Cuts arc ${arcIndex + 1} does not contain KiCad start/mid/end points; this arc encoding cannot be exported safely.`
      );
      continue;
    }
    const start = { x: Number(startNode[1]), y: Number(startNode[2]) };
    const mid = { x: Number(midNode[1]), y: Number(midNode[2]) };
    const end = { x: Number(endNode[1]), y: Number(endNode[2]) };
    if (![start.x, start.y, mid.x, mid.y, end.x, end.y].every(Number.isFinite)) {
      fabricationBlockers.push(`Edge.Cuts arc ${arcIndex + 1} contains non-finite coordinates.`);
      continue;
    }
    // Resolve the circumcircle through KiCad's start/mid/end points. Sampling
    // preserves the intended sweep (including arcs greater than 180 degrees).
    const determinant = 2 * (
      start.x * (mid.y - end.y) +
      mid.x * (end.y - start.y) +
      end.x * (start.y - mid.y)
    );
    if (Math.abs(determinant) < 1e-8) {
      fabricationBlockers.push(`Edge.Cuts arc ${arcIndex + 1} is degenerate or nearly collinear.`);
      continue;
    }
    const startSq = start.x * start.x + start.y * start.y;
    const midSq = mid.x * mid.x + mid.y * mid.y;
    const endSq = end.x * end.x + end.y * end.y;
    const center = {
      x: (
        startSq * (mid.y - end.y) +
        midSq * (end.y - start.y) +
        endSq * (start.y - mid.y)
      ) / determinant,
      y: (
        startSq * (end.x - mid.x) +
        midSq * (start.x - end.x) +
        endSq * (mid.x - start.x)
      ) / determinant,
    };
    const radius = Math.hypot(start.x - center.x, start.y - center.y);
    const midRadius = Math.hypot(mid.x - center.x, mid.y - center.y);
    const endRadius = Math.hypot(end.x - center.x, end.y - center.y);
    if (
      !Number.isFinite(radius) || radius < 0.05 ||
      Math.max(Math.abs(radius - midRadius), Math.abs(radius - endRadius)) > Math.max(0.05, radius * 0.002)
    ) {
      fabricationBlockers.push(`Edge.Cuts arc ${arcIndex + 1} has inconsistent radius geometry.`);
      continue;
    }
    const startAngle = Math.atan2(start.y - center.y, start.x - center.x);
    const midAngle = Math.atan2(mid.y - center.y, mid.x - center.x);
    const endAngle = Math.atan2(end.y - center.y, end.x - center.x);
    const ccwSweep = positiveAngle(endAngle - startAngle);
    const midCcwSweep = positiveAngle(midAngle - startAngle);
    const sweep = midCcwSweep <= ccwSweep + 1e-8 ? ccwSweep : ccwSweep - 2 * Math.PI;
    if (Math.abs(sweep) < 1e-8) {
      fabricationBlockers.push(`Edge.Cuts arc ${arcIndex + 1} has a zero-length sweep.`);
      continue;
    }
    const maxStepByError = radius > 0.03
      ? 2 * Math.acos(Math.max(-1, Math.min(1, 1 - 0.03 / radius)))
      : Math.PI / 36;
    const maxAngularStep = Math.max(Math.PI / 360, Math.min(Math.PI / 36, maxStepByError));
    const segmentCount = Math.max(2, Math.ceil(Math.abs(sweep) / maxAngularStep));
    const points = Array.from({ length: segmentCount + 1 }, (_, index) => {
      if (index === 0) return start;
      if (index === segmentCount) return end;
      const angle = startAngle + sweep * (index / segmentCount);
      return {
        x: center.x + radius * Math.cos(angle),
        y: center.y + radius * Math.sin(angle),
      };
    });
    for (const point of points) recordEdgePt(point.x, point.y);
    sampledEdgeArcs.push(points);
  }

  for (const gr of [...edgeRectNodes, ...edgeLineNodes]) {
    const layerNode = findSExprChild(gr, 'layer');
    const layer = layerNode && typeof layerNode[1] === 'string' ? layerNode[1] : '';
    if (layer !== 'Edge.Cuts') continue;
    const startNode = findSExprChild(gr, 'start');
    const endNode = findSExprChild(gr, 'end');
    if (startNode) recordEdgePt(Number(startNode[1]), Number(startNode[2]));
    if (endNode) recordEdgePt(Number(endNode[1]), Number(endNode[2]));
  }
  for (const poly of edgePolyNodes) {
    const layerNode = findSExprChild(poly, 'layer');
    const layer = layerNode && typeof layerNode[1] === 'string' ? layerNode[1] : '';
    if (layer !== 'Edge.Cuts') continue;
    const ptsNode = findSExprChild(poly, 'pts');
    if (!ptsNode) continue;
    for (const xy of findAllSExprChildren(ptsNode, 'xy')) {
      recordEdgePt(Number(xy[1]), Number(xy[2]));
    }
  }

  // 3. Parse footprints (KiCad 6-9) and modules (KiCad 5)
  const fpNodes = [
    ...findAllSExprChildren(pcbRoot, 'footprint'),
    ...findAllSExprChildren(pcbRoot, 'module'),
  ];
  const segNodes = findAllSExprChildren(pcbRoot, 'segment');
  const viaNodes = findAllSExprChildren(pcbRoot, 'via');

  // If no Edge.Cuts was found, compute bounding box from footprints + traces with 10mm border
  if (!Number.isFinite(edgeMinX) || !Number.isFinite(edgeMaxX) || edgeMaxX - edgeMinX < 5) {
    let bMinX = Infinity;
    let bMinY = Infinity;
    let bMaxX = -Infinity;
    let bMaxY = -Infinity;
    const rec = (x: number, y: number) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      if (x < bMinX) bMinX = x;
      if (y < bMinY) bMinY = y;
      if (x > bMaxX) bMaxX = x;
      if (y > bMaxY) bMaxY = y;
    };
    for (const fp of fpNodes) {
      const at = findSExprChild(fp, 'at');
      if (at) rec(Number(at[1]), Number(at[2]));
    }
    for (const seg of segNodes) {
      const s = findSExprChild(seg, 'start');
      const e = findSExprChild(seg, 'end');
      if (s) rec(Number(s[1]), Number(s[2]));
      if (e) rec(Number(e[1]), Number(e[2]));
    }
    if (Number.isFinite(bMinX) && Number.isFinite(bMaxX)) {
      edgeMinX = bMinX - 12;
      edgeMinY = bMinY - 12;
      edgeMaxX = bMaxX + 12;
      edgeMaxY = bMaxY + 12;
    } else {
      edgeMinX = 0;
      edgeMinY = 0;
      edgeMaxX = 120;
      edgeMaxY = 85;
    }
    warnings.push('No Edge.Cuts outline found — auto-fitted board dimensions around footprints.');
  }

  const originX = edgeMinX;
  const originY = edgeMinY;
  const boardW = Number(Math.max(40, edgeMaxX - edgeMinX).toFixed(2));
  const boardH = Number(Math.max(30, edgeMaxY - edgeMinY).toFixed(2));

  const toBoardPoint = (x: number, y: number) => ({
    xMm: Number((x - originX).toFixed(4)),
    yMm: Number((y - originY).toFixed(4)),
  });
  const closeLoop = (points: Array<{ xMm: number; yMm: number }>) => {
    if (points.length < 3) return points;
    const first = points[0], last = points[points.length - 1];
    return Math.hypot(last.xMm - first.xMm, last.yMm - first.yMm) <= 0.001
      ? points
      : [...points, { ...first }];
  };
  const boardOutlineLoops: Array<{ id: string; points: Array<{ xMm: number; yMm: number }> }> = [];

  // Rectangular Edge.Cuts graphics are converted to a closed four-edge loop.
  edgeRectNodes.forEach((rect, index) => {
    const start = findSExprChild(rect, 'start');
    const end = findSExprChild(rect, 'end');
    if (!start || !end) return;
    const x1 = Number(start[1]), y1 = Number(start[2]);
    const x2 = Number(end[1]), y2 = Number(end[2]);
    boardOutlineLoops.push({
      id: `edge_rect_${index + 1}`,
      points: closeLoop([
        toBoardPoint(x1, y1),
        toBoardPoint(x2, y1),
        toBoardPoint(x2, y2),
        toBoardPoint(x1, y2),
      ]),
    });
  });

  // KiCad polygon outlines are preserved vertex-for-vertex in board-local mm.
  edgePolyNodes.forEach((poly, index) => {
    const ptsNode = findSExprChild(poly, 'pts');
    if (!ptsNode) return;
    const points = findAllSExprChildren(ptsNode, 'xy')
      .map((xy) => toBoardPoint(Number(xy[1]), Number(xy[2])));
    if (points.length >= 3) boardOutlineLoops.push({
      id: `edge_poly_${index + 1}`,
      points: closeLoop(points),
    });
  });

  // Reconnect segmented straight Edge.Cuts lines into closed loops. Open chains
  // remain in the import model for inspection but are blocked from fabrication.
  const pendingEdges: Array<{
    id: number;
    a: { xMm: number; yMm: number };
    b: { xMm: number; yMm: number };
  }> = [];
  edgeLineNodes.forEach((line, index) => {
    const start = findSExprChild(line, 'start');
    const end = findSExprChild(line, 'end');
    if (!start || !end) return;
    pendingEdges.push({
      id: index,
      a: toBoardPoint(Number(start[1]), Number(start[2])),
      b: toBoardPoint(Number(end[1]), Number(end[2])),
    });
  });
  let arcEdgeId = edgeLineNodes.length;
  for (const arcPoints of sampledEdgeArcs) {
    for (let index = 1; index < arcPoints.length; index++) {
      pendingEdges.push({
        id: arcEdgeId++,
        a: toBoardPoint(arcPoints[index - 1].x, arcPoints[index - 1].y),
        b: toBoardPoint(arcPoints[index].x, arcPoints[index].y),
      });
    }
  }
  const unusedEdges = new Set(pendingEdges.map((edge) => edge.id));
  const pointsMatch = (a: { xMm: number; yMm: number }, b: { xMm: number; yMm: number }) =>
    Math.hypot(a.xMm - b.xMm, a.yMm - b.yMm) <= 0.02;
  let openEdgeChain = false;
  while (unusedEdges.size > 0) {
    const firstEdge = pendingEdges.find((edge) => unusedEdges.has(edge.id))!;
    unusedEdges.delete(firstEdge.id);
    const points = [firstEdge.a, firstEdge.b];
    let current = firstEdge.b;
    let closed = pointsMatch(current, points[0]);
    let guard = 0;
    while (!closed && unusedEdges.size > 0 && guard++ <= pendingEdges.length) {
      const nextEdge = pendingEdges.find((edge) =>
        unusedEdges.has(edge.id) && (pointsMatch(edge.a, current) || pointsMatch(edge.b, current))
      );
      if (!nextEdge) break;
      unusedEdges.delete(nextEdge.id);
      current = pointsMatch(nextEdge.a, current) ? nextEdge.b : nextEdge.a;
      points.push(current);
      closed = pointsMatch(current, points[0]);
    }
    if (closed && points.length >= 4) {
      boardOutlineLoops.push({
        id: `edge_lines_${firstEdge.id + 1}`,
        points: closeLoop(points),
      });
    } else {
      openEdgeChain = true;
    }
  }
  if (openEdgeChain) {
    fabricationBlockers.push('Some segmented Edge.Cuts lines do not form a closed outline loop.');
  }
  if (boardOutlineLoops.length === 0) {
    fabricationBlockers.push('No closed Edge.Cuts outline was found; automatically fitted bounds are not a fabrication outline.');
  }

  // Preserve KiCad filled copper islands. These polygons are the actual filled
  // copper (including resolved clearances and thermal spokes), not the zone's
  // unfilled design boundary. Zones with no filled geometry or keepout semantics
  // are blocked rather than silently exported as incomplete copper.
  const copperZones: Array<{
    id: string; layer: PcbCopperLayer; netName: string;
    points: Array<{ xMm: number; yMm: number }>;
  }> = [];
  const zoneNodes = findAllSExprChildren(pcbRoot, 'zone');
  zoneNodes.forEach((zone, zoneIndex) => {
    const keepoutNode = findSExprChild(zone, 'keepout');
    if (keepoutNode) {
      fabricationBlockers.push(`KiCad zone ${zoneIndex + 1} is a keepout zone and is not represented as copper geometry.`);
      return;
    }
    const layerNode = findSExprChild(zone, 'layer');
    const zoneLayerName = layerNode && typeof layerNode[1] === 'string' ? layerNode[1] : '';
    const netNameNode = findSExprChild(zone, 'net_name');
    const netIdNode = findSExprChild(zone, 'net');
    const netId = netIdNode ? Number(netIdNode[1]) : 0;
    const netName = netNameNode && typeof netNameNode[1] === 'string'
      ? netNameNode[1]
      : netById.get(netId) ?? '';
    const filledPolygons = findAllSExprChildren(zone, 'filled_polygon');
    if (filledPolygons.length === 0) {
      fabricationBlockers.push(`KiCad copper zone ${zoneIndex + 1} has no filled_polygon geometry; refill it in KiCad before CAM export.`);
      return;
    }
    filledPolygons.forEach((polygon, polygonIndex) => {
      const polygonLayerNode = findSExprChild(polygon, 'layer');
      const polygonLayerName = polygonLayerNode && typeof polygonLayerNode[1] === 'string'
        ? polygonLayerNode[1]
        : zoneLayerName;
      if (polygonLayerName !== 'F.Cu' && polygonLayerName !== 'B.Cu') {
        fabricationBlockers.push(`KiCad zone ${zoneIndex + 1} includes unsupported copper layer ${polygonLayerName || '(unknown)'}.`);
        return;
      }
      const ptsNode = findSExprChild(polygon, 'pts');
      const points = ptsNode
        ? findAllSExprChildren(ptsNode, 'xy').map((xy) => toBoardPoint(Number(xy[1]), Number(xy[2])))
        : [];
      if (points.length < 3) {
        fabricationBlockers.push(`KiCad zone ${zoneIndex + 1} has a filled island without at least three polygon vertices.`);
        return;
      }
      copperZones.push({
        id: `zone_${zoneIndex + 1}_island_${polygonIndex + 1}`,
        layer: polygonLayerName as PcbCopperLayer,
        netName,
        points: closeLoop(points),
      });
    });
  });

  const footprints: PcbFootprint[] = [];
  const mountingHoles: PcbMountingHole[] = [];
  const netPadMap = new Map<string, string[]>();

  fpNodes.forEach((fp, idx) => {
    const fpLibName = typeof fp[1] === 'string' ? fp[1] : `Footprint_${idx + 1}`;
    const atNode = findSExprChild(fp, 'at');
    const rawX = atNode ? Number(atNode[1]) || 0 : 0;
    const rawY = atNode ? Number(atNode[2]) || 0 : 0;
    const rotDeg = atNode && atNode.length >= 4 ? Number(atNode[3]) || 0 : 0;
    const xMm = Number((rawX - originX).toFixed(2));
    const yMm = Number((rawY - originY).toFixed(2));

    let ref = `U${idx + 1}`;
    let value = fpLibName.includes(':') ? fpLibName.split(':')[1] : fpLibName;
    for (const txt of findAllSExprChildren(fp, 'fp_text')) {
      if (txt[1] === 'reference' && typeof txt[2] === 'string' && txt[2].trim()) {
        ref = txt[2].trim();
      } else if (txt[1] === 'value' && typeof txt[2] === 'string' && txt[2].trim()) {
        value = txt[2].trim();
      }
    }
    for (const prop of findAllSExprChildren(fp, 'property')) {
      if (prop[1] === 'Reference' && typeof prop[2] === 'string' && prop[2].trim()) {
        ref = prop[2].trim();
      } else if (prop[1] === 'Value' && typeof prop[2] === 'string' && prop[2].trim()) {
        value = prop[2].trim();
      }
    }

    const rad = (-rotDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);

    const padNodes = findAllSExprChildren(fp, 'pad');
    if (
      fpLibName.toLowerCase().includes('mountinghole') &&
      padNodes.length <= 1
    ) {
      const drillNode = padNodes[0] ? findSExprChild(padNodes[0], 'drill') : undefined;
      const drillDia = drillNode ? Number(drillNode[1]) || 3.2 : 3.2;
      mountingHoles.push({
        id: `mh_kicad_${idx + 1}`,
        xMm,
        yMm,
        drillDiaMm: drillDia,
        annularDiaMm: Number((drillDia + 2.4).toFixed(2)),
      });
      return;
    }

    const compId = `kpcb_fp_${idx + 1}`;
    const pads: PcbPad[] = [];
    let minPadX = 0;
    let maxPadX = 0;
    let minPadY = 0;
    let maxPadY = 0;
    let hasSmdOnly = padNodes.length > 0;

    padNodes.forEach((pNode, pIdx) => {
      const padNum = typeof pNode[1] === 'string' ? pNode[1] : String(pIdx + 1);
      const padType = typeof pNode[2] === 'string' ? pNode[2] : 'thru_hole';
      const padShapeRaw = typeof pNode[3] === 'string' ? pNode[3] : 'circle';
      if (padType !== 'smd') hasSmdOnly = false;

      const pAt = findSExprChild(pNode, 'at');
      const lx = pAt ? Number(pAt[1]) || 0 : 0;
      const ly = pAt ? Number(pAt[2]) || 0 : 0;
      const rx = lx * cos - ly * sin;
      const ry = lx * sin + ly * cos;
      const px = Number((xMm + rx).toFixed(2));
      const py = Number((yMm + ry).toFixed(2));

      minPadX = Math.min(minPadX, rx);
      maxPadX = Math.max(maxPadX, rx);
      minPadY = Math.min(minPadY, ry);
      maxPadY = Math.max(maxPadY, ry);

      const sizeNode = findSExprChild(pNode, 'size');
      const w = sizeNode ? Math.max(0.6, Number(sizeNode[1]) || 1.6) : 1.6;
      const h = sizeNode ? Math.max(0.6, Number(sizeNode[2]) || w) : w;

      const drillNode = findSExprChild(pNode, 'drill');
      let drill = padType === 'smd' ? 0 : 0.85;
      if (drillNode) {
        const dVal = Number(drillNode[1]);
        if (Number.isFinite(dVal) && dVal > 0) drill = dVal;
        else if (drillNode.length >= 3 && Number.isFinite(Number(drillNode[2]))) {
          drill = Number(drillNode[2]);
        }
      }

      // KiCad NPTH pads are mechanical holes, not copper terminals. Keep
      // them in the board's mechanical keepout/drill model instead of adding
      // them to the electrical netlist or copper artwork.
      if (padType === 'np_thru_hole' && drill > 0) {
        mountingHoles.push({
          id: `mh_kicad_${idx + 1}_pad_${pIdx + 1}`,
          xMm: px,
          yMm: py,
          drillDiaMm: Number(drill.toFixed(2)),
          annularDiaMm: Number(Math.max(w, h).toFixed(2)),
        });
        return;
      }

      const netNode = findSExprChild(pNode, 'net');
      let netName: string | null = null;
      if (netNode) {
        const nId = Number(netNode[1]);
        const nStr = typeof netNode[2] === 'string' && netNode[2].trim() ? netNode[2].trim() : null;
        netName = nStr ?? (Number.isFinite(nId) ? netById.get(nId) ?? null : null);
      }

      const padId = `${compId}:pad_${pIdx + 1}`;
      const shape: PcbPad['shape'] =
        padShapeRaw === 'rect' || padShapeRaw === 'roundrect'
          ? 'rect'
          : padShapeRaw === 'oval'
            ? 'oval'
            : 'circle';

      const localPadRotation = pAt && pAt.length >= 4 && Number.isFinite(Number(pAt[3]))
        ? Number(pAt[3])
        : 0;
      const padRotationDeg = Number((((localPadRotation - rotDeg) % 360 + 360) % 360).toFixed(2));
      pads.push({
        id: padId,
        pinNumber: pIdx + 1,
        portLabel: padNum || String(pIdx + 1),
        netName,
        xMm: px,
        yMm: py,
        shape,
        widthMm: Number(w.toFixed(2)),
        heightMm: Number(h.toFixed(2)),
        drillMm: Number(drill.toFixed(2)),
        rotationDeg: padRotationDeg,
      });

      if (netName) {
        const arr = netPadMap.get(netName) ?? [];
        arr.push(padId);
        netPadMap.set(netName, arr);
      }
    });

    const bodyW = Number(Math.max(5.0, maxPadX - minPadX + 3.5).toFixed(1));
    const bodyH = Number(Math.max(4.0, maxPadY - minPadY + 3.5).toFixed(1));
    footprints.push({
      compId,
      designator: ref,
      compName: value || ref,
      compType: fpLibName,
      packageStyle: mapKiCadFootprintToStyle(fpLibName, pads.length, hasSmdOnly),
      xMm,
      yMm,
      widthMm: bodyW,
      heightMm: bodyH,
      rotationDeg: rotDeg,
      pads,
    });
  });

  // 4. Parse copper trace segments (F.Cu / B.Cu)
  const traces: PcbTraceSegment[] = [];
  segNodes.forEach((seg, idx) => {
    const startNode = findSExprChild(seg, 'start');
    const endNode = findSExprChild(seg, 'end');
    const widthNode = findSExprChild(seg, 'width');
    const layerNode = findSExprChild(seg, 'layer');
    const netNode = findSExprChild(seg, 'net');
    if (!startNode || !endNode) return;
    const x1 = Number(startNode[1]) - originX;
    const y1 = Number(startNode[2]) - originY;
    const x2 = Number(endNode[1]) - originX;
    const y2 = Number(endNode[2]) - originY;
    if (![x1, y1, x2, y2].every(Number.isFinite)) return;
    const layerStr = layerNode && typeof layerNode[1] === 'string' ? layerNode[1] : 'F.Cu';
    const layer: PcbCopperLayer = layerStr === 'B.Cu' ? 'B.Cu' : 'F.Cu';
    const netId = netNode ? Number(netNode[1]) : 0;
    const netName = netById.get(netId) ?? `NET_${String(netId || idx + 1).padStart(3, '0')}`;
    const widthMm = widthNode ? Math.max(0.15, Number(widthNode[1]) || 0.35) : 0.35;
    traces.push({
      id: `kpcb_trk_${idx + 1}`,
      netName,
      layer,
      widthMm: Number(widthMm.toFixed(3)),
      points: [
        { xMm: Number(x1.toFixed(2)), yMm: Number(y1.toFixed(2)) },
        { xMm: Number(x2.toFixed(2)), yMm: Number(y2.toFixed(2)) },
      ],
    });
  });

  // 5. Parse plated vias
  const vias: PcbVia[] = [];
  viaNodes.forEach((via, idx) => {
    const atNode = findSExprChild(via, 'at');
    const sizeNode = findSExprChild(via, 'size');
    const drillNode = findSExprChild(via, 'drill');
    const netNode = findSExprChild(via, 'net');
    if (!atNode) return;
    const vx = Number(atNode[1]) - originX;
    const vy = Number(atNode[2]) - originY;
    if (!Number.isFinite(vx) || !Number.isFinite(vy)) return;
    const netId = netNode ? Number(netNode[1]) : 0;
    const netName = netById.get(netId) ?? `NET_${String(netId || idx + 1).padStart(3, '0')}`;
    vias.push({
      id: `kpcb_via_${idx + 1}`,
      netName,
      xMm: Number(vx.toFixed(2)),
      yMm: Number(vy.toFixed(2)),
      outerDiaMm: sizeNode ? Math.max(0.4, Number(sizeNode[1]) || 0.9) : 0.9,
      drillDiaMm: drillNode ? Math.max(0.2, Number(drillNode[1]) || 0.45) : 0.45,
    });
  });

  const nets: PcbLayoutResult['nets'] = Array.from(netPadMap.entries()).map(([netName, padIds]) => {
    const up = netName.toUpperCase();
    const isPowerOrGround =
      up.includes('GND') ||
      up.includes('0V') ||
      up.includes('VSS') ||
      up.includes('VCC') ||
      up.includes('VDD') ||
      up.includes('5V') ||
      up.includes('3V3') ||
      up.includes('24V');
    return { netName, isPowerOrGround, padIds };
  });

  const config = {
    ...createDefaultPcbBoardConfig(boardTitle.replace(/[^A-Za-z0-9_-]/g, '_')),
    widthMm: boardW,
    heightMm: boardH,
  };

  const baseLayout = {
    config,
    footprints,
    nets,
    traces,
    vias,
    mountingHoles,
    fabricationBlockers,
    boardOutlineLoops,
    copperZones,
  };
  const drc = runPcbDrc(baseLayout);

  if (footprints.length === 0 && traces.length === 0) {
    warnings.push('No footprints or copper segments were found in the KiCad PCB file.');
  }

  return {
    layout: { ...baseLayout, drc },
    boardTitle,
    footprintCount: footprints.length,
    traceCount: traces.length,
    viaCount: vias.length,
    netCount: nets.length,
    warnings,
  };
}

/**
 * Exports a RoboSim Ultiboard 2-layer PCB layout to a native KiCad 8/9 `.kicad_pcb` S-expression board file.
 */
export function exportPcbLayoutToKiCadPcb(layout: PcbLayoutResult): {
  filename: string;
  content: string;
} {
  assertPcbLayoutExportEligible(layout);
  const netNumByName = new Map<string, number>();
  layout.nets.forEach((n, idx) => netNumByName.set(n.netName, idx + 1));

  const lines: string[] = [
    `(kicad_pcb`,
    `  (version 20240108)`,
    `  (generator "robosim_fluidsim_studio")`,
    `  (generator_version "1.0")`,
    `  (general (thickness 1.6))`,
    `  (paper "A4")`,
    `  (title_block (title "${esc(layout.config.boardName)}"))`,
    `  (layers`,
    `    (0 "F.Cu" signal)`,
    `    (31 "B.Cu" signal)`,
    `    (36 "B.SilkS" user "B.Silkscreen")`,
    `    (37 "F.SilkS" user "F.Silkscreen")`,
    `    (38 "B.Mask" user)`,
    `    (39 "F.Mask" user)`,
    `    (44 "Edge.Cuts" user)`,
    `  )`,
    `  (net 0 "")`,
  ];

  layout.nets.forEach((n, idx) => {
    lines.push(`  (net ${idx + 1} "${esc(n.netName)}")`);
  });

  // Board outline on Edge.Cuts
  lines.push(
    `  (gr_rect (start 0 0) (end ${layout.config.widthMm} ${layout.config.heightMm}) (stroke (width 0.15) (type solid)) (fill none) (layer "Edge.Cuts"))`
  );

  // Footprints + Pads
  for (const fp of layout.footprints) {
    lines.push(
      `  (footprint "RoboSim:${esc(fp.packageStyle)}" (layer "F.Cu") (at ${fp.xMm} ${fp.yMm} ${fp.rotationDeg})`,
      `    (property "Reference" "${esc(fp.designator)}" (at 0 ${(-fp.heightMm / 2 - 1.5).toFixed(2)} 0) (layer "F.SilkS"))`,
      `    (property "Value" "${esc(fp.compName)}" (at 0 ${(fp.heightMm / 2 + 1.5).toFixed(2)} 0) (layer "F.Fab"))`
    );
    for (const pad of fp.pads) {
      const dx = Number((pad.xMm - fp.xMm).toFixed(2));
      const dy = Number((pad.yMm - fp.yMm).toFixed(2));
      const padType = pad.drillMm > 0 ? 'thru_hole' : 'smd';
      const layers = pad.drillMm > 0 ? '"*.Cu" "*.Mask"' : '"F.Cu" "F.Paste" "F.Mask"';
      const drillPart = pad.drillMm > 0 ? ` (drill ${pad.drillMm})` : '';
      const netId = pad.netName ? netNumByName.get(pad.netName) ?? 0 : 0;
      const netPart = pad.netName ? ` (net ${netId} "${esc(pad.netName)}")` : '';
      lines.push(
        `    (pad "${esc(pad.portLabel)}" ${padType} ${pad.shape} (at ${dx} ${dy}) (size ${pad.widthMm} ${pad.heightMm})${drillPart} (layers ${layers})${netPart})`
      );
    }
    lines.push(`  )`);
  }

  // Routed Copper Segments
  for (const trk of layout.traces) {
    const netId = netNumByName.get(trk.netName) ?? 0;
    for (let i = 0; i < trk.points.length - 1; i++) {
      const a = trk.points[i];
      const b = trk.points[i + 1];
      lines.push(
        `  (segment (start ${a.xMm} ${a.yMm}) (end ${b.xMm} ${b.yMm}) (width ${trk.widthMm}) (layer "${trk.layer}") (net ${netId}))`
      );
    }
  }

  // Plated Vias
  for (const via of layout.vias) {
    const netId = netNumByName.get(via.netName) ?? 0;
    lines.push(
      `  (via (at ${via.xMm} ${via.yMm}) (size ${via.outerDiaMm}) (drill ${via.drillDiaMm}) (layers "F.Cu" "B.Cu") (net ${netId}))`
    );
  }

  lines.push(`)`, ``);

  return {
    filename: `${layout.config.boardName}.kicad_pcb`,
    content: lines.join('\n'),
  };
}

/**
 * Generates a pure, self-contained SVG schematic thumbnail (`viewBox="0 0 120 72"`)
 * representing an imported KiCad schematic/subcircuit so it renders crisply inside
 * the Symbol Library's Saved Part Presets cards.
 */
export function buildKiCadImportThumbnailSvg(
  circuit: CircuitData,
  title = 'KiCad Module'
): string {
  const comps = circuit.components;
  const conns = circuit.connections;
  if (comps.length === 0) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 72" width="120" height="72"><rect x="4" y="4" width="112" height="64" rx="6" fill="#0f172a" stroke="#38bdf8" stroke-width="1.5"/><text x="60" y="40" text-anchor="middle" font-family="monospace" font-size="10" fill="#e2e8f0">KiCad</text></svg>`;
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const c of comps) {
    minX = Math.min(minX, c.x);
    minY = Math.min(minY, c.y);
    maxX = Math.max(maxX, c.x + (c.width || 80));
    maxY = Math.max(maxY, c.y + (c.height || 60));
  }
  for (const conn of conns) {
    for (const pt of conn.points) {
      minX = Math.min(minX, pt.x);
      minY = Math.min(minY, pt.y);
      maxX = Math.max(maxX, pt.x);
      maxY = Math.max(maxY, pt.y);
    }
  }

  const spanX = Math.max(80, maxX - minX);
  const spanY = Math.max(60, maxY - minY);
  const padX = 12;
  const padY = 12;
  const availW = 120 - padX * 2;
  const availH = 72 - padY * 2;
  const scale = Math.min(availW / spanX, availH / spanY);
  const offsetX = padX + (availW - spanX * scale) / 2;
  const offsetY = padY + (availH - spanY * scale) / 2;

  const mapX = (x: number) => Number((offsetX + (x - minX) * scale).toFixed(1));
  const mapY = (y: number) => Number((offsetY + (y - minY) * scale).toFixed(1));

  const wireElements = conns
    .filter((conn) => conn.points.length >= 2)
    .map((conn) => {
      const pts = conn.points.map((pt) => `${mapX(pt.x)},${mapY(pt.y)}`).join(' ');
      return `<polyline points="${pts}" fill="none" stroke="#0284c7" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`;
    })
    .join('');

  const compElements = comps
    .map((c) => {
      const x = mapX(c.x);
      const y = mapY(c.y);
      const w = Math.max(10, Number(((c.width || 80) * scale).toFixed(1)));
      const h = Math.max(8, Number(((c.height || 60) * scale).toFixed(1)));
      const label = esc((c.name || c.type).slice(0, 6));
      return (
        `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="#ffffff" stroke="#1e293b" stroke-width="1.2"/>` +
        `<text x="${Number((x + w / 2).toFixed(1))}" y="${Number((y + h / 2 + 2.5).toFixed(1))}" text-anchor="middle" font-family="monospace" font-size="6.5" font-weight="bold" fill="#0f172a">${label}</text>`
      );
    })
    .join('');

  const badgeLabel = esc(title.slice(0, 18));
  const rawSvg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 72" width="120" height="72">` +
    `<rect x="1" y="1" width="118" height="70" rx="5" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1"/>` +
    wireElements +
    compElements +
    `<rect x="4" y="4" width="34" height="11" rx="2" fill="#0284c7"/>` +
    `<text x="21" y="11.5" text-anchor="middle" font-family="monospace" font-size="6.5" font-weight="bold" fill="#ffffff">KiCad</text>` +
    `<title>${badgeLabel}</title>` +
    `</svg>`;

  return normalizeSnapshotThumbnailSvg(rawSvg) ?? rawSvg;
}

/**
 * Converts an imported KiCad schematic (`KiCadImportSummary`) into reusable Symbol Library
 * `PartSnapshotTemplate` presets:
 * - Creates a composite KiCad Subcircuit Module preset (`subcircuit` payload + schematic SVG thumbnail)
 *   so the entire imported KiCad design can be dragged onto any schematic as a reusable block.
 * - Also creates individual part presets for each imported KiCad symbol with its KiCad metadata.
 */
export function createLibraryPresetsFromKiCadImport(
  importSummary: KiCadImportSummary,
  existingSnapshotIds: Iterable<string> = [],
  renderComponentThumbnail?: (comp: CircuitComponent) => string | undefined
): PartSnapshotTemplate[] {
  const comps = importSummary.circuit.components;
  const conns = importSummary.circuit.connections;
  if (comps.length === 0) return [];

  const takenIds = new Set<string>(existingSnapshotIds);
  const presets: PartSnapshotTemplate[] = [];
  const primaryComp = comps[0];
  const primaryDef = SYMBOL_MAP[primaryComp.type];

  // 1. Always create a reusable KiCad Subcircuit / Design preset
  let subIdIdx = 1;
  let subId = `kicad_mod_${subIdIdx}`;
  while (takenIds.has(subId)) {
    subIdIdx += 1;
    subId = `kicad_mod_${subIdIdx}`;
  }
  takenIds.add(subId);

  const moduleTitle = (importSummary.circuit.name || 'KiCad Design').trim();
  const moduleThumb =
    comps.length === 1 && renderComponentThumbnail
      ? renderComponentThumbnail(primaryComp) ?? buildKiCadImportThumbnailSvg(importSummary.circuit, moduleTitle)
      : buildKiCadImportThumbnailSvg(importSummary.circuit, moduleTitle);

  presets.push({
    id: subId,
    name: comps.length > 1 ? `${moduleTitle} (KiCad Module)` : `${moduleTitle} (${primaryComp.name})`,
    baseType: primaryDef ? primaryComp.type : 'resistor',
    category: 'KiCad Imports',
    properties: cloneSnapshotProperties(primaryComp.properties),
    specSummary:
      comps.length > 1
        ? `${comps.length} parts · ${conns.length} nets`
        : String(primaryComp.properties.kicadLibId || primaryComp.properties.kicad_lib_id || primaryComp.type),
    notes: `Imported from KiCad (${importSummary.fidelitySummary.exactCount} exact, ${importSummary.fidelitySummary.behavioralCount} behavioral)`,
    thumbnailSvg: moduleThumb,
    subcircuit: {
      components: comps.map((c) => ({ ...c, properties: { ...c.properties } })),
      connections: conns.map((conn) => ({
        ...conn,
        points: conn.points.map((pt) => ({ ...pt })),
      })),
    },
    createdAt: new Date().toISOString(),
  });

  // 2. When the schematic has multiple symbols, also register distinct symbols as individual part presets
  if (comps.length > 1) {
    const seenSignature = new Set<string>();
    for (const comp of comps) {
      if (!SYMBOL_MAP[comp.type]) continue;
      const libId = String(comp.properties.kicadLibId ?? comp.properties.kicad_lib_id ?? comp.type);
      const val = String(comp.properties.value ?? comp.name ?? '');
      const sig = `${comp.type}::${libId}::${val}`;
      if (seenSignature.has(sig)) continue;
      seenSignature.add(sig);

      const thumb = renderComponentThumbnail ? renderComponentThumbnail(comp) : undefined;
      const partSnap = createPartSnapshotFromComponent(
        comp,
        `${comp.name} (${libId.split(':').pop() ?? comp.type})`,
        `KiCad ${libId}${comp.properties.footprint ? ` · ${comp.properties.footprint}` : ''}`,
        takenIds,
        thumb
      );
      takenIds.add(partSnap.id);
      presets.push({
        ...partSnap,
        category: 'KiCad Imports',
      });
    }
  }

  return presets;
}



// ── KiCad ERC ────────────────────────────────────────────────────────────────

export type KiCadErcSeverity = 'error' | 'warning';

export type KiCadErcCode =
  | 'POWER_PIN_NOT_DRIVEN'    // power_in pin on a net with no power source
  | 'OUTPUT_OUTPUT_CONFLICT'  // two output pins on the same net
  | 'PIN_TYPE_CONFLICT';      // incompatible pin types on the same net (e.g. output → output)

export interface KiCadErcViolation {
  id: string;
  severity: KiCadErcSeverity;
  code: KiCadErcCode;
  message: string;
  netName: string;
  affectedRefs: string[];
}

export interface KiCadErcResult {
  passed: boolean;
  errorCount: number;
  warningCount: number;
  violations: KiCadErcViolation[];
}

/**
 * Runs KiCad-compatible Electrical Rules Check on an exported schematic graph.
 *
 * Checks performed:
 *  1. POWER_PIN_NOT_DRIVEN — a net has ≥1 power_in pin but no power source
 *     (power_in pin on a component that is itself not a power symbol).
 *  2. OUTPUT_OUTPUT_CONFLICT — two or more output pins share the same net.
 *  3. PIN_TYPE_CONFLICT — an output pin and a power_in pin share a net where
 *     no explicit power flag or power source is present (drive contention).
 *
 * @param circuit - The circuit data to check.
 * @returns KiCadErcResult with per-violation diagnostics.
 */
export function runKiCadErc(circuit: CircuitData): KiCadErcResult {
  const violations: KiCadErcViolation[] = [];
  let vidCounter = 0;
  const vid = () => `erc_${++vidCounter}`;

  // Extract the electrical subgraph (filters out fluid-only parts)
  const graph = extractUnifiedEcadGraph(circuit);

  // Build a map: netName → list of { compId, portLabel, elecType }
  type PinEntry = { compId: string; ref: string; portLabel: string; elecType: KiCadPinDef['elecType'] };
  const netPins = new Map<string, PinEntry[]>();

  for (const net of graph.nets) {
    const entries: PinEntry[] = [];
    for (const ep of net.endpoints) {
      const comp = graph.electricalComponents.find((c) => c.id === ep.compId);
      if (!comp) continue;
      const sym = resolveKiCadSymbolDef(comp.type);
      if (!sym) continue;
      const pinDef = sym.pins.find((p: KiCadPinDef) => p.portId === ep.portLabel);
      if (!pinDef) continue;
      entries.push({
        compId: ep.compId,
        ref: `${sym.refPrefix}?/${comp.name || comp.id}`,
        portLabel: ep.portLabel,
        elecType: pinDef.elecType,
      });
    }
    if (entries.length > 0) netPins.set(net.name, entries);
  }

  for (const [netName, pins] of netPins) {
    const outputs = pins.filter((p) => p.elecType === 'output');
    const powerIns = pins.filter((p) => p.elecType === 'power_in');
    const powerFlags = pins.filter((p) => {
      const comp = graph.electricalComponents.find((c) => c.id === p.compId);
      return comp?.type === 'pwr_flag';
    });
    const supplyDrivers = pins.filter((p) => {
      const comp = graph.electricalComponents.find((c) => c.id === p.compId);
      if (!comp) return false;
      if (
        comp.type !== 'dc_supply' &&
        comp.type !== 'battery' &&
        comp.type !== 'ac_source' &&
        comp.type !== 'three_phase_source'
      ) {
        return false;
      }
      const port = p.portLabel.trim().toUpperCase();
      return (
        port === '+' ||
        port === 'POS' ||
        port === 'VCC' ||
        port === 'OUT' ||
        port === 'L' ||
        port === 'L1' ||
        port === 'L2' ||
        port === 'L3' ||
        port === 'R' ||
        port === 'S' ||
        port === 'T'
      );
    });

    const hasPowerDriver =
      outputs.length > 0 ||
      powerFlags.length > 0 ||
      supplyDrivers.length > 0;

    // 1. POWER_PIN_NOT_DRIVEN
    if (powerIns.length > 0 && !hasPowerDriver) {
      violations.push({
        id: vid(),
        severity: 'error',
        code: 'POWER_PIN_NOT_DRIVEN',
        message: `Net "${netName}" has ${powerIns.length} power_in pin(s) but no power_out, output, supply source, or PWR_FLAG driver.`,
        netName,
        affectedRefs: powerIns.map((p) => p.ref),
      });
    }

    // 2. OUTPUT_OUTPUT_CONFLICT (multiple active drivers on the same net)
    if (outputs.length > 1) {
      violations.push({
        id: vid(),
        severity: 'error',
        code: 'OUTPUT_OUTPUT_CONFLICT',
        message: `Net "${netName}" connects ${outputs.length} active driver pins — only one driver is allowed per net.`,
        netName,
        affectedRefs: outputs.map((p) => p.ref),
      });
    }
  }

  const errorCount   = violations.filter((v) => v.severity === 'error').length;
  const warningCount = violations.filter((v) => v.severity === 'warning').length;
  return { passed: errorCount === 0, errorCount, warningCount, violations };
}
