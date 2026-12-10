import {
  CircuitComponent,
  CircuitConnection,
  ComponentSimState,
  SimMode,
  SimulationSnapshot,
} from '../types/circuit';
import {
  BISTABLE_VALVE_TYPES,
  CYLINDER_TYPES,
  DIRECTIONAL_VALVE_TYPES,
  DRAIN_TYPES,
  FLUID_COUNTER_TYPES,
  INDUSTRIAL_SENSOR_TYPES,
  INTERACTIVE_SWITCH_TYPES,
  LIMIT_SWITCH_TYPES,
  MOTOR_TYPES,
  PNEUMATIC_LOGIC_VALVE_TYPES,
  THREE_POS_VALVE_TYPES,
  TIME_DELAY_VALVE_TYPES,
  findPortOnComponent,
  resolveValveOperators,
} from '../symbols/catalog';
import {
  FluidSolverContext,
  createFluidSolverContext,
  solveHydraulicSystem,
} from './solver/hydraulicSolver';
import { evaluateIndustrialSensor, solveElectricalAndDigital } from './electricalSolver';
import { ConnectionFaultInfo, detectConnectionFault } from './validator';
import { getComponentFaultMode } from './faultSimulation';
import type { McuCycleInstanceSnapshot } from './mcuCycleSimulator';
import {
  HardwareRealismConfig,
  createDefaultHardwareRealismConfig,
} from './efficiencySystem';

export const LIGHTING_COMPONENT_TYPES = new Set([
  'lighting_controller',
  'led_indicator',
  'lamp',
  'rgb_led',
  'pneu_indicator',
  'seven_seg',
  'lcd_16x2',
  'oled_ssd1306',
]);

function createOffLightingSimState(
  comp: CircuitComponent,
  prev?: ComponentSimState
): ComponentSimState {
  const zeroPorts = prev?.portVoltages
    ? Object.fromEntries(Object.keys(prev.portVoltages).map((k) => [k, 0]))
    : undefined;
  const next: ComponentSimState = {
    ...(prev ?? { portPressures: {} }),
    portPressures: prev?.portPressures ? { ...prev.portPressures } : {},
    portVoltages: zeroPorts,
    energized: false,
    actuated: false,
    open: false,
    logicOut: false,
    ledBrightnessPct: 0,
    voltage: 0,
    rmsVoltage: 0,
    currentA: 0,
    powerW: 0,
    outputPowerW: 0,
  };
  if (comp.type === 'oled_ssd1306') {
    next.displayLines = ['OLED OFF'];
  } else if (comp.type === 'lcd_16x2') {
    next.displayLines = ['LCD OFF', ''];
  }
  return next;
}

/**
 * Pure Master Reset helper for circuit components: sets all LightingController
 * components in the active circuit to OFF (`actuated = false`).
 */
export function applyMasterLightingResetToComponents(components: CircuitComponent[]): {
  components: CircuitComponent[];
  changed: boolean;
  resetCount: number;
} {
  let changed = false;
  let resetCount = 0;
  const next = components.map((c) => {
    if (c.type !== 'lighting_controller') return c;
    resetCount += 1;
    if (Boolean(c.properties.actuated)) {
      changed = true;
      return {
        ...c,
        properties: {
          ...c.properties,
          actuated: false,
        },
      };
    }
    return c;
  });
  return { components: changed ? next : components, changed, resetCount };
}

/**
 * Pure Master Reset helper for SimulationSnapshot: forces all lighting controllers,
 * lamps, LEDs, RGB LEDs, and illuminated indicators/displays in the snapshot to the 'off' state.
 */
export function applyMasterLightingResetToSnapshot(
  snapshot: SimulationSnapshot | null,
  components: CircuitComponent[],
  connections?: CircuitConnection[]
): SimulationSnapshot | null {
  if (!snapshot) return null;
  const lightingCompMap = new Map<string, CircuitComponent>();
  for (const c of components) {
    if (LIGHTING_COMPONENT_TYPES.has(c.type)) {
      lightingCompMap.set(c.id, c);
    }
  }
  if (lightingCompMap.size === 0) return snapshot;

  const nextCompStates: Record<string, ComponentSimState> = { ...snapshot.componentStates };
  for (const [id, comp] of lightingCompMap.entries()) {
    nextCompStates[id] = createOffLightingSimState(comp, snapshot.componentStates[id]);
  }

  const nextConnStates = { ...snapshot.connectionStates };
  if (connections && connections.length > 0) {
    for (const conn of connections) {
      if (lightingCompMap.has(conn.from_component) || lightingCompMap.has(conn.to_component)) {
        const prevConn = nextConnStates[conn.id];
        if (prevConn) {
          nextConnStates[conn.id] = {
            ...prevConn,
            energized: false,
            flowing: false,
            voltage: 0,
            currentA: 0,
          };
        }
      }
    }
  }

  return {
    ...snapshot,
    componentStates: nextCompStates,
    connectionStates: nextConnStates,
  };
}

/**
 * Evaluate which Magnetic Reed / Limit Switches are currently tripped by their coupled cylinder's stroke.
 * Matches via `cylinder_tag` (against cylinder `properties.tag`, `name`, or first cylinder when omitted).
 */
export function evaluateCylinderLimitSwitches(
  components: CircuitComponent[],
  states: Record<string, ComponentSimState>
): Set<string> {
  const triggered = new Set<string>();
  const cylinders = components.filter((c) => CYLINDER_TYPES.has(c.type));
  if (cylinders.length === 0) return triggered;

  const normalize = (v: unknown) => String(v ?? '').trim().toUpperCase();

  for (const sw of components) {
    if (!LIMIT_SWITCH_TYPES.has(sw.type)) continue;
    const targetTag = normalize(sw.properties.cylinder_tag);
    const matchedCyl =
      (targetTag
        ? cylinders.find((cyl) => normalize(cyl.properties.tag) === targetTag) ??
          cylinders.find((cyl) => normalize(cyl.name).includes(targetTag))
        : undefined) ?? cylinders[0];

    if (!matchedCyl) continue;
    const pos = Math.max(0, Math.min(1, states[matchedCyl.id]?.position ?? 0));
    const triggerPos = Math.max(0, Math.min(1, Number(sw.properties.trigger_pos ?? 0.96)));
    const tol = Math.max(0.02, Math.min(0.25, Number(sw.properties.tolerance ?? 0.06)));
    if (Math.abs(pos - triggerPos) <= tol) {
      triggered.add(sw.id);
    }
  }
  return triggered;
}

