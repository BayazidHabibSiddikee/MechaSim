import { CircuitComponent, CircuitData } from '../../types/circuit';
import { SYMBOL_MAP } from '../../symbols/catalog';
import {
  ImportedNetComponentSpec,
  autoLayoutImportedElectricalCircuit,
  extractUnifiedEcadGraph,
  getComponentElectricalValue,
  parseEngineeringValue,
} from './ecadNetlist';

export interface SpiceElement {
  ref: string; // e.g., 'R1', 'V1', 'L_Y1'
  kind:
    | 'resistor'
    | 'capacitor'
    | 'inductor'
    | 'voltage_source'
    | 'current_source'
    | 'diode'
    | 'bjt'
    | 'mosfet'
    | 'switch_controlled'
    | 'subckt';
  nodes: string[]; // Net names connected to each pin (e.g., ['N001', '0'])
  value: string; // e.g., '10k', '24V'
}

export interface SpiceExportOptions {
  /** Model solenoid coils as realistic L (100mH) + series R (120 Ohm) for kickback & flyback diode simulation */
  inductiveSolenoidModel?: boolean;
  /** Include standard .MODEL cards for diodes/BJTs/MOSFETs */
  includeDeviceModels?: boolean;
}

export interface SpiceExportResult {
  content: string;
  filename: string;
  elementCount: number;
  netCount: number;
  filteredFluidCount: number;
}

export interface SpiceImportResult {
  circuit: CircuitData;
  elements: SpiceElement[];
  componentCount: number;
  connectionCount: number;
  warnings: string[];
}

const PREFIX_MAP: Record<string, SpiceElement['kind']> = {
  R: 'resistor',
  C: 'capacitor',
  L: 'inductor',
  V: 'voltage_source',
  I: 'current_source',
  D: 'diode',
  Q: 'bjt',
  M: 'mosfet',
  S: 'switch_controlled',
  X: 'subckt',
};

function sanitizeSpiceIdentifier(raw: string, fallback: string): string {
  const cleaned = raw.trim().replace(/[^A-Za-z0-9_]/g, '_');
  return cleaned || fallback;
}

function toSpiceNetName(rawNet: string | undefined, fallbackNode: string): string {
  if (!rawNet) return fallbackNode;
  const upper = rawNet.trim().toUpperCase();
  if (upper === 'GND' || upper === '0V' || upper === '0') return '0';
  return sanitizeSpiceIdentifier(rawNet, fallbackNode);
}

/**
 * Parses standard Multisim, LTspice, KiCad, and Proteus SPICE `.cir` / `.net` / `.txt` netlists.
 * Handles Windows CRLF, `*` comments, `.` directives, inline `;` comments, and `+` line continuations.
 */
export function parseSpiceNetlist(text: string): SpiceElement[] {
  const elements: SpiceElement[] = [];
  const rawLines = text.replace(/\r/g, '').split('\n');

  // Unfold SPICE `+` continuation lines
  const unfolded: string[] = [];
  for (const raw of rawLines) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('+') && unfolded.length > 0) {
      unfolded[unfolded.length - 1] += ` ${trimmed.slice(1).trim()}`;
    } else {
      unfolded.push(trimmed);
    }
  }

  for (let idx = 0; idx < unfolded.length; idx++) {
    // Strip inline comments starting with ;
    const line = unfolded[idx].split(';')[0].trim();
    // Skip empty lines, title/comment lines (*), and SPICE directives (.tran, .model, .end)
    if (!line || line.startsWith('*') || line.startsWith('.')) continue;

    const tokens = line.split(/\s+/);
    if (tokens.length < 4) continue;

    const ref = tokens[0];
    const prefix = ref[0].toUpperCase();
    const kind = PREFIX_MAP[prefix];
    if (!kind) continue;

    let nodeCount = 2;
    if (kind === 'bjt') nodeCount = 3;
    else if (kind === 'mosfet') nodeCount = tokens.length >= 6 ? 4 : 3;
    else if (kind === 'switch_controlled') nodeCount = tokens.length >= 6 ? 4 : 2;
    else if (kind === 'subckt') nodeCount = Math.max(2, tokens.length - 2);

    const actualNodeCount = Math.min(nodeCount, tokens.length - 2);
    const nodes = tokens.slice(1, 1 + actualNodeCount);
    const value = tokens.slice(1 + actualNodeCount).join(' ');
    elements.push({ ref, kind, nodes, value });
  }

  return elements;
}

