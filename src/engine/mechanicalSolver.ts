import { CircuitComponent, ComponentSimState, SimMode } from '../types/circuit';
import { CYLINDER_TYPES, MOTOR_TYPES } from '../symbols/catalog';
import { getComponentFaultMode } from './faultSimulation';
import { HardwareRealismConfig, resolveComponentEfficiency } from './efficiencySystem';

export const BAR_TO_PA = 1e5;

export interface CylinderGeometry {
  boreArea: number;    // m^2
  annulusArea: number; // m^2
  strokeM: number;     // m
  mass: number;        // kg
  loadForceN: number;  // N (opposing extension when positive)
  frictionN: number;   // N (Coulomb seal friction)
  isSingle: boolean;
  isPneumatic: boolean;
}

export interface CylinderStepResult {
  position: number;     // 0..1 normalized
  velocity: number;     // m/s signed
  forceNetN: number;    // N
  flowALpm: number;     // L/min absorbed by chamber A (positive = into A)
  flowBLpm: number;     // L/min absorbed by chamber B (positive = into B)
}

export interface MotorStepResult {
  speedRpm: number;
  torqueNm: number;
  angleDeg: number;
  flowLpm: number;
  inputPowerW: number;
  outputPowerW: number;
  lossW: number;
  efficiencyPct: number;
  nominalEfficiencyPct: number;
  efficiencyDeltaPct: number;
  efficiencyTolerancePct: number;
}

/** Extract physical SI geometry and load parameters for a cylinder component. */
export function getCylinderGeometry(comp: CircuitComponent, mode: SimMode): CylinderGeometry {
  const boreMm = Math.max(10, Number(comp.properties.bore ?? 50));
  const rodMm = Math.min(
    boreMm - 4,
    Math.max(4, Number(comp.properties.rodDiameter ?? comp.properties.rod_diameter ?? 20))
  );
  const strokeM = Math.max(0.02, Number(comp.properties.stroke ?? 200) / 1000);
  const boreArea = (Math.PI * (boreMm / 1000) ** 2) / 4;
  const rodArea = (Math.PI * (rodMm / 1000) ** 2) / 4;
  const annulusArea = Math.max(boreArea * 0.15, boreArea - rodArea);
  const mass = Math.max(0.2, Number(comp.properties.mass ?? 4));
  const loadForceN = Number(comp.properties.load_force ?? 0);
  const isSingle =
    comp.type === 'cylinder_single' ||
    comp.type === 'plunger_cylinder' ||
    comp.type === 'pneu_cylinder_single';
  const isPneumatic =
    comp.type === 'pneu_cylinder_single' ||
    comp.type === 'pneu_cylinder_double' ||
    comp.type === 'pneu_gripper' ||
    comp.type === 'pneu_rodless_cyl' ||
    mode === 'pneumatic';
  const defaultFriction = isPneumatic ? 15 : 40;
  const frictionN = Math.max(0, Number(comp.properties.friction ?? defaultFriction));

  return {
    boreArea,
    annulusArea,
    strokeM,
    mass,
    loadForceN,
    frictionN,
    isSingle,
    isPneumatic,
  };
}

/**
 * Pure Newton's Second Law cylinder integrator:
 *   a = (eta * (F_A - F_B) - F_spring - F_load - F_coulomb - F_viscous) / m
 * Uses semi-implicit Euler integration over substep `h` (seconds).
 * No artificial mass scaling hacks.
 */
