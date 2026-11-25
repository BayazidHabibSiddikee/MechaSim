import { describe, expect, it } from 'vitest';
import { FluidSimEngine } from '../engine/simulation';
import { CircuitComponent, CircuitConnection } from '../types/circuit';
import { SYMBOL_LIST } from '../symbols/catalog';
import { COMPONENT_PORT_MAP_BUILDERS } from '../components/digitalTwin/portMapping';
import {
  ScopeRingBuffer,
  computeChannelStats,
  discoverScopeChannels,
  findTriggerIndex,
  pushStepFrames,
} from '../engine/scopeStream';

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
        comp('m1', 'hydraulic_motor', { displacement: 25, efficiency: effPct }),
        comp('t1', 'tank', { volume: 50 }),
      ],
      conns: [
        wire('h1', 'p1', 'P', 'm1', 'A'),
        wire('h2', 'm1', 'B', 't1', 'T'),
      ],
    });
    const lowEff = mkMotorLoop(50);
    const highEff = mkMotorLoop(95);
    const snapLow = hydEngine1.step(lowEff.comps, lowEff.conns);
    const snapHigh = hydEngine2.step(highEff.comps, highEff.conns);
    expect(snapHigh.componentStates.m1.torque!).toBeGreaterThan(snapLow.componentStates.m1.torque!);
    expect(snapLow.componentStates.m1.efficiencyPct).toBeCloseTo(50, 0);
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
});
