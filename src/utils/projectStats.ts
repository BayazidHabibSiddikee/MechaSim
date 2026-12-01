import { FluidSimProject } from '../core/filesystem/types';
import {
  CYLINDER_TYPES,
  DIGITAL_TYPES,
  ELECTRICAL_TYPES,
  MOTOR_TYPES,
  PRESSURE_SOURCE_TYPES,
  SYMBOL_MAP,
} from '../symbols/catalog';
import {
  CircuitComponent,
  CircuitConnection,
  SimulationSnapshot,
} from '../types/circuit';

const ELECTRICAL_SUPPLY_TYPES = new Set([
  'dc_supply',
  'battery',
  'rail_24v',
  'ac_source',
  'three_phase_source',
  'current_source',
]);

const FLUID_ACTUATOR_TYPES = new Set([
  ...CYLINDER_TYPES,
  ...MOTOR_TYPES,
]);

export interface CircuitPowerSummary {
  /** Combined electrical + fluid power draw in Watts based on live simulation telemetry */
  totalPowerW: number;
  /** Electrical source / load power draw in Watts */
  electricalPowerW: number;
  /** Hydraulic / pneumatic pump or compressor input power in Watts */
  fluidPowerW: number;
  /** Combined useful output power across actuators & loads in Watts */
  usefulOutputPowerW: number;
  /** Combined conversion / line / coil losses in Watts */
  totalLossW: number;
  /** True when snapshot contains active simulation readings */
  hasLiveTelemetry: boolean;
}

export interface ProjectStatisticsSummary {
  circuitCount: number;
  cadCount: number;
  exportCount: number;
  totalComponents: number;
  totalConnections: number;
  totalWireLengthPx: number;
  totalWireLengthM: number;
  activeComponents: number;
  activeConnections: number;
  activeWireLengthPx: number;
  activeWireLengthM: number;
  domainBreakdown: {
    hydraulic: number;
    pneumatic: number;
    electrical: number;
    digital: number;
  };
  power: CircuitPowerSummary;
}

/**
 * Computes exact Euclidean polyline length in canvas scene pixels for a connection.
 * Falls back to component center-to-center distance when explicit routed points are absent.
 */
export function computeConnectionPolylineLengthPx(
  conn: CircuitConnection,
  compMap?: Map<string, CircuitComponent>
): number {
  const pts = conn.points;
  if (Array.isArray(pts) && pts.length >= 2) {
    let total = 0;
    for (let i = 1; i < pts.length; i++) {
      const dx = pts[i].x - pts[i - 1].x;
      const dy = pts[i].y - pts[i - 1].y;
      if (Number.isFinite(dx) && Number.isFinite(dy)) {
        total += Math.hypot(dx, dy);
      }
    }
    return total;
  }

  if (compMap) {
    const from = compMap.get(conn.from_component);
    const to = compMap.get(conn.to_component);
    if (from && to) {
      const cx1 = from.x + from.width / 2;
      const cy1 = from.y + from.height / 2;
      const cx2 = to.x + to.width / 2;
      const cy2 = to.y + to.height / 2;
      return Math.hypot(cx2 - cx1, cy2 - cy1);
    }
  }

  return 0;
}

/**
 * Estimates physical wire / hose length in meters (uses explicit `length_m` when set,
 * otherwise scales schematic pixels at 100 px = 1.0 m).
 */
export function computeConnectionPhysicalLengthM(
  conn: CircuitConnection,
  pxLength: number
): number {
  if (typeof conn.length_m === 'number' && Number.isFinite(conn.length_m) && conn.length_m > 0) {
    return conn.length_m;
  }
  return Math.max(0, pxLength) / 100;
}

/**
 * Aggregates live simulation power draw (W) without double-counting power supplies and their downstream loads.
 */
