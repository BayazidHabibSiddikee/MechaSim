import {
  CircuitComponent,
  CircuitConnection,
  ComponentSimState,
  SimMode,
  SimulationSnapshot,
} from '../../types/circuit';
import {
  CYLINDER_TYPES,
  DIGITAL_TYPES,
  DIRECTIONAL_VALVE_TYPES,
  DRAIN_TYPES,
  ELECTRICAL_TYPES,
  GAUGE_TYPES,
  MOTOR_TYPES,
  PNEUMATIC_LOGIC_VALVE_TYPES,
  PRESSURE_SOURCE_TYPES,
  SYMBOL_MAP,
  TIME_DELAY_VALVE_TYPES,
} from '../../symbols/catalog';
import { computeMotorMechanics, stepCylinderDynamics } from '../mechanicalSolver';
import {
  FluidSolverContext,
  HydraulicNetworkTopology,
  NetworkFlowAccumulators,
  buildHydraulicTopology,
  createFluidSolverContext,
  createNetworkFlowAccumulators,
} from './networkSolver';
import {
  computePipePressureDropBar,
  defaultPumpVolumetricEfficiency,
  getFluidProperties,
} from './fluidProperties';
import { getComponentFaultMode } from '../faultSimulation';
import { HardwareRealismConfig, resolveComponentEfficiency } from '../efficiencySystem';

export type { FluidSolverContext, HydraulicNetworkTopology, NetworkFlowAccumulators };
export { createFluidSolverContext };

const SUBSTEPS = 20;
const ATM_BAR = 1.013;
const NITROGEN_GAMMA = 1.4;
const VAPOR_CAVITATION_FLOOR_BAR = -0.85;
const CAVITATION_ALERT_BAR = -0.75;

/**
 * Smooth turbulent/laminar orifice pressure-flow relationship:
 *   Q = Kv * sign(dP) * sqrt(|dP|)
 * Linearized for |dP| < 0.25 bar to preserve C1 continuity and avoid derivative singularity at dP = 0.
 * Returns volumetric flow rate in L/min.
 */
export function orificeFlowLpm(dpBar: number, kv: number): number {
  const absDp = Math.abs(dpBar);
  if (absDp < 1e-6 || kv <= 0) return 0;
  const dpLin = 0.25;
  const q = absDp < dpLin ? kv * (absDp / Math.sqrt(dpLin)) : kv * Math.sqrt(absDp);
  return Math.sign(dpBar) * q;
}

const RELIEF_MAX_OPENING = 2.5;
const RELIEF_OPEN_TAU_S = 0.008;
const RELIEF_CLOSE_TAU_S = 0.012;

export interface ReliefValveStepResult {
  /** Normalized poppet opening (0 = seated, 1 = nominal full override, up to 2.5 overload) */
  opening: number;
  /** Instantaneous bypass volumetric flow rate from P to T in L/min */
  flowLpm: number;
}

/**
 * Computes the static spring-force equilibrium opening of a direct-acting spring-loaded
 * pressure relief valve as a function of net pressure differential across the poppet
 * (dP = P_in - P_tank, accounting for return-line backpressure on port T):
 *   - Seated (x = 0) until driving pressure exceeds cracking set pressure P_set.
 *   - Opens proportionally across the override band dP_override = max(2 bar, 4% of P_set).
 *   - Includes realistic seat reseat hysteresis when closing to prevent valve chatter.
 */
export function reliefValveTargetOpening(
  pUpstreamBar: number,
  dpBar: number,
  setPressureBar: number,
  prevOpening = 0,
  overrideBandBar?: number,
  hysteresisBar?: number
): number {
  const setP = Math.max(0.5, setPressureBar);
  const overrideBand =
    overrideBandBar !== undefined && overrideBandBar > 0
      ? overrideBandBar
      : Math.max(2.0, setP * 0.04);
  const hyst =
    hysteresisBar !== undefined && hysteresisBar >= 0
      ? Math.min(overrideBand * 0.5, hysteresisBar)
      : Math.min(overrideBand * 0.25, Math.max(0.2, setP * 0.01));

  // Net hydraulic force on the poppet opposes spring preload + return-port backpressure
  const pDrive = Math.min(pUpstreamBar, dpBar);
  if (dpBar <= 0) return 0;

  if (pDrive > setP) {
    return Math.min(RELIEF_MAX_OPENING, (pDrive - setP) / overrideBand);
  }

  // When already unseated, bleed smoothly shut across the reseat hysteresis band
  if (prevOpening > 1e-4 && hyst > 1e-6) {
    const pReseat = Math.max(0, setP - hyst);
    if (pDrive > pReseat) {
      const bleed = ((pDrive - pReseat) / hyst) * 0.05;
      return Math.min(prevOpening, bleed);
    }
  }

  return 0;
}

/**
 * Pressure-dependent relief valve orifice discharge law (P -> T):
 *   Q(x, dP) = Q_rated * x * sqrt(dP_eff / P_set)
 * - Uses either an externally integrated dynamic poppet lift `openingOverride`
 *   or evaluates the static proportional cracking/override opening when omitted.
 * - Linearizes sqrt(dP) below 0.25 bar to preserve C1 smoothness near zero differential.
 * - Strictly returns 0 L/min when dP <= 0 (e.g. blocked or backpressurized tank port).
 */
export function reliefValveFlowLpm(
  pUpstreamBar: number,
  dpBar: number,
  setPressureBar: number,
  flowMaxLpm: number,
  openingOverride?: number,
  overrideBandBar?: number
): number {
  const setP = Math.max(0.5, setPressureBar);
  if (dpBar <= 0 || flowMaxLpm <= 0) return 0;

  const opening =
    openingOverride !== undefined
      ? Math.max(0, Math.min(RELIEF_MAX_OPENING, openingOverride))
      : reliefValveTargetOpening(pUpstreamBar, dpBar, setP, 0, overrideBandBar, 0);

  if (opening <= 1e-5) return 0;

  const dpLin = 0.25;
  const sqrtDp = dpBar < dpLin ? dpBar / Math.sqrt(dpLin) : Math.sqrt(dpBar);
  return Math.max(0, flowMaxLpm) * opening * (sqrtDp / Math.sqrt(setP));
}

/**
 * Integrates dynamic relief valve poppet/spool response over substep `h` (seconds)
 * using unconditionally stable exponential relaxation with asymmetric opening/closing
 * time constants, capturing transient pressure overshoot on rapid dead-heading and
 * smooth pressure recovery when reseating.
 */
