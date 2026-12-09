import {
  CircuitComponent,
  CircuitConnection,
  SimMode,
  SmartFixSuggestion,
  ValidationResult,
} from '../types/circuit';
import {
  CYLINDER_TYPES,
  DIRECTIONAL_VALVE_TYPES,
  INDUSTRIAL_SENSOR_TYPES,
  MOTOR_TYPES,
  PRESSURE_SOURCE_TYPES,
  SYMBOL_MAP,
  findPortOnComponent,
  getComponentPorts,
  getPortDomainClassification,
  routeOrthogonalWire,
} from '../symbols/catalog';
import { detectConnectionFault, validateCircuit } from './validator';

function getComponentFluidMedium(type: string): 'hydraulic' | 'pneumatic' | null {
  const domain = SYMBOL_MAP[type]?.domain;
  if (domain === 'hydraulic' || domain === 'pneumatic') return domain;
  return null;
}

function isElectricalPortOnComponent(type: string, portLabel: string): boolean {
  const dummyComp: CircuitComponent = {
    id: '_probe',
    type,
    name: type,
    x: 0,
    y: 0,
    width: 80,
    height: 60,
    rotation: 0,
    properties: {},
  };
  return getPortDomainClassification(dummyComp, portLabel).medium !== 'fluid';
}

export interface SmartFixExecutionResult {
  components: CircuitComponent[];
  connections: CircuitConnection[];
  applied: boolean;
  summary: string;
}

export interface SmartFixBatchResult {
  components: CircuitComponent[];
  connections: CircuitConnection[];
  fixedCount: number;
  summaries: string[];
}

const HYDRAULIC_TO_PNEUMATIC_MAP: Record<string, string> = {
  gear_pump: 'compressor',
  pump: 'compressor',
  var_pump: 'compressor',
  hand_pump: 'air_supply',
  tank: 'silencer',
  cylinder_double: 'pneu_cylinder_double',
  cylinder_single: 'pneu_cylinder_single',
  hydraulic_motor: 'air_motor',
  valve_3_2: 'valve_3_2_unloaded',
  valve_4_2: 'valve_5_2_bistable',
  valve_4_3: 'valve_5_2_bistable',
  valve_5_2: 'valve_5_2_bistable',
};

const PNEUMATIC_TO_HYDRAULIC_MAP: Record<string, string> = {
  compressor: 'gear_pump',
  air_supply: 'gear_pump',
  silencer: 'tank',
  pneu_cylinder_double: 'cylinder_double',
  pneu_cylinder_single: 'cylinder_single',
  air_motor: 'hydraulic_motor',
  valve_3_2_unloaded: 'valve_4_2',
  pneu_roller_valve_3_2: 'valve_4_2',
  pneu_5_2_air_pilot: 'valve_4_2',
  valve_5_2_bistable: 'valve_4_2',
};

function cloneCircuitState(
  components: CircuitComponent[],
  connections: CircuitConnection[]
): { components: CircuitComponent[]; connections: CircuitConnection[] } {
  return {
    components: components.map((c) => ({
      ...c,
      properties: { ...c.properties },
    })),
    connections: connections.map((conn) => ({
      ...conn,
      points: conn.points.map((pt) => ({ ...pt })),
      ...(conn.waypoints ? { waypoints: conn.waypoints.map((pt) => ({ ...pt })) } : {}),
      ...(conn.from_junction ? { from_junction: { ...conn.from_junction } } : {}),
      ...(conn.to_junction ? { to_junction: { ...conn.to_junction } } : {}),
    })),
  };
}

function makeDeterministicId(
  prefix: string,
  existingIds: Set<string>
): string {
  let idx = 1;
  while (existingIds.has(`${prefix}_${idx}`)) {
    idx += 1;
  }
  const id = `${prefix}_${idx}`;
  existingIds.add(id);
  return id;
}

function createComponentInstance(
  type: string,
  x: number,
  y: number,
  existingComponents: CircuitComponent[],
  gridSize = 20
): CircuitComponent {
  const def = SYMBOL_MAP[type];
  const [w, h] = def?.defaultSize ?? [80, 60];
  const snappedX = Math.round(x / gridSize) * gridSize;
  const snappedY = Math.round(y / gridSize) * gridSize;
  const existingIds = new Set(existingComponents.map((c) => c.id));
  const id = makeDeterministicId(`sf_${type}`, existingIds);
  const countSameType = existingComponents.filter((c) => c.type === type).length + 1;
  const baseName = def?.shortName ?? def?.name ?? type;
  return {
    id,
    type,
    name: `${baseName} ${countSameType}`,
    x: snappedX,
    y: snappedY,
    width: w,
    height: h,
    rotation: 0,
    properties: { ...(def?.defaults ?? {}) },
  };
}

function buildOrthogonalConnection(
  fromComp: CircuitComponent,
  fromPortLabel: string,
  toComp: CircuitComponent,
  toPortLabel: string,
  allComponents: CircuitComponent[],
  existingConnections: CircuitConnection[],
  gridSize = 20
): CircuitConnection | null {
  const fp = findPortOnComponent(fromComp, fromPortLabel);
  const tp = findPortOnComponent(toComp, toPortLabel);
  if (!fp || !tp) return null;

  const duplicate = existingConnections.some(
    (c) =>
      (c.from_component === fromComp.id &&
        c.from_port === fp.label &&
        c.to_component === toComp.id &&
        c.to_port === tp.label) ||
      (c.from_component === toComp.id &&
        c.from_port === tp.label &&
        c.to_component === fromComp.id &&
        c.to_port === fp.label)
  );
  if (duplicate) return null;

  const existingIds = new Set(existingConnections.map((c) => c.id));
  const id = makeDeterministicId('sf_wire', existingIds);
  const points = routeOrthogonalWire(
    fp.pos,
    tp.pos,
    fp.side,
    tp.side,
    allComponents,
    gridSize
  );
  return {
    id,
    from_component: fromComp.id,
    from_port: fp.label,
    to_component: toComp.id,
    to_port: tp.label,
    points,
  };
}

