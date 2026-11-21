import {
  CircuitComponent,
  CircuitConnection,
  ComponentSimState,
  SimMode,
  SimulationSnapshot,
} from '../types/circuit';
import {
  CYLINDER_TYPES,
  DIGITAL_TYPES,
  DIRECTIONAL_VALVE_TYPES,
  DRAIN_TYPES,
  ELECTRICAL_TYPES,
  GAUGE_TYPES,
  INTERACTIVE_SWITCH_TYPES,
  MOTOR_TYPES,
  PRESSURE_SOURCE_TYPES,
  SYMBOL_MAP,
  THREE_POS_VALVE_TYPES,
  findPortOnComponent,
} from '../symbols/catalog';

const BAR_TO_PA = 1e5;

/**
 * Port-aware hydraulic, pneumatic, electrical, and digital simulation engine.
 * Fixes every physics bug from FluidSim Linux:
 * - True port-level pressure propagation (P, A, B, T, R, S, X, C)
 * - Correct double-acting cylinder force sign (F_net = F_A - F_B)
 * - Consistent bar / L/min engineering units (no 1000x or bar-vs-Pa mismatches)
 * - Gauge pressures (0 bar = atmosphere; no false vacuum suction on drain)
 * - Real check valves, relief valves, reducers, throttles, shuttle/AND valves
 * - Working electrical circuits and digital logic gates
 */
export class FluidSimEngine {
  public mode: SimMode = 'hydraulic';
  public time = 0;
  public readonly dt = 0.02; // 50 Hz fixed physics step
  public states: Record<string, ComponentSimState> = {};

  setMode(mode: SimMode) {
    this.mode = mode;
  }

  reset() {
    this.time = 0;
    this.states = {};
  }

  private ensureState(comp: CircuitComponent): ComponentSimState {
    if (!this.states[comp.id]) {
      const defaults: ComponentSimState = {
        portPressures: {},
        portVoltages: {},
        portLogic: {},
      };
      if (CYLINDER_TYPES.has(comp.type)) {
        defaults.position = 0;
        defaults.velocity = 0;
        defaults.pressureA = 0;
        defaults.pressureB = 0;
      } else if (DIRECTIONAL_VALVE_TYPES.has(comp.type)) {
        defaults.valvePos = Number(comp.properties.valve_pos ?? (comp.properties.actuated ? 1 : 0));
        defaults.actuated = defaults.valvePos !== 0;
      } else if (MOTOR_TYPES.has(comp.type)) {
        defaults.speed = 0;
        defaults.torque = 0;
        defaults.angle = 0;
      } else if (DRAIN_TYPES.has(comp.type)) {
        defaults.level = 0.78;
      } else if (comp.type === 'timer') {
        defaults.timerAcc = 0;
        defaults.logicOut = false;
      } else if (comp.type === 'sr_latch') {
        defaults.logicOut = false;
      }
      this.states[comp.id] = defaults;
    }
    return this.states[comp.id];
  }

  /** Toggle or cycle actuation state on a directional valve or electrical switch */
  toggleActuation(comp: CircuitComponent): number | boolean {
    const state = this.ensureState(comp);
    if (THREE_POS_VALVE_TYPES.has(comp.type)) {
      const cur = Number(comp.properties.valve_pos ?? 0);
      // Cycle: 0 (Neutral) -> 1 (Extend) -> -1 (Retract) -> 0
      const next = cur === 0 ? 1 : cur === 1 ? -1 : 0;
      comp.properties.valve_pos = next;
      comp.properties.actuated = next !== 0;
      state.valvePos = next;
      state.actuated = next !== 0;
      return next;
    }
    if (DIRECTIONAL_VALVE_TYPES.has(comp.type) || INTERACTIVE_SWITCH_TYPES.has(comp.type)) {
      const next = !Boolean(comp.properties.actuated);
      comp.properties.actuated = next;
      comp.properties.valve_pos = next ? 1 : 0;
      state.actuated = next;
      state.valvePos = next ? 1 : 0;
      return next;
    }
    return false;
  }

