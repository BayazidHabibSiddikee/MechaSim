import {
  CircuitComponent,
  CircuitConnection,
  ComponentSimState,
  SimMode,
} from '../../types/circuit';
import {
  DIGITAL_TYPES,
  DRAIN_TYPES,
  ELECTRICAL_TYPES,
  MOTOR_TYPES,
  SYMBOL_MAP,
  findPortOnComponent,
} from '../../symbols/catalog';
import {
  computeManifoldCapacitanceLPerBar,
  computePipeVolumeL,
  getFluidProperties,
  valveKvFromNominal,
} from './fluidProperties';
import { getComponentFaultMode } from '../faultSimulation';

export interface FluidBranch {
  compId: string;
  compType: string;
  netU: number;
  netV: number;
  kind: 'orifice' | 'check' | 'relief' | 'reducer' | 'sequence' | 'motor' | 'pipe' | 'quick_exhaust';
  /** Third net (exhaust R) for quick_exhaust valves */
  netR?: number;
  /** Flow coefficient Kv in L/min / sqrt(bar) */
  kv: number;
  /** Cracking pressure (bar) for check valves or set pressure (bar) for relief/reducer */
  setBar?: number;
  /** Rated maximum flow (L/min) */
  flowMax?: number;
  /** Optional proportional override pressure band above set pressure (bar) for relief valves */
  overrideBand?: number;
  /** Optional reseat hysteresis pressure band below set pressure (bar) for relief valves */
  hysteresisBar?: number;
  /** Optional dynamic poppet response time constant (ms) for relief valves */
  responseMs?: number;
  /** Allow reverse conduction (V -> U) */
  bidirectional?: boolean;
  /** Asymmetric reverse Kv (e.g. one-way flow control free bypass) */
  reverseKv?: number;
  /** Physical pipe geometry when kind === 'pipe' */
  pipeLengthM?: number;
  pipeDiameterMm?: number;
  connId?: string;
}

export interface FluidConnectionBinding {
  conn: CircuitConnection;
  u: string;
  v: string;
  lengthM: number;
  diameterMm: number;
  /** True when the connection is modeled as an explicit resistive Darcy-Weisbach pipe branch */
  isResistivePipe: boolean;
}

export interface HydraulicNetworkTopology {
  mode: SimMode;
  numNets: number;
  allFluidPorts: string[];
  portToNet: Map<string, number>;
  fluidConns: FluidConnectionBinding[];
  isDrainNet: Uint8Array;
  netPortCount: Int32Array;
  /** Physical fluid volume per manifold net (L) derived from pipe & manifold geometry */
  netVolumeL: Float64Array;
  /** Hydraulic/pneumatic compliance per manifold net (L/bar) derived from fluid bulk modulus & volume */
  netCap: Float64Array;
  /** Explicit user/component-specified internal leakage conductance per net (L/min per bar). Strictly 0 by default. */
  netLeakageLpmPerBar: Float64Array;
  tankNetIds: Map<string, number>;
  accumulatorNets: Array<{ compId: string; netId: number; volumeL: number; preChargeBar: number }>;
  branches: FluidBranch[];
  getNet: (compId: string, label: string) => number;
}

export interface FluidSolverContext {
  /** Persisted gauge pressure (bar) per port key (`${compId}::${portLabel}`) across physics steps */
  portPressures: Map<string, number>;
  /** Persisted dynamic poppet opening (0 = seated, 1 = nominal full override) per relief valve ID */
  reliefLift: Map<string, number>;
}

export interface NetworkFlowAccumulators {
  compFlowSum: Map<string, number>;
  connFlowSum: Map<string, number>;
  reliefBypassSum: Map<string, number>;
  motorSignedFlowSum: Map<string, number>;
  pumpDeliveredSum: Map<string, number>;
  netReturnFlowLpm: Float64Array;
  netSuctionFlowLpm: Float64Array;
  netStarved: Uint8Array;
}

const ATM_BAR = 1.013;
const NITROGEN_GAMMA = 1.4;