/**
 * Evaluates mechanical roller / idle-return cam actuation for directional valves configured
 * with a `'roller'` or `'idle_roller'` left or right operator linked to a cylinder stroke.
 */
export function evaluateValveRollerSignal(
  valve: CircuitComponent,
  components: CircuitComponent[],
  states: Record<string, ComponentSimState>
): { leftCam: boolean; rightCam: boolean } {
  const ops = resolveValveOperators(valve);
  if (!ops.usesRoller) return { leftCam: false, rightCam: false };

  const cylinders = components.filter((c) => CYLINDER_TYPES.has(c.type));
  if (cylinders.length === 0) return { leftCam: false, rightCam: false };

  const normalize = (v: unknown) => String(v ?? '').trim().toUpperCase();
  const targetTag = normalize(valve.properties.cylinder_tag);
  const matchedCyl =
    (targetTag
      ? cylinders.find((cyl) => normalize(cyl.properties.tag) === targetTag) ??
        cylinders.find((cyl) => normalize(cyl.name).includes(targetTag))
      : undefined) ?? cylinders[0];

  if (!matchedCyl) return { leftCam: false, rightCam: false };

  const cylState = states[matchedCyl.id];
  const pos = Math.max(0, Math.min(1, cylState?.position ?? 0));
  const vel = cylState?.velocity ?? 0;
  const tol = Math.max(0.02, Math.min(0.25, Number(valve.properties.tolerance ?? 0.06)));

  let leftCam = false;
  if (ops.leftOp === 'roller' || ops.leftOp === 'idle_roller') {
    const trigA = Math.max(0, Math.min(1, Number(valve.properties.trigger_pos ?? 0.96)));
    const inBand = Math.abs(pos - trigA) <= tol;
    // Idle-return roller trips only during extending stroke (vel >= -0.005 m/s)
    leftCam = ops.leftOp === 'idle_roller' ? inBand && vel >= -0.005 : inBand;
  }

  let rightCam = false;
  if (ops.rightOp === 'roller' || ops.rightOp === 'idle_roller') {
    const trigB = Math.max(0, Math.min(1, Number(valve.properties.trigger_pos_b ?? 0.04)));
    const inBand = Math.abs(pos - trigB) <= tol;
    // Right idle-return roller trips only during retracting stroke (vel <= 0.005 m/s)
    rightCam = ops.rightOp === 'idle_roller' ? inBand && vel <= 0.005 : inBand;
  }

  return { leftCam, rightCam };
}

/**
 * Modular multi-domain mechatronics simulation orchestrator.
 * Separates physics into pure, React-independent solvers executed in strict co-simulation order:
 *   1. Cylinder stroke reed-switch sensing (a0, a1, custom markers)
 *   2. Electrical Nodal/Relay solver + Deterministic PLC Scan Cycle (I0.x -> Ladder/ST -> Q0.x)
 *   3. Cross-domain tag, roller-cam & timer propagation (Y1/Y2 solenoids, spring return, detent/bistable, TON/TOF)
 *   4. Hydraulic/pneumatic network & Newton's 2nd law cylinder/motor kinematics
 */
export class FluidSimEngine {
  public mode: SimMode = 'hydraulic';
  public time = 0;
  public readonly dt = 0.02; // 50 Hz deterministic physics step
  public states: Record<string, ComponentSimState> = {};
  private fluidCtx: FluidSolverContext = createFluidSolverContext();
  private bistableValveLatch: Record<string, number> = {};
  private prevManualValvePos: Record<string, number> = {};
  private valveTimerAcc: Record<string, number> = {};
  private valveTimerTargetPos: Record<string, number> = {};
  private valveOffDelayHoldPos: Record<string, number> = {};
  private pneuCounterRemaining: Record<string, number> = {};
  private pneuCounterPrevZ: Record<string, boolean> = {};
  private pneuCounterPrevManual: Record<string, boolean> = {};
  private pneuCounterPrevResetTok: Record<string, number> = {};
  private pneuCounterPrevPulseTok: Record<string, number> = {};
  private pneuPulsePhase: Record<string, number> = {};
  private protectionResetTokens: Record<string, number> = {};
  public hardwareRealism: HardwareRealismConfig = createDefaultHardwareRealismConfig();

  setMode(mode: SimMode) {
    this.mode = mode;
  }

  setHardwareRealism(config: HardwareRealismConfig) {
    this.hardwareRealism = config;
  }

