import * as THREE from 'three';
import { CircuitComponent, PortSide } from '../../types/circuit';
import { getMcuBoardSpec } from '../../engine/mcuEngine';
import { MCU_TYPES, SYMBOL_MAP, THREE_POS_VALVE_TYPES } from '../../symbols/catalog';
import {
  EXPANDED_HYDRAULIC_IDS,
  EXPANDED_PNEUMATIC_IDS,
  EXPANDED_SMD_IDS,
} from '../../symbols/expandedCatalog';

export type PortFittingKind =
  | 'hydraulic_hex'
  | 'pneumatic_push'
  | 'pilot_port'
  | 'flange'
  | 'terminal_pos'
  | 'terminal_neg'
  | 'terminal_signal';

export interface PortAnchor3D {
  /** Local-space fitting tip position relative to rig.root */
  pos: THREE.Vector3;
  /** Outward unit exit direction in rig.root local space */
  dir: THREE.Vector3;
}

export interface InternalPortSpec3D {
  /** Catalog port label (e.g. 'A', 'B', 'P', 'T', 'R', 'S', 'X', '+', '-', 'I1', 'Q1') */
  label: string;
  /** Canonical catalog key (`${side}:${label}`) */
  key: string;
  /** Schematic side from SYMBOL_MAP */
  side: PortSide;
  /** Local-space mount point flush with the physical 3D housing surface */
  mountPos: THREE.Vector3;
  /** Local-space exact hose/cable termination tip (`mountPos + outwardDir * fittingLength`) */
  tipPos: THREE.Vector3;
  /** Local-space unit outward exit vector along the fitting axis */
  outwardDir: THREE.Vector3;
  /** Physical length of the port fitting / binding post (meters) */
  fittingLength: number;
  /** Physical outer radius of the fitting / terminal (meters) */
  fittingRadius: number;
  /** Hardware fitting style used by the 3D builder */
  fittingKind: PortFittingKind;
}

export interface ComponentPortMap3D {
  compType: string;
  /** Exact per-port specs indexed by catalog port label */
  ports: Record<string, InternalPortSpec3D>;
  /** Exact per-port specs also indexed by canonical `${side}:${label}` key */
  portsByKey: Record<string, InternalPortSpec3D>;
  /** Ordered list of all physical port specs on this component */
  portList: InternalPortSpec3D[];
  /** Fallback local anchor if an unknown port reference is requested */
  fallbackAnchor: PortAnchor3D;
}

/** Explicit physical property input accepted by cylinder geometry calculators & builders */
export interface CylinderPropertiesInput {
  bore?: number;
  rodDiameter?: number;
  rod_diameter?: number;
  stroke?: number;
  stages?: number;
  material?: string;
  type?: string;
}

/** Calibrated mm -> 3D scene meters conversion for cylinder radial dimensions (bore & rod radii) */
export const CYLINDER_RADIAL_SCALE = 0.0092;
/** Calibrated mm -> 3D scene meters conversion for cylinder axial stroke & piston rod travel */
export const CYLINDER_STROKE_SCALE = 0.0038;

export interface CylinderParametricDims {
  boreMm: number;
  rodDiameterMm: number;
  strokeMm: number;
  stages: number;
  boreRadius: number;
  rodRadius: number;
  deadLength: number;
  barrelLength: number;
  strokeTravel: number;
  initialExtension: number;
  capThickness: number;
  capSize: number;
  saddleHeight: number;
  saddleLength: number;
  saddleWidth: number;
  centerY: number;
  rearCapX: number;
  frontCapX: number;
  glandRadius: number;
  glandLength: number;
  pistonRestX: number;
  visibleStub: number;
  rodShaftLength: number;
  clevisLength: number;
  clevisHeight: number;
  clevisWidth: number;
  pinRadius: number;
  tieRodRadius: number;
  tieRodOffset: number;
  portFitLength: number;
  portFitRadius: number;
}

export interface DirectionalValveParametricDims {
  is3Pos: boolean;
  sizeScale: number;
  subplateW: number;
  subplateH: number;
  subplateD: number;
  bodyW: number;
  bodyH: number;
  bodyD: number;
  coilW: number;
  springCapL: number;
  spoolW: number;
  spoolH: number;
  spoolD: number;
  spoolTravel: number;
}

export interface PumpParametricDims {
  isPneumatic: boolean;
  isPowerUnit: boolean;
  scale: number;
  skidW: number;
  skidH: number;
  skidD: number;
  motorR: number;
  motorL: number;
  motorY: number;
  headX: number;
  headW: number;
  headSize: number;
  rotorHubR: number;
  rotorBladeW: number;
}

export interface MotorParametricDims {
  isPneumatic: boolean;
  isReversible: boolean;
  scale: number;
  baseH: number;
  casingR: number;
  casingL: number;
  casingX: number;
  casingY: number;
  shaftR: number;
  shaftL: number;
  wheelR: number;
  wheelT: number;
}

export interface TankParametricDims {
  scale: number;
  tankW: number;
  tankH: number;
  tankD: number;
  footW: number;
  footH: number;
  lidH: number;
  lidY: number;
  breatherR: number;
  breatherH: number;
}

export interface AccumulatorParametricDims {
  scale: number;
  shellR: number;
  shellH: number;
  baseH: number;
  neckY: number;
  neckR: number;
  neckH: number;
  gasValveR: number;
  gasValveH: number;
}

export interface DinModuleParametricDims {
  railW: number;
  housingW: number;
  housingH: number;
  housingD: number;
  topY: number;
  isGroundLug: boolean;
}

export interface InlineBlockParametricDims {
  scale: number;
  blockW: number;
  blockH: number;
  blockD: number;
  centerY: number;
  bonnetTopR: number;
  bonnetBotR: number;
  bonnetH: number;
  knobR: number;
  knobH: number;
}

// ============================================================================
// Parametric Geometry Calculators (Shared between Port Mapper & 3D Builder)
// ============================================================================

function isCircuitComponent(
  input: CircuitComponent | CylinderPropertiesInput
): input is CircuitComponent {
  return 'properties' in input && typeof (input as CircuitComponent).properties === 'object';
}

/**
 * Pure parametric cylinder dimension calculator driven directly by physical properties
 * (`bore` mm, `rodDiameter` / `rod_diameter` mm, `stroke` mm, optional `stages` for telescopic cylinders).
 * Accepts either a full `CircuitComponent` or an explicit `{ bore, rodDiameter, stroke }` input.
 */