function rebuildAllWires(
  components: CircuitComponent[],
  connections: CircuitConnection[],
  gridSize = 20
): CircuitConnection[] {
  const compMap = new Map(components.map((c) => [c.id, c]));
  const out: CircuitConnection[] = [];
  for (const conn of connections) {
    const fc = compMap.get(conn.from_component);
    const tc = compMap.get(conn.to_component);
    if (!fc || !tc) continue;
    const fp = findPortOnComponent(fc, conn.from_port);
    const tp = findPortOnComponent(tc, conn.to_port);
    if (!fp || !tp) continue;
    out.push({
      ...conn,
      from_port: fp.label,
      to_port: tp.label,
      points: routeOrthogonalWire(fp.pos, tp.pos, fp.side, tp.side, components, gridSize),
    });
  }
  return out;
}

function getUsedPortsByComponent(
  connections: CircuitConnection[]
): Map<string, Set<string>> {
  const used = new Map<string, Set<string>>();
  for (const conn of connections) {
    if (!used.has(conn.from_component)) used.set(conn.from_component, new Set());
    if (!used.has(conn.to_component)) used.set(conn.to_component, new Set());
    used.get(conn.from_component)!.add(conn.from_port);
    used.get(conn.to_component)!.add(conn.to_port);
  }
  return used;
}

function inferPreferredMedium(
  components: CircuitComponent[],
  simMode?: SimMode,
  anchorComp?: CircuitComponent
): 'hydraulic' | 'pneumatic' {
  if (anchorComp) {
    const medium = getComponentFluidMedium(anchorComp.type);
    if (medium === 'hydraulic' || medium === 'pneumatic') return medium;
  }
  if (simMode === 'pneumatic') return 'pneumatic';
  if (simMode === 'hydraulic') return 'hydraulic';
  let hydCount = 0;
  let pneuCount = 0;
  for (const c of components) {
    const m = getComponentFluidMedium(c.type);
    if (m === 'hydraulic') hydCount += 1;
    else if (m === 'pneumatic') pneuCount += 1;
  }
  return pneuCount > hydCount ? 'pneumatic' : 'hydraulic';
}

function distanceBetweenComponents(a: CircuitComponent, b: CircuitComponent): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function isSensorResultMessage(compType: string, message: string): boolean {
  return (
    INDUSTRIAL_SENSOR_TYPES.has(compType) &&
    (message.includes('3-wire sensor') ||
      message.includes('requires both + (24V) and - (0V) supply wiring') ||
      message.includes('output (OUT) is not connected'))
  );
}

/**
 * Inspects a single ValidationResult and builds a SmartFixSuggestion metadata descriptor
 * whenever an automatic repair is available.
 */
export function buildSmartFixSuggestion(
  result: Omit<ValidationResult, 'smartFix'>,
  components: CircuitComponent[],
  connections: CircuitConnection[],
  simMode?: SimMode
): SmartFixSuggestion | undefined {
  const compMap = new Map(components.map((c) => [c.id, c]));
  const connMap = new Map(connections.map((c) => [c.id, c]));

  // 1. Connection-level errors (cross-domain, medium mismatch, invalid/dangling port)
  if (result.connId) {
    const conn = connMap.get(result.connId);
    if (!conn) return undefined;
    const compA = compMap.get(conn.from_component);
    const compB = compMap.get(conn.to_component);
    if (!compA || !compB) {
      return {
        id: `fix_dangling_${conn.id}`,
        kind: 'remove_invalid_connection',
        label: 'Remove Dangling Wire',
        description: `Remove broken connection "${conn.id}" referencing a deleted component.`,
        connId: conn.id,
      };
    }

    const portA = findPortOnComponent(compA, conn.from_port);
    const portB = findPortOnComponent(compB, conn.to_port);
    if (!portA || !portB) {
      return {
        id: `fix_port_${conn.id}`,
        kind: 'repair_invalid_port',
        label: 'Repair Port Pin',
        description: `Remap connection between "${compA.name}" and "${compB.name}" to valid component ports.`,
        connId: conn.id,
        compId: !portA ? compA.id : compB.id,
      };
    }

    const fault = detectConnectionFault(compA, portA.label, compB, portB.label);
    if (fault?.faultType === 'cross_domain') {
      return {
        id: `fix_cross_domain_${conn.id}`,
        kind: 'reroute_compatible_port',
        label: 'Fix Domain Coupling',
        description: `Resolve incompatible fluid/electrical port coupling between "${compA.name}" and "${compB.name}" by re-routing to a domain-compatible port or decoupling the cross-domain short.`,
        connId: conn.id,
        compId: compA.id,
      };
    }

    if (fault?.faultType === 'medium_mismatch') {
      const targetMedium = inferPreferredMedium(components, simMode);
      return {
        id: `fix_medium_${conn.id}`,
        kind: 'convert_medium_component',
        label: `Convert to ${targetMedium === 'pneumatic' ? 'Pneumatic' : 'Hydraulic'}`,
        description: `Convert mismatched component to a ${targetMedium} equivalent and re-align fluid ports.`,
        connId: conn.id,
        compId: compA.id,
      };
    }

    if (result.message.includes('connected directly to Tank with no load')) {
      return {
        id: `fix_short_tank_${conn.id}`,
        kind: 'insert_load_path',
        label: 'Route Through Load',
        description: `Replace direct pump-to-tank bypass with a functional actuator/valve load path.`,
        connId: conn.id,
        compId: result.compId ?? compA.id,
      };
    }
  }

  // 2. Component-level errors and warnings
  if (result.compId) {
    const comp = compMap.get(result.compId);
    if (!comp) return undefined;

    if (result.message.startsWith('Diagnostic Fault active on')) {
      return {
        id: `fix_fault_${comp.id}`,
        kind: 'clear_component_fault',
        label: 'Clear Fault Mode',
        description: `Reset active diagnostic fault on "${comp.name}" back to normal operation.`,
        compId: comp.id,
      };
    }

    if (
      result.message.includes('connected directly to') &&
      result.message.includes('with no load')
    ) {
      return {
        id: `fix_short_tank_${comp.id}`,
        kind: 'insert_load_path',
        label: 'Route Through Load',
        description: `Replace direct pump-to-tank bypass on "${comp.name}" with a functional actuator/valve load path.`,
        compId: comp.id,
      };
    }

    if (
      PRESSURE_SOURCE_TYPES.has(comp.type) &&
      result.message.includes('has no connections')
    ) {
      return {
        id: `fix_source_${comp.id}`,
        kind: 'connect_unconnected_port',
        label: 'Auto-Wire Supply',
        description: `Connect "${comp.name}" supply port (P) to the nearest compatible directional valve or actuator.`,
        compId: comp.id,
      };
    }

    if (
      (CYLINDER_TYPES.has(comp.type) || MOTOR_TYPES.has(comp.type)) &&
      (result.message.includes('is floating') ||
        result.message.includes('has only 1 port wired'))
    ) {
      return {
        id: `fix_actuator_${comp.id}`,
        kind: 'connect_unconnected_port',
        label: 'Wire Actuator Ports',
        description: `Auto-connect unwired port(s) on "${comp.name}" to a compatible valve or fluid supply/return.`,
        compId: comp.id,
      };
    }

    if (
      DIRECTIONAL_VALVE_TYPES.has(comp.type) &&
      (result.message.includes('is not wired') ||
        result.message.includes('needs at least supply (P) and actuator (A/B) ports wired'))
    ) {
      return {
        id: `fix_valve_${comp.id}`,
        kind: 'connect_unconnected_port',
        label: 'Auto-Wire Valve',
        description: `Wire supply (P), return/exhaust (T/R), and work port(s) (A/B) on "${comp.name}".`,
        compId: comp.id,
      };
    }

    if (isSensorResultMessage(comp.type, result.message)) {
      return {
        id: `fix_sensor_${comp.id}`,
        kind: 'supply_sensor_rails',
        label: 'Connect Sensor Rails & Output',
        description: `Connect missing +24V (+), 0V (-), and signal (OUT) lines on "${comp.name}".`,
        compId: comp.id,
      };
    }
  }

  return undefined;
}

