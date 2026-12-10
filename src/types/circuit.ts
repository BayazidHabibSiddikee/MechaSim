export type DomainMode = 'all' | 'hydraulic' | 'pneumatic' | 'electrical' | 'digital';
export type SimMode = 'hydraulic' | 'pneumatic' | 'electrical' | 'master';
export type ToolId = 'select' | 'lasso' | 'wire' | 'place' | 'delete' | 'toggle' | 'annotate';
export type SelectionShapeMode = 'box' | 'lasso';
export type PortSide = 'top' | 'right' | 'bottom' | 'left';
export type GridSizePx = 10 | 20 | 40;
export type ComponentFaultMode =
  | 'none'
  | 'open_circuit'
  | 'short_circuit'
  | 'stuck'
  | 'blocked'
  | 'leak';

export interface Point {
  x: number;
  y: number;
}

export interface PortDef {
  side: PortSide;
  label: string;
  /** Optional fractional offset along that side (0.5 = center, 0.25 / 0.75 for dual ports on one side) */
  offset?: number;
}

export interface WorldPort {
  compId: string;
  side: PortSide;
  label: string;
  key: string; // unique per port on component: `${side}:${label}`
  pos: Point;
}

export interface CircuitComponent {
  id: string;
  type: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number; // 0 | 90 | 180 | 270
  properties: Record<string, number | string | boolean>;
}

export interface CircuitConnection {
  id: string;
  from_component: string;
  from_port: string; // port label or side (we normalize cleanly)
  to_component: string;
  to_port: string;
  points: Point[];
  /** Optional user-placed intermediate orthogonal waypoints */
  waypoints?: Point[];
  /** Optional 2D T-junction tap coordinate on another wire at the start of this wire */
  from_junction?: Point;
  /** Optional 2D T-junction tap coordinate on another wire at the end of this wire */
  to_junction?: Point;
  /** Optional physical hose/pipe inner diameter in mm (defaults: 12 mm hydraulic, 8 mm pneumatic) */
  diameter_mm?: number;
  /** Optional physical hose/pipe length in meters (defaults to schematic distance scaling or 1.5 m) */
  length_m?: number;
  /** Optional user-defined #RRGGBB wire color for schematic organization */
  color?: string;
  /** Optional rendering z-index layer order for overlapping wires */
  zIndex?: number;
}

export interface WireSegmentRef {
  connId: string;
  segmentIndex: number;
}

export interface CircuitData {
  name?: string;
  mode?: SimMode;
  components: CircuitComponent[];
  connections: CircuitConnection[];
}

export interface CpuStatusFlags {
  I: boolean; // Global Interrupt Enable
  T: boolean; // Transfer / Bit Copy
  H: boolean; // Half Carry
  S: boolean; // Sign (N ^ V)
  V: boolean; // Two's Complement Overflow
  N: boolean; // Negative
  Z: boolean; // Zero
  C: boolean; // Carry
}