export function computeCylinderGeometryParams(
  input: CircuitComponent | CylinderPropertiesInput
): CylinderParametricDims {
  const props = isCircuitComponent(input) ? input.properties : input;
  const compType = isCircuitComponent(input) ? input.type : input.type ?? 'cylinder_double';

  const boreMm = THREE.MathUtils.clamp(Number(props.bore ?? 50), 10, 400);
  const isPlunger = compType === 'plunger_cylinder';
  const defaultRodRatio = isPlunger ? 0.72 : 0.4;
  const defaultRodMm = Math.round(boreMm * defaultRodRatio);
  const rawRodVal =
    (props as Record<string, unknown>).rodDiameter ??
    (props as Record<string, unknown>).rod_diameter ??
    defaultRodMm;
  const rawRodMm = Number(rawRodVal);
  const rodDiameterMm = THREE.MathUtils.clamp(
    Number.isFinite(rawRodMm) && rawRodMm > 0 ? rawRodMm : defaultRodMm,
    Math.max(4, boreMm * 0.16),
    boreMm * 0.88
  );
  const strokeMm = THREE.MathUtils.clamp(Number(props.stroke ?? 200), 20, 2000);
  const isTelescopic = compType === 'cylinder_telescopic';
  const stages = isTelescopic ? THREE.MathUtils.clamp(Math.round(Number(props.stages ?? 3)), 2, 5) : 1;

  const rawExt = Number(
    (props as Record<string, unknown>).extension ??
      (props as Record<string, unknown>).position ??
      0
  );
  const initialExtension = THREE.MathUtils.clamp(Number.isFinite(rawExt) ? rawExt : 0, 0, 1);

  // Continuous engineering scale: strictly proportional across the entire ISO bore/rod/stroke range
  const boreRadius = (boreMm / 2) * CYLINDER_RADIAL_SCALE;
  const rodRadius = Math.min((rodDiameterMm / 2) * CYLINDER_RADIAL_SCALE, boreRadius * 0.88);
  const strokeTravel = strokeMm * CYLINDER_STROKE_SCALE;

  // Dynamic barrel length = effective axial stroke + piston-head/seal/cushion dead length
  // (scales directly with bore, rodDiameter, and stroke — zero hardcoded geometric constants)
  const capThickness = boreRadius * 0.54;
  const deadLength = boreRadius * 1.37 + rodRadius * 0.45;
  const barrelLength = isTelescopic
    ? strokeTravel / Math.max(1.45, stages * 0.72) + deadLength * 0.95
    : strokeTravel + deadLength;

  const capSize = boreRadius * 2.34;
  const saddleHeight = boreRadius * 0.56;
  const saddleLength = barrelLength + capThickness * 2.6;
  const saddleWidth = capSize + boreRadius * 0.34;
  const centerY = saddleHeight + capSize / 2;

  const rearCapX = -barrelLength / 2 - capThickness / 2;
  const frontCapX = barrelLength / 2 + capThickness / 2;
  const glandRadius = Math.min(capSize * 0.44, Math.max(rodRadius * 1.42, boreRadius * 0.52));
  const glandLength = capThickness * 0.62;

  // Retracted rod origin sits at the front face of the front end-cap; visible stub clears gland + rod thread
  const pistonRestX = frontCapX + capThickness / 2;
  const visibleStub = glandLength + rodRadius * 2.0;
  // Shaft extends from inside the front gland/piston engagement all the way through full strokeTravel + stub
  const rodShaftLength = strokeTravel + visibleStub + capThickness * 0.85;

  const clevisLength = rodRadius * 2.1;
  const clevisHeight = rodRadius * 2.55;
  const clevisWidth = clevisHeight * 0.88;
  const pinRadius = rodRadius * 0.46;
  const tieRodRadius = boreRadius * 0.095;
  const tieRodOffset = capSize * 0.38;
  const portFitLength = THREE.MathUtils.clamp(boreRadius * 0.58, 0.075, 0.22);
  const portFitRadius = THREE.MathUtils.clamp(boreRadius * 0.22, 0.032, 0.11);

  return {
    boreMm,
    rodDiameterMm,
    strokeMm,
    stages,
    boreRadius,
    rodRadius,
    deadLength,
    barrelLength,
    strokeTravel,
    initialExtension,
    capThickness,
    capSize,
    saddleHeight,
    saddleLength,
    saddleWidth,
    centerY,
    rearCapX,
    frontCapX,
    glandRadius,
    glandLength,
    pistonRestX,
    visibleStub,
    rodShaftLength,
    clevisLength,
    clevisHeight,
    clevisWidth,
    pinRadius,
    tieRodRadius,
    tieRodOffset,
    portFitLength,
    portFitRadius,
  };
}

export function computeDirectionalValveGeometryParams(
  comp: CircuitComponent
): DirectionalValveParametricDims {
  const def = SYMBOL_MAP[comp.type];
  const portCount = def?.ports.length ?? 4;
  const is3Pos = THREE_POS_VALVE_TYPES.has(comp.type);
  const ratedQ = Number(comp.properties.rated_flow_lpm ?? 40);
  const sizeScale = THREE.MathUtils.clamp(0.88 + (ratedQ / 80) * 0.28, 0.85, 1.35);

  const subplateW = Math.max(1.12, (0.85 + portCount * 0.11) * sizeScale);
  const subplateH = 0.16 * sizeScale;
  const subplateD = 0.74 * sizeScale;
  const bodyW = subplateW * 0.72;
  const bodyH = 0.42 * sizeScale;
  const bodyD = 0.56 * sizeScale;
  const coilW = 0.28 * sizeScale;
  const springCapL = 0.22 * sizeScale;
  const spoolW = bodyW * 0.32;
  const spoolH = bodyH * 0.28;
  const spoolD = 0.075 * sizeScale;
  const spoolTravel = bodyW * 0.24;

  return {
    is3Pos,
    sizeScale,
    subplateW,
    subplateH,
    subplateD,
    bodyW,
    bodyH,
    bodyD,
    coilW,
    springCapL,
    spoolW,
    spoolH,
    spoolD,
    spoolTravel,
  };
}

export function computePumpGeometryParams(comp: CircuitComponent): PumpParametricDims {
  const isPneumatic = comp.type === 'compressor' || comp.type === 'air_supply';
  const isPowerUnit = comp.type === 'hydraulic_power_unit';
  const qRate = Number(comp.properties.flow_rate ?? (isPneumatic ? 500 : 30));
  const pMax = Number(comp.properties.pressure ?? comp.properties.pressure_max ?? (isPneumatic ? 6 : 150));
  const flowNorm = isPneumatic ? qRate / 500 : qRate / 30;
  const pressNorm = isPneumatic ? pMax / 6 : pMax / 150;
  const scale = THREE.MathUtils.clamp(0.78 + flowNorm * 0.18 + pressNorm * 0.08, 0.78, 1.45);

  const skidW = (isPowerUnit ? 1.48 : 1.32) * scale;
  const skidH = (isPowerUnit ? 0.34 : 0.12) * scale;
  const skidD = (isPowerUnit ? 0.92 : 0.78) * scale;
  const motorR = 0.31 * scale;
  const motorL = 0.66 * scale;
  const motorY = skidH + motorR;
  const headX = 0.45 * scale;
  const headW = 0.32 * scale;
  const headSize = 0.4 * scale;
  const rotorHubR = 0.078 * scale;
  const rotorBladeW = 0.078 * scale;

  return {
    isPneumatic,
    isPowerUnit,
    scale,
    skidW,
    skidH,
    skidD,
    motorR,
    motorL,
    motorY,
    headX,
    headW,
    headSize,
    rotorHubR,
    rotorBladeW,
  };
}

export function computeMotorGeometryParams(comp: CircuitComponent): MotorParametricDims {
  const isPneumatic = comp.type === 'air_motor';
  const isReversible = comp.type === 'motor_bi';
  const disp = Number(comp.properties.displacement ?? 25);
  const scale = THREE.MathUtils.clamp(0.82 + (disp / 40) * 0.35, 0.8, 1.4);
  const baseH = 0.12 * scale;
  const casingR = 0.33 * scale;
  const casingL = 0.56 * scale;
  const casingX = -0.08 * scale;
  const casingY = baseH + casingR;
  const shaftR = 0.078 * scale;
  const shaftL = 0.34 * scale;
  const wheelR = 0.28 * scale;
  const wheelT = 0.08 * scale;
  return {
    isPneumatic,
    isReversible,
    scale,
    baseH,
    casingR,
    casingL,
    casingX,
    casingY,
    shaftR,
    shaftL,
    wheelR,
    wheelT,
  };
}

export function computeTankGeometryParams(comp: CircuitComponent): TankParametricDims {
  const vol = Number(comp.properties.volume ?? 50);
  const scale = THREE.MathUtils.clamp(0.85 + (vol / 100) * 0.35, 0.85, 1.35);
  const tankW = 1.12 * scale;
  const tankH = 0.68 * scale;
  const tankD = 0.72 * scale;
  const footW = 0.16 * scale;
  const footH = 0.08 * scale;
  const lidH = 0.08 * scale;
  const lidY = footH + tankH + lidH;
  const breatherR = 0.088 * scale;
  const breatherH = 0.13 * scale;
  return { scale, tankW, tankH, tankD, footW, footH, lidH, lidY, breatherR, breatherH };
}

export function computeAccumulatorGeometryParams(comp: CircuitComponent): AccumulatorParametricDims {
  const vol = Number(comp.properties.volume ?? 1.0);
  const scale = THREE.MathUtils.clamp(0.8 + Math.cbrt(Math.max(0.05, vol)) * 0.28, 0.85, 1.45);
  const shellR = 0.26 * scale;
  const shellH = 0.82 * scale;
  const baseH = 0.14 * scale;
  const neckH = 0.14 * scale;
  const neckY = baseH + neckH / 2;
  const neckR = 0.1 * scale;
  const gasValveR = 0.048 * scale;
  const gasValveH = 0.11 * scale;
  return { scale, shellR, shellH, baseH, neckY, neckR, neckH, gasValveR, gasValveH };
}

