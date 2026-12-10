import {
  BISTABLE_VALVE_TYPES,
  CYLINDER_TYPES,
  DIRECTIONAL_VALVE_TYPES,
  HYDRAULIC_ONLY_TYPES,
  INDUSTRIAL_SENSOR_TYPES,
  INTERACTIVE_SWITCH_TYPES,
  LIMIT_SWITCH_TYPES,
  PNEUMATIC_ONLY_TYPES,
  PRESSURE_SOURCE_TYPES,
  SYMBOL_MAP,
  THREE_POS_VALVE_TYPES,
} from '../symbols/catalog';
import { CircuitComponent, SimulationSnapshot } from '../types/circuit';
import { LadderNode, PLCProgram } from './types';

export const PLC_DI_CHANNELS = [
  'I0.0',
  'I0.1',
  'I0.2',
  'I0.3',
  'I0.4',
  'I0.5',
  'I0.6',
  'I0.7',
  'I1.0',
  'I1.1',
  'I1.2',
  'I1.3',
  'I1.4',
  'I1.5',
  'I1.6',
  'I1.7',
] as const;

export const PLC_DO_CHANNELS = [
  'Q0.0',
  'Q0.1',
  'Q0.2',
  'Q0.3',
  'Q0.4',
  'Q0.5',
  'Q0.6',
  'Q0.7',
  'Q1.0',
  'Q1.1',
  'Q1.2',
  'Q1.3',
  'Q1.4',
  'Q1.5',
  'Q1.6',
  'Q1.7',
] as const;

export const PLC_MARKER_CHANNELS = [
  'M0.0',
  'M0.1',
  'M0.2',
  'M0.3',
  'M0.4',
  'M0.5',
  'M0.6',
  'M0.7',
  'M1.0',
  'M1.1',
  'M1.2',
  'M1.3',
  'M1.4',
  'M1.5',
  'M1.6',
  'M1.7',
] as const;

export interface PlcControllerIoChannelPools {
  inputChannels: readonly string[];
  outputChannels: readonly string[];
  controllerType: 'virtual' | 'plc_8i8o' | 'plc_16i16o';
}

/** Resolve the terminal capacity for the selected PLC workspace target. */
export function getPlcControllerIoChannelPools(
  components: readonly CircuitComponent[],
  controllerId?: string | null
): PlcControllerIoChannelPools {
  const controller = controllerId
    ? components.find((component) => component.id === controllerId)
    : undefined;
  const controllerType =
    controller?.type === 'plc_8i8o' || controller?.type === 'plc_16i16o'
      ? controller.type
      : 'virtual';
  const channelCount = controllerType === 'plc_8i8o' ? 8 : 16;
  return {
    inputChannels: PLC_DI_CHANNELS.slice(0, channelCount),
    outputChannels: PLC_DO_CHANNELS.slice(0, channelCount),
    controllerType,
  };
}

export type PhysicalIoDirection = 'DI' | 'DO';
export type PhysicalIoSlot = 'input' | 'extend' | 'retract' | 'coil';
export type PhysicalIoDomain = 'hydraulic' | 'pneumatic' | 'electrical';

export const PLC_ELECTRICAL_OUTPUT_TYPES = new Set([
  'solenoid',
  'lamp',
  'relay',
  'ssr_module',
  'relay_module',
  'vfd_drive',
  'lighting_controller',
  'buzzer',
  'led',
  'rgb_led',
  'dc_motor',
]);

export interface PhysicalIoDevice {
  key: string;
  compId: string;
  compName: string;
  compType: string;
  domain: PhysicalIoDomain;
  portName: string;
  category: string;
  direction: PhysicalIoDirection;
  slot: PhysicalIoSlot;
  addressProperty: 'plc_input' | 'plc_output' | 'plc_output_b';
  tagProperty: 'tag' | 'solenoid_a' | 'solenoid_b';
  deviceTag: string;
  explicitAddress: string;
  autoDefaultAddress: string;
  effectiveAddress: string;
  isLiveActive: boolean;
  liveDetail: string;
}

export interface ProgramAddressRef {
  rungIndex: number;
  rungId: string;
  nodeId: string;
  kind: LadderNode['kind'];
}

export function resolveIoDeviceDomain(comp: CircuitComponent): PhysicalIoDomain {
  const medium = String(comp.properties.medium ?? '').trim().toLowerCase();
  if (
    medium === 'pneumatic' ||
    PNEUMATIC_ONLY_TYPES.has(comp.type) ||
    comp.type.startsWith('pneu_') ||
    comp.type === 'compressor' ||
    comp.type === 'air_supply'
  ) {
    return 'pneumatic';
  }
  if (
    medium === 'hydraulic' ||
    HYDRAULIC_ONLY_TYPES.has(comp.type) ||
    comp.type.startsWith('hyd_') ||
    comp.type === 'pressure_switch' ||
    DIRECTIONAL_VALVE_TYPES.has(comp.type) ||
    PRESSURE_SOURCE_TYPES.has(comp.type)
  ) {
    return 'hydraulic';
  }
  return 'electrical';
}

