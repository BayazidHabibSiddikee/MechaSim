import {
  CircuitComponent,
  CircuitConnection,
  ComponentSimState,
  SimMode,
  SimulationSnapshot,
} from '../types/circuit';
import {
  CYLINDER_TYPES,
  DIRECTIONAL_VALVE_TYPES,
  DRAIN_TYPES,
  INTERACTIVE_SWITCH_TYPES,
  MOTOR_TYPES,
  THREE_POS_VALVE_TYPES,
} from '../symbols/catalog';
import {
  FluidSolverContext,
  createFluidSolverContext,
  solveHydraulicSystem,
} from './solver/hydraulicSolver';
import { solveElectricalAndDigital } from './electricalSolver';

/**
 * Modular multi-domain mechatronics simulation orchestrator.
 * Separates physics into three pure, React-independent solvers:
 *   1. Hydraulic/pneumatic network solver (solver/networkSolver.ts + solver/hydraulicSolver.ts) — manifold topology, volumetric flow conservation, pressure-flow laws, proportional relief cracking, adiabatic accumulators & cavitation
 *   2. Mechanical dynamics solver (mechanicalSolver.ts) — Newton's 2nd law cylinders & displacement-torque motors
 *   3. Electrical & digital solver (electricalSolver.ts) — closed-loop continuity, Ohm's law, relay ladder contacts, short-circuit/fuse protection, logic gates
 */
export class FluidSimEngine {
  public mode: SimMode = 'hydraulic';
  public time = 0;
  public readonly dt = 0.02; // 50 Hz deterministic physics step
  public states: Record<string, ComponentSimState> = {};
  private fluidCtx: FluidSolverContext = createFluidSolverContext();

  setMode(mode: SimMode) {
    this.mode = mode;
  }

