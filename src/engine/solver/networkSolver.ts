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

export interface FluidBranch {
  compId: string;
  compType: string;
  netU: number;
  netV: number;
  kind: 'orifice' | 'check' | 'relief' | 'reducer' | 'motor';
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
}

export interface FluidConnectionBinding {
  conn: CircuitConnection;
  u: string;
  v: string;
}

export interface HydraulicNetworkTopology {
  numNets: number;
  allFluidPorts: string[];
  portToNet: Map<string, number>;
  fluidConns: FluidConnectionBinding[];
  isDrainNet: Uint8Array;
  netPortCount: Int32Array;
  netCap: Float64Array;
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
    reliefBypassSum: new Map<string, number>(),
    motorSignedFlowSum: new Map<string, number>(),
    pumpDeliveredSum: new Map<string, number>(),
    netReturnFlowLpm: new Float64Array(numNets),
    netSuctionFlowLpm: new Float64Array(numNets),
    netStarved: new Uint8Array(numNets),
  };
}

/**
 * Builds the hydraulic/pneumatic network topology from circuit components and wires:
 * - Merges wire-connected ports into equipotential manifolds (nets) using Union-Find
 * - Identifies atmospheric drain nets (tanks, silencers) and per-manifold capacitance
 * - Generates active fluid branches for valves, checks, reliefs, reducers, throttles, and motors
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

  for (const c of components) {
    if (ELECTRICAL_TYPES.has(c.type) || DIGITAL_TYPES.has(c.type)) continue;
    const def = SYMBOL_MAP[c.type];
    if (!def) continue;
    for (const p of def.ports) {
      const key = `${c.id}::${p.label}`;
      uf.find(key);
      allFluidPorts.push(key);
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
    uf.union(u, v);
    fluidConns.push({ conn, u, v });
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

  const isDrainNet = new Uint8Array(numNets);
  const netCap = new Float64Array(numNets);
  const baseCap = mode === 'pneumatic' ? 0.035 : 0.0018;
  netCap.fill(baseCap);

  const tankNetIds = new Map<string, number>();
  const accumulatorNets: Array<{ compId: string; netId: number; volumeL: number; preChargeBar: number }> = [];
  for (const c of components) {
    if (DRAIN_TYPES.has(c.type)) {
      const nid = getNet(c.id, 'T');
      if (nid >= 0) {
        isDrainNet[nid] = 1;
        tankNetIds.set(c.id, nid);
      }
    } else if (c.type === 'accumulator') {
      const nid = getNet(c.id, 'P');
      if (nid >= 0) {
        const volumeL = Math.max(0.2, Number(c.properties.volume ?? 1.0));
        const preChargeBar = Math.max(1, Number(c.properties.pre_charge ?? 80));
        accumulatorNets.push({ compId: c.id, netId: nid, volumeL, preChargeBar });
        netCap[nid] += nominalAccumulatorCapacitance(volumeL, preChargeBar);
      }
    }
  }

  const branches: FluidBranch[] = [];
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

  const valveKv = mode === 'pneumatic' ? 45 : 18;

  for (const c of components) {
    if (ELECTRICAL_TYPES.has(c.type) || DIGITAL_TYPES.has(c.type)) continue;
    const st = states[c.id];
    const vpos = st?.valvePos ?? Number(c.properties.valve_pos ?? (c.properties.actuated ? 1 : 0));

    if (c.type === 'valve_2_2') {
      if (vpos === 1) addOrifice(c.id, c.type, 'P', 'A', valveKv * 2.5);
    } else if (c.type === 'valve_3_2' || c.type === 'valve_3_2_unloaded') {
      if (vpos === 1) {
        addOrifice(c.id, c.type, 'P', 'A', valveKv);
      } else {
        addOrifice(c.id, c.type, 'A', 'T', valveKv);
      }
    } else if (c.type === 'valve_4_2') {
      if (vpos === 1) {
        addOrifice(c.id, c.type, 'P', 'A', valveKv);
        addOrifice(c.id, c.type, 'B', 'T', valveKv);
      } else {
        addOrifice(c.id, c.type, 'P', 'B', valveKv);
        addOrifice(c.id, c.type, 'A', 'T', valveKv);
      }
    } else if (c.type === 'valve_4_3') {
      if (vpos === 1) {
        addOrifice(c.id, c.type, 'P', 'A', valveKv);
        addOrifice(c.id, c.type, 'B', 'T', valveKv);
      } else if (vpos === -1) {
        addOrifice(c.id, c.type, 'P', 'B', valveKv);
        addOrifice(c.id, c.type, 'A', 'T', valveKv);
      } else {
        const center = String(c.properties.center_type ?? 'closed').toLowerCase();
        if (center === 'open') {
          addOrifice(c.id, c.type, 'P', 'T', valveKv);
          addOrifice(c.id, c.type, 'A', 'T', valveKv);
          addOrifice(c.id, c.type, 'B', 'T', valveKv);
        } else if (center === 'tandem') {
          addOrifice(c.id, c.type, 'P', 'T', valveKv);
        } else if (center === 'float') {
          addOrifice(c.id, c.type, 'A', 'T', valveKv);
          addOrifice(c.id, c.type, 'B', 'T', valveKv);
        }
      }
    } else if (c.type === 'valve_5_2') {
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
    } else if (c.type === 'pressure_reducer' || c.type === 'air_service_unit') {
      const netU = getNet(c.id, 'P');
      const netV = getNet(c.id, 'A');
      if (netU >= 0 && netV >= 0 && netU !== netV) {
        branches.push({
          compId: c.id,
          compType: c.type,
          netU,
          netV,
          kind: 'reducer',
          kv: valveKv,
          setBar: Math.max(0.5, Number(c.properties.set_pressure ?? (c.type === 'air_service_unit' ? 6 : 80))),
          flowMax: Math.max(5, Number(c.properties.flow_max ?? 60)),
        });
      }
    } else if (c.type === 'throttle') {
      const opening = Math.max(0.05, Math.min(1, Number(c.properties.opening ?? 50) / 100));
      const flowMax = Math.max(2, Number(c.properties.flow_max ?? 30));
      const thrKv = Math.max(0.2, opening * (flowMax / 4.5));
      addOrifice(c.id, c.type, 'A', 'B', thrKv, true);
    } else if (c.type === 'one_way_flow_control') {
      const opening = Math.max(0.05, Math.min(1, Number(c.properties.opening ?? 50) / 100));
      const flowMax = Math.max(2, Number(c.properties.flow_max ?? 30));
      const thrKv = Math.max(0.2, opening * (flowMax / 4.5));
      addOrifice(c.id, c.type, 'A', 'B', thrKv, true, valveKv);
    } else if (
      c.type === 'filter' ||
      c.type === 'cooler' ||
      c.type === 'heater' ||
      c.type === 'flow_meter'
    ) {
      addOrifice(c.id, c.type, 'A', 'B', valveKv * 1.4, true);
    } else if (c.type === 'quick_exhaust') {
      addOrifice(c.id, c.type, 'P', 'A', valveKv, false);
      addOrifice(c.id, c.type, 'A', 'R', valveKv * 1.5, false);
    } else if (MOTOR_TYPES.has(c.type)) {
      const uLbl = c.type === 'motor_bi' ? 'A' : 'P';
      const vLbl = c.type === 'motor_bi' ? 'B' : 'T';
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
          bidirectional: c.type === 'motor_bi',
        });
      }
    }
  }

  return {
    numNets,
    allFluidPorts,
    portToNet,
    fluidConns,
    isDrainNet,
    netPortCount,
    netCap,
    tankNetIds,
    accumulatorNets,
    branches,
    getNet,
  };
}