export function isDualCoilValve(type: string): boolean {
  return THREE_POS_VALVE_TYPES.has(type) || BISTABLE_VALVE_TYPES.has(type);
}

export function normalizePlcBitAddress(raw: unknown): string {
  const s = String(raw ?? '').trim().toUpperCase();
  return /^[IQM]\d+\.\d+$/.test(s) ? s : '';
}

export type PlcIoAddressProperty = 'plc_input' | 'plc_output' | 'plc_output_b';
export type PlcControllerIoBinding = Partial<Record<PlcIoAddressProperty, string>>;
export type PlcControllerIoBindings = Record<string, PlcControllerIoBinding>;

export function parsePlcControllerIoBindings(raw: unknown): PlcControllerIoBindings {
  if (typeof raw !== 'string' || raw.length > 65536) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: PlcControllerIoBindings = {};
    for (const [controllerId, value] of Object.entries(parsed)) {
      if (!controllerId || !value || typeof value !== 'object' || Array.isArray(value)) continue;
      const record = value as Record<string, unknown>;
      const binding: PlcControllerIoBinding = {};
      for (const property of ['plc_input', 'plc_output', 'plc_output_b'] as const) {
        if (Object.prototype.hasOwnProperty.call(record, property)) {
          binding[property] = String(record[property] ?? '');
        }
      }
      result[controllerId] = binding;
    }
    return result;
  } catch {
    return {};
  }
}

/** Controller-scoped bindings override the legacy global address only after that
 * particular controller has explicitly configured the component slot. */
export function resolveControllerIoAddress(
  component: CircuitComponent,
  controllerId: string | undefined,
  addressProperty: PlcIoAddressProperty
): string {
  if (controllerId) {
    const bindings = parsePlcControllerIoBindings(component.properties.plc_io_bindings);
    const controllerBindings = bindings[controllerId];
    if (controllerBindings && Object.prototype.hasOwnProperty.call(controllerBindings, addressProperty)) {
      return normalizePlcBitAddress(controllerBindings[addressProperty]);
    }
  }
  return normalizePlcBitAddress(component.properties[addressProperty]);
}

export function buildControllerIoBindingsPatch(
  component: CircuitComponent,
  controllerId: string,
  updates: PlcControllerIoBinding
): Record<string, string> {
  const bindings = parsePlcControllerIoBindings(component.properties.plc_io_bindings);
  bindings[controllerId] = { ...(bindings[controllerId] ?? {}), ...updates };
  return { plc_io_bindings: JSON.stringify(bindings) };
}

/** Resolve an output address using controller-scoped bindings before legacy properties. */
function getOutputAddress(
  component: CircuitComponent,
  property: PlcIoAddressProperty,
  controllerId?: string
): string {
  return resolveControllerIoAddress(component, controllerId, property);
}

export function sanitizePlcTag(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_')
    .replace(/[^A-Z0-9_]/g, '')
    .replace(/^_+|_+$/g, '')
    .slice(0, 18);
}

function getInputCategory(type: string): string {
  if (INDUSTRIAL_SENSOR_TYPES.has(type)) {
    return SYMBOL_MAP[type]?.name ?? 'Industrial Sensor';
  }
  if (LIMIT_SWITCH_TYPES.has(type)) return 'Cylinder Reed Switch';
  if (type === 'pressure_switch') return 'Pressure Switch';
  if (type === 'estop_nc') return 'E-Stop (NC)';
  if (INTERACTIVE_SWITCH_TYPES.has(type)) return 'Operator Switch';
  return 'Input Device';
}

function isInputComponentActive(
  comp: CircuitComponent,
  snap: SimulationSnapshot | null | undefined
): boolean {
  const st = snap?.componentStates[comp.id];
  if (comp.type === 'estop_nc' || comp.type === 'switch_push_nc') {
    return !Boolean(comp.properties.actuated);
  }
  if (comp.type === 'switch_toggle' || comp.type === 'switch_push') {
    return Boolean(comp.properties.actuated);
  }
  if (comp.type === 'pressure_switch') {
    return st ? Boolean(st.open || st.actuated) : Boolean(comp.properties.actuated);
  }
  if (LIMIT_SWITCH_TYPES.has(comp.type)) {
    return st ? Boolean(st.actuated) : Boolean(comp.properties.actuated);
  }
  if (INDUSTRIAL_SENSOR_TYPES.has(comp.type)) {
    return st ? Boolean(st.actuated || st.open || st.energized) : Boolean(comp.properties.actuated);
  }
  return Boolean(comp.properties.actuated);
}