  reset() {
    this.time = 0;
    this.states = {};
    this.bistableValveLatch = {};
    this.prevManualValvePos = {};
    this.valveTimerAcc = {};
    this.valveTimerTargetPos = {};
    this.valveOffDelayHoldPos = {};
    this.pneuCounterRemaining = {};
    this.pneuCounterPrevZ = {};
    this.pneuCounterPrevManual = {};
    this.pneuCounterPrevResetTok = {};
    this.pneuCounterPrevPulseTok = {};
    this.pneuPulsePhase = {};
    this.protectionResetTokens = {};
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
      } else if (
        DIRECTIONAL_VALVE_TYPES.has(comp.type) ||
        TIME_DELAY_VALVE_TYPES.has(comp.type) ||
        PNEUMATIC_LOGIC_VALVE_TYPES.has(comp.type)
      ) {
        defaults.valvePos = Number(comp.properties.valve_pos ?? (comp.properties.actuated ? 1 : 0));
        defaults.actuated = defaults.valvePos !== 0;
        if (TIME_DELAY_VALVE_TYPES.has(comp.type)) {
          defaults.valveTimerAcc = 0;
          defaults.valveTimerPreset = Math.max(0, Number(comp.properties.delay_s ?? 2.0));
          defaults.valveTimerActive = false;
        }
        if (FLUID_COUNTER_TYPES.has(comp.type)) {
          const preset = Math.max(1, Math.round(Number(comp.properties.preset_count ?? 3)));
          defaults.count = preset;
          defaults.valvePos = 0;
          defaults.actuated = false;
        }
        if (comp.type === 'pneu_pulse_generator') {
          defaults.valveTimerAcc = 0;
          defaults.valveTimerPreset = Math.max(0.1, Number(comp.properties.period_s ?? 1.2));
          defaults.valveTimerActive = false;
        }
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
      } else if (comp.type === 'circuit_breaker') {
        defaults.tripped = false;
        defaults.actuated = comp.properties.actuated !== false;
      } else if (comp.type === 'capacitor' || comp.type === 'cap_electrolytic' || comp.type === 'cap_variable') {
        defaults.capVoltage = 0;
      } else if (comp.type === 'inductor') {
        defaults.indCurrentA = 0;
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
    if (comp.type === 'circuit_breaker') {
      const next = comp.properties.actuated === false;
      nextProps.actuated = next;
      return { nextProps, label: next ? 'BREAKER CLOSED (ON)' : 'BREAKER OPEN (OFF)' };
    }
    if (
      comp.type === 'ac_source' ||
      comp.type === 'three_phase_source' ||
      comp.type === 'current_source' ||
      comp.type === 'clock_generator' ||
      comp.type === 'function_generator' ||
      comp.type === 'word_generator' ||
      comp.type === 'crystal_osc'
    ) {
      const nextRun = comp.properties.running === false;
      nextProps.running = nextRun;
      if (comp.type === 'clock_generator' || comp.type === 'crystal_osc') {
        return { nextProps, label: nextRun ? 'CLOCK RUNNING' : 'CLOCK PAUSED' };
      }
      return { nextProps, label: nextRun ? 'SOURCE ENABLED' : 'SOURCE STANDBY' };
    }
    if (comp.type === 'logic_state') {
      const next = !Boolean(comp.properties.actuated);
      nextProps.actuated = next;
      return { nextProps, label: next ? 'LOGIC 1 (HIGH)' : 'LOGIC 0 (LOW)' };
    }
    if (comp.type === 'ssr_module') {
      const next = !Boolean(comp.properties.actuated);
      nextProps.actuated = next;
      return { nextProps, label: next ? 'SSR GATE TEST ON' : 'SSR AUTO (DC CTRL)' };
    }
    if (comp.type === 'lighting_controller') {
      const next = !Boolean(comp.properties.actuated);
      nextProps.actuated = next;
      return { nextProps, label: next ? 'LIGHTING ON' : 'LIGHTING OFF' };
    }
    if (FLUID_COUNTER_TYPES.has(comp.type)) {
      const nextTok = Number(comp.properties.pulse_token ?? 0) + 1;
      nextProps.pulse_token = nextTok;
      return { nextProps, label: 'MANUAL COUNT PULSE (-1)' };
    }
    if (
      DIRECTIONAL_VALVE_TYPES.has(comp.type) ||
      TIME_DELAY_VALVE_TYPES.has(comp.type) ||
      PNEUMATIC_LOGIC_VALVE_TYPES.has(comp.type) ||
      INTERACTIVE_SWITCH_TYPES.has(comp.type) ||
      INDUSTRIAL_SENSOR_TYPES.has(comp.type)
    ) {
      const next = !Boolean(comp.properties.actuated);
      nextProps.actuated = next;
      nextProps.valve_pos = next ? 1 : 0;
      const label = INDUSTRIAL_SENSOR_TYPES.has(comp.type)
        ? next
          ? 'TARGET PRESENT'
          : 'NO TARGET'
        : comp.type === 'estop_nc'
          ? next
            ? 'E-STOP ENGAGED (OPEN)'
            : 'E-STOP RELEASED (CLOSED)'
          : next
            ? 'ACTUATED'
            : 'NEUTRAL';
      return { nextProps, label };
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
    if (BISTABLE_VALVE_TYPES.has(comp.type)) {
      this.bistableValveLatch[comp.id] = state.valvePos;
    }
    return THREE_POS_VALVE_TYPES.has(comp.type) ? state.valvePos : state.actuated;
  }

  step(
    components: CircuitComponent[],
    connections: CircuitConnection[],
    externalMcuSnapshots?: Record<string, McuCycleInstanceSnapshot>
  ): SimulationSnapshot {
    this.time = Number((this.time + this.dt).toFixed(4));

    const compMap = new Map<string, CircuitComponent>();
    const manualValvePos = new Map<string, number>();
    const prevPressureSwitchOpen = new Map<string, boolean>();

    for (const c of components) {
      compMap.set(c.id, c);
      const st = this.ensureState(c);
      const fault = getComponentFaultMode(c);
      st.faultMode = fault;
      if (DIRECTIONAL_VALVE_TYPES.has(c.type)) {
        const ops = resolveValveOperators(c);
        const isLatchedValve = BISTABLE_VALVE_TYPES.has(c.type) || ops.isDetentOrBistable;
        if (fault === 'stuck') {
          const lockedPos = st.valvePos ?? Number(c.properties.valve_pos ?? (c.properties.actuated ? 1 : 0));
          manualValvePos.set(c.id, lockedPos);
          st.valvePos = lockedPos;
          st.actuated = lockedPos !== 0;
        } else {
          const vpos = THREE_POS_VALVE_TYPES.has(c.type)
            ? Number(c.properties.valve_pos ?? (c.properties.actuated ? 1 : 0))
            : c.properties.actuated
              ? 1
              : 0;
          manualValvePos.set(c.id, vpos);
          if (isLatchedValve) {
            if (this.bistableValveLatch[c.id] === undefined || this.prevManualValvePos[c.id] !== vpos) {
              this.bistableValveLatch[c.id] = vpos;
            }
            this.prevManualValvePos[c.id] = vpos;
            st.valvePos = this.bistableValveLatch[c.id];
            st.actuated = st.valvePos !== 0;
          } else {
            this.prevManualValvePos[c.id] = vpos;
            st.valvePos = vpos;
            st.actuated = vpos !== 0;
          }
        }
      }
      if (TIME_DELAY_VALVE_TYPES.has(c.type)) {
        const delayS = Math.max(0, Number(c.properties.delay_s ?? 2.0));
        const isHydraulicTimer = c.type === 'hyd_timer';
        const pilotPort = isHydraulicTimer ? 'X' : 'Z';
        const defaultPilotBar = isHydraulicTimer ? 15 : 1.5;
        const pilotThresh = Math.max(0.1, Number(c.properties.pilot_pressure ?? defaultPilotBar));
        const pPilot = this.fluidCtx.portPressures.get(`${c.id}::${pilotPort}`) ?? 0;
        const manualActuated = Boolean(c.properties.actuated);
        const isOffDelay =
          c.type === 'time_delay_valve_off_nc' ||
          String(c.properties.timer_mode ?? 'on_delay').toLowerCase() === 'off_delay';

        if (fault === 'stuck') {
          const lockedPos = st.valvePos ?? (manualActuated ? 1 : 0);
          st.valvePos = lockedPos;
          st.actuated = lockedPos !== 0;
          st.valveTimerActive = false;
        } else if (isOffDelay) {
          // Fluid Off-Delay (TOF): shifts immediately on pilot, holds for delay_s after pilot drops
          if (manualActuated || pPilot >= pilotThresh) {
            this.valveOffDelayHoldPos[c.id] = 1;
            this.valveTimerAcc[c.id] = delayS;
            st.valvePos = 1;
            st.actuated = true;
            st.valveTimerAcc = delayS;
            st.valveTimerPreset = delayS;
            st.valveTimerActive = false;
          } else {
            const holding = (this.valveOffDelayHoldPos[c.id] ?? 0) === 1;
            const rem = this.valveTimerAcc[c.id] ?? 0;
            if (holding && rem > 1e-6) {
              const nextRem = Math.max(0, rem - this.dt);
              this.valveTimerAcc[c.id] = nextRem;
              if (nextRem > 1e-6) {
                st.valvePos = 1;
                st.actuated = true;
                st.valveTimerAcc = Number(nextRem.toFixed(3));
                st.valveTimerPreset = delayS;
                st.valveTimerActive = true;
              } else {
                this.valveOffDelayHoldPos[c.id] = 0;
                st.valvePos = 0;
                st.actuated = false;
                st.valveTimerAcc = 0;
                st.valveTimerPreset = delayS;
                st.valveTimerActive = false;
              }
            } else {
              this.valveOffDelayHoldPos[c.id] = 0;
              this.valveTimerAcc[c.id] = 0;
              st.valvePos = 0;
              st.actuated = false;
              st.valveTimerAcc = 0;
              st.valveTimerPreset = delayS;
              st.valveTimerActive = false;
            }
          }
        } else if (manualActuated) {
          this.valveTimerAcc[c.id] = delayS;
          st.valvePos = 1;
          st.actuated = true;
          st.valveTimerAcc = delayS;
          st.valveTimerPreset = delayS;
          st.valveTimerActive = false;
        } else if (pPilot >= pilotThresh) {
          const prevAcc = this.valveTimerAcc[c.id] ?? 0;
          const nextAcc = delayS > 0 ? Math.min(delayS, prevAcc + this.dt) : 0;
          this.valveTimerAcc[c.id] = nextAcc;
          const shifted = delayS <= 0 || nextAcc + 1e-6 >= delayS;
          st.valvePos = shifted ? 1 : 0;
          st.actuated = shifted;
          st.valveTimerAcc = Number(nextAcc.toFixed(3));
          st.valveTimerPreset = delayS;
          st.valveTimerActive = !shifted && delayS > 0;
        } else {
          this.valveTimerAcc[c.id] = 0;
          st.valvePos = 0;
          st.actuated = false;
          st.valveTimerAcc = 0;
          st.valveTimerPreset = delayS;
          st.valveTimerActive = false;
        }
      }
      if (FLUID_COUNTER_TYPES.has(c.type)) {
        const preset = Math.max(1, Math.round(Number(c.properties.preset_count ?? 3)));
        const isHydraulicCounter = c.type === 'hyd_counter';
        const countPort = isHydraulicCounter ? 'X' : 'Z';
        const defaultPilotBar = isHydraulicCounter ? 15 : 1.5;
        const pilotThresh = Math.max(0.1, Number(c.properties.pilot_pressure ?? defaultPilotBar));
        const pCount = this.fluidCtx.portPressures.get(`${c.id}::${countPort}`) ?? 0;
        const pY = this.fluidCtx.portPressures.get(`${c.id}::Y`) ?? 0;
        if (this.pneuCounterRemaining[c.id] === undefined) {
          this.pneuCounterRemaining[c.id] = preset;
        }
        let rem = Math.min(preset, Math.max(0, this.pneuCounterRemaining[c.id]));

        const resetTok = Number(c.properties.reset_token ?? 0);
        const pulseTok = Number(c.properties.pulse_token ?? 0);
        const manualAct = Boolean(c.properties.actuated);
        const prevManual = this.pneuCounterPrevManual[c.id] ?? false;
        const countHigh = pCount >= pilotThresh;
        const prevCount = this.pneuCounterPrevZ[c.id] ?? false;
        const yHigh = pY >= pilotThresh;

        if (fault !== 'stuck') {
          if (yHigh || (resetTok !== 0 && resetTok !== (this.pneuCounterPrevResetTok[c.id] ?? 0))) {
            rem = preset;
            this.pneuCounterPrevResetTok[c.id] = resetTok;
          } else {
            if (countHigh && !prevCount && rem > 0) {
              rem = Math.max(0, rem - 1);
            }
            if (pulseTok !== 0 && pulseTok !== (this.pneuCounterPrevPulseTok[c.id] ?? 0)) {
              this.pneuCounterPrevPulseTok[c.id] = pulseTok;
              if (rem > 0) rem = Math.max(0, rem - 1);
            }
            if (manualAct && !prevManual) {
              rem = rem === 0 ? preset : Math.max(0, rem - 1);
            }
          }
        }
        this.pneuCounterRemaining[c.id] = rem;
        this.pneuCounterPrevZ[c.id] = countHigh;
        this.pneuCounterPrevManual[c.id] = manualAct;
        st.count = rem;
        st.valvePos = rem === 0 ? 1 : 0;
        st.actuated = rem === 0;
        st.open = rem === 0;
      }
      if (c.type === 'pneu_pulse_generator') {
        const periodS = Math.max(0.1, Number(c.properties.period_s ?? 1.2));
        const dutyFrac = Math.max(0.05, Math.min(0.95, Number(c.properties.duty_pct ?? 50) / 100));
        const pilotThresh = Math.max(0.1, Number(c.properties.pilot_pressure ?? 1.5));
        const pP = this.fluidCtx.portPressures.get(`${c.id}::P`) ?? 0;
        const pZ = this.fluidCtx.portPressures.get(`${c.id}::Z`) ?? 0;
        const hasZWire = connections.some(
          (cn) =>
            (cn.from_component === c.id && cn.from_port === 'Z') ||
            (cn.to_component === c.id && cn.to_port === 'Z')
        );
        const manualAct = Boolean(c.properties.actuated);
        const enabled = hasZWire ? pZ >= pilotThresh || manualAct : pP >= 0.5 || manualAct;

        if (fault === 'stuck') {
          const lockedPos = st.valvePos ?? 0;
          st.valvePos = lockedPos;
          st.actuated = lockedPos !== 0;
          st.valveTimerActive = false;
        } else if (enabled) {
          const phaseBefore = this.pneuPulsePhase[c.id] ?? 0;
          const isHigh = phaseBefore < periodS * dutyFrac;
          const nextPhase = (phaseBefore + this.dt) % periodS;
          this.pneuPulsePhase[c.id] = nextPhase;
          st.valvePos = isHigh ? 1 : 0;
          st.actuated = isHigh;
          st.open = isHigh;
          st.valveTimerAcc = Number(nextPhase.toFixed(3));
          st.valveTimerPreset = periodS;
          st.valveTimerActive = true;
        } else {
          this.pneuPulsePhase[c.id] = 0;
          st.valvePos = 0;
          st.actuated = false;
          st.open = false;
          st.valveTimerAcc = 0;
          st.valveTimerPreset = periodS;
          st.valveTimerActive = false;
        }
      }
      if (c.type === 'pneu_sequence_valve') {
        const setP = Math.max(0.5, Number(c.properties.set_pressure ?? 4.5));
        const hyst = Math.max(0, Number(c.properties.hysteresis ?? 0.3));
        const pZ = this.fluidCtx.portPressures.get(`${c.id}::Z`) ?? 0;
        const manualAct = Boolean(c.properties.actuated);
        if (fault !== 'stuck') {
          const wasOpen = st.valvePos === 1;
          const isOpen = manualAct || (wasOpen ? pZ >= setP - hyst : pZ >= setP);
          st.valvePos = isOpen ? 1 : 0;
          st.actuated = isOpen;
          st.open = isOpen;
        }
      }
      if (INTERACTIVE_SWITCH_TYPES.has(c.type)) {
        if (fault !== 'stuck') {
          st.actuated = Boolean(c.properties.actuated);
        }
      }
      if (c.type === 'circuit_breaker') {
        if (c.properties.actuated === false) {
          st.tripped = false;
        }
        const tok = Number(c.properties.reset_token ?? 0);
        if (tok && tok !== (this.protectionResetTokens[c.id] ?? 0)) {
          this.protectionResetTokens[c.id] = tok;
          st.tripped = false;
          st.shortCircuit = false;
        }
      }
      if (c.type === 'fuse') {
        const tok = Number(c.properties.reset_token ?? 0);
        if (tok && tok !== (this.protectionResetTokens[c.id] ?? 0)) {
          this.protectionResetTokens[c.id] = tok;
          st.blown = false;
          st.shortCircuit = false;
        }
      }
      if (c.type === 'pressure_switch') {
        prevPressureSwitchOpen.set(c.id, Boolean(st.open));
      }
    }

    // 0. Sense cylinder position markers (a0, a1, custom reed switches & coupled industrial sensors)
    const triggeredLimitIds = evaluateCylinderLimitSwitches(components, this.states);
    const prevIndDetected = new Map<string, boolean>();
    for (const c of components) {
      if (INDUSTRIAL_SENSOR_TYPES.has(c.type)) {
        prevIndDetected.set(
          c.id,
          evaluateIndustrialSensor(
            c,
            components,
            this.states,
            Boolean(this.states[c.id]?.open),
            this.hardwareRealism,
            this.time
          ).detected
        );
      }
    }

    // Detect cross-domain / medium mismatch faults so faulty wires never pass pressure or electricity
    const connFaults = new Map<string, ConnectionFaultInfo>();
    const healthyConnections: CircuitConnection[] = [];
    for (const conn of connections) {
      const compA = compMap.get(conn.from_component);
      const compB = compMap.get(conn.to_component);
      if (!compA || !compB) {
        healthyConnections.push(conn);
        continue;
      }
      const portA = findPortOnComponent(compA, conn.from_port);
      const portB = findPortOnComponent(compB, conn.to_port);
      if (!portA || !portB) {
        healthyConnections.push(conn);
        continue;
      }
      const fault = detectConnectionFault(compA, portA.label, compB, portB.label);
      if (fault) {
        connFaults.set(conn.id, fault);
      } else {
        healthyConnections.push(conn);
      }
    }

    // 1. Solve closed-loop electrical circuit, relay contacts, reed switches & PLC scan cycle first
    //    so energized solenoids actuate directional valves with zero frame lag.
    const elecConnStates: SimulationSnapshot['connectionStates'] = {};
    solveElectricalAndDigital(
      components,
      healthyConnections,
      compMap,
      this.states,
      elecConnStates,
      this.dt,
      triggeredLimitIds,
      this.time,
      externalMcuSnapshots,
      this.hardwareRealism
    );

    // 2. Electro-hydraulic / electro-pneumatic solenoid tags, mechanical roller cams, detent latches & valve timers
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

    for (const c of components) {
      if (!DIRECTIONAL_VALVE_TYPES.has(c.type)) continue;
      if (getComponentFaultMode(c) === 'stuck') continue;
      const st = this.states[c.id];
      if (!st) continue;

      const ops = resolveValveOperators(c);
      const isLatchedValve = BISTABLE_VALVE_TYPES.has(c.type) || ops.isDetentOrBistable;
      const isDualOp = ops.is3Pos || ops.hasRightSolenoid || isLatchedValve;

      const tagA = String(c.properties.solenoid_a ?? '').trim().toUpperCase();
      const tagB = isDualOp ? String(c.properties.solenoid_b ?? '').trim().toUpperCase() : '';
      const boundA = tagA.length > 0 && presentSolenoidTags.has(tagA);
      const boundB = tagB.length > 0 && presentSolenoidTags.has(tagB);

      const solAOn = boundA && energizedSolenoidTags.has(tagA);
      const solBOn = boundB && energizedSolenoidTags.has(tagB);
      const { leftCam, rightCam } = evaluateValveRollerSignal(c, components, this.states);
      const airPilotThresh = Math.max(0.1, Number(c.properties.pilot_pressure ?? 1.5));
      const airPilotSetOn =
        c.type === 'pneu_5_2_air_pilot' &&
        (this.fluidCtx.portPressures.get(`${c.id}::Z`) ?? 0) >= airPilotThresh;
      const airPilotResetOn =
        c.type === 'pneu_5_2_air_pilot' &&
        (this.fluidCtx.portPressures.get(`${c.id}::Y`) ?? 0) >= airPilotThresh;

      const aOn = solAOn || leftCam || airPilotSetOn;
      const bOn = solBOn || rightCam || airPilotResetOn;
      const manualPos = manualValvePos.get(c.id) ?? 0;

      // Determine instantaneous commanded spool position before applying optional TON / TOF valve timer
      let rawDesiredPos: number;
      if (ops.is3Pos) {
        if (aOn && !bOn) rawDesiredPos = 1;
        else if (bOn && !aOn) rawDesiredPos = -1;
        else if (aOn && bOn) rawDesiredPos = 0;
        else rawDesiredPos = manualPos;
      } else if (isLatchedValve) {
        if (aOn && !bOn) {
          rawDesiredPos = 1;
        } else if (bOn && !aOn) {
          rawDesiredPos = 0;
        } else if (ops.timerMode === 'none') {
          rawDesiredPos = this.bistableValveLatch[c.id] ?? manualPos;
        } else {
          // For bistable/detent with timer, hold latched unless manual override is active
          rawDesiredPos = 0;
        }
      } else {
        rawDesiredPos = aOn ? 1 : manualPos;
      }

      if (ops.timerMode === 'on_delay') {
        const delayS = ops.timerDelayS;
        if (rawDesiredPos !== 0) {
          if ((this.valveTimerTargetPos[c.id] ?? 0) !== rawDesiredPos) {
            this.valveTimerAcc[c.id] = 0;
            this.valveTimerTargetPos[c.id] = rawDesiredPos;
          }
          const nextAcc = delayS > 0 ? Math.min(delayS, (this.valveTimerAcc[c.id] ?? 0) + this.dt) : 0;
          this.valveTimerAcc[c.id] = nextAcc;
          const elapsed = delayS <= 0 || nextAcc + 1e-6 >= delayS;
          if (elapsed) {
            if (isLatchedValve) this.bistableValveLatch[c.id] = rawDesiredPos;
            st.valvePos = rawDesiredPos;
          } else {
            st.valvePos = isLatchedValve ? (this.bistableValveLatch[c.id] ?? 0) : 0;
          }
          st.valveTimerAcc = Number(nextAcc.toFixed(3));
          st.valveTimerPreset = delayS;
          st.valveTimerActive = !elapsed && delayS > 0;
        } else {
          this.valveTimerAcc[c.id] = 0;
          this.valveTimerTargetPos[c.id] = 0;
          if (isLatchedValve) {
            if (bOn && !aOn) this.bistableValveLatch[c.id] = 0;
            st.valvePos = this.bistableValveLatch[c.id] ?? manualPos;
          } else {
            st.valvePos = 0;
          }
          st.valveTimerAcc = 0;
          st.valveTimerPreset = delayS;
          st.valveTimerActive = false;
        }
      } else if (ops.timerMode === 'off_delay') {
        const delayS = ops.timerDelayS;
        if (rawDesiredPos !== 0) {
          this.valveOffDelayHoldPos[c.id] = rawDesiredPos;
          this.valveTimerAcc[c.id] = delayS;
          if (isLatchedValve) this.bistableValveLatch[c.id] = rawDesiredPos;
          st.valvePos = rawDesiredPos;
          st.valveTimerAcc = delayS;
          st.valveTimerPreset = delayS;
          st.valveTimerActive = false;
        } else {
          const holdPos = this.valveOffDelayHoldPos[c.id] ?? 0;
          const rem = this.valveTimerAcc[c.id] ?? 0;
          if (holdPos !== 0 && rem > 1e-6) {
            const nextRem = Math.max(0, rem - this.dt);
            this.valveTimerAcc[c.id] = nextRem;
            if (nextRem > 1e-6) {
              st.valvePos = holdPos;
              st.valveTimerAcc = Number(nextRem.toFixed(3));
              st.valveTimerPreset = delayS;
              st.valveTimerActive = true;
            } else {
              this.valveOffDelayHoldPos[c.id] = 0;
              if (isLatchedValve) this.bistableValveLatch[c.id] = 0;
              st.valvePos = 0;
              st.valveTimerAcc = 0;
              st.valveTimerPreset = delayS;
              st.valveTimerActive = false;
            }
          } else {
            this.valveOffDelayHoldPos[c.id] = 0;
            this.valveTimerAcc[c.id] = 0;
            st.valvePos = isLatchedValve ? (this.bistableValveLatch[c.id] ?? manualPos) : 0;
            st.valveTimerAcc = 0;
            st.valveTimerPreset = delayS;
            st.valveTimerActive = false;
          }
        }
      } else {
        if (isLatchedValve) {
          if (aOn && !bOn) this.bistableValveLatch[c.id] = 1;
          else if (bOn && !aOn) this.bistableValveLatch[c.id] = 0;
          st.valvePos = this.bistableValveLatch[c.id] ?? manualPos;
        } else {
          st.valvePos = rawDesiredPos;
        }
        st.valveTimerAcc = undefined;
        st.valveTimerPreset = undefined;
        st.valveTimerActive = false;
      }

      st.actuated = st.valvePos !== 0;

      // An unwired physical PLC output may directly map to a field valve.
      // Wired outputs never set this overlay; their solenoid/electrical path above wins.
      if (typeof st.plcMappedValvePos === 'number') {
        st.valvePos = st.plcMappedValvePos;
        st.actuated = st.valvePos !== 0;
        if (isLatchedValve) this.bistableValveLatch[c.id] = st.valvePos;
      }
    }

    // Apply logical PLC run commands to the hydraulic solver's input model.
    // This is only set for a mapped, unwired output; wired output terminals
    // continue through the actual electrical network.
    const hasMappedSourceRunCommands = components.some(
      (component) => typeof this.states[component.id]?.plcMappedRunning === 'boolean'
    );
    const hydraulicComponents = hasMappedSourceRunCommands
      ? components.map((component) => {
          const mappedRunning = this.states[component.id]?.plcMappedRunning;
          return typeof mappedRunning === 'boolean'
            ? {
                ...component,
                properties: { ...component.properties, running: mappedRunning },
              }
            : component;
        })
      : components;
    const hydraulicCompMap = hasMappedSourceRunCommands
      ? new Map(hydraulicComponents.map((component) => [component.id, component]))
      : compMap;

    // 3. Solve coupled hydraulic/pneumatic network (pressure propagation, flow conservation & actuators)
    const fluidConnStates = solveHydraulicSystem(
      this.fluidCtx,
      hydraulicComponents,
      healthyConnections,
      hydraulicCompMap,
      this.states,
      this.dt,
      this.mode,
      this.hardwareRealism,
      this.time
    );

    const connStates: SimulationSnapshot['connectionStates'] = {
      ...fluidConnStates,
      ...elecConnStates,
    };

    for (const [faultConnId, fault] of connFaults.entries()) {
      connStates[faultConnId] = {
        pressureBar: 0,
        flowLpm: 0,
        currentA: 0,
        voltage: 0,
        fault: fault.message,
        faultType: fault.faultType,
        energized: false,
        flowing: false,
        domain: 'fluid',
      };
    }

    // 4. Re-evaluate cylinder reed switches & pressure switches after kinematics update
    const nextTriggeredLimits = evaluateCylinderLimitSwitches(components, this.states);
    let sensorFlipped = nextTriggeredLimits.size !== triggeredLimitIds.size;
    if (!sensorFlipped) {
      for (const id of nextTriggeredLimits) {
        if (!triggeredLimitIds.has(id)) {
          sensorFlipped = true;
          break;
        }
      }
    }
    if (!sensorFlipped) {
      for (const [psId, wasOpen] of prevPressureSwitchOpen.entries()) {
        if (Boolean(this.states[psId]?.open) !== wasOpen) {
          sensorFlipped = true;
          break;
        }
      }
    }
    if (!sensorFlipped) {
      for (const [senId, wasDet] of prevIndDetected.entries()) {
        const sc = compMap.get(senId);
        if (
          sc &&
          evaluateIndustrialSensor(sc, components, this.states, wasDet, this.hardwareRealism, this.time).detected !==
            wasDet
        ) {
          sensorFlipped = true;
          break;
        }
      }
    }
    if (sensorFlipped) {
      solveElectricalAndDigital(
        components,
        healthyConnections,
        compMap,
        this.states,
        connStates,
        0,
        nextTriggeredLimits,
        this.time,
        externalMcuSnapshots,
        this.hardwareRealism
      );
    }

    return this.buildSnapshot(connStates);
  }

  /**
   * Synchronizes electrical & digital states with parallel MCU snapshots without advancing physics time.
   */
  syncExternalMcu(
    components: CircuitComponent[],
    connections: CircuitConnection[],
    externalMcuSnapshots: Record<string, McuCycleInstanceSnapshot>
  ): SimulationSnapshot {
    const compMap = new Map<string, CircuitComponent>();
    for (const c of components) {
      compMap.set(c.id, c);
      this.ensureState(c);
    }

    const healthyConnections: CircuitConnection[] = [];
    for (const conn of connections) {
      const compA = compMap.get(conn.from_component);
      const compB = compMap.get(conn.to_component);
      if (!compA || !compB) {
        healthyConnections.push(conn);
        continue;
      }
      const portA = findPortOnComponent(compA, conn.from_port);
      const portB = findPortOnComponent(compB, conn.to_port);
      if (!portA || !portB || !detectConnectionFault(compA, portA.label, compB, portB.label)) {
        healthyConnections.push(conn);
      }
    }

    const triggeredLimitIds = evaluateCylinderLimitSwitches(components, this.states);
    const connStates: SimulationSnapshot['connectionStates'] = {};
    solveElectricalAndDigital(
      components,
      healthyConnections,
      compMap,
      this.states,
      connStates,
      0,
      triggeredLimitIds,
      this.time,
      externalMcuSnapshots,
      this.hardwareRealism
    );

    return this.buildSnapshot(connStates);
  }

  /**
   * Immediately forces all lighting components and LightingControllers in the engine
   * to the 'off' state (called upon simulation stop or explicit Master Reset).
   */
  masterResetLights(components: CircuitComponent[]): void {
    for (const comp of components) {
      if (!LIGHTING_COMPONENT_TYPES.has(comp.type)) continue;
      this.states[comp.id] = createOffLightingSimState(comp, this.states[comp.id]);
    }
  }

  clearMcuSerial(mcuId: string): void {
    const st = this.states[mcuId];
    if (!st) return;
    st.mcuConsole = [];
    if (st.mcuMemory) {
      st.mcuMemory.consoleLines = [];
      st.mcuMemory.serialBuffer = '';
    }
  }

  hardResetMcu(mcuId: string): void {
    const st = this.states[mcuId];
    if (!st) return;
    const prevConsole = st.mcuConsole ?? st.mcuMemory?.consoleLines ?? [];
    const resetLine = `[${this.time.toFixed(2)}s] [HARD RESET] EN/RST signal pulse -> rebooted`;
    const nextConsole = [...prevConsole.slice(-248), resetLine];
    st.plcOutputs = {};
    st.plcTimers = {};
    st.plcInputs = {};
    st.mcuAnalogOutputs = {};
    st.mcuConsole = nextConsole;
    if (st.mcuMemory) {
      st.mcuMemory = {
        ...st.mcuMemory,
        prevInputs: {},
        toggleStates: {},
        blinkAcc: 0,
        analogOutputs: {},
        pinModes: {},
        vars: {},
        pc: 0,
        sp: st.mcuMemory.sramEnd ?? 0x08ff,
        registers: st.mcuMemory.registers
          ? new Array<number>(st.mcuMemory.registers.length).fill(0)
          : undefined,
        changedRegisters: [],
        setupDone: false,
        waitUntilMs: 0,
        waitRemainingMs: 0,
        booted: true,
        cycleCount: 0,
        instructionCount: 0,
        lastStepCycles: 0,
        phase: 'RESET',
        segment: 'SETUP',
        lastInstrText: 'RST',
        consoleLines: nextConsole,
        resetActive: true,
      };
    }
  }

  private buildSnapshot(connStates: SimulationSnapshot['connectionStates']): SimulationSnapshot {
    // Shallow-clone state objects so React consumers always get immutable snapshots
    const snapshotStates: Record<string, ComponentSimState> = {};
    for (const [id, st] of Object.entries(this.states)) {
      snapshotStates[id] = {
        ...st,
        portPressures: { ...st.portPressures },
        portVoltages: st.portVoltages ? { ...st.portVoltages } : undefined,
        phaseVoltages: st.phaseVoltages ? { ...st.phaseVoltages } : undefined,
        plcInputs: st.plcInputs ? { ...st.plcInputs } : undefined,
        plcOutputs: st.plcOutputs ? { ...st.plcOutputs } : undefined,
        plcMarkers: st.plcMarkers ? { ...st.plcMarkers } : undefined,
        plcTimers: st.plcTimers
          ? Object.fromEntries(Object.entries(st.plcTimers).map(([k, v]) => [k, { ...v }]))
          : undefined,
        plcCounters: st.plcCounters
          ? Object.fromEntries(Object.entries(st.plcCounters).map(([k, v]) => [k, { ...v }]))
          : undefined,
        mcuAnalogOutputs: st.mcuAnalogOutputs ? { ...st.mcuAnalogOutputs } : undefined,
        mcuConsole: st.mcuConsole ? [...st.mcuConsole] : undefined,
        mcuFirmwareErrors: st.mcuFirmwareErrors ? [...st.mcuFirmwareErrors] : undefined,
        mcuDisassembly: st.mcuDisassembly ? [...st.mcuDisassembly] : undefined,
        displayLines: st.displayLines ? [...st.displayLines] : undefined,
        mcuMemory: st.mcuMemory
          ? {
              prevInputs: { ...st.mcuMemory.prevInputs },
              toggleStates: { ...st.mcuMemory.toggleStates },
              blinkAcc: st.mcuMemory.blinkAcc,
              analogOutputs: st.mcuMemory.analogOutputs ? { ...st.mcuMemory.analogOutputs } : undefined,
              pinModes: st.mcuMemory.pinModes ? { ...st.mcuMemory.pinModes } : undefined,
              vars: st.mcuMemory.vars ? { ...st.mcuMemory.vars } : undefined,
              pc: st.mcuMemory.pc,
              pcAddress: st.mcuMemory.pcAddress,
              sp: st.mcuMemory.sp,
              sramEnd: st.mcuMemory.sramEnd,
              registerWidthBits: st.mcuMemory.registerWidthBits,
              registers: st.mcuMemory.registers ? [...st.mcuMemory.registers] : undefined,
              statusFlags: st.mcuMemory.statusFlags ? { ...st.mcuMemory.statusFlags } : undefined,
              changedRegisters: st.mcuMemory.changedRegisters ? [...st.mcuMemory.changedRegisters] : undefined,
              eepromWrites: st.mcuMemory.eepromWrites ? { ...st.mcuMemory.eepromWrites } : undefined,
              changedEepromAddrs: st.mcuMemory.changedEepromAddrs ? [...st.mcuMemory.changedEepromAddrs] : undefined,
              setupDone: st.mcuMemory.setupDone,
              waitUntilMs: st.mcuMemory.waitUntilMs,
              waitRemainingMs: st.mcuMemory.waitRemainingMs,
              booted: st.mcuMemory.booted,
              revision: st.mcuMemory.revision,
              serialBaud: st.mcuMemory.serialBaud,
              serialBuffer: st.mcuMemory.serialBuffer,
              consoleLines: st.mcuMemory.consoleLines ? [...st.mcuMemory.consoleLines] : undefined,
              cycleCount: st.mcuMemory.cycleCount,
              instructionCount: st.mcuMemory.instructionCount,
              lastStepCycles: st.mcuMemory.lastStepCycles,
              cyclesPerSec: st.mcuMemory.cyclesPerSec,
              phase: st.mcuMemory.phase,
              segment: st.mcuMemory.segment,
              lastInstrText: st.mcuMemory.lastInstrText,
              halted: st.mcuMemory.halted,
              patchMode: st.mcuMemory.patchMode,
            }
          : undefined,
      };
    }

    return {
      time: this.time,
      componentStates: snapshotStates,
      connectionStates: connStates,
    };
  }
}