export function stepReliefValveDynamics(
  pUpstreamBar: number,
  pDownstreamBar: number,
  setPressureBar: number,
  flowMaxLpm: number,
  prevOpening: number,
  h: number,
  options?: {
    overrideBandBar?: number;
    hysteresisBar?: number;
    responseMs?: number;
  }
): ReliefValveStepResult {
  const dp = pUpstreamBar - pDownstreamBar;
  const targetOpening = reliefValveTargetOpening(
    pUpstreamBar,
    dp,
    setPressureBar,
    prevOpening,
    options?.overrideBandBar,
    options?.hysteresisBar
  );

  const openTau =
    options?.responseMs !== undefined && options.responseMs > 0
      ? options.responseMs / 1000
      : RELIEF_OPEN_TAU_S;
  const closeTau =
    options?.responseMs !== undefined && options.responseMs > 0
      ? (options.responseMs * 1.5) / 1000
      : RELIEF_CLOSE_TAU_S;
  const tau = targetOpening > prevOpening ? openTau : closeTau;

  let nextOpening =
    h > 0 && tau > 1e-6
      ? targetOpening + (prevOpening - targetOpening) * Math.exp(-h / tau)
      : targetOpening;

  if (targetOpening === 0 && nextOpening < 1e-4) {
    nextOpening = 0;
  }

  const flowLpm = reliefValveFlowLpm(
    pUpstreamBar,
    dp,
    setPressureBar,
    flowMaxLpm,
    nextOpening,
    options?.overrideBandBar
  );

  return { opening: nextOpening, flowLpm };
}

/**
 * Check & pilot-operated check valve pressure-flow relationship:
 * - Forward flow opens above cracking pressure P_crack.
 * - Reverse flow is strictly blocked unless pilot-operated check is held open by pilot pressure.
 */
export function checkValveFlowLpm(
  dpBar: number,
  crackingBar: number,
  kv: number,
  pilotOpen = false
): number {
  if (dpBar > crackingBar) {
    return orificeFlowLpm(dpBar - crackingBar, kv);
  }
  if (dpBar < 0 && pilotOpen) {
    return orificeFlowLpm(dpBar, kv);
  }
  return 0;
}

/**
 * Modulating pressure-reducing valve pressure-flow relationship:
 * - Passes flow from upstream P to downstream A while P_out < P_set, throttling smoothly
 *   as downstream pressure approaches the set pressure ceiling.
 */
export function pressureReducerFlowLpm(
  pUpstreamBar: number,
  pDownstreamBar: number,
  setPressureBar: number,
  kv: number,
  flowMaxLpm: number
): number {
  const dp = pUpstreamBar - pDownstreamBar;
  if (dp <= 0 || pDownstreamBar >= setPressureBar) return 0;
  const headroom = Math.min(1, (setPressureBar - pDownstreamBar) / Math.max(1, setPressureBar * 0.08));
  return Math.min(flowMaxLpm, orificeFlowLpm(dp, kv) * headroom);
}

/**
 * Positive-displacement pump / air compressor volumetric delivery law:
 * - Models calibrated volumetric efficiency η_v (laminar internal leakage slip = (1 - η_v) * P / P_max),
 *   pneumatic Boyle compression density scaling, and smooth pressure-compensator unloading over a 4% band near P_max.
 */
export function pumpDeliveryFlowLpm(
  pOutBar: number,
  pMaxBar: number,
  qRatedLpm: number,
  isPneumatic: boolean,
  volumetricEfficiency = 0.94
): number {
  const pMax = Math.max(0.5, pMaxBar);
  const etaV = Math.max(0.5, Math.min(1, volumetricEfficiency));
  let qBase = Math.max(0, qRatedLpm);
  if (isPneumatic) {
    qBase = qBase / (1 + Math.max(0, pOutBar) / ATM_BAR);
  }
  const band = Math.max(0.8, pMax * 0.04);
  if (pOutBar < pMax - band) {
    const slip = (1 - etaV) * Math.max(0, pOutBar / pMax);
    return qBase * Math.max(0, 1 - slip);
  }
  if (pOutBar < pMax + band * 0.25) {
    const frac = Math.max(0, (pMax - pOutBar) / band);
    const slipAtMax = 1 - etaV;
    return qBase * (1 - slipAtMax) * Math.min(1, frac);
  }
  return 0;
}

/**
 * Computes volumetric flow rate (L/min) through a cylindrical pipe/hose driven by pressure differential `dpBar`,
 * inverting the exact Hagen-Poiseuille laminar law and smoothly transitioning into turbulent Blasius flow.
 */
export function pipeFlowLpm(
  dpBar: number,
  lengthM: number,
  diameterMm: number,
  mode: SimMode
): number {
  const absDp = Math.abs(dpBar);
  if (absDp < 1e-6) return 0;

  const fluid = getFluidProperties(mode);
  const L = Math.max(0.05, lengthM);
  const d = Math.max(0.002, diameterMm / 1000);
  const dpPa = absDp * 1e5;

  // Exact Hagen-Poiseuille laminar solution: Q_lam = (pi * d^4 * dP) / (128 * mu * L)
  const qLamM3s = (Math.PI * Math.pow(d, 4) * dpPa) / (128 * fluid.dynamicViscosityPaS * L);
  const area = (Math.PI / 4) * d * d;
  const vLam = qLamM3s / area;
  const reLam = (fluid.densityKgM3 * vLam * d) / fluid.dynamicViscosityPaS;

  if (reLam <= 2300) {
    return Math.sign(dpBar) * qLamM3s * 60000;
  }

  // Turbulent Blasius inversion: dP = 0.3164 * Re^(-0.25) * (L/d) * (rho/2) * v^2
  // => v^(7/4) = (2 * dP * d^(5/4)) / (0.3164 * L * rho^(3/4) * mu^(1/4))
  const vTurb = Math.pow(
    (2 * dpPa * Math.pow(d, 1.25)) /
      (0.3164 * L * Math.pow(fluid.densityKgM3, 0.75) * Math.pow(fluid.dynamicViscosityPaS, 0.25)),
    4 / 7
  );
  const qTurbM3s = vTurb * area;
  return Math.sign(dpBar) * Math.min(qLamM3s, qTurbM3s) * 60000;
}

/**
 * Adiabatic nitrogen accumulator gas law (P * V^gamma = const, gamma = 1.4):
 * - Below pre-charge pressure P0: bladder rests on poppet -> storedOilL = 0, capacitance = 0.
 * - Above P0: V_gas = V0 * (P0_abs / P_abs)^(1/gamma), storedOilL = V0 - V_gas,
 *   and instantaneous hydraulic capacitance C_acc(P) = |dV_gas/dP| (L/bar).
 */
