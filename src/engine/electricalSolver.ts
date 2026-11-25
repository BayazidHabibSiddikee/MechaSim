import {
  CircuitComponent,
  CircuitConnection,
  ComponentSimState,
  SimulationSnapshot,
} from '../types/circuit';
import {
  CYLINDER_TYPES,
  DIGITAL_TYPES,
  ELECTRICAL_TYPES,
  INDUSTRIAL_SENSOR_TYPES,
  MCU_TYPES,
  findPortOnComponent,
} from '../symbols/catalog';
import {
  DEFAULT_PLC_PROGRAM,
  PLC_INPUT_PORTS,
  PLC_OUTPUT_PORTS,
  PlcScanMemory,
  executePlcScanCycle,
} from './plcEngine';
import {
  McuBoardType,
  McuOperatingMode,
  McuRuntimeMemory,
  executeMcuStep,
  getMcuBoardSpec,
} from './mcuEngine';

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

const DIGITAL_HIGH_THRESHOLD_V = 12;

const INDUCTIVE_MATERIAL_FACTOR: Record<string, number> = {
  steel: 1.0,
  ferrous: 1.0,
  aluminum: 0.4,
  copper: 0.35,
  brass: 0.45,
  plastic: 0.0,
};

const CAPACITIVE_MATERIAL_FACTOR: Record<string, number> = {
  water: 1.0,
  liquid: 1.0,
  steel: 1.0,
  glass: 0.85,
  wood: 0.65,
  plastic: 0.55,
};

export interface IndustrialSensorEval {
  detected: boolean;
  outputActive: boolean;
  effectiveRangeMm: number;
  targetDistanceMm: number;
  outputType: 'PNP' | 'NPN';
  contactMode: 'NO' | 'NC';
  supplyMinV: number;
}

/**
 * Computes target detection for inductive, capacitive, optical, and laser sensors:
 * - Supports manual target simulation (`properties.actuated`)
 * - Supports coupled fluid cylinder stroke position (`cylinder_tag`, `trigger_pos`, `tolerance`)
 * - Supports physical sensing distance with material/optical/setpoint & hysteresis curves
 */
export function evaluateIndustrialSensor(
  comp: CircuitComponent,
  allComponents: CircuitComponent[],
  states: Record<string, ComponentSimState>,
  wasDetected = false
): IndustrialSensorEval {
  const props = comp.properties;
  const outputType = String(props.output_type ?? 'PNP').toUpperCase() === 'NPN' ? 'NPN' : 'PNP';
  const contactMode = String(props.contact_mode ?? 'NO').toUpperCase() === 'NC' ? 'NC' : 'NO';
  const supplyMinV = Math.max(5, Number(props.supply_min_v ?? (comp.type === 'laser_sensor' ? 12 : 10)));
  const nomRange = Math.max(0.5, Number(props.sensing_range_mm ?? 8));
  const hystMm = Math.max(0, Number(props.hysteresis_mm ?? 0.8));
  const targetDistanceMm = Math.max(0, Number(props.target_distance_mm ?? nomRange * 2));

  let effectiveRangeMm = nomRange;
  if (comp.type === 'inductive_sensor') {
    const mat = String(props.target_material ?? 'steel').toLowerCase();
    const factor = INDUCTIVE_MATERIAL_FACTOR[mat] ?? 1.0;
    effectiveRangeMm = nomRange * factor;
  } else if (comp.type === 'capacitive_sensor') {
    const mat = String(props.target_material ?? 'water').toLowerCase();
    const matFactor = CAPACITIVE_MATERIAL_FACTOR[mat] ?? 0.7;
    const sens = Math.max(0.1, Math.min(1.5, Number(props.sensitivity ?? 100) / 100));
    effectiveRangeMm = nomRange * sens * matFactor;
  } else if (comp.type === 'optical_sensor') {
    const mode = String(props.optical_mode ?? 'diffuse').toLowerCase();
    if (mode === 'thru_beam') effectiveRangeMm = Math.max(nomRange, 2000);
    else if (mode === 'retroreflective') effectiveRangeMm = Math.max(nomRange, 1200);
  } else if (comp.type === 'laser_sensor') {
    const setpoint = Math.max(1, Number(props.setpoint_mm ?? 250));
    effectiveRangeMm = Math.min(nomRange, setpoint);
  }

  let detected = Boolean(props.actuated);

  // Linked cylinder proximity check when cylinder_tag matches a cylinder
  if (!detected) {
    const cylTag = String(props.cylinder_tag ?? '').trim().toUpperCase();
    if (cylTag) {
      const cylinders = allComponents.filter((c) => CYLINDER_TYPES.has(c.type));
      const matched = cylinders.find(
        (cyl) =>
          String(cyl.properties.tag ?? '').trim().toUpperCase() === cylTag ||
          cyl.name.trim().toUpperCase().includes(cylTag)
      );
      if (matched) {
        const pos = Math.max(0, Math.min(1, states[matched.id]?.position ?? 0));
        const triggerPos = Math.max(0, Math.min(1, Number(props.trigger_pos ?? 0.96)));
        const tol = Math.max(0.02, Math.min(0.25, Number(props.tolerance ?? 0.06)));
        if (Math.abs(pos - triggerPos) <= tol) {
          detected = true;
        }
      }
    }
  }

  // Distance + hysteresis threshold check
  if (!detected && effectiveRangeMm > 0) {
    const threshold = wasDetected ? effectiveRangeMm + hystMm : effectiveRangeMm;
    if (targetDistanceMm <= threshold) {
      detected = true;
    }
  }

  const outputActive = contactMode === 'NC' ? !detected : detected;
  return {
    detected,
    outputActive,
    effectiveRangeMm,
    targetDistanceMm,
    outputType,
    contactMode,
    supplyMinV,
  };
}

function evalAcWaveform(waveform: string, phaseRad: number): number {
  const w = waveform.toLowerCase();
  if (w === 'square') return Math.sin(phaseRad) >= 0 ? 1 : -1;
  if (w === 'triangle') return (2 / Math.PI) * Math.asin(Math.sin(phaseRad));
  return Math.sin(phaseRad);
}

/**
 * Multi-domain AC/DC electrical, reactive (C/L), instrumentation, power-electronics & digital logic solver:
 * - Closed-loop KCL nodal analysis with Norton companion models for C, L, diodes, bridge rectifiers & current sources
 * - Exact spanning-tree DFS branch current computation for wires, ammeters, wattmeters, multimeters & MCB breakers
 * - AC RMS/instantaneous dual tracking (1–10 Hz real-time wave steps; >10 Hz RMS steady + sub-cycle phase metadata)
 * - Input/Output/Loss power & efficiency (%) telemetry across every source, converter, motor relay, and load
 */