/**
 * Exports a MechaSim electrical/PLC circuit into a Multisim / LTspice / SPICE3f5 `.cir` netlist.
 * Applies the Electro-Pneumatic Tag Boundary:
 * - Solenoid coils (Y1, Y2) -> inductive load L_Y1 (100mH) + series R_Y1 (120Ω)
 * - Reed/Limit switches (a0, a1) -> switch resistance/element labeled a0/a1
 * - PLC 8I/8O -> subcircuit X_PLC1 with explicit I0.0..I0.7, Q0.0..Q0.7, 24V, 0V pins
 */
export function exportCircuitToSpiceNetlist(
  circuit: CircuitData,
  options: SpiceExportOptions = {}
): SpiceExportResult {
  const inductiveSolenoid = options.inductiveSolenoidModel ?? true;
  const includeDeviceModels = options.includeDeviceModels ?? true;
  const graph = extractUnifiedEcadGraph(circuit);

  const lines: string[] = [
    `* ${graph.title} - Exported from MechaSim (MechaSim)`,
    `* Compatible with NI Multisim, LTspice, KiCad ngspice & Proteus SPICE`,
    `* Electrical/PLC components: ${graph.electricalComponents.length} | Filtered fluid parts: ${graph.filteredFluidCount}`,
  ];

  const elements: SpiceElement[] = [];
  let floatingSeq = 1;
  const counters = new Map<string, number>();
  const nextRef = (prefix: string, comp: CircuitComponent) => {
    const tag = String(comp.properties?.tag ?? '').trim();
    if (tag && /^[A-Za-z0-9_]+$/.test(tag)) {
      return `${prefix}_${tag}`;
    }
    const n = (counters.get(prefix) ?? 0) + 1;
    counters.set(prefix, n);
    return `${prefix}${n}`;
  };

  const netFor = (compId: string, portLabel: string): string => {
    const raw = graph.endpointToNetName.get(`${compId}::${portLabel}`);
    return toSpiceNetName(raw, `NC_${floatingSeq++}`);
  };

  let needsDiodeModel = false;
  let needsNpnModel = false;
  let needsNmosModel = false;
  let needsPlcSubckt = false;
  let has24VSource = false;

  for (const comp of graph.electricalComponents) {
    switch (comp.type) {
      case 'ground':
      case 'rail_0v':
        // Node '0' is implicitly global reference in SPICE
        break;

      case 'rail_24v': {
        if (!has24VSource) {
          has24VSource = true;
          const n = netFor(comp.id, 'T1');
          elements.push({
            ref: 'V_RAIL24',
            kind: 'voltage_source',
            nodes: [n === '0' ? 'VCC_24V' : n, '0'],
            value: 'DC 24V',
          });
        }
        break;
      }

      case 'dc_supply':
      case 'battery': {
        has24VSource = true;
        const v = Number(comp.properties?.voltage ?? 24);
        elements.push({
          ref: nextRef('V', comp),
          kind: 'voltage_source',
          nodes: [netFor(comp.id, '+'), netFor(comp.id, '-')],
          value: `DC ${v}V`,
        });
        break;
      }

      case 'ac_source':
      case 'function_generator': {
        elements.push({
          ref: nextRef('V', comp),
          kind: 'voltage_source',
          nodes: [netFor(comp.id, comp.type === 'ac_source' ? 'L' : '+'), netFor(comp.id, comp.type === 'ac_source' ? 'N' : '-')],
          value: getComponentElectricalValue(comp),
        });
        break;
      }

      case 'resistor':
      case 'potentiometer':
      case 'thermistor_ntc':
      case 'photoresistor_ldr': {
        elements.push({
          ref: nextRef('R', comp),
          kind: 'resistor',
          nodes: [netFor(comp.id, '1'), netFor(comp.id, '2')],
          value: getComponentElectricalValue(comp),
        });
        break;
      }

      case 'capacitor':
      case 'cap_electrolytic':
      case 'cap_variable': {
        const p1 = comp.type === 'cap_variable' ? '1' : '+';
        const p2 = comp.type === 'cap_variable' ? '2' : '-';
        elements.push({
          ref: nextRef('C', comp),
          kind: 'capacitor',
          nodes: [netFor(comp.id, p1), netFor(comp.id, p2)],
          value: getComponentElectricalValue(comp),
        });
        break;
      }

      case 'inductor': {
        elements.push({
          ref: nextRef('L', comp),
          kind: 'inductor',
          nodes: [netFor(comp.id, '1'), netFor(comp.id, '2')],
          value: getComponentElectricalValue(comp),
        });
        break;
      }

      case 'solenoid':
      case 'relay': {
        const p1 = comp.type === 'solenoid' ? 'A' : 'A1';
        const p2 = comp.type === 'solenoid' ? 'K' : 'A2';
        const nA = netFor(comp.id, p1);
        const nB = netFor(comp.id, p2);
        const tag = sanitizeSpiceIdentifier(
          String(comp.properties?.tag || (comp.type === 'solenoid' ? 'Y1' : 'K1')),
          'COIL'
        );
        const coilOhm = Number(comp.properties?.coil_resistance ?? 120);
        if (inductiveSolenoid) {
          const midNode = `N_${tag}_INT`;
          elements.push({
            ref: `R_${tag}`,
            kind: 'resistor',
            nodes: [nA, midNode],
            value: `${coilOhm}`,
          });
          elements.push({
            ref: `L_${tag}`,
            kind: 'inductor',
            nodes: [midNode, nB],
            value: '100m',
          });
        } else {
          elements.push({
            ref: `L_${tag}`,
            kind: 'inductor',
            nodes: [nA, nB],
            value: '100m',
          });
        }
        break;
      }

      case 'switch_push':
      case 'switch_push_nc':
      case 'switch_toggle':
      case 'estop_nc':
      case 'limit_switch_no':
      case 'limit_switch_nc':
      case 'relay_contact_no':
      case 'relay_contact_nc': {
        const closed = Boolean(
          comp.properties?.closed ??
            (comp.type.endsWith('_nc') ? true : false)
        );
        elements.push({
          ref: nextRef('R', comp),
          kind: 'resistor',
          nodes: [netFor(comp.id, '1'), netFor(comp.id, '2')],
          value: closed ? '0.05' : '100Meg',
        });
        break;
      }

      case 'diode':
      case 'ideal_diode':
      case 'schottky_diode':
      case 'zener_diode':
      case 'led_indicator': {
        needsDiodeModel = true;
        elements.push({
          ref: nextRef('D', comp),
          kind: 'diode',
          nodes: [netFor(comp.id, 'A'), netFor(comp.id, 'K')],
          value: comp.type === 'led_indicator' ? 'DLED' : 'D1N4148',
        });
        break;
      }

      case 'lamp':
      case 'buzzer':
      case 'dc_motor': {
        const p1 = comp.type === 'dc_motor' ? '+' : 'A';
        const p2 = comp.type === 'dc_motor' ? '-' : 'K';
        elements.push({
          ref: nextRef('R', comp),
          kind: 'resistor',
          nodes: [netFor(comp.id, p1), netFor(comp.id, p2)],
          value: comp.type === 'dc_motor' ? '24' : '480',
        });
        break;
      }

      case 'npn_transistor':
      case 'pnp_transistor': {
        needsNpnModel = true;
        elements.push({
          ref: nextRef('Q', comp),
          kind: 'bjt',
          nodes: [netFor(comp.id, 'C'), netFor(comp.id, 'B'), netFor(comp.id, 'E')],
          value: comp.type === 'pnp_transistor' ? 'Q2N2907' : 'Q2N2222',
        });
        break;
      }

      case 'nmos_fet':
      case 'pmos_fet': {
        needsNmosModel = true;
        elements.push({
          ref: nextRef('M', comp),
          kind: 'mosfet',
          nodes: [
            netFor(comp.id, 'D'),
            netFor(comp.id, 'G'),
            netFor(comp.id, 'S'),
            netFor(comp.id, 'S'),
          ],
          value: comp.type === 'pmos_fet' ? 'IRF9540' : 'IRF540N',
        });
        break;
      }

      case 'plc_8i8o':
      case 'plc_16i16o': {
        const is16 = comp.type === 'plc_16i16o';
        if (!is16) needsPlcSubckt = true;
        const pinOrder = ['24V', '0V'];
        const count = is16 ? 16 : 8;
        for (let i = 0; i < count; i++) {
          pinOrder.push(`I${Math.floor(i / 8)}.${i % 8}`);
        }
        for (let i = 0; i < count; i++) {
          pinOrder.push(`Q${Math.floor(i / 8)}.${i % 8}`);
        }
        elements.push({
          ref: nextRef('X', comp),
          kind: 'subckt',
          nodes: pinOrder.map((p) => netFor(comp.id, p)),
          value: is16 ? 'MECHASIM_PLC_16I16O' : 'MECHASIM_PLC_8I8O',
        });
        break;
      }

      default: {
        const cat = SYMBOL_MAP[comp.type];
        if (cat && cat.ports.length >= 2) {
          elements.push({
            ref: nextRef('X', comp),
            kind: 'subckt',
            nodes: cat.ports.map((p) => netFor(comp.id, p.label)),
            value: sanitizeSpiceIdentifier(comp.type.toUpperCase(), 'BLOCK'),
          });
        }
        break;
      }
    }
  }

  for (const el of elements) {
    lines.push(`${el.ref} ${el.nodes.join(' ')} ${el.value}`);
  }

  if (includeDeviceModels) {
    if (needsDiodeModel) {
      lines.push('.MODEL D1N4148 D (IS=2.52E-9 RS=0.568 N=1.752 BV=100 IBV=100U)');
      lines.push('.MODEL DLED D (IS=1E-19 N=2.2 RS=4.0 BV=5)');
    }
    if (needsNpnModel) {
      lines.push('.MODEL Q2N2222 NPN (IS=14.34F BF=255.9 VAF=74.03 CJC=7.306P CJE=22.01P)');
      lines.push('.MODEL Q2N2907 PNP (IS=650.6E-18 BF=231.7 VAF=115.7 CJC=14.76P CJE=19.82P)');
    }
    if (needsNmosModel) {
      lines.push('.MODEL IRF540N NMOS (VTO=3.5 KP=20 RD=0.044 RS=0.01)');
      lines.push('.MODEL IRF9540 PMOS (VTO=-3.5 KP=12 RD=0.11 RS=0.02)');
    }
    if (needsPlcSubckt) {
      lines.push(
        '.SUBCKT MECHASIM_PLC_8I8O P24V P0V I00 I01 I02 I03 I04 I05 I06 I07 Q00 Q01 Q02 Q03 Q04 Q05 Q06 Q07',
        'R_PWR P24V P0V 1k',
        '.ENDS MECHASIM_PLC_8I8O'
      );
    }
  }

  lines.push('.TRAN 1m 200m', '.END');

  const safeName = graph.title.replace(/[^A-Za-z0-9_-]/g, '_') || 'MechaSim_Netlist';
  return {
    content: `${lines.join('\n')}\n`,
    filename: `${safeName}.cir`,
    elementCount: elements.length,
    netCount: graph.nets.length,
    filteredFluidCount: graph.filteredFluidCount,
  };
}