function getInputLiveDetail(
  comp: CircuitComponent,
  active: boolean,
  snap: SimulationSnapshot | null | undefined
): string {
  const st = snap?.componentStates[comp.id];
  if (comp.type === 'estop_nc') {
    return active ? 'Armed (24V)' : 'Pressed / Tripped';
  }
  if (INDUSTRIAL_SENSOR_TYPES.has(comp.type)) {
    const dist = st?.reading ?? Number(comp.properties.target_distance_mm ?? 0);
    return `${active ? 'Target ON' : 'Clear'} · ${dist.toFixed(0)}mm`;
  }
  if (comp.type === 'pressure_switch') {
    const bar = st?.reading ?? 0;
    return `${active ? 'Triggered' : 'Idle'} · ${bar.toFixed(1)} bar`;
  }
  if (LIMIT_SWITCH_TYPES.has(comp.type)) {
    return active ? 'Reed Closed' : 'Reed Open';
  }
  return active ? 'Closed (24V)' : 'Open (0V)';
}

/**
 * Enumerates all physical input/output schematic components eligible for PLC I/O mapping,
 * preserving exact explicit bindings and legacy auto-routed defaults.
 */
export function extractPhysicalIoDevices(
  components: CircuitComponent[],
  simSnapshot?: SimulationSnapshot | null,
  controllerId?: string
): PhysicalIoDevice[] {
  const devices: PhysicalIoDevice[] = [];

  const firstUnmappedSwitch = components.find(
    (c) =>
      (c.type === 'switch_toggle' || c.type === 'switch_push' || c.type === 'switch_push_nc') &&
      !resolveControllerIoAddress(c, controllerId, 'plc_input')
  );
  const firstUnmappedEstop = components.find(
    (c) =>
      c.type === 'estop_nc' &&
      !resolveControllerIoAddress(c, controllerId, 'plc_input')
  );

  // Explicit claims are scoped to the selected PLC so another controller's
  // assignments do not reserve or displace this controller's auto channels.
  const explicitInputClaims = new Set<string>();
  for (const c of components) {
    const addr = resolveControllerIoAddress(c, controllerId, 'plc_input');
    if (addr) explicitInputClaims.add(addr);
  }

  let autoSensorIdx = 4;
  const nextAutoSensorPin = (): string => {
    while (autoSensorIdx <= 7 && explicitInputClaims.has(`I0.${autoSensorIdx}`)) {
      autoSensorIdx++;
    }
    return autoSensorIdx <= 7 ? `I0.${autoSensorIdx++}` : '';
  };

  let assignedAutoHomeReed = false;
  let assignedAutoExtReed = false;

  const anyValveExplicit = components.some(
    (c) =>
      DIRECTIONAL_VALVE_TYPES.has(c.type) &&
      (Boolean(resolveControllerIoAddress(c, controllerId, 'plc_output')) ||
        Boolean(resolveControllerIoAddress(c, controllerId, 'plc_output_b')))
  );
  const firstValve = components.find((c) => DIRECTIONAL_VALVE_TYPES.has(c.type));

  for (const comp of components) {
    const st = simSnapshot?.componentStates[comp.id];

    // 1. Physical PLC Input Devices
    if (
      INDUSTRIAL_SENSOR_TYPES.has(comp.type) ||
      LIMIT_SWITCH_TYPES.has(comp.type) ||
      INTERACTIVE_SWITCH_TYPES.has(comp.type) ||
      comp.type === 'pressure_switch'
    ) {
      const explicit = resolveControllerIoAddress(comp, controllerId, 'plc_input');
      let autoDefault = '';
      if (!explicit) {
        if (firstUnmappedSwitch?.id === comp.id) {
          autoDefault = 'I0.0';
        } else if (firstUnmappedEstop?.id === comp.id) {
          autoDefault = 'I0.1';
        } else if (INDUSTRIAL_SENSOR_TYPES.has(comp.type)) {
          autoDefault = nextAutoSensorPin();
        } else if (LIMIT_SWITCH_TYPES.has(comp.type)) {
          const tagLow = String(comp.properties.tag ?? '').trim().toLowerCase();
          const trig = Number(comp.properties.trigger_pos ?? 0);
          if (!assignedAutoHomeReed && (tagLow === 'a0' || trig <= 0.1)) {
            autoDefault = 'I0.2';
            assignedAutoHomeReed = true;
          } else if (!assignedAutoExtReed && (tagLow === 'a1' || trig >= 0.9)) {
            autoDefault = 'I0.3';
            assignedAutoExtReed = true;
          }
        }
      }

      const active = isInputComponentActive(comp, simSnapshot);
      const fallbackTag =
        comp.type === 'estop_nc'
          ? 'E_STOP'
          : LIMIT_SWITCH_TYPES.has(comp.type)
            ? String(comp.properties.tag ?? 'a0')
            : INDUSTRIAL_SENSOR_TYPES.has(comp.type)
              ? String(comp.properties.tag ?? 'B1')
              : comp.type === 'pressure_switch'
                ? 'PS1'
                : 'START_PB';

      const domain = resolveIoDeviceDomain(comp);
      const portName = INDUSTRIAL_SENSOR_TYPES.has(comp.type)
        ? 'Signal Out (PNP/NPN)'
        : LIMIT_SWITCH_TYPES.has(comp.type)
          ? 'Reed Contact Port'
          : comp.type === 'pressure_switch'
            ? 'Pressure Switch Contact'
            : 'Switch Contact Port';

      devices.push({
        key: `${comp.id}:input`,
        compId: comp.id,
        compName: comp.name || SYMBOL_MAP[comp.type]?.name || comp.type,
        compType: comp.type,
        domain,
        portName,
        category: getInputCategory(comp.type),
        direction: 'DI',
        slot: 'input',
        addressProperty: 'plc_input',
        tagProperty: 'tag',
        deviceTag: String(comp.properties.tag ?? fallbackTag),
        explicitAddress: explicit,
        autoDefaultAddress: autoDefault,
        effectiveAddress: explicit || autoDefault,
        isLiveActive: active,
        liveDetail: getInputLiveDetail(comp, active, simSnapshot),
      });
      continue;
    }

    // 2. Directional Valves (Channel A Extend + optional Channel B Retract)
    if (DIRECTIONAL_VALVE_TYPES.has(comp.type)) {
      const valvePos = Number(
        st?.valvePos ?? comp.properties.valve_pos ?? (comp.properties.actuated ? 1 : 0)
      );
      const explicitA = resolveControllerIoAddress(comp, controllerId, 'plc_output');
      const autoA =
        !controllerId && !explicitA && !anyValveExplicit && firstValve?.id === comp.id
          ? 'Q0.0'
          : '';
      const domain = resolveIoDeviceDomain(comp);

      devices.push({
        key: `${comp.id}:extend`,
        compId: comp.id,
        compName: comp.name || SYMBOL_MAP[comp.type]?.name || comp.type,
        compType: comp.type,
        domain,
        portName: isDualCoilValve(comp.type) ? 'Coil A Port (Extend P→A)' : 'Solenoid Coil Port',
        category: isDualCoilValve(comp.type) ? 'Valve Coil A (Extend)' : 'Valve Solenoid',
        direction: 'DO',
        slot: 'extend',
        addressProperty: 'plc_output',
        tagProperty: 'solenoid_a',
        deviceTag: String(comp.properties.solenoid_a ?? 'Y1'),
        explicitAddress: explicitA,
        autoDefaultAddress: autoA,
        effectiveAddress: explicitA || autoA,
        isLiveActive: valvePos > 0,
        liveDetail: valvePos > 0 ? 'Shifted (P→A)' : 'Idle',
      });

      if (isDualCoilValve(comp.type)) {
        const explicitB = resolveControllerIoAddress(comp, controllerId, 'plc_output_b');
        const autoB =
          !controllerId && !explicitB && !anyValveExplicit && firstValve?.id === comp.id
            ? 'Q0.1'
            : '';

        devices.push({
          key: `${comp.id}:retract`,
          compId: comp.id,
          compName: comp.name || SYMBOL_MAP[comp.type]?.name || comp.type,
          compType: comp.type,
          domain,
          portName: 'Coil B Port (Retract P→B)',
          category: 'Valve Coil B (Retract)',
          direction: 'DO',
          slot: 'retract',
          addressProperty: 'plc_output_b',
          tagProperty: 'solenoid_b',
          deviceTag: String(comp.properties.solenoid_b ?? 'Y2'),
          explicitAddress: explicitB,
          autoDefaultAddress: autoB,
          effectiveAddress: explicitB || autoB,
          isLiveActive: valvePos < 0,
          liveDetail: valvePos < 0 ? 'Shifted (P→B)' : 'Idle',
        });
      }
      continue;
    }

    // 3. Electrical Actuators, Coils & Power/Control Modules
    if (PLC_ELECTRICAL_OUTPUT_TYPES.has(comp.type)) {
      const explicit = resolveControllerIoAddress(comp, controllerId, 'plc_output');
      const active = Boolean(st?.energized || st?.actuated || comp.properties.actuated);
      const category =
        comp.type === 'solenoid'
          ? 'Solenoid Coil'
          : comp.type === 'lamp' || comp.type === 'led' || comp.type === 'rgb_led'
            ? 'Indicator / LED'
            : comp.type === 'buzzer'
              ? 'Audible Buzzer'
              : comp.type === 'vfd_drive' || comp.type === 'dc_motor'
                ? 'Electric Motor / VFD'
                : comp.type === 'ssr_module' || comp.type === 'relay_module'
                  ? 'Relay / SSR Module'
                  : 'Control Relay';
      const portName =
        comp.type === 'vfd_drive'
          ? 'Run / Forward Control Port'
          : comp.type === 'dc_motor'
            ? 'Motor Drive Terminal (+)'
            : comp.type === 'ssr_module' || comp.type === 'relay_module'
              ? 'Control Input (IN)'
              : comp.type === 'lamp' || comp.type === 'led' || comp.type === 'rgb_led' || comp.type === 'buzzer'
                ? 'Anode / Supply Terminal'
                : 'Coil Terminal (A1)';
      const defaultTag =
        comp.type === 'solenoid'
          ? 'Y1'
          : comp.type === 'lamp' || comp.type === 'led' || comp.type === 'rgb_led'
            ? 'H1'
            : comp.type === 'buzzer'
              ? 'BZ1'
              : comp.type === 'dc_motor' || comp.type === 'vfd_drive'
                ? 'M1'
                : 'K1';

      devices.push({
        key: `${comp.id}:coil`,
        compId: comp.id,
        compName: comp.name || SYMBOL_MAP[comp.type]?.name || comp.type,
        compType: comp.type,
        domain: 'electrical',
        portName,
        category,
        direction: 'DO',
        slot: 'coil',
        addressProperty: 'plc_output',
        tagProperty: 'tag',
        deviceTag: String(comp.properties.tag ?? defaultTag),
        explicitAddress: explicit,
        autoDefaultAddress: '',
        effectiveAddress: explicit,
        isLiveActive: active,
        liveDetail: active ? 'Energized' : 'Off',
      });
      continue;
    }

    // 4. Pumps & Compressors (Motor Drive Output)
    if (PRESSURE_SOURCE_TYPES.has(comp.type)) {
      const explicit = resolveControllerIoAddress(comp, controllerId, 'plc_output');
      const running = comp.properties.running !== false;
      const isPneumaticSource = comp.type === 'compressor' || comp.type === 'air_supply';
      devices.push({
        key: `${comp.id}:coil`,
        compId: comp.id,
        compName: comp.name || SYMBOL_MAP[comp.type]?.name || comp.type,
        compType: comp.type,
        domain: isPneumaticSource ? 'pneumatic' : 'hydraulic',
        portName: isPneumaticSource ? 'Compressor Drive Port' : 'Pump Motor Starter Port',
        category: isPneumaticSource ? 'Air Supply' : 'Pump Drive',
        direction: 'DO',
        slot: 'coil',
        addressProperty: 'plc_output',
        tagProperty: 'tag',
        deviceTag: String(comp.properties.tag ?? 'M_PUMP'),
        explicitAddress: explicit,
        autoDefaultAddress: '',
        effectiveAddress: explicit,
        isLiveActive: running,
        liveDetail: running ? 'Running' : 'Stopped',
      });
    }
  }

  return devices;
}

