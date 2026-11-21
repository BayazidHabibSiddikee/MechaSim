import {
  CircuitComponent,
  CircuitConnection,
  ComponentSimState,
  SimulationSnapshot,
} from '../types/circuit';
import {
  DIGITAL_TYPES,
  ELECTRICAL_TYPES,
  findPortOnComponent,
} from '../symbols/catalog';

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

/**
 * Closed-loop DC electrical & digital logic solver:
 * - Enforces complete electrical circuit continuity (positive source -> switch -> load -> return `-` / `0V GND`)
 * - Computes nodal voltages and Ohm's law branch current I = ΔV / R across loads
 * - Detects open circuits (floating return terminal -> 0 A, load stays OFF)
 * - Detects short circuits (direct zero-resistance path from `+` to `-`/`GND`) and trips inline fuses
 * - Evaluates all digital logic gates (AND, OR, NOT, NAND, NOR, XOR, SR Latch, On-Delay Timer, PLC)
 */
export function solveElectricalAndDigital(
  components: CircuitComponent[],
  connections: CircuitConnection[],
  compMap: Map<string, CircuitComponent>,
  states: Record<string, ComponentSimState>,
  connStates: SimulationSnapshot['connectionStates'],
  dt: number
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

  // Seed energized relay tags from prior step so industrial seal-in/latching circuits hold cleanly
  let energizedRelayTags = new Set<string>();
  for (const c of elecComps) {
    if (c.type === 'relay' && states[c.id]?.energized) {
      energizedRelayTags.add(normalizeTag(c.properties.tag, 'K1'));
    }
  }

  // Helper to build conducting equipotential nets (wires + closed switches + relay contacts + intact fuses + common GND bus)
  const buildNets = (activeRelayTags: Set<string>) => {
    const uf = new UnionFind();
    const allPorts = new Set<string>();

    const register = (pk: string) => {
      uf.find(pk);
      allPorts.add(pk);
    };

    // Common chassis ground rail uniting all `ground` symbols
    const GND_BUS = '__COMMON_GND__';
    let hasGround = false;

    for (const c of elecComps) {
      const k = (lbl: string) => `${c.id}::${lbl}`;
      if (c.type === 'dc_supply' || c.type === 'battery') {
        register(k('+'));
        register(k('-'));
      } else if (c.type === 'ground') {
        register(k('G'));
        uf.union(k('G'), GND_BUS);
        hasGround = true;
      } else if (c.type === 'switch_toggle' || c.type === 'switch_push') {
        register(k('1'));
        register(k('2'));
        if (Boolean(c.properties.actuated)) {
          uf.union(k('1'), k('2'));
        }
      } else if (c.type === 'switch_push_nc') {
        register(k('1'));
        register(k('2'));
        if (!Boolean(c.properties.actuated)) {
          uf.union(k('1'), k('2'));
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

    return { uf, allPorts, GND_BUS, hasGround };
  };

  // Iterative pass (allows relay contacts, digital gates & fuse trips to settle cleanly)
  let finalNodeVoltage = new Map<string, number>();
  let finalNetVoltage = new Map<string, number>();
  let shortDetectedOnSupply = new Set<string>();

  for (let pass = 0; pass < 5; pass++) {
    const { uf, allPorts, GND_BUS, hasGround } = buildNets(energizedRelayTags);
    shortDetectedOnSupply = new Set<string>();

    // Collect fixed voltage sources (netRoot -> voltage)
    const fixedVoltage = new Map<string, number>();
    const groundRoots = new Set<string>();

    if (hasGround) {
      groundRoots.add(uf.find(GND_BUS));
    }

    // 1. Check for direct short-circuits on DC supplies / batteries
    for (const c of elecComps) {
      if (c.type !== 'dc_supply' && c.type !== 'battery') continue;
      const on = c.properties.running !== false;
      const vSupply = on ? Math.max(0, Number(c.properties.voltage ?? (c.type === 'battery' ? 12 : 24))) : 0;
      const posRoot = uf.find(`${c.id}::+`);
      const negRoot = uf.find(`${c.id}::-`);

      groundRoots.add(negRoot);

      if (on && vSupply > 0 && posRoot === negRoot) {
        // Direct short circuit between + and -! Check if any intact fuse sits on this shorted net
        const inlineFuses = elecComps.filter(
          (f) => f.type === 'fuse' && !states[f.id]?.blown && uf.find(`${f.id}::1`) === posRoot
        );
        if (inlineFuses.length > 0) {
          for (const f of inlineFuses) {
            states[f.id].blown = true;
            states[f.id].shortCircuit = true;
          }
          // Re-run pass with blown fuse breaking the short
          continue;
        } else {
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
      } else if (c.type === 'pressure_switch') {
        if (states[c.id]?.open) {
          const r = uf.find(`${c.id}::S`);
          if (!groundRoots.has(r)) {
            fixedVoltage.set(r, Math.max(fixedVoltage.get(r) ?? 0, 24));
          }
        }
      }
    }

    // Apply digital output drivers from previous pass / current logic states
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
        if (c.type === 'plc') {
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

    // Re-evaluate energized relay coils so NO/NC contacts switch within the same simulation step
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
    finalNodeVoltage = new Map<string, number>();
    for (const pk of allPorts) {
      finalNodeVoltage.set(pk, netV.get(uf.find(pk)) ?? 0);
    }

    if (pass === 4 && !fuseTripped) break;
  }

  // Write final electrical states (voltage drop, Ohm's law current, continuity-verified energization)
  let totalLoadCurrentA = 0;

  for (const c of elecComps) {
    const st = states[c.id];
    if (!st) continue;

    if (c.type === 'lamp' || c.type === 'solenoid') {
      const vA = finalNodeVoltage.get(`${c.id}::A`) ?? 0;
      const vK = finalNodeVoltage.get(`${c.id}::K`) ?? 0;
      const vDrop = Math.abs(vA - vK);
      const rOhm = Math.max(0.5, Number(c.properties.resistance ?? (c.type === 'solenoid' ? 24 : 48)));
      const currentA = vDrop / rOhm;
      // Only energizes when real current flows across a complete closed loop (vDrop >= 3V)!
      // Note: if K is floating (open circuit), nodal analysis yields vK == vA => vDrop == 0 => OFF!
      st.voltage = Number(vDrop.toFixed(2));
      st.currentA = Number(currentA.toFixed(3));
      st.energized = vDrop >= 3.0 && currentA > 0.005;
      st.shortCircuit = false;
      totalLoadCurrentA += currentA;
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
      totalLoadCurrentA += currentA;
    } else if (c.type === 'switch_toggle' || c.type === 'switch_push' || c.type === 'switch_push_nc') {
      const v1 = finalNodeVoltage.get(`${c.id}::1`) ?? 0;
      const v2 = finalNodeVoltage.get(`${c.id}::2`) ?? 0;
      st.voltage = Number(Math.max(v1, v2).toFixed(2));
      st.energized = st.voltage >= 3.0;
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
    } else if (c.type === 'ground') {
      st.voltage = 0;
      st.currentA = Number(totalLoadCurrentA.toFixed(3));
      st.energized = false;
    }
  }

  // Update power supplies with total current and short-circuit fault flags
  for (const c of elecComps) {
    if (c.type !== 'dc_supply' && c.type !== 'battery') continue;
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
      st.voltage = Number((finalNodeVoltage.get(`${c.id}::+`) ?? 0).toFixed(2));
      st.currentA = Number(totalLoadCurrentA.toFixed(3));
      st.energized = on && st.voltage > 0;
    }
  }

  // Populate connection visual states
  for (const ec of elecConns) {
    const vu = finalNodeVoltage.get(ec.u) ?? 0;
    const vv = finalNodeVoltage.get(ec.v) ?? 0;
    const maxV = Math.max(vu, vv);
    const energized = maxV >= 3.0;
    connStates[ec.conn.id] = {
      pressureBar: 0,
      energized,
      flowing: energized && (totalLoadCurrentA > 0.005 || ec.domain === 'digital'),
      domain: ec.domain,
    };
  }

  // Keep reference to finalNetVoltage unused warning clean
  void finalNetVoltage;
}