export function computeCircuitPowerSummary(
  components: ReadonlyArray<CircuitComponent>,
  simSnapshot?: SimulationSnapshot | null
): CircuitPowerSummary {
  if (!simSnapshot || !simSnapshot.componentStates) {
    return {
      totalPowerW: 0,
      electricalPowerW: 0,
      fluidPowerW: 0,
      usefulOutputPowerW: 0,
      totalLossW: 0,
      hasLiveTelemetry: false,
    };
  }

  let electricalSupplyW = 0;
  let electricalLoadW = 0;
  let fluidSupplyW = 0;
  let fluidLoadW = 0;
  let totalLossW = 0;
  let usefulOutputPowerW = 0;
  let hasLiveTelemetry = simSnapshot.time > 0;

  for (const comp of components) {
    const st = simSnapshot.componentStates[comp.id];
    if (!st) continue;

    if (
      st.inputPowerW !== undefined ||
      st.outputPowerW !== undefined ||
      st.powerW !== undefined ||
      st.currentA !== undefined ||
      st.flowRate !== undefined
    ) {
      hasLiveTelemetry = true;
    }

    if (typeof st.lossW === 'number' && Number.isFinite(st.lossW)) {
      totalLossW += Math.max(0, st.lossW);
    }

    const isElecSupply = ELECTRICAL_SUPPLY_TYPES.has(comp.type);
    const isFluidSupply = PRESSURE_SOURCE_TYPES.has(comp.type);

    if (isElecSupply) {
      const pSup =
        st.inputPowerW ??
        st.powerW ??
        (typeof st.voltage === 'number' && typeof st.currentA === 'number'
          ? Math.abs(st.voltage * st.currentA)
          : 0);
      if (Number.isFinite(pSup)) electricalSupplyW += Math.max(0, pSup);
    } else if (isFluidSupply) {
      const pPump = st.inputPowerW ?? st.powerW ?? 0;
      if (Number.isFinite(pPump)) fluidSupplyW += Math.max(0, pPump);
    } else {
      const isElecOrDigital =
        ELECTRICAL_TYPES.has(comp.type) ||
        DIGITAL_TYPES.has(comp.type) ||
        SYMBOL_MAP[comp.type]?.domain === 'electrical' ||
        SYMBOL_MAP[comp.type]?.domain === 'digital';

      const pComp =
        st.inputPowerW ??
        st.powerW ??
        (typeof st.voltage === 'number' && typeof st.currentA === 'number'
          ? Math.abs(st.voltage * st.currentA)
          : 0);

      if (isElecOrDigital) {
        if (Number.isFinite(pComp)) electricalLoadW += Math.max(0, pComp);
      } else if (FLUID_ACTUATOR_TYPES.has(comp.type)) {
        if (Number.isFinite(pComp)) fluidLoadW += Math.max(0, pComp);
      }

      if (typeof st.outputPowerW === 'number' && Number.isFinite(st.outputPowerW)) {
        usefulOutputPowerW += Math.max(0, st.outputPowerW);
      }
    }
  }

  const electricalPowerW = electricalSupplyW > 0 ? electricalSupplyW : electricalLoadW;
  const fluidPowerW = fluidSupplyW > 0 ? fluidSupplyW : fluidLoadW;
  const totalPowerW = electricalPowerW + fluidPowerW;

  return {
    totalPowerW,
    electricalPowerW,
    fluidPowerW,
    usefulOutputPowerW,
    totalLossW,
    hasLiveTelemetry,
  };
}

/**
 * Computes full project-level and active-circuit summary statistics for Project Explorer.
 */