/**
 * Walks all rungs in a PLCProgram to build cross-references for every used address (I/Q/M/T/C).
 */
export function extractProgramAddressUsage(
  program: PLCProgram
): Record<string, ProgramAddressRef[]> {
  const usage: Record<string, ProgramAddressRef[]> = {};

  const walk = (node: LadderNode, rungIndex: number, rungId: string) => {
    if (node.kind === 'SERIES') {
      for (const child of node.children) walk(child, rungIndex, rungId);
      return;
    }
    if (node.kind === 'PARALLEL') {
      for (const branch of node.branches) walk(branch, rungIndex, rungId);
      return;
    }
    if ('address' in node && node.address) {
      const clean = node.address.trim().toUpperCase();
      // Normalize timer/counter bit refs like T1.Q -> T1 for cross-ref grouping as well as exact
      const baseAddr = clean.replace(/\.(Q|DN|TT)$/i, '');
      const ref: ProgramAddressRef = {
        rungIndex,
        rungId,
        nodeId: node.id,
        kind: node.kind,
      };
      if (!usage[clean]) usage[clean] = [];
      usage[clean].push(ref);
      if (baseAddr !== clean) {
        if (!usage[baseAddr]) usage[baseAddr] = [];
        usage[baseAddr].push(ref);
      }
    }
  };

  program.rungs.forEach((rung, idx) => walk(rung.root, idx, rung.id));
  return usage;
}

