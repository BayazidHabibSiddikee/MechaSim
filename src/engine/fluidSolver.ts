import {
  CircuitComponent,
  CircuitConnection,
  ComponentSimState,
  SimMode,
  SimulationSnapshot,
} from '../types/circuit';
import {
  CYLINDER_TYPES,
  DIGITAL_TYPES,
  DIRECTIONAL_VALVE_TYPES,
  DRAIN_TYPES,
  ELECTRICAL_TYPES,
  GAUGE_TYPES,
  MOTOR_TYPES,
  PRESSURE_SOURCE_TYPES,
  SYMBOL_MAP,
  findPortOnComponent,
} from '../symbols/catalog';
import { computeMotorMechanics, stepCylinderDynamics } from './mechanicalSolver';

const SUBSTEPS = 20;

interface FluidBranch {
  compId: string;
  compType: string;
  netU: number;
  netV: number;
  kind: 'orifice' | 'check' | 'relief' | 'reducer' | 'motor';
  /** Flow coefficient Kv in L/min / sqrt(bar) */
  kv: number;
  /** Optional cracking pressure (bar) for check valves or set pressure for relief/reducer */
  setBar?: number;
  /** Max flow rate (L/min) */
  flowMax?: number;
  /** Allow reverse flow (V -> U) */
  bidirectional?: boolean;
  /** Reverse flow Kv if asymmetric (e.g. one-way flow control) */
  reverseKv?: number;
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

/**
 * Smooth turbulent/laminar orifice equation:
 *   Q = Kv * sign(dP) * sqrt(|dP|)  (linearized cleanly for |dP| < 0.25 bar to avoid infinite slope at 0)
 * Returns flow in L/min.
 */
function orificeFlowLpm(dpBar: number, kv: number): number {
  const absDp = Math.abs(dpBar);
  if (absDp < 1e-6 || kv <= 0) return 0;
  const dpLin = 0.25;
  const q = absDp < dpLin ? kv * (absDp / Math.sqrt(dpLin)) : kv * Math.sqrt(absDp);
  return Math.sign(dpBar) * q;
}

export interface FluidSolverContext {
  /** Persisted gauge pressure (bar) per port key (`${compId}::${portLabel}`) across steps */
  portPressures: Map<string, number>;
}

export function createFluidSolverContext(): FluidSolverContext {
  return {
    portPressures: new Map<string, number>(),
  };
}

/**
 * Lumped-parameter hydraulic & pneumatic network solver coupled with mechanical actuators.
 * Features:
 * - Volumetric flow conservation across hydraulic manifolds (Union-Find nets)
 * - Sub-stepped compressible manifold integration (dP/dt = sum(Q) / C) with unconditional stability clamp
 * - Proportional relief valve cracking, override slope, and real bypass flow returning to tank
 * - Check & pilot-check valves with strict reverse blocking
 * - Orifice/throttle & one-way flow control resistance
 * - Configurable 4/3 & 5/3 directional valve centers (closed, open, tandem, float)
 * - Coupled Newton's 2nd law cylinder motion & hydraulic/air motor displacement-flow-torque physics
 * - Reservoir volume & fill-level balance tracking
 */
export function solveFluidAndMechanical(
  ctx: FluidSolverContext,
  components: CircuitComponent[],
  connections: CircuitConnection[],
  compMap: Map<string, CircuitComponent>,
  states: Record<string, ComponentSimState>,
  dt: number,
  mode: SimMode
): SimulationSnapshot['connectionStates'] {
  const uf = new UnionFind();

  // Register every fluid component port in Union-Find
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

  // Merge wire-connected fluid ports into manifolds
  const fluidConns: Array<{ conn: CircuitConnection; u: string; v: string }> = [];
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

  // Assign compact integer net IDs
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

  // Initialize net pressures from persisted port pressures
  const netP = new Float64Array(numNets);
  const netCount = new Int32Array(numNets);
  for (const pk of allFluidPorts) {
    const nid = portToNet.get(pk)!;
    const prev = ctx.portPressures.get(pk);
    if (prev !== undefined) {
      netP[nid] += prev;
      netCount[nid] += 1;
    }
  }
  for (let i = 0; i < numNets; i++) {
    if (netCount[i] > 0) netP[i] /= netCount[i];
  }

  // Identify atmospheric drain nets (tanks, silencers, vented ports) and hydraulic capacitance
  const isDrainNet = new Uint8Array(numNets);
  const netCap = new Float64Array(numNets); // L/bar
  const baseCap = mode === 'pneumatic' ? 0.035 : 0.0018;
  netCap.fill(baseCap);

  const tankNetIds = new Map<string, number>();
  for (const c of components) {
    if (DRAIN_TYPES.has(c.type)) {
      const nid = getNet(c.id, 'T');
      if (nid >= 0) {
        isDrainNet[nid] = 1;
        netP[nid] = 0;
        tankNetIds.set(c.id, nid);
      }
    } else if (c.type === 'accumulator') {
      const nid = getNet(c.id, 'P');
      if (nid >= 0) {
        const vol = Math.max(0.2, Number(c.properties.volume ?? 1.0));
        netCap[nid] += vol * 0.02; // Accumulator dramatically increases manifold compliance
      }
    }
  }

  // Pre-build fluid branches based on current valve spool positions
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

  // Valve standard nominal flow coefficient (gives ~2-4 bar drop at 30 L/min in hydraulic, ~0.2 bar in pneumatic)
  const valveKv = mode === 'pneumatic' ? 45 : 18;

  for (const c of components) {
    if (ELECTRICAL_TYPES.has(c.type) || DIGITAL_TYPES.has(c.type)) continue;
    const st = states[c.id];
    const vpos = st?.valvePos ?? 0;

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
        // Configurable 4/3 center type: closed | open | tandem | float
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
        // 'closed': all ports blocked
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
      const setP = Math.max(0.5, Number(c.properties.set_pressure ?? (c.type === 'air_service_unit' ? 6 : 80)));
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
      // Calibrated so at 100% opening -> high Kv; at 10% opening -> strong restriction
      const kvThrottled = Math.max(0.35, (fmax / 4.5) * opening * opening * (mode === 'pneumatic' ? 3 : 1));
      const kvFree = valveKv;
      addOrifice(
        c.id,
        c.type,
        'A',
        'B',
        kvThrottled,
        true,
        c.type === 'one_way_flow_control' ? kvFree : kvThrottled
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
        // Motor effective flow admittance scaled with displacement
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

  // Track averaged volumetric flow rates (L/min) over the dt step for telemetry & gauges
  const compFlowSum = new Map<string, number>();
  const reliefBypassSum = new Map<string, number>();
  const motorSignedFlowSum = new Map<string, number>();
  const pumpDeliveredSum = new Map<string, number>();
  const netReturnFlowLpm = new Float64Array(numNets);
  const netSuctionFlowLpm = new Float64Array(numNets);

  const h = dt / SUBSTEPS;

  // Sub-stepped coupled fluid + mechanical integration
  for (let sub = 0; sub < SUBSTEPS; sub++) {
    const netQ = new Float64Array(numNets); // Net volumetric inflow in L/min

    // A. Pressure Sources (Pumps, Compressors, Air Supply)
    for (const c of components) {
      if (!PRESSURE_SOURCE_TYPES.has(c.type)) continue;
      const running = c.properties.running !== false;
      const netPOut = getNet(c.id, 'P');
      if (!running || netPOut < 0) continue;

      const isPneu = c.type === 'compressor' || c.type === 'air_supply';
      const defaultP = isPneu ? 6 : 150;
      const pMax = Math.max(0.5, Number(c.properties.pressure ?? c.properties.pressure_max ?? defaultP));
      let qRated = Math.max(1, Number(c.properties.flow_rate ?? (isPneu ? 500 : 30)));
      // Convert pneumatic free-air NL/min into actual compressed volume flow at line pressure
      if (isPneu) {
        qRated = qRated / (1 + Math.max(0, netP[netPOut]) / 1.013);
      }

      const pCur = netP[netPOut];
      // Positive-displacement pump with pressure-compensator / internal slip roll-off near pMax
      const band = Math.max(0.8, pMax * 0.04);
      let qDeliver = 0;
      if (pCur < pMax - band) {
        // Volumetric efficiency slip (~3% at rated pressure)
        const slip = 0.03 * (pCur / pMax);
        qDeliver = qRated * (1 - slip);
      } else if (pCur < pMax + band * 0.25) {
        const frac = Math.max(0, (pMax - pCur) / band);
        qDeliver = qRated * Math.min(1, frac);
      }

      // Clamp to avoid overshooting pMax in one substep on dead-head
      const maxQForPMax = ((Math.max(0, pMax - pCur) * netCap[netPOut]) / h) * 60 * 0.65;
      const qActual = isDrainNet[netPOut] ? qRated : Math.min(qDeliver, Math.max(0, maxQForPMax + qRated * 0.25));

      netQ[netPOut] += qActual;
      pumpDeliveredSum.set(c.id, (pumpDeliveredSum.get(c.id) ?? 0) + qActual);

      const netT = getNet(c.id, 'T');
      if (netT >= 0) {
        netSuctionFlowLpm[netT] += qActual;
      }
    }

    // B. Fluid Branches (Valves, Check Valves, Relief Valves, Reducers, Throttles, Motors)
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
        // Proportional pressure relief valve: cracks at setBar, opens linearly over override band
        const setP = br.setBar ?? 120;
        const flowMax = br.flowMax ?? 50;
        const overrideBand = Math.max(2.0, setP * 0.04);
        if (pu > setP && dp > 0) {
          const opening = Math.min(2.5, (pu - setP) / overrideBand);
          // Bypass flow proportional to valve opening and sqrt(dP / setP)
          qLpm = flowMax * opening * Math.sqrt(dp / Math.max(1, setP));
        }
      } else if (br.kind === 'reducer') {
        // Downstream pressure regulator: regulates netV <= setBar when pu > pv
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

      // Unconditional stability clamp: never transfer more fluid in one substep than 42% of equalization volume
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
        netReturnFlowLpm[br.netV] += qLpm;
      } else if (qLpm < 0 && isDrainNet[br.netU]) {
        netReturnFlowLpm[br.netU] += -qLpm;
      }

      compFlowSum.set(br.compId, (compFlowSum.get(br.compId) ?? 0) + Math.abs(qLpm));
      if (br.kind === 'relief') {
        reliefBypassSum.set(br.compId, (reliefBypassSum.get(br.compId) ?? 0) + Math.max(0, qLpm));
      }
      if (br.kind === 'motor') {
        motorSignedFlowSum.set(br.compId, (motorSignedFlowSum.get(br.compId) ?? 0) + qLpm);
      }
    }

    // C. Pneumatic Logic Valves (Shuttle OR & Two-Pressure AND)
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

    // D. Coupled Mechanical Cylinders (Newton's 2nd law + chamber swept flow)
    for (const c of components) {
      if (!CYLINDER_TYPES.has(c.type)) continue;
      const st = states[c.id];
      if (!st) continue;
      const nA = getNet(c.id, 'A');
      const nB = getNet(c.id, 'B');
      const pA = nA >= 0 ? netP[nA] : 0;
      const pB = nB >= 0 ? netP[nB] : 0;

      const res = stepCylinderDynamics(c, st, pA, pB, h, mode);
      st.position = res.position;
      st.velocity = res.velocity;
      st.forceNetN = res.forceNetN;

      // Swept volume flow enters/exits chamber nets (exact continuity!)
      if (nA >= 0) netQ[nA] -= res.flowALpm;
      if (nB >= 0) netQ[nB] -= res.flowBLpm;

      const cylFlow = Math.max(Math.abs(res.flowALpm), Math.abs(res.flowBLpm));
      compFlowSum.set(c.id, (compFlowSum.get(c.id) ?? 0) + cylFlow);
    }

    // E. Integrate Manifold Pressures: dP = (Q_Lpm / 60) * h / C_net
    for (let i = 0; i < numNets; i++) {
      if (isDrainNet[i]) {
        netP[i] = 0;
        continue;
      }
      // Subtle ambient internal leakage (~0.002 L/min/bar) keeps floating dead nets from holding phantom charge forever
      const leakLpm = netP[i] * 0.002;
      const dP = (((netQ[i] - leakLpm) / 60) * h) / netCap[i];
      netP[i] = Math.max(0, Math.min(500, netP[i] + dP));
    }
  }

  // Persist updated port pressures into solver context and ComponentSimState
  for (const pk of allFluidPorts) {
    const nid = portToNet.get(pk)!;
    ctx.portPressures.set(pk, netP[nid]);
  }

  // Write final averaged fluid & mechanical telemetry to component states
  for (const c of components) {
    if (ELECTRICAL_TYPES.has(c.type) || DIGITAL_TYPES.has(c.type)) continue;
    const st = states[c.id];
    if (!st) continue;

    const def = SYMBOL_MAP[c.type];
    const nextPorts: Record<string, number> = {};
    if (def) {
      for (const p of def.ports) {
        const nid = getNet(c.id, p.label);
        nextPorts[p.label] = nid >= 0 ? Number(netP[nid].toFixed(2)) : 0;
      }
    }
    st.portPressures = nextPorts;
    const avgFlow = (compFlowSum.get(c.id) ?? 0) / SUBSTEPS;

    if (PRESSURE_SOURCE_TYPES.has(c.type)) {
      const pOut = nextPorts.P ?? 0;
      const qOut = (pumpDeliveredSum.get(c.id) ?? 0) / SUBSTEPS;
      st.reading = pOut;
      st.pressureA = pOut;
      st.flowRate = Number(qOut.toFixed(2));
    } else if (CYLINDER_TYPES.has(c.type)) {
      st.pressureA = nextPorts.A ?? 0;
      st.pressureB = nextPorts.B ?? 0;
      st.flowRate = Number(avgFlow.toFixed(2));
    } else if (DIRECTIONAL_VALVE_TYPES.has(c.type)) {
      st.pressureA = Math.max(nextPorts.P ?? 0, nextPorts.A ?? 0, nextPorts.B ?? 0);
      st.pressureB = nextPorts.B ?? 0;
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
      const setP = Number(c.properties.set_pressure ?? 120);
      const qBypass = (reliefBypassSum.get(c.id) ?? 0) / SUBSTEPS;
      st.pressureA = pIn;
      st.reliefFlowLpm = Number(qBypass.toFixed(2));
      st.flowRate = st.reliefFlowLpm;
      st.open = qBypass > 0.1 || pIn >= setP;
    } else if (c.type === 'check_valve' || c.type === 'pilot_check_valve') {
      st.pressureA = nextPorts.A ?? 0;
      st.pressureB = nextPorts.B ?? 0;
      st.open = avgFlow > 0.05;
      st.flowRate = Number(avgFlow.toFixed(2));
    } else if (c.type === 'throttle' || c.type === 'one_way_flow_control') {
      st.pressureA = Math.max(nextPorts.A ?? 0, nextPorts.B ?? 0);
      st.pressureB = nextPorts.B ?? 0;
      st.flowRate = Number(avgFlow.toFixed(2));
    } else if (MOTOR_TYPES.has(c.type)) {
      const pIn = c.type === 'motor_bi' ? nextPorts.A ?? 0 : nextPorts.P ?? 0;
      const pOut = c.type === 'motor_bi' ? nextPorts.B ?? 0 : nextPorts.T ?? 0;
      const signedQ = (motorSignedFlowSum.get(c.id) ?? 0) / SUBSTEPS;
      const res = computeMotorMechanics(c, st.angle ?? 0, pIn - pOut, signedQ, dt);
      st.pressureA = pIn;
      st.pressureB = pOut;
      st.speed = res.speedRpm;
      st.torque = res.torqueNm;
      st.angle = res.angleDeg;
      st.flowRate = res.flowLpm;
    } else if (DRAIN_TYPES.has(c.type)) {
      const nid = tankNetIds.get(c.id);
      const capVol = Math.max(5, Number(c.properties.volume ?? 50));
      const curVol = st.tankVolumeL ?? capVol * 0.78;
      const qRet = nid !== undefined ? netReturnFlowLpm[nid] / SUBSTEPS : 0;
      const qSuc = nid !== undefined ? netSuctionFlowLpm[nid] / SUBSTEPS : 0;
      const nextVol = Math.max(0, Math.min(capVol, curVol + ((qRet - qSuc) / 60) * dt));
      st.tankVolumeL = Number(nextVol.toFixed(3));
      st.level = Number((nextVol / capVol).toFixed(3));
      st.pressureA = 0;
      st.flowRate = Number(qRet.toFixed(2));
    } else {
      const vals = Object.values(nextPorts);
      st.pressureA = vals.length ? Math.max(...vals) : 0;
      st.flowRate = Number(avgFlow.toFixed(2));
    }
  }

  // Build visual connection states
  const connStates: SimulationSnapshot['connectionStates'] = {};
  for (const fc of fluidConns) {
    const nid = portToNet.get(fc.u);
    const p = nid !== undefined ? netP[nid] : 0;
    const fromFlow = states[fc.conn.from_component]?.flowRate ?? 0;
    const toFlow = states[fc.conn.to_component]?.flowRate ?? 0;
    const flow = Math.max(fromFlow, toFlow);
    connStates[fc.conn.id] = {
      pressureBar: Number(p.toFixed(2)),
      flowLpm: Number(flow.toFixed(2)),
      energized: p > 0.5,
      flowing: p > 0.5 && flow > 0.1,
      domain: 'fluid',
    };
  }

  return connStates;
}