export function computeAccumulatorState(
  pGaugeBar: number,
  volumeL: number,
  preChargeBar: number
): { storedOilL: number; level: number; capacitanceLPerBar: number } {
  const v0 = Math.max(0.1, volumeL);
  const p0Gauge = Math.max(0.5, preChargeBar);
  if (pGaugeBar <= p0Gauge) {
    return { storedOilL: 0, level: 0, capacitanceLPerBar: 0 };
  }
  const p0Abs = p0Gauge + ATM_BAR;
  const pAbs = pGaugeBar + ATM_BAR;
  const ratio = Math.pow(p0Abs / pAbs, 1 / NITROGEN_GAMMA);
  const vGas = v0 * ratio;
  const storedOilL = Math.max(0, v0 - vGas);
  const capacitanceLPerBar = (v0 / (NITROGEN_GAMMA * pAbs)) * ratio;
  return {
    storedOilL,
    level: Math.min(1, storedOilL / v0),
    capacitanceLPerBar,
  };
}

/**
 * Initializes manifold pressure vector from persisted port pressures, pinning drain nets to 0 bar.
 */
export function initializeNetPressures(
  ctx: FluidSolverContext,
  topology: HydraulicNetworkTopology
): Float64Array {
  const netP = new Float64Array(topology.numNets);
  const netCount = new Int32Array(topology.numNets);

  for (const pk of topology.allFluidPorts) {
    const nid = topology.portToNet.get(pk)!;
    const prev = ctx.portPressures.get(pk);
    if (prev !== undefined) {
      netP[nid] += prev;
      netCount[nid] += 1;
    }
  }

  for (let i = 0; i < topology.numNets; i++) {
    if (topology.isDrainNet[i]) {
      netP[i] = 0;
    } else if (netCount[i] > 0) {
      netP[i] /= netCount[i];
    }
  }

  return netP;
}

/**
 * Evaluates a single hydraulic/pneumatic substep enforcing volumetric flow conservation (KCL)
 * across every manifold node:
 *   netQ[i] = sum(Q_sources_in) - sum(Q_branches_out) + sum(Q_branches_in)
 * Covers:
 *   - Pump / compressor / air supply volumetric delivery & wired suction draw
 *   - Orifice, directional valve, throttle, check/pilot-check, proportional relief, reducer, and motor branches
 *   - Pairwise equalization stability clamping across stiff low-capacitance manifolds
 *   - Pneumatic shuttle (OR) and two-pressure (AND) valves
 */