  step(components: CircuitComponent[], connections: CircuitConnection[]): SimulationSnapshot {
    this.time += this.dt;

    const compMap = new Map<string, CircuitComponent>();
    for (const c of components) {
      compMap.set(c.id, c);
      const st = this.ensureState(c);
      // Keep directional valve state synced with component properties
      if (DIRECTIONAL_VALVE_TYPES.has(c.type)) {
        const vpos = THREE_POS_VALVE_TYPES.has(c.type)
          ? Number(c.properties.valve_pos ?? (c.properties.actuated ? 1 : 0))
          : c.properties.actuated
            ? 1
            : 0;
        st.valvePos = vpos;
        st.actuated = vpos !== 0;
      }
      if (INTERACTIVE_SWITCH_TYPES.has(c.type)) {
        st.actuated = Boolean(c.properties.actuated);
      }
    }

    // 1. Solve fluid port pressures & throttle restrictions
    const { portPressure, portFlowFactor, connStates } = this.solveFluidNetwork(
      components,
      connections,
      compMap
    );

    // 2. Solve electrical & digital logic network
    this.solveElectricalAndDigital(components, connections, compMap, connStates);

    // 3. Update physical component dynamics (cylinders, motors, gauges, valves)
    for (const c of components) {
      const st = this.ensureState(c);
      const getP = (label: string) => portPressure.get(`${c.id}::${label}`) ?? 0;
      const getFactor = (label: string) => portFlowFactor.get(`${c.id}::${label}`) ?? 1.0;

      // Save all port pressures on component state
      const def = SYMBOL_MAP[c.type];
      const nextPorts: Record<string, number> = {};
      if (def) {
        for (const p of def.ports) {
          nextPorts[p.label] = getP(p.label);
        }
      }
      st.portPressures = nextPorts;

      if (PRESSURE_SOURCE_TYPES.has(c.type)) {
        const running = c.properties.running !== false;
        const isPneumatic = c.type === 'compressor' || c.type === 'air_supply';
        const defaultP = isPneumatic ? 6 : 150;
        const pBar = running
          ? Number(c.properties.pressure ?? c.properties.pressure_max ?? defaultP)
          : 0;
        st.flowRate = running ? Number(c.properties.flow_rate ?? (isPneumatic ? 500 : 30)) : 0;
        st.reading = pBar;
        st.pressureA = getP('P');
      } else if (CYLINDER_TYPES.has(c.type)) {
        const pA = getP('A');
        const pB = getP('B');
        st.pressureA = pA;
        st.pressureB = pB;

        const boreMm = Math.max(10, Number(c.properties.bore ?? 50));
        const rodMm = Math.min(boreMm - 4, Math.max(4, Number(c.properties.rod_diameter ?? 20)));
        const strokeM = Math.max(0.05, Number(c.properties.stroke ?? 200) / 1000);
        const boreArea = (Math.PI * (boreMm / 1000) ** 2) / 4;
        const rodArea = (Math.PI * (rodMm / 1000) ** 2) / 4;
        const annulusArea = Math.max(boreArea * 0.2, boreArea - rodArea);
        const mass = Math.max(0.5, Number(c.properties.mass ?? 4));

        const pos = st.position ?? 0;
        let vel = st.velocity ?? 0;

        // Flow throttle factor scales effective cylinder speed cleanly
        const flowScale = Math.max(0.08, Math.min(1.0, Math.min(getFactor('A'), getFactor('B'))));

        const isSingle =
          c.type === 'cylinder_single' ||
          c.type === 'plunger_cylinder' ||
          c.type === 'pneu_cylinder_single';

        // Scale forces to visual responsiveness while remaining physically proportional
        if (isSingle) {
          const isPneu = c.type === 'pneu_cylinder_single' || this.mode === 'pneumatic';
          const defaultSpringN = (isPneu ? 2.2 : 18) * BAR_TO_PA * boreArea;
          const springK =
            c.properties.spring_k !== undefined
              ? Number(c.properties.spring_k) * (isPneu ? 40 : 250)
              : defaultSpringN;
          const fExtend = pA * BAR_TO_PA * boreArea;
          const fSpring = springK * (0.2 + 0.8 * pos);
          const damping = vel * (isPneu ? 180 : 1200);
          const netForce = fExtend - fSpring - damping;
          const accel = (netForce / (mass * 30)) * flowScale;
          vel += accel * this.dt;
          // Limit realistic stroke velocity
          const maxVel = (isPneu ? 1.8 : 1.1) * flowScale;
          vel = Math.max(-maxVel, Math.min(maxVel, vel));
          const nextPos = pos + (vel * this.dt) / Math.max(0.15, strokeM * 3.5);
          if (nextPos <= 0) {
            st.position = 0;
            st.velocity = 0;
          } else if (nextPos >= 1) {
            st.position = 1;
            st.velocity = 0;
          } else {
            st.position = nextPos;
            st.velocity = vel;
          }
        } else {
          // DOUBLE-ACTING CYLINDER (FIXED SIGN: f_a - f_b!)
          const fA = pA * BAR_TO_PA * boreArea;
          const fB = pB * BAR_TO_PA * annulusArea;
          const isPneu = c.type === 'pneu_cylinder_double' || this.mode === 'pneumatic';
          const damping = vel * (isPneu ? 220 : 1500);
          const netForce = fA - fB - damping;

          // If both chambers are blocked/equal (e.g. 4/3 center-closed), hold position cleanly
          if (Math.abs(pA - pB) < 0.05 && Math.abs(fA - fB) < 5) {
            vel *= 0.6;
            if (Math.abs(vel) < 0.005) vel = 0;
          } else {
            const accel = (netForce / (mass * 35)) * flowScale;
            vel += accel * this.dt;
          }

          const maxVel = (isPneu ? 2.0 : 1.2) * flowScale;
          vel = Math.max(-maxVel, Math.min(maxVel, vel));
          const nextPos = pos + (vel * this.dt) / Math.max(0.15, strokeM * 3.5);
          if (nextPos <= 0) {
            st.position = 0;
            st.velocity = 0;
          } else if (nextPos >= 1) {
            st.position = 1;
            st.velocity = 0;
          } else {
            st.position = nextPos;
            st.velocity = vel;
          }
        }
      } else if (GAUGE_TYPES.has(c.type)) {
        const pBar = getP('P');
        st.reading = pBar;
        st.pressureA = pBar;
        if (c.type === 'pressure_switch') {
          const setP = Number(c.properties.set_pressure ?? 100);
          st.open = pBar >= setP;
          st.energized = st.open;
        }
      } else if (c.type === 'flow_meter') {
        const pA = getP('A');
        const pB = getP('B');
        const active = Math.max(pA, pB) > 0.2;
        const factor = Math.min(getFactor('A'), getFactor('B'));
        st.reading = active ? Number((24 * factor * Math.min(1.5, Math.max(pA, pB) / 50 + 0.3)).toFixed(1)) : 0;
        st.flowRate = st.reading;
      } else if (c.type === 'relief_valve') {
        const pIn = getP('P');
        const setP = Number(c.properties.set_pressure ?? 120);
        st.pressureA = pIn;
        st.open = pIn >= setP - 0.5 && pIn > 0.5;
      } else if (c.type === 'check_valve' || c.type === 'pilot_check_valve') {
        const pA = getP('A');
        const pB = getP('B');
        const pX = getP('X');
        const crack = Number(c.properties.cracking_pressure ?? 0.5);
        st.open = pA > crack || (c.type === 'pilot_check_valve' && pX >= Number(c.properties.pilot_pressure ?? 20));
        st.pressureA = pA;
        st.pressureB = pB;
      } else if (MOTOR_TYPES.has(c.type)) {
        const pIn = c.type === 'motor_bi' ? getP('A') : getP('P');
        const pOut = c.type === 'motor_bi' ? getP('B') : getP('T');
        const dp = pIn - pOut;
        const rpmMax = Number(c.properties.rpm_max ?? 3000);
        const flowScale = getFactor(c.type === 'motor_bi' ? 'A' : 'P');
        if (Math.abs(dp) > 0.5) {
          const frac = Math.max(-1, Math.min(1, dp / (this.mode === 'pneumatic' ? 6 : 120)));
          st.speed = Math.round(frac * rpmMax * 0.65 * flowScale);
          st.torque = Number((Math.abs(dp) * 0.42).toFixed(1));
          st.angle = ((st.angle ?? 0) + (st.speed / 60) * 360 * this.dt * 0.15) % 360;
        } else {
          st.speed = 0;
          st.torque = 0;
        }
      } else if (DRAIN_TYPES.has(c.type)) {
        st.pressureA = 0;
        st.level = 0.78;
      }
    }

    return {
      time: this.time,
      componentStates: { ...this.states },
      connectionStates: connStates,
    };
  }

