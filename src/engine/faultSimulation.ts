import { CircuitComponent, ComponentFaultMode } from '../types/circuit';
import {
  AC_SOURCE_TYPES,
  CYLINDER_TYPES,
  DIRECTIONAL_VALVE_TYPES,
  DIODE_TYPES,
  ELECTRICAL_TYPES,
  INDUSTRIAL_SENSOR_TYPES,
  INTERACTIVE_SWITCH_TYPES,
  LIMIT_SWITCH_TYPES,
  MCU_TYPES,
  MOTOR_TYPES,
  PASSIVE_TYPES,
  PRESSURE_SOURCE_TYPES,
} from '../symbols/catalog';

export interface FaultOption {
  id: ComponentFaultMode;
  label: string;
  description: string;
}

const VALID_FAULTS = new Set<ComponentFaultMode>([
  'none',
  'open_circuit',
  'short_circuit',
  'stuck',
  'blocked',
  'leak',
]);

export function getComponentFaultMode(comp: Pick<CircuitComponent, 'properties'>): ComponentFaultMode {
  const raw = String(comp.properties.fault_mode ?? 'none').toLowerCase() as ComponentFaultMode;
  return VALID_FAULTS.has(raw) ? raw : 'none';
}

export function getFaultLabel(mode: ComponentFaultMode): string {
  switch (mode) {
    case 'open_circuit':
      return 'Open Circuit';
    case 'short_circuit':
      return 'Short Circuit';
    case 'stuck':
      return 'Stuck / Seized';
    case 'blocked':
      return 'Blocked / Clogged';
    case 'leak':
      return 'Internal Leak';
    default:
      return 'Normal (Healthy)';
  }
}

export function getFaultShortBadge(mode: ComponentFaultMode): string {
  switch (mode) {
    case 'open_circuit':
      return 'FAULT: OPEN';
    case 'short_circuit':
      return 'FAULT: SHORT';
    case 'stuck':
      return 'FAULT: STUCK';
    case 'blocked':
      return 'FAULT: BLOCKED';
    case 'leak':
      return 'FAULT: LEAK';
    default:
      return '';
  }
}

/**
 * Returns realistic FluidSIM-style diagnostic training fault options applicable to a component type.
 */
export function getAvailableFaultsForComponent(compType: string): FaultOption[] {
  const noneOpt: FaultOption = {
    id: 'none',
    label: 'Normal (No Fault)',
    description: 'Nominal component physics and connectivity.',
  };

  if (
    ELECTRICAL_TYPES.has(compType) &&
    !MCU_TYPES.has(compType) &&
    compType !== 'ground' &&
    compType !== 'rail_24v' &&
    compType !== 'rail_0v'
  ) {
    const opts: FaultOption[] = [noneOpt];

    if (
      compType === 'lamp' ||
      compType === 'led_indicator' ||
      compType === 'buzzer' ||
      compType === 'solenoid' ||
      compType === 'relay' ||
      PASSIVE_TYPES.has(compType) ||
      DIODE_TYPES.has(compType) ||
      compType === 'fuse' ||
      compType === 'circuit_breaker' ||
      INTERACTIVE_SWITCH_TYPES.has(compType) ||
      LIMIT_SWITCH_TYPES.has(compType) ||
      compType === 'relay_contact_no' ||
      compType === 'relay_contact_nc' ||
      INDUSTRIAL_SENSOR_TYPES.has(compType) ||
      compType === 'ssr_module'
    ) {
      opts.push({
        id: 'open_circuit',
        label: 'Open Coil / Broken Wire',
        description: 'Infinite impedance / broken contact; blocks electrical current flow.',
      });
    }

    if (
      compType === 'lamp' ||
      compType === 'led_indicator' ||
      compType === 'buzzer' ||
      compType === 'solenoid' ||
      compType === 'relay' ||
      PASSIVE_TYPES.has(compType) ||
      DIODE_TYPES.has(compType)
    ) {
      opts.push({
        id: 'short_circuit',
        label: 'Internal Short Circuit',
        description: 'Near-zero internal impedance (0.05 Ω); triggers surge & trips MCB/fuse.',
      });
    }

    if (
      INTERACTIVE_SWITCH_TYPES.has(compType) ||
      LIMIT_SWITCH_TYPES.has(compType) ||
      compType === 'relay_contact_no' ||
      compType === 'relay_contact_nc' ||
      compType === 'circuit_breaker'
    ) {
      opts.push({
        id: 'stuck',
        label: 'Welded / Stuck Contact',
        description: 'Contact freezes in its current mechanical state and ignores actuation.',
      });
    }

    if (
      AC_SOURCE_TYPES.has(compType) ||
      compType === 'dc_supply' ||
      compType === 'battery'
    ) {
      opts.push({
        id: 'open_circuit',
        label: 'Dead Output (Open Stage)',
        description: 'Supply output stage disconnected (0 V delivered).',
      });
    }

    return opts.length > 1 ? opts : [];
  }

  if (DIRECTIONAL_VALVE_TYPES.has(compType)) {
    return [
      noneOpt,
      {
        id: 'stuck',
        label: 'Spool Seized / Stuck',
        description: 'Spool locks in position and ignores manual or solenoid actuation.',
      },
      {
        id: 'blocked',
        label: 'Blocked Valve Gallery',
        description: 'All flow passages clogged (Kv = 0); pressure cannot pass.',
      },
      {
        id: 'leak',
        label: 'Internal Spool Leak',
        description: 'Worn spool lands bleed pressurized line fluid.',
      },
    ];
  }

  if (CYLINDER_TYPES.has(compType)) {
    return [
      noneOpt,
      {
        id: 'stuck',
        label: 'Piston Jammed / Seized',
        description: 'Rod mechanically seized; zero stroke velocity regardless of pressure.',
      },
      {
        id: 'leak',
        label: 'Worn Piston Seal Leak',
        description: 'Internal chamber bypass leak lowers net holding pressure & force.',
      },
    ];
  }

  if (PRESSURE_SOURCE_TYPES.has(compType)) {
    return [
      noneOpt,
      {
        id: 'blocked',
        label: 'Clogged Intake / Cavitation Block',
        description: 'Zero volumetric delivery (0 L/min) despite drive running.',
      },
      {
        id: 'leak',
        label: 'Internal Pump Slip / Leak',
        description: 'Severe volumetric efficiency loss (50% flow bleed).',
      },
    ];
  }

  if (
    MOTOR_TYPES.has(compType) ||
    compType === 'throttle' ||
    compType === 'one_way_flow_control' ||
    compType === 'check_valve' ||
    compType === 'pilot_check_valve' ||
    compType === 'relief_valve' ||
    compType === 'pressure_reducer' ||
    compType === 'air_service_unit' ||
    compType === 'filter'
  ) {
    return [
      noneOpt,
      {
        id: 'blocked',
        label: 'Clogged / Blocked Element',
        description: 'Flow passage completely obstructed (0 L/min).',
      },
      {
        id: 'leak',
        label: 'Internal Bypass Leak',
        description: 'Continuous internal pressure bleed across element.',
      },
    ];
  }

  return [];
}