export function computeDinModuleGeometryParams(comp: CircuitComponent): DinModuleParametricDims {
  const isGroundLug = comp.type === 'ground';
  const isPlc = comp.type === 'plc';
  const isCompactPlc = comp.type === 'plc_8i8o' || comp.type === 'plc_16i16o';
  const isMcu = MCU_TYPES.has(comp.type);
  const isRelayModule = comp.type === 'relay_module';
  const isLcdDisplay = comp.type === 'lcd_16x2';
  const isPowerRail = comp.type === 'rail_24v' || comp.type === 'rail_0v';
  const isWidePowerModule =
    comp.type === 'vfd_drive' ||
    comp.type === 'three_phase_source' ||
    comp.type === 'bridge_rectifier';
  const isMediumInstrument =
    comp.type === 'voltmeter' ||
    comp.type === 'ammeter' ||
    comp.type === 'multimeter' ||
    comp.type === 'wattmeter' ||
    comp.type === 'buck_converter' ||
    comp.type === 'ssr_module' ||
    comp.type === 'transformer' ||
    comp.type === 'ac_source' ||
    comp.type === 'current_source' ||
    comp.type === 'seven_seg';
  if (isLcdDisplay) {
    return {
      railW: 2.3,
      housingW: 2.12,
      housingH: 0.44,
      housingD: 0.96,
      topY: 0.52,
      isGroundLug: false,
    };
  }
  if (isGroundLug) {
    return {
      railW: 0.58,
      housingW: 0.42,
      housingH: 0.24,
      housingD: 0.38,
      topY: 0.32,
      isGroundLug: true,
    };
  }
  if (isPowerRail) {
    return {
      railW: 2.05,
      housingW: 1.92,
      housingH: 0.22,
      housingD: 0.36,
      topY: 0.3,
      isGroundLug: false,
    };
  }
  if (isMcu) {
    const mcuSpec = getMcuBoardSpec(comp.type);
    if (mcuSpec) {
      return {
        railW: mcuSpec.boardDimensions3D.railW,
        housingW: mcuSpec.boardDimensions3D.housingW,
        housingH: mcuSpec.boardDimensions3D.housingH,
        housingD: mcuSpec.boardDimensions3D.housingD,
        topY: mcuSpec.boardDimensions3D.housingH + 0.08,
        isGroundLug: false,
      };
    }
    return {
      railW: 2.15,
      housingW: 1.96,
      housingH: 0.22,
      housingD: 1.24,
      topY: 0.3,
      isGroundLug: false,
    };
  }
  if (isRelayModule) {
    return {
      railW: 1.64,
      housingW: 1.48,
      housingH: 0.34,
      housingD: 1.16,
      topY: 0.42,
      isGroundLug: false,
    };
  }
  if (isCompactPlc) {
    const is16 = comp.type === 'plc_16i16o';
    return {
      railW: is16 ? 3.55 : 2.38,
      housingW: is16 ? 3.38 : 2.22,
      housingH: 0.66,
      housingD: 0.78,
      topY: 0.74,
      isGroundLug: false,
    };
  }
  if (isWidePowerModule) {
    return {
      railW: 1.44,
      housingW: 1.26,
      housingH: 0.72,
      housingD: 0.74,
      topY: 0.8,
      isGroundLug: false,
    };
  }
  if (isPlc || isMediumInstrument) {
    return {
      railW: 1.24,
      housingW: 1.06,
      housingH: 0.6,
      housingD: 0.64,
      topY: 0.68,
      isGroundLug: false,
    };
  }
  return {
    railW: 0.92,
    housingW: 0.74,
    housingH: 0.56,
    housingD: 0.54,
    topY: 0.64,
    isGroundLug: false,
  };
}

export function computeInlineBlockGeometryParams(comp: CircuitComponent): InlineBlockParametricDims {
  const flowMax = Number(comp.properties.flow_max ?? 40);
  const powerKw = Number(comp.properties.power_kw ?? 5);
  const rawScale =
    comp.type === 'heat_exchanger'
      ? 0.88 + (powerKw / 15) * 0.35
      : 0.88 + (flowMax / 80) * 0.26;
  const scale = THREE.MathUtils.clamp(rawScale, 0.85, 1.35);

  const baseW =
    comp.type === 'air_service_unit'
      ? 0.96
      : comp.type === 'heat_exchanger'
        ? 0.88
        : comp.type === 'filter' || comp.type === 'flow_meter'
          ? 0.76
          : 0.72;
  const baseH = comp.type === 'air_service_unit' ? 0.52 : comp.type === 'heat_exchanger' ? 0.5 : 0.46;
  const baseD = comp.type === 'heat_exchanger' ? 0.56 : comp.type === 'air_service_unit' ? 0.48 : 0.52;

  const blockW = baseW * scale;
  const blockH = baseH * scale;
  const blockD = baseD * scale;
  const centerY = blockH / 2;

  return {
    scale,
    blockW,
    blockH,
    blockD,
    centerY,
    bonnetTopR: 0.16 * scale,
    bonnetBotR: 0.19 * scale,
    bonnetH: 0.25 * scale,
    knobR: 0.14 * scale,
    knobH: 0.1 * scale,
  };
}

// ============================================================================
// Internal Port Spec Constructor & Per-Component-Type Registry (All 65 Types)
// ============================================================================

function makePortSpec(
  label: string,
  side: PortSide,
  mountPos: THREE.Vector3,
  outwardDir: THREE.Vector3,
  fittingLength: number,
  fittingRadius: number,
  fittingKind: PortFittingKind
): InternalPortSpec3D {
  const dir = outwardDir.clone().normalize();
  const tipPos = mountPos.clone().addScaledVector(dir, fittingLength);
  return {
    label,
    key: `${side}:${label}`,
    side,
    mountPos: mountPos.clone(),
    tipPos,
    outwardDir: dir,
    fittingLength,
    fittingRadius,
    fittingKind,
  };
}

function finalizePortMap(
  compType: string,
  portList: InternalPortSpec3D[],
  fallbackAnchor: PortAnchor3D
): ComponentPortMap3D {
  const ports: Record<string, InternalPortSpec3D> = {};
  const portsByKey: Record<string, InternalPortSpec3D> = {};
  for (const spec of portList) {
    ports[spec.label] = spec;
    portsByKey[spec.key] = spec;
  }
  return { compType, ports, portsByKey, portList, fallbackAnchor };
}

type PortMapBuilderFn = (comp: CircuitComponent) => ComponentPortMap3D;

function buildHydraulicPumpPorts(comp: CircuitComponent): ComponentPortMap3D {
  const dims = computePumpGeometryParams(comp);
  const topMountY = dims.motorY + dims.headSize / 2;
  const fitLenP = 0.17 * dims.scale;
  const fitRadP = Math.max(0.048, 0.068 * dims.scale);
  const pSpec = makePortSpec(
    'P',
    'top',
    new THREE.Vector3(dims.headX, topMountY, 0),
    new THREE.Vector3(0, 1, 0),
    fitLenP,
    fitRadP,
    'flange'
  );
  const tMountPos = dims.isPowerUnit
    ? new THREE.Vector3(-dims.skidW * 0.24, dims.skidH, dims.skidD * 0.34)
    : new THREE.Vector3(dims.headX, dims.motorY - dims.headSize * 0.16, dims.headSize / 2);
  const tDir = dims.isPowerUnit ? new THREE.Vector3(0, 1, 0.25) : new THREE.Vector3(0, 0, 1);
  const tSpec = makePortSpec('T', 'bottom', tMountPos, tDir, 0.15 * dims.scale, Math.max(0.05, 0.072 * dims.scale), 'flange');
  return finalizePortMap(comp.type, [pSpec, tSpec], {
    pos: pSpec.tipPos.clone(),
    dir: pSpec.outwardDir.clone(),
  });
}

function buildPneumaticSourcePorts(comp: CircuitComponent): ComponentPortMap3D {
  const dims = computePumpGeometryParams(comp);
  const pSpec = makePortSpec(
    'P',
    'top',
    new THREE.Vector3(dims.headX, dims.motorY + dims.headSize / 2, 0),
    new THREE.Vector3(0, 1, 0),
    0.15 * dims.scale,
    Math.max(0.045, 0.058 * dims.scale),
    'pneumatic_push'
  );
  return finalizePortMap(comp.type, [pSpec], {
    pos: pSpec.tipPos.clone(),
    dir: pSpec.outwardDir.clone(),
  });
}

