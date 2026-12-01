import { describe, expect, it } from 'vitest';
import { FluidSimEngine } from '../engine/simulation';
import { CircuitComponent, CircuitConnection, ScopeProbeMarker } from '../types/circuit';
import { DIODE_TYPES, SYMBOL_LIST, VOLTAGE_SOURCE_TYPES, isActuatable, matchesSymbolDomain } from '../symbols/catalog';
import {
  computeInductiveImpedance,
  computeTransformerScaling,
  evaluateIdealDiodeConduction,
} from '../engine/electricalSolver';
import { buildSensorTypeSwap, remapSwappedComponentPorts } from '../utils/sensorHelpers';
import { COMPONENT_PORT_MAP_BUILDERS } from '../components/digitalTwin/portMapping';
import { validateCircuitData } from '../core/validation/circuitSchema';
import {
  ChannelStats,
  MATH_CHANNEL_KEY,
  ScopeChannelOption,
  ScopeRingBuffer,
  ScopeSampleFrame,
  buildMathAugmentedFrames,
  buildScopeChannelCsv,
  computeChannelStats,
  computeMathSampleValue,
  computeScopeFft,
  computeScopePlotLanes,
  discoverScopeChannels,
  findTriggerIndex,
  pushStepFrames,
  resolveScopeMathUnit,
  resolveScopeSlotYRanges,
  resolveStabilizedTriggerWindow,
  updateChannelPeakHold,
  updateFftPeakHold,
  valueToScopeLaneY,
} from '../engine/scopeStream';
import { detectConnectionFault, validateCircuit } from '../engine/validator';
import { computeConnectionVisualProfile } from '../utils/wireVisuals';
import { CIRCUIT_PRESETS } from '../presets/circuits';

function comp(
  id: string,
  type: string,
  properties: Record<string, number | string | boolean> = {}
): CircuitComponent {
  return {
    id,
    type,
    name: id,
    x: 0,
    y: 0,
    width: 80,
    height: 50,
    rotation: 0,
    properties,
  };
}

function wire(
  id: string,
  from_component: string,
  from_port: string,
  to_component: string,
  to_port: string
): CircuitConnection {
  return { id, from_component, from_port, to_component, to_port, points: [] };
}