export interface ComponentSimState {
  /** Normalized cylinder extension 0..1 */
  position?: number;
  /** Signed piston linear velocity in m/s */
  velocity?: number;
  /** Net axial force on piston in Newtons */
  forceNetN?: number;
  /** Gauge pressure in bar on each port label */
  portPressures: Record<string, number>;
  /** Convenience bar readings */
  pressureA?: number;
  pressureB?: number;
  /** Gauge / flow readings */
  reading?: number;
  flowRate?: number;
  /** Relief valve bypass flow to tank in L/min */
  reliefFlowLpm?: number;
  /** Normalized relief valve poppet lift (0 = seated, 1 = nominal full override opening) */
  valveOpening?: number;
  /** Directional valve state: 0 = neutral, 1 = actuated (+1), -1 = reverse (-1 for 4/3, 5/3) */
  valvePos?: number;
  actuated?: boolean;
  /** Built-in valve on-delay/off-delay or time-delay valve accumulator telemetry (seconds) */
  valveTimerAcc?: number;
  valveTimerPreset?: number;
  valveTimerActive?: boolean;
  /** Relief / check valve open state */
  open?: boolean;
  /** Motor rotation state */
  speed?: number;
  torque?: number;
  angle?: number;
  /** Tank / accumulator level 0..1 and current fluid volume in liters */
  level?: number;
  tankVolumeL?: number;
  /** True when pump suction or cylinder intake experiences vacuum starvation / cavitation */
  cavitation?: boolean;
  /** Electrical / Digital states */
  voltage?: number;
  currentA?: number;
  powerW?: number;
  inputPowerW?: number;
  outputPowerW?: number;
  lossW?: number;
  efficiencyPct?: number;
  nominalEfficiencyPct?: number;
  efficiencyDeltaPct?: number;
  efficiencyTolerancePct?: number;
  brownout?: boolean;
  measuredValue?: number;
  measuredUnit?: string;
  tripped?: boolean;
  capVoltage?: number;
  indCurrentA?: number;
  instantVoltage?: number;
  rmsVoltage?: number;
  freqHz?: number;
  /** Resolved audio source driving an acoustic transducer ('tone' | 'mp3' | 'mic') */
  audioMode?: 'tone' | 'mp3' | 'mic';
  /** ID of the component supplying MP3 or Live Microphone audio to this transducer */
  audioSourceCompId?: string;
  /** Name of the uploaded MP3/audio track playing through this transducer */
  audioTrackName?: string;
  /** Analog sensor / acoustic level telemetry value (e.g. dB SPL or quantized ADC value) */
  analogValue?: number;
  reactanceOhm?: number;
  impedanceOhm?: number;
  phaseVoltages?: { L1: number; L2: number; L3: number };
  shortCircuit?: boolean;
  blown?: boolean;
  faultMode?: ComponentFaultMode;
  energized?: boolean;
  logicOut?: boolean;
  portVoltages?: Record<string, number>;
  portLogic?: Record<string, boolean>;
  timerAcc?: number;
  count?: number;
  prevClk?: boolean;
  /** Physical PLC component ID currently owning the logical output overlay, if any. */
  plcMappedControllerId?: string;
  /** Logical output overlays from an unwired physical PLC output mapping. */
  plcMappedValvePos?: number;
  /** Logical run command for a pressure source mapped to an unwired PLC output. */
  plcMappedRunning?: boolean;
  /** Compact PLC (8I/8O) live scan cycle registers */
  plcInputs?: Record<string, boolean>;
  plcOutputs?: Record<string, boolean>;
  plcMarkers?: Record<string, boolean>;
  plcTimers?: Record<string, { acc: number; done: boolean; preset: number }>;
  plcCounters?: Record<string, { acc: number; done: boolean; preset: number; prevClk: boolean }>;
  plcEdges?: Record<string, boolean>;
  /** Simulation-only force overrides scoped to this physical PLC component. */
  plcForces?: Record<string, 'AUTO' | 'FORCE_1' | 'FORCE_0'>;
  plcScanCount?: number;
  plcErrors?: string[];
  /** LED normalized luminous intensity percentage 0..100 */
  ledBrightnessPct?: number;
  /** Embedded microcontroller internal flip-flop, edge, oscillator, and firmware VM runtime state */
  mcuAnalogOutputs?: Record<string, number>;
  mcuConsole?: string[];
  mcuFirmwareErrors?: Array<{ line: number; message: string }>;
  mcuDisassembly?: Array<{
    index: number;
    segment: 'SETUP' | 'LOOP';
    cycles: number;
    text: string;
  }>;
  /** Dynamic rendered text rows for character LCD (2 lines) or SSD1306 OLED (up to 4 lines) */
  displayLines?: string[];
  mcuMemory?: {
    prevInputs: Record<string, boolean>;
    toggleStates: Record<string, boolean>;
    blinkAcc: number;
    analogOutputs?: Record<string, number>;
    pinModes?: Record<string, 'INPUT' | 'INPUT_PULLUP' | 'OUTPUT'>;
    vars?: Record<string, number | boolean | string>;
    pc?: number;
    pcAddress?: number;
    sp?: number;
    sramEnd?: number;
    registerWidthBits?: 8 | 32;
    registers?: number[];
    statusFlags?: CpuStatusFlags;
    changedRegisters?: number[];
    eepromWrites?: Record<number, number>;
    changedEepromAddrs?: number[];
    setupDone?: boolean;
    waitUntilMs?: number;
    waitRemainingMs?: number;
    booted?: boolean;
    revision?: number;
    serialBaud?: number;
    serialBuffer?: string;
    consoleLines?: string[];
    cycleCount?: number;
    instructionCount?: number;
    lastStepCycles?: number;
    cyclesPerSec?: number;
    phase?: 'UNPOWERED' | 'RESET' | 'SETUP' | 'FETCH_EXEC' | 'DELAY_WAIT' | 'HALTED' | 'FAULT' | 'RUN';
    segment?: 'SETUP' | 'LOOP';
    lastInstrText?: string;
    halted?: boolean;
    patchMode?: 'reboot' | 'hot';
    resetActive?: boolean;
  };
  /** Live SPWM Single-Phase PV Inverter steady-state metrics & harmonic breakdown */
  pvInverterMetrics?: PvInverterMetrics;
}