export function propagateNetworkSubstep(
  topology: HydraulicNetworkTopology,
  components: CircuitComponent[],
  compMap: Map<string, CircuitComponent>,
  netP: Float64Array,
  accumulators: NetworkFlowAccumulators,
  h: number,
  ctx?: FluidSolverContext,
  realism?: HardwareRealismConfig | null,
  simTimeSec = 0
): Float64Array {
  const { numNets, isDrainNet, netCap, netPortCount, branches, getNet } = topology;
  const netQ = new Float64Array(numNets);

  // 1. Pressure Sources (Pumps, Compressors, Air Supply)
  for (const c of components) {
    if (!PRESSURE_SOURCE_TYPES.has(c.type)) continue;
    const fault = getComponentFaultMode(c);
    const running = c.properties.running !== false && fault !== 'blocked';
    const netPOut = getNet(c.id, 'P');
    if (!running || netPOut < 0) continue;

    const isPneu = c.type === 'compressor' || c.type === 'air_supply';
    const defaultP = isPneu ? 6 : 150;
    const pMax = Math.max(0.5, Number(c.properties.pressure ?? c.properties.pressure_max ?? defaultP));
    const dispCc = Number(c.properties.displacement);
    const rpm = Number(c.properties.rpm);
    const derivedFlow =
      Number.isFinite(dispCc) && dispCc > 0 && Number.isFinite(rpm) && rpm > 0
        ? (dispCc * rpm) / 1000
        : undefined;
    const rawQRated = Math.max(
      1,
      Number(c.properties.flow_rate ?? derivedFlow ?? (isPneu ? 500 : 30))
    );
    const qRated = fault === 'leak' ? rawQRated * 0.45 : rawQRated;
    const etaProp = Number(c.properties.volumetric_efficiency);
    const effProp = Number(c.properties.efficiency);
    const nominalEtaV =
      Number.isFinite(etaProp) && etaProp > 0 && etaProp <= 1
        ? etaProp
        : Number.isFinite(effProp) && effProp >= 10 && effProp <= 100
          ? effProp / 100
          : defaultPumpVolumetricEfficiency(c.type);
    const pCur = netP[netPOut];
    const resolvedPumpEff = resolveComponentEfficiency(
      c,
      nominalEtaV * 100,
      realism,
      simTimeSec,
      Math.max(0, Math.min(1, pCur / pMax))
    );
    const baseEtaV = resolvedPumpEff.activeImperfection ? resolvedPumpEff.effectiveRatio : nominalEtaV;
    const etaV = fault === 'leak' ? baseEtaV * 0.55 : baseEtaV;

    const qDeliver = pumpDeliveryFlowLpm(pCur, pMax, qRated, isPneu, etaV);
    const maxQForPMax = ((Math.max(0, pMax - pCur) * netCap[netPOut]) / h) * 60 * 0.65;
    const qActual = isDrainNet[netPOut]
      ? qRated
      : Math.min(qDeliver, Math.max(0, maxQForPMax + qRated * 0.25));

    netQ[netPOut] += qActual;
    accumulators.pumpDeliveredSum.set(
      c.id,
      (accumulators.pumpDeliveredSum.get(c.id) ?? 0) + qActual
    );

    const netT = getNet(c.id, 'T');
    if (netT >= 0) {
      accumulators.netSuctionFlowLpm[netT] += qActual;
      // If suction line is explicitly wired to a non-drain manifold (e.g. closed suction valve), pull vacuum
      if (!isDrainNet[netT] && netPortCount[netT] > 1) {
        netQ[netT] -= qActual;
      }
    }
  }

  // 2. Branch Flow Propagation & Nodal Flow Conservation (netQ[U] -= Q, netQ[V] += Q)
  for (const br of branches) {
    const pu = netP[br.netU];
    const pv = netP[br.netV];
    const dp = pu - pv;
    let qLpm = 0;

    if (br.kind === 'quick_exhaust') {
      const nP = br.netU;
      const nA = br.netV;
      const nR = br.netR ?? -1;
      const pP = netP[nP];
      const pA = netP[nA];
      const pR = nR >= 0 ? (isDrainNet[nR] ? 0 : netP[nR]) : 0;

      if (pP >= pA) {
        // Supply air pushes diaphragm to seal exhaust port R and conducts P -> A
        let qPA = orificeFlowLpm(pP - pA, br.kv);
        if (Math.abs(qPA) > 1e-6) {
          const drainP = isDrainNet[nP] === 1;
          const drainA = isDrainNet[nA] === 1;
          const cEff =
            !drainP && !drainA
              ? (netCap[nP] * netCap[nA]) / (netCap[nP] + netCap[nA])
              : !drainP && drainA
                ? netCap[nP]
                : drainP && !drainA
                  ? netCap[nA]
                  : 0;
          if (cEff > 0) {
            const maxEqLpm = ((Math.abs(pP - pA) * cEff) / h) * 60 * 0.42;
            if (Math.abs(qPA) > maxEqLpm) qPA = Math.sign(qPA) * maxEqLpm;
          }
          netQ[nP] -= qPA;
          netQ[nA] += qPA;
          accumulators.compFlowSum.set(br.compId, (accumulators.compFlowSum.get(br.compId) ?? 0) + Math.abs(qPA));
        }
      } else if (pA > pP + 0.15 && pA > pR) {
        // Supply pressure dropped below chamber A: diaphragm seals P and snaps open A -> R
        let qAR = orificeFlowLpm(pA - pR, br.kv * 2.0);
        if (Math.abs(qAR) > 1e-6) {
          const drainA = isDrainNet[nA] === 1;
          const drainR = nR < 0 || isDrainNet[nR] === 1;
          const cEff =
            !drainA && !drainR
              ? (netCap[nA] * netCap[nR]) / (netCap[nA] + netCap[nR])
              : !drainA && drainR
                ? netCap[nA]
                : drainA && !drainR
                  ? netCap[nR]
                  : 0;
          if (cEff > 0) {
            const maxEqLpm = ((Math.abs(pA - pR) * cEff) / h) * 60 * 0.42;
            if (Math.abs(qAR) > maxEqLpm) qAR = Math.sign(qAR) * maxEqLpm;
          }
          netQ[nA] -= qAR;
          if (nR >= 0) {
            netQ[nR] += qAR;
            if (isDrainNet[nR]) accumulators.netReturnFlowLpm[nR] += qAR;
          }
          accumulators.compFlowSum.set(br.compId, (accumulators.compFlowSum.get(br.compId) ?? 0) + Math.abs(qAR));
        }
      }
      continue;
    }

    if (br.kind === 'orifice') {
      if (br.compType === 'quick_exhaust') {
        const netPPort = getNet(br.compId, 'P');
        const netAPort = getNet(br.compId, 'A');
        const pSupply = netPPort >= 0 ? netP[netPPort] : 0;
        const pAct = netAPort >= 0 ? netP[netAPort] : 0;
        if (br.netU === netAPort) {
          // Diaphragm lifts to dump A -> R only when upstream supply P is vented below A
          if (pSupply < pAct - 0.15 && dp > 0) {
            qLpm = orificeFlowLpm(dp, br.kv);
          }
        } else if (dp > 0) {
          // Supply P -> A seals exhaust R and pressurizes actuator port A
          qLpm = orificeFlowLpm(dp, br.kv);
        }
      } else if (dp >= 0) {
        qLpm = orificeFlowLpm(dp, br.kv);
      } else if (br.bidirectional) {
        qLpm = orificeFlowLpm(dp, br.reverseKv ?? br.kv);
      }
    } else if (br.kind === 'check') {
      const crack = br.setBar ?? 0.5;
      let pilotOpen = false;
      if (br.compType === 'pilot_check_valve' && dp < 0) {
        const comp = compMap.get(br.compId);
        const pilotNet = getNet(br.compId, 'X');
        const pPilot = pilotNet >= 0 ? netP[pilotNet] : 0;
        const reqPilot = Number(comp?.properties.pilot_pressure ?? 20);
        pilotOpen = pPilot >= reqPilot;
      }
      qLpm = checkValveFlowLpm(dp, crack, br.kv, pilotOpen);
    } else if (br.kind === 'relief') {
      const prevLift = ctx?.reliefLift.get(br.compId) ?? 0;
      const res = stepReliefValveDynamics(
        pu,
        pv,
        br.setBar ?? 120,
        br.flowMax ?? 50,
        prevLift,
        h,
        {
          overrideBandBar: br.overrideBand,
          hysteresisBar: br.hysteresisBar,
          responseMs: br.responseMs,
        }
      );
      ctx?.reliefLift.set(br.compId, res.opening);
      qLpm = res.flowLpm;
    } else if (br.kind === 'reducer') {
      qLpm = pressureReducerFlowLpm(pu, pv, br.setBar ?? 80, br.kv, br.flowMax ?? 40);
    } else if (br.kind === 'sequence') {
      const setP = br.setBar ?? 60;
      const overrideBand = Math.max(1.5, setP * 0.05);
      if (pu >= setP && dp > 0) {
        const lift = Math.min(1.5, (pu - setP) / overrideBand);
        const effKv = Math.max(0.1, br.kv * lift);
        qLpm = Math.min(br.flowMax ?? 40, orificeFlowLpm(dp, effKv));
      } else if (dp < 0) {
        qLpm = orificeFlowLpm(dp, br.kv * 0.9);
      }
    } else if (br.kind === 'motor') {
      if (dp > 0.1 || (dp < -0.1 && br.bidirectional)) {
        qLpm = orificeFlowLpm(dp, br.kv);
      }
    } else if (br.kind === 'pipe') {
      qLpm = pipeFlowLpm(
        dp,
        br.pipeLengthM ?? 1.5,
        br.pipeDiameterMm ?? (topology.mode === 'pneumatic' ? 8 : 12),
        topology.mode
      );
    }

    // Pairwise equalization stability clamp (prevents overshoot / oscillation across stiff valves)
    if (Math.abs(qLpm) > 1e-6) {
      const drainU = isDrainNet[br.netU] === 1;
      const drainV = isDrainNet[br.netV] === 1;
      let cEff = 0;
      if (!drainU && !drainV) {
        cEff = (netCap[br.netU] * netCap[br.netV]) / (netCap[br.netU] + netCap[br.netV]);
      } else if (!drainU && drainV) {
        cEff = netCap[br.netU];
      } else if (drainU && !drainV) {
        cEff = netCap[br.netV];
      }
      if (cEff > 0) {
        const maxEqLpm = ((Math.abs(dp) * cEff) / h) * 60 * 0.42;
        if (Math.abs(qLpm) > maxEqLpm) {
          qLpm = Math.sign(qLpm) * maxEqLpm;
        }
      }
    }

    // Strict nodal volumetric flow conservation
    netQ[br.netU] -= qLpm;
    netQ[br.netV] += qLpm;

    if (qLpm > 0 && isDrainNet[br.netV]) {
      accumulators.netReturnFlowLpm[br.netV] += qLpm;
    } else if (qLpm < 0 && isDrainNet[br.netU]) {
      accumulators.netReturnFlowLpm[br.netU] += -qLpm;
    }

    if (br.kind === 'pipe' && br.connId) {
      accumulators.connFlowSum.set(
        br.connId,
        (accumulators.connFlowSum.get(br.connId) ?? 0) + Math.abs(qLpm)
      );
    } else {
      accumulators.compFlowSum.set(
        br.compId,
        (accumulators.compFlowSum.get(br.compId) ?? 0) + Math.abs(qLpm)
      );
    }
    if (br.kind === 'relief') {
      accumulators.reliefBypassSum.set(
        br.compId,
        (accumulators.reliefBypassSum.get(br.compId) ?? 0) + Math.max(0, qLpm)
      );
    }
    if (br.kind === 'motor') {
      accumulators.motorSignedFlowSum.set(
        br.compId,
        (accumulators.motorSignedFlowSum.get(br.compId) ?? 0) + qLpm
      );
    }
  }

  // 3. Pneumatic Logic Valves (Shuttle OR & Two-Pressure AND)
  for (const c of components) {
    if (c.type === 'shuttle_valve') {
      const nA = getNet(c.id, 'A');
      const nB = getNet(c.id, 'B');
      const nC = getNet(c.id, 'C');
      if (nC >= 0 && !isDrainNet[nC]) {
        const targetP = Math.max(nA >= 0 ? netP[nA] : 0, nB >= 0 ? netP[nB] : 0);
        netP[nC] += (targetP - netP[nC]) * 0.45;
      }
    } else if (c.type === 'two_pressure_valve') {
      const nA = getNet(c.id, 'A');
      const nB = getNet(c.id, 'B');
      const nC = getNet(c.id, 'C');
      if (nC >= 0 && !isDrainNet[nC]) {
        const pA = nA >= 0 ? netP[nA] : 0;
        const pB = nB >= 0 ? netP[nB] : 0;
        const targetP = pA > 0.2 && pB > 0.2 ? Math.min(pA, pB) : 0;
        netP[nC] += (targetP - netP[nC]) * 0.45;
      }
    }
  }

  return netQ;
}