function buildCylinderPorts(
  comp: CircuitComponent,
  secondPortLabel: 'B' | 'T' | null,
  isPneumatic: boolean
): ComponentPortMap3D {
  const dims = computeCylinderGeometryParams(comp);
  const capTopY = dims.centerY + dims.capSize / 2;
  const kind: PortFittingKind = isPneumatic ? 'pneumatic_push' : 'hydraulic_hex';

  const list: InternalPortSpec3D[] = [
    makePortSpec(
      'A',
      'bottom',
      new THREE.Vector3(dims.rearCapX, capTopY, 0),
      new THREE.Vector3(0, 1, 0),
      dims.portFitLength,
      dims.portFitRadius,
      kind
    ),
  ];

  if (secondPortLabel) {
    list.push(
      makePortSpec(
        secondPortLabel,
        'bottom',
        new THREE.Vector3(dims.frontCapX, capTopY, 0),
        new THREE.Vector3(0, 1, 0),
        dims.portFitLength,
        dims.portFitRadius,
        kind
      )
    );
  }

  return finalizePortMap(comp.type, list, {
    pos: new THREE.Vector3(0, capTopY + dims.portFitLength, 0),
    dir: new THREE.Vector3(0, 1, 0),
  });
}

function buildMotorPorts(comp: CircuitComponent): ComponentPortMap3D {
  const dims = computeMotorGeometryParams(comp);
  const kind: PortFittingKind = dims.isPneumatic ? 'pneumatic_push' : 'hydraulic_hex';
  const fitLen = 0.13 * dims.scale;
  const fitRad = Math.max(0.042, 0.055 * dims.scale);

  if (dims.isReversible) {
    const portA = makePortSpec(
      'A',
      'left',
      new THREE.Vector3(
        dims.casingX - dims.casingL * 0.24,
        dims.casingY + dims.casingR * 0.82,
        -dims.casingR * 0.42
      ),
      new THREE.Vector3(0, 0.85, -0.52),
      fitLen,
      fitRad,
      kind
    );
    const portB = makePortSpec(
      'B',
      'right',
      new THREE.Vector3(
        dims.casingX + dims.casingL * 0.22,
        dims.casingY + dims.casingR * 0.82,
        dims.casingR * 0.42
      ),
      new THREE.Vector3(0, 0.85, 0.52),
      fitLen,
      fitRad,
      kind
    );
    return finalizePortMap(comp.type, [portA, portB], {
      pos: portA.tipPos.clone(),
      dir: portA.outwardDir.clone(),
    });
  }

  const topY = dims.casingY + dims.casingR;
  const portP = makePortSpec(
    'P',
    'top',
    new THREE.Vector3(dims.casingX - dims.casingL * 0.24, topY, -dims.casingR * 0.22),
    new THREE.Vector3(0, 0.96, -0.28),
    fitLen,
    fitRad,
    kind
  );
  const portT = makePortSpec(
    'T',
    'bottom',
    new THREE.Vector3(dims.casingX + dims.casingL * 0.22, topY, dims.casingR * 0.22),
    new THREE.Vector3(0, 0.96, 0.28),
    fitLen,
    fitRad,
    kind
  );
  return finalizePortMap(comp.type, [portP, portT], {
    pos: portP.tipPos.clone(),
    dir: portP.outwardDir.clone(),
  });
}

function buildDirectionalValvePorts(comp: CircuitComponent): ComponentPortMap3D {
  const def = SYMBOL_MAP[comp.type];
  const catalogPorts = def?.ports ?? [];
  const dims = computeDirectionalValveGeometryParams(comp);
  const isPneumatic = def?.domain === 'pneumatic';
  const kind: PortFittingKind = isPneumatic ? 'pneumatic_push' : 'hydraulic_hex';
  const fitLen = 0.125 * dims.sizeScale;
  const fitRad = Math.max(0.04, 0.05 * dims.sizeScale);

  const topPorts = catalogPorts.filter((p) => p.side === 'top');
  const bottomPorts = catalogPorts.filter((p) => p.side === 'bottom');
  const list: InternalPortSpec3D[] = [];

  topPorts.forEach((pd, idx) => {
    const frac = pd.offset ?? (topPorts.length === 1 ? 0.5 : (idx + 1) / (topPorts.length + 1));
    const px = (frac - 0.5) * (dims.bodyW * 0.78);
    const pz = -dims.bodyD * 0.2;
    const mountY = dims.subplateH + dims.bodyH;
    list.push(
      makePortSpec(
        pd.label,
        'top',
        new THREE.Vector3(px, mountY, pz),
        new THREE.Vector3(0, 1, 0),
        fitLen,
        fitRad,
        kind
      )
    );
  });

  bottomPorts.forEach((pd, idx) => {
    const frac = pd.offset ?? (bottomPorts.length === 1 ? 0.5 : (idx + 1) / (bottomPorts.length + 1));
    const px = (frac - 0.5) * (dims.subplateW * 0.78);
    const py = dims.subplateH * 0.62;
    const mountZ = dims.subplateD / 2;
    list.push(
      makePortSpec(
        pd.label,
        'bottom',
        new THREE.Vector3(px, py, mountZ),
        new THREE.Vector3(0, 0, 1),
        fitLen,
        fitRad,
        kind
      )
    );
  });

  const leftPorts = catalogPorts.filter((p) => p.side === 'left');
  const rightPorts = catalogPorts.filter((p) => p.side === 'right');
  const pilotFitLen = 0.105 * dims.sizeScale;
  const pilotFitRad = Math.max(0.032, 0.038 * dims.sizeScale);

  leftPorts.forEach((pd, idx) => {
    const frac = pd.offset ?? (leftPorts.length === 1 ? 0.5 : (idx + 1) / (leftPorts.length + 1));
    const pz = (frac - 0.5) * (dims.bodyD * 0.6);
    const py = dims.subplateH + dims.bodyH * 0.5;
    list.push(
      makePortSpec(
        pd.label,
        'left',
        new THREE.Vector3(-dims.bodyW / 2, py, pz),
        new THREE.Vector3(-1, 0, 0),
        pilotFitLen,
        pilotFitRad,
        'pilot_port'
      )
    );
  });

  rightPorts.forEach((pd, idx) => {
    const frac = pd.offset ?? (rightPorts.length === 1 ? 0.5 : (idx + 1) / (rightPorts.length + 1));
    const pz = (frac - 0.5) * (dims.bodyD * 0.6);
    const py = dims.subplateH + dims.bodyH * 0.5;
    list.push(
      makePortSpec(
        pd.label,
        'right',
        new THREE.Vector3(dims.bodyW / 2, py, pz),
        new THREE.Vector3(1, 0, 0),
        pilotFitLen,
        pilotFitRad,
        'pilot_port'
      )
    );
  });

  return finalizePortMap(comp.type, list, {
    pos: new THREE.Vector3(0, dims.subplateH + dims.bodyH + fitLen, 0),
    dir: new THREE.Vector3(0, 1, 0),
  });
}