function nominalAccumulatorCapacitance(volumeL: number, preChargeBar: number): number {
  const v0 = Math.max(0.1, volumeL);
  const p0Abs = Math.max(0.5, preChargeBar) + ATM_BAR;
  const pAbs = p0Abs + 10;
  const ratio = Math.pow(p0Abs / pAbs, 1 / NITROGEN_GAMMA);
  return (v0 / (NITROGEN_GAMMA * pAbs)) * ratio;
}

class UnionFind {
  private parent = new Map<string, string>();

  find(x: string): string {
    if (!this.parent.has(x)) this.parent.set(x, x);
    let root = x;
    while (this.parent.get(root) !== root) {
      root = this.parent.get(root)!;
    }
    let cur = x;
    while (cur !== root) {
      const nxt = this.parent.get(cur)!;
      this.parent.set(cur, root);
      cur = nxt;
    }
    return root;
  }

  union(a: string, b: string) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(ra, rb);
  }
}

export function createFluidSolverContext(): FluidSolverContext {
  return {
    portPressures: new Map<string, number>(),
    reliefLift: new Map<string, number>(),
  };
}

export function createNetworkFlowAccumulators(numNets: number): NetworkFlowAccumulators {
  return {
    compFlowSum: new Map<string, number>(),
    connFlowSum: new Map<string, number>(),
    reliefBypassSum: new Map<string, number>(),
    motorSignedFlowSum: new Map<string, number>(),
    pumpDeliveredSum: new Map<string, number>(),
    netReturnFlowLpm: new Float64Array(numNets),
    netSuctionFlowLpm: new Float64Array(numNets),
    netStarved: new Uint8Array(numNets),
  };
}

/**
 * Resolves calibrated valve Kv (L/min / sqrt(bar)) from component properties:
 * 1. Explicit `kv` property if specified
 * 2. Nominal CETOP/ISO 4411 rating (`rated_flow_lpm` @ `rated_dp_bar`, default 5 bar)
 * 3. Calibrated industrial default (CETOP 3 NG6: 40 L/min @ 5 bar -> Kv = 17.89; Pneumatic ISO 1: 100 L/min @ 5 bar -> Kv = 44.72)
 */
function resolveValveKv(comp: CircuitComponent, mode: SimMode): number {
  const explicitKv = Number(comp.properties.kv);
  if (Number.isFinite(explicitKv) && explicitKv > 0) return explicitKv;

  const ratedQ = Number(comp.properties.rated_flow_lpm);
  const ratedDp = Number(comp.properties.rated_dp_bar);
  if (Number.isFinite(ratedQ) && ratedQ > 0) {
    return valveKvFromNominal(ratedQ, Number.isFinite(ratedDp) && ratedDp > 0 ? ratedDp : 5);
  }

  return mode === 'pneumatic'
    ? valveKvFromNominal(100, 5) // ~44.72 L/min / sqrt(bar)
    : valveKvFromNominal(40, 5); // ~17.89 L/min / sqrt(bar) (CETOP 3 / NG6)
}

/**
 * Estimates physical hose/pipe length in meters from explicit connection metadata or
 * fallback default length from fluid medium properties.
 */
function resolvePipeGeometry(
  conn: CircuitConnection,
  mode: SimMode
): { lengthM: number; diameterMm: number; isResistivePipe: boolean } {
  const fluid = getFluidProperties(mode);
  const hasExplicitLength =
    typeof conn.length_m === 'number' && Number.isFinite(conn.length_m) && conn.length_m > 0;
  const hasExplicitDiam =
    typeof conn.diameter_mm === 'number' && Number.isFinite(conn.diameter_mm) && conn.diameter_mm > 0;

  const lengthM = hasExplicitLength ? conn.length_m! : fluid.defaultPipeLengthM;
  const diameterMm = hasExplicitDiam ? conn.diameter_mm! : fluid.defaultPipeDiameterMm;

  return {
    lengthM,
    diameterMm,
    // Connections with explicit physical hose dimensions get a dedicated Darcy-Weisbach line-resistance branch
    isResistivePipe: hasExplicitLength || hasExplicitDiam,
  };
}