/**
 * Applies a single Smart Fix for a specific ValidationResult and returns the updated
 * pure circuit state (`components`, `connections`, `applied`, `summary`).
 */
export function applySmartFix(
  components: CircuitComponent[],
  connections: CircuitConnection[],
  result: ValidationResult,
  simMode?: SimMode,
  gridSize = 20
): SmartFixExecutionResult {
  const cloned = cloneCircuitState(components, connections);
  const nextComps = cloned.components;
  let nextConns = cloned.connections;
  const compMap = new Map(nextComps.map((c) => [c.id, c]));
  const usedByComp = getUsedPortsByComponent(nextConns);

  // Case 1: Connection-based repairs
  if (result.connId) {
    const connIdx = nextConns.findIndex((c) => c.id === result.connId);
    if (connIdx === -1) {
      return { components, connections, applied: false, summary: 'Target connection not found' };
    }
    const conn = nextConns[connIdx];
    const compA = compMap.get(conn.from_component);
    const compB = compMap.get(conn.to_component);

    // 1a. Missing endpoint component -> remove dangling wire
    if (!compA || !compB) {
      nextConns.splice(connIdx, 1);
      return {
        components: nextComps,
        connections: rebuildAllWires(nextComps, nextConns, gridSize),
        applied: true,
        summary: `Removed dangling connection "${conn.id}"`,
      };
    }

    // 1b. Invalid port label on compA or compB -> remap to valid port
    const portA = findPortOnComponent(compA, conn.from_port);
    const portB = findPortOnComponent(compB, conn.to_port);
    if (!portA || !portB) {
      const portsA = getComponentPorts(compA);
      const portsB = getComponentPorts(compB);
      if (portsA.length === 0 || portsB.length === 0) {
        nextConns.splice(connIdx, 1);
        return {
          components: nextComps,
          connections: rebuildAllWires(nextComps, nextConns, gridSize),
          applied: true,
          summary: `Removed invalid connection "${conn.id}"`,
        };
      }
      const targetElec =
        portA !== null
          ? isElectricalPortOnComponent(compA.type, portA.label)
          : portB !== null
            ? isElectricalPortOnComponent(compB.type, portB.label)
            : isElectricalPortOnComponent(compA.type, portsA[0].label);

      const resolvedA =
        portA ??
        portsA.find(
          (p) =>
            isElectricalPortOnComponent(compA.type, p.label) === targetElec &&
            !usedByComp.get(compA.id)?.has(p.label)
        ) ??
        portsA.find((p) => isElectricalPortOnComponent(compA.type, p.label) === targetElec) ??
        portsA[0];

      const usedOnB = usedByComp.get(compB.id) ?? new Set<string>();
      const resolvedB =
        portB ??
        portsB.find(
          (p) =>
            isElectricalPortOnComponent(compB.type, p.label) ===
              isElectricalPortOnComponent(compA.type, resolvedA.label) &&
            !usedOnB.has(p.label)
        ) ??
        portsB.find(
          (p) =>
            isElectricalPortOnComponent(compB.type, p.label) ===
            isElectricalPortOnComponent(compA.type, resolvedA.label)
        ) ??
        portsB[0];

      nextConns[connIdx] = {
        ...conn,
        from_port: resolvedA.label,
        to_port: resolvedB.label,
      };
      nextConns = rebuildAllWires(nextComps, nextConns, gridSize);
      return {
        components: nextComps,
        connections: nextConns,
        applied: true,
        summary: `Repaired invalid port on "${compA.name}" ↔ "${compB.name}" (${resolvedA.label} → ${resolvedB.label})`,
      };
    }

    // 1c. Cross-domain port coupling fault
    const fault = detectConnectionFault(compA, portA.label, compB, portB.label);
    if (fault?.faultType === 'cross_domain') {
      const aElec = isElectricalPortOnComponent(compA.type, portA.label);
      const bElec = isElectricalPortOnComponent(compB.type, portB.label);

      // Check if compB has an unused port matching compA's domain
      const matchingPortOnB = getComponentPorts(compB).find(
        (p) => isElectricalPortOnComponent(compB.type, p.label) === aElec
      );
      if (matchingPortOnB) {
        nextConns[connIdx] = {
          ...conn,
          to_port: matchingPortOnB.label,
        };
        nextConns = rebuildAllWires(nextComps, nextConns, gridSize);
        return {
          components: nextComps,
          connections: nextConns,
          applied: true,
          summary: `Re-routed "${compA.name}" (${portA.label}) to compatible port ${matchingPortOnB.label} on "${compB.name}"`,
        };
      }

      // Check if compA has a port matching compB's domain
      const matchingPortOnA = getComponentPorts(compA).find(
        (p) => isElectricalPortOnComponent(compA.type, p.label) === bElec
      );
      if (matchingPortOnA) {
        nextConns[connIdx] = {
          ...conn,
          from_port: matchingPortOnA.label,
        };
        nextConns = rebuildAllWires(nextComps, nextConns, gridSize);
        return {
          components: nextComps,
          connections: nextConns,
          applied: true,
          summary: `Re-routed "${compB.name}" (${portB.label}) to compatible port ${matchingPortOnA.label} on "${compA.name}"`,
        };
      }

      // Otherwise look for a nearby compatible component in compA's domain with a free port
      const aMedium = getComponentFluidMedium(compA.type);
      const candidateTarget = nextComps
        .filter((c) => {
          if (c.id === compA.id || c.id === compB.id) return false;
          if (!aElec && aMedium && getComponentFluidMedium(c.type) !== aMedium) {
            return false;
          }
          return getComponentPorts(c).some(
            (p) => isElectricalPortOnComponent(c.type, p.label) === aElec
          );
        })
        .sort((c1, c2) => distanceBetweenComponents(compA, c1) - distanceBetweenComponents(compA, c2))[0];

      if (candidateTarget) {
        const usedTarget = usedByComp.get(candidateTarget.id) ?? new Set<string>();
        const targetPorts = getComponentPorts(candidateTarget).filter(
          (p) => isElectricalPortOnComponent(candidateTarget.type, p.label) === aElec
        );
        const chosenPort =
          targetPorts.find((p) => !usedTarget.has(p.label)) ?? targetPorts[0];
        if (chosenPort) {
          nextConns[connIdx] = {
            ...conn,
            to_component: candidateTarget.id,
            to_port: chosenPort.label,
          };
          nextConns = rebuildAllWires(nextComps, nextConns, gridSize);
          return {
            components: nextComps,
            connections: nextConns,
            applied: true,
            summary: `Re-routed "${compA.name}" (${portA.label}) away from incompatible "${compB.name}" to "${candidateTarget.name}" (${chosenPort.label})`,
          };
        }
      }

      // If no compatible target exists on the canvas, decouple the invalid cross-domain wire
      nextConns.splice(connIdx, 1);
      return {
        components: nextComps,
        connections: rebuildAllWires(nextComps, nextConns, gridSize),
        applied: true,
        summary: `Disconnected incompatible cross-domain wire between "${compA.name}" (${portA.label}) and "${compB.name}" (${portB.label})`,
      };
    }

    // 1d. Hydraulic vs Pneumatic medium mismatch
    if (fault?.faultType === 'medium_mismatch') {
      const targetMedium = inferPreferredMedium(nextComps, simMode);
      const mediumA = getComponentFluidMedium(compA.type);
      const compToConvert = mediumA !== targetMedium ? compA : compB;
      const conversionTable =
        targetMedium === 'pneumatic'
          ? HYDRAULIC_TO_PNEUMATIC_MAP
          : PNEUMATIC_TO_HYDRAULIC_MAP;
      const replacementType =
        conversionTable[compToConvert.type] ??
        (targetMedium === 'pneumatic' ? 'pneu_cylinder_double' : 'cylinder_double');
      const newDef = SYMBOL_MAP[replacementType];
      if (newDef) {
        const oldName = compToConvert.name;
        compToConvert.type = replacementType;
        compToConvert.width = newDef.defaultSize?.[0] ?? compToConvert.width;
        compToConvert.height = newDef.defaultSize?.[1] ?? compToConvert.height;
        compToConvert.properties = { ...newDef.defaults };

        const validNewPorts = getComponentPorts(compToConvert);
        nextConns = nextConns.map((c) => {
          if (c.from_component === compToConvert.id) {
            const matched =
              findPortOnComponent(compToConvert, c.from_port) ??
              validNewPorts.find((p) => p.label === 'T' || p.label === 'R') ??
              validNewPorts[0];
            return matched ? { ...c, from_port: matched.label } : c;
          }
          if (c.to_component === compToConvert.id) {
            const matched =
              findPortOnComponent(compToConvert, c.to_port) ??
              validNewPorts.find((p) => p.label === 'T' || p.label === 'R') ??
              validNewPorts[0];
            return matched ? { ...c, to_port: matched.label } : c;
          }
          return c;
        });
        nextConns = rebuildAllWires(nextComps, nextConns, gridSize);
        return {
          components: nextComps,
          connections: nextConns,
          applied: true,
          summary: `Converted "${oldName}" to ${newDef.name} (${targetMedium}) to resolve fluid medium mismatch`,
        };
      }
    }

    // 1e. Pump connected directly to Tank with no load
    if (result.message.includes('connected directly to Tank with no load')) {
      const pumpComp = compA.type === 'tank' ? compB : compA;
      const tankComp = compA.type === 'tank' ? compA : compB;
      const pumpPort = compA.id === pumpComp.id ? conn.from_port : conn.to_port;
      const tankPort = compA.id === tankComp.id ? conn.from_port : conn.to_port;

      // Remove direct short
      nextConns.splice(connIdx, 1);

      // Find an existing hydraulic actuator or valve with free ports, or spawn a hydraulic motor load
      let loadComp = nextComps.find(
        (c) =>
          c.id !== pumpComp.id &&
          c.id !== tankComp.id &&
          getComponentFluidMedium(c.type) === 'hydraulic' &&
          (CYLINDER_TYPES.has(c.type) ||
            MOTOR_TYPES.has(c.type) ||
            DIRECTIONAL_VALVE_TYPES.has(c.type))
      );

      if (!loadComp) {
        loadComp = createComponentInstance(
          'cylinder_single',
          (pumpComp.x + tankComp.x) / 2,
          Math.min(pumpComp.y, tankComp.y) - 100,
          nextComps,
          gridSize
        );
        nextComps.push(loadComp);
      }

      const loadPorts = getComponentPorts(loadComp);
      const inPort =
        loadPorts.find((p) => p.label === 'P' || p.label === 'A')?.label ??
        loadPorts[0]?.label ??
        'A';
      const outPort =
        loadPorts.find((p) => p.label === 'T' || p.label === 'B')?.label ??
        loadPorts[1]?.label ??
        inPort;

      const w1 = buildOrthogonalConnection(
        pumpComp,
        pumpPort,
        loadComp,
        inPort,
        nextComps,
        nextConns,
        gridSize
      );
      if (w1) nextConns.push(w1);

      if (outPort !== inPort) {
        const w2 = buildOrthogonalConnection(
          loadComp,
          outPort,
          tankComp,
          tankPort,
          nextComps,
          nextConns,
          gridSize
        );
        if (w2) nextConns.push(w2);
      }

      return {
        components: nextComps,
        connections: rebuildAllWires(nextComps, nextConns, gridSize),
        applied: true,
        summary: `Routed "${pumpComp.name}" through "${loadComp.name}" before returning to "${tankComp.name}"`,
      };
    }
  }

  // Case 2: Component-based repairs
  if (result.compId) {
    const comp = compMap.get(result.compId);
    if (!comp) {
      return { components, connections, applied: false, summary: 'Target component not found' };
    }

    // 2a. Clear injected component diagnostic fault
    if (result.message.startsWith('Diagnostic Fault active on')) {
      comp.properties.fault_mode = 'none';
      return {
        components: nextComps,
        connections: nextConns,
        applied: true,
        summary: `Cleared diagnostic fault on "${comp.name}"`,
      };
    }

    // 2a-bis. Pump connected directly to Tank with no load
    if (
      result.message.includes('connected directly to') &&
      result.message.includes('with no load')
    ) {
      const shortConnIdx = nextConns.findIndex(
        (c) => c.from_component === comp.id || c.to_component === comp.id
      );
      if (shortConnIdx !== -1) {
        const shortConn = nextConns[shortConnIdx];
        const otherId =
          shortConn.from_component === comp.id
            ? shortConn.to_component
            : shortConn.from_component;
        const tankComp = compMap.get(otherId);
        const pumpPort =
          shortConn.from_component === comp.id ? shortConn.from_port : shortConn.to_port;
        const tankPort =
          shortConn.from_component === comp.id ? shortConn.to_port : shortConn.from_port;

        nextConns.splice(shortConnIdx, 1);

        let loadComp = nextComps.find(
          (c) =>
            c.id !== comp.id &&
            c.id !== otherId &&
            getComponentFluidMedium(c.type) === 'hydraulic' &&
            (CYLINDER_TYPES.has(c.type) ||
              MOTOR_TYPES.has(c.type) ||
              DIRECTIONAL_VALVE_TYPES.has(c.type))
        );

        if (!loadComp) {
          loadComp = createComponentInstance(
            'cylinder_single',
            comp.x,
            comp.y - 120,
            nextComps,
            gridSize
          );
          nextComps.push(loadComp);
        }

        const loadPorts = getComponentPorts(loadComp);
        const inPort =
          loadPorts.find((p) => p.label === 'P' || p.label === 'A')?.label ??
          loadPorts[0]?.label ??
          'A';
        const outPort =
          loadPorts.find((p) => p.label === 'T' || p.label === 'B')?.label ??
          loadPorts[1]?.label ??
          inPort;

        const w1 = buildOrthogonalConnection(
          comp,
          pumpPort,
          loadComp,
          inPort,
          nextComps,
          nextConns,
          gridSize
        );
        if (w1) nextConns.push(w1);

        if (tankComp && outPort !== inPort) {
          const w2 = buildOrthogonalConnection(
            loadComp,
            outPort,
            tankComp,
            tankPort,
            nextComps,
            nextConns,
            gridSize
          );
          if (w2) nextConns.push(w2);
        }

        return {
          components: nextComps,
          connections: rebuildAllWires(nextComps, nextConns, gridSize),
          applied: true,
          summary: `Routed "${comp.name}" through "${loadComp.name}" before returning to "${tankComp?.name ?? 'Tank'}"`,
        };
      }
    }

    // 2b. Unconnected Pressure Source
    if (
      PRESSURE_SOURCE_TYPES.has(comp.type) &&
      result.message.includes('has no connections')
    ) {
      const medium = inferPreferredMedium(nextComps, simMode, comp);
      const sourcePorts = getComponentPorts(comp);
      const supplyPort =
        sourcePorts.find((p) => p.label === 'P' || p.label === 'A')?.label ??
        sourcePorts[0]?.label ??
        'P';

      // Look for nearest compatible directional valve or actuator in same medium
      const candidates = nextComps
        .filter(
          (c) =>
            c.id !== comp.id &&
            getComponentFluidMedium(c.type) === medium &&
            (DIRECTIONAL_VALVE_TYPES.has(c.type) ||
              CYLINDER_TYPES.has(c.type) ||
              MOTOR_TYPES.has(c.type))
        )
        .sort((a, b) => distanceBetweenComponents(comp, a) - distanceBetweenComponents(comp, b));

      let targetComp = candidates[0];
      if (!targetComp) {
        const autoType =
          medium === 'pneumatic' ? 'pneu_cylinder_single' : 'cylinder_single';
        targetComp = createComponentInstance(
          autoType,
          comp.x,
          comp.y - 140,
          nextComps,
          gridSize
        );
        nextComps.push(targetComp);
      }

      const targetUsed = usedByComp.get(targetComp.id) ?? new Set<string>();
      const targetPorts = getComponentPorts(targetComp);
      const preferredTargetPort =
        targetPorts.find((p) => p.label === 'P' && !targetUsed.has('P')) ??
        targetPorts.find((p) => p.label === 'A' && !targetUsed.has('A')) ??
        targetPorts.find((p) => !targetUsed.has(p.label)) ??
        targetPorts.find((p) => p.label === 'P' || p.label === 'A') ??
        targetPorts[0];

      if (preferredTargetPort) {
        const wire = buildOrthogonalConnection(
          comp,
          supplyPort,
          targetComp,
          preferredTargetPort.label,
          nextComps,
          nextConns,
          gridSize
        );
        if (wire) {
          nextConns.push(wire);
          return {
            components: nextComps,
            connections: rebuildAllWires(nextComps, nextConns, gridSize),
            applied: true,
            summary: `Connected "${comp.name}" (${supplyPort}) to "${targetComp.name}" (${preferredTargetPort.label})`,
          };
        }
      }
    }

    // 2c. Floating actuator or double-acting cylinder with only 1 port wired
    if (
      (CYLINDER_TYPES.has(comp.type) || MOTOR_TYPES.has(comp.type)) &&
      (result.message.includes('is floating') ||
        result.message.includes('has only 1 port wired'))
    ) {
      const medium = inferPreferredMedium(nextComps, simMode, comp);
      const actuatorPorts = getComponentPorts(comp);
      const actuatorUsed = usedByComp.get(comp.id) ?? new Set<string>();
      const unwiredPorts = actuatorPorts.filter((p) => !actuatorUsed.has(p.label));

      // Prefer wiring to a directional valve in the same medium
      let valve = nextComps
        .filter(
          (c) =>
            c.id !== comp.id &&
            getComponentFluidMedium(c.type) === medium &&
            DIRECTIONAL_VALVE_TYPES.has(c.type)
        )
        .sort((a, b) => distanceBetweenComponents(comp, a) - distanceBetweenComponents(comp, b))[0];

      // Also locate or create a pressure source & return if no valve is present
      let source = nextComps
        .filter(
          (c) =>
            c.id !== comp.id &&
            getComponentFluidMedium(c.type) === medium &&
            PRESSURE_SOURCE_TYPES.has(c.type)
        )
        .sort((a, b) => distanceBetweenComponents(comp, a) - distanceBetweenComponents(comp, b))[0];

      if (!valve && !source) {
        const sourceType = medium === 'pneumatic' ? 'compressor' : 'gear_pump';
        source = createComponentInstance(
          sourceType,
          comp.x - 60,
          comp.y + 140,
          nextComps,
          gridSize
        );
        nextComps.push(source);
      }

      const addedWires: string[] = [];

      for (const port of unwiredPorts) {
        if (valve) {
          const valvePorts = getComponentPorts(valve);
          const valveUsed = getUsedPortsByComponent(nextConns).get(valve.id) ?? new Set<string>();
          const desiredLabel =
            port.label === 'B' || port.label === 'T' ? 'B' : 'A';
          const valvePort =
            valvePorts.find((vp) => vp.label === desiredLabel && !valveUsed.has(vp.label)) ??
            valvePorts.find((vp) => (vp.label === 'A' || vp.label === 'B') && !valveUsed.has(vp.label)) ??
            valvePorts.find((vp) => vp.label === desiredLabel) ??
            valvePorts.find((vp) => vp.label === 'A' || vp.label === 'B') ??
            valvePorts[0];
          if (valvePort) {
            const w = buildOrthogonalConnection(
              valve,
              valvePort.label,
              comp,
              port.label,
              nextComps,
              nextConns,
              gridSize
            );
            if (w) {
              nextConns.push(w);
              addedWires.push(`${comp.name}.${port.label} ↔ ${valve.name}.${valvePort.label}`);
              continue;
            }
          }
        }

        // If wiring first port (A/P) without valve, wire to pressure source; if second port (B/T), wire to return/exhaust
        if (port.label === 'A' || port.label === 'P' || actuatorUsed.size === 0) {
          if (source) {
            const sourcePort =
              getComponentPorts(source).find((p) => p.label === 'P')?.label ?? 'P';
            const w = buildOrthogonalConnection(
              source,
              sourcePort,
              comp,
              port.label,
              nextComps,
              nextConns,
              gridSize
            );
            if (w) {
              nextConns.push(w);
              addedWires.push(`${comp.name}.${port.label} ↔ ${source.name}.${sourcePort}`);
              actuatorUsed.add(port.label);
              continue;
            }
          }
        }

        // Second port (B / T) -> connect to return tank or exhaust silencer
        const sinkType = medium === 'pneumatic' ? 'silencer' : 'tank';
        let sink = nextComps.find((c) => c.type === sinkType);
        if (!sink) {
          sink = createComponentInstance(
            sinkType,
            comp.x + 80,
            comp.y + 140,
            nextComps,
            gridSize
          );
          nextComps.push(sink);
        }
        const sinkPort = getComponentPorts(sink)[0]?.label ?? 'T';
        const wSink = buildOrthogonalConnection(
          comp,
          port.label,
          sink,
          sinkPort,
          nextComps,
          nextConns,
          gridSize
        );
        if (wSink) {
          nextConns.push(wSink);
          addedWires.push(`${comp.name}.${port.label} ↔ ${sink.name}.${sinkPort}`);
        }
      }

      if (addedWires.length > 0) {
        return {
          components: nextComps,
          connections: rebuildAllWires(nextComps, nextConns, gridSize),
          applied: true,
          summary: `Wired actuator "${comp.name}": ${addedWires.join(', ')}`,
        };
      }
    }

    // 2d. Unwired or partially wired Directional Valve
    if (
      DIRECTIONAL_VALVE_TYPES.has(comp.type) &&
      (result.message.includes('is not wired') ||
        result.message.includes('needs at least supply (P) and actuator (A/B) ports wired'))
    ) {
      const medium = inferPreferredMedium(nextComps, simMode, comp);
      const valvePorts = getComponentPorts(comp);
      const valveUsed = usedByComp.get(comp.id) ?? new Set<string>();
      const addedWires: string[] = [];

      // 1) Wire P port to pressure source if unwired
      const pPort = valvePorts.find((p) => p.label === 'P');
      if (pPort && !valveUsed.has('P')) {
        let source = nextComps
          .filter(
            (c) =>
              c.id !== comp.id &&
              getComponentFluidMedium(c.type) === medium &&
              PRESSURE_SOURCE_TYPES.has(c.type)
          )
          .sort((a, b) => distanceBetweenComponents(comp, a) - distanceBetweenComponents(comp, b))[0];

        if (!source) {
          const sourceType = medium === 'pneumatic' ? 'compressor' : 'gear_pump';
          source = createComponentInstance(
            sourceType,
            comp.x - 40,
            comp.y + 120,
            nextComps,
            gridSize
          );
          nextComps.push(source);
        }
        const sourcePort =
          getComponentPorts(source).find((p) => p.label === 'P')?.label ?? 'P';
        const wP = buildOrthogonalConnection(
          source,
          sourcePort,
          comp,
          'P',
          nextComps,
          nextConns,
          gridSize
        );
        if (wP) {
          nextConns.push(wP);
          valveUsed.add('P');
          addedWires.push(`${comp.name}.P ↔ ${source.name}.${sourcePort}`);
        }
      }

      // 2) Wire work port A (and B if available) to nearest compatible actuator
      const aPort = valvePorts.find((p) => p.label === 'A');
      const bPort = valvePorts.find((p) => p.label === 'B');
      if (aPort && !valveUsed.has('A') && (!bPort || !valveUsed.has('B'))) {
        let actuator = nextComps
          .filter(
            (c) =>
              c.id !== comp.id &&
              getComponentFluidMedium(c.type) === medium &&
              (CYLINDER_TYPES.has(c.type) || MOTOR_TYPES.has(c.type))
          )
          .sort((a, b) => distanceBetweenComponents(comp, a) - distanceBetweenComponents(comp, b))[0];

        if (!actuator) {
          const actType =
            medium === 'pneumatic'
              ? bPort
                ? 'pneu_cylinder_double'
                : 'pneu_cylinder_single'
              : bPort
                ? 'cylinder_double'
                : 'cylinder_single';
          actuator = createComponentInstance(
            actType,
            comp.x,
            comp.y - 120,
            nextComps,
            gridSize
          );
          nextComps.push(actuator);
        }

        const actPorts = getComponentPorts(actuator);
        const actA = actPorts.find((p) => p.label === 'A' || p.label === 'P') ?? actPorts[0];
        if (actA) {
          const wA = buildOrthogonalConnection(
            comp,
            'A',
            actuator,
            actA.label,
            nextComps,
            nextConns,
            gridSize
          );
          if (wA) {
            nextConns.push(wA);
            valveUsed.add('A');
            addedWires.push(`${comp.name}.A ↔ ${actuator.name}.${actA.label}`);
          }
        }

        const actB = actPorts.find((p) => p.label === 'B');
        if (bPort && actB && !valveUsed.has('B')) {
          const wB = buildOrthogonalConnection(
            comp,
            'B',
            actuator,
            actB.label,
            nextComps,
            nextConns,
            gridSize
          );
          if (wB) {
            nextConns.push(wB);
            valveUsed.add('B');
            addedWires.push(`${comp.name}.B ↔ ${actuator.name}.${actB.label}`);
          }
        }
      }

      // 3) Wire T / R return port if still below 2 connections or hydraulic tank available
      const returnPort = valvePorts.find((p) => p.label === 'T' || p.label === 'R');
      if (returnPort && !valveUsed.has(returnPort.label)) {
        const sinkType = medium === 'pneumatic' ? 'silencer' : 'tank';
        let sink = nextComps.find((c) => c.type === sinkType);
        if (!sink && medium === 'hydraulic') {
          sink = createComponentInstance(
            'tank',
            comp.x + 70,
            comp.y + 120,
            nextComps,
            gridSize
          );
          nextComps.push(sink);
        }
        if (sink) {
          const sinkPort = getComponentPorts(sink)[0]?.label ?? 'T';
          const wT = buildOrthogonalConnection(
            comp,
            returnPort.label,
            sink,
            sinkPort,
            nextComps,
            nextConns,
            gridSize
          );
          if (wT) {
            nextConns.push(wT);
            addedWires.push(`${comp.name}.${returnPort.label} ↔ ${sink.name}.${sinkPort}`);
          }
        }
      }

      if (addedWires.length > 0) {
        return {
          components: nextComps,
          connections: rebuildAllWires(nextComps, nextConns, gridSize),
          applied: true,
          summary: `Wired directional valve "${comp.name}": ${addedWires.join(', ')}`,
        };
      }
    }

    // 2e. 3-wire Industrial Sensor missing + (24V), - (0V), or OUT
    if (isSensorResultMessage(comp.type, result.message)) {
      const sensorUsed = usedByComp.get(comp.id) ?? new Set<string>();
      const addedWires: string[] = [];

      // Wire '+' to +24V rail or DC supply
      if (!sensorUsed.has('+')) {
        let posSupply = nextComps.find(
          (c) => c.type === 'rail_24v' || c.type === 'dc_supply'
        );
        if (!posSupply) {
          posSupply = createComponentInstance(
            'rail_24v',
            comp.x,
            comp.y - 100,
            nextComps,
            gridSize
          );
          nextComps.push(posSupply);
        }
        const posPorts = getComponentPorts(posSupply);
        const posPort =
          posPorts.find((p) => p.label === '+' || p.label === 'T1')?.label ??
          posPorts[0]?.label ??
          'T1';
        const wPos = buildOrthogonalConnection(
          posSupply,
          posPort,
          comp,
          '+',
          nextComps,
          nextConns,
          gridSize
        );
        if (wPos) {
          nextConns.push(wPos);
          addedWires.push(`${posSupply.name}.${posPort} → ${comp.name}.+`);
        }
      }

      // Wire '-' to 0V rail or Ground
      if (!sensorUsed.has('-')) {
        let negSupply = nextComps.find(
          (c) => c.type === 'rail_0v' || c.type === 'ground' || c.type === 'dc_supply'
        );
        if (!negSupply) {
          negSupply = createComponentInstance(
            'rail_0v',
            comp.x,
            comp.y + 120,
            nextComps,
            gridSize
          );
          nextComps.push(negSupply);
        }
        const negPorts = getComponentPorts(negSupply);
        const negPort =
          negPorts.find((p) => p.label === '-' || p.label === 'T1' || p.label === 'G')?.label ??
          negPorts[0]?.label ??
          'T1';
        const wNeg = buildOrthogonalConnection(
          comp,
          '-',
          negSupply,
          negPort,
          nextComps,
          nextConns,
          gridSize
        );
        if (wNeg) {
          nextConns.push(wNeg);
          addedWires.push(`${comp.name}.- → ${negSupply.name}.${negPort}`);
        }
      }

      // Wire 'OUT' to nearest load (relay, solenoid, lamp, PLC input)
      if (!sensorUsed.has('OUT')) {
        let loadComp = nextComps.find(
          (c) =>
            c.id !== comp.id &&
            (c.type === 'relay' ||
              c.type === 'solenoid' ||
              c.type === 'lamp' ||
              c.type === 'plc_controller' ||
              c.type === 'plc_input_module')
        );
        if (!loadComp) {
          loadComp = createComponentInstance(
            'lamp',
            comp.x + 120,
            comp.y,
            nextComps,
            gridSize
          );
          nextComps.push(loadComp);

          // Also ground the new lamp's K port to 0V so the indicator loop is complete
          const zeroRail = nextComps.find(
            (c) => c.type === 'rail_0v' || c.type === 'ground'
          );
          if (zeroRail) {
            const zPort = getComponentPorts(zeroRail)[0]?.label ?? 'T1';
            const wLampGnd = buildOrthogonalConnection(
              loadComp,
              'K',
              zeroRail,
              zPort,
              nextComps,
              nextConns,
              gridSize
            );
            if (wLampGnd) nextConns.push(wLampGnd);
          }
        }

        const loadPorts = getComponentPorts(loadComp);
        const loadPort =
          loadPorts.find(
            (p) =>
              p.label === 'A' ||
              p.label === 'A1' ||
              p.label === 'I0.0' ||
              p.label === 'IN1'
          )?.label ??
          loadPorts[0]?.label ??
          'A';

        const wOut = buildOrthogonalConnection(
          comp,
          'OUT',
          loadComp,
          loadPort,
          nextComps,
          nextConns,
          gridSize
        );
        if (wOut) {
          nextConns.push(wOut);
          addedWires.push(`${comp.name}.OUT → ${loadComp.name}.${loadPort}`);
        }
      }

      if (addedWires.length > 0) {
        return {
          components: nextComps,
          connections: rebuildAllWires(nextComps, nextConns, gridSize),
          applied: true,
          summary: `Wired 3-wire sensor "${comp.name}": ${addedWires.join(', ')}`,
        };
      }
    }
  }

  return {
    components,
    connections,
    applied: false,
    summary: 'No automatic fix available for this diagnostic item',
  };
}