function buildInlineManifoldPorts(
  comp: CircuitComponent,
  opts?: {
    isPneumatic?: boolean;
    pilotLabels?: string[];
  }
): ComponentPortMap3D {
  const def = SYMBOL_MAP[comp.type];
  const catalogPorts = def?.ports ?? [];
  const dims = computeInlineBlockGeometryParams(comp);
  const isPneumatic = opts?.isPneumatic ?? def?.domain === 'pneumatic';
  const pilotSet = new Set(opts?.pilotLabels ?? []);
  const defaultKind: PortFittingKind = isPneumatic ? 'pneumatic_push' : 'hydraulic_hex';

  const list: InternalPortSpec3D[] = [];
  for (const pd of catalogPorts) {
    const frac = pd.offset ?? 0.5;
    const span = (frac - 0.5) * 2;
    const isPilot = pilotSet.has(pd.label);
    const kind: PortFittingKind = isPilot ? 'pilot_port' : defaultKind;
    const fitLen = (isPilot ? 0.11 : 0.135) * dims.scale;
    const fitR = Math.max(0.036, (isPilot ? 0.038 : 0.052) * dims.scale);

    if (pd.side === 'left') {
      list.push(
        makePortSpec(
          pd.label,
          'left',
          new THREE.Vector3(-dims.blockW / 2, dims.centerY, span * dims.blockD * 0.34),
          new THREE.Vector3(-1, 0, 0),
          fitLen,
          fitR,
          kind
        )
      );
    } else if (pd.side === 'right') {
      list.push(
        makePortSpec(
          pd.label,
          'right',
          new THREE.Vector3(dims.blockW / 2, dims.centerY, span * dims.blockD * 0.34),
          new THREE.Vector3(1, 0, 0),
          fitLen,
          fitR,
          kind
        )
      );
    } else if (pd.side === 'top') {
      list.push(
        makePortSpec(
          pd.label,
          'top',
          new THREE.Vector3(span * dims.blockW * 0.34, dims.centerY + 0.03 * dims.scale, -dims.blockD / 2),
          new THREE.Vector3(0, 0, -1),
          fitLen,
          fitR,
          kind
        )
      );
    } else {
      list.push(
        makePortSpec(
          pd.label,
          'bottom',
          new THREE.Vector3(span * dims.blockW * 0.34, dims.centerY - 0.02 * dims.scale, dims.blockD / 2),
          new THREE.Vector3(0, 0, 1),
          fitLen,
          fitR,
          kind
        )
      );
    }
  }

  return finalizePortMap(comp.type, list, {
    pos: new THREE.Vector3(0, dims.blockH + 0.1 * dims.scale, 0),
    dir: new THREE.Vector3(0, 1, 0),
  });
}

function buildGaugePorts(comp: CircuitComponent, includeSwitchTerminal: boolean): ComponentPortMap3D {
  const list: InternalPortSpec3D[] = [
    makePortSpec(
      'P',
      'bottom',
      new THREE.Vector3(0, 0.1, 0.16),
      new THREE.Vector3(0, 0, 1),
      0.13,
      0.048,
      'pilot_port'
    ),
  ];
  if (includeSwitchTerminal) {
    list.push(
      makePortSpec(
        'S',
        'top',
        new THREE.Vector3(0, 1.0, 0),
        new THREE.Vector3(0, 1, 0),
        0.11,
        0.042,
        'terminal_signal'
      )
    );
  }
  return finalizePortMap(comp.type, list, {
    pos: list[0].tipPos.clone(),
    dir: list[0].outwardDir.clone(),
  });
}

function buildTankPorts(comp: CircuitComponent): ComponentPortMap3D {
  const dims = computeTankGeometryParams(comp);
  const retPortX = dims.tankW * 0.24;
  const tSpec = makePortSpec(
    'T',
    'top',
    new THREE.Vector3(retPortX, dims.lidY, 0),
    new THREE.Vector3(0, 1, 0),
    0.135 * dims.scale,
    Math.max(0.048, 0.062 * dims.scale),
    'flange'
  );
  return finalizePortMap(comp.type, [tSpec], {
    pos: tSpec.tipPos.clone(),
    dir: tSpec.outwardDir.clone(),
  });
}

function buildSilencerPorts(comp: CircuitComponent): ComponentPortMap3D {
  const tSpec = makePortSpec(
    'T',
    'top',
    new THREE.Vector3(0, 0.14, -0.14),
    new THREE.Vector3(0, 0, -1),
    0.12,
    0.052,
    'pneumatic_push'
  );
  return finalizePortMap(comp.type, [tSpec], {
    pos: tSpec.tipPos.clone(),
    dir: tSpec.outwardDir.clone(),
  });
}

function buildAccumulatorPorts(comp: CircuitComponent): ComponentPortMap3D {
  const dims = computeAccumulatorGeometryParams(comp);
  const pSpec = makePortSpec(
    'P',
    'bottom',
    new THREE.Vector3(0, dims.neckY, dims.neckR),
    new THREE.Vector3(0, 0, 1),
    0.135 * dims.scale,
    Math.max(0.046, 0.056 * dims.scale),
    'hydraulic_hex'
  );
  return finalizePortMap(comp.type, [pSpec], {
    pos: pSpec.tipPos.clone(),
    dir: pSpec.outwardDir.clone(),
  });
}

function buildDinModulePorts(comp: CircuitComponent): ComponentPortMap3D {
  const def = SYMBOL_MAP[comp.type];
  const catalogPorts = def?.ports ?? [];
  const dims = computeDinModuleGeometryParams(comp);
  const list: InternalPortSpec3D[] = [];

  if (dims.isGroundLug) {
    const gSpec = makePortSpec(
      'G',
      'top',
      new THREE.Vector3(0, dims.topY, 0),
      new THREE.Vector3(0, 1, 0),
      0.1,
      0.044,
      'terminal_neg'
    );
    return finalizePortMap(comp.type, [gSpec], {
      pos: gSpec.tipPos.clone(),
      dir: gSpec.outwardDir.clone(),
    });
  }

  const isMcu = MCU_TYPES.has(comp.type);
  const maxSpanX = isMcu ? dims.housingW * 0.44 : dims.housingW * 0.36;
  const maxSpanZ = isMcu ? dims.housingD * 0.40 : dims.housingD * 0.36;

  for (const pd of catalogPorts) {
    const frac = pd.offset ?? 0.5;
    const span = (frac - 0.5) * 2;
    let tx = 0;
    let tz = 0;

    if (pd.side === 'left') {
      tx = -maxSpanX;
      tz = span * maxSpanZ;
    } else if (pd.side === 'right') {
      tx = maxSpanX;
      tz = span * maxSpanZ;
    } else if (pd.side === 'top') {
      tx = span * maxSpanX;
      tz = -maxSpanZ;
    } else {
      tx = span * maxSpanX;
      tz = maxSpanZ;
    }

    const fittingKind: PortFittingKind =
      pd.label === '+' ||
      pd.label === '5V' ||
      pd.label === '3V3' ||
      pd.label.startsWith('3V3_') ||
      pd.label === 'VCC' ||
      pd.label === 'VIN' ||
      pd.label === 'VSYS' ||
      pd.label === 'VU' ||
      pd.label === 'VBAT' ||
      pd.label === 'AVCC' ||
      pd.label === 'AREF' ||
      pd.label === 'ADC_VREF' ||
      pd.label === 'L1' ||
      pd.label === 'L2' ||
      pd.label === 'L3' ||
      pd.label === 'IN+' ||
      pd.label === 'OUT+' ||
      pd.label === 'U' ||
      pd.label === 'AC1' ||
      pd.label === 'P1' ||
      pd.label === 'S1' ||
      pd.label === 'A'
        ? 'terminal_pos'
        : pd.label === '-' ||
            pd.label === 'G' ||
            pd.label === 'GND' ||
            pd.label.startsWith('GND') ||
            pd.label === 'AGND' ||
            pd.label === 'N' ||
            pd.label === '0V' ||
            pd.label === 'IN-' ||
            pd.label === 'AC2' ||
            pd.label === 'P2' ||
            pd.label === 'S2' ||
            pd.label === 'K'
          ? 'terminal_neg'
          : 'terminal_signal';

    list.push(
      makePortSpec(
        pd.label,
        pd.side,
        new THREE.Vector3(tx, dims.topY, tz),
        new THREE.Vector3(0, 1, 0),
        isMcu ? 0.075 : 0.095,
        isMcu ? 0.024 : 0.04,
        fittingKind
      )
    );
  }

  return finalizePortMap(comp.type, list, {
    pos: new THREE.Vector3(0, dims.topY + 0.095, 0),
    dir: new THREE.Vector3(0, 1, 0),
  });
}

