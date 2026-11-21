import { describe, expect, it } from 'vitest';
import { FluidSimEngine } from '../engine/simulation';
import { CIRCUIT_PRESETS } from '../presets/circuits';
import { CircuitComponent, CircuitConnection } from '../types/circuit';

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
    height: 60,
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

describe('Phase 2 Cross-Domain Coupling, Relay Ladder Logic, Accumulators & Cavitation', () => {
  it('couples Relay K1 -> K1 NO -> Solenoid Y1 -> 4/2 Valve -> Cylinder in Preset #5', () => {
    const preset = CIRCUIT_PRESETS.find((p) => p.id === 'electro_hydraulic_solenoid');
    expect(preset).toBeDefined();

    const components = preset!.data.components.map((c) => ({
      ...c,
      properties: { ...c.properties },
    }));
    const connections = preset!.data.connections;
    const engine = new FluidSimEngine();
    engine.setMode('hydraulic');

    // Initially switch S1 is OFF -> Relay K1 off -> Solenoid Y1 off -> Valve neutral -> Cylinder stays retracted
    // Run 90 steps (1.8s) so the 30 L/min pump compresses the 1.0 L N₂ accumulator bladder past 100 bar
    let snap = engine.step(components, connections);
    for (let i = 0; i < 90; i++) snap = engine.step(components, connections);

    expect(snap.componentStates.eh_k1.energized).toBe(false);
    expect(snap.componentStates.eh_k1_no.actuated).toBe(false);
    expect(snap.componentStates.eh_y1.energized).toBe(false);
    expect(snap.componentStates.eh_val.valvePos).toBe(0);
    expect(snap.componentStates.eh_cyl.position ?? 0).toBeLessThan(0.05);
    // Accumulator should charge above its 60 bar pre-charge up toward relief limit (120 bar)
    expect(snap.componentStates.eh_acc.pressureA ?? 0).toBeGreaterThan(100);
    expect(snap.componentStates.eh_acc.tankVolumeL ?? 0).toBeGreaterThan(0.3);
    // Healthy pump with connected full tank should NOT report cavitation
    expect(snap.componentStates.eh_pump.cavitation).toBe(false);

    // Close Switch S1 -> Relay K1 energizes -> K1 NO closes -> Solenoid Y1 energizes -> Valve shifts -> Cylinder extends
    const sw = components.find((c) => c.id === 'eh_sw')!;
    sw.properties.actuated = true;
    for (let i = 0; i < 80; i++) snap = engine.step(components, connections);

    expect(snap.componentStates.eh_k1.energized).toBe(true);
    expect(snap.componentStates.eh_k1_no.actuated).toBe(true);
    expect(snap.componentStates.eh_y1.energized).toBe(true);
    expect(snap.componentStates.eh_val.valvePos).toBe(1);
    expect(snap.componentStates.eh_cyl.position ?? 0).toBeGreaterThan(0.8);

    // Open Switch S1 -> Solenoid Y1 de-energizes -> Valve spring-returns -> Cylinder retracts
    sw.properties.actuated = false;
    for (let i = 0; i < 80; i++) snap = engine.step(components, connections);

    expect(snap.componentStates.eh_y1.energized).toBe(false);
    expect(snap.componentStates.eh_val.valvePos).toBe(0);
    expect(snap.componentStates.eh_cyl.position ?? 1).toBeLessThan(0.1);
  });

  it('drives a 4/3 dual-solenoid valve with independent Y1 (extend) and Y2 (retract) coils', () => {
    const dc = comp('dc', 'dc_supply', { voltage: 24, running: true });
    const swA = comp('swA', 'switch_toggle', { actuated: false });
    const swB = comp('swB', 'switch_toggle', { actuated: false });
    const y1 = comp('y1', 'solenoid', { tag: 'Y1', resistance: 24 });
    const y2 = comp('y2', 'solenoid', { tag: 'Y2', resistance: 24 });
    const gnd = comp('gnd', 'ground');
    const val = comp('val', 'valve_4_3', {
      actuated: false,
      valve_pos: 0,
      center_type: 'closed',
      solenoid_a: 'Y1',
      solenoid_b: 'Y2',
    });

    const comps = [dc, swA, swB, y1, y2, gnd, val];
    const conns = [
      wire('w1', 'dc', '+', 'swA', '1'),
      wire('w2', 'swA', '2', 'y1', 'A'),
      wire('w3', 'y1', 'K', 'gnd', 'G'),
      wire('w4', 'dc', '+', 'swB', '1'),
      wire('w5', 'swB', '2', 'y2', 'A'),
      wire('w6', 'y2', 'K', 'gnd', 'G'),
      wire('w7', 'dc', '-', 'gnd', 'G'),
    ];

    const engine = new FluidSimEngine();

    // Both off -> center (0)
    let snap = engine.step(comps, conns);
    expect(snap.componentStates.val.valvePos).toBe(0);

    // Y1 on -> extend (+1)
    swA.properties.actuated = true;
    snap = engine.step(comps, conns);
    expect(snap.componentStates.val.valvePos).toBe(1);

    // Both on -> balanced center (0)
    swB.properties.actuated = true;
    snap = engine.step(comps, conns);
    expect(snap.componentStates.val.valvePos).toBe(0);

    // Y2 alone -> retract (-1)
    swA.properties.actuated = false;
    snap = engine.step(comps, conns);
    expect(snap.componentStates.val.valvePos).toBe(-1);
  });

  it('supports industrial relay seal-in latching and complementary NO/NC contacts', () => {
    const dc = comp('dc', 'dc_supply', { voltage: 24, running: true });
    const stopNc = comp('stop', 'switch_push_nc', { actuated: false });
    const startNo = comp('start', 'switch_push', { actuated: false });
    const k1Seal = comp('k1_seal', 'relay_contact_no', { tag: 'K1' });
    const k1Nc = comp('k1_nc', 'relay_contact_nc', { tag: 'K1' });
    const k1Coil = comp('k1', 'relay', { tag: 'K1', resistance: 120 });
    const lampStop = comp('lamp_stop', 'lamp', { resistance: 48 });
    const gnd = comp('gnd', 'ground');

    const comps = [dc, stopNc, startNo, k1Seal, k1Nc, k1Coil, lampStop, gnd];
    const conns = [
      // Stop NC feeds parallel branch of Start PB + K1 NO seal-in -> K1 coil -> GND
      wire('w1', 'dc', '+', 'stop', '1'),
      wire('w2', 'stop', '2', 'start', '1'),
      wire('w3', 'stop', '2', 'k1_seal', '1'),
      wire('w4', 'start', '2', 'k1', 'A1'),
      wire('w5', 'k1_seal', '2', 'k1', 'A1'),
      wire('w6', 'k1', 'A2', 'gnd', 'G'),
      // Complementary NC contact drives "Stopped" indicator lamp
      wire('w7', 'dc', '+', 'k1_nc', '1'),
      wire('w8', 'k1_nc', '2', 'lamp_stop', 'A'),
      wire('w9', 'lamp_stop', 'K', 'gnd', 'G'),
      wire('w10', 'dc', '-', 'gnd', 'G'),
    ];

    const engine = new FluidSimEngine();

    // 1. Idle: K1 off, K1 NO open, K1 NC closed -> Stop Lamp ON
    let snap = engine.step(comps, conns);
    expect(snap.componentStates.k1.energized).toBe(false);
    expect(snap.componentStates.k1_seal.actuated).toBe(false);
    expect(snap.componentStates.k1_nc.actuated).toBe(true);
    expect(snap.componentStates.lamp_stop.energized).toBe(true);

    // 2. Press momentary Start PB -> K1 energizes, K1 NO closes, K1 NC opens -> Stop Lamp OFF
    startNo.properties.actuated = true;
    snap = engine.step(comps, conns);
    expect(snap.componentStates.k1.energized).toBe(true);
    expect(snap.componentStates.k1_seal.actuated).toBe(true);
    expect(snap.componentStates.k1_nc.actuated).toBe(false);
    expect(snap.componentStates.lamp_stop.energized).toBe(false);

    // 3. Release Start PB -> K1 MUST STAY LATCHED via K1 NO seal-in contact!
    startNo.properties.actuated = false;
    snap = engine.step(comps, conns);
    snap = engine.step(comps, conns);
    expect(snap.componentStates.k1.energized).toBe(true);
    expect(snap.componentStates.k1_seal.actuated).toBe(true);
    expect(snap.componentStates.lamp_stop.energized).toBe(false);

    // 4. Press Stop NC PB -> breaks latch -> K1 drops out, Stop Lamp turns back ON
    stopNc.properties.actuated = true;
    snap = engine.step(comps, conns);
    expect(snap.componentStates.k1.energized).toBe(false);
    expect(snap.componentStates.k1_seal.actuated).toBe(false);
    expect(snap.componentStates.k1_nc.actuated).toBe(true);
    expect(snap.componentStates.lamp_stop.energized).toBe(true);

    // 5. Release Stop NC PB -> K1 stays OFF
    stopNc.properties.actuated = false;
    snap = engine.step(comps, conns);
    expect(snap.componentStates.k1.energized).toBe(false);
  });

  it('detects suction cavitation when pump intake is blocked by a closed suction valve', () => {
    const pump = comp('p1', 'gear_pump', { running: true, pressure_max: 150, flow_rate: 30 });
    const suctionValve = comp('v_suc', 'valve_2_2', { actuated: false, valve_pos: 0 });
    const tank = comp('t1', 'tank', { volume: 50 });
    const relief = comp('rv', 'relief_valve', { set_pressure: 100, flow_max: 50 });

    const comps = [pump, suctionValve, tank, relief];
    const conns = [
      wire('w1', 't1', 'T', 'v_suc', 'P'),
      wire('w2', 'v_suc', 'A', 'p1', 'T'),
      wire('w3', 'p1', 'P', 'rv', 'P'),
      wire('w4', 'rv', 'T', 't1', 'T'),
    ];

    const engine = new FluidSimEngine();
    engine.setMode('hydraulic');

    // Suction valve CLOSED -> pump pulls vacuum on blocked intake line -> cavitation = true
    let snap = engine.step(comps, conns);
    for (let i = 0; i < 10; i++) snap = engine.step(comps, conns);
    expect(snap.componentStates.p1.cavitation).toBe(true);

    // Open suction valve -> intake connects to atmospheric tank -> cavitation clears
    suctionValve.properties.actuated = true;
    suctionValve.properties.valve_pos = 1;
    for (let i = 0; i < 10; i++) snap = engine.step(comps, conns);
    expect(snap.componentStates.p1.cavitation).toBe(false);
  });
});
