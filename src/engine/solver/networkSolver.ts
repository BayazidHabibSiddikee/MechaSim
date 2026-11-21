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
  PRESSURE_SOURCE_TYPES,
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
  netCap: Float64Array;
  tankNetIds: Map<string, number>;
  branches: FluidBranch[];
  getNet: (compId: string, label: string) => number;
}

export interface FluidSolverContext {
  /** Persisted gauge pressure (bar) per port key (`${compId}::${portLabel}`) across physics steps */
  portPressures: Map<string, number>;
}

export interface NetworkFlowAccumulators {
  compFlowSum: Map<string, number>;
  reliefBypassSum: Map<string, number>;
  motorSignedFlowSum: Map<string, number>;
  pumpDeliveredSum: Map<string, number>;
  netReturnFlowLpm: Float64Array;
  netSuctionFlowLpm: Float64Array;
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
  };
}

/**
 * Smooth turbulent/laminar orifice equation:
 *   Q = Kv * sign(dP) * sqrt(|dP|) (linearized for |dP| < 0.25 bar to avoid derivative singularity at 0)
 * Returns volumetric flow rate in L/min.
 */
export function orificeFlowLpm(dpBar: number, kv: number): number {
  const absDp = Math.abs(dpBar);
  if (absDp < 1e-6 || kv <= 0) return 0;
  const dpLin = 0.25;
  const q = absDp < dpLin ? kv * (absDp / Math.sqrt(dpLin)) : kv * Math.sqrt(absDp);
  return Math.sign(dpBar) * q;
}

/**
 * Builds the hydraulic/pneumatic network topology from circuit components and wires:
 * - Merges wire-connected ports into equipotential manifolds (nets) using Union-Find
 * - Identifies atmospheric drain nets (tanks, silencers) and per-manifold capacitance
 * - Generates active fluid branches for valves, checks, reliefs, reducers, throttles, and motors
 * Pure function with zero React dependencies.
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
  const getNet = (compId: string, label: string): number => {
    const nid = portToNet.get(`${compId}::${label}`);
    return nid === undefined ? -1 : nid;
  };

  const isDrainNet = new Uint8Array(numNets);
  const netCap = new Float64Array(numNets);
  const baseCap = mode === 'pneumatic' ? 0.035 : 0.0018;
  netCap.fill(baseCap);

  const tankNetIds = new Map<string, number>();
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
        const vol = Math.max(0.2, Number(c.properties.volume ?? 1.0));
        netCap[nid] += vol * 0.02;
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
      if (vpos === 1) addOrifice(c.id, c.type, 'P', 'A', valveKv);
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
        if (center === 'open') {
          addOrifice(c.id, c.type, 'P', 'R', valveKv);
          addOrifice(c.id, c.type, 'A', 'R', valveKv);
          addOrifice(c.id, c.type, 'B', 'S', valveKv);
        } else if (center === 'tandem') {
          addOrifice(c.id, c.type, 'P', 'R', valveKv);
        } else if (center === 'float') {
          addOrifice(c.id, c.type, 'A', 'R', valveKv);
          addOrifice(c.id, c.type, 'B', 'S', valveKv);
        }
      }
    } else if (c.type === 'check_valve' || c.type === 'pilot_check_valve') {
      const netU = getNet(c.id, 'A');
      const netV = getNet(c.id, 'B');
      const crack = Math.max(0.05, Number(c.properties.cracking_pressure ?? 0.5));
      if (netU >= 0 && netV >= 0 && netU !== netV) {
        branches.push({
          compId: c.id,
          compType: c.type,
          netU,
          netV,
          kind: 'check',
          kv: valveKv,
          setBar: crack,
        });
      }
    } else if (c.type === 'relief_valve') {
      const netU = getNet(c.id, 'P');
      const netV = getNet(c.id, 'T');
      const setP = Math.max(1, Number(c.properties.set_pressure ?? 120));
      const flowMax = Math.max(5, Number(c.properties.flow_max ?? 50));
      if (netU >= 0 && netV >= 0 && netU !== netV) {
        branches.push({
          compId: c.id,
          compType: c.type,
          netU,
          netV,
          kind: 'relief',
          kv: valveKv,
          setBar: setP,
          flowMax,
        });
      }
    } else if (c.type === 'pressure_reducer' || c.type === 'air_service_unit') {
      const netU = getNet(c.id, 'P');
      const netV = getNet(c.id, 'A');
      const setP = Math.max(
        0.5,
        Number(c.properties.set_pressure ?? (c.type === 'air_service_unit' ? 6 : 80))
      );
      const flowMax = Math.max(5, Number(c.properties.flow_max ?? 40));
      if (netU >= 0 && netV >= 0 && netU !== netV) {
        branches.push({
          compId: c.id,
          compType: c.type,
          netU,
          netV,
          kind: 'reducer',
          kv: valveKv,
          setBar: setP,
          flowMax,
        });
      }
    } else if (c.type === 'throttle' || c.type === 'one_way_flow_control') {
      const opening = Math.max(0.05, Math.min(1, Number(c.properties.opening ?? 50) / 100));
      const fmax = Math.max(2, Number(c.properties.flow_max ?? 30));
      const kvThrottled = Math.max(
        0.35,
        (fmax / 4.5) * opening * opening * (mode === 'pneumatic' ? 3 : 1)
      );
      addOrifice(
        c.id,
        c.type,
        'A',
        'B',
        kvThrottled,
        true,
        c.type === 'one_way_flow_control' ? valveKv : kvThrottled
      );
    } else if (c.type === 'filter' || c.type === 'heat_exchanger' || c.type === 'flow_meter') {
      addOrifice(c.id, c.type, 'A', 'B', valveKv * 1.4);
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
    netCap,
    tankNetIds,
    branches,
    getNet,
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
 * Evaluates a single hydraulic/pneumatic network pressure-flow propagation substep:
 * - Source volumetric delivery (pumps, compressors, air supplies)
 * - Branch conductance flow (orifices, check/pilot-check, proportional relief, reducers, motors)
 * - Pneumatic logic valves (shuttle OR, two-pressure AND)
 * Returns the per-manifold net volumetric inflow array `netQ` (L/min) for coupling with actuators.
 */