function buildSmdIcPorts(comp: CircuitComponent): ComponentPortMap3D {
  const def = SYMBOL_MAP[comp.type];
  const catalogPorts = def?.ports ?? [];
  const dims = computeDinModuleGeometryParams(comp);
  const pinsPerSide = Math.max(4, Math.ceil(catalogPorts.length / 2));
  // Guarantee generous axial span along Z so 8..16 pins never overlap (spacing >= 0.085m)
  const spanZ = Math.max(dims.housingD * 0.42, (pinsPerSide - 1) * 0.055);
  const spanX = Math.max(dims.housingW * 0.36, 0.34);
  const topY = 0.08 + 0.16;

  const list: InternalPortSpec3D[] = [];
  for (const pd of catalogPorts) {
    const frac = pd.offset ?? 0.5;
    const span = (frac - 0.5) * 2;
    const tx = pd.side === 'left' ? -spanX : pd.side === 'right' ? spanX : span * spanX;
    const tz = pd.side === 'left' || pd.side === 'right' ? span * spanZ : pd.side === 'top' ? -spanZ : spanZ;

    const upper = pd.label.toUpperCase();
    const fittingKind: PortFittingKind =
      upper === 'VCC' || upper === 'VDD' || upper === 'VIN' || upper === 'VOUT' || upper === 'VREF' || upper === 'VAUX'
        ? 'terminal_pos'
        : upper.includes('GND')
          ? 'terminal_neg'
          : 'terminal_signal';

    list.push(
      makePortSpec(
        pd.label,
        pd.side,
        new THREE.Vector3(tx, topY, tz),
        new THREE.Vector3(0, 1, 0),
        0.075,
        0.024,
        fittingKind
      )
    );
  }

  return finalizePortMap(comp.type, list, {
    pos: new THREE.Vector3(0, topY + 0.075, 0),
    dir: new THREE.Vector3(0, 1, 0),
  });
}

function buildEmptyAnnotationPorts(comp: CircuitComponent): ComponentPortMap3D {
  return finalizePortMap(comp.type, [], {
    pos: new THREE.Vector3(0, 0.25, 0),
    dir: new THREE.Vector3(0, 1, 0),
  });
}

/**
 * Explicit, complete 3D internal port mapping registry for EVERY component type
 * in `SYMBOL_LIST` (all hydraulic, pneumatic, electrical, and digital symbols).
 */