export interface HarmonicSpectrumPoint {
  order: number;
  freqHz: number;
  vInvRms: number;
  vInvPct: number;
  vOutRms: number;
  vOutPct: number;
  iLoadRms: number;
  iLoadPct: number;
}

export interface PvInverterDominantHarmonic {
  freqHz: number;
  order: number | null;
  vInvRms: number;
  vOutRms: number;
}

export interface PvInverterMetrics {
  scheme: 'unipolar' | 'bipolar';
  vdc: number;
  f1Hz: number;
  fsHz: number;
  deadTimeUs: number;
  deadTimeComp: boolean;
  ma: number;
  maIdealFor230V: number;
  filterEnabled: boolean;
  filterCConnected: boolean;
  loadOpen: boolean;
  filterL_mH: number;
  filterC_uF: number;
  fcHz: number;
  loadMode: 'A' | 'B';
  loadLabel: string;
  loadR_ohm: number;
  loadL_mH: number;
  tSimSec: number;
  solverStepUs: number;
  tWinStartSec: number;
  tWinEndSec: number;
  fftWindowCycles: number;
  fftSampleRateHz: number;
  fftSize: number;
  fftHarmonicRange: number;
  vInvRms: number;
  vInvFundRms: number;
  vInvThdPct: number;
  vInvH3Rms: number;
  vInvH5Rms: number;
  vInvH3Pct: number;
  vInvH5Pct: number;
  vOutRms: number;
  vOutFundRms: number;
  vOutThdPct: number;
  vOutThd50Pct: number;
  vOutH3Rms: number;
  vOutH5Rms: number;
  vOutH3Pct: number;
  vOutH5Pct: number;
  iLoadRms: number;
  iLoadFundRms: number;
  iLoadPk: number;
  iLoadThdPct: number;
  pLoadW: number;
  switchRatingV: number;
  switchRatingA: number;
  safetyMarginPct: number;
  vSwitchReqV: number;
  iSwitchReqA: number;
  switchVoltageOk: boolean;
  switchCurrentOk: boolean;
  targetVoltageOk: boolean;
  targetThdOk: boolean;
  targetH3Ok: boolean;
  allTargetsMet: boolean;
  dominantHarmonics: PvInverterDominantHarmonic[];
}

export interface SimulationSnapshot {
  time: number;
  componentStates: Record<string, ComponentSimState>;
  /** Pressurized/energized state per connection ID */
  connectionStates: Record<
    string,
    {
      pressureBar: number;
      flowLpm?: number;
      /** Darcy-Weisbach frictional pressure loss along this fluid line in bar */
      pressureDropBar?: number;
      /** Exact per-branch electrical current in Amperes */
      currentA?: number;
      /** Exact solved nodal potential on electrical/digital wires in Volts */
      voltage?: number;
      /** Active RMS voltage when carrying >10 Hz AC */
      rmsVoltage?: number;
      /** Active AC frequency in Hz when driven by AC/3-phase/VFD/transformer */
      freqHz?: number;
      /** Active AC waveform shape ('sine' | 'square' | 'triangle') */
      waveform?: string;
      /** Phase offset in degrees (e.g. 0, -120, -240 for 3-phase wires) */
      phaseDeg?: number;
      /** Non-empty diagnostic fault when connection crosses incompatible domains or media */
      fault?: string;
      faultType?: 'cross_domain' | 'medium_mismatch';
      energized: boolean;
      flowing: boolean;
      domain: 'fluid' | 'electrical' | 'digital';
    }
  >;
}

export type ScopeProbeMetric = 'voltage' | 'current' | 'pressure' | 'flow';

export interface ScopeProbeMarker {
  id: string;
  /** Oscilloscope trace slot 0..3 -> CH1..CH4 */
  channelSlot: 0 | 1 | 2 | 3;
  label: string;
  /** Snapped connection ID (null while unclipped on canvas) */
  connId: string | null;
  /** Canvas scene coordinates */
  x: number;
  y: number;
  /** Signal isolated from the snapped wire */
  metric: ScopeProbeMetric;
}

export type ValidationLevel = 'error' | 'warning' | 'info';

export type SmartFixKind =
  | 'connect_unconnected_port'
  | 'reroute_compatible_port'
  | 'convert_medium_component'
  | 'remove_invalid_connection'
  | 'repair_invalid_port'
  | 'clear_component_fault'
  | 'supply_sensor_rails'
  | 'insert_load_path';

export interface SmartFixSuggestion {
  id: string;
  kind: SmartFixKind;
  label: string;
  description: string;
  compId?: string;
  connId?: string;
}

export interface ValidationResult {
  level: ValidationLevel;
  message: string;
  compId?: string;
  connId?: string;
  smartFix?: SmartFixSuggestion;
}