/**
 * Returns a map of PLC addresses that currently have 2 or more physical components bound to them.
 */
export function detectIoAddressConflicts(
  devices: PhysicalIoDevice[]
): Record<string, PhysicalIoDevice[]> {
  const byAddr: Record<string, PhysicalIoDevice[]> = {};
  for (const dev of devices) {
    if (!dev.effectiveAddress) continue;
    if (!byAddr[dev.effectiveAddress]) byAddr[dev.effectiveAddress] = [];
    byAddr[dev.effectiveAddress].push(dev);
  }
  const conflicts: Record<string, PhysicalIoDevice[]> = {};
  for (const [addr, list] of Object.entries(byAddr)) {
    if (list.length > 1) {
      conflicts[addr] = list;
    }
  }
  return conflicts;
}

/**
 * Computes non-destructive property patches to auto-assign unassigned physical devices to free
 * I0.0–I0.7 / Q0.0–Q0.7 addresses and populates missing symbolTable aliases.
 */
export interface BuildAutoAssignIoPatchesOptions {
  controllerId?: string;
  components?: readonly CircuitComponent[];
}

export function buildAutoAssignIoPatches(
  devices: PhysicalIoDevice[],
  symbolTable: Record<string, string> = {},
  availableInputChannels: readonly string[] = PLC_DI_CHANNELS,
  availableOutputChannels: readonly string[] = PLC_DO_CHANNELS,
  options: BuildAutoAssignIoPatchesOptions = {}
): {
  compPatches: Record<string, Record<string, string>>;
  nextSymbolTable: Record<string, string>;
  assignedCount: number;
} {
  const usedDi = new Set<string>();
  const usedDo = new Set<string>();

  for (const d of devices) {
    if (!d.explicitAddress) continue;
    if (d.direction === 'DI') usedDi.add(d.explicitAddress);
    else usedDo.add(d.explicitAddress);
  }

  const compPatches: Record<string, Record<string, string>> = {};
  const scopedUpdates: Record<string, PlcControllerIoBinding> = {};
  const componentsById = new Map((options.components ?? []).map((component) => [component.id, component]));
  const nextSymbolTable: Record<string, string> = { ...symbolTable };
  let assignedCount = 0;

  for (const d of devices) {
    let targetAddr = d.explicitAddress;
    if (!targetAddr) {
      const pool = d.direction === 'DI' ? availableInputChannels : availableOutputChannels;
      const used = d.direction === 'DI' ? usedDi : usedDo;

      if (d.autoDefaultAddress && !used.has(d.autoDefaultAddress)) {
        targetAddr = d.autoDefaultAddress;
      } else {
        targetAddr = pool.find((ch) => !used.has(ch)) ?? '';
      }

      if (targetAddr) {
        used.add(targetAddr);
        if (options.controllerId) {
          const current = scopedUpdates[d.compId] ?? {};
          scopedUpdates[d.compId] = { ...current, [d.addressProperty]: targetAddr };
        } else {
          if (!compPatches[d.compId]) compPatches[d.compId] = {};
          compPatches[d.compId][d.addressProperty] = targetAddr;
        }
        assignedCount++;
      }
    }

    if (targetAddr && !nextSymbolTable[targetAddr]) {
      const candidate = sanitizePlcTag(d.deviceTag || d.compName);
      if (candidate) nextSymbolTable[targetAddr] = candidate;
    }
  }

  if (options.controllerId) {
    for (const [compId, updates] of Object.entries(scopedUpdates)) {
      const component = componentsById.get(compId);
      if (!component) continue;
      compPatches[compId] = buildControllerIoBindingsPatch(
        component,
        options.controllerId,
        updates
      );
    }
  }

  return { compPatches, nextSymbolTable, assignedCount };
}