export function stepCylinderDynamics(
  comp: CircuitComponent,
  state: ComponentSimState,
  pABar: number,
  pBBar: number,
  h: number,
  mode: SimMode,
  realism?: HardwareRealismConfig | null,
  simTimeSec = 0
): CylinderStepResult {
  const geom = getCylinderGeometry(comp, mode);
  const pos = Math.max(0, Math.min(1, state.position ?? 0));
  const fault = getComponentFaultMode(comp);
  if (fault === 'stuck') {
    return {
      position: pos,
      velocity: 0,
      forceNetN: 0,
      flowALpm: 0,
      flowBLpm: 0,
    };
  }
  let vel = state.velocity ?? 0;

  const hasCustomRealism =
    Boolean(realism?.enabled) ||
    comp.properties.efficiency_tolerance !== undefined ||
    comp.properties.efficiency_bias !== undefined;
  const effResolved = hasCustomRealism
    ? resolveComponentEfficiency(comp, 100, realism, simTimeSec, Math.min(1, Math.abs(pABar - pBBar) / 150))
    : null;
  const baseEta = effResolved
    ? effResolved.effectiveRatio
    : comp.properties.efficiency !== undefined
      ? Math.max(0.1, Math.min(1, Number(comp.properties.efficiency) / 100))
      : 1;
  const eta = fault === 'leak' ? baseEta * 0.45 : baseEta;

  // Hydraulic / pneumatic pressure forces (Newtons)
  const fA = pABar * BAR_TO_PA * geom.boreArea * eta;
  const fB = geom.isSingle ? 0 : pBBar * BAR_TO_PA * geom.annulusArea * eta;

  // Return spring force for single-acting cylinders (N)
  let fSpring = 0;
  if (geom.isSingle) {
    const kDefault = geom.isPneumatic ? 12 : 45;
    const springKProp = Number(comp.properties.spring_k ?? kDefault);
    // Physical spring preload + stiffness scaled so ~1.5 bar (pneu) or ~15 bar (hyd) overcomes spring
    const preloadN = (geom.isPneumatic ? 1.2 : 12) * BAR_TO_PA * geom.boreArea * (springKProp / kDefault);
    const stiffnessN = preloadN * 0.9;
    fSpring = preloadN + stiffnessN * pos;
  }

  // Driving force before friction (positive = extending)
  const fDriving = fA - fB - fSpring - geom.loadForceN;

  // Viscous seal damping (N*s/m) - zero at rest so static force balance is exact
  const cViscBase = geom.isPneumatic ? 140 : 850;
  const hasCushioning =
    comp.type === 'cylinder_cushioned' || Boolean(comp.properties.cushioning);
  const inCushionZone =
    hasCushioning && ((pos >= 0.85 && vel > 0) || (pos <= 0.15 && vel < 0));
  const cVisc = inCushionZone ? cViscBase * 2.5 : cViscBase;
  const rawVisc = cVisc * vel;
  const maxVisc = inCushionZone && h > 1e-9 ? (Math.abs(vel) * geom.mass * 0.8) / h : Infinity;
  const fViscous = Math.sign(rawVisc) * Math.min(Math.abs(rawVisc), maxVisc);

  // Coulomb static / kinetic friction
  let netForce: number;
  if (Math.abs(vel) < 1e-4) {
    if (Math.abs(fDriving) <= geom.frictionN) {
      netForce = 0;
      vel = 0;
    } else {
      netForce = fDriving - Math.sign(fDriving) * geom.frictionN;
    }
  } else {
    netForce = fDriving - Math.sign(vel) * geom.frictionN - fViscous;
  }

  // True Newton's Second Law: a = F_net / m
  const accel = netForce / geom.mass;
  vel += accel * h;

  // End-stop and stroke displacement integration (dx = v * h, normalized by strokeM)
  let nextPos = pos + (vel * h) / geom.strokeM;
  if (nextPos <= 0) {
    nextPos = 0;
    if (vel < 0) vel = 0;
  } else if (nextPos >= 1) {
    nextPos = 1;
    if (vel > 0) vel = 0;
  }

  // Exact swept volumetric flow rates (1 m^3/s = 60,000 L/min)
  const flowALpm = vel * geom.boreArea * 60000;
  const flowBLpm = geom.isSingle ? 0 : -vel * geom.annulusArea * 60000;

  return {
    position: nextPos,
    velocity: vel,
    forceNetN: netForce,
    flowALpm,
    flowBLpm,
  };
}

/**
 * Physically grounded hydraulic / air motor equations:
 *   n_rpm = (Q_Lpm * 1000 * eta_v) / D_cc_rev
 *   T_Nm  = (|ΔP_bar| * D_cc_rev) / (20 * PI) * eta_m
 * Note: 1 bar * 1 cc = 1e5 Pa * 1e-6 m^3 = 0.1 N*m -> (ΔP_Pa * D_m3)/(2*PI) = (ΔP_bar * D_cc)/(20*PI).
 */