export function propagateNetworkSubstep(
  topology: HydraulicNetworkTopology,
  components: CircuitComponent[],
  compMap: Map<string, CircuitComponent>,
  netP: Float64Array,
  accumulators: NetworkFlowAccumulators,
  h: number
): Float64Array {
  const { numNets, isDrainNet, netCap, branches, getNet } = topology;
  const netQ = new Float64Array(numNets);

  // 1. Pressure Sources (Pumps, Compressors, Air Supply)
  for (const c of components) {
    if (!PRESSURE_SOURCE_TYPES.has(c.type)) continue;
    const running = c.properties.running !== false;
    const netPOut = getNet(c.id, 'P');
    if (!running || netPOut < 0) continue;

    const isPneu = c.type === 'compressor' || c.type === 'air_supply';
    const defaultP = isPneu ? 6 : 150;
    const pMax = Math.max(0.5, Number(c.properties.pressure ?? c.properties.pressure_max ?? defaultP));
    let qRated = Math.max(1, Number(c.properties.flow_rate ?? (isPneu ? 500 : 30)));

    if (isPneu) {
      qRated = qRated / (1 + Math.max(0, netP[netPOut]) / 1.013);
    }

    const pCur = netP[netPOut];
    const band = Math.max(0.8, pMax * 0.04);
    let qDeliver = 0;
    if (pCur < pMax - band) {
      const slip = 0.03 * (pCur / pMax);
      qDeliver = qRated * (1 - slip);
    } else if (pCur < pMax + band * 0.25) {
      const frac = Math.max(0, (pMax - pCur) / band);
      qDeliver = qRated * Math.min(1, frac);
    }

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
    }
  }

  // 2. Branch Flow Propagation (Valves, Check, Relief, Reducers, Throttles, Motors)
  for (const br of branches) {
    const pu = netP[br.netU];
    const pv = netP[br.netV];
    const dp = pu - pv;
    let qLpm = 0;

    if (br.kind === 'orifice') {
      if (dp >= 0) {
        qLpm = orificeFlowLpm(dp, br.kv);
      } else if (br.bidirectional) {
        qLpm = orificeFlowLpm(dp, br.reverseKv ?? br.kv);
      }
    } else if (br.kind === 'check') {
      const crack = br.setBar ?? 0.5;
      if (dp > crack) {
        qLpm = orificeFlowLpm(dp - crack, br.kv);
      } else if (br.compType === 'pilot_check_valve' && dp < 0) {
        const comp = compMap.get(br.compId);
        const pilotNet = getNet(br.compId, 'X');
        const pPilot = pilotNet >= 0 ? netP[pilotNet] : 0;
        const reqPilot = Number(comp?.properties.pilot_pressure ?? 20);
        if (pPilot >= reqPilot) {
          qLpm = orificeFlowLpm(dp, br.kv);
        }
      }
    } else if (br.kind === 'relief') {
      const setP = br.setBar ?? 120;
      const flowMax = br.flowMax ?? 50;
      const overrideBand = Math.max(2.0, setP * 0.04);
      if (pu > setP && dp > 0) {
        const opening = Math.min(2.5, (pu - setP) / overrideBand);
        qLpm = flowMax * opening * Math.sqrt(dp / Math.max(1, setP));
      }
    } else if (br.kind === 'reducer') {
      const setP = br.setBar ?? 80;
      const flowMax = br.flowMax ?? 40;
      if (pu > pv && pv < setP) {
        const headroom = Math.min(1, (setP - pv) / Math.max(1, setP * 0.08));
        qLpm = Math.min(flowMax, orificeFlowLpm(dp, br.kv) * headroom);
      }
    } else if (br.kind === 'motor') {
      if (dp > 0.1) {
        qLpm = orificeFlowLpm(dp, br.kv);
      } else if (dp < -0.1 && br.bidirectional) {
        qLpm = orificeFlowLpm(dp, br.kv);
      }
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

    netQ[br.netU] -= qLpm;
    netQ[br.netV] += qLpm;

    if (qLpm > 0 && isDrainNet[br.netV]) {
      accumulators.netReturnFlowLpm[br.netV] += qLpm;
    } else if (qLpm < 0 && isDrainNet[br.netU]) {
      accumulators.netReturnFlowLpm[br.netU] += -qLpm;
    }

    accumulators.compFlowSum.set(
      br.compId,
      (accumulators.compFlowSum.get(br.compId) ?? 0) + Math.abs(qLpm)
    );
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
 * Integrates manifold pressures over substep `h` using compressible nodal capacitance:
 *   dP_i = ((Q_net_i - Q_leak_i) / 60) * h / C_i
 */
export function integrateNetPressures(
  topology: HydraulicNetworkTopology,
  netP: Float64Array,
  netQ: Float64Array,
  h: number
) {
  const { numNets, isDrainNet, netCap } = topology;
  for (let i = 0; i < numNets; i++) {
    if (isDrainNet[i]) {
      netP[i] = 0;
      continue;
    }
    const leakLpm = netP[i] * 0.002;
    const dP = (((netQ[i] - leakLpm) / 60) * h) / netCap[i];
    netP[i] = Math.max(0, Math.min(500, netP[i] + dP));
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