/**
 * Syncs component tags (tag / solenoid_a / solenoid_b) into program.symbolTable for all mapped I/O.
 */
export function buildSyncTagsToSymbolTable(
  devices: PhysicalIoDevice[],
  symbolTable: Record<string, string> = {}
): { nextSymbolTable: Record<string, string>; syncedCount: number } {
  const nextSymbolTable: Record<string, string> = { ...symbolTable };
  let syncedCount = 0;

  for (const d of devices) {
    if (!d.effectiveAddress) continue;
    const tag = sanitizePlcTag(d.deviceTag || d.compName);
    if (!tag) continue;
    if (nextSymbolTable[d.effectiveAddress] !== tag) {
      nextSymbolTable[d.effectiveAddress] = tag;
      syncedCount++;
    }
  }

  return { nextSymbolTable, syncedCount };
}

/**
 * Computes real-time 24V/0V PLC input voltages from physical circuit components,
 * honoring explicit plc_input bindings (OR-combined when shared) with full backward
 * compatibility for legacy unmapped presets.
 */
export function resolveEffectivePlcInputs(
  components: CircuitComponent[],
  simSnapshot: SimulationSnapshot | null | undefined,
  controllerId?: string,
  availableInputPorts?: readonly string[]
): Record<string, number> {
  const primaryCyl = components.find((c) => CYLINDER_TYPES.has(c.type));
  const cylExt = primaryCyl ? (simSnapshot?.componentStates[primaryCyl.id]?.position ?? 0) : 0;

  const analogInputsV: Record<string, number> = controllerId
    ? {}
    : {
        'I0.0': 0,
        'I0.1': 24,
        'I0.2': cylExt <= 0.02 ? 24 : 0,
        'I0.3': cylExt >= 0.98 ? 24 : 0,
      };

  const available = availableInputPorts ? new Set(availableInputPorts) : null;
  const devices = extractPhysicalIoDevices(components, simSnapshot, controllerId);
  const pinContributions: Record<string, number[]> = {};

  for (const dev of devices) {
    if (
      dev.direction !== 'DI' ||
      !dev.effectiveAddress ||
      (available && !available.has(dev.effectiveAddress))
    ) continue;
    // Reed switches relying on auto defaults (no explicitAddress) preserve primaryCyl extension fallback
    if (!controllerId && LIMIT_SWITCH_TYPES.has(dev.compType) && !dev.explicitAddress && primaryCyl) {
      continue;
    }
    if (!pinContributions[dev.effectiveAddress]) {
      pinContributions[dev.effectiveAddress] = [];
    }
    pinContributions[dev.effectiveAddress].push(dev.isLiveActive ? 24 : 0);
  }

  for (const [pin, values] of Object.entries(pinContributions)) {
    analogInputsV[pin] = Math.max(...values);
  }

  return analogInputsV;
}