export function computeMotorMechanics(
  comp: CircuitComponent,
  prevAngleDeg: number,
  dpBar: number,
  flowLpm: number,
  dt: number,
  realism?: HardwareRealismConfig | null,
  simTimeSec = 0
): MotorStepResult {
  const dispCc = Math.max(1, Number(comp.properties.displacement ?? 25));
  const rpmMax = Math.max(100, Number(comp.properties.rpm_max ?? 3000));
  const hasExplicitEff = comp.properties.efficiency !== undefined;
  const nominalOverallPct = hasExplicitEff
    ? Math.max(10, Math.min(100, Number(comp.properties.efficiency)))
    : Math.round(
        Math.max(0.1, Math.min(1, Number(comp.properties.vol_eff ?? 0.92))) *
          Math.max(0.1, Math.min(1, Number(comp.properties.mech_eff ?? 0.90))) *
          100
      );
  const effResolved = resolveComponentEfficiency(
    comp,
    nominalOverallPct,
    realism,
    simTimeSec,
    Math.min(1, Math.abs(dpBar) / 150)
  );
  const effRatio = effResolved.activeImperfection
    ? effResolved.effectiveRatio
    : hasExplicitEff
      ? Math.max(0.1, Math.min(1, Number(comp.properties.efficiency) / 100))
      : undefined;

  const etaV =
    comp.properties.vol_eff !== undefined && !effResolved.activeImperfection
      ? Math.max(0.1, Math.min(1, Number(comp.properties.vol_eff)))
      : effRatio !== undefined
        ? Math.sqrt(effRatio)
        : 0.92;
  const etaM =
    comp.properties.mech_eff !== undefined && !effResolved.activeImperfection
      ? Math.max(0.1, Math.min(1, Number(comp.properties.mech_eff)))
      : effRatio !== undefined
        ? Math.sqrt(effRatio)
        : 0.90;
  const overallEff = Math.max(0.05, Math.min(1, effRatio ?? etaV * etaM));

  if (Math.abs(dpBar) < 0.2 || Math.abs(flowLpm) < 0.05) {
    return {
      speedRpm: 0,
      torqueNm: 0,
      angleDeg: prevAngleDeg,
      flowLpm: 0,
      inputPowerW: 0,
      outputPowerW: 0,
      lossW: 0,
      efficiencyPct: Number((overallEff * 100).toFixed(1)),
      nominalEfficiencyPct: effResolved.nominalPct,
      efficiencyDeltaPct: effResolved.deltaPct,
      efficiencyTolerancePct: effResolved.tolerancePct,
    };
  }

  const rawRpm = (flowLpm * 1000 * etaV) / dispCc;
  const speedRpm = Math.max(-rpmMax, Math.min(rpmMax, rawRpm));
  const torqueNm = ((Math.abs(dpBar) * dispCc) / (20 * Math.PI)) * etaM;
  const angleDeg = (prevAngleDeg + (speedRpm / 60) * 360 * dt) % 360;

  // Hydraulic input power: P_hyd (W) = (ΔP_bar * 1e5 Pa) * (Q_Lpm / 60000 m³/s) = ΔP_bar * Q_Lpm * 100 / 60
  const inputPowerW = (Math.abs(dpBar) * Math.abs(flowLpm) * 100) / 60;
  const omega = (Math.abs(speedRpm) * 2 * Math.PI) / 60;
  const rawMechW = torqueNm * omega;
  const outputPowerW = Math.min(inputPowerW, rawMechW);
  const lossW = Math.max(0, inputPowerW - outputPowerW);
  const realEffPct = inputPowerW > 0.05 ? (outputPowerW / inputPowerW) * 100 : overallEff * 100;

  return {
    speedRpm: Math.round(speedRpm),
    torqueNm: Number(torqueNm.toFixed(2)),
    angleDeg,
    flowLpm: Number(Math.abs(flowLpm).toFixed(2)),
    inputPowerW: Number(inputPowerW.toFixed(1)),
    outputPowerW: Number(outputPowerW.toFixed(1)),
    lossW: Number(lossW.toFixed(1)),
    efficiencyPct: Number(realEffPct.toFixed(1)),
    nominalEfficiencyPct: effResolved.nominalPct,
    efficiencyDeltaPct: effResolved.deltaPct,
    efficiencyTolerancePct: effResolved.tolerancePct,
  };
}

export function isMechanicalActuator(type: string): boolean {
  return CYLINDER_TYPES.has(type) || MOTOR_TYPES.has(type);
}