export const COMPONENT_PORT_MAP_BUILDERS: Record<string, PortMapBuilderFn> = {
  // ---- HYDRAULIC SOURCES (6) ----
  gear_pump: buildHydraulicPumpPorts,
  pump: buildHydraulicPumpPorts,
  pump_vane: buildHydraulicPumpPorts,
  piston_pump: buildHydraulicPumpPorts,
  variable_pump: buildHydraulicPumpPorts,
  hydraulic_power_unit: buildHydraulicPumpPorts,

  // ---- HYDRAULIC ACTUATORS (7) ----
  cylinder_double: (c) => buildCylinderPorts(c, 'B', false),
  cylinder_single: (c) => buildCylinderPorts(c, 'T', false),
  cylinder_cushioned: (c) => buildCylinderPorts(c, 'B', false),
  cylinder_telescopic: (c) => buildCylinderPorts(c, 'B', false),
  plunger_cylinder: (c) => buildCylinderPorts(c, null, false),
  motor: buildMotorPorts,
  motor_bi: buildMotorPorts,

  // ---- HYDRAULIC / PNEUMATIC DIRECTIONAL VALVES (7) ----
  valve_2_2: buildDirectionalValvePorts,
  valve_3_2: buildDirectionalValvePorts,
  valve_4_2: buildDirectionalValvePorts,
  valve_4_3: buildDirectionalValvePorts,
  valve_5_2: buildDirectionalValvePorts,
  valve_5_2_bistable: buildDirectionalValvePorts,
  valve_5_3: buildDirectionalValvePorts,

  // ---- HYDRAULIC PRESSURE & FLOW VALVES (6) ----
  check_valve: (c) => buildInlineManifoldPorts(c, { isPneumatic: false }),
  pilot_check_valve: (c) => buildInlineManifoldPorts(c, { isPneumatic: false, pilotLabels: ['X'] }),
  relief_valve: (c) => buildInlineManifoldPorts(c, { isPneumatic: false }),
  sequence_valve: (c) => buildInlineManifoldPorts(c, { isPneumatic: false }),
  pressure_reducer: (c) => buildInlineManifoldPorts(c, { isPneumatic: false }),
  throttle: (c) => buildInlineManifoldPorts(c, { isPneumatic: false }),
  one_way_flow_control: (c) => buildInlineManifoldPorts(c, { isPneumatic: false }),

  // ---- HYDRAULIC SENSORS (4) ----
  pressure_gauge: (c) => buildGaugePorts(c, false),
  bourdon_gauge: (c) => buildGaugePorts(c, false),
  flow_meter: (c) => buildInlineManifoldPorts(c, { isPneumatic: false }),
  pressure_switch: (c) => buildGaugePorts(c, true),

  // ---- HYDRAULIC ACCESSORIES (4) ----
  tank: buildTankPorts,
  filter: (c) => buildInlineManifoldPorts(c, { isPneumatic: false }),
  accumulator: buildAccumulatorPorts,
  heat_exchanger: (c) => buildInlineManifoldPorts(c, { isPneumatic: false }),

  // ---- PNEUMATIC COMPONENTS (11) ----
  compressor: buildPneumaticSourcePorts,
  air_supply: buildPneumaticSourcePorts,
  air_service_unit: (c) => buildInlineManifoldPorts(c, { isPneumatic: true }),
  silencer: buildSilencerPorts,
  pneu_cylinder_single: (c) => buildCylinderPorts(c, null, true),
  pneu_cylinder_double: (c) => buildCylinderPorts(c, 'B', true),
  air_motor: buildMotorPorts,
  valve_3_2_unloaded: buildDirectionalValvePorts,
  pneu_roller_valve_3_2: buildDirectionalValvePorts,
  pneu_5_2_air_pilot: buildDirectionalValvePorts,
  shuttle_valve: (c) => buildInlineManifoldPorts(c, { isPneumatic: true }),
  two_pressure_valve: (c) => buildInlineManifoldPorts(c, { isPneumatic: true }),
  quick_exhaust: (c) => buildInlineManifoldPorts(c, { isPneumatic: true }),
  time_delay_valve_nc: (c) => buildInlineManifoldPorts(c, { isPneumatic: true, pilotLabels: ['Z'] }),
  time_delay_valve_no: (c) => buildInlineManifoldPorts(c, { isPneumatic: true, pilotLabels: ['Z'] }),
  time_delay_valve_off_nc: (c) => buildInlineManifoldPorts(c, { isPneumatic: true, pilotLabels: ['Z'] }),
  pneu_timer: (c) => buildInlineManifoldPorts(c, { isPneumatic: true, pilotLabels: ['Z'] }),
  pneu_preset_counter: (c) => buildInlineManifoldPorts(c, { isPneumatic: true, pilotLabels: ['Z', 'Y'] }),
  hyd_timer: (c) => buildInlineManifoldPorts(c, { isPneumatic: false, pilotLabels: ['X'] }),
  hyd_counter: (c) => buildInlineManifoldPorts(c, { isPneumatic: false, pilotLabels: ['X', 'Y'] }),
  pneu_pulse_generator: (c) => buildInlineManifoldPorts(c, { isPneumatic: true, pilotLabels: ['Z'] }),
  pneu_sequence_valve: (c) => buildInlineManifoldPorts(c, { isPneumatic: true, pilotLabels: ['Z'] }),
  pneu_air_reservoir: (c) => buildInlineManifoldPorts(c, { isPneumatic: true }),
  pneu_pressure_regulator: (c) => buildInlineManifoldPorts(c, { isPneumatic: true }),
  pneu_manifold: (c) => buildInlineManifoldPorts(c, { isPneumatic: true }),
  pneu_indicator: (c) => buildGaugePorts(c, false),

  // ---- ELECTRICAL COMPONENTS ----
  dc_supply: buildDinModulePorts,
  battery: buildDinModulePorts,
  ac_source: buildDinModulePorts,
  three_phase_source: buildDinModulePorts,
  current_source: buildDinModulePorts,
  ground: buildDinModulePorts,
  rail_24v: buildDinModulePorts,
  rail_0v: buildDinModulePorts,
  switch_toggle: buildDinModulePorts,
  switch_push: buildDinModulePorts,
  switch_push_nc: buildDinModulePorts,
  estop_nc: buildDinModulePorts,
  limit_switch_no: buildDinModulePorts,
  limit_switch_nc: buildDinModulePorts,
  inductive_sensor: buildDinModulePorts,
  capacitive_sensor: buildDinModulePorts,
  optical_sensor: buildDinModulePorts,
  laser_sensor: buildDinModulePorts,
  ir_sensor: buildDinModulePorts,
  ultrasonic_sensor: buildDinModulePorts,
  pir_sensor: buildDinModulePorts,
  ldr_sensor: buildDinModulePorts,
  temp_sensor: buildDinModulePorts,
  hall_sensor: buildDinModulePorts,
  relay_contact_no: buildDinModulePorts,
  relay_contact_nc: buildDinModulePorts,
  lamp: buildDinModulePorts,
  led_indicator: buildDinModulePorts,
  buzzer: buildDinModulePorts,
  solenoid: buildDinModulePorts,
  relay: buildDinModulePorts,
  relay_module: buildDinModulePorts,
  resistor: buildDinModulePorts,
  potentiometer: buildDinModulePorts,
  capacitor: buildDinModulePorts,
  inductor: buildDinModulePorts,
  ideal_diode: buildDinModulePorts,
  diode: buildDinModulePorts,
  schottky_diode: buildDinModulePorts,
  zener_diode: buildDinModulePorts,
  bridge_rectifier: buildDinModulePorts,
  transformer: buildDinModulePorts,
  voltmeter: buildDinModulePorts,
  ammeter: buildDinModulePorts,
  multimeter: buildDinModulePorts,
  wattmeter: buildDinModulePorts,
  fuse: buildDinModulePorts,
  circuit_breaker: buildDinModulePorts,
  vfd_drive: buildDinModulePorts,
  buck_converter: buildDinModulePorts,
  ssr_module: buildDinModulePorts,
  logic_state: buildDinModulePorts,
  logic_probe: buildDinModulePorts,
  clock_generator: buildDinModulePorts,
  npn_transistor: buildDinModulePorts,
  nmos_fet: buildDinModulePorts,
  optocoupler: buildDinModulePorts,
  dc_motor: buildDinModulePorts,
  servo_motor: buildDinModulePorts,
  seven_seg: buildDinModulePorts,
  lcd_16x2: buildDinModulePorts,

  // ---- DIGITAL & CONTROL MODULES (13) ----
  and_gate: buildDinModulePorts,
  or_gate: buildDinModulePorts,
  not_gate: buildDinModulePorts,
  nand_gate: buildDinModulePorts,
  nor_gate: buildDinModulePorts,
  xor_gate: buildDinModulePorts,
  timer: buildDinModulePorts,
  sr_latch: buildDinModulePorts,
  plc: buildDinModulePorts,
  plc_8i8o: buildDinModulePorts,
  plc_16i16o: buildDinModulePorts,
  esp32_devkit: buildDinModulePorts,
  esp32_s3: buildDinModulePorts,
  esp8266_nodemcu: buildDinModulePorts,
  stm32_nucleo: buildDinModulePorts,
  stm32_bluepill: buildDinModulePorts,
  mcu_arduino: buildDinModulePorts,
  arduino_nano: buildDinModulePorts,
  arduino_mega: buildDinModulePorts,
  atmega8: buildDinModulePorts,
  atmega32: buildDinModulePorts,
  rpi_pico: buildDinModulePorts,

  // ---- EXPANDED MCUs (15) ----
  esp32_c3: buildDinModulePorts,
  esp32_c6: buildDinModulePorts,
  esp32_s2: buildDinModulePorts,
  esp32_cam: buildDinModulePorts,
  esp8266_d1_mini: buildDinModulePorts,
  arduino_pro_mini: buildDinModulePorts,
  arduino_leonardo: buildDinModulePorts,
  arduino_micro: buildDinModulePorts,
  arduino_uno_r4: buildDinModulePorts,
  arduino_due: buildDinModulePorts,
  arduino_nano_esp32: buildDinModulePorts,
  stm32_blackpill: buildDinModulePorts,
  stm32_nucleo_g431: buildDinModulePorts,
  stm32_discovery: buildDinModulePorts,
  stm32_nucleo_h7: buildDinModulePorts,

  // ---- EXPANDED SERVOS, MOTORS & DRIVERS (16) ----
  servo_mg90s: buildDinModulePorts,
  servo_mg996r: buildDinModulePorts,
  servo_ds3218: buildDinModulePorts,
  servo_ds3235: buildDinModulePorts,
  servo_270_arm: buildDinModulePorts,
  servo_360_continuous: buildDinModulePorts,
  servo_linear_act: buildDinModulePorts,
  servo_smart_serial: buildDinModulePorts,
  servo_sub_micro: buildDinModulePorts,
  stepper_nema17: buildDinModulePorts,
  stepper_28byj: buildDinModulePorts,
  bldc_motor: buildDinModulePorts,
  vibration_motor: buildDinModulePorts,
  l298n_driver: buildDinModulePorts,
  a4988_driver: buildDinModulePorts,
  tb6612_driver: buildDinModulePorts,

  // ---- EXPANDED SENSORS (28) ----
  dht11_sensor: buildDinModulePorts,
  dht22_sensor: buildDinModulePorts,
  bme280_sensor: buildDinModulePorts,
  ds18b20_sensor: buildDinModulePorts,
  thermocouple_k: buildDinModulePorts,
  pt100_sensor: buildDinModulePorts,
  mq2_gas_sensor: buildDinModulePorts,
  mq135_air_sensor: buildDinModulePorts,
  flame_sensor: buildDinModulePorts,
  soil_moisture_sensor: buildDinModulePorts,
  rain_level_sensor: buildDinModulePorts,
  float_switch_sensor: buildDinModulePorts,
  water_flow_sensor: buildDinModulePorts,
  tof_vl53l0x: buildDinModulePorts,
  radar_mmwave: buildDinModulePorts,
  vibration_sw420: buildDinModulePorts,
  tilt_sensor: buildDinModulePorts,
  sound_mic_sensor: buildDinModulePorts,
  touch_ttp223: buildDinModulePorts,
  color_tcs3200: buildDinModulePorts,
  uv_sensor: buildDinModulePorts,
  slot_opto_sensor: buildDinModulePorts,
  acs712_current: buildDinModulePorts,
  hx711_loadcell: buildDinModulePorts,
  mpu6050_imu: buildDinModulePorts,
  pneu_flow_sensor: buildDinModulePorts,
  rotary_encoder: buildDinModulePorts,
  joystick_2axis: buildDinModulePorts,

  // ---- EXPANDED ELECTRONICS & POWER (14) ----
  ne555_timer: buildDinModulePorts,
  opamp_lm358: buildDinModulePorts,
  reg_7805: buildDinModulePorts,
  reg_ams1117_3v3: buildDinModulePorts,
  reg_7812: buildDinModulePorts,
  oled_ssd1306: buildDinModulePorts,
  rgb_led: buildDinModulePorts,
  dip_switch_4: buildDinModulePorts,
  spdt_switch: buildDinModulePorts,
  pnp_transistor: buildDinModulePorts,
  pmos_fet: buildDinModulePorts,
  thermistor_ntc: buildDinModulePorts,
  photoresistor_ldr: buildDinModulePorts,
  speaker_8ohm: buildDinModulePorts,
  microphone_input: buildDinModulePorts,
  speaker_output: buildDinModulePorts,
  lighting_controller: buildDinModulePorts,

  // ---- EXPANDED DIGITAL LOGIC ICs (8) ----
  d_flipflop: buildDinModulePorts,
  jk_flipflop: buildDinModulePorts,
  mux_4_1: buildDinModulePorts,
  counter_4bit: buildDinModulePorts,
  and3_gate: buildDinModulePorts,
  or3_gate: buildDinModulePorts,
  xnor_gate: buildDinModulePorts,
  schmitt_trigger: buildDinModulePorts,

  // ---- EXPANDED PNEUMATIC & HYDRAULIC (9) ----
  pneu_gripper: (c) => buildCylinderPorts(c, 'B', true),
  pneu_rotary_actuator: (c) => buildInlineManifoldPorts(c, { isPneumatic: true }),
  vacuum_generator: (c) => buildInlineManifoldPorts(c, { isPneumatic: true }),
  vacuum_cup: (c) => buildInlineManifoldPorts(c, { isPneumatic: true }),
  pneu_rodless_cyl: (c) => buildCylinderPorts(c, 'B', true),
  hyd_proportional_valve: buildDirectionalValvePorts,
  hyd_counterbalance_valve: (c) => buildInlineManifoldPorts(c, { isPneumatic: false, pilotLabels: ['X'] }),
  hyd_temp_gauge: (c) => buildGaugePorts(c, false),
  hyd_bladder_accum: buildAccumulatorPorts,

  // ---- MULTISIM VIRTUAL LAB INSTRUMENTS (8) ----
  function_generator: buildDinModulePorts,
  oscilloscope_2ch: buildDinModulePorts,
  bode_plotter: buildDinModulePorts,
  logic_analyzer: buildDinModulePorts,
  word_generator: buildDinModulePorts,
  frequency_counter: buildDinModulePorts,
  voltage_probe: buildDinModulePorts,
  current_probe: buildDinModulePorts,

  // ---- MULTISIM ANALOG ICs & CONTROLLED SOURCES (8) ----
  opamp_741: buildDinModulePorts,
  comparator_lm339: buildDinModulePorts,
  inst_amp_ina128: buildDinModulePorts,
  vcvs_source: buildDinModulePorts,
  vccs_source: buildDinModulePorts,
  ccvs_source: buildDinModulePorts,
  cccs_source: buildDinModulePorts,
  crystal_osc: buildDinModulePorts,

  // ---- MULTISIM POWER SEMICONDUCTORS, PASSIVES & SWITCHES (9) ----
  njfet_transistor: buildDinModulePorts,
  igbt_transistor: buildDinModulePorts,
  scr_thyristor: buildDinModulePorts,
  triac_switch: buildDinModulePorts,
  varactor_diode: buildDinModulePorts,
  cap_electrolytic: buildDinModulePorts,
  cap_variable: buildDinModulePorts,
  transformer_ct: buildDinModulePorts,
  dpdt_switch: buildDinModulePorts,

  // ---- MULTISIM MIXED-SIGNAL & DIGITAL ICs (6) ----
  adc_8bit: buildDinModulePorts,
  dac_4bit: buildDinModulePorts,
  bcd_7seg_decoder: buildDinModulePorts,
  adder_4bit: buildDinModulePorts,
  demux_1_4: buildDinModulePorts,
  shift_reg_4bit: buildDinModulePorts,

  // ---- ANNOTATIONS ----
  sticky_note: buildEmptyAnnotationPorts,
  text_label: buildEmptyAnnotationPorts,

  // ---- MODERN 8-16 PIN SMD ICs (143) ----
  ...Object.fromEntries(EXPANDED_SMD_IDS.map((id) => [id, buildSmdIcPorts])),

  // ---- EXPANDED INDUSTRIAL HYDRAULIC COMPONENTS (70) ----
  ...Object.fromEntries(
    EXPANDED_HYDRAULIC_IDS.map((id) => [
      id,
      (c: CircuitComponent) => buildInlineManifoldPorts(c, { isPneumatic: false }),
    ])
  ),

  // ---- EXPANDED INDUSTRIAL PNEUMATIC COMPONENTS (70) ----
  ...Object.fromEntries(
    EXPANDED_PNEUMATIC_IDS.map((id) => [
      id,
      (c: CircuitComponent) => buildInlineManifoldPorts(c, { isPneumatic: true }),
    ])
  ),
};

