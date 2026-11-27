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
  INDUSTRIAL_SENSOR_TYPES,
  INTERACTIVE_SWITCH_TYPES,
  LIMIT_SWITCH_TYPES,
  MOTOR_TYPES,
  THREE_POS_VALVE_TYPES,
  findPortOnComponent,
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
        ? cylinders.find(
            (cyl) =>
              normalize(cyl.properties.tag) === targetTag ||
              normalize(cyl.name).includes(targetTag)
          )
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
 * Modular multi-domain mechatronics simulation orchestrator.
 * Separates physics into pure, React-independent solvers executed in strict co-simulation order:
 *   1. Cylinder stroke reed-switch sensing (a0, a1, custom markers)
 *   2. Electrical Nodal/Relay solver + Deterministic PLC Scan Cycle (I0.x -> Ladder/ST -> Q0.x)
 *   3. Cross-domain tag propagation (Y1/Y2 solenoids -> single spring-return & bistable double-solenoid valves)
 *   4. Hydraulic/pneumatic network & Newton's 2nd law cylinder/motor kinematics
 */
export class FluidSimEngine {
  public mode: SimMode = 'hydraulic';
  public time = 0;
  public readonly dt = 0.02; // 50 Hz deterministic physics step
  public states: Record<string, ComponentSimState> = {};
  private fluidCtx: FluidSolverContext = createFluidSolverContext();
  private bistableValveLatch: Record<string, number> = {};
  private protectionResetTokens: Record<string, number> = {};

  setMode(mode: SimMode) {
    this.mode = mode;
  }

  reset() {
    this.time = 0;
    this.states = {};
    this.bistableValveLatch = {};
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
      } else if (comp.type === 'circuit_breaker') {
        defaults.tripped = false;
        defaults.actuated = comp.properties.actuated !== false;
      } else if (comp.type === 'capacitor') {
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
      comp.type === 'current_source'
    ) {
      const nextRun = comp.properties.running === false;
      nextProps.running = nextRun;
      return { nextProps, label: nextRun ? 'SOURCE ENABLED' : 'SOURCE STANDBY' };
    }
    if (comp.type === 'ssr_module') {
      const next = !Boolean(comp.properties.actuated);
      nextProps.actuated = next;
      return { nextProps, label: next ? 'SSR GATE TEST ON' : 'SSR AUTO (DC CTRL)' };
    }
    if (
      DIRECTIONAL_VALVE_TYPES.has(comp.type) ||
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
          if (BISTABLE_VALVE_TYPES.has(c.type)) {
            if (this.bistableValveLatch[c.id] === undefined) {
              this.bistableValveLatch[c.id] = vpos;
            }
            st.valvePos = this.bistableValveLatch[c.id];
            st.actuated = st.valvePos !== 0;
          } else {
            st.valvePos = vpos;
            st.actuated = vpos !== 0;
          }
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
          evaluateIndustrialSensor(c, components, this.states, Boolean(this.states[c.id]?.open)).detected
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
      externalMcuSnapshots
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
        if (getComponentFaultMode(c) === 'stuck') continue;
        const st = this.states[c.id];
        if (!st) continue;
        const tagA = String(c.properties.solenoid_a ?? '').trim().toUpperCase();
        const isDualSolenoid = THREE_POS_VALVE_TYPES.has(c.type) || BISTABLE_VALVE_TYPES.has(c.type);
        const tagB = isDualSolenoid ? String(c.properties.solenoid_b ?? '').trim().toUpperCase() : '';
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
        } else if (BISTABLE_VALVE_TYPES.has(c.type)) {
          // Bistable 5/2 double-solenoid valve: Y1 latches spool to 1 (Extend), Y2 latches to 0 (Retract),
          // holds last latched position when both coils de-energize!
          if (aOn && !bOn) {
            this.bistableValveLatch[c.id] = 1;
          } else if (bOn && !aOn) {
            this.bistableValveLatch[c.id] = 0;
          }
          st.valvePos = this.bistableValveLatch[c.id] ?? manualPos;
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
      healthyConnections,
      compMap,
      this.states,
      this.dt,
      this.mode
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
        if (sc && evaluateIndustrialSensor(sc, components, this.states, wasDet).detected !== wasDet) {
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
        externalMcuSnapshots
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
      externalMcuSnapshots
    );

    return this.buildSnapshot(connStates);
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