export function solveElectricalAndDigital(
  components: CircuitComponent[],
  connections: CircuitConnection[],
  compMap: Map<string, CircuitComponent>,
  states: Record<string, ComponentSimState>,
  connStates: SimulationSnapshot['connectionStates'],
  dt: number,
  triggeredLimitIds?: Set<string>,
  simTimeSec = 0
) {
  const elecComps = components.filter(
    (c) => ELECTRICAL_TYPES.has(c.type) || DIGITAL_TYPES.has(c.type) || c.type === 'pressure_switch'
  );
  if (elecComps.length === 0) return;

  // Collect electrical & digital connections
  const elecConns: Array<{ conn: CircuitConnection; u: string; v: string; domain: 'electrical' | 'digital' }> = [];
  for (const conn of connections) {
    const fc = compMap.get(conn.from_component);
    const tc = compMap.get(conn.to_component);
    if (!fc || !tc) continue;
    const isElecOrDig =
      ELECTRICAL_TYPES.has(fc.type) ||
      DIGITAL_TYPES.has(fc.type) ||
      ELECTRICAL_TYPES.has(tc.type) ||
      DIGITAL_TYPES.has(tc.type);
    if (!isElecOrDig) continue;
    const fp = findPortOnComponent(fc, conn.from_port);
    const tp = findPortOnComponent(tc, conn.to_port);
    if (!fp || !tp) continue;
    const u = `${fc.id}::${fp.label}`;
    const v = `${tc.id}::${tp.label}`;
    const isDig = DIGITAL_TYPES.has(fc.type) || DIGITAL_TYPES.has(tc.type);
    elecConns.push({ conn, u, v, domain: isDig ? 'digital' : 'electrical' });
  }

  const normalizeTag = (raw: unknown, fallback: string) =>
    String(raw ?? fallback).trim().toUpperCase();

  // Seed energized relay tags, SSRs, relay modules, industrial sensors & dynamic diode/bridge conduction state
  let energizedRelayTags = new Set<string>();
  let relayModuleActive = new Map<string, { ch1: boolean; ch2: boolean }>();
  const ssrActive = new Map<string, boolean>();
  const diodeConducting = new Map<string, boolean>();
  const sensorEvalMap = new Map<string, IndustrialSensorEval>();
  const sensorPoweredMap = new Map<string, boolean>();

  for (const c of elecComps) {
    if (c.type === 'relay' && states[c.id]?.energized) {
      energizedRelayTags.add(normalizeTag(c.properties.tag, 'K1'));
    } else if (c.type === 'relay_module') {
      relayModuleActive.set(c.id, {
        ch1: Boolean(states[c.id]?.plcOutputs?.K1),
        ch2: Boolean(states[c.id]?.plcOutputs?.K2),
      });
    } else if (c.type === 'ssr_module') {
      ssrActive.set(c.id, Boolean(states[c.id]?.energized));
    } else if (c.type === 'diode') {
      diodeConducting.set(c.id, Boolean(states[c.id]?.energized));
    } else if (INDUSTRIAL_SENSOR_TYPES.has(c.type)) {
      const ev = evaluateIndustrialSensor(c, components, states, Boolean(states[c.id]?.open));
      sensorEvalMap.set(c.id, ev);
      sensorPoweredMap.set(c.id, Boolean(states[c.id]?.voltage && (states[c.id]?.voltage ?? 0) >= ev.supplyMinV));
    }
  }

  const wiredPorts = new Set<string>();
  for (const ec of elecConns) {
    wiredPorts.add(ec.u);
    wiredPorts.add(ec.v);
  }

  // Helper to build conducting equipotential nets
  const buildNets = (
    activeRelayTags: Set<string>,
    poweredSensors: Map<string, boolean>,
    activeRelayModules: Map<string, { ch1: boolean; ch2: boolean }>,
    activeSsrs: Map<string, boolean>
  ) => {
    const uf = new UnionFind();
    const allPorts = new Set<string>();

    const register = (pk: string) => {
      uf.find(pk);
      allPorts.add(pk);
    };

    const GND_BUS = '__COMMON_GND__';
    const RAIL_24V_BUS = '__COMMON_24V__';
    let hasGround = false;
    let hasRail24V = false;
    const RAIL_TAPS = ['T1', 'T2', 'T3', 'T4'];

    for (const c of elecComps) {
      const k = (lbl: string) => `${c.id}::${lbl}`;
      if (c.type === 'dc_supply' || c.type === 'battery' || c.type === 'current_source') {
        register(k('+'));
        register(k('-'));
      } else if (c.type === 'ac_source') {
        register(k('L'));
        register(k('N'));
      } else if (c.type === 'three_phase_source') {
        register(k('L1'));
        register(k('L2'));
        register(k('L3'));
        register(k('N'));
      } else if (c.type === 'ground') {
        register(k('G'));
        uf.union(k('G'), GND_BUS);
        hasGround = true;
      } else if (c.type === 'rail_24v') {
        for (const t of RAIL_TAPS) {
          register(k(t));
          uf.union(k(t), RAIL_24V_BUS);
        }
        hasRail24V = true;
      } else if (c.type === 'rail_0v') {
        for (const t of RAIL_TAPS) {
          register(k(t));
          uf.union(k(t), GND_BUS);
        }
        hasGround = true;
      } else if (c.type === 'switch_toggle' || c.type === 'switch_push') {
        register(k('1'));
        register(k('2'));
        if (Boolean(c.properties.actuated)) {
          uf.union(k('1'), k('2'));
        }
      } else if (c.type === 'switch_push_nc' || c.type === 'estop_nc') {
        register(k('1'));
        register(k('2'));
        if (!Boolean(c.properties.actuated)) {
          uf.union(k('1'), k('2'));
        }
      } else if (c.type === 'limit_switch_no') {
        register(k('1'));
        register(k('2'));
        if (triggeredLimitIds?.has(c.id)) {
          uf.union(k('1'), k('2'));
        }
      } else if (c.type === 'limit_switch_nc') {
        register(k('1'));
        register(k('2'));
        if (!triggeredLimitIds?.has(c.id)) {
          uf.union(k('1'), k('2'));
        }
      } else if (INDUSTRIAL_SENSOR_TYPES.has(c.type)) {
        register(k('+'));
        register(k('-'));
        register(k('OUT'));
        const ev = sensorEvalMap.get(c.id);
        if (ev && poweredSensors.get(c.id) && ev.outputActive) {
          uf.union(ev.outputType === 'PNP' ? k('+') : k('-'), k('OUT'));
        }
      } else if (c.type === 'relay_contact_no') {
        register(k('1'));
        register(k('2'));
        if (activeRelayTags.has(normalizeTag(c.properties.tag, 'K1'))) {
          uf.union(k('1'), k('2'));
        }
      } else if (c.type === 'relay_contact_nc') {
        register(k('1'));
        register(k('2'));
        if (!activeRelayTags.has(normalizeTag(c.properties.tag, 'K1'))) {
          uf.union(k('1'), k('2'));
        }
      } else if (c.type === 'fuse') {
        register(k('1'));
        register(k('2'));
        if (!states[c.id]?.blown) {
          uf.union(k('1'), k('2'));
        }
      } else if (c.type === 'circuit_breaker') {
        register(k('1'));
        register(k('2'));
        const closed = c.properties.actuated !== false && !states[c.id]?.tripped;
        if (closed) {
          uf.union(k('1'), k('2'));
        }
      } else if (c.type === 'ammeter') {
        register(k('+'));
        register(k('-'));
        uf.union(k('+'), k('-'));
      } else if (c.type === 'multimeter') {
        register(k('+'));
        register(k('-'));
        const mmMode = String(c.properties.meter_mode ?? 'VOLTS').toUpperCase();
        if (mmMode === 'AMPS') {
          uf.union(k('+'), k('-'));
        }
      } else if (c.type === 'wattmeter') {
        register(k('IN+'));
        register(k('OUT+'));
        register(k('GND'));
        uf.union(k('IN+'), k('OUT+'));
      } else if (c.type === 'voltmeter') {
        register(k('+'));
        register(k('-'));
      } else if (
        c.type === 'lamp' ||
        c.type === 'led_indicator' ||
        c.type === 'buzzer' ||
        c.type === 'solenoid' ||
        c.type === 'diode'
      ) {
        register(k('A'));
        register(k('K'));
      } else if (c.type === 'relay') {
        register(k('A1'));
        register(k('A2'));
      } else if (c.type === 'resistor' || c.type === 'inductor') {
        register(k('1'));
        register(k('2'));
      } else if (c.type === 'potentiometer') {
        register(k('1'));
        register(k('W'));
        register(k('2'));
      } else if (c.type === 'capacitor') {
        register(k('+'));
        register(k('-'));
      } else if (c.type === 'bridge_rectifier') {
        register(k('AC1'));
        register(k('AC2'));
        register(k('+'));
        register(k('-'));
      } else if (c.type === 'vfd_drive') {
        for (const p of ['L1', 'N', 'IN', 'U', 'V']) register(k(p));
      } else if (c.type === 'buck_converter') {
        for (const p of ['IN+', 'GND', 'OUT+']) register(k(p));
      } else if (c.type === 'ssr_module') {
        for (const p of ['IN+', 'IN-', 'L1', 'T1']) register(k(p));
        if (activeSsrs.get(c.id)) {
          uf.union(k('L1'), k('T1'));
        }
      } else if (c.type === 'relay_module') {
        for (const p of ['VCC', 'GND', 'IN1', 'IN2', 'COM1', 'NO1', 'COM2', 'NO2']) {
          register(k(p));
        }
        const modState = activeRelayModules.get(c.id);
        if (modState?.ch1) uf.union(k('COM1'), k('NO1'));
        if (modState?.ch2) uf.union(k('COM2'), k('NO2'));
      } else if (c.type === 'pressure_switch') {
        register(k('S'));
      } else if (c.type === 'plc_8i8o') {
        register(k('24V'));
        register(k('0V'));
        for (const p of PLC_INPUT_PORTS) register(k(p));
        for (const p of PLC_OUTPUT_PORTS) register(k(p));
      } else if (MCU_TYPES.has(c.type)) {
        const spec = getMcuBoardSpec(c.type);
        if (spec) {
          for (const p of spec.powerPins) register(k(p));
          for (const p of spec.inputPins) register(k(p));
          for (const p of spec.outputPins) register(k(p));
        }
      } else if (DIGITAL_TYPES.has(c.type)) {
        for (const p of ['A', 'B', 'Y', 'IN', 'OUT', 'S', 'R', 'Q', 'I1', 'I2', 'Q1', 'Q2']) {
          register(k(p));
        }
      }
    }

    for (const ec of elecConns) {
      register(ec.u);
      register(ec.v);
      uf.union(ec.u, ec.v);
    }

    return { uf, allPorts, GND_BUS, RAIL_24V_BUS, hasGround, hasRail24V };
  };

  interface LinearBranch {
    compId: string;
    kind: string;
    portA: string;
    portB: string;
    resistanceOhm: number;
    /** Norton source pushing current into portA from portB: I(A->B) = g*(V_A - V_B) - iNorton */
    iNorton?: number;
  }

  let finalNodeVoltage = new Map<string, number>();
  let finalUf = new UnionFind();
  let finalBranches: LinearBranch[] = [];
  let finalClosedInternalEdges: Array<{ u: string; v: string; tag?: string }> = [];
  let shortDetectedOnSupply = new Set<string>();
  const acInfoMap = new Map<string, { instantV: number; rmsV: number; freqHz: number; phases?: { L1: number; L2: number; L3: number } }>();
  const dtEff = dt > 0 ? dt : 0.02;

  for (let pass = 0; pass < 5; pass++) {
    const { uf, allPorts, GND_BUS, RAIL_24V_BUS, hasGround, hasRail24V } = buildNets(
      energizedRelayTags,
      sensorPoweredMap,
      relayModuleActive,
      ssrActive
    );
    shortDetectedOnSupply = new Set<string>();

    const fixedVoltage = new Map<string, number>();
    const groundRoots = new Set<string>();

    if (hasGround) {
      groundRoots.add(uf.find(GND_BUS));
    }

    // Check direct short-circuits & establish reference ground roots
    for (const c of elecComps) {
      if (c.type === 'dc_supply' || c.type === 'battery') {
        const on = c.properties.running !== false;
        const vSupply = on ? Math.max(0, Number(c.properties.voltage ?? (c.type === 'battery' ? 12 : 24))) : 0;
        const posRoot = uf.find(`${c.id}::+`);
        const negRoot = uf.find(`${c.id}::-`);
        groundRoots.add(negRoot);

        if (on && vSupply > 0 && posRoot === negRoot) {
          const inlineFuses = elecComps.filter(
            (f) => f.type === 'fuse' && !states[f.id]?.blown && uf.find(`${f.id}::1`) === posRoot
          );
          const inlineBreakers = elecComps.filter(
            (b) =>
              b.type === 'circuit_breaker' &&
              b.properties.actuated !== false &&
              !states[b.id]?.tripped &&
              uf.find(`${b.id}::1`) === posRoot
          );
          if (inlineFuses.length > 0 || inlineBreakers.length > 0) {
            for (const f of inlineFuses) {
              states[f.id].blown = true;
              states[f.id].shortCircuit = true;
            }
            for (const b of inlineBreakers) {
              states[b.id].tripped = true;
              states[b.id].shortCircuit = true;
            }
            continue;
          } else {
            shortDetectedOnSupply.add(c.id);
          }
        }
      } else if (c.type === 'rail_24v') {
        const on = c.properties.running !== false;
        const vSupply = on ? Math.max(0, Number(c.properties.voltage ?? 24)) : 0;
        const posRoot = uf.find(RAIL_24V_BUS);
        if (on && vSupply > 0 && hasGround && posRoot === uf.find(GND_BUS)) {
          shortDetectedOnSupply.add(c.id);
        }
      } else if (c.type === 'ac_source') {
        const on = c.properties.running !== false;
        const vRms = on ? Math.max(0, Number(c.properties.voltage ?? 24)) : 0;
        const lRoot = uf.find(`${c.id}::L`);
        const nRoot = uf.find(`${c.id}::N`);
        // Ground N only when not wired to an isolated bridge rectifier negative DC terminal
        const hasBridgeOnAC = elecComps.some(
          (b) =>
            b.type === 'bridge_rectifier' &&
            (uf.find(`${b.id}::AC1`) === lRoot ||
              uf.find(`${b.id}::AC2`) === lRoot ||
              uf.find(`${b.id}::AC1`) === nRoot ||
              uf.find(`${b.id}::AC2`) === nRoot) &&
            uf.find(`${b.id}::-`) !== nRoot
        );
        if (!hasBridgeOnAC) {
          groundRoots.add(nRoot);
        }
        if (on && vRms > 0 && lRoot === nRoot) {
          shortDetectedOnSupply.add(c.id);
        }
      } else if (c.type === 'three_phase_source') {
        const on = c.properties.running !== false;
        const vLL = on ? Math.max(0, Number(c.properties.voltage ?? 400)) : 0;
        const nRoot = uf.find(`${c.id}::N`);
        groundRoots.add(nRoot);
        if (
          on &&
          vLL > 0 &&
          (uf.find(`${c.id}::L1`) === nRoot ||
            uf.find(`${c.id}::L2`) === nRoot ||
            uf.find(`${c.id}::L3`) === nRoot ||
            uf.find(`${c.id}::L1`) === uf.find(`${c.id}::L2`))
        ) {
          shortDetectedOnSupply.add(c.id);
        }
      } else if (c.type === 'current_source') {
        const negRoot = uf.find(`${c.id}::-`);
        groundRoots.add(negRoot);
      } else if (c.type === 'bridge_rectifier') {
        groundRoots.add(uf.find(`${c.id}::-`));
      } else if (c.type === 'buck_converter') {
        groundRoots.add(uf.find(`${c.id}::GND`));
      }
    }

    for (const gr of groundRoots) {
      fixedVoltage.set(gr, 0);
    }

    // Apply fixed DC, AC, 3-phase & controlled voltage sources
    for (const c of elecComps) {
      if (c.type === 'dc_supply' || c.type === 'battery') {
        const on = c.properties.running !== false;
        const vSupply = on ? Math.max(0, Number(c.properties.voltage ?? (c.type === 'battery' ? 12 : 24))) : 0;
        const posRoot = uf.find(`${c.id}::+`);
        if (on && vSupply > 0 && !shortDetectedOnSupply.has(c.id)) {
          fixedVoltage.set(posRoot, Math.max(fixedVoltage.get(posRoot) ?? 0, vSupply));
        }
      } else if (c.type === 'rail_24v') {
        const on = c.properties.running !== false;
        const vSupply = on ? Math.max(0, Number(c.properties.voltage ?? 24)) : 0;
        const posRoot = uf.find(RAIL_24V_BUS);
        if (hasRail24V && on && vSupply > 0 && !shortDetectedOnSupply.has(c.id)) {
          fixedVoltage.set(posRoot, Math.max(fixedVoltage.get(posRoot) ?? 0, vSupply));
        }
      } else if (c.type === 'ac_source') {
        const on = c.properties.running !== false;
        const vRms = on ? Math.max(0, Number(c.properties.voltage ?? 24)) : 0;
        const freqHz = Math.max(0.1, Number(c.properties.freq_hz ?? 50));
        const waveform = String(c.properties.waveform ?? 'sine');
        const peak = waveform === 'square' ? vRms : vRms * Math.SQRT2;
        const phaseRad = 2 * Math.PI * freqHz * simTimeSec;
        const instV = on ? peak * evalAcWaveform(waveform, phaseRad) : 0;
        acInfoMap.set(c.id, { instantV: instV, rmsV: vRms, freqHz });

        const lRoot = uf.find(`${c.id}::L`);
        const nRoot = uf.find(`${c.id}::N`);
        if (on && vRms > 0 && !shortDetectedOnSupply.has(c.id) && lRoot !== nRoot) {
          // Low frequency (<= 10 Hz): step instantaneous voltage directly so users watch live AC cycles!
          // High frequency (> 10 Hz mains): drive effective RMS potential for lamps/meters while Scope renders sub-cycle 50 Hz wave.
          const vDrive = freqHz <= 10 ? instV : vRms;
          const nV = fixedVoltage.get(nRoot) ?? 0;
          fixedVoltage.set(lRoot, nV + vDrive);
        }
      } else if (c.type === 'three_phase_source') {
        const on = c.properties.running !== false;
        const vLL = on ? Math.max(0, Number(c.properties.voltage ?? 400)) : 0;
        const vPhaseRms = vLL / Math.sqrt(3);
        const freqHz = Math.max(0.1, Number(c.properties.freq_hz ?? 50));
        const base = 2 * Math.PI * freqHz * simTimeSec;
        const peak = vPhaseRms * Math.SQRT2;
        const vL1 = on ? peak * Math.sin(base) : 0;
        const vL2 = on ? peak * Math.sin(base - (2 * Math.PI) / 3) : 0;
        const vL3 = on ? peak * Math.sin(base - (4 * Math.PI) / 3) : 0;
        acInfoMap.set(c.id, {
          instantV: vL1,
          rmsV: vPhaseRms,
          freqHz,
          phases: { L1: vL1, L2: vL2, L3: vL3 },
        });
        if (on && vLL > 0 && !shortDetectedOnSupply.has(c.id)) {
          const r1 = uf.find(`${c.id}::L1`);
          const r2 = uf.find(`${c.id}::L2`);
          const r3 = uf.find(`${c.id}::L3`);
          const rN = uf.find(`${c.id}::N`);
          if (freqHz <= 10) {
            if (r1 !== rN) fixedVoltage.set(r1, vL1);
            if (r2 !== rN) fixedVoltage.set(r2, vL2);
            if (r3 !== rN) fixedVoltage.set(r3, vL3);
          } else {
            if (r1 !== rN) fixedVoltage.set(r1, vPhaseRms);
            if (r2 !== rN) fixedVoltage.set(r2, vPhaseRms);
            if (r3 !== rN) fixedVoltage.set(r3, vPhaseRms);
          }
        }
      } else if (c.type === 'pressure_switch') {
        if (states[c.id]?.open) {
          const r = uf.find(`${c.id}::S`);
          if (!groundRoots.has(r)) {
            fixedVoltage.set(r, Math.max(fixedVoltage.get(r) ?? 0, 24));
          }
        }
      } else if (MCU_TYPES.has(c.type) && c.properties.auto_power !== false) {
        const spec = getMcuBoardSpec(c.type);
        if (spec) {
          const gndRoot = uf.find(`${c.id}::GND`);
          const r5 = uf.find(`${c.id}::5V`);
          const r3 = spec.powerPins.includes('3V3') ? uf.find(`${c.id}::3V3`) : null;
          if (r5 !== gndRoot && (!r3 || r3 !== gndRoot)) {
            groundRoots.add(gndRoot);
            fixedVoltage.set(gndRoot, 0);
            if (!groundRoots.has(r5)) {
              fixedVoltage.set(r5, Math.max(fixedVoltage.get(r5) ?? 0, 5.0));
            }
            if (r3 && !groundRoots.has(r3)) {
              fixedVoltage.set(r3, Math.max(fixedVoltage.get(r3) ?? 0, 3.3));
            }
          }
        }
      }
    }

    const applyDigitalOutputs = () => {
      for (const c of elecComps) {
        if (!DIGITAL_TYPES.has(c.type)) continue;
        const st = states[c.id];
        if (!st) continue;
        const drive = (portLbl: string, high: boolean, highV = 24) => {
          const r = uf.find(`${c.id}::${portLbl}`);
          if (groundRoots.has(r)) return;
          if (high) {
            fixedVoltage.set(r, Math.max(fixedVoltage.get(r) ?? 0, highV));
          } else if (!fixedVoltage.has(r)) {
            fixedVoltage.set(r, 0);
          }
        };
        if (c.type === 'plc_8i8o') {
          for (const outPort of PLC_OUTPUT_PORTS) {
            drive(outPort, Boolean(st.plcOutputs?.[outPort]), 24);
          }
        } else if (MCU_TYPES.has(c.type)) {
          const spec = getMcuBoardSpec(c.type);
          if (spec) {
            for (const outPin of spec.outputPins) {
              drive(outPin, Boolean(st.plcOutputs?.[outPin]), spec.logicVoltage);
            }
          }
        } else if (c.type === 'plc') {
          drive('Q1', Boolean(st.logicOut));
          drive('Q2', !Boolean(st.logicOut));
        } else if (c.type === 'sr_latch') {
          drive('Q', Boolean(st.logicOut));
        } else if (c.type === 'timer') {
          drive('OUT', Boolean(st.logicOut));
        } else {
          drive('Y', Boolean(st.logicOut));
        }
      }
    };

    if (pass > 0) {
      applyDigitalOutputs();
    }

    // Collect linear, reactive (C/L), semiconductor, meter, and module branches
    const branches: LinearBranch[] = [];
    const currentSourceClamps: Array<{ rootPos: string; rootNeg: string; maxV: number }> = [];

    for (const c of elecComps) {
      if (c.type === 'lamp') {
        branches.push({
          compId: c.id,
          kind: 'load',
          portA: `${c.id}::A`,
          portB: `${c.id}::K`,
          resistanceOhm: Math.max(0.5, Number(c.properties.resistance ?? 48)),
        });
      } else if (c.type === 'buzzer') {
        branches.push({
          compId: c.id,
          kind: 'load',
          portA: `${c.id}::A`,
          portB: `${c.id}::K`,
          resistanceOhm: Math.max(1, Number(c.properties.resistance ?? 120)),
        });
      } else if (c.type === 'solenoid') {
        branches.push({
          compId: c.id,
          kind: 'load',
          portA: `${c.id}::A`,
          portB: `${c.id}::K`,
          resistanceOhm: Math.max(0.5, Number(c.properties.resistance ?? 24)),
        });
      } else if (c.type === 'relay') {
        branches.push({
          compId: c.id,
          kind: 'load',
          portA: `${c.id}::A1`,
          portB: `${c.id}::A2`,
          resistanceOhm: Math.max(0.5, Number(c.properties.resistance ?? 120)),
        });
      } else if (c.type === 'resistor') {
        branches.push({
          compId: c.id,
          kind: 'resistor',
          portA: `${c.id}::1`,
          portB: `${c.id}::2`,
          resistanceOhm: Math.max(0.1, Number(c.properties.resistance ?? 100)),
        });
      } else if (c.type === 'potentiometer') {
        const rTotal = Math.max(1, Number(c.properties.resistance ?? 1000));
        const wiper = Math.max(0.01, Math.min(0.99, Number(c.properties.wiper_pct ?? 50) / 100));
        branches.push({
          compId: c.id,
          kind: 'pot_1w',
          portA: `${c.id}::1`,
          portB: `${c.id}::W`,
          resistanceOhm: Math.max(0.5, rTotal * (1 - wiper)),
        });
        branches.push({
          compId: c.id,
          kind: 'pot_w2',
          portA: `${c.id}::W`,
          portB: `${c.id}::2`,
          resistanceOhm: Math.max(0.5, rTotal * wiper),
        });
      } else if (c.type === 'capacitor') {
        const capF = Math.max(1e-7, Number(c.properties.capacitance_uf ?? 1000) * 1e-6);
        const esr = Math.max(0.05, Number(c.properties.esr_ohm ?? 0.2));
        const rEq = esr + dtEff / capF;
        const vPrev = states[c.id]?.capVoltage ?? 0;
        branches.push({
          compId: c.id,
          kind: 'capacitor',
          portA: `${c.id}::+`,
          portB: `${c.id}::-`,
          resistanceOhm: rEq,
          iNorton: vPrev / rEq,
        });
      } else if (c.type === 'inductor') {
        const indH = Math.max(1e-5, Number(c.properties.inductance_mh ?? 100) * 1e-3);
        const dcr = Math.max(0.2, Number(c.properties.dcr_ohm ?? 2));
        const rEq = dcr + indH / dtEff;
        const iPrev = states[c.id]?.indCurrentA ?? 0;
        branches.push({
          compId: c.id,
          kind: 'inductor',
          portA: `${c.id}::1`,
          portB: `${c.id}::2`,
          resistanceOhm: rEq,
          iNorton: -((indH / dtEff) * iPrev) / rEq,
        });
      } else if (c.type === 'diode') {
        const vf = Math.max(0.1, Number(c.properties.vf ?? 0.7));
        const vA = finalNodeVoltage.get(`${c.id}::A`) ?? 0;
        const vK = finalNodeVoltage.get(`${c.id}::K`) ?? 0;
        const cond = pass === 0 ? Boolean(diodeConducting.get(c.id)) : vA - vK >= vf - 0.02;
        diodeConducting.set(c.id, cond);
        if (cond) {
          const rOn = 0.5;
          branches.push({
            compId: c.id,
            kind: 'diode_on',
            portA: `${c.id}::A`,
            portB: `${c.id}::K`,
            resistanceOhm: rOn,
            iNorton: vf / rOn,
          });
        } else {
          branches.push({
            compId: c.id,
            kind: 'diode_off',
            portA: `${c.id}::A`,
            portB: `${c.id}::K`,
            resistanceOhm: 1e7,
          });
        }
      } else if (c.type === 'led_indicator') {
        const vf = Math.max(0.5, Number(c.properties.vf ?? 2.0));
        const rLed = Math.max(1, Number(c.properties.resistance ?? 220));
        const vA = finalNodeVoltage.get(`${c.id}::A`) ?? 0;
        const vK = finalNodeVoltage.get(`${c.id}::K`) ?? 0;
        const cond = pass === 0 ? Boolean(states[c.id]?.energized) : vA - vK >= vf;
        if (cond) {
          branches.push({
            compId: c.id,
            kind: 'led_on',
            portA: `${c.id}::A`,
            portB: `${c.id}::K`,
            resistanceOhm: rLed,
            iNorton: vf / rLed,
          });
        } else {
          branches.push({
            compId: c.id,
            kind: 'led_off',
            portA: `${c.id}::A`,
            portB: `${c.id}::K`,
            resistanceOhm: 1e7,
          });
        }
      } else if (c.type === 'bridge_rectifier') {
        const vf = Math.max(0.2, Number(c.properties.vf ?? 1.4));
        const vAc1 = finalNodeVoltage.get(`${c.id}::AC1`) ?? 0;
        const vAc2 = finalNodeVoltage.get(`${c.id}::AC2`) ?? 0;
        // Detect if connected to an AC source for peak/RMS bridge action
        const rAc1 = uf.find(`${c.id}::AC1`);
        const rAc2 = uf.find(`${c.id}::AC2`);
        let vAcPeak = Math.abs(vAc1 - vAc2);
        for (const src of elecComps) {
          if (src.type === 'ac_source' && src.properties.running !== false) {
            const rl = uf.find(`${src.id}::L`);
            const rn = uf.find(`${src.id}::N`);
            if ((rl === rAc1 && rn === rAc2) || (rl === rAc2 && rn === rAc1)) {
              const rms = Math.max(0, Number(src.properties.voltage ?? 24));
              const freq = Math.max(0.1, Number(src.properties.freq_hz ?? 50));
              if (freq > 10) {
                const hasCapOnDc = elecComps.some(
                  (cap) => cap.type === 'capacitor' && uf.find(`${cap.id}::+`) === uf.find(`${c.id}::+`)
                );
                vAcPeak = hasCapOnDc ? rms * Math.SQRT2 : rms * 0.9;
              }
            }
          }
        }
        const vDcEmf = Math.max(0, vAcPeak - vf);
        const vPlus = finalNodeVoltage.get(`${c.id}::+`) ?? 0;
        const vMinus = finalNodeVoltage.get(`${c.id}::-`) ?? 0;
        if (vDcEmf > 0 && (pass === 0 || vDcEmf >= vPlus - vMinus - 0.1)) {
          const rBridge = 1.0;
          branches.push({
            compId: c.id,
            kind: 'bridge_dc',
            portA: `${c.id}::+`,
            portB: `${c.id}::-`,
            resistanceOhm: rBridge,
            iNorton: vDcEmf / rBridge,
          });
        } else {
          branches.push({
            compId: c.id,
            kind: 'bridge_off',
            portA: `${c.id}::+`,
            portB: `${c.id}::-`,
            resistanceOhm: 1e6,
          });
        }
        // AC-side burden representing bridge load draw
        const rOutLoad = Math.max(5, Math.abs(vAcPeak) / Math.max(0.01, Math.abs((states[c.id]?.currentA ?? 0.05))));
        branches.push({
          compId: c.id,
          kind: 'bridge_ac',
          portA: `${c.id}::AC1`,
          portB: `${c.id}::AC2`,
          resistanceOhm: wiredPorts.has(`${c.id}::+`) ? Math.min(2000, rOutLoad) : 1e6,
        });
      } else if (c.type === 'current_source') {
        const on = c.properties.running !== false;
        const iTarget = on ? Math.max(0, Number(c.properties.current_a ?? 0.02)) : 0;
        const vComp = Math.max(1, Number(c.properties.voltage ?? 24));
        const rShunt = 1e5; // high output impedance
        branches.push({
          compId: c.id,
          kind: 'current_source',
          portA: `${c.id}::+`,
          portB: `${c.id}::-`,
          resistanceOhm: rShunt,
          iNorton: -iTarget, // injects +iTarget into '+' node
        });
        if (on) {
          currentSourceClamps.push({
            rootPos: uf.find(`${c.id}::+`),
            rootNeg: uf.find(`${c.id}::-`),
            maxV: vComp,
          });
        }
      } else if (c.type === 'voltmeter') {
        branches.push({
          compId: c.id,
          kind: 'voltmeter',
          portA: `${c.id}::+`,
          portB: `${c.id}::-`,
          resistanceOhm: 1e7,
        });
      } else if (c.type === 'multimeter') {
        const mmMode = String(c.properties.meter_mode ?? 'VOLTS').toUpperCase();
        if (mmMode === 'VOLTS' || mmMode === 'POWER') {
          branches.push({
            compId: c.id,
            kind: 'multimeter_v',
            portA: `${c.id}::+`,
            portB: `${c.id}::-`,
            resistanceOhm: 1e7,
          });
        } else if (mmMode === 'OHMS') {
          // Gentle 1 mA ohmmeter test current when unpowered
          branches.push({
            compId: c.id,
            kind: 'multimeter_ohm',
            portA: `${c.id}::+`,
            portB: `${c.id}::-`,
            resistanceOhm: 1e5,
            iNorton: -0.001,
          });
        }
      } else if (c.type === 'wattmeter') {
        branches.push({
          compId: c.id,
          kind: 'wattmeter_v',
          portA: `${c.id}::IN+`,
          portB: `${c.id}::GND`,
          resistanceOhm: 1e7,
        });
      } else if (c.type === 'buck_converter') {
        const vIn = (finalNodeVoltage.get(`${c.id}::IN+`) ?? 0) - (finalNodeVoltage.get(`${c.id}::GND`) ?? 0);
        const vTarget = Math.max(0.5, Number(c.properties.v_out ?? 12));
        const eta = Math.max(0.1, Math.min(1, Number(c.properties.efficiency ?? 92) / 100));
        if (vIn >= 3.0) {
          const vOutReg = Math.min(vIn, vTarget);
          const outRoot = uf.find(`${c.id}::OUT+`);
          if (!groundRoots.has(outRoot)) {
            fixedVoltage.set(outRoot, vOutReg);
          }
          // Reflected input burden based on last step output power / efficiency
          const pOutEst = Math.max(0.1, states[c.id]?.outputPowerW ?? 0.2);
          const pInEst = pOutEst / eta;
          const rInRefl = Math.min(5000, Math.max(5, (vIn * vIn) / pInEst));
          branches.push({
            compId: c.id,
            kind: 'buck_in',
            portA: `${c.id}::IN+`,
            portB: `${c.id}::GND`,
            resistanceOhm: rInRefl,
          });
        }
      } else if (c.type === 'vfd_drive') {
        const l1Wired = wiredPorts.has(`${c.id}::L1`);
        const vL1 = finalNodeVoltage.get(`${c.id}::L1`) ?? 0;
        const vN = finalNodeVoltage.get(`${c.id}::N`) ?? 0;
        const inWired = wiredPorts.has(`${c.id}::IN`);
        const vIn = finalNodeVoltage.get(`${c.id}::IN`) ?? 0;
        const powered = l1Wired ? Math.abs(vL1 - vN) >= 12 : c.properties.auto_power !== false;
        const runEnabled = inWired ? vIn - vN >= 3.0 : true;
        if (powered) {
          branches.push({
            compId: c.id,
            kind: 'vfd_in',
            portA: `${c.id}::L1`,
            portB: `${c.id}::N`,
            resistanceOhm: runEnabled ? 120 : 2500,
          });
        }
        if (powered && runEnabled) {
          const vBase = Math.max(1, Number(c.properties.voltage ?? 230));
          const freq = Math.max(1, Math.min(200, Number(c.properties.freq_hz ?? 50)));
          const eta = Math.max(0.1, Math.min(1, Number(c.properties.efficiency ?? 96) / 100));
          // V/f scalar drive output scaled gently by efficiency
          const vOutRms = vBase * Math.min(1, freq / 50) * Math.sqrt(eta);
          const phaseRad = 2 * Math.PI * freq * simTimeSec;
          const vInst = vOutRms * Math.SQRT2 * Math.sin(phaseRad);
          const vDrive = freq <= 10 ? vInst : vOutRms;
          const rV = uf.find(`${c.id}::V`);
          const rU = uf.find(`${c.id}::U`);
          groundRoots.add(rV);
          fixedVoltage.set(rV, 0);
          if (rU !== rV) {
            fixedVoltage.set(rU, vDrive);
          }
          acInfoMap.set(c.id, { instantV: vInst, rmsV: vOutRms, freqHz: freq });
        }
      } else if (c.type === 'ssr_module') {
        branches.push({
          compId: c.id,
          kind: 'ssr_in',
          portA: `${c.id}::IN+`,
          portB: `${c.id}::IN-`,
          resistanceOhm: Math.max(50, Number(c.properties.resistance ?? 240)),
        });
      } else if (c.type === 'relay_module') {
        const optoR = Math.max(80, Number(c.properties.resistance ?? 240));
        if (wiredPorts.has(`${c.id}::IN1`)) {
          branches.push({
            compId: c.id,
            kind: 'load',
            portA: `${c.id}::IN1`,
            portB: `${c.id}::GND`,
            resistanceOhm: optoR,
          });
        }
        if (wiredPorts.has(`${c.id}::IN2`)) {
          branches.push({
            compId: c.id,
            kind: 'load',
            portA: `${c.id}::IN2`,
            portB: `${c.id}::GND`,
            resistanceOhm: optoR,
          });
        }
      }
    }

    // Build resistive + Norton adjacency between net roots for exact KCL + Ohm's law
    const netRoots = new Set<string>();
    for (const pk of allPorts) netRoots.add(uf.find(pk));

    const resAdj = new Map<string, Array<{ nbr: string; g: number }>>();
    const netIinj = new Map<string, number>();
    for (const b of branches) {
      const ra = uf.find(b.portA);
      const rb = uf.find(b.portB);
      if (ra === rb) continue;
      const g = 1 / b.resistanceOhm;
      if (!resAdj.has(ra)) resAdj.set(ra, []);
      if (!resAdj.has(rb)) resAdj.set(rb, []);
      resAdj.get(ra)!.push({ nbr: rb, g });
      resAdj.get(rb)!.push({ nbr: ra, g });
      if (b.iNorton) {
        netIinj.set(ra, (netIinj.get(ra) ?? 0) + b.iNorton);
        netIinj.set(rb, (netIinj.get(rb) ?? 0) - b.iNorton);
      }
    }

    // Solve nodal voltages via Gauss-Seidel (120 sweeps handles unequal divider ratios cleanly)
    const netV = new Map<string, number>();
    for (const nr of netRoots) {
      netV.set(nr, fixedVoltage.get(nr) ?? 0);
    }

    for (let iter = 0; iter < 120; iter++) {
      for (const nr of netRoots) {
        if (fixedVoltage.has(nr)) {
          netV.set(nr, fixedVoltage.get(nr)!);
          continue;
        }
        const edges = resAdj.get(nr);
        if (!edges || edges.length === 0) {
          netV.set(nr, 0);
          continue;
        }
        let sumGV = netIinj.get(nr) ?? 0;
        let sumG = 0;
        for (const e of edges) {
          sumGV += e.g * (netV.get(e.nbr) ?? 0);
          sumG += e.g;
        }
        if (sumG > 0) {
          netV.set(nr, sumGV / sumG);
        }
      }
      // Enforce current-source compliance ceiling
      for (const cs of currentSourceClamps) {
        if (fixedVoltage.has(cs.rootPos)) continue;
        const vNeg = netV.get(cs.rootNeg) ?? 0;
        const vPos = netV.get(cs.rootPos) ?? 0;
        if (vPos - vNeg > cs.maxV) {
          netV.set(cs.rootPos, vNeg + cs.maxV);
        } else if (vPos - vNeg < -cs.maxV) {
          netV.set(cs.rootPos, vNeg - cs.maxV);
        }
      }
    }

    // Evaluate Digital Logic Gates, PLC & Microcontrollers
    const isHigh = (compId: string, lbl: string) => {
      const r = uf.find(`${compId}::${lbl}`);
      return (netV.get(r) ?? 0) >= DIGITAL_HIGH_THRESHOLD_V;
    };

    for (const c of elecComps) {
      if (!DIGITAL_TYPES.has(c.type)) continue;
      const st = states[c.id];
      if (!st) continue;

      if (c.type === 'and_gate') {
        st.logicOut = isHigh(c.id, 'A') && isHigh(c.id, 'B');
      } else if (c.type === 'or_gate') {
        st.logicOut = isHigh(c.id, 'A') || isHigh(c.id, 'B');
      } else if (c.type === 'not_gate') {
        st.logicOut = !isHigh(c.id, 'A');
      } else if (c.type === 'nand_gate') {
        st.logicOut = !(isHigh(c.id, 'A') && isHigh(c.id, 'B'));
      } else if (c.type === 'nor_gate') {
        st.logicOut = !(isHigh(c.id, 'A') || isHigh(c.id, 'B'));
      } else if (c.type === 'xor_gate') {
        st.logicOut = isHigh(c.id, 'A') !== isHigh(c.id, 'B');
      } else if (c.type === 'sr_latch') {
        if (isHigh(c.id, 'R')) st.logicOut = false;
        else if (isHigh(c.id, 'S')) st.logicOut = true;
      } else if (c.type === 'timer') {
        const delay = Math.max(0.1, Number(c.properties.delay_s ?? 2.0));
        if (pass === 3) {
          if (isHigh(c.id, 'IN')) {
            st.timerAcc = Math.min(delay, (st.timerAcc ?? 0) + dt);
          } else {
            st.timerAcc = 0;
          }
        }
        st.logicOut = (st.timerAcc ?? 0) >= delay - 1e-4;
      } else if (c.type === 'plc') {
        const logicMode = String(c.properties.logic ?? 'AND').toUpperCase();
        const i1 = isHigh(c.id, 'I1');
        const i2 = isHigh(c.id, 'I2');
        st.logicOut = logicMode === 'OR' ? i1 || i2 : logicMode === 'XOR' ? i1 !== i2 : i1 && i2;
      } else if (c.type === 'plc_8i8o') {
        const v24Wired = elecConns.some((ec) => ec.u === `${c.id}::24V` || ec.v === `${c.id}::24V`);
        const v24 = netV.get(uf.find(`${c.id}::24V`)) ?? 0;
        const v0 = netV.get(uf.find(`${c.id}::0V`)) ?? 0;
        const powered = v24Wired ? v24 - v0 >= 15 : c.properties.auto_power !== false;
        const inputVoltages: Record<string, number> = {};
        for (const p of PLC_INPUT_PORTS) {
          inputVoltages[p] = netV.get(uf.find(`${c.id}::${p}`)) ?? 0;
        }
        const prevMem: PlcScanMemory | undefined = st.plcInputs
          ? {
              inputs: st.plcInputs,
              outputs: st.plcOutputs ?? {},
              markers: st.plcMarkers ?? {},
              timers: st.plcTimers ?? {},
              counters: st.plcCounters ?? {},
              scanCount: st.plcScanCount ?? 0,
            }
          : undefined;
        const programCode = String(c.properties.program ?? DEFAULT_PLC_PROGRAM);
        const nextMem = executePlcScanCycle(
          programCode,
          inputVoltages,
          prevMem,
          dt,
          powered,
          pass === 3 && dt > 0
        );
        st.plcInputs = nextMem.inputs;
        st.plcOutputs = nextMem.outputs;
        st.plcMarkers = nextMem.markers;
        st.plcTimers = nextMem.timers;
        st.plcCounters = nextMem.counters;
        st.plcScanCount = nextMem.scanCount;
        st.energized = powered;
        st.logicOut = Object.values(nextMem.outputs).some(Boolean);
      } else if (MCU_TYPES.has(c.type)) {
        const spec = getMcuBoardSpec(c.type as McuBoardType);
        if (spec) {
          const vGnd = netV.get(uf.find(`${c.id}::GND`)) ?? 0;
          const v5 = netV.get(uf.find(`${c.id}::5V`)) ?? 0;
          const v3 = spec.powerPins.includes('3V3') ? netV.get(uf.find(`${c.id}::3V3`)) ?? 0 : 0;
          const powerWired = wiredPorts.has(`${c.id}::5V`) || wiredPorts.has(`${c.id}::3V3`);
          const powered =
            c.properties.auto_power !== false
              ? true
              : powerWired && (v5 - vGnd >= 4.0 || v3 - vGnd >= 2.7);

          const inputVoltages: Record<string, number> = {};
          for (const pin of spec.inputPins) {
            inputVoltages[pin] = (netV.get(uf.find(`${c.id}::${pin}`)) ?? 0) - vGnd;
          }

          const prevMcuMem: McuRuntimeMemory | undefined = st.plcInputs
            ? {
                inputs: st.plcInputs,
                outputs: st.plcOutputs ?? {},
                timers: st.plcTimers ?? {},
                prevInputs: st.mcuMemory?.prevInputs ?? st.plcInputs,
                toggleStates: st.mcuMemory?.toggleStates ?? {},
                blinkAcc: st.mcuMemory?.blinkAcc ?? 0,
                scanCount: st.plcScanCount ?? 0,
              }
            : undefined;

          const nextMcuMem = executeMcuStep({
            boardType: spec.type,
            mode: (String(c.properties.mode ?? 'follow') as McuOperatingMode),
            program: String(c.properties.program ?? spec.defaultProgram),
            delayS: Number(c.properties.delay_s ?? 1.5),
            blinkHz: Number(c.properties.blink_hz ?? 1.0),
            inputVoltages,
            prevMem: prevMcuMem,
            prevOutputs: st.plcOutputs,
            dt,
            simTimeSec,
            powered,
            advanceState: pass === 3 && dt > 0,
          });

          st.plcInputs = nextMcuMem.inputs;
          st.plcOutputs = nextMcuMem.outputs;
          st.plcTimers = nextMcuMem.timers;
          st.plcScanCount = nextMcuMem.scanCount;
          st.mcuMemory = {
            prevInputs: nextMcuMem.prevInputs,
            toggleStates: nextMcuMem.toggleStates,
            blinkAcc: nextMcuMem.blinkAcc,
          };
          st.energized = powered;
          st.voltage = powered ? spec.logicVoltage : 0;
          st.logicOut = Object.values(nextMcuMem.outputs).some(Boolean);
        }
      }
    }

    // Re-check fuse & breaker overcurrent trips before final pass
    let protectionTripped = false;
    if (pass < 4) {
      for (const r of branches) {
        if (r.kind === 'voltmeter' || r.kind === 'multimeter_v' || r.kind === 'wattmeter_v') continue;
        const vA = netV.get(uf.find(r.portA)) ?? 0;
        const vB = netV.get(uf.find(r.portB)) ?? 0;
        const currentA = Math.abs((vA - vB) / r.resistanceOhm - (r.iNorton ?? 0));
        for (const f of elecComps) {
          if (f.type === 'fuse' && !states[f.id]?.blown) {
            const rating = Math.max(0.1, Number(f.properties.rating_a ?? 5));
            const fRoot = uf.find(`${f.id}::1`);
            if ((fRoot === uf.find(r.portA) || fRoot === uf.find(r.portB)) && currentA > rating) {
              states[f.id].blown = true;
              protectionTripped = true;
            }
          } else if (
            f.type === 'circuit_breaker' &&
            f.properties.actuated !== false &&
            !states[f.id]?.tripped
          ) {
            const rating = Math.max(0.1, Number(f.properties.rating_a ?? 6));
            const bRoot = uf.find(`${f.id}::1`);
            if ((bRoot === uf.find(r.portA) || bRoot === uf.find(r.portB)) && currentA > rating) {
              states[f.id].tripped = true;
              protectionTripped = true;
            }
          }
        }
      }
    }

    // Collect closed internal conducting edges (tagged for exact series meter/breaker current readout)
    const closedEdges: Array<{ u: string; v: string; tag?: string }> = [];
    for (const c of elecComps) {
      const k = (lbl: string) => `${c.id}::${lbl}`;
      if (c.type === 'ground') {
        closedEdges.push({ u: k('G'), v: GND_BUS });
      } else if (c.type === 'rail_24v') {
        closedEdges.push({ u: k('T1'), v: k('T2') }, { u: k('T2'), v: k('T3') }, { u: k('T3'), v: k('T4') });
      } else if (c.type === 'rail_0v') {
        closedEdges.push(
          { u: k('T1'), v: GND_BUS },
          { u: k('T2'), v: GND_BUS },
          { u: k('T3'), v: GND_BUS },
          { u: k('T4'), v: GND_BUS }
        );
      } else if (c.type === 'switch_toggle' || c.type === 'switch_push') {
        if (Boolean(c.properties.actuated)) closedEdges.push({ u: k('1'), v: k('2') });
      } else if (c.type === 'switch_push_nc' || c.type === 'estop_nc') {
        if (!Boolean(c.properties.actuated)) closedEdges.push({ u: k('1'), v: k('2') });
      } else if (c.type === 'limit_switch_no') {
        if (triggeredLimitIds?.has(c.id)) closedEdges.push({ u: k('1'), v: k('2') });
      } else if (c.type === 'limit_switch_nc') {
        if (!triggeredLimitIds?.has(c.id)) closedEdges.push({ u: k('1'), v: k('2') });
      } else if (INDUSTRIAL_SENSOR_TYPES.has(c.type)) {
        const ev = sensorEvalMap.get(c.id);
        if (ev && sensorPoweredMap.get(c.id) && ev.outputActive) {
          closedEdges.push({ u: ev.outputType === 'PNP' ? k('+') : k('-'), v: k('OUT') });
        }
      } else if (c.type === 'relay_contact_no') {
        if (energizedRelayTags.has(normalizeTag(c.properties.tag, 'K1'))) closedEdges.push({ u: k('1'), v: k('2') });
      } else if (c.type === 'relay_contact_nc') {
        if (!energizedRelayTags.has(normalizeTag(c.properties.tag, 'K1'))) closedEdges.push({ u: k('1'), v: k('2') });
      } else if (c.type === 'ssr_module') {
        if (ssrActive.get(c.id)) closedEdges.push({ u: k('L1'), v: k('T1'), tag: `ssr::${c.id}` });
      } else if (c.type === 'relay_module') {
        const modState = relayModuleActive.get(c.id);
        if (modState?.ch1) closedEdges.push({ u: k('COM1'), v: k('NO1') });
        if (modState?.ch2) closedEdges.push({ u: k('COM2'), v: k('NO2') });
      } else if (c.type === 'fuse') {
        if (!states[c.id]?.blown) closedEdges.push({ u: k('1'), v: k('2') });
      } else if (c.type === 'circuit_breaker') {
        if (c.properties.actuated !== false && !states[c.id]?.tripped) {
          closedEdges.push({ u: k('1'), v: k('2'), tag: `breaker::${c.id}` });
        }
      } else if (c.type === 'ammeter') {
        closedEdges.push({ u: k('+'), v: k('-'), tag: `meter::${c.id}` });
      } else if (c.type === 'multimeter') {
        if (String(c.properties.meter_mode ?? 'VOLTS').toUpperCase() === 'AMPS') {
          closedEdges.push({ u: k('+'), v: k('-'), tag: `meter::${c.id}` });
        }
      } else if (c.type === 'wattmeter') {
        closedEdges.push({ u: k('IN+'), v: k('OUT+'), tag: `meter::${c.id}` });
      }
    }

    // Re-evaluate sensors, relay coils, relay modules & SSRs
    for (const c of elecComps) {
      if (!INDUSTRIAL_SENSOR_TYPES.has(c.type)) continue;
      const ev = sensorEvalMap.get(c.id);
      if (!ev) continue;
      const vPlus = netV.get(uf.find(`${c.id}::+`)) ?? 0;
      const vMinus = netV.get(uf.find(`${c.id}::-`)) ?? 0;
      const minusConnectedToGnd = groundRoots.has(uf.find(`${c.id}::-`));
      const vSupply = vPlus - vMinus;
      sensorPoweredMap.set(c.id, minusConnectedToGnd && vSupply >= ev.supplyMinV);
    }

    const nextRelayTags = new Set<string>();
    const nextRelayModules = new Map<string, { ch1: boolean; ch2: boolean }>();
    const nextSsr = new Map<string, boolean>();
    for (const c of elecComps) {
      if (c.type === 'relay') {
        const v1 = netV.get(uf.find(`${c.id}::A1`)) ?? 0;
        const v2 = netV.get(uf.find(`${c.id}::A2`)) ?? 0;
        const rOhm = Math.max(0.5, Number(c.properties.resistance ?? 120));
        const vDrop = Math.abs(v1 - v2);
        if (vDrop >= 3.0 && vDrop / rOhm > 0.005) {
          nextRelayTags.add(normalizeTag(c.properties.tag, 'K1'));
        }
      } else if (c.type === 'ssr_module') {
        const vInP = netV.get(uf.find(`${c.id}::IN+`)) ?? 0;
        const vInM = netV.get(uf.find(`${c.id}::IN-`)) ?? 0;
        const trigV = Math.max(1.0, Number(c.properties.trigger_v ?? 3.0));
        nextSsr.set(c.id, vInP - vInM >= trigV);
      } else if (c.type === 'relay_module') {
        const vVcc = netV.get(uf.find(`${c.id}::VCC`)) ?? 0;
        const vGnd = netV.get(uf.find(`${c.id}::GND`)) ?? 0;
        const vIn1 = netV.get(uf.find(`${c.id}::IN1`)) ?? 0;
        const vIn2 = netV.get(uf.find(`${c.id}::IN2`)) ?? 0;
        const vccWired = wiredPorts.has(`${c.id}::VCC`);
        const gndConnected =
          groundRoots.has(uf.find(`${c.id}::GND`)) || wiredPorts.has(`${c.id}::GND`);
        const powered = gndConnected && (vccWired ? vVcc - vGnd >= 2.8 : c.properties.auto_power !== false);
        const trigMode = String(c.properties.trigger_level ?? 'HIGH').toUpperCase();
        const ch1 =
          powered &&
          wiredPorts.has(`${c.id}::IN1`) &&
          (trigMode === 'LOW' ? vIn1 - vGnd <= 1.0 : vIn1 - vGnd >= 2.0);
        const ch2 =
          powered &&
          wiredPorts.has(`${c.id}::IN2`) &&
          (trigMode === 'LOW' ? vIn2 - vGnd <= 1.0 : vIn2 - vGnd >= 2.0);
        nextRelayModules.set(c.id, { ch1, ch2 });
      }
    }
    energizedRelayTags = nextRelayTags;
    relayModuleActive = nextRelayModules;
    for (const [k, v] of nextSsr.entries()) ssrActive.set(k, v);

    finalUf = uf;
    finalBranches = branches;
    finalClosedInternalEdges = closedEdges;
    finalNodeVoltage = new Map<string, number>();
    for (const pk of allPorts) {
      finalNodeVoltage.set(pk, netV.get(uf.find(pk)) ?? 0);
    }

    if (pass === 4 && !protectionTripped) break;
  }

  // Exact per-net KCL current accounting & per-port current injections
  const netOutflowA = new Map<string, number>();
  const portInjectionA = new Map<string, number>();

  const addMap = (m: Map<string, number>, key: string, delta: number) => {
    m.set(key, (m.get(key) ?? 0) + delta);
  };

  for (const b of finalBranches) {
    const vA = finalNodeVoltage.get(b.portA) ?? 0;
    const vB = finalNodeVoltage.get(b.portB) ?? 0;
    const signedI = (vA - vB) / b.resistanceOhm - (b.iNorton ?? 0);
    const ra = finalUf.find(b.portA);
    const rb = finalUf.find(b.portB);
    addMap(netOutflowA, ra, signedI);
    addMap(netOutflowA, rb, -signedI);
    addMap(portInjectionA, b.portA, -signedI);
    addMap(portInjectionA, b.portB, signedI);
  }

  // Count active non-shorted supplies per driven net & return sinks per negative/ground net
  const activeSuppliesPerPosNet = new Map<string, string[]>();
  const returnSinksPerNet = new Map<string, string[]>();

  for (const c of elecComps) {
    if (c.type === 'dc_supply' || c.type === 'battery') {
      const isShort = shortDetectedOnSupply.has(c.id);
      const on = c.properties.running !== false;
      const vPos = finalNodeVoltage.get(`${c.id}::+`) ?? 0;
      if (on && !isShort && vPos > 0) {
        const posRoot = finalUf.find(`${c.id}::+`);
        if (!activeSuppliesPerPosNet.has(posRoot)) activeSuppliesPerPosNet.set(posRoot, []);
        activeSuppliesPerPosNet.get(posRoot)!.push(`${c.id}::+`);
      }
      const negKey = `${c.id}::-`;
      const negRoot = finalUf.find(negKey);
      if (!returnSinksPerNet.has(negRoot)) returnSinksPerNet.set(negRoot, []);
      returnSinksPerNet.get(negRoot)!.push(negKey);
    } else if (c.type === 'ac_source') {
      const isShort = shortDetectedOnSupply.has(c.id);
      const on = c.properties.running !== false;
      if (on && !isShort) {
        const lRoot = finalUf.find(`${c.id}::L`);
        if (!activeSuppliesPerPosNet.has(lRoot)) activeSuppliesPerPosNet.set(lRoot, []);
        activeSuppliesPerPosNet.get(lRoot)!.push(`${c.id}::L`);
      }
      const nKey = `${c.id}::N`;
      const nRoot = finalUf.find(nKey);
      if (!returnSinksPerNet.has(nRoot)) returnSinksPerNet.set(nRoot, []);
      returnSinksPerNet.get(nRoot)!.push(nKey);
    } else if (c.type === 'three_phase_source') {
      const isShort = shortDetectedOnSupply.has(c.id);
      const on = c.properties.running !== false;
      if (on && !isShort) {
        for (const p of ['L1', 'L2', 'L3']) {
          const pr = finalUf.find(`${c.id}::${p}`);
          if (!activeSuppliesPerPosNet.has(pr)) activeSuppliesPerPosNet.set(pr, []);
          activeSuppliesPerPosNet.get(pr)!.push(`${c.id}::${p}`);
        }
      }
      const nKey = `${c.id}::N`;
      const nRoot = finalUf.find(nKey);
      if (!returnSinksPerNet.has(nRoot)) returnSinksPerNet.set(nRoot, []);
      returnSinksPerNet.get(nRoot)!.push(nKey);
    } else if (c.type === 'vfd_drive') {
      const uKey = `${c.id}::U`;
      const uRoot = finalUf.find(uKey);
      if (!activeSuppliesPerPosNet.has(uRoot)) activeSuppliesPerPosNet.set(uRoot, []);
      activeSuppliesPerPosNet.get(uRoot)!.push(uKey);
      const vKey = `${c.id}::V`;
      const vRoot = finalUf.find(vKey);
      if (!returnSinksPerNet.has(vRoot)) returnSinksPerNet.set(vRoot, []);
      returnSinksPerNet.get(vRoot)!.push(vKey);
    } else if (c.type === 'buck_converter') {
      const outKey = `${c.id}::OUT+`;
      const outRoot = finalUf.find(outKey);
      if (!activeSuppliesPerPosNet.has(outRoot)) activeSuppliesPerPosNet.set(outRoot, []);
      activeSuppliesPerPosNet.get(outRoot)!.push(outKey);
      const gKey = `${c.id}::GND`;
      const gRoot = finalUf.find(gKey);
      if (!returnSinksPerNet.has(gRoot)) returnSinksPerNet.set(gRoot, []);
      returnSinksPerNet.get(gRoot)!.push(gKey);
    } else if (c.type === 'rail_24v') {
      const isShort = shortDetectedOnSupply.has(c.id);
      const on = c.properties.running !== false;
      const vPos = finalNodeVoltage.get(`${c.id}::T1`) ?? 0;
      if (on && !isShort && vPos > 0) {
        const posRoot = finalUf.find(`${c.id}::T1`);
        if (!activeSuppliesPerPosNet.has(posRoot)) activeSuppliesPerPosNet.set(posRoot, []);
        activeSuppliesPerPosNet.get(posRoot)!.push(`${c.id}::T1`);
      }
    } else if (c.type === 'rail_0v') {
      for (const t of ['T1', 'T2', 'T3', 'T4']) {
        const gKey = `${c.id}::${t}`;
        const gRoot = finalUf.find(gKey);
        if (!returnSinksPerNet.has(gRoot)) returnSinksPerNet.set(gRoot, []);
        returnSinksPerNet.get(gRoot)!.push(gKey);
      }
    } else if (c.type === 'ground') {
      const gKey = `${c.id}::G`;
      const gRoot = finalUf.find(gKey);
      if (!returnSinksPerNet.has(gRoot)) returnSinksPerNet.set(gRoot, []);
      returnSinksPerNet.get(gRoot)!.push(gKey);
    }
  }

  for (const [posRoot, portKeys] of activeSuppliesPerPosNet.entries()) {
    const netI = netOutflowA.get(posRoot) ?? 0;
    const share = netI / Math.max(1, portKeys.length);
    for (const pk of portKeys) {
      addMap(portInjectionA, pk, share);
    }
  }

  for (const c of elecComps) {
    const drivePorts: string[] = [];
    if (c.type === 'pressure_switch' && states[c.id]?.open) {
      drivePorts.push(`${c.id}::S`);
    } else if (DIGITAL_TYPES.has(c.type)) {
      if (c.type === 'plc_8i8o') {
        for (const outPort of PLC_OUTPUT_PORTS) {
          if (states[c.id]?.plcOutputs?.[outPort]) drivePorts.push(`${c.id}::${outPort}`);
        }
      } else if (MCU_TYPES.has(c.type)) {
        const spec = getMcuBoardSpec(c.type);
        if (spec && states[c.id]?.energized) {
          if (c.properties.auto_power !== false) {
            if (spec.powerPins.includes('5V')) drivePorts.push(`${c.id}::5V`);
            if (spec.powerPins.includes('3V3')) drivePorts.push(`${c.id}::3V3`);
          }
          for (const outPin of spec.outputPins) {
            if (states[c.id]?.plcOutputs?.[outPin]) drivePorts.push(`${c.id}::${outPin}`);
          }
        }
      } else if (c.type === 'plc') {
        if (states[c.id]?.logicOut) drivePorts.push(`${c.id}::Q1`);
        else drivePorts.push(`${c.id}::Q2`);
      } else if (c.type === 'sr_latch' && states[c.id]?.logicOut) {
        drivePorts.push(`${c.id}::Q`);
      } else if (c.type === 'timer' && states[c.id]?.logicOut) {
        drivePorts.push(`${c.id}::OUT`);
      } else if (states[c.id]?.logicOut) {
        drivePorts.push(`${c.id}::Y`);
      }
    }
    for (const pk of drivePorts) {
      const root = finalUf.find(pk);
      if (!activeSuppliesPerPosNet.has(root)) {
        const netI = Math.max(0, netOutflowA.get(root) ?? 0);
        if (netI > 1e-6) {
          addMap(portInjectionA, pk, netI);
          activeSuppliesPerPosNet.set(root, [pk]);
        }
      }
    }
  }

  for (const [negRoot, sinkKeys] of returnSinksPerNet.entries()) {
    const returnI = Math.max(0, -(netOutflowA.get(negRoot) ?? 0));
    const share = returnI / Math.max(1, sinkKeys.length);
    for (const sk of sinkKeys) {
      addMap(portInjectionA, sk, -share);
    }
  }

  // Solve exact per-wire and internal series meter/breaker branch current via spanning-tree DFS
  interface WireGraphEdge {
    to: string;
    edgeId: string;
    connId?: string;
    internalTag?: string;
  }
  const wireAdj = new Map<string, WireGraphEdge[]>();
  const addGraphEdge = (u: string, v: string, edgeId: string, connId?: string, internalTag?: string) => {
    if (!wireAdj.has(u)) wireAdj.set(u, []);
    if (!wireAdj.has(v)) wireAdj.set(v, []);
    wireAdj.get(u)!.push({ to: v, edgeId, connId, internalTag });
    wireAdj.get(v)!.push({ to: u, edgeId, connId, internalTag });
  };

  for (const ec of elecConns) {
    addGraphEdge(ec.u, ec.v, `conn:${ec.conn.id}`, ec.conn.id);
  }
  finalClosedInternalEdges.forEach((ie, idx) => {
    addGraphEdge(ie.u, ie.v, `int:${idx}`, undefined, ie.tag);
  });

  const connCurrentA = new Map<string, number>();
  const internalCurrentA = new Map<string, number>();
  const visitedNodes = new Set<string>();
  const visitedEdges = new Set<string>();

  const dfsCurrent = (node: string, parentEdge: WireGraphEdge | null): number => {
    visitedNodes.add(node);
    let subtreeSum = portInjectionA.get(node) ?? 0;
    const neighbors = wireAdj.get(node) ?? [];
    for (const e of neighbors) {
      if (visitedEdges.has(e.edgeId)) continue;
      if (!visitedNodes.has(e.to)) {
        visitedEdges.add(e.edgeId);
        subtreeSum += dfsCurrent(e.to, e);
      }
    }
    if (parentEdge?.connId) {
      connCurrentA.set(parentEdge.connId, Math.abs(subtreeSum));
    }
    if (parentEdge?.internalTag) {
      internalCurrentA.set(parentEdge.internalTag, Math.abs(subtreeSum));
    }
    return subtreeSum;
  };

  for (const node of wireAdj.keys()) {
    if (!visitedNodes.has(node)) {
      dfsCurrent(node, null);
    }
  }

  // Helper for efficiency & power accounting
  const setEfficiencyPower = (st: ComponentSimState, pInW: number, etaPctProp: number) => {
    const eta = Math.max(0.1, Math.min(1, etaPctProp / 100));
    const pIn = Math.max(0, pInW);
    const pOut = pIn * eta;
    const loss = Math.max(0, pIn - pOut);
    st.powerW = Number(pIn.toFixed(2));
    st.inputPowerW = Number(pIn.toFixed(2));
    st.outputPowerW = Number(pOut.toFixed(2));
    st.lossW = Number(loss.toFixed(2));
    st.efficiencyPct = Number((eta * 100).toFixed(1));
  };

  // Write final electrical states & reactive memory updates
  for (const c of elecComps) {
    const st = states[c.id];
    if (!st) continue;
    const effProp = Number(c.properties.efficiency ?? 100);

    if (c.type === 'lamp' || c.type === 'solenoid' || c.type === 'buzzer') {
      const vA = finalNodeVoltage.get(`${c.id}::A`) ?? 0;
      const vK = finalNodeVoltage.get(`${c.id}::K`) ?? 0;
      const vDrop = Math.abs(vA - vK);
      const rOhm = Math.max(
        0.5,
        Number(c.properties.resistance ?? (c.type === 'solenoid' ? 24 : c.type === 'buzzer' ? 120 : 48))
      );
      const currentA = vDrop / rOhm;
      st.voltage = Number(vDrop.toFixed(2));
      st.currentA = Number(currentA.toFixed(3));
      st.energized = vDrop >= 3.0 && currentA > 0.005;
      st.shortCircuit = false;
      setEfficiencyPower(st, vDrop * currentA, Number(c.properties.efficiency ?? (c.type === 'buzzer' ? 75 : 85)));
    } else if (c.type === 'led_indicator') {
      const vA = finalNodeVoltage.get(`${c.id}::A`) ?? 0;
      const vK = finalNodeVoltage.get(`${c.id}::K`) ?? 0;
      const vf = Math.max(0.5, Number(c.properties.vf ?? 2.0));
      const rOhm = Math.max(1, Number(c.properties.resistance ?? 220));
      const vDiff = vA - vK;
      const iLed = vDiff > vf ? (vDiff - vf) / rOhm : 0;
      st.voltage = Number(Math.max(0, vDiff).toFixed(2));
      st.currentA = Number(iLed.toFixed(4));
      st.energized = iLed >= 0.002;
      setEfficiencyPower(st, Math.max(0, vDiff) * iLed, Number(c.properties.efficiency ?? 88));
    } else if (c.type === 'relay') {
      const v1 = finalNodeVoltage.get(`${c.id}::A1`) ?? 0;
      const v2 = finalNodeVoltage.get(`${c.id}::A2`) ?? 0;
      const vDrop = Math.abs(v1 - v2);
      const rOhm = Math.max(0.5, Number(c.properties.resistance ?? 120));
      const currentA = vDrop / rOhm;
      st.voltage = Number(vDrop.toFixed(2));
      st.currentA = Number(currentA.toFixed(3));
      st.energized = vDrop >= 3.0 && currentA > 0.005;
      st.shortCircuit = false;
      setEfficiencyPower(st, vDrop * currentA, Number(c.properties.efficiency ?? 86));
    } else if (c.type === 'resistor') {
      const v1 = finalNodeVoltage.get(`${c.id}::1`) ?? 0;
      const v2 = finalNodeVoltage.get(`${c.id}::2`) ?? 0;
      const vDrop = Math.abs(v1 - v2);
      const rOhm = Math.max(0.1, Number(c.properties.resistance ?? 100));
      const currentA = vDrop / rOhm;
      const pDiss = vDrop * currentA;
      st.voltage = Number(vDrop.toFixed(3));
      st.currentA = Number(currentA.toFixed(4));
      st.energized = currentA > 0.001;
      st.shortCircuit = pDiss > Number(c.properties.power_rating_w ?? 5);
      setEfficiencyPower(st, pDiss, effProp);
    } else if (c.type === 'potentiometer') {
      const v1 = finalNodeVoltage.get(`${c.id}::1`) ?? 0;
      const vW = finalNodeVoltage.get(`${c.id}::W`) ?? 0;
      const v2 = finalNodeVoltage.get(`${c.id}::2`) ?? 0;
      const rTotal = Math.max(1, Number(c.properties.resistance ?? 1000));
      const wiper = Math.max(0.01, Math.min(0.99, Number(c.properties.wiper_pct ?? 50) / 100));
      const i1W = (v1 - vW) / Math.max(0.5, rTotal * (1 - wiper));
      const iW2 = (vW - v2) / Math.max(0.5, rTotal * wiper);
      st.voltage = Number(vW.toFixed(3));
      st.currentA = Number(Math.max(Math.abs(i1W), Math.abs(iW2)).toFixed(4));
      st.energized = Math.abs(v1 - v2) > 0.05;
      st.portVoltages = { '1': v1, W: vW, '2': v2 };
      setEfficiencyPower(st, Math.abs((v1 - vW) * i1W) + Math.abs((vW - v2) * iW2), effProp);
    } else if (c.type === 'capacitor') {
      const vP = finalNodeVoltage.get(`${c.id}::+`) ?? 0;
      const vM = finalNodeVoltage.get(`${c.id}::-`) ?? 0;
      const vNow = vP - vM;
      const capF = Math.max(1e-7, Number(c.properties.capacitance_uf ?? 1000) * 1e-6);
      const esr = Math.max(0.05, Number(c.properties.esr_ohm ?? 0.2));
      const rEq = esr + dtEff / capF;
      const vPrev = st.capVoltage ?? 0;
      const iCap = (vNow - vPrev) / rEq;
      if (dt > 0) {
        st.capVoltage = vNow;
      }
      st.voltage = Number(vNow.toFixed(3));
      st.currentA = Number(Math.abs(iCap).toFixed(4));
      st.energized = Math.abs(vNow) > 0.1;
      const ratedV = Math.max(1, Number(c.properties.rated_v ?? 50));
      st.shortCircuit = Math.abs(vNow) > ratedV;
      setEfficiencyPower(st, Math.abs(vNow * iCap), Number(c.properties.efficiency ?? 98));
    } else if (c.type === 'inductor') {
      const v1 = finalNodeVoltage.get(`${c.id}::1`) ?? 0;
      const v2 = finalNodeVoltage.get(`${c.id}::2`) ?? 0;
      const indH = Math.max(1e-5, Number(c.properties.inductance_mh ?? 100) * 1e-3);
      const dcr = Math.max(0.2, Number(c.properties.dcr_ohm ?? 2));
      const rEq = dcr + indH / dtEff;
      const iPrev = st.indCurrentA ?? 0;
      const iNext = ((v1 - v2) + (indH / dtEff) * iPrev) / rEq;
      if (dt > 0) {
        st.indCurrentA = iNext;
      }
      st.voltage = Number(Math.abs(v1 - v2).toFixed(3));
      st.currentA = Number(Math.abs(iNext).toFixed(4));
      st.energized = Math.abs(iNext) > 0.001;
      setEfficiencyPower(st, Math.abs((v1 - v2) * iNext), Number(c.properties.efficiency ?? 96));
    } else if (c.type === 'diode') {
      const vA = finalNodeVoltage.get(`${c.id}::A`) ?? 0;
      const vK = finalNodeVoltage.get(`${c.id}::K`) ?? 0;
      const vf = Math.max(0.1, Number(c.properties.vf ?? 0.7));
      const cond = Boolean(diodeConducting.get(c.id)) && vA - vK >= vf - 0.02;
      const iD = cond ? Math.max(0, (vA - vK - vf) / 0.5) : 0;
      st.voltage = Number((vA - vK).toFixed(3));
      st.currentA = Number(iD.toFixed(4));
      st.energized = cond && iD > 0.001;
      st.powerW = Number((vf * iD).toFixed(3));
    } else if (c.type === 'bridge_rectifier') {
      const vP = finalNodeVoltage.get(`${c.id}::+`) ?? 0;
      const vM = finalNodeVoltage.get(`${c.id}::-`) ?? 0;
      const vAc1 = finalNodeVoltage.get(`${c.id}::AC1`) ?? 0;
      const vAc2 = finalNodeVoltage.get(`${c.id}::AC2`) ?? 0;
      const dcOutRoot = finalUf.find(`${c.id}::+`);
      const dcI = Math.max(0, netOutflowA.get(dcOutRoot) ?? 0);
      st.voltage = Number(Math.max(0, vP - vM).toFixed(2));
      st.currentA = Number(dcI.toFixed(3));
      st.energized = st.voltage >= 0.5;
      st.portVoltages = { AC1: vAc1, AC2: vAc2, '+': vP, '-': vM };
      setEfficiencyPower(st, Math.abs(vP - vM) * dcI, Number(c.properties.efficiency ?? 94));
    } else if (c.type === 'voltmeter') {
      const vP = finalNodeVoltage.get(`${c.id}::+`) ?? 0;
      const vM = finalNodeVoltage.get(`${c.id}::-`) ?? 0;
      const vDiff = vP - vM;
      st.voltage = Number(vDiff.toFixed(2));
      st.currentA = 0;
      st.measuredValue = st.voltage;
      st.measuredUnit = 'V';
      st.reading = st.voltage;
      st.energized = Math.abs(vDiff) >= 0.05;
      st.portVoltages = { '+': vP, '-': vM };
    } else if (c.type === 'ammeter') {
      const iLoop = internalCurrentA.get(`meter::${c.id}`) ?? 0;
      const vLine = finalNodeVoltage.get(`${c.id}::+`) ?? 0;
      st.voltage = Number(vLine.toFixed(2));
      st.currentA = Number(iLoop.toFixed(3));
      st.measuredValue = st.currentA;
      st.measuredUnit = 'A';
      st.reading = st.currentA;
      st.energized = iLoop > 0.0005;
    } else if (c.type === 'multimeter') {
      const mmMode = String(c.properties.meter_mode ?? 'VOLTS').toUpperCase();
      const vP = finalNodeVoltage.get(`${c.id}::+`) ?? 0;
      const vM = finalNodeVoltage.get(`${c.id}::-`) ?? 0;
      const vDiff = vP - vM;
      if (mmMode === 'AMPS') {
        const iLoop = internalCurrentA.get(`meter::${c.id}`) ?? 0;
        st.currentA = Number(iLoop.toFixed(3));
        st.voltage = Number(vP.toFixed(2));
        st.measuredValue = st.currentA;
        st.measuredUnit = 'A';
      } else if (mmMode === 'OHMS') {
        const iProbe = 0.001;
        const rEst = Math.abs(vDiff) / iProbe;
        st.measuredValue = Math.abs(vDiff) < 99 ? Number(rEst.toFixed(1)) : 999999;
        st.measuredUnit = Math.abs(vDiff) < 99 ? 'Ω' : 'OL';
        st.voltage = Number(vDiff.toFixed(2));
      } else if (mmMode === 'POWER') {
        const pRoot = finalUf.find(`${c.id}::+`);
        const pI = Math.abs(netOutflowA.get(pRoot) ?? 0);
        const pW = Math.abs(vDiff) * pI;
        st.measuredValue = Number(pW.toFixed(2));
        st.measuredUnit = 'W';
        st.voltage = Number(vDiff.toFixed(2));
        st.currentA = Number(pI.toFixed(3));
      } else {
        st.voltage = Number(vDiff.toFixed(2));
        st.measuredValue = st.voltage;
        st.measuredUnit = 'V';
      }
      st.reading = st.measuredValue;
      st.energized = Math.abs(st.measuredValue ?? 0) > 0.001;
      st.portVoltages = { '+': vP, '-': vM };
    } else if (c.type === 'wattmeter') {
      const vIn = finalNodeVoltage.get(`${c.id}::IN+`) ?? 0;
      const vGnd = finalNodeVoltage.get(`${c.id}::GND`) ?? 0;
      const vDiff = Math.abs(vIn - vGnd);
      const iPass = internalCurrentA.get(`meter::${c.id}`) ?? 0;
      const pActive = vDiff * iPass;
      st.voltage = Number(vDiff.toFixed(2));
      st.currentA = Number(iPass.toFixed(3));
      st.powerW = Number(pActive.toFixed(2));
      st.measuredValue = st.powerW;
      st.measuredUnit = 'W';
      st.reading = st.powerW;
      st.energized = pActive > 0.01;
    } else if (c.type === 'circuit_breaker') {
      const v1 = finalNodeVoltage.get(`${c.id}::1`) ?? 0;
      const v2 = finalNodeVoltage.get(`${c.id}::2`) ?? 0;
      const closed = c.properties.actuated !== false && !st.tripped;
      const iFlow = closed ? internalCurrentA.get(`breaker::${c.id}`) ?? 0 : 0;
      const rating = Math.max(0.1, Number(c.properties.rating_a ?? 6));
      if (closed && iFlow > rating) {
        st.tripped = true;
      }
      st.voltage = Number(Math.max(v1, v2).toFixed(2));
      st.currentA = Number(iFlow.toFixed(3));
      st.actuated = closed && !st.tripped;
      st.energized = st.actuated && st.voltage >= 3.0;
      setEfficiencyPower(st, st.voltage * iFlow, Number(c.properties.efficiency ?? 99));
    } else if (c.type === 'vfd_drive') {
      const info = acInfoMap.get(c.id);
      const uRoot = finalUf.find(`${c.id}::U`);
      const outI = Math.max(0, netOutflowA.get(uRoot) ?? 0);
      const outV = info?.rmsV ?? 0;
      const outW = outV * outI;
      const eta = Math.max(0.1, Math.min(1, Number(c.properties.efficiency ?? 96) / 100));
      const inW = outW > 0 ? outW / eta : 0;
      st.voltage = Number(outV.toFixed(1));
      st.currentA = Number(outI.toFixed(3));
      st.rmsVoltage = info?.rmsV ?? 0;
      st.instantVoltage = info?.instantV ?? 0;
      st.freqHz = info?.freqHz ?? Number(c.properties.freq_hz ?? 50);
      st.energized = outV > 1;
      st.outputPowerW = Number(outW.toFixed(2));
      st.inputPowerW = Number(inW.toFixed(2));
      st.lossW = Number(Math.max(0, inW - outW).toFixed(2));
      st.powerW = st.outputPowerW;
      st.efficiencyPct = Number((eta * 100).toFixed(1));
    } else if (c.type === 'buck_converter') {
      const vIn = (finalNodeVoltage.get(`${c.id}::IN+`) ?? 0) - (finalNodeVoltage.get(`${c.id}::GND`) ?? 0);
      const vOut = (finalNodeVoltage.get(`${c.id}::OUT+`) ?? 0) - (finalNodeVoltage.get(`${c.id}::GND`) ?? 0);
      const outRoot = finalUf.find(`${c.id}::OUT+`);
      const outI = Math.max(0, netOutflowA.get(outRoot) ?? 0);
      const outW = Math.max(0, vOut) * outI;
      const eta = Math.max(0.1, Math.min(1, Number(c.properties.efficiency ?? 92) / 100));
      const inW = outW > 0 ? outW / eta : 0;
      st.voltage = Number(Math.max(0, vOut).toFixed(2));
      st.currentA = Number(outI.toFixed(3));
      st.energized = vIn >= 3.0 && vOut > 0.5;
      st.outputPowerW = Number(outW.toFixed(2));
      st.inputPowerW = Number(inW.toFixed(2));
      st.lossW = Number(Math.max(0, inW - outW).toFixed(2));
      st.powerW = st.outputPowerW;
      st.efficiencyPct = Number((eta * 100).toFixed(1));
    } else if (c.type === 'ssr_module') {
      const on = Boolean(ssrActive.get(c.id));
      const vInP = finalNodeVoltage.get(`${c.id}::IN+`) ?? 0;
      const vInM = finalNodeVoltage.get(`${c.id}::IN-`) ?? 0;
      const iLoad = on ? internalCurrentA.get(`ssr::${c.id}`) ?? 0 : 0;
      const vL1 = finalNodeVoltage.get(`${c.id}::L1`) ?? 0;
      st.voltage = Number(Math.max(0, vInP - vInM).toFixed(2));
      st.currentA = Number(iLoad.toFixed(3));
      st.energized = on;
      st.actuated = on;
      setEfficiencyPower(st, Math.abs(vL1) * iLoad, Number(c.properties.efficiency ?? 98));
    } else if (
      c.type === 'switch_toggle' ||
      c.type === 'switch_push' ||
      c.type === 'switch_push_nc' ||
      c.type === 'estop_nc'
    ) {
      const v1 = finalNodeVoltage.get(`${c.id}::1`) ?? 0;
      const v2 = finalNodeVoltage.get(`${c.id}::2`) ?? 0;
      st.voltage = Number(Math.max(v1, v2).toFixed(2));
      st.energized = st.voltage >= 3.0;
    } else if (c.type === 'limit_switch_no' || c.type === 'limit_switch_nc') {
      const triggered = Boolean(triggeredLimitIds?.has(c.id));
      const closed = c.type === 'limit_switch_no' ? triggered : !triggered;
      const v1 = finalNodeVoltage.get(`${c.id}::1`) ?? 0;
      const v2 = finalNodeVoltage.get(`${c.id}::2`) ?? 0;
      st.actuated = closed;
      st.open = triggered;
      st.voltage = Number(Math.max(v1, v2).toFixed(2));
      st.energized = closed && st.voltage >= 3.0;
    } else if (INDUSTRIAL_SENSOR_TYPES.has(c.type)) {
      const ev = sensorEvalMap.get(c.id);
      const vPlus = finalNodeVoltage.get(`${c.id}::+`) ?? 0;
      const vMinus = finalNodeVoltage.get(`${c.id}::-`) ?? 0;
      const vOut = finalNodeVoltage.get(`${c.id}::OUT`) ?? 0;
      const vSupply = Math.max(0, vPlus - vMinus);
      const powered = Boolean(sensorPoweredMap.get(c.id));
      const outputActive = Boolean(ev?.outputActive);
      const switchingOn = powered && outputActive;
      const outWireI = Math.abs(netOutflowA.get(finalUf.find(`${c.id}::OUT`)) ?? 0);
      st.voltage = Number(vSupply.toFixed(2));
      st.currentA = Number((switchingOn ? outWireI : 0).toFixed(3));
      st.open = Boolean(ev?.detected);
      st.actuated = switchingOn;
      st.energized = switchingOn;
      st.logicOut = switchingOn;
      st.reading = ev?.targetDistanceMm ?? 0;
      st.portVoltages = { '+': vPlus, '-': vMinus, OUT: vOut };
    } else if (c.type === 'relay_contact_no' || c.type === 'relay_contact_nc') {
      const tag = normalizeTag(c.properties.tag, 'K1');
      const coilOn = energizedRelayTags.has(tag);
      const closed = c.type === 'relay_contact_no' ? coilOn : !coilOn;
      const v1 = finalNodeVoltage.get(`${c.id}::1`) ?? 0;
      const v2 = finalNodeVoltage.get(`${c.id}::2`) ?? 0;
      st.actuated = closed;
      st.voltage = Number(Math.max(v1, v2).toFixed(2));
      st.energized = closed && st.voltage >= 3.0;
    } else if (c.type === 'relay_module') {
      const modState = relayModuleActive.get(c.id) ?? { ch1: false, ch2: false };
      const vIn1 = finalNodeVoltage.get(`${c.id}::IN1`) ?? 0;
      const vIn2 = finalNodeVoltage.get(`${c.id}::IN2`) ?? 0;
      const vGnd = finalNodeVoltage.get(`${c.id}::GND`) ?? 0;
      const optoR = Math.max(80, Number(c.properties.resistance ?? 240));
      const i1 = wiredPorts.has(`${c.id}::IN1`) ? Math.abs(vIn1 - vGnd) / optoR : 0;
      const i2 = wiredPorts.has(`${c.id}::IN2`) ? Math.abs(vIn2 - vGnd) / optoR : 0;
      st.plcOutputs = { K1: modState.ch1, K2: modState.ch2 };
      st.actuated = modState.ch1 || modState.ch2;
      st.energized = modState.ch1 || modState.ch2;
      st.voltage = Number(Math.max(vIn1 - vGnd, vIn2 - vGnd).toFixed(2));
      st.currentA = Number((i1 + i2).toFixed(3));
      st.portVoltages = {
        VCC: finalNodeVoltage.get(`${c.id}::VCC`) ?? 0,
        GND: vGnd,
        IN1: vIn1,
        IN2: vIn2,
        COM1: finalNodeVoltage.get(`${c.id}::COM1`) ?? 0,
        NO1: finalNodeVoltage.get(`${c.id}::NO1`) ?? 0,
        COM2: finalNodeVoltage.get(`${c.id}::COM2`) ?? 0,
        NO2: finalNodeVoltage.get(`${c.id}::NO2`) ?? 0,
      };
      setEfficiencyPower(st, st.voltage * st.currentA, Number(c.properties.efficiency ?? 92));
    } else if (MCU_TYPES.has(c.type)) {
      const spec = getMcuBoardSpec(c.type);
      if (spec) {
        const pv: Record<string, number> = {};
        for (const p of [...spec.powerPins, ...spec.inputPins, ...spec.outputPins]) {
          pv[p] = Number((finalNodeVoltage.get(`${c.id}::${p}`) ?? 0).toFixed(2));
        }
        st.portVoltages = pv;
        let outCurrent = 0;
        for (const outPin of spec.outputPins) {
          if (st.plcOutputs?.[outPin]) {
            outCurrent += Math.max(0, netOutflowA.get(finalUf.find(`${c.id}::${outPin}`)) ?? 0);
          }
        }
        st.currentA = Number(outCurrent.toFixed(3));
      }
    } else if (c.type === 'fuse') {
      const v1 = finalNodeVoltage.get(`${c.id}::1`) ?? 0;
      const v2 = finalNodeVoltage.get(`${c.id}::2`) ?? 0;
      st.voltage = Number(Math.max(v1, v2).toFixed(2));
      st.energized = !st.blown && st.voltage >= 3.0;
    } else if (c.type === 'ground' || c.type === 'rail_0v') {
      const key = c.type === 'rail_0v' ? `${c.id}::T1` : `${c.id}::G`;
      const gRoot = finalUf.find(key);
      const gReturnI = Math.max(0, -(netOutflowA.get(gRoot) ?? 0));
      st.voltage = 0;
      st.currentA = Number(gReturnI.toFixed(3));
      st.energized = false;
    }
  }

  // Update DC, AC, 3-Phase & Constant Current Power Supplies
  for (const c of elecComps) {
    const st = states[c.id];
    if (!st) continue;
    if (c.type === 'dc_supply' || c.type === 'battery' || c.type === 'rail_24v') {
      const isShort = shortDetectedOnSupply.has(c.id);
      const on = c.properties.running !== false;
      const ratedV = on ? Math.max(0, Number(c.properties.voltage ?? (c.type === 'battery' ? 12 : 24))) : 0;
      const eta = Math.max(0.1, Math.min(1, Number(c.properties.efficiency ?? (c.type === 'dc_supply' ? 92 : 95)) / 100));

      st.shortCircuit = isShort;
      if (isShort) {
        st.voltage = 0;
        st.currentA = Number((ratedV / 0.1).toFixed(1));
        st.energized = false;
        st.outputPowerW = 0;
        st.inputPowerW = Number((ratedV * st.currentA).toFixed(1));
        st.lossW = st.inputPowerW;
      } else {
        const posKey = c.type === 'rail_24v' ? `${c.id}::T1` : `${c.id}::+`;
        const posRoot = finalUf.find(posKey);
        const shareCount = Math.max(1, activeSuppliesPerPosNet.get(posRoot)?.length ?? 1);
        const supplyCurrentA = on ? Math.max(0, netOutflowA.get(posRoot) ?? 0) / shareCount : 0;
        st.voltage = Number((finalNodeVoltage.get(posKey) ?? 0).toFixed(2));
        st.currentA = Number(supplyCurrentA.toFixed(3));
        st.energized = on && st.voltage > 0;
        const pOut = st.voltage * supplyCurrentA;
        const pIn = pOut > 0 ? pOut / eta : 0;
        st.outputPowerW = Number(pOut.toFixed(2));
        st.inputPowerW = Number(pIn.toFixed(2));
        st.lossW = Number(Math.max(0, pIn - pOut).toFixed(2));
        st.powerW = st.outputPowerW;
        st.efficiencyPct = Number((eta * 100).toFixed(1));
      }
    } else if (c.type === 'ac_source') {
      const isShort = shortDetectedOnSupply.has(c.id);
      const on = c.properties.running !== false;
      const info = acInfoMap.get(c.id);
      const eta = Math.max(0.1, Math.min(1, Number(c.properties.efficiency ?? 94) / 100));
      const lRoot = finalUf.find(`${c.id}::L`);
      const iOut = on && !isShort ? Math.abs(netOutflowA.get(lRoot) ?? 0) : 0;
      const vRms = on && !isShort ? info?.rmsV ?? Number(c.properties.voltage ?? 24) : 0;
      st.shortCircuit = isShort;
      st.rmsVoltage = Number(vRms.toFixed(2));
      st.instantVoltage = Number((info?.instantV ?? 0).toFixed(2));
      st.freqHz = info?.freqHz ?? Number(c.properties.freq_hz ?? 50);
      st.voltage = Number(((st.freqHz ?? 50) <= 10 ? st.instantVoltage : st.rmsVoltage).toFixed(2));
      st.currentA = Number(iOut.toFixed(3));
      st.energized = on && !isShort && vRms > 0;
      const pOut = vRms * iOut;
      const pIn = pOut > 0 ? pOut / eta : 0;
      st.outputPowerW = Number(pOut.toFixed(2));
      st.inputPowerW = Number(pIn.toFixed(2));
      st.lossW = Number(Math.max(0, pIn - pOut).toFixed(2));
      st.powerW = st.outputPowerW;
      st.efficiencyPct = Number((eta * 100).toFixed(1));
    } else if (c.type === 'three_phase_source') {
      const isShort = shortDetectedOnSupply.has(c.id);
      const on = c.properties.running !== false;
      const info = acInfoMap.get(c.id);
      const eta = Math.max(0.1, Math.min(1, Number(c.properties.efficiency ?? 95) / 100));
      const i1 = Math.abs(netOutflowA.get(finalUf.find(`${c.id}::L1`)) ?? 0);
      const i2 = Math.abs(netOutflowA.get(finalUf.find(`${c.id}::L2`)) ?? 0);
      const i3 = Math.abs(netOutflowA.get(finalUf.find(`${c.id}::L3`)) ?? 0);
      const avgI = (i1 + i2 + i3) / 3;
      const vPh = on && !isShort ? info?.rmsV ?? 230.9 : 0;
      st.shortCircuit = isShort;
      st.rmsVoltage = Number((on && !isShort ? Number(c.properties.voltage ?? 400) : 0).toFixed(1));
      st.instantVoltage = Number((info?.instantV ?? 0).toFixed(2));
      st.freqHz = info?.freqHz ?? Number(c.properties.freq_hz ?? 50);
      st.phaseVoltages = info?.phases;
      st.voltage = st.rmsVoltage;
      st.currentA = Number(avgI.toFixed(3));
      st.energized = on && !isShort && st.rmsVoltage > 0;
      const pOut = vPh * (i1 + i2 + i3);
      const pIn = pOut > 0 ? pOut / eta : 0;
      st.outputPowerW = Number(pOut.toFixed(2));
      st.inputPowerW = Number(pIn.toFixed(2));
      st.lossW = Number(Math.max(0, pIn - pOut).toFixed(2));
      st.powerW = st.outputPowerW;
      st.efficiencyPct = Number((eta * 100).toFixed(1));
    } else if (c.type === 'current_source') {
      const on = c.properties.running !== false;
      const vP = finalNodeVoltage.get(`${c.id}::+`) ?? 0;
      const vM = finalNodeVoltage.get(`${c.id}::-`) ?? 0;
      const vDiff = Math.max(0, vP - vM);
      const iSet = on ? Math.max(0, Number(c.properties.current_a ?? 0.02)) : 0;
      const posRoot = finalUf.find(`${c.id}::+`);
      const negRoot = finalUf.find(`${c.id}::-`);
      const loaded = posRoot !== negRoot && wiredPorts.has(`${c.id}::+`) && wiredPorts.has(`${c.id}::-`);
      const iActual = on && loaded ? iSet : 0;
      const eta = Math.max(0.1, Math.min(1, Number(c.properties.efficiency ?? 90) / 100));
      st.voltage = Number(vDiff.toFixed(2));
      st.currentA = Number(iActual.toFixed(4));
      st.energized = on && vDiff > 0.1;
      const pOut = vDiff * iActual;
      const pIn = pOut > 0 ? pOut / eta : 0;
      st.outputPowerW = Number(pOut.toFixed(3));
      st.inputPowerW = Number(pIn.toFixed(3));
      st.lossW = Number(Math.max(0, pIn - pOut).toFixed(3));
      st.powerW = st.outputPowerW;
      st.efficiencyPct = Number((eta * 100).toFixed(1));
    }
  }

  // Populate connection visual states using exact per-wire branch current
  for (const ec of elecConns) {
    const vu = finalNodeVoltage.get(ec.u) ?? 0;
    const vv = finalNodeVoltage.get(ec.v) ?? 0;
    const maxV = Math.max(Math.abs(vu), Math.abs(vv));
    const energized = maxV >= 2.0;
    const branchI = connCurrentA.get(ec.conn.id) ?? 0;
    const isFlowing = ec.domain === 'digital' ? energized : branchI > 0.0005;

    connStates[ec.conn.id] = {
      pressureBar: 0,
      currentA: Number(branchI.toFixed(4)),
      energized,
      flowing: isFlowing,
      domain: ec.domain,
    };
  }
}
