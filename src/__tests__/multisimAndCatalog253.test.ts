import { describe, expect, it } from 'vitest';
import { SYMBOL_LIST, SYMBOL_MAP, findPortOnComponent } from '../symbols/catalog';
import { FluidSimEngine } from '../engine/simulation';
import { CIRCUIT_PRESETS } from '../presets/circuits';
import { CircuitComponent, CircuitConnection } from '../types/circuit';

function makeComp(
  id: string,
  type: string,
  properties: Record<string, number | string | boolean> = {},
  x = 0,
  y = 0
): CircuitComponent {
  const def = SYMBOL_MAP[type];
  if (!def) throw new Error(`Unknown symbol type: ${type}`);
  const [width, height] = def.defaultSize ?? [80, 60];
  return {
    id,
    type,
    name: id,
    x,
    y,
    width,
    height,
    rotation: 0,
    properties: { ...def.defaults, ...properties },
  };
}

function wire(
  comps: CircuitComponent[],
  links: Array<[string, string, string, string]>
): CircuitConnection[] {
  const map = new Map(comps.map((c) => [c.id, c]));
  return links.map(([fromId, fromPort, toId, toPort], idx) => {
    const fc = map.get(fromId)!;
    const tc = map.get(toId)!;
    const fp = findPortOnComponent(fc, fromPort);
    const tp = findPortOnComponent(tc, toPort);
    if (!fp || !tp) {
      throw new Error(`Invalid port link ${fromId}:${fromPort} -> ${toId}:${toPort}`);
    }
    return {
      id: `w_${idx + 1}`,
      from_component: fromId,
      from_port: fp.label,
      to_component: toId,
      to_port: tp.label,
      points: [fp.pos, tp.pos],
    };
  });
}