  /**
   * Iterative port-level pressure & restriction solver.
   * Properly models directional valves, check valves, relief valves,
   * pressure reducers, throttles, shuttle valves (OR), and two-pressure valves (AND).
   */
  private solveFluidNetwork(
    components: CircuitComponent[],
    connections: CircuitConnection[],
    compMap: Map<string, CircuitComponent>
  ) {
    const portPressure = new Map<string, number>();
    const portFlowFactor = new Map<string, number>();

    // Build wire edges between port keys: `${compId}::${portLabel}`
    const wireAdj = new Map<string, string[]>();
    const addWireEdge = (u: string, v: string) => {
      if (!wireAdj.has(u)) wireAdj.set(u, []);
      if (!wireAdj.has(v)) wireAdj.set(v, []);
      wireAdj.get(u)!.push(v);
      wireAdj.get(v)!.push(u);
    };

    const resolvedConns: Array<{ conn: CircuitConnection; u: string; v: string; isFluid: boolean }> = [];
    for (const conn of connections) {
      const fc = compMap.get(conn.from_component);
      const tc = compMap.get(conn.to_component);
      if (!fc || !tc) continue;
      const fp = findPortOnComponent(fc, conn.from_port);
      const tp = findPortOnComponent(tc, conn.to_port);
      if (!fp || !tp) continue;
      const isElec =
        ELECTRICAL_TYPES.has(fc.type) ||
        DIGITAL_TYPES.has(fc.type) ||
        ELECTRICAL_TYPES.has(tc.type) ||
        DIGITAL_TYPES.has(tc.type);
      const u = `${fc.id}::${fp.label}`;
      const v = `${tc.id}::${tp.label}`;
      resolvedConns.push({ conn, u, v, isFluid: !isElec });
      if (!isElec) {
        addWireEdge(u, v);
      }
    }

    // Seed pressure sources and drains
    const drainNodes = new Set<string>();
    const reliefCaps: Array<{ node: string; maxBar: number }> = [];

    for (const c of components) {
      if (PRESSURE_SOURCE_TYPES.has(c.type)) {
        const running = c.properties.running !== false;
        const isPneu = c.type === 'compressor' || c.type === 'air_supply';
        const defaultP = isPneu ? 6 : 150;
        const pBar = running
          ? Number(c.properties.pressure ?? c.properties.pressure_max ?? defaultP)
          : 0;
        portPressure.set(`${c.id}::P`, pBar);
        portFlowFactor.set(`${c.id}::P`, 1.0);
        if (SYMBOL_MAP[c.type]?.ports.some((p) => p.label === 'T')) {
          drainNodes.add(`${c.id}::T`);
        }
      } else if (DRAIN_TYPES.has(c.type)) {
        drainNodes.add(`${c.id}::T`);
        portPressure.set(`${c.id}::T`, 0);
      } else if (c.type === 'relief_valve') {
        const setP = Number(c.properties.set_pressure ?? 120);
        reliefCaps.push({ node: `${c.id}::P`, maxBar: setP });
      }
    }

    // Internal component conduction edges (directed: from -> to with optional pressure cap and flow scale)
    interface InternalLink {
      from: string;
      to: string;
      capBar?: number;
      dropBar?: number;
      flowScale?: number;
    }

    const buildInternalLinks = (): InternalLink[] => {
      const links: InternalLink[] = [];
      for (const c of components) {
        const st = this.ensureState(c);
        const pKey = (lbl: string) => `${c.id}::${lbl}`;

        if (c.type === 'valve_2_2') {
          if (st.valvePos === 1) {
            links.push({ from: pKey('P'), to: pKey('A') });
            links.push({ from: pKey('A'), to: pKey('P') });
          }
        } else if (c.type === 'valve_3_2' || c.type === 'valve_3_2_unloaded') {
          if (st.valvePos === 1) {
            links.push({ from: pKey('P'), to: pKey('A') });
            links.push({ from: pKey('A'), to: pKey('P') });
          } else {
            // Neutral: A vents to T
            links.push({ from: pKey('A'), to: pKey('T') });
            links.push({ from: pKey('T'), to: pKey('A') });
          }
        } else if (c.type === 'valve_4_2') {
          if (st.valvePos === 1) {
            // Actuated: P->A, B->T
            links.push({ from: pKey('P'), to: pKey('A') });
            links.push({ from: pKey('A'), to: pKey('P') });
            links.push({ from: pKey('B'), to: pKey('T') });
            links.push({ from: pKey('T'), to: pKey('B') });
          } else {
            // Neutral: P->B, A->T
            links.push({ from: pKey('P'), to: pKey('B') });
            links.push({ from: pKey('B'), to: pKey('P') });
            links.push({ from: pKey('A'), to: pKey('T') });
            links.push({ from: pKey('T'), to: pKey('A') });
          }
        } else if (c.type === 'valve_4_3') {
          if (st.valvePos === 1) {
            links.push({ from: pKey('P'), to: pKey('A') });
            links.push({ from: pKey('A'), to: pKey('P') });
            links.push({ from: pKey('B'), to: pKey('T') });
            links.push({ from: pKey('T'), to: pKey('B') });
          } else if (st.valvePos === -1) {
            links.push({ from: pKey('P'), to: pKey('B') });
            links.push({ from: pKey('B'), to: pKey('P') });
            links.push({ from: pKey('A'), to: pKey('T') });
            links.push({ from: pKey('T'), to: pKey('A') });
          }
          // valvePos === 0: center-closed blocks all ports
        } else if (c.type === 'valve_5_2') {
          if (st.valvePos === 1) {
            links.push({ from: pKey('P'), to: pKey('A') });
            links.push({ from: pKey('A'), to: pKey('P') });
            links.push({ from: pKey('B'), to: pKey('S') });
            links.push({ from: pKey('S'), to: pKey('B') });
          } else {
            links.push({ from: pKey('P'), to: pKey('B') });
            links.push({ from: pKey('B'), to: pKey('P') });
            links.push({ from: pKey('A'), to: pKey('R') });
            links.push({ from: pKey('R'), to: pKey('A') });
          }
        } else if (c.type === 'valve_5_3') {
          if (st.valvePos === 1) {
            links.push({ from: pKey('P'), to: pKey('A') });
            links.push({ from: pKey('A'), to: pKey('P') });
            links.push({ from: pKey('B'), to: pKey('S') });
            links.push({ from: pKey('S'), to: pKey('B') });
          } else if (st.valvePos === -1) {
            links.push({ from: pKey('P'), to: pKey('B') });
            links.push({ from: pKey('B'), to: pKey('P') });
            links.push({ from: pKey('A'), to: pKey('R') });
            links.push({ from: pKey('R'), to: pKey('A') });
          }
        } else if (c.type === 'check_valve') {
          const crack = Number(c.properties.cracking_pressure ?? 0.5);
          // Only A -> B forward flow! Blocks B -> A reverse flow!
          links.push({ from: pKey('A'), to: pKey('B'), dropBar: crack });
        } else if (c.type === 'pilot_check_valve') {
          const crack = Number(c.properties.cracking_pressure ?? 0.5);
          links.push({ from: pKey('A'), to: pKey('B'), dropBar: crack });
          const pX = portPressure.get(pKey('X')) ?? 0;
          if (pX >= Number(c.properties.pilot_pressure ?? 20)) {
            links.push({ from: pKey('B'), to: pKey('A') });
          }
        } else if (c.type === 'throttle' || c.type === 'one_way_flow_control') {
          const opening = Math.max(0.05, Math.min(1, Number(c.properties.opening ?? 50) / 100));
          links.push({ from: pKey('A'), to: pKey('B'), flowScale: opening });
          links.push({
            from: pKey('B'),
            to: pKey('A'),
            flowScale: c.type === 'one_way_flow_control' ? 1.0 : opening,
          });
        } else if (c.type === 'pressure_reducer' || c.type === 'air_service_unit') {
          const setP = Number(c.properties.set_pressure ?? (c.type === 'air_service_unit' ? 6 : 80));
          links.push({ from: pKey('P'), to: pKey('A'), capBar: setP });
        } else if (c.type === 'filter' || c.type === 'heat_exchanger' || c.type === 'flow_meter') {
          links.push({ from: pKey('A'), to: pKey('B'), dropBar: 0.2 });
          links.push({ from: pKey('B'), to: pKey('A'), dropBar: 0.2 });
        } else if (c.type === 'quick_exhaust') {
          links.push({ from: pKey('P'), to: pKey('A') });
          links.push({ from: pKey('A'), to: pKey('R') });
        }
      }
      return links;
    };

    // Relaxation loop to propagate pressures & handle relief valve clamping + logic valves
    for (let iter = 0; iter < 14; iter++) {
      const links = buildInternalLinks();

      // Propagate across direct wire connections
      for (const [u, nbrs] of wireAdj.entries()) {
        const pu = portPressure.get(u) ?? 0;
        const fu = portFlowFactor.get(u) ?? 1.0;
        if (pu <= 0) continue;
        for (const v of nbrs) {
          if (drainNodes.has(v)) continue;
          const pv = portPressure.get(v) ?? 0;
          if (pu > pv) {
            portPressure.set(v, pu);
            portFlowFactor.set(v, Math.min(portFlowFactor.get(v) ?? 1.0, fu));
          }
        }
      }

      // Propagate across internal component paths
      for (const link of links) {
        if (drainNodes.has(link.to)) continue;
        const pFrom = portPressure.get(link.from) ?? 0;
        if (pFrom <= 0) continue;
        let pOut = Math.max(0, pFrom - (link.dropBar ?? 0));
        if (link.capBar !== undefined) {
          pOut = Math.min(pOut, link.capBar);
        }
        const cur = portPressure.get(link.to) ?? 0;
        if (pOut > cur) {
          portPressure.set(link.to, pOut);
          const fFrom = portFlowFactor.get(link.from) ?? 1.0;
          portFlowFactor.set(link.to, Math.min(fFrom, link.flowScale ?? 1.0));
        }
      }

      // Shuttle (OR) and Two-Pressure (AND) pneumatic logic valves
      for (const c of components) {
        if (c.type === 'shuttle_valve') {
          const pA = portPressure.get(`${c.id}::A`) ?? 0;
          const pB = portPressure.get(`${c.id}::B`) ?? 0;
          portPressure.set(`${c.id}::C`, Math.max(pA, pB));
        } else if (c.type === 'two_pressure_valve') {
          const pA = portPressure.get(`${c.id}::A`) ?? 0;
          const pB = portPressure.get(`${c.id}::B`) ?? 0;
          portPressure.set(`${c.id}::C`, pA > 0.2 && pB > 0.2 ? Math.min(pA, pB) : 0);
        }
      }

      // Apply relief valve pressure ceiling on connected upstream manifold
      for (const rv of reliefCaps) {
        const pRv = portPressure.get(rv.node) ?? 0;
        if (pRv > rv.maxBar) {
          // Clamp entire directly wired manifold connected to rv.node
          const visited = new Set<string>([rv.node]);
          const q = [rv.node];
          while (q.length) {
            const cur = q.shift()!;
            const pc = portPressure.get(cur) ?? 0;
            if (pc > rv.maxBar) portPressure.set(cur, rv.maxBar);
            for (const nxt of wireAdj.get(cur) ?? []) {
              if (!visited.has(nxt)) {
                visited.add(nxt);
                q.push(nxt);
              }
            }
          }
        }
      }
    }

    // Build connection state map for rendering pressurized blue lines & flow animation
    const connStates: SimulationSnapshot['connectionStates'] = {};
    for (const rc of resolvedConns) {
      if (!rc.isFluid) continue;
      const p = Math.max(portPressure.get(rc.u) ?? 0, portPressure.get(rc.v) ?? 0);
      connStates[rc.conn.id] = {
        pressureBar: p,
        energized: p > 0.5,
        flowing: p > 0.5,
        domain: 'fluid',
      };
    }

    return { portPressure, portFlowFactor, connStates };
  }

