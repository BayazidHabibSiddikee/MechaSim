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
} from '../symbols/catalog';
import { computeMotorMechanics, stepCylinderDynamics } from './mechanicalSolver';
import {
  FluidSolverContext,
  buildHydraulicTopology,
  createFluidSolverContext,
  createNetworkFlowAccumulators,
  initializeNetPressures,
  integrateNetPressures,
  persistPortPressures,
  propagateNetworkSubstep,
} from './solver/networkSolver';

export type { FluidSolverContext };
export { createFluidSolverContext };

const SUBSTEPS = 20;

/**
 * Coordinates the hydraulic/pneumatic network solver (`solver/networkSolver.ts`)
 * with mechanical actuators (`mechanicalSolver.ts`) and updates per-component telemetry.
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
  // 1. Build hydraulic/pneumatic manifold topology & active branch graph
  const topology = buildHydraulicTopology(components, connections, compMap, states, mode);
  const netP = initializeNetPressures(ctx, topology);
  const accumulators = createNetworkFlowAccumulators(topology.numNets);

  const h = dt / SUBSTEPS;

  // 2. Sub-stepped coupled pressure propagation + mechanical actuator integration
  for (let sub = 0; sub < SUBSTEPS; sub++) {
    const netQ = propagateNetworkSubstep(
      topology,
      components,
      compMap,
      netP,
      accumulators,
      h
    );

    // Couple mechanical cylinders (Newton's 2nd law + chamber swept flow continuity)
    for (const c of components) {
      if (!CYLINDER_TYPES.has(c.type)) continue;
      const st = states[c.id];
      if (!st) continue;
      const nA = topology.getNet(c.id, 'A');
      const nB = topology.getNet(c.id, 'B');
      const pA = nA >= 0 ? netP[nA] : 0;
      const pB = nB >= 0 ? netP[nB] : 0;

      const res = stepCylinderDynamics(c, st, pA, pB, h, mode);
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

    // Integrate nodal manifold pressures
    integrateNetPressures(topology, netP, netQ, h);
  }

  // 3. Persist solved pressures for the next simulation frame
  persistPortPressures(ctx, topology, netP);

  // 4. Write averaged fluid & mechanical telemetry into component states
  for (const c of components) {
    if (ELECTRICAL_TYPES.has(c.type) || DIGITAL_TYPES.has(c.type)) continue;
    const st = states[c.id];
    if (!st) continue;

    const def = SYMBOL_MAP[c.type];
    const nextPorts: Record<string, number> = {};
    if (def) {
      for (const p of def.ports) {
        const nid = topology.getNet(c.id, p.label);
        nextPorts[p.label] = nid >= 0 ? Number(netP[nid].toFixed(2)) : 0;
      }
    }
    st.portPressures = nextPorts;
    const avgFlow = (accumulators.compFlowSum.get(c.id) ?? 0) / SUBSTEPS;

    if (PRESSURE_SOURCE_TYPES.has(c.type)) {
      const pOut = nextPorts.P ?? 0;
      const qOut = (accumulators.pumpDeliveredSum.get(c.id) ?? 0) / SUBSTEPS;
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
      const qBypass = (accumulators.reliefBypassSum.get(c.id) ?? 0) / SUBSTEPS;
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
      const signedQ = (accumulators.motorSignedFlowSum.get(c.id) ?? 0) / SUBSTEPS;
      const res = computeMotorMechanics(c, st.angle ?? 0, pIn - pOut, signedQ, dt);
      st.pressureA = pIn;
      st.pressureB = pOut;
      st.speed = res.speedRpm;
      st.torque = res.torqueNm;
      st.angle = res.angleDeg;
      st.flowRate = res.flowLpm;
    } else if (DRAIN_TYPES.has(c.type)) {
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
    } else {
      const vals = Object.values(nextPorts);
      st.pressureA = vals.length ? Math.max(...vals) : 0;
      st.flowRate = Number(avgFlow.toFixed(2));
    }
  }

  // 5. Build visual connection states
  const connStates: SimulationSnapshot['connectionStates'] = {};
  for (const fc of topology.fluidConns) {
    const nid = topology.portToNet.get(fc.u);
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
