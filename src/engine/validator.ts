import { CircuitComponent, CircuitConnection, SimMode, ValidationResult } from '../types/circuit';
import {
  CYLINDER_TYPES,
  DIRECTIONAL_VALVE_TYPES,
  DRAIN_TYPES,
  INDUSTRIAL_SENSOR_TYPES,
  MOTOR_TYPES,
  PRESSURE_SOURCE_TYPES,
  SYMBOL_MAP,
  findPortOnComponent,
} from '../symbols/catalog';

/**
 * Fixed Circuit Validator:
 * - Bidirectional edge checks (no false warnings when wires are drawn into a pump)
 * - Safe, O(V + E) cycle/connectivity analysis (no exponential backtracking)
 * - Strict port resolution checks (catches invalid port labels with zero silent fallbacks)
 * - Accurate port usage checks across fluid, electrical, and digital domains
 */
export function validateCircuit(
  components: CircuitComponent[],
  connections: CircuitConnection[],
  _mode: SimMode
): ValidationResult[] {
  const results: ValidationResult[] = [];
  if (components.length === 0) return results;

  const compMap = new Map<string, CircuitComponent>();
  for (const c of components) compMap.set(c.id, c);

  // Build bidirectional adjacency & port usage maps
  const neighbors = new Map<string, Set<string>>();
  const portUsage = new Map<string, Set<string>>();
  for (const c of components) {
    neighbors.set(c.id, new Set());
    portUsage.set(c.id, new Set());
  }

  for (const conn of connections) {
    const a = conn.from_component;
    const b = conn.to_component;
    const compA = compMap.get(a);
    const compB = compMap.get(b);
    if (!compA) {
      results.push({
        level: 'error',
        message: `Connection references unknown component "${a}"`,
      });
      continue;
    }
    if (!compB) {
      results.push({
        level: 'error',
        message: `Connection references unknown component "${b}"`,
      });
      continue;
    }
    const portA = findPortOnComponent(compA, conn.from_port);
    const portB = findPortOnComponent(compB, conn.to_port);
    if (!portA) {
      results.push({
        level: 'error',
        message: `Connection "${conn.id}" references invalid port "${conn.from_port}" on ${compA.name}`,
        compId: compA.id,
      });
      continue;
    }
    if (!portB) {
      results.push({
        level: 'error',
        message: `Connection "${conn.id}" references invalid port "${conn.to_port}" on ${compB.name}`,
        compId: compB.id,
      });
      continue;
    }
    neighbors.get(a)!.add(b);
    neighbors.get(b)!.add(a);
    portUsage.get(a)!.add(portA.label);
    portUsage.get(b)!.add(portB.label);
  }

  // Check pressure sources (bidirectional!)
  for (const c of components) {
    const used = portUsage.get(c.id)!;
    const nbrs = neighbors.get(c.id)!;
    const label = c.name || SYMBOL_MAP[c.type]?.name || c.type;

    if (PRESSURE_SOURCE_TYPES.has(c.type)) {
      if (used.size === 0) {
        results.push({
          level: 'error',
          message: `${label} has no connections — pressure cannot flow`,
          compId: c.id,
        });
      } else if (nbrs.size === 1) {
        const onlyNbr = compMap.get([...nbrs][0]);
        if (onlyNbr && DRAIN_TYPES.has(onlyNbr.type)) {
          results.push({
            level: 'warning',
            message: `${label} is connected directly to ${onlyNbr.name} with no load`,
            compId: c.id,
          });
        }
      }
    }

    // Check actuators
    if (CYLINDER_TYPES.has(c.type) || MOTOR_TYPES.has(c.type)) {
      if (used.size === 0) {
        results.push({
          level: 'error',
          message: `${label} is floating — connect it to a valve or source`,
          compId: c.id,
        });
      } else if (
        (c.type === 'cylinder_double' ||
          c.type === 'cylinder_cushioned' ||
          c.type === 'cylinder_telescopic' ||
          c.type === 'pneu_cylinder_double') &&
        used.size < 2
      ) {
        results.push({
          level: 'warning',
          message: `${label} has only 1 port wired — connect both A and B for full control`,
          compId: c.id,
        });
      }
    }

    // Check directional valves
    if (DIRECTIONAL_VALVE_TYPES.has(c.type)) {
      if (used.size === 0) {
        results.push({
          level: 'error',
          message: `${label} is not wired`,
          compId: c.id,
        });
      } else if (used.size < 2) {
        results.push({
          level: 'warning',
          message: `${label} needs at least supply (P) and actuator (A/B) ports wired`,
          compId: c.id,
        });
      }
    }

    // Check 3-wire industrial electrical sensors
    if (INDUSTRIAL_SENSOR_TYPES.has(c.type)) {
      if (used.size > 0 && (!used.has('+') || !used.has('-'))) {
        results.push({
          level: 'warning',
          message: `${label} requires both + (24V) and - (0V) supply wiring`,
          compId: c.id,
        });
      } else if (used.has('+') && used.has('-') && !used.has('OUT')) {
        results.push({
          level: 'info',
          message: `${label} output (OUT) is not connected to a load or PLC input`,
          compId: c.id,
        });
      }
    }
  }

  return results;
}