  /**
   * Real-time electrical & digital logic solver (DC 24V, switches, lamps, relays,
   * solenoids, AND/OR/NOT/NAND/NOR/XOR gates, Timer, SR Latch, PLC).
   */
  private solveElectricalAndDigital(
    components: CircuitComponent[],
    connections: CircuitConnection[],
    compMap: Map<string, CircuitComponent>,
    connStates: SimulationSnapshot['connectionStates']
  ) {
    const nodeHigh = new Map<string, boolean>();
    const nodeVolt = new Map<string, number>();

    const wireAdj = new Map<string, string[]>();
    const elecConns: Array<{ conn: CircuitConnection; u: string; v: string; domain: 'electrical' | 'digital' }> = [];

    for (const conn of connections) {
      const fc = compMap.get(conn.from_component);
      const tc = compMap.get(conn.to_component);
      if (!fc || !tc) continue;
      const isElec =
        ELECTRICAL_TYPES.has(fc.type) ||
        DIGITAL_TYPES.has(fc.type) ||
        ELECTRICAL_TYPES.has(tc.type) ||
        DIGITAL_TYPES.has(tc.type);
      if (!isElec) continue;
      const fp = findPortOnComponent(fc, conn.from_port);
      const tp = findPortOnComponent(tc, conn.to_port);
      if (!fp || !tp) continue;
      const u = `${fc.id}::${fp.label}`;
      const v = `${tc.id}::${tp.label}`;
      if (!wireAdj.has(u)) wireAdj.set(u, []);
      if (!wireAdj.has(v)) wireAdj.set(v, []);
      wireAdj.get(u)!.push(v);
      wireAdj.get(v)!.push(u);
      const isDig = DIGITAL_TYPES.has(fc.type) || DIGITAL_TYPES.has(tc.type);
      elecConns.push({ conn, u, v, domain: isDig ? 'digital' : 'electrical' });
    }

    // Seed power sources & active pressure switches
    for (const c of components) {
      if (c.type === 'dc_supply' || c.type === 'battery') {
        const on = c.properties.running !== false;
        const v = on ? Number(c.properties.voltage ?? (c.type === 'battery' ? 12 : 24)) : 0;
        nodeVolt.set(`${c.id}::+`, v);
        nodeHigh.set(`${c.id}::+`, on && v > 0);
        nodeVolt.set(`${c.id}::-`, 0);
      } else if (c.type === 'pressure_switch') {
        const st = this.ensureState(c);
        if (st.open) {
          nodeHigh.set(`${c.id}::S`, true);
          nodeVolt.set(`${c.id}::S`, 24);
        }
      }
    }

    // Propagate electrical signals and evaluate logic gates iteratively
    for (let iter = 0; iter < 8; iter++) {
      // Wire propagation
      for (const [u, nbrs] of wireAdj.entries()) {
        const hi = nodeHigh.get(u) ?? false;
        const vu = nodeVolt.get(u) ?? 0;
        if (!hi) continue;
        for (const v of nbrs) {
          if (!nodeHigh.get(v)) {
            nodeHigh.set(v, true);
            nodeVolt.set(v, Math.max(nodeVolt.get(v) ?? 0, vu || 24));
          }
        }
      }

      // Component conduction & logic evaluation
      for (const c of components) {
        const st = this.ensureState(c);
        const k = (lbl: string) => `${c.id}::${lbl}`;
        const hi = (lbl: string) => Boolean(nodeHigh.get(k(lbl)));

        if (c.type === 'switch_toggle' || c.type === 'switch_push') {
          if (Boolean(c.properties.actuated)) {
            if (hi('1')) {
              nodeHigh.set(k('2'), true);
              nodeVolt.set(k('2'), nodeVolt.get(k('1')) ?? 24);
            }
            if (hi('2')) {
              nodeHigh.set(k('1'), true);
              nodeVolt.set(k('1'), nodeVolt.get(k('2')) ?? 24);
            }
          }
        } else if (c.type === 'switch_push_nc') {
          if (!Boolean(c.properties.actuated)) {
            if (hi('1')) {
              nodeHigh.set(k('2'), true);
              nodeVolt.set(k('2'), nodeVolt.get(k('1')) ?? 24);
            }
            if (hi('2')) {
              nodeHigh.set(k('1'), true);
              nodeVolt.set(k('1'), nodeVolt.get(k('2')) ?? 24);
            }
          }
        } else if (c.type === 'fuse') {
          if (hi('1')) {
            nodeHigh.set(k('2'), true);
            nodeVolt.set(k('2'), nodeVolt.get(k('1')) ?? 24);
          }
          if (hi('2')) {
            nodeHigh.set(k('1'), true);
            nodeVolt.set(k('1'), nodeVolt.get(k('2')) ?? 24);
          }
        } else if (c.type === 'and_gate') {
          const out = hi('A') && hi('B');
          st.logicOut = out;
          nodeHigh.set(k('Y'), out);
          nodeVolt.set(k('Y'), out ? 24 : 0);
        } else if (c.type === 'or_gate') {
          const out = hi('A') || hi('B');
          st.logicOut = out;
          nodeHigh.set(k('Y'), out);
          nodeVolt.set(k('Y'), out ? 24 : 0);
        } else if (c.type === 'not_gate') {
          const out = !hi('A');
          st.logicOut = out;
          nodeHigh.set(k('Y'), out);
          nodeVolt.set(k('Y'), out ? 24 : 0);
        } else if (c.type === 'nand_gate') {
          const out = !(hi('A') && hi('B'));
          st.logicOut = out;
          nodeHigh.set(k('Y'), out);
          nodeVolt.set(k('Y'), out ? 24 : 0);
        } else if (c.type === 'nor_gate') {
          const out = !(hi('A') || hi('B'));
          st.logicOut = out;
          nodeHigh.set(k('Y'), out);
          nodeVolt.set(k('Y'), out ? 24 : 0);
        } else if (c.type === 'xor_gate') {
          const out = hi('A') !== hi('B');
          st.logicOut = out;
          nodeHigh.set(k('Y'), out);
          nodeVolt.set(k('Y'), out ? 24 : 0);
        } else if (c.type === 'sr_latch') {
          if (hi('R')) st.logicOut = false;
          else if (hi('S')) st.logicOut = true;
          const out = Boolean(st.logicOut);
          nodeHigh.set(k('Q'), out);
          nodeVolt.set(k('Q'), out ? 24 : 0);
        } else if (c.type === 'timer') {
          const delay = Math.max(0.1, Number(c.properties.delay_s ?? 2.0));
          if (iter === 0) {
            if (hi('IN')) {
              st.timerAcc = Math.min(delay, (st.timerAcc ?? 0) + this.dt);
            } else {
              st.timerAcc = 0;
            }
          }
          const out = (st.timerAcc ?? 0) >= delay - 1e-4;
          st.logicOut = out;
          nodeHigh.set(k('OUT'), out);
          nodeVolt.set(k('OUT'), out ? 24 : 0);
        } else if (c.type === 'plc') {
          const mode = String(c.properties.logic ?? 'AND').toUpperCase();
          const i1 = hi('I1');
          const i2 = hi('I2');
          const q1 = mode === 'OR' ? i1 || i2 : mode === 'XOR' ? i1 !== i2 : i1 && i2;
          const q2 = !q1;
          st.logicOut = q1;
          nodeHigh.set(k('Q1'), q1);
          nodeVolt.set(k('Q1'), q1 ? 24 : 0);
          nodeHigh.set(k('Q2'), q2);
          nodeVolt.set(k('Q2'), q2 ? 24 : 0);
        }
      }
    }

    // Update load states (lamps, solenoids, relays)
    for (const c of components) {
      const st = this.ensureState(c);
      if (c.type === 'lamp' || c.type === 'solenoid') {
        const high = Boolean(nodeHigh.get(`${c.id}::A`));
        st.energized = high;
        st.voltage = high ? nodeVolt.get(`${c.id}::A`) ?? 24 : 0;
      } else if (c.type === 'relay') {
        const high = Boolean(nodeHigh.get(`${c.id}::A1`));
        st.energized = high;
        st.voltage = high ? nodeVolt.get(`${c.id}::A1`) ?? 24 : 0;
      } else if (c.type === 'dc_supply' || c.type === 'battery') {
        st.voltage = nodeVolt.get(`${c.id}::+`) ?? 0;
        st.energized = st.voltage > 0;
      }
    }

    for (const ec of elecConns) {
      const energized = Boolean(nodeHigh.get(ec.u) || nodeHigh.get(ec.v));
      connStates[ec.conn.id] = {
        pressureBar: 0,
        energized,
        flowing: energized,
        domain: ec.domain,
      };
    }
  }
}