export function computeProjectStatistics(options: {
  project: FluidSimProject;
  activeComponents?: ReadonlyArray<CircuitComponent>;
  activeConnections?: ReadonlyArray<CircuitConnection>;
  simSnapshot?: SimulationSnapshot | null;
}): ProjectStatisticsSummary {
  const { project, activeComponents, activeConnections, simSnapshot } = options;
  const allNodes = Object.values(project.nodes);

  let circuitCount = 0;
  let cadCount = 0;
  let exportCount = 0;
  let totalComponents = 0;
  let totalConnections = 0;
  let totalWireLengthPx = 0;
  let totalWireLengthM = 0;

  let activeCompCount = 0;
  let activeConnCount = 0;
  let activeWireLengthPx = 0;
  let activeWireLengthM = 0;

  const domainBreakdown = {
    hydraulic: 0,
    pneumatic: 0,
    electrical: 0,
    digital: 0,
  };

  let resolvedActiveComponents: ReadonlyArray<CircuitComponent> = activeComponents ?? [];

  for (const node of allNodes) {
    if (node.kind === 'cad') {
      cadCount += 1;
      continue;
    }
    if (node.kind === 'telemetry') {
      exportCount += 1;
      continue;
    }
    if (node.kind !== 'circuit') continue;

    circuitCount += 1;
    const isActive = node.id === project.activeTabId;
    const comps =
      isActive && activeComponents !== undefined
        ? activeComponents
        : node.circuitData?.components ?? [];
    const conns =
      isActive && activeConnections !== undefined
        ? activeConnections
        : node.circuitData?.connections ?? [];

    if (isActive && activeComponents === undefined) {
      resolvedActiveComponents = comps;
    }

    const compMap = new Map<string, CircuitComponent>();
    for (const c of comps) {
      compMap.set(c.id, c);
      const dom = SYMBOL_MAP[c.type]?.domain;
      if (dom === 'hydraulic') domainBreakdown.hydraulic += 1;
      else if (dom === 'pneumatic') domainBreakdown.pneumatic += 1;
      else if (dom === 'electrical') domainBreakdown.electrical += 1;
      else if (dom === 'digital') domainBreakdown.digital += 1;
    }

    let nodeWirePx = 0;
    let nodeWireM = 0;
    for (const conn of conns) {
      const px = computeConnectionPolylineLengthPx(conn, compMap);
      nodeWirePx += px;
      nodeWireM += computeConnectionPhysicalLengthM(conn, px);
    }

    totalComponents += comps.length;
    totalConnections += conns.length;
    totalWireLengthPx += nodeWirePx;
    totalWireLengthM += nodeWireM;

    if (isActive) {
      activeCompCount = comps.length;
      activeConnCount = conns.length;
      activeWireLengthPx = nodeWirePx;
      activeWireLengthM = nodeWireM;
    }
  }

  // Fallback if activeTabId isn't matched (e.g., blank virtual project)
  if (project.activeTabId === null && (activeComponents || activeConnections)) {
    const comps = activeComponents ?? [];
    const conns = activeConnections ?? [];
    const compMap = new Map(comps.map((c) => [c.id, c]));
    let fallbackPx = 0;
    let fallbackM = 0;
    for (const conn of conns) {
      const px = computeConnectionPolylineLengthPx(conn, compMap);
      fallbackPx += px;
      fallbackM += computeConnectionPhysicalLengthM(conn, px);
    }
    activeCompCount = comps.length;
    activeConnCount = conns.length;
    activeWireLengthPx = fallbackPx;
    activeWireLengthM = fallbackM;
  }

  const power = computeCircuitPowerSummary(resolvedActiveComponents, simSnapshot);

  return {
    circuitCount,
    cadCount,
    exportCount,
    totalComponents,
    totalConnections,
    totalWireLengthPx,
    totalWireLengthM,
    activeComponents: activeCompCount,
    activeConnections: activeConnCount,
    activeWireLengthPx,
    activeWireLengthM,
    domainBreakdown,
    power,
  };
}

export function formatPowerWatts(watts: number): string {
  const w = Number.isFinite(watts) ? Math.max(0, watts) : 0;
  if (w >= 1000) return `${(w / 1000).toFixed(2)} kW`;
  if (w >= 100) return `${w.toFixed(0)} W`;
  if (w >= 10) return `${w.toFixed(1)} W`;
  return `${w.toFixed(2)} W`;
}

export function formatWireLengthMeters(meters: number): string {
  const m = Number.isFinite(meters) ? Math.max(0, meters) : 0;
  if (m >= 100) return `${m.toFixed(1)} m`;
  return `${m.toFixed(2)} m`;
}