describe('Industrial Instruments, Passives, AC/L5 Modules, Efficiency & Scope Stream', () => {
  it('measures series current and parallel voltage with Ammeter, Voltmeter, Multimeter & Wattmeter', () => {
    const engine = new FluidSimEngine();
    const dc = comp('dc1', 'dc_supply', { voltage: 24, running: true, efficiency: 92 });
    const watt = comp('w1', 'wattmeter', {});
    const amm = comp('a1', 'ammeter', { range_a: 20 });
    const res = comp('r1', 'resistor', { resistance: 12, efficiency: 100 });
    const volt = comp('v1', 'voltmeter', { range_v: 500 });
    const mm = comp('m1', 'multimeter', { meter_mode: 'VOLTS' });
    const gnd = comp('g1', 'ground', {});

    const comps = [dc, watt, amm, res, volt, mm, gnd];
    const conns = [
      wire('w1', 'dc1', '+', 'w1', 'IN+'),
      wire('w2', 'w1', 'GND', 'g1', 'G'),
      wire('w3', 'w1', 'OUT+', 'a1', '+'),
      wire('w4', 'a1', '-', 'r1', '1'),
      wire('w5', 'r1', '2', 'g1', 'G'),
      wire('w6', 'a1', '-', 'v1', '+'),
      wire('w7', 'v1', '-', 'g1', 'G'),
      wire('w8', 'a1', '-', 'm1', '+'),
      wire('w9', 'm1', '-', 'g1', 'G'),
      wire('w10', 'dc1', '-', 'g1', 'G'),
    ];

    const snap = engine.step(comps, conns);
    // 24V / (12 + 0.05 shunt + 0.05 shunt) ≈ 1.98 A, ~23.8V across resistor, ~47.6 W
    expect(snap.componentStates.a1.measuredValue).toBeCloseTo(1.98, 1);
    expect(snap.componentStates.a1.measuredUnit).toBe('A');
    expect(snap.componentStates.v1.measuredValue).toBeCloseTo(23.8, 0);
    expect(snap.componentStates.v1.measuredUnit).toBe('V');
    expect(snap.componentStates.m1.measuredValue).toBeCloseTo(23.8, 0);
    expect(snap.componentStates.w1.measuredUnit).toBe('W');
    expect(snap.componentStates.w1.measuredValue).toBeGreaterThan(44);
    expect(snap.componentStates.w1.measuredValue).toBeLessThan(50);

    // Switch Multimeter dynamically to AMPS in series or POWER mode
    mm.properties.meter_mode = 'POWER';
    const snapPower = engine.step(comps, conns);
    expect(snapPower.componentStates.m1.measuredUnit).toBe('W');
  });

  it('evaluates potentiometer voltage divider, RC capacitor charging, and inductor smoothing', () => {
    const engine = new FluidSimEngine();
    const dc = comp('dc1', 'dc_supply', { voltage: 24, running: true });
    const pot = comp('p1', 'potentiometer', { resistance: 1000, wiper_pct: 25 });
    const vm = comp('v1', 'voltmeter', {});
    const gnd = comp('g1', 'ground', {});

    const snapPot = engine.step(
      [dc, pot, vm, gnd],
      [
        wire('c1', 'dc1', '+', 'p1', '1'),
        wire('c2', 'p1', '2', 'g1', 'G'),
        wire('c3', 'dc1', '-', 'g1', 'G'),
        wire('c4', 'p1', 'W', 'v1', '+'),
        wire('c5', 'v1', '-', 'g1', 'G'),
      ]
    );
    // Wiper at 25% from pin 2 (GND) -> 25% * 24V = 6.0V
    expect(snapPot.componentStates.v1.measuredValue).toBeCloseTo(6.0, 0);

    // Capacitor charging through 100 ohm resistor (tau = 100 * 1000uF = 0.1s)
    const rcEngine = new FluidSimEngine();
    const dc2 = comp('dc2', 'dc_supply', { voltage: 20, running: true });
    const r = comp('r2', 'resistor', { resistance: 100 });
    const cap = comp('cap1', 'capacitor', { capacitance_uf: 1000, rated_v: 50, esr_ohm: 0.2 });
    const gnd2 = comp('g2', 'ground', {});
    const rcComps = [dc2, r, cap, gnd2];
    const rcConns = [
      wire('rc1', 'dc2', '+', 'r2', '1'),
      wire('rc2', 'r2', '2', 'cap1', '+'),
      wire('rc3', 'cap1', '-', 'g2', 'G'),
      wire('rc4', 'dc2', '-', 'g2', 'G'),
    ];

    const s1 = rcEngine.step(rcComps, rcConns);
    const vAfterOneStep = s1.componentStates.cap1.capVoltage ?? 0;
    for (let i = 0; i < 15; i++) rcEngine.step(rcComps, rcConns);
    const sLater = rcEngine.step(rcComps, rcConns);
    const vLater = sLater.componentStates.cap1.capVoltage ?? 0;

    expect(vAfterOneStep).toBeGreaterThan(1.5);
    expect(vAfterOneStep).toBeLessThan(8);
    expect(vLater).toBeGreaterThan(18.5);
    expect(vLater).toBeLessThanOrEqual(20.1);
  });

  it('blocks reverse diode conduction and rectifies AC with Graetz bridge rectifier', () => {
    const engine = new FluidSimEngine();
    const dc = comp('dc1', 'dc_supply', { voltage: 24, running: true });
    const revDiode = comp('d_rev', 'diode', { vf: 0.7 });
    const load = comp('r_load', 'resistor', { resistance: 100 });
    const gnd = comp('g1', 'ground', {});

    const snapRev = engine.step(
      [dc, revDiode, load, gnd],
      [
        wire('w1', 'dc1', '+', 'd_rev', 'K'), // reverse polarity!
        wire('w2', 'd_rev', 'A', 'r_load', '1'),
        wire('w3', 'r_load', '2', 'g1', 'G'),
        wire('w4', 'dc1', '-', 'g1', 'G'),
      ]
    );
    expect(snapRev.componentStates.r_load.energized).toBe(false);
    expect(snapRev.componentStates.r_load.currentA ?? 0).toBeLessThan(0.01);

    // AC Source + Bridge Rectifier + Capacitor + Resistor
    const acEngine = new FluidSimEngine();
    const ac = comp('ac1', 'ac_source', { voltage: 24, freq_hz: 50, waveform: 'sine', running: true });
    const br = comp('br1', 'bridge_rectifier', { vf: 1.4, efficiency: 94 });
    const cap = comp('c1', 'capacitor', { capacitance_uf: 1000, rated_v: 50 });
    const r = comp('r1', 'resistor', { resistance: 100 });
    const g2 = comp('g2', 'ground', {});

    const acComps = [ac, br, cap, r, g2];
    const acConns = [
      wire('a1', 'ac1', 'L', 'br1', 'AC1'),
      wire('a2', 'ac1', 'N', 'br1', 'AC2'),
      wire('a3', 'br1', '+', 'c1', '+'),
      wire('a4', 'c1', '-', 'g2', 'G'),
      wire('a5', 'br1', '+', 'r1', '1'),
      wire('a6', 'r1', '2', 'g2', 'G'),
      wire('a7', 'br1', '-', 'g2', 'G'),
    ];
    for (let i = 0; i < 12; i++) acEngine.step(acComps, acConns);
    const acSnap = acEngine.step(acComps, acConns);
    // Peak ~ 24 * sqrt(2) = 33.9V minus ~1.4V Vf ≈ 32.5V smoothed DC
    expect(acSnap.componentStates.r1.voltage).toBeGreaterThan(28);
    expect(acSnap.componentStates.r1.currentA).toBeGreaterThan(0.27);
  });

  it('models 3-phase balanced supply, current source compliance, MCB trip/reset, VFD, Buck & SSR', () => {
    const engine = new FluidSimEngine();
    const tp = comp('tp1', 'three_phase_source', { voltage: 400, freq_hz: 50, running: true });
    const cs = comp('cs1', 'current_source', { current_a: 0.02, voltage: 24, running: true });
    const rLoop = comp('r_loop', 'resistor', { resistance: 250 });
    const g1 = comp('g1', 'ground', {});

    const buck = comp('bk1', 'buck_converter', { v_out: 12, efficiency: 90 });
    const dc = comp('dc1', 'dc_supply', { voltage: 24, running: true });
    const rBuckLoad = comp('rb', 'resistor', { resistance: 12 });

    const ssr = comp('ssr1', 'ssr_module', { trigger_v: 3, resistance: 240, efficiency: 98 });
    const lampSsr = comp('lssr', 'lamp', { resistance: 24 });

    const snap = engine.step(
      [tp, cs, rLoop, g1, buck, dc, rBuckLoad, ssr, lampSsr],
      [
        wire('w1', 'cs1', '+', 'r_loop', '1'),
        wire('w2', 'r_loop', '2', 'g1', 'G'),
        wire('w3', 'cs1', '-', 'g1', 'G'),
        wire('w4', 'dc1', '+', 'bk1', 'IN+'),
        wire('w5', 'bk1', 'GND', 'g1', 'G'),
        wire('w6', 'bk1', 'OUT+', 'rb', '1'),
        wire('w7', 'rb', '2', 'g1', 'G'),
        wire('w8', 'dc1', '-', 'g1', 'G'),
        wire('w9', 'dc1', '+', 'ssr1', 'IN+'),
        wire('w10', 'ssr1', 'IN-', 'g1', 'G'),
        wire('w11', 'dc1', '+', 'ssr1', 'L1'),
        wire('w12', 'ssr1', 'T1', 'lssr', 'A'),
        wire('w13', 'lssr', 'K', 'g1', 'G'),
      ]
    );

    // 3-phase 120° balanced check: sum of L1+L2+L3 instantaneous voltages is 0V!
    const phases = snap.componentStates.tp1.phaseVoltages;
    expect(phases).toBeDefined();
    expect((phases!.L1 + phases!.L2 + phases!.L3)).toBeCloseTo(0, 4);

    // 20 mA across 250 ohm loop -> 5.0V
    expect(snap.componentStates.r_loop.voltage).toBeCloseTo(5.0, 0);

    // Buck stepped down to 12V -> 12W output, ~13.3W input at 90% efficiency
    expect(snap.componentStates.rb.voltage).toBeCloseTo(12, 1);
    expect(snap.componentStates.bk1.efficiencyPct).toBeCloseTo(90, 0);
    expect(snap.componentStates.bk1.outputPowerW).toBeCloseTo(12, 0);
    expect(snap.componentStates.bk1.inputPowerW).toBeGreaterThan(snap.componentStates.bk1.outputPowerW!);

    // SSR triggered & energized lamp
    expect(snap.componentStates.ssr1.energized).toBe(true);
    expect(snap.componentStates.lssr.energized).toBe(true);

    // MCB Breaker trip on overload + reset token recovery
    const brkEngine = new FluidSimEngine();
    const dcBrk = comp('dc_b', 'dc_supply', { voltage: 24, running: true });
    const mcb = comp('mcb', 'circuit_breaker', { rating_a: 1, actuated: true });
    const heavyR = comp('rh', 'resistor', { resistance: 4 }); // 6A > 1A rating!
    const gB = comp('gb', 'ground', {});
    const brkComps = [dcBrk, mcb, heavyR, gB];
    const brkConns = [
      wire('b1', 'dc_b', '+', 'mcb', '1'),
      wire('b2', 'mcb', '2', 'rh', '1'),
      wire('b3', 'rh', '2', 'gb', 'G'),
      wire('b4', 'dc_b', '-', 'gb', 'G'),
    ];
    const tripSnap = brkEngine.step(brkComps, brkConns);
    expect(tripSnap.componentStates.mcb.tripped).toBe(true);
    expect(tripSnap.componentStates.rh.energized).toBe(false);

    // Fix load & bump reset token -> recovers
    heavyR.properties.resistance = 100;
    mcb.properties.reset_token = 1;
    const recoveredSnap = brkEngine.step(brkComps, brkConns);
    expect(recoveredSnap.componentStates.mcb.tripped).toBe(false);
    expect(recoveredSnap.componentStates.rh.energized).toBe(true);
  });

  it('applies efficiency (%) losses across electrical loads and hydraulic cylinders/motors', () => {
    const engine = new FluidSimEngine();
    const lampLow = comp('l_eff', 'lamp', { resistance: 48, efficiency: 50 });
    const dc = comp('dc_eff', 'dc_supply', { voltage: 24, running: true, efficiency: 80 });
    const snapElec = engine.step(
      [dc, lampLow],
      [wire('e1', 'dc_eff', '+', 'l_eff', 'A'), wire('e2', 'l_eff', 'K', 'dc_eff', '-')]
    );
    const stLamp = snapElec.componentStates.l_eff;
    expect(stLamp.inputPowerW).toBeCloseTo(12, 1); // 24^2 / 48 = 12W
    expect(stLamp.outputPowerW).toBeCloseTo(6, 1); // 50% efficiency -> 6W useful
    expect(stLamp.lossW).toBeCloseTo(6, 1);
    expect(stLamp.efficiencyPct).toBeCloseTo(50, 0);

    // Hydraulic motor efficiency comparison
    const hydEngine1 = new FluidSimEngine();
    const hydEngine2 = new FluidSimEngine();
    const mkMotorLoop = (effPct: number) => ({
      comps: [
        comp('p1', 'gear_pump', { running: true, pressure_max: 150, flow_rate: 30, efficiency: 90 }),
        comp('m1', 'motor', { displacement: 25, efficiency: effPct }),
        comp('t1', 'tank', { volume: 50 }),
      ],
      conns: [
        wire('h1', 'p1', 'P', 'm1', 'P'),
        wire('h2', 'm1', 'T', 't1', 'T'),
      ],
    });
    const lowEff = mkMotorLoop(50);
    const highEff = mkMotorLoop(95);
    const snapLow = hydEngine1.step(lowEff.comps, lowEff.conns);
    const snapHigh = hydEngine2.step(highEff.comps, highEff.conns);
    expect(snapHigh.componentStates.m1.torque!).toBeGreaterThan(snapLow.componentStates.m1.torque!);
    expect(snapLow.componentStates.m1.efficiencyPct).toBeCloseTo(50, 0);
  });

  it('computes AC steady-state capacitive reactance (Xc) and inductive reactance (Xl)', () => {
    const engine = new FluidSimEngine();
    const ac = comp('ac_x', 'ac_source', { voltage: 24, freq_hz: 50, waveform: 'sine', running: true });
    // At 50 Hz: 100 uF => Xc = 1 / (2*pi*50*100e-6) = 31.83 ohm => I ≈ 24 / 31.83 ≈ 0.754 A
    const cap = comp('cap_ac', 'capacitor', { capacitance_uf: 100, esr_ohm: 0.2, rated_v: 50 });
    // At 50 Hz: 100 mH => Xl = 2*pi*50*0.1 = 31.42 ohm => Z = hypot(2, 31.42) ≈ 31.48 => I ≈ 0.762 A
    const ind = comp('ind_ac', 'inductor', { inductance_mh: 100, dcr_ohm: 2 });

    const snap = engine.step(
      [ac, cap, ind],
      [
        wire('xc1', 'ac_x', 'L', 'cap_ac', '+'),
        wire('xc2', 'cap_ac', '-', 'ac_x', 'N'),
        wire('xl1', 'ac_x', 'L', 'ind_ac', '1'),
        wire('xl2', 'ind_ac', '2', 'ac_x', 'N'),
      ]
    );

    expect(snap.componentStates.cap_ac.reactanceOhm).toBeCloseTo(31.83, 0);
    expect(snap.componentStates.cap_ac.currentA).toBeCloseTo(0.754, 1);
    expect(snap.componentStates.ind_ac.reactanceOhm).toBeCloseTo(31.42, 0);
    expect(snap.componentStates.ind_ac.currentA).toBeCloseTo(0.762, 1);
  });

  it('captures high-frequency 50Hz AC waveforms in ScopeRingBuffer and extracts Vpp, RMS, Freq & Trigger', () => {
    const ac = comp('ac_scope', 'ac_source', {
      voltage: 24,
      freq_hz: 50,
      waveform: 'sine',
      running: true,
    });
    const engine = new FluidSimEngine();
    const buffer = new ScopeRingBuffer(2400);
    let prevSnap = null;
    for (let i = 0; i < 10; i++) {
      const snap = engine.step([ac], []);
      pushStepFrames(buffer, prevSnap, snap, [ac], engine.dt, 8);
      prevSnap = snap;
    }

    const channels = discoverScopeChannels([ac], prevSnap);
    const waveChan = channels.find((c) => c.field === 'instantV');
    expect(waveChan).toBeDefined();

    const frames = buffer.getFrames();
    expect(frames.length).toBeGreaterThanOrEqual(72); // 10 steps * 8 sub-samples = 80 (minus first 1 -> ~73+)

    const stats = computeChannelStats(frames, waveChan!.id);
    expect(stats).not.toBeNull();
    // 24 Vrms sine => Vpp ≈ 67.88V, RMS ≈ 24V, freq ≈ 50Hz
    expect(stats!.rms).toBeGreaterThan(22);
    expect(stats!.rms).toBeLessThan(26);
    expect(stats!.vpp).toBeGreaterThan(62);
    expect(stats!.vpp).toBeLessThan(70);
    expect(stats!.freqHz).toBeCloseTo(50, 0);

    const risingIdx = findTriggerIndex(frames, waveChan!.id, 0, 'rising', frames.length);
    const fallingIdx = findTriggerIndex(frames, waveChan!.id, 0, 'falling', frames.length);
    expect(risingIdx).not.toBeNull();
    expect(fallingIdx).not.toBeNull();
  });

  it('provides 3D Digital Twin port mapping coverage for 100% of registered SYMBOL_LIST components', () => {
    const missing = SYMBOL_LIST.filter((sym) => !COMPONENT_PORT_MAP_BUILDERS[sym.id]).map(
      (s) => s.id
    );
    expect(missing).toEqual([]);
  });

  it('supports selectable DC/Battery/AC voltage source swapping with port remapping and AC frequency/voltage updates', () => {
    expect(VOLTAGE_SOURCE_TYPES.has('dc_supply')).toBe(true);
    expect(VOLTAGE_SOURCE_TYPES.has('battery')).toBe(true);
    expect(VOLTAGE_SOURCE_TYPES.has('ac_source')).toBe(true);

    const dc = comp('src1', 'dc_supply', { voltage: 48, running: true, efficiency: 95 });
    const res = comp('r1', 'resistor', { resistance: 24 });
    const gnd = comp('g1', 'ground', {});
    const conns = [
      wire('w1', 'src1', '+', 'r1', '1'),
      wire('w2', 'r1', '2', 'g1', 'G'),
      wire('w3', 'src1', '-', 'g1', 'G'),
    ];

    // Swap dc_supply -> ac_source while preserving voltage/running/efficiency and remapping +/- -> L/N
    const swappedToAc = buildSensorTypeSwap(dc, 'ac_source');
    expect(swappedToAc).not.toBeNull();
    expect(swappedToAc!.type).toBe('ac_source');
    expect(swappedToAc!.properties.voltage).toBe(48);
    expect(swappedToAc!.properties.running).toBe(true);
    expect(swappedToAc!.properties.efficiency).toBe(95);
    expect(swappedToAc!.properties.freq_hz).toBe(50);

    const acConns = remapSwappedComponentPorts(conns, 'src1', 'dc_supply', 'ac_source');
    expect(acConns[0].from_port).toBe('L');
    expect(acConns[2].from_port).toBe('N');

    // Solve AC circuit with updated voltage and frequency, verify reactance scales with freq_hz
    const cap = comp('c1', 'capacitor', { capacitance_uf: 100, esr_ohm: 0.2, rated_v: 100 });
    const acOnlyConns = [
      wire('wc1', 'src1', 'L', 'c1', '+'),
      wire('wc2', 'c1', '-', 'src1', 'N'),
    ];
    const engine50 = new FluidSimEngine();
    const snap50 = engine50.step([swappedToAc!, cap], acOnlyConns);

    const ac100 = {
      ...swappedToAc!,
      properties: { ...swappedToAc!.properties, voltage: 120, freq_hz: 100 },
    };
    const engine100 = new FluidSimEngine();
    const snap100 = engine100.step([ac100, cap], acOnlyConns);

    expect(snap50.componentStates.src1.voltage).toBe(48);
    expect(snap100.componentStates.src1.voltage).toBe(120);
    // Doubling frequency halves capacitive reactance Xc
    expect(snap100.componentStates.c1.reactanceOhm!).toBeCloseTo(
      snap50.componentStates.c1.reactanceOhm! / 2,
      1
    );

    // Swap back ac_source -> dc_supply and verify L/N remap back to +/-
    const swappedBackDc = buildSensorTypeSwap(ac100, 'dc_supply');
    expect(swappedBackDc).not.toBeNull();
    expect(swappedBackDc!.type).toBe('dc_supply');
    expect(swappedBackDc!.properties.voltage).toBe(120);
    const backConns = remapSwappedComponentPorts(acConns, 'src1', 'ac_source', 'dc_supply');
    expect(backConns[0].from_port).toBe('+');
    expect(backConns[2].from_port).toBe('-');

    // Solve back as DC circuit
    const dcEngine = new FluidSimEngine();
    const dcSnap = dcEngine.step([swappedBackDc!, res, gnd], backConns);
    expect(dcSnap.componentStates.r1.energized).toBe(true);
    expect(dcSnap.componentStates.r1.currentA).toBeCloseTo(5, 1);
  });

  it('updates inductive reactance (XL) and impedance (|Z|) model from component frequency property across inductor, solenoid, and relay', () => {
    // Pure math helper verification: 100 mH, 2 ohm DCR
    expect(computeInductiveImpedance(100, 2, 0)).toEqual({ xlOhm: 0, impedanceOhm: 2 });
    const f60 = computeInductiveImpedance(100, 2, 60);
    // XL = 2 * pi * 60 * 0.1 = 37.699 ohm, |Z| = sqrt(4 + 37.699^2) = 37.752 ohm
    expect(f60.xlOhm).toBeCloseTo(37.7, 1);
    expect(f60.impedanceOhm).toBeCloseTo(37.75, 1);

    const src = comp('v1', 'dc_supply', { voltage: 24, running: true });
    const ind = comp('l1', 'inductor', { inductance_mh: 100, dcr_ohm: 2, frequency: 60 });
    const sol = comp('sol1', 'solenoid', { tag: 'Y1', resistance: 24, inductance_mh: 100, frequency: 0 });
    const rel = comp('k1', 'relay', { tag: 'K1', resistance: 120, inductance_mh: 200, frequency: 0 });
    const gnd = comp('g1', 'ground', {});

    const conns = [
      wire('w1', 'v1', '+', 'l1', '1'),
      wire('w2', 'l1', '2', 'g1', 'G'),
      wire('w3', 'v1', '+', 'sol1', 'A'),
      wire('w4', 'sol1', 'K', 'g1', 'G'),
      wire('w5', 'v1', '+', 'k1', 'A1'),
      wire('w6', 'k1', 'A2', 'g1', 'G'),
      wire('w7', 'v1', '-', 'g1', 'G'),
    ];

    const engine = new FluidSimEngine();
    const s1 = engine.step([src, ind, sol, rel, gnd], conns);

    // Inductor with explicit frequency = 60 Hz uses XL = 37.70 ohm, |Z| = 37.75 ohm -> I ≈ 24 / 37.75 ≈ 0.6357 A
    expect(s1.componentStates.l1.reactanceOhm).toBeCloseTo(37.7, 1);
    expect(s1.componentStates.l1.impedanceOhm).toBeCloseTo(37.75, 1);
    expect(s1.componentStates.l1.freqHz).toBe(60);
    expect(s1.componentStates.l1.currentA).toBeCloseTo(24 / 37.752, 2);

    // Solenoid & Relay at frequency = 0 Hz behave as pure DC resistance (24 ohm -> 1A, 120 ohm -> 0.2A)
    expect(s1.componentStates.sol1.reactanceOhm).toBeUndefined();
    expect(s1.componentStates.sol1.impedanceOhm).toBe(24);
    expect(s1.componentStates.sol1.currentA).toBeCloseTo(1.0, 2);
    expect(s1.componentStates.k1.impedanceOhm).toBe(120);
    expect(s1.componentStates.k1.currentA).toBeCloseTo(0.2, 2);

    // Update frequency fields to 400 Hz on inductor, solenoid, and relay
    ind.properties.frequency = 400;
    sol.properties.frequency = 400;
    rel.properties.frequency = 400;
    const s2 = engine.step([src, ind, sol, rel, gnd], conns);

    // Inductor @ 400 Hz: XL = 2 * pi * 400 * 0.1 = 251.33 ohm -> current drops substantially
    expect(s2.componentStates.l1.reactanceOhm).toBeCloseTo(251.33, 0);
    expect(s2.componentStates.l1.impedanceOhm).toBeCloseTo(Math.hypot(2, 251.33), 0);
    expect(s2.componentStates.l1.currentA!).toBeLessThan(0.11);

    // Solenoid @ 400 Hz: XL = 251.33 ohm, R = 24 ohm -> |Z| ≈ 252.47 ohm -> I ≈ 0.095 A
    expect(s2.componentStates.sol1.reactanceOhm).toBeCloseTo(251.33, 0);
    expect(s2.componentStates.sol1.impedanceOhm).toBeCloseTo(252.47, 0);
    expect(s2.componentStates.sol1.currentA!).toBeLessThan(0.12);

    // Relay @ 400 Hz: 200 mH -> XL = 502.65 ohm, R = 120 ohm -> |Z| ≈ 516.78 ohm
    expect(s2.componentStates.k1.reactanceOhm).toBeCloseTo(502.65, 0);
    expect(s2.componentStates.k1.impedanceOhm).toBeCloseTo(516.78, 0);
    expect(s2.componentStates.k1.currentA!).toBeLessThan(0.06);
  });

  it('switches an isolated 230V 50Hz AC inductive load via low-voltage DC control on SSR and supports actuation interaction', () => {
    expect(isActuatable('ssr_module')).toBe(true);

    const dcCtrl = comp('dc_ctrl', 'dc_supply', { voltage: 5, running: true });
    const ctrlSw = comp('sw_ctrl', 'switch_toggle', { actuated: false });
    const ssr = comp('ssr_ac', 'ssr_module', {
      trigger_v: 3.0,
      resistance: 240,
      zero_cross: true,
      max_load_a: 25,
      actuated: false,
      efficiency: 98,
    });
    const acMains = comp('ac_mains', 'ac_source', { voltage: 230, freq_hz: 50, waveform: 'sine', running: true });
    const acChoke = comp('l_load', 'inductor', { inductance_mh: 100, dcr_ohm: 2 });

    const conns = [
      // Low-voltage DC gate loop (isolated from AC side)
      wire('g1', 'dc_ctrl', '+', 'sw_ctrl', '1'),
      wire('g2', 'sw_ctrl', '2', 'ssr_ac', 'IN+'),
      wire('g3', 'ssr_ac', 'IN-', 'dc_ctrl', '-'),
      // 230V 50Hz AC load loop switched by SSR L1 -> T1
      wire('a1', 'ac_mains', 'L', 'ssr_ac', 'L1'),
      wire('a2', 'ssr_ac', 'T1', 'l_load', '1'),
      wire('a3', 'l_load', '2', 'ac_mains', 'N'),
    ];

    const engine = new FluidSimEngine();

    // 1. Control switch open (0V DC gate) -> SSR isolated, AC load receives 0V / 0A
    const snapOff = engine.step([dcCtrl, ctrlSw, ssr, acMains, acChoke], conns);
    expect(snapOff.componentStates.ssr_ac.energized).toBe(false);
    expect(snapOff.componentStates.ssr_ac.rmsVoltage).toBe(0);
    expect(snapOff.componentStates.l_load.currentA).toBeCloseTo(0, 3);

    // 2. Close DC control switch (5V >= 3.0V) -> SSR conducts L1<->T1, passes 230V 50Hz to AC inductor!
    ctrlSw.properties.actuated = true;
    const snapOn = engine.step([dcCtrl, ctrlSw, ssr, acMains, acChoke], conns);
    expect(snapOn.componentStates.ssr_ac.energized).toBe(true);
    expect(snapOn.componentStates.ssr_ac.voltage).toBeCloseTo(5.0, 1);
    expect(snapOn.componentStates.ssr_ac.rmsVoltage).toBeCloseTo(230, 0);
    // Downstream inductor sees 50 Hz AC via conducting SSR -> XL ≈ 31.42 ohm, I ≈ 230 / 31.48 ≈ 7.31 A
    expect(snapOn.componentStates.l_load.reactanceOhm).toBeCloseTo(31.42, 0);
    expect(snapOn.componentStates.l_load.currentA).toBeCloseTo(230 / Math.hypot(2, 31.416), 1);
    expect(snapOn.componentStates.ssr_ac.currentA).toBeCloseTo(snapOn.componentStates.l_load.currentA!, 1);

    // 3. Open DC switch -> SSR turns OFF again; then use component interaction model to test gate manually
    ctrlSw.properties.actuated = false;
    engine.step([dcCtrl, ctrlSw, ssr, acMains, acChoke], conns);
    const { nextProps, label } = FluidSimEngine.computeToggledProperties(ssr);
    expect(nextProps.actuated).toBe(true);
    expect(label).toContain('SSR');
    ssr.properties = nextProps;

    const snapTest = engine.step([dcCtrl, ctrlSw, ssr, acMains, acChoke], conns);
    expect(snapTest.componentStates.ssr_ac.energized).toBe(true);
    expect(snapTest.componentStates.l_load.energized).toBe(true);

    // Toggle back to auto DC control -> turns OFF since ctrlSw is open
    ssr.properties = FluidSimEngine.computeToggledProperties(ssr).nextProps;
    const snapReleased = engine.step([dcCtrl, ctrlSw, ssr, acMains, acChoke], conns);
    expect(snapReleased.componentStates.ssr_ac.energized).toBe(false);
    expect(snapReleased.componentStates.l_load.currentA).toBeCloseTo(0, 3);
  });

  it('scales voltage and reflected current according to turns ratio on an Ideal Transformer with galvanic AC isolation', () => {
    // 1. Pure helper validation
    const helper = computeTransformerScaling(240, 100, 50, 2.0, 100);
    expect(helper.voltageRatio).toBeCloseTo(0.5, 4);
    expect(helper.currentRatio).toBeCloseTo(2.0, 4);
    expect(helper.vSecondary).toBeCloseTo(120, 4);
    expect(helper.iPrimary).toBeCloseTo(1.0, 4);

    // 2. Step-down transformer (240V 50Hz -> 100:50 -> 120V across 60 ohm => Is = 2.0A, Ip = 1.0A)
    const ac = comp('ac1', 'ac_source', { voltage: 240, freq_hz: 50, waveform: 'sine', running: true });
    const ampPri = comp('a_pri', 'ammeter', { range_a: 20 });
    const tx = comp('tx1', 'transformer', { primary_turns: 100, secondary_turns: 50, efficiency: 100 });
    const ampSec = comp('a_sec', 'ammeter', { range_a: 20 });
    const loadR = comp('r_sec', 'resistor', { resistance: 60, power_rating_w: 1000 });
    const vmSec = comp('vm_sec', 'voltmeter', { range_v: 500 });

    const connsStepDown = [
      wire('p1', 'ac1', 'L', 'a_pri', '+'),
      wire('p2', 'a_pri', '-', 'tx1', 'P1'),
      wire('p3', 'tx1', 'P2', 'ac1', 'N'),
      wire('s1', 'tx1', 'S1', 'a_sec', '+'),
      wire('s2', 'a_sec', '-', 'r_sec', '1'),
      wire('s3', 'r_sec', '2', 'tx1', 'S2'),
      wire('v1', 'tx1', 'S1', 'vm_sec', '+'),
      wire('v2', 'tx1', 'S2', 'vm_sec', '-'),
    ];

    const engineDown = new FluidSimEngine();
    const snapDown = engineDown.step([ac, ampPri, tx, ampSec, loadR, vmSec], connsStepDown);
    expect(snapDown.componentStates.tx1.energized).toBe(true);
    expect(snapDown.componentStates.tx1.voltage).toBeCloseTo(240, 1);
    expect(snapDown.componentStates.tx1.rmsVoltage).toBeCloseTo(120, 1);
    expect(snapDown.componentStates.vm_sec.measuredValue).toBeCloseTo(120, 1);
    expect(snapDown.componentStates.a_sec.measuredValue).toBeCloseTo(2.0, 2);
    expect(snapDown.componentStates.a_pri.measuredValue).toBeCloseTo(1.0, 2);
    expect(snapDown.componentStates.tx1.inputPowerW).toBeCloseTo(240, 1);
    expect(snapDown.componentStates.tx1.outputPowerW).toBeCloseTo(240, 1);

    // 3. Step-up transformer (120V 60Hz -> 100:200 -> 240V across 120 ohm => Is = 2.0A, Ip = 4.0A)
    const acUp = comp('ac_up', 'ac_source', { voltage: 120, freq_hz: 60, waveform: 'sine', running: true });
    const ampPriUp = comp('a_pri_up', 'ammeter', { range_a: 20 });
    const txUp = comp('tx_up', 'transformer', { primary_turns: 100, secondary_turns: 200, efficiency: 100 });
    const loadUp = comp('r_up', 'resistor', { resistance: 120, power_rating_w: 1000 });

    const engineUp = new FluidSimEngine();
    const snapUp = engineUp.step(
      [acUp, ampPriUp, txUp, loadUp],
      [
        wire('u1', 'ac_up', 'L', 'a_pri_up', '+'),
        wire('u2', 'a_pri_up', '-', 'tx_up', 'P1'),
        wire('u3', 'tx_up', 'P2', 'ac_up', 'N'),
        wire('u4', 'tx_up', 'S1', 'r_up', '1'),
        wire('u5', 'r_up', '2', 'tx_up', 'S2'),
      ]
    );
    expect(snapUp.componentStates.tx_up.rmsVoltage).toBeCloseTo(240, 1);
    expect(snapUp.componentStates.r_up.currentA).toBeCloseTo(2.0, 2);
    expect(snapUp.componentStates.a_pri_up.measuredValue).toBeCloseTo(4.0, 2);
    expect(snapUp.componentStates.tx_up.inputPowerW).toBeCloseTo(480, 1);
    expect(snapUp.componentStates.tx_up.outputPowerW).toBeCloseTo(480, 1);

    // 4. Secondary inductive load inherits AC frequency through transformer
    const txInd = comp('tx_l', 'transformer', { primary_turns: 100, secondary_turns: 50, efficiency: 100 });
    const acInd = comp('ac_l', 'ac_source', { voltage: 100, freq_hz: 50, waveform: 'sine', running: true });
    const secChoke = comp('l_sec', 'inductor', { inductance_mh: 100, dcr_ohm: 2 });
    const engineInd = new FluidSimEngine();
    const snapInd = engineInd.step(
      [acInd, txInd, secChoke],
      [
        wire('il1', 'ac_l', 'L', 'tx_l', 'P1'),
        wire('il2', 'tx_l', 'P2', 'ac_l', 'N'),
        wire('il3', 'tx_l', 'S1', 'l_sec', '1'),
        wire('il4', 'l_sec', '2', 'tx_l', 'S2'),
      ]
    );
    expect(snapInd.componentStates.tx_l.rmsVoltage).toBeCloseTo(50, 1);
    expect(snapInd.componentStates.l_sec.freqHz).toBe(50);
    expect(snapInd.componentStates.l_sec.reactanceOhm).toBeCloseTo(31.42, 0);
    expect(snapInd.componentStates.l_sec.currentA).toBeCloseTo(50 / Math.hypot(2, 31.416), 2);

    // 5. DC excitation is galvanically isolated (0V output on steady DC)
    const dcSrc = comp('dc_iso', 'dc_supply', { voltage: 24, running: true });
    const txDc = comp('tx_dc', 'transformer', { primary_turns: 100, secondary_turns: 50, efficiency: 100 });
    const loadDc = comp('r_dc', 'resistor', { resistance: 50 });
    const engineDc = new FluidSimEngine();
    const snapDc = engineDc.step(
      [dcSrc, txDc, loadDc],
      [
        wire('d1', 'dc_iso', '+', 'tx_dc', 'P1'),
        wire('d2', 'tx_dc', 'P2', 'dc_iso', '-'),
        wire('d3', 'tx_dc', 'S1', 'r_dc', '1'),
        wire('d4', 'r_dc', '2', 'tx_dc', 'S2'),
      ]
    );
    expect(snapDc.componentStates.tx_dc.energized).toBe(false);
    expect(snapDc.componentStates.tx_dc.rmsVoltage).toBe(0);
    expect(snapDc.componentStates.r_dc.currentA).toBeCloseTo(0, 3);
  });

  it('models semiconductor diode symbols (ideal_diode, diode, schottky_diode, zener_diode) with ideal forward-bias conduction logic', () => {
    // 1. Catalog Semiconductors verification
    const semiIds = SYMBOL_LIST.filter((s) => s.category === 'Semiconductors').map((s) => s.id);
    expect(semiIds).toContain('ideal_diode');
    expect(semiIds).toContain('diode');
    expect(semiIds).toContain('schottky_diode');
    expect(semiIds).toContain('zener_diode');
    expect(DIODE_TYPES.has('ideal_diode')).toBe(true);

    // 2. Pure forward-bias evaluation helper
    expect(evaluateIdealDiodeConduction(5, 0).forwardBiased).toBe(true);
    expect(evaluateIdealDiodeConduction(0.05, 0).forwardBiased).toBe(true);
    expect(evaluateIdealDiodeConduction(0, 0).forwardBiased).toBe(false);
    expect(evaluateIdealDiodeConduction(-5, 0).forwardBiased).toBe(false);

    // 3. Ideal Diode conducts with 0V forward drop even at 0.2V (where 0.7V Si & 0.3V Schottky block)
    const lowSrc = comp('dc_low', 'dc_supply', { voltage: 0.2, running: true });
    const dIdealLow = comp('d_id', 'ideal_diode', { vf: 0, max_current_a: 20 });
    const dSiLow = comp('d_si', 'diode', { vf: 0.7, max_current_a: 10 });
    const dSchLow = comp('d_sch', 'schottky_diode', { vf: 0.3, max_current_a: 15 });
    const rId = comp('r_id', 'resistor', { resistance: 10 });
    const rSi = comp('r_si', 'resistor', { resistance: 10 });
    const rSch = comp('r_sch', 'resistor', { resistance: 10 });
    const gnd = comp('g_semi', 'ground', {});

    const lowSnap = new FluidSimEngine().step(
      [lowSrc, dIdealLow, dSiLow, dSchLow, rId, rSi, rSch, gnd],
      [
        wire('l1', 'dc_low', '+', 'd_id', 'A'),
        wire('l2', 'd_id', 'K', 'r_id', '1'),
        wire('l3', 'r_id', '2', 'g_semi', 'G'),
        wire('l4', 'dc_low', '+', 'd_si', 'A'),
        wire('l5', 'd_si', 'K', 'r_si', '1'),
        wire('l6', 'r_si', '2', 'g_semi', 'G'),
        wire('l7', 'dc_low', '+', 'd_sch', 'A'),
        wire('l8', 'd_sch', 'K', 'r_sch', '1'),
        wire('l9', 'r_sch', '2', 'g_semi', 'G'),
        wire('l10', 'dc_low', '-', 'g_semi', 'G'),
      ]
    );
    expect(lowSnap.componentStates.d_id.energized).toBe(true);
    expect(lowSnap.componentStates.r_id.voltage).toBeCloseTo(0.2, 2);
    expect(lowSnap.componentStates.r_id.currentA).toBeCloseTo(0.02, 3);
    expect(lowSnap.componentStates.d_si.energized).toBe(false);
    expect(lowSnap.componentStates.r_si.currentA).toBeCloseTo(0, 3);
    expect(lowSnap.componentStates.d_sch.energized).toBe(false);
    expect(lowSnap.componentStates.r_sch.currentA).toBeCloseTo(0, 3);

    // 4. Diode ORing gate (12V vs 5V into shared 100 ohm load): 12V diode conducts, 5V diode reverse-blocks
    const v12 = comp('v12', 'dc_supply', { voltage: 12, running: true });
    const v5 = comp('v5', 'dc_supply', { voltage: 5, running: true });
    const dOr1 = comp('dor1', 'ideal_diode', {});
    const dOr2 = comp('dor2', 'ideal_diode', {});
    const rOr = comp('ror', 'resistor', { resistance: 100 });
    const gOr = comp('gor', 'ground', {});

    const orSnap = new FluidSimEngine().step(
      [v12, v5, dOr1, dOr2, rOr, gOr],
      [
        wire('o1', 'v12', '+', 'dor1', 'A'),
        wire('o2', 'dor1', 'K', 'ror', '1'),
        wire('o3', 'v5', '+', 'dor2', 'A'),
        wire('o4', 'dor2', 'K', 'ror', '1'),
        wire('o5', 'ror', '2', 'gor', 'G'),
        wire('o6', 'v12', '-', 'gor', 'G'),
        wire('o7', 'v5', '-', 'gor', 'G'),
      ]
    );
    expect(orSnap.componentStates.dor1.energized).toBe(true);
    expect(orSnap.componentStates.dor2.energized).toBe(false);
    expect(orSnap.componentStates.ror.voltage).toBeCloseTo(12, 1);
    expect(orSnap.componentStates.ror.currentA).toBeCloseTo(0.12, 2);

    // 5. Zener Diode reverse voltage clamp (24V -> 100 ohm -> Zener 5.1V K->A -> GND)
    const vZin = comp('vzin', 'dc_supply', { voltage: 24, running: true });
    const rSer = comp('rser', 'resistor', { resistance: 100 });
    const zener = comp('dz', 'zener_diode', { vf: 0.7, vz: 5.1, max_current_a: 5 });
    const vmZ = comp('vmz', 'voltmeter', { range_v: 50 });
    const gZ = comp('gz', 'ground', {});

    const zSnap = new FluidSimEngine().step(
      [vZin, rSer, zener, vmZ, gZ],
      [
        wire('z1', 'vzin', '+', 'rser', '1'),
        wire('z2', 'rser', '2', 'dz', 'K'),
        wire('z3', 'dz', 'A', 'gz', 'G'),
        wire('z4', 'vzin', '-', 'gz', 'G'),
        wire('z5', 'dz', 'K', 'vmz', '+'),
        wire('z6', 'dz', 'A', 'vmz', '-'),
      ]
    );
    expect(zSnap.componentStates.dz.energized).toBe(true);
    expect(zSnap.componentStates.vmz.measuredValue).toBeCloseTo(5.1, 0);
    expect(zSnap.componentStates.dz.currentA).toBeCloseTo((24 - 5.1) / 100, 1);
  });

  it('isolates wire probe signals across resistive divider nodes, AC wires, and fluid lines, and exports channel data to CSV', () => {
    const dc = comp('dc_probe', 'dc_supply', { voltage: 24, running: true });
    const rTop = comp('r_top', 'resistor', { resistance: 100 });
    const rBot = comp('r_bot', 'resistor', { resistance: 100 });
    const gnd = comp('g_probe', 'ground', {});

    const wTop = wire('w_top', 'dc_probe', '+', 'r_top', '1');
    const wMid = wire('w_mid', 'r_top', '2', 'r_bot', '1');
    const wGnd = wire('w_gnd', 'r_bot', '2', 'g_probe', 'G');
    const wRet = wire('w_ret', 'dc_probe', '-', 'g_probe', 'G');
    const comps = [dc, rTop, rBot, gnd];
    const conns = [wTop, wMid, wGnd, wRet];

    const probeTop: ScopeProbeMarker = {
      id: 'probe_ch1',
      channelSlot: 0,
      label: 'CH1',
      connId: 'w_top',
      x: 10,
      y: 10,
      metric: 'voltage',
    };
    const probeMid: ScopeProbeMarker = {
      id: 'probe_ch2',
      channelSlot: 1,
      label: 'CH2',
      connId: 'w_mid',
      x: 50,
      y: 10,
      metric: 'voltage',
    };
    const probeMidCurr: ScopeProbeMarker = {
      id: 'probe_ch3',
      channelSlot: 2,
      label: 'CH3',
      connId: 'w_mid',
      x: 55,
      y: 10,
      metric: 'current',
    };

    const probes = [probeTop, probeMid, probeMidCurr];
    const engine = new FluidSimEngine();
    const buf = new ScopeRingBuffer(240);

    let prev = null;
    for (let i = 0; i < 4; i++) {
      const snap = engine.step(comps, conns);
      pushStepFrames(buf, prev, snap, comps, engine.dt, 4, conns, probes);
      prev = snap;
    }

    const channels = discoverScopeChannels(comps, prev, conns, probes);
    const ch1Meta = channels.find((c) => c.id === 'probe::probe_ch1');
    const ch2Meta = channels.find((c) => c.id === 'probe::probe_ch2');
    const ch3Meta = channels.find((c) => c.id === 'probe::probe_ch3');
    expect(ch1Meta).toBeDefined();
    expect(ch2Meta).toBeDefined();
    expect(ch3Meta).toBeDefined();
    expect(ch2Meta!.unit).toBe('V');
    expect(ch3Meta!.unit).toBe('A');

    const frames = buf.getFrames();
    const latestFrame = frames[frames.length - 1];
    // Top wire = 24V, midpoint between two equal 100 ohm resistors = 12V, branch current = 24 / 200 = 0.12A
    expect(latestFrame.values['probe::probe_ch1']).toBeCloseTo(24, 1);
    expect(latestFrame.values['probe::probe_ch2']).toBeCloseTo(12, 1);
    expect(latestFrame.values['probe::probe_ch3']).toBeCloseTo(0.12, 2);

    // Export CH2 time-series CSV and validate header + numerical rows
    const csv = buildScopeChannelCsv(frames, ch2Meta!.id, ch2Meta!.label, ch2Meta!.unit);
    const lines = csv.trim().split('\n');
    expect(lines[0]).toContain('time_s,');
    expect(lines[0]).toContain('CH2');
    expect(lines.length).toBe(frames.length + 1);
    const firstDataCols = lines[1].split(',');
    expect(Number(firstDataCols[0])).toBeGreaterThan(0);
    expect(Number(firstDataCols[1])).toBeCloseTo(12, 1);

    // AC wire probe sub-cycle 50 Hz waveform isolation
    const ac = comp('ac_w', 'ac_source', { voltage: 24, freq_hz: 50, waveform: 'sine', running: true });
    const acLoad = comp('r_ac', 'resistor', { resistance: 24 });
    const wAcHot = wire('w_ac_hot', 'ac_w', 'L', 'r_ac', '1');
    const wAcNeu = wire('w_ac_neu', 'r_ac', '2', 'ac_w', 'N');
    const acProbe: ScopeProbeMarker = {
      id: 'probe_ac1',
      channelSlot: 0,
      label: 'CH1',
      connId: 'w_ac_hot',
      x: 20,
      y: 20,
      metric: 'voltage',
    };
    const acEngine = new FluidSimEngine();
    const acBuf = new ScopeRingBuffer(240);
    let acPrev = null;
    for (let i = 0; i < 6; i++) {
      const s = acEngine.step([ac, acLoad], [wAcHot, wAcNeu]);
      pushStepFrames(acBuf, acPrev, s, [ac, acLoad], acEngine.dt, 8, [wAcHot, wAcNeu], [acProbe]);
      acPrev = s;
    }
    const acStats = computeChannelStats(acBuf.getFrames(), 'probe::probe_ac1');
    expect(acStats).not.toBeNull();
    expect(acStats!.freqHz).toBeCloseTo(50, 0);
    expect(acStats!.rms).toBeCloseTo(24, 0);
  });

  it('locks rising and falling edge triggers with sub-sample interpolation in resolveStabilizedTriggerWindow', () => {
    // 50 Hz sine wave (period = 0.02s, 10V amplitude) sampled at dt = 0.0005s
    const freqHz = 50;
    const frames: ScopeSampleFrame[] = [];
    for (let i = 0; i <= 200; i++) {
      const t = i * 0.0005;
      frames.push({
        t,
        values: { 'sig::v': 10 * Math.sin(2 * Math.PI * freqHz * t) },
      });
    }

    const windowSec = 0.04; // 2 cycles, preTrigger = 0.012s, postTrigger = 0.028s
    const rising = resolveStabilizedTriggerWindow(frames, 'sig::v', 5.0, 'rising', windowSec, 'normal');
    expect(rising.triggered).toBe(true);
    expect(rising.trigT).not.toBeNull();
    expect(rising.tMax - rising.tMin).toBeCloseTo(windowSec, 6);
    expect(rising.trigT! - rising.tMin).toBeCloseTo(windowSec * 0.3, 6);

    // At 50 Hz, sin(2*pi*50*t) = 0.5 rising occurs at k*0.02 + 1/600 ≈ k*0.02 + 0.001667s
    const phaseModRising = ((rising.trigT! % 0.02) + 0.02) % 0.02;
    expect(phaseModRising).toBeCloseTo(1 / 600, 3);

    const falling = resolveStabilizedTriggerWindow(frames, 'sig::v', -5.0, 'falling', windowSec, 'normal');
    expect(falling.triggered).toBe(true);
    expect(falling.trigT).not.toBeNull();
    // At 50 Hz, sin(2*pi*50*t) = -0.5 falling occurs at k*0.02 + 7/600 ≈ k*0.02 + 0.011667s
    const phaseModFalling = ((falling.trigT! % 0.02) + 0.02) % 0.02;
    expect(phaseModFalling).toBeCloseTo(7 / 600, 3);

    // Unreachable threshold falls back cleanly to latest window without trigger lock
    const untriggered = resolveStabilizedTriggerWindow(frames, 'sig::v', 25, 'rising', windowSec, 'auto');
    expect(untriggered.triggered).toBe(false);
    expect(untriggered.trigT).toBeNull();
    expect(untriggered.tMax).toBeCloseTo(frames[frames.length - 1].t, 6);
    expect(untriggered.tMin).toBeCloseTo(frames[frames.length - 1].t - windowSec, 6);
  });

  it('detects cross-domain and fluid-medium connection faults, isolates physics solvers, and validates presets cleanly', () => {
    const air = comp('air1', 'air_supply', { pressure: 6, running: true });
    const pneuCyl = comp('p_cyl', 'pneu_cylinder_double', {});
    const hydPump = comp('pump1', 'gear_pump', { pressure_max: 150, flow_rate: 30, running: true });
    const dc = comp('dc1', 'dc_supply', { voltage: 24, running: true });
    const lamp = comp('lamp1', 'lamp', { resistance: 24 });
    const mcu = comp('mcu1', 'mcu_arduino', {});
    const gnd = comp('gnd1', 'ground', {});

    // 1. Pneumatic port wired to electrical/digital terminals -> cross_domain fault
    const crossFaultElec = detectConnectionFault(air, 'P', dc, '+');
    expect(crossFaultElec).not.toBeNull();
    expect(crossFaultElec!.faultType).toBe('cross_domain');

    const crossFaultMcu = detectConnectionFault(pneuCyl, 'A', mcu, 'D2');
    expect(crossFaultMcu).not.toBeNull();
    expect(crossFaultMcu!.faultType).toBe('cross_domain');

    // 2. Hydraulic pump piped directly to pneumatic cylinder -> medium_mismatch fault
    const mediumFault = detectConnectionFault(hydPump, 'P', pneuCyl, 'A');
    expect(mediumFault).not.toBeNull();
    expect(mediumFault!.faultType).toBe('medium_mismatch');

    // 3. Multi-domain pressure_switch P (fluid) and S (electrical) are valid in their respective domains
    const pSwitch = comp('ps1', 'pressure_switch', { threshold_bar: 4 });
    expect(detectConnectionFault(air, 'P', pSwitch, 'P')).toBeNull();
    expect(detectConnectionFault(pSwitch, 'S', mcu, 'D2')).toBeNull();
    expect(detectConnectionFault(air, 'P', pSwitch, 'S')).not.toBeNull();

    // 4. validateCircuit reports error diagnostics with connId & solver isolates faulty links
    const badWire = wire('w_bad_cross', 'air1', 'P', 'lamp1', 'A');
    const badMedium = wire('w_bad_med', 'pump1', 'P', 'p_cyl', 'A');
    const returnWire = wire('w_ret', 'lamp1', 'K', 'gnd1', 'G');
    const dcToGnd = wire('w_dc_g', 'dc1', '-', 'gnd1', 'G');

    const allComps = [air, pneuCyl, hydPump, dc, lamp, mcu, gnd];
    const allConns = [badWire, badMedium, returnWire, dcToGnd];

    const diagnostics = validateCircuit(allComps, allConns, 'pneumatic');
    const crossDiag = diagnostics.find((d) => d.connId === 'w_bad_cross');
    const medDiag = diagnostics.find((d) => d.connId === 'w_bad_med');
    expect(crossDiag?.level).toBe('error');
    expect(medDiag?.level).toBe('error');

    const engine = new FluidSimEngine();
    const snap = engine.step(allComps, allConns);
    expect(snap.connectionStates.w_bad_cross.faultType).toBe('cross_domain');
    expect(snap.connectionStates.w_bad_cross.fault).toBeTruthy();
    expect(snap.connectionStates.w_bad_cross.energized).toBe(false);
    expect(snap.connectionStates.w_bad_cross.flowing).toBe(false);
    expect(snap.connectionStates.w_bad_med.faultType).toBe('medium_mismatch');
    expect(snap.componentStates.lamp1.energized).toBe(false);
    expect(snap.componentStates.p_cyl.pressureA ?? 0).toBe(0);

    // Visual profile switches to crimson dashed fault banner
    const crossVisual = computeConnectionVisualProfile(snap.connectionStates.w_bad_cross);
    const medVisual = computeConnectionVisualProfile(snap.connectionStates.w_bad_med);
    expect(crossVisual.category).toBe('fault');
    expect(crossVisual.baseStroke).toBe('#EF4444');
    expect(crossVisual.telemetryText).toBe('FAULT: PIPE/WIRE MISMATCH');
    expect(medVisual.category).toBe('fault');
    expect(medVisual.telemetryText).toBe('FAULT: FLUID MISMATCH');

    // 5. All built-in presets pass validation with zero error diagnostics
    for (const preset of CIRCUIT_PRESETS) {
      const presetErrors = validateCircuit(
        preset.data.components,
        preset.data.connections,
        preset.mode
      ).filter((r) => r.level === 'error');
      expect(presetErrors, `Preset ${preset.id} had errors`).toEqual([]);
    }
  });

  it('computes stacked swimlanes vs unified overlay geometry and unifies compatible same-unit ranges in overlay mode', () => {
    const h = 240;
    const enabled = [0, 2, 3]; // CH1, CH3, CH4 active

    // 1. Stacked mode splits height evenly into 3 non-overlapping vertical swimlanes
    const stackedLanes = computeScopePlotLanes(enabled, h, 'stacked');
    expect(stackedLanes).toHaveLength(3);
    expect(stackedLanes[0]).toMatchObject({ slotIdx: 0, laneIndex: 0, top: 0, height: 80, centerY: 40 });
    expect(stackedLanes[1]).toMatchObject({ slotIdx: 2, laneIndex: 1, top: 80, height: 80, centerY: 120 });
    expect(stackedLanes[2]).toMatchObject({ slotIdx: 3, laneIndex: 2, top: 160, height: 80, centerY: 200 });

    // Value mapping stays centered within each lane
    expect(valueToScopeLaneY(0, 0, 10, 0, stackedLanes[0])).toBeCloseTo(40, 4);
    expect(valueToScopeLaneY(0, 0, 10, 0, stackedLanes[1])).toBeCloseTo(120, 4);
    expect(valueToScopeLaneY(10, 0, 10, 0, stackedLanes[1])).toBeCloseTo(110, 4); // +1 div -> 80/8 = 10px up

    // 2. Overlay mode maps all active channels onto the single shared plot (0..h)
    const overlayLanes = computeScopePlotLanes(enabled, h, 'overlay');
    expect(overlayLanes).toHaveLength(3);
    for (const lane of overlayLanes) {
      expect(lane.top).toBe(0);
      expect(lane.height).toBe(h);
      expect(lane.centerY).toBe(120);
      expect(lane.divisionsY).toBe(8);
    }

    // 3. Same-unit voltage channels unify Y scale in overlay mode for direct visual comparison,
    // while stacked mode scales each lane independently
    const channelMap = new Map<string, ScopeChannelOption>([
      [
        'v_in',
        {
          id: 'v_in',
          compId: 's1',
          compName: 'Supply',
          field: 'voltage',
          label: 'Supply (V)',
          unit: 'V',
          minRange: 0,
          maxRange: 30,
        },
      ],
      [
        'v_out',
        {
          id: 'v_out',
          compId: 'b1',
          compName: 'Buck',
          field: 'voltage',
          label: 'Buck (V)',
          unit: 'V',
          minRange: 0,
          maxRange: 30,
        },
      ],
      [
        'i_out',
        {
          id: 'i_out',
          compId: 'b1',
          compName: 'Buck',
          field: 'currentA',
          label: 'Current (A)',
          unit: 'A',
          minRange: 0,
          maxRange: 5,
        },
      ],
    ]);

    const slots = [
      { enabled: true, channelId: 'v_in', autoScale: true, scalePerDiv: 10 },
      { enabled: true, channelId: 'v_out', autoScale: true, scalePerDiv: 10 },
      { enabled: true, channelId: 'i_out', autoScale: true, scalePerDiv: 1 },
      { enabled: false, channelId: '', autoScale: true, scalePerDiv: 10 },
    ];
    const stats: Array<ChannelStats | null> = [
      { min: 0, max: 24, vpp: 24, avg: 12, rms: 17, freqHz: 50, latest: 24, count: 50 },
      { min: 0, max: 12, vpp: 12, avg: 6, rms: 8.5, freqHz: 50, latest: 12, count: 50 },
      { min: 0, max: 2, vpp: 2, avg: 1, rms: 1.4, freqHz: 50, latest: 2, count: 50 },
      null,
    ];

    const overlayRanges = resolveScopeSlotYRanges(slots, stats, channelMap, 'overlay');
    // CH1 (24V) and CH2 (12V) share the same scale & center in overlay mode -> 24V plots visibly higher than 12V!
    expect(overlayRanges[0].sharedGroup).toBe(true);
    expect(overlayRanges[1].sharedGroup).toBe(true);
    expect(overlayRanges[0].scalePerDiv).toBe(overlayRanges[1].scalePerDiv);
    expect(overlayRanges[0].centerVal).toBe(overlayRanges[1].centerVal);
    expect(overlayRanges[2].sharedGroup).toBe(false); // Amps keeps its own independent range

    const y24 = valueToScopeLaneY(24, overlayRanges[0].centerVal, overlayRanges[0].scalePerDiv, 0, overlayLanes[0]);
    const y12 = valueToScopeLaneY(12, overlayRanges[1].centerVal, overlayRanges[1].scalePerDiv, 0, overlayLanes[1]);
    expect(y24).toBeLessThan(y12); // Lower Y pixel = higher on CRT canvas

    // Stacked mode gives each lane its own optimized independent scale
    const stackedRanges = resolveScopeSlotYRanges(slots, stats, channelMap, 'stacked');
    expect(stackedRanges[0].sharedGroup).toBe(false);
    expect(stackedRanges[1].sharedGroup).toBe(false);
    expect(stackedRanges[0].scalePerDiv).toBeGreaterThan(stackedRanges[1].scalePerDiv);
  });

  it('computes frequency-domain FFT spectrum identifying fundamental, square harmonics, THD, DC, and noise spurs', () => {
    const dt = 0.0025; // 400 Hz sampling rate (Nyquist = 200 Hz)
    const sineFrames: ScopeSampleFrame[] = [];
    const squareFrames: ScopeSampleFrame[] = [];
    const noisyFrames: ScopeSampleFrame[] = [];

    for (let i = 0; i < 512; i++) {
      const t = i * dt;
      // 1. Clean 50 Hz sine at 24 Vrms (~33.94 Vpeak)
      sineFrames.push({
        t,
        values: { 'ac1::instantV': 24 * Math.SQRT2 * Math.sin(2 * Math.PI * 50 * t) },
      });
      // 2. 25 Hz +/-10 V square wave -> fundamental ~12.73V, H3 @ 75Hz ~4.24V, H5 @ 125Hz ~2.55V
      const sq = Math.sin(2 * Math.PI * 25 * t) >= 0 ? 10 : -10;
      squareFrames.push({
        t,
        values: { 'sq::v': sq },
      });
      // 3. 12V DC + 50Hz 10V sine + 135Hz 2.5V non-harmonic noise tone
      noisyFrames.push({
        t,
        values: {
          'n::v':
            12 +
            10 * Math.sin(2 * Math.PI * 50 * t) +
            2.5 * Math.sin(2 * Math.PI * 135 * t),
        },
      });
    }

    const sineFft = computeScopeFft(sineFrames, 'ac1::instantV');
    expect(sineFft).not.toBeNull();
    expect(sineFft!.sampleRateHz).toBeCloseTo(400, 0);
    expect(sineFft!.nyquistHz).toBeCloseTo(200, 0);
    expect(sineFft!.fundamentalHz).toBeCloseTo(50, 0);
    expect(sineFft!.fundamentalMag).toBeCloseTo(24 * Math.SQRT2, 0);
    expect(sineFft!.thdPct).toBeLessThan(3);
    expect(sineFft!.noiseFloorDb).toBeLessThan(-45);

    const sqFft = computeScopeFft(squareFrames, 'sq::v');
    expect(sqFft).not.toBeNull();
    expect(sqFft!.fundamentalHz).toBeCloseTo(25, 0);
    expect(sqFft!.fundamentalMag).toBeCloseTo((4 / Math.PI) * 10, 0);
    const h3 = sqFft!.peaks.find((p) => p.harmonicOrder === 3);
    const h5 = sqFft!.peaks.find((p) => p.harmonicOrder === 5);
    expect(h3).toBeDefined();
    expect(h3!.freqHz).toBeCloseTo(75, 0);
    expect(h5).toBeDefined();
    expect(h5!.freqHz).toBeCloseTo(125, 0);
    expect(sqFft!.thdPct).toBeGreaterThan(35);

    const noisyFft = computeScopeFft(noisyFrames, 'n::v');
    expect(noisyFft).not.toBeNull();
    expect(noisyFft!.dcSigned).toBeCloseTo(12, 0);
    expect(noisyFft!.fundamentalHz).toBeCloseTo(50, 0);
    const noiseSpur = noisyFft!.peaks.find(
      (p) => p.harmonicOrder === null && Math.abs(p.freqHz - 135) < 3
    );
    expect(noiseSpur).toBeDefined();
    expect(noiseSpur!.magnitude).toBeCloseTo(2.5, 0);
  });

  it('latches historical signal min/max and FFT spectral envelope via Peak Hold helpers', () => {
    const batch1: ScopeSampleFrame[] = [
      { t: 0.0, values: { 'sig::v': -12.5, 'other::v': 1 } },
      { t: 0.1, values: { 'sig::v': 28.4, 'other::v': 2 } },
      { t: 0.2, values: { 'sig::v': 5.0, 'other::v': 3 } },
    ];
    const batch2: ScopeSampleFrame[] = [
      { t: 0.3, values: { 'sig::v': 2.0 } },
      { t: 0.4, values: { 'sig::v': 6.0 } },
    ];

    const hold1 = updateChannelPeakHold(null, batch1, 'sig::v');
    expect(hold1).toEqual({ min: -12.5, max: 28.4, count: 3 });

    // Even when subsequent frames stay inside [2, 6], latched bounds [-12.5, 28.4] remain preserved
    const hold2 = updateChannelPeakHold(hold1, batch2, 'sig::v');
    expect(hold2).toEqual({ min: -12.5, max: 28.4, count: 5 });

    // An even higher spike or lower dip updates the corresponding latched extreme
    const hold3 = updateChannelPeakHold(hold2, [{ t: 0.5, values: { 'sig::v': 31.2 } }], 'sig::v');
    expect(hold3).toEqual({ min: -12.5, max: 31.2, count: 6 });

    // FFT peak hold retains the maximum per-bin magnitude across sweeps
    const dt = 0.0025;
    const sweep50: ScopeSampleFrame[] = [];
    const sweep120: ScopeSampleFrame[] = [];
    for (let i = 0; i < 256; i++) {
      const t = i * dt;
      sweep50.push({ t, values: { 's::v': 10 * Math.sin(2 * Math.PI * 50 * t) } });
      sweep120.push({ t, values: { 's::v': 6 * Math.sin(2 * Math.PI * 120 * t) } });
    }
    const fft50 = computeScopeFft(sweep50, 's::v')!;
    const fft120 = computeScopeFft(sweep120, 's::v')!;

    const env1 = updateFftPeakHold(null, fft50);
    const env2 = updateFftPeakHold(env1, fft120);
    const bin50 = env2.reduce((best, b) =>
      Math.abs(b.freqHz - 50) < Math.abs(best.freqHz - 50) ? b : best
    );
    const bin120 = env2.reduce((best, b) =>
      Math.abs(b.freqHz - 120) < Math.abs(best.freqHz - 120) ? b : best
    );
    expect(bin50.maxMagnitude).toBeGreaterThan(8.5);
    expect(bin120.maxMagnitude).toBeGreaterThan(4.5);
  });

  it('simulates Proteus-style electrical sensors (IR, Ultrasonic, PIR, LDR, Temp, Hall) across 5V/3.3V/24V rails', () => {
    const engine = new FluidSimEngine();
    const vcc = comp('vcc', 'dc_supply', { voltage: 5, running: true });
    const gnd = comp('gnd', 'ground', {});

    const ir = comp('ir1', 'ir_sensor', {
      sensing_range_mm: 50,
      target_distance_mm: 20,
      output_mode: 'PNP',
    });
    const us = comp('us1', 'ultrasonic_sensor', {
      sensing_range_mm: 4000,
      setpoint_mm: 500,
      target_distance_mm: 250,
      output_mode: 'PNP',
    });
    const pir = comp('pir1', 'pir_sensor', {
      sensing_range_mm: 7000,
      target_distance_mm: 1500,
      motion_detected: true,
      output_mode: 'PNP',
    });
    const ldr = comp('ldr1', 'ldr_sensor', {
      light_lux: 850,
      lux_threshold: 400,
      hysteresis_lux: 30,
      output_mode: 'PNP',
    });
    const temp = comp('th1', 'temp_sensor', {
      ambient_temp_c: 62,
      temp_threshold_c: 45,
      hysteresis_c: 3,
      output_mode: 'PNP',
    });
    const hall = comp('hal1', 'hall_sensor', {
      sensing_range_mm: 15,
      target_distance_mm: 6,
      output_mode: 'PNP',
    });

    const leds = [
      comp('d_ir', 'led_indicator', {}),
      comp('d_us', 'led_indicator', {}),
      comp('d_pir', 'led_indicator', {}),
      comp('d_ldr', 'led_indicator', {}),
      comp('d_th', 'led_indicator', {}),
      comp('d_hal', 'led_indicator', {}),
    ];

    const sensors = [ir, us, pir, ldr, temp, hall];
    const conns: CircuitConnection[] = [];
    sensors.forEach((s, idx) => {
      const led = leds[idx];
      conns.push(wire(`w_vcc_${s.id}`, 'vcc', '+', s.id, '+'));
      conns.push(wire(`w_gnd_${s.id}`, s.id, '-', 'gnd', 'G'));
      conns.push(wire(`w_out_${s.id}`, s.id, 'OUT', led.id, 'A'));
      conns.push(wire(`w_led_${s.id}`, led.id, 'K', 'gnd', 'G'));
    });

    const comps = [vcc, gnd, ...sensors, ...leds];
    const snap1 = engine.step(comps, conns);
    for (let i = 0; i < sensors.length; i++) {
      const s = sensors[i];
      const led = leds[i];
      expect(snap1.componentStates[s.id].energized, `${s.type} should energize at 5V`).toBe(true);
      expect(snap1.componentStates[led.id].energized, `${s.type} should drive load`).toBe(true);
    }

    // Verify 3.3V operation for IR, LDR, Temp, Hall
    vcc.properties.voltage = 3.3;
    const snap3v3 = engine.step(comps, conns);
    expect(snap3v3.componentStates.ir1.energized).toBe(true);
    expect(snap3v3.componentStates.ldr1.energized).toBe(true);
    expect(snap3v3.componentStates.th1.energized).toBe(true);
    expect(snap3v3.componentStates.hal1.energized).toBe(true);

    // Move conditions past trip thresholds and confirm sensors release cleanly
    vcc.properties.voltage = 5;
    ir.properties.target_distance_mm = 120;
    us.properties.target_distance_mm = 900;
    pir.properties.motion_detected = false;
    ldr.properties.light_lux = 120;
    temp.properties.ambient_temp_c = 24;
    hall.properties.target_distance_mm = 40;

    const snap2 = engine.step(comps, conns);
    for (const s of sensors) {
      expect(snap2.componentStates[s.id].energized, `${s.type} should release when outside threshold`).toBe(false);
    }
  });

  it('supports Master mode in schema validation and complete domain symbol filtering', () => {
    const masterPayload = {
      name: 'Master Electropneumatic Bench',
      mode: 'master',
      components: [
        comp('air1', 'air_supply', { pressure: 6, running: true }),
        comp('vcc', 'dc_supply', { voltage: 24, running: true }),
        comp('ir1', 'ir_sensor', {}),
      ],
      connections: [],
    };
    const parsed = validateCircuitData(masterPayload);
    expect(parsed.valid).toBe(true);
    expect(parsed.data?.mode).toBe('master');

    // Electrical mode shows electrical, Proteus/industrial sensors, and digital/PLC/MCU parts (zero fluid parts)
    const elecSymbols = SYMBOL_LIST.filter((s) => matchesSymbolDomain(s, 'electrical'));
    expect(elecSymbols.some((s) => s.id === 'dc_supply')).toBe(true);
    expect(elecSymbols.some((s) => s.id === 'mcu_arduino')).toBe(true);
    expect(elecSymbols.some((s) => s.id === 'plc_8i8o')).toBe(true);
    expect(elecSymbols.some((s) => s.id === 'ultrasonic_sensor')).toBe(true);
    expect(elecSymbols.some((s) => s.id === 'air_supply')).toBe(false);
    expect(elecSymbols.some((s) => s.id === 'pressure_switch')).toBe(false);

    // Hydraulic mode shows strictly hydraulic components
    const hydSymbols = SYMBOL_LIST.filter((s) => matchesSymbolDomain(s, 'hydraulic'));
    expect(hydSymbols.some((s) => s.id === 'gear_pump')).toBe(true);
    expect(hydSymbols.some((s) => s.id === 'cylinder_double')).toBe(true);
    expect(hydSymbols.some((s) => s.id === 'dc_supply')).toBe(false);
    expect(hydSymbols.some((s) => s.id === 'air_supply')).toBe(false);

    // Pneumatic mode shows pneumatic actuators/sources plus shared fluid valves & gauges
    const pneuSymbols = SYMBOL_LIST.filter((s) => matchesSymbolDomain(s, 'pneumatic'));
    expect(pneuSymbols.some((s) => s.id === 'air_supply')).toBe(true);
    expect(pneuSymbols.some((s) => s.id === 'pneu_cylinder_double')).toBe(true);
    expect(pneuSymbols.some((s) => s.id === 'valve_5_2')).toBe(true);
    expect(pneuSymbols.some((s) => s.id === 'valve_4_2')).toBe(true);
    expect(pneuSymbols.some((s) => s.id === 'pressure_gauge')).toBe(true);
    expect(pneuSymbols.some((s) => s.id === 'gear_pump')).toBe(false);
    expect(pneuSymbols.some((s) => s.id === 'dc_supply')).toBe(false);

    // Master ('all') shows every symbol across all domains
    const masterSymbols = SYMBOL_LIST.filter((s) => matchesSymbolDomain(s, 'all'));
    expect(masterSymbols.length).toBe(SYMBOL_LIST.length);
  });

  it('computes Mathematical Operations (+, -, ×) between active scope channels including instantaneous AC power P = V*I', () => {
    expect(resolveScopeMathUnit('add', 'V', 'V')).toBe('V');
    expect(resolveScopeMathUnit('sub', 'V', 'V')).toBe('V');
    expect(resolveScopeMathUnit('mul', 'V', 'A')).toBe('W');
    expect(resolveScopeMathUnit('mul', 'bar', 'L/min')).toBe('bar·L/m');
    expect(resolveScopeMathUnit('mul', 'V', 'V')).toBe('V²');

    expect(computeMathSampleValue(12.5, 3.5, 'add')).toBeCloseTo(16.0, 6);
    expect(computeMathSampleValue(12.5, 3.5, 'sub')).toBeCloseTo(9.0, 6);
    expect(computeMathSampleValue(12.0, 4.0, 'mul')).toBeCloseTo(48.0, 6);
    expect(computeMathSampleValue(12.0, undefined, 'sub')).toBeUndefined();

    // 1. Differential voltage (CH1 - CH2) and sum (CH1 + CH2) across two channels
    const dt = 0.0025; // 400 Hz -> 400 samples = 1.0 s = 50 exact 50 Hz cycles
    const acFrames: ScopeSampleFrame[] = [];
    for (let i = 0; i < 400; i++) {
      const t = i * dt;
      // 24 Vrms 50 Hz across 12 Ohm -> Ipeak = 2*sqrt(2) A, Pavg = 48 W, Ppeak = 96 W, f_power = 100 Hz
      const v = 24 * Math.SQRT2 * Math.sin(2 * Math.PI * 50 * t);
      const current = v / 12;
      const vDrop = v * 0.75; // secondary node at 75% divider ratio
      acFrames.push({
        t,
        values: {
          'ac1::instantV': v,
          'ac1::currentA': current,
          'node2::voltage': vDrop,
        },
      });
    }

    const diffFrames = buildMathAugmentedFrames(acFrames, 'ac1::instantV', 'node2::voltage', 'sub');
    const diffStats = computeChannelStats(diffFrames, MATH_CHANNEL_KEY)!;
    // v - 0.75*v = 0.25*v -> Vpeak = 6*sqrt(2) -> Vpp = 12*sqrt(2) ≈ 16.97 V
    expect(diffStats.vpp).toBeCloseTo(12 * Math.SQRT2, 1);
    expect(diffStats.freqHz).toBeCloseTo(50, 1);

    const sumFrames = buildMathAugmentedFrames(acFrames, 'ac1::instantV', 'node2::voltage', 'add');
    const sumStats = computeChannelStats(sumFrames, MATH_CHANNEL_KEY)!;
    // v + 0.75*v = 1.75*v -> RMS = 1.75 * 24 = 42 V
    expect(sumStats.rms).toBeCloseTo(42, 1);

    // 2. Instantaneous power P(t) = V(t) * I(t)
    const pwrFrames = buildMathAugmentedFrames(acFrames, 'ac1::instantV', 'ac1::currentA', 'mul');
    const pwrStats = computeChannelStats(pwrFrames, MATH_CHANNEL_KEY)!;
    expect(pwrStats.min).toBeCloseTo(0, 1);
    expect(pwrStats.max).toBeCloseTo(96, 1);
    expect(pwrStats.avg).toBeCloseTo(48, 1); // True average real power Vrms * Irms = 48 W!
    expect(pwrStats.freqHz).toBeCloseTo(100, 1); // Instantaneous power oscillates at 2*f = 100 Hz

    // 3. Peak Hold, FFT, CSV export, and Stacked lane geometry all accept MATH_CHANNEL_KEY seamlessly
    const pk = updateChannelPeakHold(null, pwrFrames, MATH_CHANNEL_KEY)!;
    expect(pk.max).toBeCloseTo(96, 1);
    expect(pk.min).toBeCloseTo(0, 1);

    const fftPwr = computeScopeFft(pwrFrames, MATH_CHANNEL_KEY)!;
    expect(fftPwr.dcSigned).toBeCloseTo(48, 0);
    expect(fftPwr.fundamentalHz).toBeCloseTo(100, 0);

    const csv = buildScopeChannelCsv(pwrFrames.slice(0, 10), MATH_CHANNEL_KEY, 'MATH · CH1 × CH2', 'W');
    expect(csv).toContain('MATH · CH1 × CH2 (W)');

    // Stacked mode allocates 3 non-overlapping lanes for [CH1, CH2, MATH]
    const stackedWithMath = computeScopePlotLanes([0, 1, 4], 240, 'stacked');
    expect(stackedWithMath).toHaveLength(3);
    expect(stackedWithMath[2]).toMatchObject({ slotIdx: 4, laneIndex: 2, top: 160, height: 80 });
  });

  it('exposes live time-domain waveform & FFT scope channels for 100% of registered components in SYMBOL_LIST', () => {
    const allComps = SYMBOL_LIST.map((sym, idx) => comp(`c_${idx}_${sym.id}`, sym.id, {}));
    const channels = discoverScopeChannels(allComps, null);
    const compIdsWithChannels = new Set(channels.map((ch) => ch.compId));

    const missingComps = allComps.filter((c) => !compIdsWithChannels.has(c.id)).map((c) => c.type);
    expect(missingComps).toEqual([]);
  });
});