/**
 * Builds the calibrated hydraulic/pneumatic network topology from circuit components and wires:
 * - Merges ideal schematic wires into equipotential manifolds (nets) using Union-Find
 * - Models connections with explicit pipe geometry (`length_m` / `diameter_mm`) as finite Darcy-Weisbach pipe branches
 * - Derives per-manifold physical volume (L) and bulk-modulus compliance (L/bar) from real pipe & chamber dimensions
 * - Registers explicit opt-in component internal leakage (strictly 0 by default — no phantom pressure bleed)
 * - Generates calibrated active fluid branches for valves, checks, reliefs, reducers, throttles, motors, and pipes
 * Pure graph-topology module with zero React dependencies.
 */
export function buildHydraulicTopology(
  components: CircuitComponent[],
  connections: CircuitConnection[],
  compMap: Map<string, CircuitComponent>,
  states: Record<string, ComponentSimState>,
  mode: SimMode
): HydraulicNetworkTopology {
  const uf = new UnionFind();
  const allFluidPorts: string[] = [];
  const fluid = getFluidProperties(mode);

  for (const c of components) {
    if (ELECTRICAL_TYPES.has(c.type) || DIGITAL_TYPES.has(c.type)) continue;
    const def = SYMBOL_MAP[c.type];
    if (!def) continue;
    for (const p of def.ports) {
      const key = `${c.id}::${p.label}`;
      uf.find(key);
      allFluidPorts.push(key);
    }
    // Internal equipotential distribution bus for 4-port pneumatic air manifold
    if (c.type === 'pneu_manifold') {
      const pKey = `${c.id}::P`;
      for (const lbl of ['A1', 'A2', 'A3', 'A4']) {
        uf.union(pKey, `${c.id}::${lbl}`);
      }
    }
  }

  const fluidConns: FluidConnectionBinding[] = [];
  for (const conn of connections) {
    const fc = compMap.get(conn.from_component);
    const tc = compMap.get(conn.to_component);
    if (!fc || !tc) continue;
    if (
      ELECTRICAL_TYPES.has(fc.type) ||
      DIGITAL_TYPES.has(fc.type) ||
      ELECTRICAL_TYPES.has(tc.type) ||
      DIGITAL_TYPES.has(tc.type)
    ) {
      continue;
    }
    const fp = findPortOnComponent(fc, conn.from_port);
    const tp = findPortOnComponent(tc, conn.to_port);
    if (!fp || !tp) continue;
    const u = `${fc.id}::${fp.label}`;
    const v = `${tc.id}::${tp.label}`;
    const geom = resolvePipeGeometry(conn, mode);
    if (!geom.isResistivePipe) {
      uf.union(u, v);
    }
    fluidConns.push({
      conn,
      u,
      v,
      lengthM: geom.lengthM,
      diameterMm: geom.diameterMm,
      isResistivePipe: geom.isResistivePipe,
    });
  }

  const rootToNet = new Map<string, number>();
  const portToNet = new Map<string, number>();
  for (const pk of allFluidPorts) {
    const r = uf.find(pk);
    let nid = rootToNet.get(r);
    if (nid === undefined) {
      nid = rootToNet.size;
      rootToNet.set(r, nid);
    }
    portToNet.set(pk, nid);
  }

  const numNets = rootToNet.size;
  const netPortCount = new Int32Array(numNets);
  for (const nid of portToNet.values()) {
    netPortCount[nid] += 1;
  }

  const getNet = (compId: string, label: string): number => {
    const nid = portToNet.get(`${compId}::${label}`);
    return nid === undefined ? -1 : nid;
  };

  // Compute physical fluid volume per manifold net from attached pipe/hose volumes + base manifold block volume
  const netVolumeL = new Float64Array(numNets);
  const netPipeVolumeL = new Float64Array(numNets);
  netVolumeL.fill(fluid.defaultManifoldVolumeL);

  for (const fc of fluidConns) {
    const pipeVolL = computePipeVolumeL(fc.lengthM, fc.diameterMm);
    const nu = portToNet.get(fc.u);
    const nv = portToNet.get(fc.v);
    if (nu !== undefined && nv !== undefined) {
      if (nu === nv) {
        netVolumeL[nu] += pipeVolL;
        netPipeVolumeL[nu] += pipeVolL;
      } else {
        netVolumeL[nu] += pipeVolL * 0.5;
        netVolumeL[nv] += pipeVolL * 0.5;
        netPipeVolumeL[nu] += pipeVolL * 0.5;
        netPipeVolumeL[nv] += pipeVolL * 0.5;
      }
    }
  }

  const isDrainNet = new Uint8Array(numNets);
  const netCap = new Float64Array(numNets);
  const netLeakageLpmPerBar = new Float64Array(numNets); // Strictly 0 unless explicitly specified on components

  for (let i = 0; i < numNets; i++) {
    netCap[i] = computeManifoldCapacitanceLPerBar(netVolumeL[i], mode, netPipeVolumeL[i]);
  }

  const tankNetIds = new Map<string, number>();
  const accumulatorNets: Array<{ compId: string; netId: number; volumeL: number; preChargeBar: number }> = [];
  for (const c of components) {
    if (DRAIN_TYPES.has(c.type)) {
      const nid = getNet(c.id, 'T');
      if (nid >= 0) {
        isDrainNet[nid] = 1;
        tankNetIds.set(c.id, nid);
      }
    } else if (c.type === 'quick_exhaust') {
      const nidR = getNet(c.id, 'R');
      if (nidR >= 0 && netPortCount[nidR] <= 1) {
        isDrainNet[nidR] = 1;
      }
    } else if (c.type === 'accumulator' || c.type === 'hyd_bladder_accum') {
      const nid = getNet(c.id, 'P');
      if (nid >= 0) {
        const volumeL = Math.max(0.2, Number(c.properties.volume ?? 1.0));
        const preChargeBar = Math.max(1, Number(c.properties.pre_charge ?? c.properties.precharge ?? 80));
        accumulatorNets.push({ compId: c.id, netId: nid, volumeL, preChargeBar });
        netCap[nid] += nominalAccumulatorCapacitance(volumeL, preChargeBar);
      }
    } else if (c.type === 'pneu_air_reservoir') {
      const nidP = getNet(c.id, 'P');
      const nidA = getNet(c.id, 'A');
      const volumeL = Math.max(0.2, Number(c.properties.volume ?? 2.0));
      const resCap = computeManifoldCapacitanceLPerBar(volumeL, 'pneumatic', 0);
      if (nidP >= 0) {
        netVolumeL[nidP] += volumeL * 0.5;
        netCap[nidP] += resCap * 0.5;
      }
      if (nidA >= 0) {
        netVolumeL[nidA] += volumeL * 0.5;
        netCap[nidA] += resCap * 0.5;
      }
    }

    // Explicit opt-in internal leakage model (L/min @ 100 bar) or injected 'leak' diagnostic fault
    const fault = getComponentFaultMode(c);
    const explicitLeak = Number(c.properties.internal_leakage);
    const effectiveLeak =
      fault === 'leak'
        ? Math.max(Number.isFinite(explicitLeak) ? explicitLeak : 0, 12)
        : explicitLeak;
    if (Number.isFinite(effectiveLeak) && effectiveLeak > 0) {
      const def = SYMBOL_MAP[c.type];
      if (def) {
        const leakPerBar = effectiveLeak / 100;
        const portsToBleed = fault === 'leak' ? def.ports : def.ports.slice(0, 1);
        for (const pt of portsToBleed) {
          const nid = getNet(c.id, pt.label);
          if (nid >= 0 && !isDrainNet[nid]) {
            netLeakageLpmPerBar[nid] += leakPerBar;
          }
        }
      }
    }
  }

  const branches: FluidBranch[] = [];

  // Add explicit Darcy-Weisbach pipe resistance branches for connections with physical hose geometry
  for (const fc of fluidConns) {
    if (!fc.isResistivePipe) continue;
    const netU = portToNet.get(fc.u);
    const netV = portToNet.get(fc.v);
    if (netU === undefined || netV === undefined || netU === netV) continue;
    branches.push({
      compId: fc.conn.id,
      compType: 'pipe',
      connId: fc.conn.id,
      netU,
      netV,
      kind: 'pipe',
      kv: 100,
      bidirectional: true,
      pipeLengthM: fc.lengthM,
      pipeDiameterMm: fc.diameterMm,
    });
  }

  const addOrifice = (
    compId: string,
    compType: string,
    uLbl: string,
    vLbl: string,
    kv: number,
    bidirectional = true,
    reverseKv?: number
  ) => {
    const netU = getNet(compId, uLbl);
    const netV = getNet(compId, vLbl);
    if (netU < 0 || netV < 0 || netU === netV) return;
    branches.push({ compId, compType, netU, netV, kind: 'orifice', kv, bidirectional, reverseKv });
  };

  for (const c of components) {
    if (ELECTRICAL_TYPES.has(c.type) || DIGITAL_TYPES.has(c.type)) continue;
    if (getComponentFaultMode(c) === 'blocked') continue;
    const st = states[c.id];
    const vpos = st?.valvePos ?? Number(c.properties.valve_pos ?? (c.properties.actuated ? 1 : 0));
    const valveKv = resolveValveKv(c, mode);

    if (c.type === 'valve_2_2') {
      if (vpos === 1) addOrifice(c.id, c.type, 'P', 'A', valveKv * 2.5);
    } else if (
      c.type === 'valve_3_2' ||
      c.type === 'valve_3_2_unloaded' ||
      c.type === 'pneu_roller_valve_3_2' ||
      c.type === 'time_delay_valve_nc' ||
      c.type === 'time_delay_valve_off_nc' ||
      c.type === 'pneu_preset_counter' ||
      c.type === 'hyd_counter' ||
      c.type === 'pneu_pulse_generator' ||
      c.type === 'pneu_sequence_valve'
    ) {
      if (vpos === 1) {
        addOrifice(c.id, c.type, 'P', 'A', valveKv);
      } else {
        addOrifice(c.id, c.type, 'A', 'T', valveKv);
      }
    } else if (c.type === 'pneu_timer' || c.type === 'hyd_timer') {
      const isNo = Boolean(c.properties.normally_open);
      const openSupply = isNo ? vpos !== 1 : vpos === 1;
      if (openSupply) {
        addOrifice(c.id, c.type, 'P', 'A', valveKv);
      } else {
        addOrifice(c.id, c.type, 'A', 'T', valveKv);
      }
    } else if (c.type === 'time_delay_valve_no') {
      if (vpos === 1) {
        addOrifice(c.id, c.type, 'A', 'T', valveKv);
      } else {
        addOrifice(c.id, c.type, 'P', 'A', valveKv);
      }
    } else if (c.type === 'valve_4_2') {
      if (vpos === 1) {
        addOrifice(c.id, c.type, 'P', 'A', valveKv);
        addOrifice(c.id, c.type, 'B', 'T', valveKv);
      } else {
        addOrifice(c.id, c.type, 'P', 'B', valveKv);
        addOrifice(c.id, c.type, 'A', 'T', valveKv);
      }
    } else if (c.type === 'valve_4_3' || c.type === 'hyd_proportional_valve') {
      const propGain =
        c.type === 'hyd_proportional_valve'
          ? Math.max(0.1, Math.min(1, Math.abs(Number(c.properties.opening ?? 100)) / 100))
          : 1;
      const effKv = valveKv * propGain;
      if (vpos === 1) {
        addOrifice(c.id, c.type, 'P', 'A', effKv);
        addOrifice(c.id, c.type, 'B', 'T', effKv);
      } else if (vpos === -1) {
        addOrifice(c.id, c.type, 'P', 'B', effKv);
        addOrifice(c.id, c.type, 'A', 'T', effKv);
      } else {
        const center = String(c.properties.center_type ?? 'closed').toLowerCase();
        if (center === 'open') {
          addOrifice(c.id, c.type, 'P', 'T', effKv);
          addOrifice(c.id, c.type, 'A', 'T', effKv);
          addOrifice(c.id, c.type, 'B', 'T', effKv);
        } else if (center === 'tandem') {
          addOrifice(c.id, c.type, 'P', 'T', effKv);
        } else if (center === 'float') {
          addOrifice(c.id, c.type, 'A', 'T', effKv);
          addOrifice(c.id, c.type, 'B', 'T', effKv);
        }
      }
    } else if (
      c.type === 'valve_5_2' ||
      c.type === 'valve_5_2_bistable' ||
      c.type === 'pneu_5_2_air_pilot'
    ) {
      if (vpos === 1) {
        addOrifice(c.id, c.type, 'P', 'A', valveKv);
        addOrifice(c.id, c.type, 'B', 'S', valveKv);
      } else {
        addOrifice(c.id, c.type, 'P', 'B', valveKv);
        addOrifice(c.id, c.type, 'A', 'R', valveKv);
      }
    } else if (c.type === 'valve_5_3') {
      if (vpos === 1) {
        addOrifice(c.id, c.type, 'P', 'A', valveKv);
        addOrifice(c.id, c.type, 'B', 'S', valveKv);
      } else if (vpos === -1) {
        addOrifice(c.id, c.type, 'P', 'B', valveKv);
        addOrifice(c.id, c.type, 'A', 'R', valveKv);
      } else {
        const center = String(c.properties.center_type ?? 'closed').toLowerCase();
        if (center === 'float' || center === 'open') {
          addOrifice(c.id, c.type, 'A', 'R', valveKv);
          addOrifice(c.id, c.type, 'B', 'S', valveKv);
        }
      }
    } else if (c.type === 'check_valve' || c.type === 'pilot_check_valve') {
      const netU = getNet(c.id, 'A');
      const netV = getNet(c.id, 'B');
      if (netU >= 0 && netV >= 0 && netU !== netV) {
        branches.push({
          compId: c.id,
          compType: c.type,
          netU,
          netV,
          kind: 'check',
          kv: valveKv * 0.9,
          setBar: Number(c.properties.cracking_pressure ?? 0.5),
          bidirectional: c.type === 'pilot_check_valve',
        });
      }
    } else if (c.type === 'relief_valve') {
      const netU = getNet(c.id, 'P');
      const netV = getNet(c.id, 'T');
      if (netU >= 0 && netV >= 0 && netU !== netV) {
        const setBar = Math.max(1, Number(c.properties.set_pressure ?? 120));
        const overrideProp = Number(c.properties.override_band);
        const hysteresisProp = Number(c.properties.hysteresis);
        const responseProp = Number(c.properties.response_ms);
        branches.push({
          compId: c.id,
          compType: c.type,
          netU,
          netV,
          kind: 'relief',
          kv: valveKv * 1.4,
          setBar,
          flowMax: Math.max(5, Number(c.properties.flow_max ?? 50)),
          overrideBand: Number.isFinite(overrideProp) && overrideProp > 0 ? overrideProp : undefined,
          hysteresisBar:
            Number.isFinite(hysteresisProp) && hysteresisProp >= 0 ? hysteresisProp : undefined,
          responseMs: Number.isFinite(responseProp) && responseProp > 0 ? responseProp : undefined,
        });
      }
    } else if (
      c.type === 'pressure_reducer' ||
      c.type === 'air_service_unit' ||
      c.type === 'pneu_pressure_regulator'
    ) {
      const netU = getNet(c.id, 'P');
      const netV = getNet(c.id, 'A');
      const setBar = Math.max(
        0.5,
        Number(
          c.properties.set_pressure ??
            (c.type === 'air_service_unit' ? 6 : c.type === 'pneu_pressure_regulator' ? 4 : 80)
        )
      );
      if (netU >= 0 && netV >= 0 && netU !== netV) {
        branches.push({
          compId: c.id,
          compType: c.type,
          netU,
          netV,
          kind: 'reducer',
          kv: valveKv,
          setBar,
          flowMax: Math.max(5, Number(c.properties.flow_max ?? 60)),
        });
      }
      if (c.type === 'pneu_pressure_regulator') {
        const netT = getNet(c.id, 'T');
        if (netV >= 0 && netT >= 0 && netV !== netT) {
          branches.push({
            compId: c.id,
            compType: c.type,
            netU: netV,
            netV: netT,
            kind: 'relief',
            kv: valveKv * 0.9,
            setBar: setBar + 0.25,
            flowMax: Math.max(5, Number(c.properties.flow_max ?? 40)),
          });
        }
      }
    } else if (c.type === 'pneu_air_reservoir') {
      addOrifice(c.id, c.type, 'P', 'A', valveKv * 2.2, true);
    } else if (c.type === 'sequence_valve') {
      const netU = getNet(c.id, 'P');
      const netV = getNet(c.id, 'A');
      if (netU >= 0 && netV >= 0 && netU !== netV) {
        branches.push({
          compId: c.id,
          compType: c.type,
          netU,
          netV,
          kind: 'sequence',
          kv: valveKv,
          setBar: Math.max(0.5, Number(c.properties.set_pressure ?? 60)),
          flowMax: Math.max(2, Number(c.properties.flow_max ?? 40)),
        });
      }
    } else if (c.type === 'throttle') {
      const opening = Math.max(0.05, Math.min(1, Number(c.properties.opening ?? 50) / 100));
      const flowMax = Math.max(2, Number(c.properties.flow_max ?? 30));
      const ratedDp = Number(c.properties.rated_dp_bar) || 20.25; // Matches 30 L/min @ 100% open -> Kv = 6.67
      const thrKv = Math.max(0.2, opening * valveKvFromNominal(flowMax, ratedDp));
      addOrifice(c.id, c.type, 'A', 'B', thrKv, true);
    } else if (c.type === 'one_way_flow_control') {
      const opening = Math.max(0.05, Math.min(1, Number(c.properties.opening ?? 50) / 100));
      const flowMax = Math.max(2, Number(c.properties.flow_max ?? 30));
      const ratedDp = Number(c.properties.rated_dp_bar) || 20.25;
      const thrKv = Math.max(0.2, opening * valveKvFromNominal(flowMax, ratedDp));
      addOrifice(c.id, c.type, 'A', 'B', thrKv, true, valveKv);
    } else if (
      c.type === 'filter' ||
      c.type === 'cooler' ||
      c.type === 'heat_exchanger' ||
      c.type === 'heater' ||
      c.type === 'flow_meter'
    ) {
      addOrifice(c.id, c.type, 'A', 'B', valveKv * 1.4, true);
    } else if (c.type === 'hyd_counterbalance_valve') {
      const netP = getNet(c.id, 'P');
      const netA = getNet(c.id, 'A');
      if (netP >= 0 && netA >= 0 && netP !== netA) {
        branches.push({
          compId: c.id,
          compType: c.type,
          netU: netP,
          netV: netA,
          kind: 'sequence',
          kv: valveKv,
          setBar: Math.max(0.5, Number(c.properties.set_pressure ?? 80)),
          flowMax: Math.max(2, Number(c.properties.flow_max ?? 40)),
        });
        branches.push({
          compId: c.id,
          compType: c.type,
          netU: netA,
          netV: netP,
          kind: 'check',
          kv: valveKv * 0.9,
          setBar: 0.5,
          bidirectional: false,
        });
      }
    } else if (c.type === 'vacuum_generator') {
      addOrifice(c.id, c.type, 'P', 'T', valveKv * 0.8, false);
      addOrifice(c.id, c.type, 'A', 'T', valveKv * 0.6, true);
    } else if (c.type === 'quick_exhaust') {
      const netP = getNet(c.id, 'P');
      const netA = getNet(c.id, 'A');
      const netR = getNet(c.id, 'R');
      if (netP >= 0 && netA >= 0 && netP !== netA) {
        branches.push({
          compId: c.id,
          compType: c.type,
          netU: netP,
          netV: netA,
          netR,
          kind: 'quick_exhaust',
          kv: valveKv,
          bidirectional: false,
        });
      }
    } else if (MOTOR_TYPES.has(c.type)) {
      const isBi = c.type === 'motor_bi' || c.type === 'pneu_rotary_actuator';
      const uLbl = isBi ? 'A' : 'P';
      const vLbl = isBi ? 'B' : 'T';
      const netU = getNet(c.id, uLbl);
      const netV = getNet(c.id, vLbl);
      if (netU >= 0 && netV >= 0 && netU !== netV) {
        const disp = Math.max(5, Number(c.properties.displacement ?? 25));
        const motorKv = Math.max(2.0, (disp / 25) * (mode === 'pneumatic' ? 12 : 4.2));
        branches.push({
          compId: c.id,
          compType: c.type,
          netU,
          netV,
          kind: 'motor',
          kv: motorKv,
          bidirectional: isBi,
        });
      }
    }
  }

  return {
    mode,
    numNets,
    allFluidPorts,
    portToNet,
    fluidConns,
    isDrainNet,
    netPortCount,
    netVolumeL,
    netCap,
    netLeakageLpmPerBar,
    tankNetIds,
    accumulatorNets,
    branches,
    getNet,
  };
}