/**
 * Returns the exact internal 3D port specification map for any circuit component,
 * dynamically reflecting parametric dimensions (`bore`, `rod_diameter`, `stroke`, `flow_rate`, `volume`, etc.).
 */
export function getComponentPortMap3D(comp: CircuitComponent): ComponentPortMap3D {
  const builder = COMPONENT_PORT_MAP_BUILDERS[comp.type];
  if (builder) {
    return builder(comp);
  }
  return buildInlineManifoldPorts(comp);
}

/**
 * Resolves a port reference (`'A'`, `'top:A'`, or unambiguous side `'top'`) against a port map.
 */
export function resolveLocalPortSpec(
  portMap: ComponentPortMap3D,
  portRef: string
): InternalPortSpec3D | null {
  if (!portRef) return null;
  if (portMap.ports[portRef]) return portMap.ports[portRef];
  if (portMap.portsByKey[portRef]) return portMap.portsByKey[portRef];
  if (portRef.includes(':')) {
    const suffix = portRef.split(':').pop();
    if (suffix && portMap.ports[suffix]) return portMap.ports[suffix];
  }
  const bySide = portMap.portList.filter((p) => p.side === portRef);
  if (bySide.length === 1) return bySide[0];
  return null;
}

const _normalMat = new THREE.Matrix3();

/**
 * Transforms a local-space port tip position and outward exit direction into true 3D world space
 * using the component's complete world transform matrix (translation, full 3D orientation/rotation,
 * scale, and parent hierarchy).
 */
export function computeWorldPortEndpoint(
  localPos: THREE.Vector3,
  localDir: THREE.Vector3,
  worldMatrix: THREE.Matrix4
): PortAnchor3D {
  const pos = localPos.clone().applyMatrix4(worldMatrix);
  _normalMat.getNormalMatrix(worldMatrix);
  const dir = localDir.clone().applyMatrix3(_normalMat).normalize();
  return { pos, dir };
}

/**
 * Computes realistic industrial 3D spline control points:
 * - Fluid hoses ('fluid'): exit collar fittings along port normal, then drape with gentle realistic
 *   gravity catenary sag above the workbench (no awkward high floating arches).
 * - Electrical/PLC cables ('electrical'): exit screw terminals cleanly and drop into low-profile
 *   slotted wire-duct tray height (`trayY ≈ 0.10m`) for crisp control-cabinet routing.
 */
export function buildHoseControlPoints3D(
  startPos: THREE.Vector3,
  startDir: THREE.Vector3,
  endPos: THREE.Vector3,
  endDir: THREE.Vector3,
  floorMinY = 0.08,
  routeStyle: 'fluid' | 'electrical' = 'fluid'
): THREE.Vector3[] {
  const dist = startPos.distanceTo(endPos);
  const leadLen = Math.min(0.22, Math.max(0.09, dist * 0.1));

  const lead1 = startPos.clone().addScaledVector(startDir, leadLen);
  const lead2 = endPos.clone().addScaledVector(endDir, leadLen);
  lead1.y = Math.max(floorMinY, lead1.y);
  lead2.y = Math.max(floorMinY, lead2.y);

  if (routeStyle === 'electrical') {
    // Drop cleanly into slotted wire-duct tray elevation near workbench surface
    const trayY = Math.max(floorMinY, Math.min(0.14, Math.min(startPos.y, endPos.y) - 0.12));
    const drop1 = new THREE.Vector3(
      THREE.MathUtils.lerp(lead1.x, lead2.x, 0.14),
      trayY,
      THREE.MathUtils.lerp(lead1.z, lead2.z, 0.14)
    );
    const mid = new THREE.Vector3(
      (lead1.x + lead2.x) * 0.5,
      trayY,
      (lead1.z + lead2.z) * 0.5
    );
    const drop2 = new THREE.Vector3(
      THREE.MathUtils.lerp(lead1.x, lead2.x, 0.86),
      trayY,
      THREE.MathUtils.lerp(lead1.z, lead2.z, 0.86)
    );
    return [startPos.clone(), lead1, drop1, mid, drop2, lead2, endPos.clone()];
  }

  // Pneumatic / Hydraulic polyurethane hose: smooth collar exit + gentle gravity catenary droop
  const avgY = (lead1.y + lead2.y) * 0.5;
  const gravitySag = Math.min(0.24, Math.max(0.05, dist * 0.055));
  const midY = Math.max(floorMinY + 0.04, avgY - gravitySag);

  const shoulder1 = lead1.clone().lerp(lead2, 0.35);
  // Keep the hose on the connector-exit plane until the central sag. Dropping here
  // introduces a short, sharp S-bend immediately after upward-facing ports.
  shoulder1.y = Math.max(floorMinY + 0.04, lead1.y);

  const mid = lead1.clone().lerp(lead2, 0.5);
  mid.y = midY;

  const shoulder2 = lead1.clone().lerp(lead2, 0.65);
  shoulder2.y = Math.max(floorMinY + 0.04, lead2.y);

  return [startPos.clone(), lead1, shoulder1, mid, shoulder2, lead2, endPos.clone()];
}