describe('253-Tool Catalog & Multisim Replacement Suite', () => {
  it('contains unique components & instruments in SYMBOL_LIST', () => {
    const len = SYMBOL_LIST.length;
    expect(len).toBeGreaterThan(200);
    const ids = new Set(SYMBOL_LIST.map((s) => s.id));
    expect(ids.size).toBe(len);
  });

  it('solves Function Generator + Frequency Counter + Voltage/Current Probes via Ohm’s Law', () => {
    const comps = [
      makeComp('xfg', 'function_generator', {
        running: true,
        waveform: 'square',
        freq_hz: 10,
        amplitude_v: 5,
        offset_v: 5, // Square wave swings 0V..10V -> at t=0.02s (phase=0.2) it is +10V
      }),
      makeComp('ip', 'current_probe', { label: 'I1' }),
      makeComp('r1', 'resistor', { resistance: 100 }),
      makeComp('vp', 'voltage_probe', { label: 'V1' }),
      makeComp('xfc', 'frequency_counter'),
      makeComp('gnd', 'ground'),
    ];
    const conns = wire(comps, [
      ['xfg', '+', 'ip', 'IN'],
      ['ip', 'OUT', 'r1', '1'],
      ['r1', '2', 'gnd', 'G'],
      ['xfg', 'COM', 'gnd', 'G'],
      ['ip', 'OUT', 'vp', 'IN'],
      ['xfg', '+', 'xfc', 'IN'],
      ['xfc', 'GND', 'gnd', 'G'],
    ]);

    const engine = new FluidSimEngine();
    engine.setMode('electrical');
    const snap = engine.step(comps, conns);
    const vpState = snap.componentStates['vp'];
    const ipState = snap.componentStates['ip'];
    const xfcState = snap.componentStates['xfc'];

    expect(vpState.measuredValue).toBeCloseTo(10, 1);
    expect(ipState.measuredValue).toBeCloseTo(0.1, 2); // 10V / 100Ω = 0.1A
    expect(xfcState.measuredValue).toBeCloseTo(10, 1);
  });

  it('solves LM741 Op-Amp amplification, Bode Plotter dB gain, and 2-Ch Oscilloscope', () => {
    const comps = [
      makeComp('vin', 'dc_supply', { voltage: 2.0 }),
      makeComp('u1', 'opamp_741', { mode: 'amplifier', gain: 4, v_sat_margin: 1.2 }),
      makeComp('rload', 'resistor', { resistance: 1000 }),
      makeComp('xbp', 'bode_plotter'),
      makeComp('xsc', 'oscilloscope_2ch'),
      makeComp('gnd', 'ground'),
    ];
    const conns = wire(comps, [
      ['vin', '+', 'u1', 'IN+'],
      ['vin', '-', 'gnd', 'G'],
      ['u1', 'IN-', 'gnd', 'G'],
      ['u1', 'OUT', 'rload', '1'],
      ['rload', '2', 'gnd', 'G'],
      ['vin', '+', 'xbp', 'IN+'],
      ['xbp', 'IN-', 'gnd', 'G'],
      ['u1', 'OUT', 'xbp', 'OUT+'],
      ['xbp', 'OUT-', 'gnd', 'G'],
      ['vin', '+', 'xsc', 'CH1'],
      ['u1', 'OUT', 'xsc', 'CH2'],
      ['xsc', 'GND', 'gnd', 'G'],
    ]);

    const engine = new FluidSimEngine();
    engine.setMode('electrical');
    const snap = engine.step(comps, conns);
    const u1 = snap.componentStates['u1'];
    const xbp = snap.componentStates['xbp'];
    const xsc = snap.componentStates['xsc'];

    expect(u1.voltage).toBeCloseTo(8.0, 1); // 2V * 4 = 8V
    expect(xbp.measuredValue).toBeCloseTo(20 * Math.log10(4), 1); // ~12.04 dB
    expect(xsc.portVoltages?.CH1).toBeCloseTo(2.0, 1);
    expect(xsc.portVoltages?.CH2).toBeCloseTo(8.0, 1);
  });

  it('computes INA128 Instrumentation Amplifier gain G = 1 + 50kΩ / Rg', () => {
    const comps = [
      makeComp('v_in', 'dc_supply', { voltage: 0.5 }),
      makeComp('ina', 'inst_amp_ina128', { rg_ohm: 5000 }), // G = 1 + 50000/5000 = 11
      makeComp('vp', 'voltage_probe'),
      makeComp('gnd', 'ground'),
    ];
    const conns = wire(comps, [
      ['v_in', '+', 'ina', 'IN+'],
      ['v_in', '-', 'gnd', 'G'],
      ['ina', 'IN-', 'gnd', 'G'],
      ['ina', 'GND', 'gnd', 'G'],
      ['ina', 'REF', 'gnd', 'G'],
      ['ina', 'OUT', 'vp', 'IN'],
    ]);

    const engine = new FluidSimEngine();
    engine.setMode('electrical');
    const snap = engine.step(comps, conns);
    expect(snap.componentStates['vp'].measuredValue).toBeCloseTo(5.5, 1); // 0.5V * 11 = 5.5V
  });

  it('solves SPICE controlled sources VCVS (E) and VCCS (G)', () => {
    const comps = [
      makeComp('vc', 'dc_supply', { voltage: 3.0 }),
      makeComp('e1', 'vcvs_source', { gain: 3.0 }),
      makeComp('g1', 'vccs_source', { gm: 0.02 }),
      makeComp('r_out', 'resistor', { resistance: 100 }),
      makeComp('vp_e', 'voltage_probe'),
      makeComp('gnd', 'ground'),
    ];
    const conns = wire(comps, [
      ['vc', '+', 'e1', 'C+'],
      ['vc', '-', 'gnd', 'G'],
      ['e1', 'C-', 'gnd', 'G'],
      ['e1', 'O-', 'gnd', 'G'],
      ['e1', 'O+', 'vp_e', 'IN'],
      ['vc', '+', 'g1', 'C+'],
      ['g1', 'C-', 'gnd', 'G'],
      ['g1', 'O+', 'r_out', '1'],
      ['r_out', '2', 'gnd', 'G'],
      ['g1', 'O-', 'gnd', 'G'],
    ]);

    const engine = new FluidSimEngine();
    engine.setMode('electrical');
    const snap = engine.step(comps, conns);
    expect(snap.componentStates['vp_e'].measuredValue).toBeCloseTo(9.0, 1); // 3V * 3 = 9V
    expect(snap.componentStates['g1'].currentA).toBeCloseTo(0.06, 2); // 0.02 S * 3V = 0.06 A
  });

  it('completes full Mixed-Signal loop: Word Gen (0xA) -> R-2R DAC -> Flash ADC -> Logic Analyzer', () => {
    const comps = [
      makeComp('xwg', 'word_generator', {
        running: true,
        mode: 'static',
        pattern_hex: 'A',
        voltage: 5,
      }),
      makeComp('dac', 'dac_4bit', { vref_v: 5.0 }),
      makeComp('vp', 'voltage_probe'),
      makeComp('adc', 'adc_8bit', { vref_v: 5.0 }),
      makeComp('xla', 'logic_analyzer', { threshold_v: 2.0 }),
      makeComp('gnd', 'ground'),
    ];
    const conns = wire(comps, [
      ['xwg', 'D0', 'dac', 'D0'],
      ['xwg', 'D1', 'dac', 'D1'],
      ['xwg', 'D2', 'dac', 'D2'],
      ['xwg', 'D3', 'dac', 'D3'],
      ['dac', 'VOUT', 'vp', 'IN'],
      ['dac', 'VOUT', 'adc', 'VIN'],
      ['adc', 'D0', 'xla', 'D0'],
      ['adc', 'D1', 'xla', 'D1'],
      ['adc', 'D2', 'xla', 'D2'],
      ['adc', 'D3', 'xla', 'D3'],
      ['xwg', 'GND', 'gnd', 'G'],
      ['dac', 'GND', 'gnd', 'G'],
      ['adc', 'GND', 'gnd', 'G'],
      ['xla', 'GND', 'gnd', 'G'],
    ]);

    const engine = new FluidSimEngine();
    engine.setMode('electrical');
    const snap = engine.step(comps, conns);
    expect(snap.componentStates['vp'].measuredValue).toBeCloseTo((10 / 15) * 5, 2);
    expect(snap.componentStates['adc'].count).toBe(10);
    expect(snap.componentStates['xla'].count).toBe(10);
  });

  it('triggers and latches SCR Thyristor after gate pulse is removed', () => {
    const comps = [
      makeComp('v_anode', 'dc_supply', { voltage: 12 }),
      makeComp('gate_sw', 'logic_state', { actuated: true, voltage: 5 }),
      makeComp('scr', 'scr_thyristor', { v_gt: 0.8, v_on: 1.0 }),
      makeComp('rload', 'resistor', { resistance: 100 }),
      makeComp('gnd', 'ground'),
    ];
    const conns = wire(comps, [
      ['v_anode', '+', 'scr', 'A'],
      ['scr', 'K', 'rload', '1'],
      ['rload', '2', 'gnd', 'G'],
      ['v_anode', '-', 'gnd', 'G'],
      ['gate_sw', 'OUT', 'scr', 'G'],
    ]);

    const engine = new FluidSimEngine();
    engine.setMode('electrical');
    const s1 = engine.step(comps, conns);
    expect(s1.componentStates['scr'].energized).toBe(true);

    // Remove gate pulse — SCR must remain latched while anode current flows
    comps[1] = { ...comps[1], properties: { ...comps[1].properties, actuated: false } };
    const s2 = engine.step(comps, conns);
    expect(s2.componentStates['scr'].energized).toBe(true);
  });

  it('solves DPDT switch, Full Adder (2+3+1=6), 1:4 Demux, and 4-Bit Shift Register', () => {
    const comps = [
      // Full Adder: A=2 (A1=1,A0=0), B=3 (B1=1,B0=1), CIN=1 -> Sum=6 (S0=0, S1=1, COUT=1)
      makeComp('hi', 'logic_state', { actuated: true, voltage: 5 }),
      makeComp('lo', 'logic_state', { actuated: false, voltage: 5 }),
      makeComp('add', 'adder_4bit', { voltage: 5 }),
      // 1:4 Demux: IN=1, S0=0, S1=1 -> index 2 (Y2=HIGH)
      makeComp('dmx', 'demux_1_4', { voltage: 5 }),
      // 4-Bit Shift Register
      makeComp('clk', 'logic_state', { actuated: false, voltage: 5 }),
      makeComp('sreg', 'shift_reg_4bit', { voltage: 5 }),
      // DPDT switch
      makeComp('dpdt', 'dpdt_switch', { actuated: true }),
      makeComp('vp_no1', 'voltage_probe'),
      makeComp('gnd', 'ground'),
    ];
    const conns = wire(comps, [
      ['lo', 'OUT', 'add', 'A0'],
      ['hi', 'OUT', 'add', 'A1'],
      ['hi', 'OUT', 'add', 'B0'],
      ['hi', 'OUT', 'add', 'B1'],
      ['hi', 'OUT', 'add', 'CIN'],
      ['hi', 'OUT', 'dmx', 'IN'],
      ['lo', 'OUT', 'dmx', 'S0'],
      ['hi', 'OUT', 'dmx', 'S1'],
      ['hi', 'OUT', 'sreg', 'DIN'],
      ['clk', 'OUT', 'sreg', 'CLK'],
      ['lo', 'OUT', 'sreg', 'RST'],
      ['hi', 'OUT', 'dpdt', 'C1'],
      ['dpdt', 'NO1', 'vp_no1', 'IN'],
    ]);

    const engine = new FluidSimEngine();
    engine.setMode('electrical');
    const s1 = engine.step(comps, conns);
    expect(s1.componentStates['add'].count).toBe(6);
    expect(s1.componentStates['dmx'].portVoltages?.Y2).toBeGreaterThan(3);
    expect(s1.componentStates['dmx'].portVoltages?.Y0).toBeLessThan(1);
    expect(s1.componentStates['vp_no1'].measuredValue).toBeGreaterThan(3);

    // Rising edge on Shift Register CLK shifts DIN=1 into Q0
    comps[4] = { ...comps[4], properties: { ...comps[4].properties, actuated: true } };
    const s2 = engine.step(comps, conns);
    expect(s2.componentStates['sreg'].count).toBe(1);
  });

  it('includes working Multisim starter presets in CIRCUIT_PRESETS', () => {
    const opampPreset = CIRCUIT_PRESETS.find((p) => p.id === 'multisim_opamp_scope');
    const dacPreset = CIRCUIT_PRESETS.find((p) => p.id === 'multisim_mixed_signal_dac');
    expect(opampPreset).toBeDefined();
    expect(dacPreset).toBeDefined();

    const engine = new FluidSimEngine();
    engine.setMode(opampPreset!.mode);
    const snap1 = engine.step(
      opampPreset!.data.components,
      opampPreset!.data.connections
    );
    expect(Number.isFinite(snap1.componentStates['ms_xbp'].measuredValue ?? NaN)).toBe(true);

    engine.reset();
    engine.setMode(dacPreset!.mode);
    const snap2 = engine.step(
      dacPreset!.data.components,
      dacPreset!.data.connections
    );
    expect(snap2.componentStates['ms_xla'].count).toBe(snap2.componentStates['ms_xwg'].count);
  });
});