/**
 * Integrates manifold pressures over substep `h` using bulk-modulus compressibility
 * plus live pressure-dependent adiabatic nitrogen accumulator capacitance C_acc(P):
 *   dP_i = ((Q_net_i - Q_leak_i) / 60) * h / C_eff_i
 * Supports sub-atmospheric suction lift down to the vapor-pressure floor (-0.85 bar gauge)
 * and flags cavitation starvation when pulled below -0.75 bar gauge under negative net flow.
 */
export function integrateNetPressures(
  topology: HydraulicNetworkTopology,
  netP: Float64Array,
  netQ: Float64Array,
  h: number,
  accumulators?: NetworkFlowAccumulators
) {
  const { numNets, isDrainNet, netCap, accumulatorNets } = topology;

  let effectiveCap = netCap;
  if (accumulatorNets.length > 0) {
    effectiveCap = new Float64Array(netCap);
    for (const acc of accumulatorNets) {
      const seed = computeAccumulatorState(acc.preChargeBar + 10, acc.volumeL, acc.preChargeBar);
      const live = computeAccumulatorState(netP[acc.netId], acc.volumeL, acc.preChargeBar);
      effectiveCap[acc.netId] = Math.max(
        0.001,
        effectiveCap[acc.netId] - seed.capacitanceLPerBar + live.capacitanceLPerBar
      );
    }
  }

  for (let i = 0; i < numNets; i++) {
    if (isDrainNet[i]) {
      netP[i] = 0;
      continue;
    }
    // Strictly zero phantom leakage: only explicit component-configured internal leakage bleeds pressure
    const leakCoeff = topology.netLeakageLpmPerBar[i] ?? 0;
    const leakLpm = leakCoeff > 0 && netP[i] > 0 ? netP[i] * leakCoeff : 0;
    const dP = (((netQ[i] - leakLpm) / 60) * h) / effectiveCap[i];
    const rawNext = netP[i] + dP;
    if (rawNext <= CAVITATION_ALERT_BAR && netQ[i] < -0.5 && accumulators) {
      accumulators.netStarved[i] = 1;
    }
    netP[i] = Math.max(VAPOR_CAVITATION_FLOOR_BAR, Math.min(500, rawNext));
  }
}

/** Persists solved manifold pressures back onto per-port keys for the next timestep. */
export function persistPortPressures(
  ctx: FluidSolverContext,
  topology: HydraulicNetworkTopology,
  netP: Float64Array
) {
  for (const pk of topology.allFluidPorts) {
    const nid = topology.portToNet.get(pk)!;
    ctx.portPressures.set(pk, netP[nid]);
  }
}

/**
 * Full coupled hydraulic/pneumatic solver step:
 *   1. Builds manifold topology and active fluid branch graph via `networkSolver.ts`
 *   2. Sub-steps pressure propagation, volumetric flow conservation, cylinder swept-volume continuity,
 *      and compressible nodal pressure integration (`SUBSTEPS = 20`)
 *   3. Computes reservoir mass balance, cavitation alerts, adiabatic accumulator charge, and component telemetry
 * Pure solver module with zero React or DOM dependencies.
 */