/**
 * Merges logical field-device inputs into a physical PLC's input image only
 * when the corresponding hardware terminal is not electrically wired.
 * Any wired terminal is authoritative, including a wired terminal currently at 0V.
 */
export function mergeLogicalPlcInputs(
  wiredInputVoltages: Record<string, number>,
  logicalInputVoltages: Record<string, number>,
  wiredInputChannels: ReadonlySet<string>
): Record<string, number> {
  const merged = { ...wiredInputVoltages };
  for (const [address, voltage] of Object.entries(logicalInputVoltages)) {
    if (!wiredInputChannels.has(address)) merged[address] = voltage;
  }
  return merged;
}

/**
 * Finds physical actuators claimed by more than one physical PLC.
 * Input sharing is allowed; one logical output actuator must have one owner.
 */
export function detectControllerOutputConflicts(
  components: CircuitComponent[]
): Record<string, string[]> {
  const controllerIds = components
    .filter((component) => component.type === 'plc_8i8o' || component.type === 'plc_16i16o')
    .map((component) => component.id);
  const ownersByDevice: Record<string, Set<string>> = {};

  for (const controllerId of controllerIds) {
    const devices = extractPhysicalIoDevices(components, undefined, controllerId);
    for (const device of devices) {
      if (device.direction !== 'DO' || !device.explicitAddress) continue;
      if (!ownersByDevice[device.compId]) ownersByDevice[device.compId] = new Set<string>();
      ownersByDevice[device.compId].add(controllerId);
    }
  }

  const conflicts: Record<string, string[]> = {};
  for (const [compId, owners] of Object.entries(ownersByDevice)) {
    if (owners.size > 1) conflicts[compId] = [...owners].sort();
  }
  return conflicts;
}

export interface PlcOutputComponentPatch {
  compId: string;
  patch: Record<string, number | string | boolean>;
}

/**
 * Computes minimal property updates needed to drive directional valves, solenoids, lamps, relays,
 * and pumps/compressors from PLC output voltages (Q0.0–Q0.7).
 */