/**
 * Iteratively applies all available Smart Fixes across the circuit until no fixable
 * diagnostics remain (bounded to prevent infinite loops).
 */
export function applyAllSmartFixes(
  components: CircuitComponent[],
  connections: CircuitConnection[],
  simMode?: SimMode,
  gridSize = 20
): SmartFixBatchResult {
  let currentComps = components;
  let currentConns = connections;
  const summaries: string[] = [];
  const attemptedSignatures = new Set<string>();

  for (let pass = 0; pass < 24; pass += 1) {
    const diagnostics = validateCircuit(currentComps, currentConns, simMode ?? 'hydraulic');
    const fixable = diagnostics.find((d) => {
      if (!d.smartFix) return false;
      const sig = `${d.smartFix.id}:${d.message}`;
      return !attemptedSignatures.has(sig);
    });
    if (!fixable || !fixable.smartFix) break;

    const sig = `${fixable.smartFix.id}:${fixable.message}`;
    attemptedSignatures.add(sig);

    const stepResult = applySmartFix(
      currentComps,
      currentConns,
      fixable,
      simMode,
      gridSize
    );
    if (!stepResult.applied) {
      continue;
    }
    currentComps = stepResult.components;
    currentConns = stepResult.connections;
    summaries.push(stepResult.summary);
  }

  return {
    components: currentComps,
    connections: currentConns,
    fixedCount: summaries.length,
    summaries,
  };
}