export function solveHydraulicSystem(
  ctx: FluidSolverContext,
  components: CircuitComponent[],
  connections: CircuitConnection[],
  compMap: Map<string, CircuitComponent>,
  states: Record<string, ComponentSimState>,
  dt: number,
  mode: SimMode,
  realism?: HardwareRealismConfig | null,
  simTimeSec = 0
): SimulationSnapshot['connectionStates'] {
  const effectiveFluidMode: SimMode =
    mode === 'master'
      ? components.some(
          (c) =>
            c.type === 'compressor' ||
            c.type === 'air_supply' ||
            c.type === 'pneu_cylinder_single' ||
            c.type === 'pneu_cylinder_double' ||
            c.type === 'pneu_gripper' ||
            c.type === 'pneu_rodless_cyl' ||
            c.type === 'pneu_rotary_actuator' ||
            c.type === 'vacuum_generator' ||
            c.type === 'vacuum_cup' ||
            c.type === 'air_motor'
        ) &&
        !components.some(
          (c) =>
            c.type === 'gear_pump' ||
            c.type === 'pump' ||
            c.type === 'pump_vane' ||
            c.type === 'piston_pump' ||
            c.type === 'variable_pump' ||
            c.type === 'hydraulic_power_unit' ||
            c.type === 'cylinder_double' ||
            c.type === 'cylinder_single' ||
            c.type === 'hyd_proportional_valve' ||
            c.type === 'hyd_counterbalance_valve' ||
            c.type === 'hyd_bladder_accum' ||
            c.type === 'hyd_temp_gauge'
        )
        ? 'pneumatic'
        : 'hydraulic'
      : mode;
  const topology = buildHydraulicTopology(components, connections, compMap, states, effectiveFluidMode);
  const netP = initializeNetPressures(ctx, topology);
  const accumulators = createNetworkFlowAccumulators(topology.numNets);
  const h = dt / SUBSTEPS;

  // Sub-stepped coupled hydraulic conservation + mechanical cylinder continuity
  for (let sub = 0; sub < SUBSTEPS; sub++) {
    const netQ = propagateNetworkSubstep(
      topology,
      components,
      compMap,
      netP,
      accumulators,
      h,
      ctx,
      realism,
      simTimeSec
    );

    for (const c of components) {
      if (!CYLINDER_TYPES.has(c.type)) continue;
      const st = states[c.id];
      if (!st) continue;
      const nA = topology.getNet(c.id, 'A');
      const nB = topology.getNet(c.id, 'B');
      const pA = nA >= 0 ? netP[nA] : 0;
      const pB = nB >= 0 ? netP[nB] : 0;

      const res = stepCylinderDynamics(c, st, pA, pB, h, mode, realism, simTimeSec);
      st.position = res.position;
      st.velocity = res.velocity;
      st.forceNetN = res.forceNetN;

      if (nA >= 0) netQ[nA] -= res.flowALpm;
      if (nB >= 0) netQ[nB] -= res.flowBLpm;

      const cylFlow = Math.max(Math.abs(res.flowALpm), Math.abs(res.flowBLpm));
      accumulators.compFlowSum.set(
        c.id,
        (accumulators.compFlowSum.get(c.id) ?? 0) + cylFlow
      );
    }

    integrateNetPressures(topology, netP, netQ, h, accumulators);
  }

  persistPortPressures(ctx, topology, netP);

  // Update reservoir volume balance first so pumps detect empty-tank cavitation immediately
  const emptyTankNets = new Set<number>();
  for (const c of components) {
    if (!DRAIN_TYPES.has(c.type)) continue;
    const st = states[c.id];
    if (!st) continue;
    const nid = topology.tankNetIds.get(c.id);
    const capVol = Math.max(5, Number(c.properties.volume ?? 50));
    const curVol = st.tankVolumeL ?? capVol * 0.78;
    const qRet = nid !== undefined ? accumulators.netReturnFlowLpm[nid] / SUBSTEPS : 0;
    const qSuc = nid !== undefined ? accumulators.netSuctionFlowLpm[nid] / SUBSTEPS : 0;
    const nextVol = Math.max(0, Math.min(capVol, curVol + ((qRet - qSuc) / 60) * dt));
    st.tankVolumeL = Number(nextVol.toFixed(3));
    st.level = Number((nextVol / capVol).toFixed(3));
    st.pressureA = 0;
    st.flowRate = Number(qRet.toFixed(2));
    st.portPressures = { T: 0 };
    if (c.type === 'tank' && nid !== undefined && nextVol <= 0.05) {
      emptyTankNets.add(nid);
    }
  }

  // Write averaged fluid & mechanical telemetry into component states
  for (const c of components) {
    if (ELECTRICAL_TYPES.has(c.type) || DIGITAL_TYPES.has(c.type) || DRAIN_TYPES.has(c.type)) continue;
    const st = states[c.id];
    if (!st) continue;

    const def = SYMBOL_MAP[c.type];
    const nextPorts: Record<string, number> = {};
    if (def) {
      for (const p of def.ports) {
        const nid = topology.getNet(c.id, p.label);
        nextPorts[p.label] = nid >= 0 ? Number(Math.max(0, netP[nid]).toFixed(2)) : 0;
      }
    }
    st.portPressures = nextPorts;
    const avgFlow = (accumulators.compFlowSum.get(c.id) ?? 0) / SUBSTEPS;

    if (PRESSURE_SOURCE_TYPES.has(c.type)) {
      const pOut = nextPorts.P ?? 0;
      const qOut = (accumulators.pumpDeliveredSum.get(c.id) ?? 0) / SUBSTEPS;
      const netT = topology.getNet(c.id, 'T');
      const running = c.properties.running !== false;
      const isPneu = c.type === 'compressor' || c.type === 'air_supply';
      const pMaxNom = Math.max(0.5, Number(c.properties.pressure ?? c.properties.pressure_max ?? (isPneu ? 6 : 150)));
      const nominalEtaPump = Number.isFinite(Number(c.properties.efficiency))
        ? Number(c.properties.efficiency) / 100
        : Number.isFinite(Number(c.properties.volumetric_efficiency))
          ? Number(c.properties.volumetric_efficiency)
          : defaultPumpVolumetricEfficiency(c.type);
      const resolvedPump = resolveComponentEfficiency(
        c,
        nominalEtaPump * 100,
        realism,
        simTimeSec,
        Math.max(0, Math.min(1, pOut / pMaxNom))
      );
      const etaPump = Math.max(
        0.05,
        Math.min(1, resolvedPump.activeImperfection ? resolvedPump.effectiveRatio : nominalEtaPump)
      );
      const hydOutW = (Math.max(0, pOut) * Math.max(0, qOut) * 100) / 60;
      const shaftInW = running && hydOutW > 0 ? hydOutW / etaPump : 0;
      st.reading = pOut;
      st.pressureA = pOut;
      st.flowRate = Number(qOut.toFixed(2));
      st.outputPowerW = Number(hydOutW.toFixed(1));
      st.inputPowerW = Number(shaftInW.toFixed(1));
      st.lossW = Number(Math.max(0, shaftInW - hydOutW).toFixed(1));
      st.efficiencyPct = Number((etaPump * 100).toFixed(1));
      st.nominalEfficiencyPct = resolvedPump.nominalPct;
      st.efficiencyDeltaPct = resolvedPump.deltaPct;
      st.efficiencyTolerancePct = resolvedPump.tolerancePct;
      st.powerW = st.outputPowerW;
      st.cavitation =
        !isPneu &&
        running &&
        netT >= 0 &&
        (accumulators.netStarved[netT] === 1 || emptyTankNets.has(netT));
    } else if (CYLINDER_TYPES.has(c.type)) {
      const nA = topology.getNet(c.id, 'A');
      const nB = topology.getNet(c.id, 'B');
      st.pressureA = nextPorts.A ?? 0;
      st.pressureB = nextPorts.B ?? 0;
      st.flowRate = Number(avgFlow.toFixed(2));
      const dpAct = Math.abs((st.pressureA ?? 0) - (st.pressureB ?? 0));
      const resolvedCyl = resolveComponentEfficiency(
        c,
        c.properties.efficiency !== undefined ? Number(c.properties.efficiency) : 92,
        realism,
        simTimeSec,
        Math.min(1, dpAct / 150)
      );
      const etaCyl = resolvedCyl.activeImperfection
        ? resolvedCyl.effectiveRatio
        : c.properties.efficiency !== undefined
          ? Math.max(0.1, Math.min(1, Number(c.properties.efficiency) / 100))
          : 0.92;
      const hydInW = (dpAct * avgFlow * 100) / 60;
      const mechOutW = Math.min(hydInW, hydInW * etaCyl);
      st.inputPowerW = Number(hydInW.toFixed(1));
      st.outputPowerW = Number(mechOutW.toFixed(1));
      st.lossW = Number(Math.max(0, hydInW - mechOutW).toFixed(1));
      st.efficiencyPct = Number((etaCyl * 100).toFixed(1));
      st.nominalEfficiencyPct = resolvedCyl.nominalPct;
      st.efficiencyDeltaPct = resolvedCyl.deltaPct;
      st.efficiencyTolerancePct = resolvedCyl.tolerancePct;
      st.powerW = st.outputPowerW;
      st.cavitation =
        (nA >= 0 && accumulators.netStarved[nA] === 1) ||
        (nB >= 0 && accumulators.netStarved[nB] === 1);
    } else if (
      DIRECTIONAL_VALVE_TYPES.has(c.type) ||
      TIME_DELAY_VALVE_TYPES.has(c.type) ||
      PNEUMATIC_LOGIC_VALVE_TYPES.has(c.type)
    ) {
      st.pressureA = Math.max(nextPorts.P ?? 0, nextPorts.A ?? 0, nextPorts.B ?? 0);
      st.pressureB = nextPorts.B ?? nextPorts.T ?? 0;
      st.flowRate = Number(avgFlow.toFixed(2));
      if (TIME_DELAY_VALVE_TYPES.has(c.type) || PNEUMATIC_LOGIC_VALVE_TYPES.has(c.type)) {
        const isNoTimer =
          c.type === 'time_delay_valve_no' ||
          ((c.type === 'pneu_timer' || c.type === 'hyd_timer') && Boolean(c.properties.normally_open));
        st.open = isNoTimer ? (st.valvePos ?? 0) !== 1 : (st.valvePos ?? 0) === 1;
      }
    } else if (c.type === 'pneu_indicator') {
      const pBar = nextPorts.P ?? 0;
      const thresh = Math.max(0.1, Number(c.properties.trigger_bar ?? 1.5));
      st.pressureA = pBar;
      st.reading = pBar;
      st.open = pBar >= thresh;
      st.energized = st.open;
      st.flowRate = 0;
    } else if (c.type === 'pneu_air_reservoir') {
      const pIn = nextPorts.P ?? 0;
      const pOut = nextPorts.A ?? pIn;
      const pBar = Math.max(pIn, pOut);
      const volumeL = Math.max(0.2, Number(c.properties.volume ?? 2.0));
      st.pressureA = pIn;
      st.pressureB = pOut;
      st.reading = pBar;
      st.tankVolumeL = Number((volumeL * (1 + pBar / 1.013)).toFixed(2));
      st.level = Number(Math.min(1, pBar / 10).toFixed(3));
      st.flowRate = Number(avgFlow.toFixed(2));
    } else if (c.type === 'pneu_pressure_regulator') {
      st.pressureA = nextPorts.P ?? 0;
      st.pressureB = nextPorts.A ?? 0;
      st.reading = nextPorts.A ?? 0;
      st.flowRate = Number(avgFlow.toFixed(2));
    } else if (c.type === 'pneu_manifold') {
      const pBar = nextPorts.P ?? nextPorts.A1 ?? 0;
      st.pressureA = pBar;
      st.reading = pBar;
      st.flowRate = Number(avgFlow.toFixed(2));
    } else if (GAUGE_TYPES.has(c.type)) {
      const pBar = nextPorts.P ?? 0;
      st.reading = pBar;
      st.pressureA = pBar;
      st.flowRate = 0;
      if (c.type === 'pressure_switch') {
        const setP = Number(c.properties.set_pressure ?? 100);
        const hyst = Math.max(0, Number(c.properties.hysteresis ?? 5));
        if (st.open) {
          st.open = pBar >= setP - hyst;
        } else {
          st.open = pBar >= setP;
        }
        st.energized = st.open;
      }
    } else if (c.type === 'flow_meter') {
      st.pressureA = Math.max(nextPorts.A ?? 0, nextPorts.B ?? 0);
      st.reading = Number(avgFlow.toFixed(2));
      st.flowRate = st.reading;
    } else if (c.type === 'relief_valve') {
      const pIn = nextPorts.P ?? 0;
      const pOut = nextPorts.T ?? 0;
      const qBypass = (accumulators.reliefBypassSum.get(c.id) ?? 0) / SUBSTEPS;
      const lift = ctx.reliefLift.get(c.id) ?? 0;
      st.pressureA = pIn;
      st.pressureB = pOut;
      st.reliefFlowLpm = Number(qBypass.toFixed(2));
      st.flowRate = st.reliefFlowLpm;
      st.valveOpening = Number(lift.toFixed(3));
      st.open = qBypass > 0.05 || lift > 0.01;
    } else if (c.type === 'sequence_valve' || c.type === 'hyd_counterbalance_valve') {
      const pIn = nextPorts.P ?? 0;
      const pOut = nextPorts.A ?? 0;
      const setP = Math.max(0.5, Number(c.properties.set_pressure ?? (c.type === 'hyd_counterbalance_valve' ? 80 : 60)));
      const pilotP = nextPorts.X ?? 0;
      const ratio = Math.max(1, Number(c.properties.pilot_ratio ?? 3));
      const effectiveSetP = Math.max(0.5, setP - pilotP * ratio);
      st.pressureA = pIn;
      st.pressureB = pOut;
      st.open = pIn >= effectiveSetP || avgFlow > 0.05;
      st.flowRate = Number(avgFlow.toFixed(2));
    } else if (c.type === 'check_valve' || c.type === 'pilot_check_valve') {
      st.pressureA = nextPorts.A ?? 0;
      st.pressureB = nextPorts.B ?? 0;
      st.open = avgFlow > 0.05;
      st.flowRate = Number(avgFlow.toFixed(2));
    } else if (c.type === 'throttle' || c.type === 'one_way_flow_control') {
      st.pressureA = Math.max(nextPorts.A ?? 0, nextPorts.B ?? 0);
      st.pressureB = nextPorts.B ?? 0;
      st.flowRate = Number(avgFlow.toFixed(2));
    } else if (c.type === 'accumulator' || c.type === 'hyd_bladder_accum') {
      const pBar = nextPorts.P ?? 0;
      const volumeL = Math.max(0.2, Number(c.properties.volume ?? 1.0));
      const preChargeBar = Math.max(1, Number(c.properties.pre_charge ?? c.properties.precharge ?? 80));
      const accState = computeAccumulatorState(pBar, volumeL, preChargeBar);
      st.pressureA = pBar;
      st.tankVolumeL = Number(accState.storedOilL.toFixed(3));
      st.level = Number(accState.level.toFixed(3));
      st.flowRate = Number(avgFlow.toFixed(2));
    } else if (c.type === 'vacuum_generator') {
      const pP = nextPorts.P ?? 0;
      const maxVac = -Math.abs(Number(c.properties.max_vacuum_bar ?? -0.85));
      const vacBar = pP >= 1.5 ? Number(Math.max(maxVac, -(pP * 0.14)).toFixed(2)) : 0;
      st.pressureA = pP;
      st.pressureB = vacBar;
      st.reading = vacBar;
      st.open = vacBar < -0.1;
      st.energized = st.open;
      st.flowRate = Number(avgFlow.toFixed(2));
    } else if (c.type === 'vacuum_cup') {
      const netA = topology.getNet(c.id, 'A');
      let activeVac = 0;
      if (netA >= 0) {
        for (const gen of components) {
          if (gen.type !== 'vacuum_generator') continue;
          if (topology.getNet(gen.id, 'A') === netA) {
            const pGen = topology.getNet(gen.id, 'P') >= 0 ? Math.max(0, netP[topology.getNet(gen.id, 'P')]) : 0;
            if (pGen >= 1.5) {
              const maxVac = -Math.abs(Number(gen.properties.max_vacuum_bar ?? -0.85));
              activeVac = Math.min(activeVac, Number(Math.max(maxVac, -(pGen * 0.14)).toFixed(2)));
            }
          }
        }
      }
      st.pressureA = activeVac < 0 ? activeVac : (nextPorts.A ?? 0);
      st.reading = activeVac;
      st.open = activeVac < -0.1;
      st.energized = st.open;
      st.flowRate = Number(avgFlow.toFixed(2));
    } else if (MOTOR_TYPES.has(c.type)) {
      const isBi = c.type === 'motor_bi' || c.type === 'pneu_rotary_actuator';
      const pIn = isBi ? nextPorts.A ?? 0 : nextPorts.P ?? 0;
      const pOut = isBi ? nextPorts.B ?? 0 : nextPorts.T ?? 0;
      const signedQ = (accumulators.motorSignedFlowSum.get(c.id) ?? 0) / SUBSTEPS;
      const res = computeMotorMechanics(c, st.angle ?? 0, pIn - pOut, signedQ, dt, realism, simTimeSec);
      st.pressureA = pIn;
      st.pressureB = pOut;
      st.speed = res.speedRpm;
      st.torque = res.torqueNm;
      st.angle = res.angleDeg;
      st.flowRate = res.flowLpm;
      st.inputPowerW = res.inputPowerW;
      st.outputPowerW = res.outputPowerW;
      st.lossW = res.lossW;
      st.efficiencyPct = res.efficiencyPct;
      st.nominalEfficiencyPct = res.nominalEfficiencyPct;
      st.efficiencyDeltaPct = res.efficiencyDeltaPct;
      st.efficiencyTolerancePct = res.efficiencyTolerancePct;
      st.powerW = res.outputPowerW;
    } else {
      const vals = Object.values(nextPorts);
      st.pressureA = vals.length ? Math.max(...vals) : 0;
      st.flowRate = Number(avgFlow.toFixed(2));
    }
  }

  // Build visual connection states with Darcy-Weisbach frictional line-loss telemetry
  const connStates: SimulationSnapshot['connectionStates'] = {};
  for (const fc of topology.fluidConns) {
    const nu = topology.portToNet.get(fc.u);
    const nv = topology.portToNet.get(fc.v);
    const pu = nu !== undefined ? Math.max(0, netP[nu]) : 0;
    const pv = nv !== undefined ? Math.max(0, netP[nv]) : 0;
    const p = Math.max(pu, pv);
    const isDrain =
      (nu !== undefined && topology.isDrainNet[nu] === 1) ||
      (nv !== undefined && topology.isDrainNet[nv] === 1);
    const fromComp = compMap.get(fc.conn.from_component);
    const toComp = compMap.get(fc.conn.to_component);
    const fromIsDrain = fromComp ? DRAIN_TYPES.has(fromComp.type) : false;
    const toIsDrain = toComp ? DRAIN_TYPES.has(toComp.type) : false;
    const fromFlow = states[fc.conn.from_component]?.flowRate ?? 0;
    const toFlow = states[fc.conn.to_component]?.flowRate ?? 0;

    let flow: number;
    if (fc.isResistivePipe) {
      flow = (accumulators.connFlowSum.get(fc.conn.id) ?? 0) / SUBSTEPS;
    } else if (fromIsDrain && !toIsDrain) {
      flow = toFlow;
    } else if (toIsDrain && !fromIsDrain) {
      flow = fromFlow;
    } else {
      flow = Math.max(fromFlow, toFlow);
    }

    const lineLoss = fc.isResistivePipe
      ? Math.abs(pu - pv)
      : computePipePressureDropBar(flow, fc.lengthM, fc.diameterMm, mode).pressureDropBar;

    connStates[fc.conn.id] = {
      pressureBar: Number(p.toFixed(2)),
      flowLpm: Number(flow.toFixed(2)),
      pressureDropBar: Number(lineLoss.toFixed(3)),
      energized: p > 0.5,
      flowing: flow > 0.1 && (p > 0.5 || isDrain),
      domain: 'fluid',
    };
  }

  return connStates;
}