export function resolvePlcOutputPatches(
  components: CircuitComponent[],
  outVoltages: Record<string, number>,
  controllerId?: string,
  availableOutputPorts?: readonly string[],
  includeUnchanged = false,
  blockedOutputComponentIds: ReadonlySet<string> = new Set()
): PlcOutputComponentPatch[] {
  const patches: PlcOutputComponentPatch[] = [];
  const available = availableOutputPorts ? new Set(availableOutputPorts) : null;
  const controllerOutputDevices = controllerId
    ? extractPhysicalIoDevices(components, undefined, controllerId).filter(
        (device) => device.direction === 'DO' && Boolean(device.effectiveAddress)
      )
    : [];
  const allMappedOutputAddresses = controllerId
    ? new Map(
        controllerOutputDevices.map((device) => [
          `${device.compId}:${device.addressProperty}`,
          device.effectiveAddress,
        ])
      )
    : null;
  const mappedOutputAddresses = controllerId
    ? new Map(
        controllerOutputDevices
          .filter(
            (device) =>
              !blockedOutputComponentIds.has(device.compId) &&
              (!available || available.has(device.effectiveAddress))
          )
          .map((device) => [
            `${device.compId}:${device.addressProperty}`,
            device.effectiveAddress,
          ])
      )
    : null;
  const getOutputAddress = (comp: CircuitComponent, property: PlcIoAddressProperty) =>
    controllerId
      ? mappedOutputAddresses?.get(`${comp.id}:${property}`) ?? ''
      : normalizePlcBitAddress(comp.properties[property]);
  const isHigh = (pin: string) => (pin ? (outVoltages[pin] ?? 0) >= 15 : false);

  // Track explicitly mapped solenoid coils so valves with matching solenoid_a/solenoid_b can follow
  const mappedSolenoidTags = new Set<string>();
  const energizedSolenoidTags = new Set<string>();
  for (const comp of components) {
    if (comp.type !== 'solenoid') continue;
    const pin = getOutputAddress(comp, 'plc_output');
    if (!pin) continue;
    const tag = String(comp.properties.tag ?? '').trim().toUpperCase();
    if (!tag) continue;
    mappedSolenoidTags.add(tag);
    if (isHigh(pin)) energizedSolenoidTags.add(tag);
  }

  const anyValveExplicit = components.some(
    (c) =>
      DIRECTIONAL_VALVE_TYPES.has(c.type) &&
      (Boolean(getOutputAddress(c, 'plc_output')) ||
        Boolean(getOutputAddress(c, 'plc_output_b')))
  );
  const firstValve = components.find((c) => DIRECTIONAL_VALVE_TYPES.has(c.type));

  for (const comp of components) {
    if (DIRECTIONAL_VALVE_TYPES.has(comp.type)) {
      const explicitA = getOutputAddress(comp, 'plc_output');
      const explicitB = getOutputAddress(comp, 'plc_output_b');
      const mappedAKey = `${comp.id}:plc_output`;
      const mappedBKey = `${comp.id}:plc_output_b`;
      const hasWiredMappedCoil =
        Boolean(controllerId && allMappedOutputAddresses?.has(mappedAKey) && !mappedOutputAddresses?.has(mappedAKey)) ||
        Boolean(controllerId && allMappedOutputAddresses?.has(mappedBKey) && !mappedOutputAddresses?.has(mappedBKey));
      // If either explicitly mapped valve coil is physically wired, let the
      // electrical/tag path own the whole valve rather than mixing a direct
      // logical spool command with a wired coil command.
      if (hasWiredMappedCoil) continue;
      const useLegacyDefault =
        !controllerId && !anyValveExplicit && firstValve?.id === comp.id;

      const pinA = explicitA || (useLegacyDefault ? 'Q0.0' : '');
      const pinB = explicitB || (useLegacyDefault && isDualCoilValve(comp.type) ? 'Q0.1' : '');

      const solATag = String(comp.properties.solenoid_a ?? '').trim().toUpperCase();
      const solBTag = String(comp.properties.solenoid_b ?? '').trim().toUpperCase();
      const linkedToMappedSolenoid =
        (solATag !== '' && mappedSolenoidTags.has(solATag)) ||
        (solBTag !== '' && mappedSolenoidTags.has(solBTag));

      if (!pinA && !pinB && !linkedToMappedSolenoid) continue;

      const y1 = isHigh(pinA) || (solATag !== '' && energizedSolenoidTags.has(solATag));
      const y2 = isHigh(pinB) || (solBTag !== '' && energizedSolenoidTags.has(solBTag));

      const curPos = Number(comp.properties.valve_pos ?? (comp.properties.actuated ? 1 : 0));
      let desiredPos = curPos;

      if (THREE_POS_VALVE_TYPES.has(comp.type)) {
        desiredPos = y1 && !y2 ? 1 : y2 && !y1 ? -1 : 0;
      } else if (BISTABLE_VALVE_TYPES.has(comp.type)) {
        if (y1 && !y2) desiredPos = 1;
        else if (y2 && !y1) desiredPos = 0;
      } else {
        desiredPos = y1 && !y2 ? 1 : 0;
      }

      if (includeUnchanged || curPos !== desiredPos) {
        patches.push({
          compId: comp.id,
          patch: { valve_pos: desiredPos, actuated: desiredPos !== 0 },
        });
      }
      continue;
    }

    if (PLC_ELECTRICAL_OUTPUT_TYPES.has(comp.type)) {
      const pin = getOutputAddress(comp, 'plc_output');
      if (!pin) continue;
      const desired = isHigh(pin);
      if (includeUnchanged || Boolean(comp.properties.actuated) !== desired) {
        patches.push({ compId: comp.id, patch: { actuated: desired } });
      }
      continue;
    }

    if (PRESSURE_SOURCE_TYPES.has(comp.type)) {
      const pin = getOutputAddress(comp, 'plc_output');
      if (!pin) continue;
      const desired = isHigh(pin);
      if (includeUnchanged || (comp.properties.running !== false) !== desired) {
        patches.push({ compId: comp.id, patch: { running: desired } });
      }
    }
  }

  return patches;
}


export interface PlcOutputDispatchHandlers {
  onDriveValve?: (compId: string, valvePos: number, actuated: boolean) => void;
  onDriveComponent?: (compId: string, patch: Record<string, number | string | boolean>) => void;
}

/**
 * Applies a resolved PLC output image to the linked schematic plant.
 * Component-level updates are preferred because they also cover electrical
 * actuators and power sources; the valve callback remains a compatibility fallback.
 */
export function dispatchPlcOutputImage(
  components: CircuitComponent[],
  outVoltages: Record<string, number>,
  handlers: PlcOutputDispatchHandlers
): PlcOutputComponentPatch[] {
  const patches = resolvePlcOutputPatches(components, outVoltages);
  for (const item of patches) {
    if (handlers.onDriveComponent) {
      handlers.onDriveComponent(item.compId, item.patch);
    } else if (handlers.onDriveValve && 'valve_pos' in item.patch) {
      handlers.onDriveValve(
        item.compId,
        Number(item.patch.valve_pos ?? 0),
        Boolean(item.patch.actuated)
      );
    }
  }
  return patches;
}