  reset() {
    this.time = 0;
    this.states = {};
    this.fluidCtx = createFluidSolverContext();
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
        defaults.forceNetN = 0;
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
        const cap = Math.max(5, Number(comp.properties.volume ?? 50));
        defaults.level = 0.78;
        defaults.tankVolumeL = Number((cap * 0.78).toFixed(3));
      } else if (comp.type === 'timer') {
        defaults.timerAcc = 0;
        defaults.logicOut = false;
      } else if (comp.type === 'sr_latch') {
        defaults.logicOut = false;
      } else if (comp.type === 'fuse') {
        defaults.blown = false;
      }
      this.states[comp.id] = defaults;
    }
    return this.states[comp.id];
  }

  /**
   * Computes the next toggled actuation properties without mutating component state in-place,
   * keeping React state updates strictly pure.
   */
  static computeToggledProperties(comp: CircuitComponent): {
    nextProps: Record<string, number | string | boolean>;
    label: string;
  } {
    const nextProps = { ...comp.properties };
    if (THREE_POS_VALVE_TYPES.has(comp.type)) {
      const cur = Number(comp.properties.valve_pos ?? 0);
      const next = cur === 0 ? 1 : cur === 1 ? -1 : 0;
      nextProps.valve_pos = next;
      nextProps.actuated = next !== 0;
      const label = next === 1 ? 'ACTUATED (Extend)' : next === -1 ? 'REVERSE (Retract)' : 'NEUTRAL';
      return { nextProps, label };
    }
    if (DIRECTIONAL_VALVE_TYPES.has(comp.type) || INTERACTIVE_SWITCH_TYPES.has(comp.type)) {
      const next = !Boolean(comp.properties.actuated);
      nextProps.actuated = next;
      nextProps.valve_pos = next ? 1 : 0;
      return { nextProps, label: next ? 'ACTUATED' : 'NEUTRAL' };
    }
    return { nextProps, label: 'UNCHANGED' };
  }

  /** Legacy convenience mutator retained for backward compatibility with direct engine callers. */
  toggleActuation(comp: CircuitComponent): number | boolean {
    const { nextProps } = FluidSimEngine.computeToggledProperties(comp);
    comp.properties = nextProps;
    const state = this.ensureState(comp);
    state.valvePos = Number(nextProps.valve_pos ?? 0);
    state.actuated = Boolean(nextProps.actuated);
    return THREE_POS_VALVE_TYPES.has(comp.type) ? state.valvePos : state.actuated;
  }

  step(components: CircuitComponent[], connections: CircuitConnection[]): SimulationSnapshot {
    this.time = Number((this.time + this.dt).toFixed(4));

    const compMap = new Map<string, CircuitComponent>();
    const manualValvePos = new Map<string, number>();
    const prevPressureSwitchOpen = new Map<string, boolean>();

    for (const c of components) {
      compMap.set(c.id, c);
      const st = this.ensureState(c);
      if (DIRECTIONAL_VALVE_TYPES.has(c.type)) {
        const vpos = THREE_POS_VALVE_TYPES.has(c.type)
          ? Number(c.properties.valve_pos ?? (c.properties.actuated ? 1 : 0))
          : c.properties.actuated
            ? 1
            : 0;
        manualValvePos.set(c.id, vpos);
        st.valvePos = vpos;
        st.actuated = vpos !== 0;
      }
      if (INTERACTIVE_SWITCH_TYPES.has(c.type)) {
        st.actuated = Boolean(c.properties.actuated);
      }
      if (c.type === 'pressure_switch') {
        prevPressureSwitchOpen.set(c.id, Boolean(st.open));
      }
    }

    // 1. Solve closed-loop electrical circuit, relay contacts & digital logic gates first
    //    so energized solenoids actuate directional valves with zero frame lag.
    const elecConnStates: SimulationSnapshot['connectionStates'] = {};
    solveElectricalAndDigital(
      components,
      connections,
      compMap,
      this.states,
      elecConnStates,
      this.dt
    );

    // 2. Electro-hydraulic / electro-pneumatic solenoid-to-valve tag coupling (e.g. Y1, Y2)
    const presentSolenoidTags = new Set<string>();
    const energizedSolenoidTags = new Set<string>();
    for (const c of components) {
      if (c.type !== 'solenoid') continue;
      const tag = String(c.properties.tag ?? 'Y1').trim().toUpperCase();
      if (!tag) continue;
      presentSolenoidTags.add(tag);
      if (this.states[c.id]?.energized) {
        energizedSolenoidTags.add(tag);
      }
    }

    if (presentSolenoidTags.size > 0) {
      for (const c of components) {
        if (!DIRECTIONAL_VALVE_TYPES.has(c.type)) continue;
        const st = this.states[c.id];
        if (!st) continue;
        const tagA = String(c.properties.solenoid_a ?? '').trim().toUpperCase();
        const tagB = THREE_POS_VALVE_TYPES.has(c.type)
          ? String(c.properties.solenoid_b ?? '').trim().toUpperCase()
          : '';
        const boundA = tagA.length > 0 && presentSolenoidTags.has(tagA);
        const boundB = tagB.length > 0 && presentSolenoidTags.has(tagB);
        if (!boundA && !boundB) continue;

        const aOn = boundA && energizedSolenoidTags.has(tagA);
        const bOn = boundB && energizedSolenoidTags.has(tagB);
        const manualPos = manualValvePos.get(c.id) ?? 0;

        if (THREE_POS_VALVE_TYPES.has(c.type)) {
          if (aOn && !bOn) st.valvePos = 1;
          else if (bOn && !aOn) st.valvePos = -1;
          else if (aOn && bOn) st.valvePos = 0;
          else st.valvePos = manualPos;
        } else {
          st.valvePos = aOn ? 1 : manualPos;
        }
        st.actuated = st.valvePos !== 0;
      }
    }

    // 3. Solve coupled hydraulic/pneumatic network (pressure propagation, flow conservation & actuators)
    const fluidConnStates = solveHydraulicSystem(
      this.fluidCtx,
      components,
      connections,
      compMap,
      this.states,
      this.dt,
      this.mode
    );

    const connStates: SimulationSnapshot['connectionStates'] = {
      ...fluidConnStates,
      ...elecConnStates,
    };

    // 4. If any pressure switch changed contact state during fluid solve, immediately propagate to electrical
    let pressureSwitchFlipped = false;
    for (const [psId, wasOpen] of prevPressureSwitchOpen.entries()) {
      if (Boolean(this.states[psId]?.open) !== wasOpen) {
        pressureSwitchFlipped = true;
        break;
      }
    }
    if (pressureSwitchFlipped) {
      solveElectricalAndDigital(
        components,
        connections,
        compMap,
        this.states,
        connStates,
        0
      );
    }

    // Shallow-clone state objects so React consumers always get immutable snapshots
    const snapshotStates: Record<string, ComponentSimState> = {};
    for (const [id, st] of Object.entries(this.states)) {
      snapshotStates[id] = {
        ...st,
        portPressures: { ...st.portPressures },
      };
    }

    return {
      time: this.time,
      componentStates: snapshotStates,
      connectionStates: connStates,
    };
  }
}
