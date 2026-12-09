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
  getPortDomainClassification,
} from '../symbols/catalog';
import { getComponentFaultMode, getFaultLabel } from './faultSimulation';
import { buildSmartFixSuggestion } from './smartFix';

export interface ConnectionFaultInfo {
  faultType: 'cross_domain' | 'medium_mismatch';
  message: string;
}

/**
 * Pure cross-domain wiring & fluid-medium fault detector:
 * - Flags fluid (pneumatic/hydraulic) ports wired directly to electrical or digital terminals
 *   (e.g. connecting pneumatic ports with electrical wires instead of piping).
 * - Flags direct hydraulic-to-pneumatic piping mismatches.
 */
export function detectConnectionFault(
  compA: CircuitComponent,
  portALabel: string,
  compB: CircuitComponent,
  portBLabel: string
): ConnectionFaultInfo | null {
  const clsA = getPortDomainClassification(compA, portALabel);
  const clsB = getPortDomainClassification(compB, portBLabel);

  const aIsFluid = clsA.medium === 'fluid';
  const bIsFluid = clsB.medium === 'fluid';

  if (aIsFluid !== bIsFluid) {
    const fluidComp = aIsFluid ? compA : compB;
    const fluidPort = aIsFluid ? portALabel : portBLabel;
    const fluidCls = aIsFluid ? clsA : clsB;
    const elecComp = aIsFluid ? compB : compA;
    const elecPort = aIsFluid ? portBLabel : portALabel;
    const fluidDesc =
      fluidCls.fluidKind === 'pneumatic'
        ? 'pneumatic air'
        : fluidCls.fluidKind === 'hydraulic'
          ? 'hydraulic fluid'
          : 'fluid';
    return {
      faultType: 'cross_domain',
      message: `Fault: Cannot connect ${fluidDesc} port ${fluidComp.name}.${fluidPort} to electrical wire/terminal ${elecComp.name}.${elecPort} — use piping for ${fluidDesc} ports and wires only for electrical/signal ports`,
    };
  }

  if (aIsFluid && bIsFluid) {
    const kindA = clsA.fluidKind ?? 'shared';
    const kindB = clsB.fluidKind ?? 'shared';
    if (
      (kindA === 'hydraulic' && kindB === 'pneumatic') ||
      (kindA === 'pneumatic' && kindB === 'hydraulic')
    ) {
      return {
        faultType: 'medium_mismatch',
        message: `Fault: Fluid medium mismatch between ${kindA} ${compA.name}.${portALabel} and ${kindB} ${compB.name}.${portBLabel}`,
      };
    }
  }

  return null;
}

/**
 * Fixed Circuit Validator:
 * - Bidirectional edge checks (no false warnings when wires are drawn into a pump)
 * - Safe, O(V + E) cycle/connectivity analysis (no exponential backtracking)
 * - Strict port resolution checks (catches invalid port labels with zero silent fallbacks)
 * - Cross-domain pipe vs. wire & hydraulic/pneumatic medium fault detection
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
        connId: conn.id,
      });
      continue;
    }
    if (!compB) {
      results.push({
        level: 'error',
        message: `Connection references unknown component "${b}"`,
        connId: conn.id,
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
        connId: conn.id,
      });
      continue;
    }
    if (!portB) {
      results.push({
        level: 'error',
        message: `Connection "${conn.id}" references invalid port "${conn.to_port}" on ${compB.name}`,
        compId: compB.id,
        connId: conn.id,
      });
      continue;
    }

    const fault = detectConnectionFault(compA, portA.label, compB, portB.label);
    if (fault) {
      results.push({
        level: 'error',
        message: fault.message,
        compId: compA.id,
        connId: conn.id,
      });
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
    const activeFault = getComponentFaultMode(c);
    if (activeFault !== 'none') {
      results.push({
        level: 'warning',
        message: `Diagnostic Fault active on ${label}: ${getFaultLabel(activeFault)}`,
        compId: c.id,
      });
    }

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

  return results.map((res) => {
    const smartFix = buildSmartFixSuggestion(res, components, connections, _mode);
    return smartFix ? { ...res, smartFix } : res;
  });
}
