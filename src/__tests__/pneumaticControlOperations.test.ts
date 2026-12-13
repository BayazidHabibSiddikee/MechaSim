import { describe, expect, it } from 'vitest';
import { CIRCUIT_PRESETS, PNEUMATIC_CONTROL_PRESET_IDS } from '../presets/circuits';
import { FluidSimEngine } from '../engine/simulation';
import { validateCircuit } from '../engine/validator';
import { validateCircuitData } from '../core/validation/circuitSchema';
import { CircuitComponent } from '../types/circuit';
import {
  createDefaultFluidSimProject,
  openPresetsInProject,
  syncStarterPresetsIntoProject,
} from '../core/filesystem/projectStore';

function clonePreset(id: string) {
  const preset = CIRCUIT_PRESETS.find((p) => p.id === id);
  expect(preset, `Preset ${id} should exist`).toBeDefined();
  return {
    preset: preset!,
    components: preset!.data.components.map((c) => ({
      ...c,
      properties: { ...c.properties },
    })) as CircuitComponent[],
    connections: preset!.data.connections.map((conn) => ({
      ...conn,
      points: conn.points.map((pt) => ({ ...pt })),
    })),
  };
}

describe('Design and Investigation of Different Control Operations of Pneumatic Systems', () => {
  const PNEUMATIC_LAB_IDS = [...PNEUMATIC_CONTROL_PRESET_IDS];

  it('passes schema and electrical/pneumatic circuit validation with zero errors for all 8 pneumatic control presets', () => {
    for (const id of PNEUMATIC_LAB_IDS) {
      const { preset } = clonePreset(id);
      const schemaRes = validateCircuitData(preset.data);
      expect(schemaRes.valid, `${id} schema failed: ${schemaRes.errors.join(', ')}`).toBe(true);
      expect(preset.data.connections.length).toBeGreaterThanOrEqual(8);

      const errs = validateCircuit(
        preset.data.components,
        preset.data.connections,
        preset.mode
      ).filter((r) => r.level === 'error');
      expect(errs, `${id} validation errors`).toEqual([]);
    }
  });

  it('Control 1: Direct Double-Acting (5/2 Valve) swaps chamber pressures and extends/retracts cleanly', () => {
    const { components, connections } = clonePreset('pneu_direct_double_acting');
    const engine = new FluidSimEngine();
    const v52 = components.find((c) => c.id === 'p1_v52')!;

    let snap = engine.step(components, connections);
    for (let i = 0; i < 12; i++) snap = engine.step(components, connections);
    expect(snap.componentStates.p1_cyl.position ?? 0).toBeLessThan(0.05);
    expect(snap.componentStates.p1_gB.reading ?? 0).toBeGreaterThan(4.5);

    // Actuate 5/2 valve -> Chamber A pressurizes, cylinder extends
    v52.properties.actuated = true;
    v52.properties.valve_pos = 1;
    for (let i = 0; i < 40; i++) snap = engine.step(components, connections);
    expect(snap.componentStates.p1_gA.reading ?? 0).toBeGreaterThan(4.5);
    expect(snap.componentStates.p1_cyl.position ?? 0).toBeGreaterThan(0.85);
  });

  it('Control 2: OR Logic (Shuttle Valve) extends cylinder when EITHER S1 OR S2 is pressed', () => {
    const { components, connections } = clonePreset('pneu_logic_or_shuttle');
    const engine = new FluidSimEngine();
    const s1 = components.find((c) => c.id === 'p2_s1')!;
    const s2 = components.find((c) => c.id === 'p2_s2')!;

    let snap = engine.step(components, connections);
    for (let i = 0; i < 10; i++) snap = engine.step(components, connections);
    expect(snap.componentStates.p2_cyl.position ?? 0).toBeLessThan(0.05);

    // Press ONLY S1 -> extends
    s1.properties.actuated = true;
    s1.properties.valve_pos = 1;
    for (let i = 0; i < 35; i++) snap = engine.step(components, connections);
    expect(snap.componentStates.p2_gauge.reading ?? 0).toBeGreaterThan(4.0);
    expect(snap.componentStates.p2_cyl.position ?? 0).toBeGreaterThan(0.75);

    // Release S1 -> spring returns cylinder
    s1.properties.actuated = false;
    s1.properties.valve_pos = 0;
    for (let i = 0; i < 60; i++) snap = engine.step(components, connections);
    expect(snap.componentStates.p2_cyl.position ?? 0).toBeLessThan(0.15);

    // Press ONLY S2 -> ALSO extends
    s2.properties.actuated = true;
    s2.properties.valve_pos = 1;
    for (let i = 0; i < 35; i++) snap = engine.step(components, connections);
    expect(snap.componentStates.p2_gauge.reading ?? 0).toBeGreaterThan(4.0);
    expect(snap.componentStates.p2_cyl.position ?? 0).toBeGreaterThan(0.75);
  });

  it('Control 3: AND Logic (Two-Hand Safety) blocks single pushbutton and extends ONLY when S1 AND S2 are pressed together', () => {
    const { components, connections } = clonePreset('pneu_logic_and_two_pressure');
    const engine = new FluidSimEngine();
    const s1 = components.find((c) => c.id === 'p3_s1')!;
    const s2 = components.find((c) => c.id === 'p3_s2')!;

    // Press ONLY S1 -> output C remains ~0 bar, cylinder stays retracted
    s1.properties.actuated = true;
    s1.properties.valve_pos = 1;
    let snap = engine.step(components, connections);
    for (let i = 0; i < 20; i++) snap = engine.step(components, connections);
    expect(snap.componentStates.p3_gauge.reading ?? 0).toBeLessThan(0.2);
    expect(snap.componentStates.p3_cyl.position ?? 0).toBeLessThan(0.05);

    // Release S1, press ONLY S2 -> still stays retracted
    s1.properties.actuated = false;
    s1.properties.valve_pos = 0;
    s2.properties.actuated = true;
    s2.properties.valve_pos = 1;
    for (let i = 0; i < 20; i++) snap = engine.step(components, connections);
    expect(snap.componentStates.p3_gauge.reading ?? 0).toBeLessThan(0.2);
    expect(snap.componentStates.p3_cyl.position ?? 0).toBeLessThan(0.05);

    // Press BOTH S1 AND S2 -> Two-Pressure valve outputs supply pressure and extends cylinder
    s1.properties.actuated = true;
    s1.properties.valve_pos = 1;
    for (let i = 0; i < 35; i++) snap = engine.step(components, connections);
    expect(snap.componentStates.p3_gauge.reading ?? 0).toBeGreaterThan(4.0);
    expect(snap.componentStates.p3_cyl.position ?? 0).toBeGreaterThan(0.75);
  });

  it('Control 4: Speed Control & Quick Exhaust throttles extension smoothly and rapidly dumps on retraction', () => {
    const { components, connections } = clonePreset('pneu_speed_quick_exhaust');
    const engine = new FluidSimEngine();
    const v52 = components.find((c) => c.id === 'p4_v52')!;

    // Extend cylinder via Quick Exhaust P->A (sealing R) against 35% Meter-Out Flow Control
    v52.properties.actuated = true;
    v52.properties.valve_pos = 1;
    let snap = engine.step(components, connections);
    let extendSteps = 1;
    while (extendSteps < 140 && (snap.componentStates.p4_cyl.position ?? 0) < 0.9) {
      snap = engine.step(components, connections);
      extendSteps++;
    }
    expect(snap.componentStates.p4_gA.reading ?? 0).toBeGreaterThan(4.0);
    expect(snap.componentStates.p4_cyl.position ?? 0).toBeGreaterThanOrEqual(0.9);

    // Release 5/2 valve -> Quick Exhaust flips A->R to rapidly dump Chamber A and retract faster than extension
    v52.properties.actuated = false;
    v52.properties.valve_pos = 0;
    let retractSteps = 0;
    while (retractSteps < 140 && (snap.componentStates.p4_cyl.position ?? 1) > 0.1) {
      snap = engine.step(components, connections);
      retractSteps++;
    }
    expect(snap.componentStates.p4_cyl.position ?? 1).toBeLessThanOrEqual(0.1);
    expect(retractSteps).toBeLessThan(extendSteps);
    for (let i = 0; i < 6; i++) snap = engine.step(components, connections);
    expect(snap.componentStates.p4_gA.reading ?? 0).toBeLessThan(0.3);
  });

  it('Control 5: Time-Delay Operation (3/2 NC) waits 2.0 s after pilot actuation before extending cylinder', () => {
    const { components, connections } = clonePreset('pneu_time_delay_dwell');
    const engine = new FluidSimEngine();
    const startValve = components.find((c) => c.id === 'p5_start')!;

    startValve.properties.actuated = true;
    startValve.properties.valve_pos = 1;

    // Step for 1.0 s (50 steps @ dt = 0.02 s) -> pilot pressurized, timer counting, cylinder still retracted
    let snap = engine.step(components, connections);
    for (let i = 0; i < 49; i++) snap = engine.step(components, connections);
    expect(snap.componentStates.p5_gPilot.reading ?? 0).toBeGreaterThan(4.0);
    expect(snap.componentStates.p5_tdv.valveTimerActive).toBe(true);
    expect(snap.componentStates.p5_cyl.position ?? 0).toBeLessThan(0.05);

    // Continue past 2.0 s delay (+1.8 s = 90 more steps) -> timer shifts P->A and extends cylinder
    for (let i = 0; i < 90; i++) snap = engine.step(components, connections);
    expect(snap.componentStates.p5_tdv.valvePos).toBe(1);
    expect(snap.componentStates.p5_gOut.reading ?? 0).toBeGreaterThan(4.0);
    expect(snap.componentStates.p5_cyl.position ?? 0).toBeGreaterThan(0.75);
  });

  it('Control 6: Indirect Memory & Auto-Return latches 5/2 bistable on momentary S1 pulse and auto-retracts at reed a1', () => {
    const { components, connections } = clonePreset('pneu_indirect_auto_return');
    const engine = new FluidSimEngine();
    const s1 = components.find((c) => c.id === 'p6_s1')!;

    // Momentary pulse on S1 (3 steps) -> energizes Y1, latches 5/2 bistable valve to position 1
    s1.properties.actuated = true;
    let snap = engine.step(components, connections);
    for (let i = 0; i < 2; i++) snap = engine.step(components, connections);
    expect(snap.componentStates.p6_y1.energized).toBe(true);
    expect(snap.componentStates.p6_v52.valvePos).toBe(1);

    // Release S1 -> 5/2 bistable memory holds extension until cylinder hits reed switch a1 (>= 0.91)
    s1.properties.actuated = false;
    let peakPos = 0;
    let sawAutoReturn = false;
    for (let i = 0; i < 120; i++) {
      snap = engine.step(components, connections);
      const pos = snap.componentStates.p6_cyl.position ?? 0;
      if (pos > peakPos) peakPos = pos;
      if (peakPos > 0.9 && snap.componentStates.p6_v52.valvePos === 0) {
        sawAutoReturn = true;
      }
    }

    expect(peakPos).toBeGreaterThan(0.91);
    expect(sawAutoReturn).toBe(true);
    expect(snap.componentStates.p6_cyl.position ?? 1).toBeLessThan(0.15);
  });

  it('opens one starter circuit by default while keeping all Pneumatic Control Operations available', () => {
    const fresh = createDefaultFluidSimProject();
    expect(fresh.activeTabId).toBe('ct_pneu_direct_double_acting');
    expect(fresh.openTabIds).toEqual(['ct_pneu_direct_double_acting']);
    for (const id of PNEUMATIC_CONTROL_PRESET_IDS) {
      expect(fresh.nodes[`ct_${id}`]?.kind).toBe('circuit');
    }

    // Simulate an older persisted project missing the 6 pneumatic control presets
    const legacyNodes = { ...fresh.nodes };
    for (const id of PNEUMATIC_CONTROL_PRESET_IDS) {
      delete legacyNodes[`ct_${id}`];
    }
    const legacyProject = {
      ...fresh,
      nodes: legacyNodes,
      openTabIds: ['ct_hydraulic_double_acting'],
      activeTabId: 'ct_hydraulic_double_acting',
    };

    const synced = syncStarterPresetsIntoProject(legacyProject);
    for (const id of PNEUMATIC_CONTROL_PRESET_IDS) {
      expect(synced.nodes[`ct_${id}`]?.kind).toBe('circuit');
    }

    const opened = openPresetsInProject(
      legacyProject,
      PNEUMATIC_CONTROL_PRESET_IDS,
      'pneu_direct_double_acting'
    );
    expect(opened.activeTabId).toBe('ct_pneu_direct_double_acting');
    expect(opened.openTabIds).toContain('ct_hydraulic_double_acting');
    for (const id of PNEUMATIC_CONTROL_PRESET_IDS) {
      expect(opened.openTabIds).toContain(`ct_${id}`);
    }
  });

  it('Control 7: Pulse Oscillator drives Preset Counter (3 -> 0) to trigger Batch Done indicator and 5/2 Air-Pilot cylinder, and Reset PB restores count', () => {
    const { components, connections } = clonePreset('pneu_counter_pulse_batch');
    const engine = new FluidSimEngine();
    engine.setMode('pneumatic');

    let snap = engine.step(components, connections);
    expect(snap.componentStates.p7_counter.count).toBe(3);

    // Run 3.0 seconds (150 steps at 0.02 s; pulse period = 0.8 s -> >= 3 rising edges)
    for (let i = 0; i < 150; i++) {
      snap = engine.step(components, connections);
    }

    expect(snap.componentStates.p7_man.reading ?? 0).toBeGreaterThan(5.0);
    expect(snap.componentStates.p7_counter.count).toBe(0);
    expect(snap.componentStates.p7_counter.valvePos).toBe(1);
    expect(snap.componentStates.p7_ind_done.open).toBe(true);
    expect(snap.componentStates.p7_v52.valvePos).toBe(1);
    expect(snap.componentStates.p7_cyl.position ?? 0).toBeGreaterThan(0.75);

    // Press Reset PB -> resets counter back to 3 and retracts cylinder
    const rst = components.find((c) => c.id === 'p7_rst')!;
    rst.properties.actuated = true;
    for (let i = 0; i < 60; i++) {
      snap = engine.step(components, connections);
    }
    expect(snap.componentStates.p7_counter.count).toBe(3);
    expect(snap.componentStates.p7_counter.valvePos).toBe(0);
    expect(snap.componentStates.p7_v52.valvePos).toBe(0);
    expect(snap.componentStates.p7_cyl.position ?? 1).toBeLessThan(0.15);
  });

  it('Control 8: Air Reservoir + 5 bar Regulator + 5/2 Air-Pilot + 3/2 Roller Cam auto-retracts cylinder and triggers 2.0s Off-Delay TOF Hold Lamp', () => {
    const { components, connections } = clonePreset('pneu_air_pilot_off_delay');
    const engine = new FluidSimEngine();
    engine.setMode('pneumatic');

    // Charge reservoir (0.5 L) and regulated manifold (0.8 s = 40 steps)
    let snap = engine.step(components, connections);
    for (let i = 0; i < 40; i++) snap = engine.step(components, connections);
    expect(snap.componentStates.p8_res.reading ?? 0).toBeGreaterThan(6.5);
    expect(snap.componentStates.p8_reg.reading ?? 0).toBeGreaterThan(4.2);
    expect(snap.componentStates.p8_reg.reading ?? 0).toBeLessThan(5.6);

    // Press Start PB momentarily (5 steps) to latch 5/2 Air-Pilot 14/Z
    const s1 = components.find((c) => c.id === 'p8_start')!;
    s1.properties.actuated = true;
    for (let i = 0; i < 5; i++) snap = engine.step(components, connections);
    expect(snap.componentStates.p8_v52.valvePos).toBe(1);

    // Release Start PB -> cylinder extends, trips 3/2 roller cam a1, auto-retracts, and TOF holds Hold Lamp ON
    s1.properties.actuated = false;
    let peakPos = 0;
    let sawTofHoldingWhileRetracting = false;
    for (let i = 0; i < 110; i++) {
      snap = engine.step(components, connections);
      const pos = snap.componentStates.p8_cyl.position ?? 0;
      if (pos > peakPos) peakPos = pos;
      if (
        peakPos > 0.9 &&
        pos < 0.5 &&
        snap.componentStates.p8_tof.valveTimerActive &&
        snap.componentStates.p8_ind_hold.open
      ) {
        sawTofHoldingWhileRetracting = true;
      }
    }

    expect(peakPos).toBeGreaterThan(0.92);
    expect(sawTofHoldingWhileRetracting).toBe(true);
    expect(snap.componentStates.p8_cyl.position ?? 1).toBeLessThan(0.15);

    // Wait past the 2.0 s Off-Delay hold -> TOF releases and Hold Lamp turns OFF
    for (let i = 0; i < 120; i++) snap = engine.step(components, connections);
    expect(snap.componentStates.p8_tof.valvePos).toBe(0);
    expect(snap.componentStates.p8_ind_hold.open).toBe(false);
  });

  it('Pneumatic Pressure Sequence Valve stays closed below threshold and opens P->A once pilot Z reaches set_pressure', () => {
    const comps: CircuitComponent[] = [
      { id: 'air', type: 'air_supply', name: 'Air', x: 0, y: 0, width: 60, height: 60, rotation: 0, properties: { pressure: 6, flow_max: 100 } },
      { id: 'reg', type: 'pneu_pressure_regulator', name: 'Reg', x: 100, y: 0, width: 88, height: 64, rotation: 0, properties: { set_pressure: 3.0, flow_max: 80 } },
      { id: 'silR', type: 'silencer', name: 'ExhR', x: 100, y: 80, width: 36, height: 36, rotation: 0, properties: {} },
      { id: 'seq', type: 'pneu_sequence_valve', name: 'Seq', x: 240, y: 0, width: 108, height: 64, rotation: 0, properties: { set_pressure: 4.5, hysteresis: 0.3 } },
      { id: 'silS', type: 'silencer', name: 'ExhS', x: 300, y: 80, width: 36, height: 36, rotation: 0, properties: {} },
      { id: 'ind', type: 'pneu_indicator', name: 'Ind', x: 380, y: 0, width: 56, height: 56, rotation: 0, properties: { trigger_bar: 1.5 } },
    ];
    const conns = [
      { id: 'c1', from_component: 'air', from_port: 'P', to_component: 'reg', to_port: 'P', points: [] },
      { id: 'c2', from_component: 'reg', from_port: 'T', to_component: 'silR', to_port: 'T', points: [] },
      { id: 'c3', from_component: 'reg', from_port: 'A', to_component: 'seq', to_port: 'Z', points: [] },
      { id: 'c4', from_component: 'air', from_port: 'P', to_component: 'seq', to_port: 'P', points: [] },
      { id: 'c5', from_component: 'seq', from_port: 'T', to_component: 'silS', to_port: 'T', points: [] },
      { id: 'c6', from_component: 'seq', from_port: 'A', to_component: 'ind', to_port: 'P', points: [] },
    ];

    const engine = new FluidSimEngine();
    engine.setMode('pneumatic');
    let snap = engine.step(comps, conns);
    for (let i = 0; i < 20; i++) snap = engine.step(comps, conns);
    // Pilot is 3.0 bar < 4.5 bar -> sequence valve stays closed
    expect(snap.componentStates.seq.valvePos).toBe(0);
    expect(snap.componentStates.ind.open).toBe(false);

    // Raise regulator to 5.0 bar >= 4.5 bar -> sequence valve opens P->A and illuminates indicator
    comps[1].properties.set_pressure = 5.0;
    for (let i = 0; i < 25; i++) snap = engine.step(comps, conns);
    expect(snap.componentStates.seq.valvePos).toBe(1);
    expect(snap.componentStates.ind.open).toBe(true);
  });

  it('Pneumatic Timer (pneu_timer) supports adjustable delay_s, On-Delay (TON) NC/NO, and Off-Delay (TOF) actuation states', () => {
    const buildPneuTimerCircuit = (timerProps: Record<string, string | number | boolean>) => {
      const comps: CircuitComponent[] = [
        { id: 'air', type: 'air_supply', name: 'Air', x: 0, y: 0, width: 60, height: 60, rotation: 0, properties: { pressure: 6, flow_max: 100 } },
        { id: 'pb', type: 'valve_3_2_unloaded', name: 'Start', x: 100, y: 0, width: 96, height: 56, rotation: 0, properties: { actuated: false, valve_pos: 0 } },
        { id: 'sil1', type: 'silencer', name: 'Exh1', x: 100, y: 80, width: 36, height: 36, rotation: 0, properties: {} },
        { id: 'tmr', type: 'pneu_timer', name: 'Pneu Timer', x: 240, y: 0, width: 108, height: 64, rotation: 0, properties: timerProps },
        { id: 'sil2', type: 'silencer', name: 'Exh2', x: 280, y: 80, width: 36, height: 36, rotation: 0, properties: {} },
        { id: 'ind', type: 'pneu_indicator', name: 'Out', x: 380, y: 0, width: 56, height: 56, rotation: 0, properties: { trigger_bar: 1.5 } },
      ];
      const conns = [
        { id: 'c1', from_component: 'air', from_port: 'P', to_component: 'pb', to_port: 'P', points: [] },
        { id: 'c2', from_component: 'pb', from_port: 'T', to_component: 'sil1', to_port: 'T', points: [] },
        { id: 'c3', from_component: 'pb', from_port: 'A', to_component: 'tmr', to_port: 'Z', points: [] },
        { id: 'c4', from_component: 'air', from_port: 'P', to_component: 'tmr', to_port: 'P', points: [] },
        { id: 'c5', from_component: 'tmr', from_port: 'T', to_component: 'sil2', to_port: 'T', points: [] },
        { id: 'c6', from_component: 'tmr', from_port: 'A', to_component: 'ind', to_port: 'P', points: [] },
      ];
      return { comps, conns };
    };

    // 1. On-Delay NC with adjustable delay_s = 1.0 s
    {
      const { comps, conns } = buildPneuTimerCircuit({ delay_s: 1.0, timer_mode: 'on_delay', normally_open: false, pilot_pressure: 1.5 });
      const engine = new FluidSimEngine();
      engine.setMode('pneumatic');

      comps[1].properties.actuated = true;
      comps[1].properties.valve_pos = 1;

      let snap = engine.step(comps, conns);
      for (let i = 0; i < 25; i++) snap = engine.step(comps, conns); // ~0.52 s < 1.0 s
      expect(snap.componentStates.tmr.valveTimerActive).toBe(true);
      expect(snap.componentStates.tmr.valvePos).toBe(0);
      expect(snap.componentStates.ind.open).toBe(false);

      for (let i = 0; i < 40; i++) snap = engine.step(comps, conns); // > 1.0 s
      expect(snap.componentStates.tmr.valvePos).toBe(1);
      expect(snap.componentStates.tmr.open).toBe(true);
      expect(snap.componentStates.ind.open).toBe(true);
    }

    // 2. On-Delay NO (starts OPEN P->A, closes after 0.8 s pilot Z)
    {
      const { comps, conns } = buildPneuTimerCircuit({ delay_s: 0.8, timer_mode: 'on_delay', normally_open: true, pilot_pressure: 1.5 });
      const engine = new FluidSimEngine();
      engine.setMode('pneumatic');

      let snap = engine.step(comps, conns);
      for (let i = 0; i < 8; i++) snap = engine.step(comps, conns);
      expect(snap.componentStates.tmr.valvePos).toBe(0);
      expect(snap.componentStates.tmr.open).toBe(true);
      expect(snap.componentStates.ind.open).toBe(true);

      comps[1].properties.actuated = true;
      comps[1].properties.valve_pos = 1;
      for (let i = 0; i < 55; i++) snap = engine.step(comps, conns);
      expect(snap.componentStates.tmr.valvePos).toBe(1);
      expect(snap.componentStates.tmr.open).toBe(false);
      expect(snap.componentStates.ind.open).toBe(false);
    }

    // 3. Off-Delay TOF NC (actuates immediately on Z, holds for 1.0 s after Z drops)
    {
      const { comps, conns } = buildPneuTimerCircuit({ delay_s: 1.0, timer_mode: 'off_delay', normally_open: false, pilot_pressure: 1.5 });
      const engine = new FluidSimEngine();
      engine.setMode('pneumatic');

      comps[1].properties.actuated = true;
      comps[1].properties.valve_pos = 1;
      let snap = engine.step(comps, conns);
      for (let i = 0; i < 8; i++) snap = engine.step(comps, conns);
      expect(snap.componentStates.tmr.valvePos).toBe(1);
      expect(snap.componentStates.ind.open).toBe(true);

      // Release pilot -> holds during 1.0 s countdown
      comps[1].properties.actuated = false;
      comps[1].properties.valve_pos = 0;
      for (let i = 0; i < 20; i++) snap = engine.step(comps, conns); // 0.4 s
      expect(snap.componentStates.tmr.valveTimerActive).toBe(true);
      expect(snap.componentStates.tmr.valvePos).toBe(1);
      expect(snap.componentStates.ind.open).toBe(true);

      // Wait past 1.0 s -> drops back to resting
      for (let i = 0; i < 50; i++) snap = engine.step(comps, conns);
      expect(snap.componentStates.tmr.valvePos).toBe(0);
      expect(snap.componentStates.ind.open).toBe(false);
    }
  });

  it('Hydraulic Timer & Counter Press preset validates cleanly and drives hyd_timer (TON 1.5s) and hyd_counter (3 pulses + Y reset)', () => {
    const { preset, components, connections } = clonePreset('hyd_timer_counter_press');
    const schemaRes = validateCircuitData(preset.data);
    expect(schemaRes.valid, `hyd_timer_counter_press schema failed: ${schemaRes.errors.join(', ')}`).toBe(true);

    const errs = validateCircuit(components, connections, preset.mode).filter((r) => r.level === 'error');
    expect(errs).toEqual([]);

    const engine = new FluidSimEngine();
    engine.setMode('hydraulic');
    const pulseV = components.find((c) => c.id === 'htc_pulse_v')!;
    const resetV = components.find((c) => c.id === 'htc_reset_v')!;

    let snap = engine.step(components, connections);
    for (let i = 0; i < 10; i++) snap = engine.step(components, connections);
    expect(snap.componentStates.htc_counter.count).toBe(3);
    expect(snap.componentStates.htc_timer.valvePos).toBe(0);

    // Pulse 1 & 2 (short 0.2 s pulses < 1.5 s timer delay) -> decrements counter 3 -> 2 -> 1 without tripping timer
    for (let pulse = 0; pulse < 2; pulse++) {
      pulseV.properties.actuated = true;
      pulseV.properties.valve_pos = 1;
      for (let i = 0; i < 10; i++) snap = engine.step(components, connections);
      pulseV.properties.actuated = false;
      pulseV.properties.valve_pos = 0;
      for (let i = 0; i < 10; i++) snap = engine.step(components, connections);
    }
    expect(snap.componentStates.htc_counter.count).toBe(1);
    expect(snap.componentStates.htc_counter.valvePos).toBe(0);
    expect(snap.componentStates.htc_timer.valvePos).toBe(0);

    // Pulse 3 held for 2.0 s -> counter immediately reaches 0 and shifts P->A, and after 1.5 s hyd_timer also shifts P->A
    pulseV.properties.actuated = true;
    pulseV.properties.valve_pos = 1;
    for (let i = 0; i < 25; i++) snap = engine.step(components, connections); // 0.5 s (cylinder extending under load)
    expect(snap.componentStates.htc_counter.count).toBe(0);
    expect(snap.componentStates.htc_counter.valvePos).toBe(1);
    expect(snap.componentStates.htc_gauge_c.reading ?? 0).toBeGreaterThan(10);
    expect(snap.componentStates.htc_cyl_c.position ?? 0).toBeGreaterThan(0.2);
    expect(snap.componentStates.htc_timer.valveTimerActive).toBe(true);
    expect(snap.componentStates.htc_timer.valvePos).toBe(0);

    for (let i = 0; i < 80; i++) snap = engine.step(components, connections); // +1.6 s -> total 2.1 s > 1.5 s
    expect(snap.componentStates.htc_timer.valvePos).toBe(1);
    expect(snap.componentStates.htc_gauge_c.reading ?? 0).toBeGreaterThan(30);
    expect(snap.componentStates.htc_gauge_t.reading ?? 0).toBeGreaterThan(10);
    expect(snap.componentStates.htc_cyl_t.position ?? 0).toBeGreaterThan(0.5);
    expect(snap.componentStates.htc_cyl_c.position ?? 0).toBeGreaterThan(0.85);

    // Release trigger and pulse Reset 3/2 (pilot Y) -> resets hydraulic counter back to 3 and drops timer
    pulseV.properties.actuated = false;
    pulseV.properties.valve_pos = 0;
    resetV.properties.actuated = true;
    resetV.properties.valve_pos = 1;
    for (let i = 0; i < 15; i++) snap = engine.step(components, connections);
    expect(snap.componentStates.htc_counter.count).toBe(3);
    expect(snap.componentStates.htc_counter.valvePos).toBe(0);
    expect(snap.componentStates.htc_timer.valvePos).toBe(0);
  });
});

