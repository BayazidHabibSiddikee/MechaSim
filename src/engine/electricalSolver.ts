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
  findPortOnComponent,
} from '../symbols/catalog';
import {
  DEFAULT_PLC_PROGRAM,
  PLC_INPUT_PORTS,
  PLC_OUTPUT_PORTS,
  PlcScanMemory,
  executePlcScanCycle,
} from './plcEngine';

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

interface ResistiveElement {
  compId: string;
  portA: string;
  portB: string;
  resistanceOhm: number;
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

/**
 * Closed-loop DC electrical & digital logic solver:
 * - Enforces complete electrical circuit continuity (positive source -> switch -> load -> return `-` / `0V GND`)
 * - Computes nodal voltages and Ohm's law branch current I = ΔV / R across loads
 * - Detects open circuits (floating return terminal -> 0 A, load stays OFF)
 * - Detects short circuits (direct zero-resistance path from `+` to `-`/`GND`) and trips inline fuses
 * - Evaluates 3-wire industrial sensors (Inductive, Capacitive, Optical, Laser) with PNP/NPN & supply gating
 * - Evaluates all digital logic gates (AND, OR, NOT, NAND, NOR, XOR, SR Latch, On-Delay Timer, PLC)
 */
export function solveElectricalAndDigital(
  components: CircuitComponent[],
  connections: CircuitConnection[],
  compMap: Map<string, CircuitComponent>,
  states: Record<string, ComponentSimState>,
  connStates: SimulationSnapshot['connectionStates'],
  dt: number,
  triggeredLimitIds?: Set<string>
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

  // Seed energized relay tags & prior industrial sensor power/detection states from previous pass/step
  let energizedRelayTags = new Set<string>();
  const sensorEvalMap = new Map<string, IndustrialSensorEval>();
  const sensorPoweredMap = new Map<string, boolean>();
  for (const c of elecComps) {
    if (c.type === 'relay' && states[c.id]?.energized) {
      energizedRelayTags.add(normalizeTag(c.properties.tag, 'K1'));
    }
    if (INDUSTRIAL_SENSOR_TYPES.has(c.type)) {
      const ev = evaluateIndustrialSensor(c, components, states, Boolean(states[c.id]?.open));
      sensorEvalMap.set(c.id, ev);
      // Assume unpowered on pass 0 until 24V / 0V supply rails are verified
      sensorPoweredMap.set(c.id, Boolean(states[c.id]?.voltage && (states[c.id]?.voltage ?? 0) >= ev.supplyMinV));
    }
  }

  // Helper to build conducting equipotential nets (wires + closed switches + relay contacts + solid-state sensor outputs + intact fuses + common GND bus)
  const buildNets = (activeRelayTags: Set<string>, poweredSensors: Map<string, boolean>) => {
    const uf = new UnionFind();
    const allPorts = new Set<string>();

    const register = (pk: string) => {
      uf.find(pk);
      allPorts.add(pk);
    };

    // Common chassis ground rail uniting all `ground` & `rail_0v` symbols, plus common `+24V` rail bus
    const GND_BUS = '__COMMON_GND__';
    const RAIL_24V_BUS = '__COMMON_24V__';
    let hasGround = false;
    let hasRail24V = false;
    const RAIL_TAPS = ['T1', 'T2', 'T3', 'T4'];

    for (const c of elecComps) {
      const k = (lbl: string) => `${c.id}::${lbl}`;
      if (c.type === 'dc_supply' || c.type === 'battery') {
        register(k('+'));
        register(k('-'));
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
          if (ev.outputType === 'PNP') {
            uf.union(k('+'), k('OUT'));
          } else {
            uf.union(k('-'), k('OUT'));
          }
        }
      } else if (c.type === 'relay_contact_no') {
        register(k('1'));
        register(k('2'));
        const tag = normalizeTag(c.properties.tag, 'K1');
        if (activeRelayTags.has(tag)) {
          uf.union(k('1'), k('2'));
        }
      } else if (c.type === 'relay_contact_nc') {
        register(k('1'));
        register(k('2'));
        const tag = normalizeTag(c.properties.tag, 'K1');
        if (!activeRelayTags.has(tag)) {
          uf.union(k('1'), k('2'));
        }
      } else if (c.type === 'fuse') {
        register(k('1'));
        register(k('2'));
        if (!states[c.id]?.blown) {
          uf.union(k('1'), k('2'));
        }
      } else if (c.type === 'lamp' || c.type === 'solenoid') {
        register(k('A'));
        register(k('K'));
      } else if (c.type === 'relay') {
        register(k('A1'));
        register(k('A2'));
      } else if (c.type === 'pressure_switch') {
        register(k('S'));
      } else if (c.type === 'plc_8i8o') {
        register(k('24V'));
        register(k('0V'));
        for (const p of PLC_INPUT_PORTS) register(k(p));
        for (const p of PLC_OUTPUT_PORTS) register(k(p));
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

  // Iterative pass (allows relay contacts, digital gates & fuse trips to settle cleanly)
  let finalNodeVoltage = new Map<string, number>();
  let finalNetVoltage = new Map<string, number>();
  let finalUf = new UnionFind();
  let finalResistors: ResistiveElement[] = [];
  let finalClosedInternalEdges: Array<[string, string]> = [];
  let finalGroundBus = '__COMMON_GND__';
  let shortDetectedOnSupply = new Set<string>();

  for (let pass = 0; pass < 5; pass++) {
    const { uf, allPorts, GND_BUS, RAIL_24V_BUS, hasGround, hasRail24V } = buildNets(
      energizedRelayTags,
      sensorPoweredMap
    );
    shortDetectedOnSupply = new Set<string>();

    // Collect fixed voltage sources (netRoot -> voltage)
    const fixedVoltage = new Map<string, number>();
    const groundRoots = new Set<string>();

    if (hasGround) {
      groundRoots.add(uf.find(GND_BUS));
    }

    // 1. Check for direct short-circuits on DC supplies / batteries / +24V rails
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
          if (inlineFuses.length > 0) {
            for (const f of inlineFuses) {
              states[f.id].blown = true;
              states[f.id].shortCircuit = true;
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
      }
    }

    // Apply fixed 0V ground roots
    for (const gr of groundRoots) {
      fixedVoltage.set(gr, 0);
    }

    // Apply fixed positive power supply voltages (unless shorted)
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
      } else if (c.type === 'pressure_switch') {
        if (states[c.id]?.open) {
          const r = uf.find(`${c.id}::S`);
          if (!groundRoots.has(r)) {
            fixedVoltage.set(r, Math.max(fixedVoltage.get(r) ?? 0, 24));
          }
        }
      }
    }

    // Apply digital & PLC output drivers from previous pass / current logic states
    const applyDigitalOutputs = () => {
      for (const c of elecComps) {
        if (!DIGITAL_TYPES.has(c.type)) continue;
        const st = states[c.id];
        if (!st) continue;
        const drive = (portLbl: string, high: boolean) => {
          const r = uf.find(`${c.id}::${portLbl}`);
          if (groundRoots.has(r)) return;
          if (high) {
            fixedVoltage.set(r, Math.max(fixedVoltage.get(r) ?? 0, 24));
          } else if (!fixedVoltage.has(r)) {
            fixedVoltage.set(r, 0);
          }
        };
        if (c.type === 'plc_8i8o') {
          for (const outPort of PLC_OUTPUT_PORTS) {
            drive(outPort, Boolean(st.plcOutputs?.[outPort]));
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

    // Collect resistive loads (lamps, solenoids, relays)
    const resistors: ResistiveElement[] = [];
    for (const c of elecComps) {
      if (c.type === 'lamp') {
        resistors.push({
          compId: c.id,
          portA: `${c.id}::A`,
          portB: `${c.id}::K`,
          resistanceOhm: Math.max(0.5, Number(c.properties.resistance ?? 48)),
        });
      } else if (c.type === 'solenoid') {
        resistors.push({
          compId: c.id,
          portA: `${c.id}::A`,
          portB: `${c.id}::K`,
          resistanceOhm: Math.max(0.5, Number(c.properties.resistance ?? 24)),
        });
      } else if (c.type === 'relay') {
        resistors.push({
          compId: c.id,
          portA: `${c.id}::A1`,
          portB: `${c.id}::A2`,
          resistanceOhm: Math.max(0.5, Number(c.properties.resistance ?? 120)),
        });
      }
    }

    // Build resistive adjacency between net roots for exact DC nodal analysis (KCL + Ohm's law)
    const netRoots = new Set<string>();
    for (const pk of allPorts) netRoots.add(uf.find(pk));

    const resAdj = new Map<string, Array<{ nbr: string; g: number }>>();
    for (const r of resistors) {
      const ra = uf.find(r.portA);
      const rb = uf.find(r.portB);
      if (ra === rb) continue;
      const g = 1 / r.resistanceOhm;
      if (!resAdj.has(ra)) resAdj.set(ra, []);
      if (!resAdj.has(rb)) resAdj.set(rb, []);
      resAdj.get(ra)!.push({ nbr: rb, g });
      resAdj.get(rb)!.push({ nbr: ra, g });
    }

    // Solve nodal voltages via Gauss-Seidel (converges to machine precision in ~30 sweeps)
    const netV = new Map<string, number>();
    for (const nr of netRoots) {
      netV.set(nr, fixedVoltage.get(nr) ?? 0);
    }

    for (let iter = 0; iter < 40; iter++) {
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
        let sumGV = 0;
        let sumG = 0;
        for (const e of edges) {
          sumGV += e.g * (netV.get(e.nbr) ?? 0);
          sumG += e.g;
        }
        if (sumG > 0) {
          netV.set(nr, sumGV / sumG);
        }
      }
    }

    // Evaluate Digital Logic Gates using solved node voltages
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
        // Only accumulate time once per physics step (final pass)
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
        // Check 24V power terminal (auto-powered unless user wired 24V terminal and it's 0V, or auto_power=false)
        const v24Wired = elecConns.some(
          (ec) => ec.u === `${c.id}::24V` || ec.v === `${c.id}::24V`
        );
        const v24 = netV.get(uf.find(`${c.id}::24V`)) ?? 0;
        const v0 = netV.get(uf.find(`${c.id}::0V`)) ?? 0;
        const powered = v24Wired
          ? v24 - v0 >= 15
          : c.properties.auto_power !== false;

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
      }
    }

    // Re-check fuse overcurrent trips before final pass
    let fuseTripped = false;
    if (pass < 4) {
      for (const r of resistors) {
        const vA = netV.get(uf.find(r.portA)) ?? 0;
        const vB = netV.get(uf.find(r.portB)) ?? 0;
        const currentA = Math.abs(vA - vB) / r.resistanceOhm;
        for (const f of elecComps) {
          if (f.type !== 'fuse' || states[f.id]?.blown) continue;
          const rating = Math.max(0.1, Number(f.properties.rating_a ?? 5));
          const fRoot = uf.find(`${f.id}::1`);
          if ((fRoot === uf.find(r.portA) || fRoot === uf.find(r.portB)) && currentA > rating) {
            states[f.id].blown = true;
            fuseTripped = true;
          }
        }
      }
    }

    // Collect closed internal conducting edges for per-branch current flow accounting
    const closedEdges: Array<[string, string]> = [];
    for (const c of elecComps) {
      const k = (lbl: string) => `${c.id}::${lbl}`;
      if (c.type === 'ground') {
        closedEdges.push([k('G'), GND_BUS]);
      } else if (c.type === 'rail_24v') {
        closedEdges.push([k('T1'), k('T2')], [k('T2'), k('T3')], [k('T3'), k('T4')]);
      } else if (c.type === 'rail_0v') {
        closedEdges.push(
          [k('T1'), GND_BUS],
          [k('T2'), GND_BUS],
          [k('T3'), GND_BUS],
          [k('T4'), GND_BUS]
        );
      } else if (c.type === 'switch_toggle' || c.type === 'switch_push') {
        if (Boolean(c.properties.actuated)) closedEdges.push([k('1'), k('2')]);
      } else if (c.type === 'switch_push_nc' || c.type === 'estop_nc') {
        if (!Boolean(c.properties.actuated)) closedEdges.push([k('1'), k('2')]);
      } else if (c.type === 'limit_switch_no') {
        if (triggeredLimitIds?.has(c.id)) closedEdges.push([k('1'), k('2')]);
      } else if (c.type === 'limit_switch_nc') {
        if (!triggeredLimitIds?.has(c.id)) closedEdges.push([k('1'), k('2')]);
      } else if (INDUSTRIAL_SENSOR_TYPES.has(c.type)) {
        const ev = sensorEvalMap.get(c.id);
        if (ev && sensorPoweredMap.get(c.id) && ev.outputActive) {
          closedEdges.push([ev.outputType === 'PNP' ? k('+') : k('-'), k('OUT')]);
        }
      } else if (c.type === 'relay_contact_no') {
        if (energizedRelayTags.has(normalizeTag(c.properties.tag, 'K1'))) closedEdges.push([k('1'), k('2')]);
      } else if (c.type === 'relay_contact_nc') {
        if (!energizedRelayTags.has(normalizeTag(c.properties.tag, 'K1'))) closedEdges.push([k('1'), k('2')]);
      } else if (c.type === 'fuse') {
        if (!states[c.id]?.blown) closedEdges.push([k('1'), k('2')]);
      }
    }

    // Re-evaluate energized relay coils & 3-wire sensor power rails so contacts/outputs switch cleanly in the same step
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
    for (const c of elecComps) {
      if (c.type !== 'relay') continue;
      const v1 = netV.get(uf.find(`${c.id}::A1`)) ?? 0;
      const v2 = netV.get(uf.find(`${c.id}::A2`)) ?? 0;
      const rOhm = Math.max(0.5, Number(c.properties.resistance ?? 120));
      const vDrop = Math.abs(v1 - v2);
      if (vDrop >= 3.0 && vDrop / rOhm > 0.005) {
        nextRelayTags.add(normalizeTag(c.properties.tag, 'K1'));
      }
    }
    energizedRelayTags = nextRelayTags;

    finalNetVoltage = netV;
    finalUf = uf;
    finalResistors = resistors;
    finalClosedInternalEdges = closedEdges;
    finalGroundBus = GND_BUS;
    finalNodeVoltage = new Map<string, number>();
    for (const pk of allPorts) {
      finalNodeVoltage.set(pk, netV.get(uf.find(pk)) ?? 0);
    }

    if (pass === 4 && !fuseTripped) break;
  }

  // Exact per-net KCL current accounting & per-port current injections (zero cross-circuit bleeding)
  // netOutflowA[netRoot] = total current leaving `netRoot` through resistive loads (positive => supplied by source on that net)
  const netOutflowA = new Map<string, number>();
  // portInjectionA[portKey] = net external current entering the wire graph at `portKey`
  const portInjectionA = new Map<string, number>();

  const addMap = (m: Map<string, number>, key: string, delta: number) => {
    m.set(key, (m.get(key) ?? 0) + delta);
  };

  for (const r of finalResistors) {
    const vA = finalNodeVoltage.get(r.portA) ?? 0;
    const vB = finalNodeVoltage.get(r.portB) ?? 0;
    const signedI = (vA - vB) / r.resistanceOhm; // Positive: A -> B through resistor
    const ra = finalUf.find(r.portA);
    const rb = finalUf.find(r.portB);
    addMap(netOutflowA, ra, signedI);
    addMap(netOutflowA, rb, -signedI);
    // Resistor withdraws signedI from wire node A and injects signedI into wire node B
    addMap(portInjectionA, r.portA, -signedI);
    addMap(portInjectionA, r.portB, signedI);
  }

  // Count active non-shorted supplies per positive net & return sinks per negative/ground net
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

  // Inject source currents at positive terminals and return sink currents at negative/ground terminals
  for (const [posRoot, portKeys] of activeSuppliesPerPosNet.entries()) {
    const netI = Math.max(0, netOutflowA.get(posRoot) ?? 0);
    const share = netI / Math.max(1, portKeys.length);
    for (const pk of portKeys) {
      addMap(portInjectionA, pk, share);
    }
  }

  // Also credit active digital/PLC/pressure-switch high-side drivers on any driven net without a DC supply
  for (const c of elecComps) {
    const drivePorts: string[] = [];
    if (c.type === 'pressure_switch' && states[c.id]?.open) {
      drivePorts.push(`${c.id}::S`);
    } else if (DIGITAL_TYPES.has(c.type)) {
      if (c.type === 'plc_8i8o') {
        for (const outPort of PLC_OUTPUT_PORTS) {
          if (states[c.id]?.plcOutputs?.[outPort]) {
            drivePorts.push(`${c.id}::${outPort}`);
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

  // Solve exact per-wire current across each conducting equipotential net via spanning-tree DFS
  interface WireGraphEdge {
    to: string;
    edgeId: string;
    connId?: string;
  }
  const wireAdj = new Map<string, WireGraphEdge[]>();
  const addGraphEdge = (u: string, v: string, edgeId: string, connId?: string) => {
    if (!wireAdj.has(u)) wireAdj.set(u, []);
    if (!wireAdj.has(v)) wireAdj.set(v, []);
    wireAdj.get(u)!.push({ to: v, edgeId, connId });
    wireAdj.get(v)!.push({ to: u, edgeId, connId });
  };

  for (const ec of elecConns) {
    addGraphEdge(ec.u, ec.v, `conn:${ec.conn.id}`, ec.conn.id);
  }
  finalClosedInternalEdges.forEach(([u, v], idx) => {
    addGraphEdge(u, v, `int:${idx}`);
  });

  const connCurrentA = new Map<string, number>();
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
    return subtreeSum;
  };

  for (const node of wireAdj.keys()) {
    if (!visitedNodes.has(node)) {
      dfsCurrent(node, null);
    }
  }

  // Write final electrical states (voltage drop, Ohm's law current, continuity-verified energization)
  for (const c of elecComps) {
    const st = states[c.id];
    if (!st) continue;

    if (c.type === 'lamp' || c.type === 'solenoid') {
      const vA = finalNodeVoltage.get(`${c.id}::A`) ?? 0;
      const vK = finalNodeVoltage.get(`${c.id}::K`) ?? 0;
      const vDrop = Math.abs(vA - vK);
      const rOhm = Math.max(0.5, Number(c.properties.resistance ?? (c.type === 'solenoid' ? 24 : 48)));
      const currentA = vDrop / rOhm;
      st.voltage = Number(vDrop.toFixed(2));
      st.currentA = Number(currentA.toFixed(3));
      st.energized = vDrop >= 3.0 && currentA > 0.005;
      st.shortCircuit = false;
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

  // Update power supplies & +24V rails with circuit-specific current delivered on their own positive net
  for (const c of elecComps) {
    if (c.type !== 'dc_supply' && c.type !== 'battery' && c.type !== 'rail_24v') continue;
    const st = states[c.id];
    if (!st) continue;
    const isShort = shortDetectedOnSupply.has(c.id);
    const on = c.properties.running !== false;
    const ratedV = on ? Math.max(0, Number(c.properties.voltage ?? (c.type === 'battery' ? 12 : 24))) : 0;

    st.shortCircuit = isShort;
    if (isShort) {
      st.voltage = 0;
      st.currentA = Number((ratedV / 0.1).toFixed(1)); // Fault current
      st.energized = false;
    } else {
      const posKey = c.type === 'rail_24v' ? `${c.id}::T1` : `${c.id}::+`;
      const posRoot = finalUf.find(posKey);
      const shareCount = Math.max(1, activeSuppliesPerPosNet.get(posRoot)?.length ?? 1);
      const supplyCurrentA = on ? Math.max(0, netOutflowA.get(posRoot) ?? 0) / shareCount : 0;
      st.voltage = Number((finalNodeVoltage.get(posKey) ?? 0).toFixed(2));
      st.currentA = Number(supplyCurrentA.toFixed(3));
      st.energized = on && st.voltage > 0;
    }
  }

  // Populate connection visual states using exact per-wire branch current
  for (const ec of elecConns) {
    const vu = finalNodeVoltage.get(ec.u) ?? 0;
    const vv = finalNodeVoltage.get(ec.v) ?? 0;
    const maxV = Math.max(vu, vv);
    const energized = maxV >= 3.0;
    const branchI = connCurrentA.get(ec.conn.id) ?? 0;
    const isFlowing = ec.domain === 'digital' ? energized : branchI > 0.005;

    connStates[ec.conn.id] = {
      pressureBar: 0,
      currentA: Number(branchI.toFixed(3)),
      energized,
      flowing: isFlowing,
      domain: ec.domain,
    };
  }

  // Keep references clean
  void finalNetVoltage;
  void finalGroundBus;
}