/**
 * Imports a Multisim / LTspice / Proteus SPICE `.cir` netlist into a clean, auto-laid-out
 * 2D MechaSim electrical schematic (mapping node `0` / `GND` automatically to ground).
 */
export function importSpiceNetlistToCircuit(
  netlistText: string,
  fallbackTitle = 'Imported SPICE Netlist'
): SpiceImportResult {
  const warnings: string[] = [];
  const firstLine = netlistText.replace(/\r/g, '').split('\n')[0]?.trim() ?? '';
  const title = firstLine.startsWith('*')
    ? firstLine.replace(/^\*+\s*/, '').trim() || fallbackTitle
    : fallbackTitle;

  const elements = parseSpiceNetlist(netlistText);
  const specs: ImportedNetComponentSpec[] = [];

  elements.forEach((el, idx) => {
    const id = `spice_${idx + 1}`;
    const n0 = el.nodes[0] ?? 'N1';
    const n1 = el.nodes[1] ?? '0';
    const n2 = el.nodes[2] ?? '0';

    if (el.kind === 'resistor') {
      const ohm = Math.max(1, parseEngineeringValue(el.value, 1000));
      specs.push({
        id,
        ref: `${el.ref} (${el.value})`,
        type: 'resistor',
        properties: { resistance_ohm: ohm },
        pinNets: [
          { portLabel: '1', netName: n0 },
          { portLabel: '2', netName: n1 },
        ],
      });
    } else if (el.kind === 'capacitor') {
      const farads = parseEngineeringValue(el.value, 10e-6);
      specs.push({
        id,
        ref: `${el.ref} (${el.value})`,
        type: 'capacitor',
        properties: { capacitance_uf: Number((farads * 1e6).toPrecision(4)) },
        pinNets: [
          { portLabel: '+', netName: n0 },
          { portLabel: '-', netName: n1 },
        ],
      });
    } else if (el.kind === 'inductor') {
      const isSolenoid = /y\d+|sol/i.test(el.ref);
      if (isSolenoid) {
        specs.push({
          id,
          ref: el.ref,
          type: 'solenoid',
          properties: { tag: el.ref.replace(/^L_?/i, '') || 'Y1' },
          pinNets: [
            { portLabel: 'A', netName: n0 },
            { portLabel: 'K', netName: n1 },
          ],
        });
      } else {
        const henries = parseEngineeringValue(el.value, 10e-3);
        specs.push({
          id,
          ref: `${el.ref} (${el.value})`,
          type: 'inductor',
          properties: { inductance_mh: Number((henries * 1e3).toPrecision(4)) },
          pinNets: [
            { portLabel: '1', netName: n0 },
            { portLabel: '2', netName: n1 },
          ],
        });
      }
    } else if (el.kind === 'voltage_source') {
      const isAc = /sin|ac|pulse/i.test(el.value);
      if (isAc) {
        specs.push({
          id,
          ref: `${el.ref} (AC)`,
          type: 'ac_source',
          properties: { voltage_rms: 12, frequency_hz: 50 },
          pinNets: [
            { portLabel: 'L', netName: n0 },
            { portLabel: 'N', netName: n1 },
          ],
        });
      } else {
        const dcToken = el.value.replace(/^dc\s+/i, '').trim();
        const volts = Math.max(1, parseEngineeringValue(dcToken, 24));
        specs.push({
          id,
          ref: `${el.ref} (${volts}V)`,
          type: 'dc_supply',
          properties: { voltage: volts },
          pinNets: [
            { portLabel: '+', netName: n0 },
            { portLabel: '-', netName: n1 },
          ],
        });
      }
    } else if (el.kind === 'diode') {
      const isLed = /led/i.test(el.value) || /led/i.test(el.ref);
      specs.push({
        id,
        ref: `${el.ref} (${el.value})`,
        type: isLed ? 'led_indicator' : 'diode',
        properties: { model: el.value },
        pinNets: [
          { portLabel: 'A', netName: n0 },
          { portLabel: 'K', netName: n1 },
        ],
      });
    } else if (el.kind === 'bjt') {
      const isPnp = /pnp|2907|3906|557/i.test(el.value);
      specs.push({
        id,
        ref: `${el.ref} (${el.value})`,
        type: isPnp ? 'pnp_transistor' : 'npn_transistor',
        properties: { model: el.value },
        pinNets: [
          { portLabel: 'C', netName: n0 },
          { portLabel: 'B', netName: n1 },
          { portLabel: 'E', netName: n2 },
        ],
      });
    } else if (el.kind === 'mosfet') {
      const isPmos = /pmos|9540|9530/i.test(el.value);
      specs.push({
        id,
        ref: `${el.ref} (${el.value})`,
        type: isPmos ? 'pmos_fet' : 'nmos_fet',
        properties: { model: el.value },
        pinNets: [
          { portLabel: 'D', netName: n0 },
          { portLabel: 'G', netName: n1 },
          { portLabel: 'S', netName: n2 },
        ],
      });
    } else if (el.kind === 'switch_controlled') {
      specs.push({
        id,
        ref: el.ref,
        type: 'switch_push',
        properties: { tag: el.ref },
        pinNets: [
          { portLabel: '1', netName: n0 },
          { portLabel: '2', netName: n1 },
        ],
      });
    } else if (el.kind === 'subckt') {
      if (/plc/i.test(el.value) || /plc/i.test(el.ref)) {
        const is16 = /16i16o|16/i.test(el.value) || el.nodes.length > 20;
        const count = is16 ? 16 : 8;
        const plcPorts = ['24V', '0V'];
        for (let i = 0; i < count; i++) plcPorts.push(`I${Math.floor(i / 8)}.${i % 8}`);
        for (let i = 0; i < count; i++) plcPorts.push(`Q${Math.floor(i / 8)}.${i % 8}`);
        specs.push({
          id,
          ref: el.ref,
          type: is16 ? 'plc_16i16o' : 'plc_8i8o',
          properties: {},
          pinNets: el.nodes
            .slice(0, plcPorts.length)
            .map((net, i) => ({ portLabel: plcPorts[i], netName: net })),
        });
      } else {
        warnings.push(`Subcircuit ${el.ref} (${el.value}) mapped to generic 2-pin resistor block.`);
        specs.push({
          id,
          ref: `${el.ref} (${el.value})`,
          type: 'resistor',
          properties: { resistance_ohm: 1000, spiceSubckt: el.value },
          pinNets: [
            { portLabel: '1', netName: n0 },
            { portLabel: '2', netName: n1 },
          ],
        });
      }
    }
  });

  if (specs.length === 0) {
    warnings.push('No supported SPICE elements (R, C, L, V, D, Q, M, S, X) were found.');
  }

  const circuit = autoLayoutImportedElectricalCircuit(title, specs);

  return {
    circuit,
    elements,
    componentCount: circuit.components.length,
    connectionCount: circuit.connections.length,
    warnings,
  };
}
