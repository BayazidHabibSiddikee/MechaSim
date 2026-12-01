import { describe, expect, it } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CIRCUIT_PRESETS } from '../presets/circuits';
import { validateCircuitData } from '../core/validation/circuitSchema';
import { SymbolGraphic } from '../symbols/renderer';
import { FluidSimEngine } from '../engine/simulation';
import {
  executePlcScanCycle,
  MTE3205_PLC_PROGRAM,
  PLC_16_INPUT_PORTS,
  PLC_16_OUTPUT_PORTS,
} from '../engine/plcEngine';
import { PLCEngine } from '../plc/PLCEngine';
import { PLC_TEMPLATES } from '../plc/editorUtils';
import { stepCylinderDynamics } from '../engine/mechanicalSolver';
import { getComponentPortMap3D } from '../components/digitalTwin/portMapping';
import { rebuildConnections } from '../hooks/useHistoryManager';
import { validateCircuit } from '../engine/validator';
import { CircuitComponent, ComponentSimState } from '../types/circuit';

function makeTestCylState(pos = 0, vel = 0): ComponentSimState {
  return {
    portPressures: {},
    pressureA: 0,
    pressureB: 0,
    position: pos,
    velocity: vel,
    speed: 0,
    torque: 0,
    valvePos: 0,
    energized: false,
    voltage: 0,
    currentA: 0,
    logicOut: false,
  };
}

describe('MTE 3205 6-Cylinder Carton Packaging Machine & PLC 16I/16O', () => {
  it('supports 16 DI / 16 DO byte.bit memory and executes MTE 3205 ladder template in PLCEngine', () => {
    const plc = new PLCEngine(16, 16);
    const tpl = PLC_TEMPLATES.find((t) => t.id === 'mte3205_carton_machine');
    expect(tpl).toBeDefined();
    plc.start();

    expect('I1.6' in plc.memory.I).toBe(true);
    expect('Q1.5' in plc.memory.Q).toBe(true);
    expect('M1.7' in plc.memory.M).toBe(true);

    // Home reed switches a0..f0 + NC Stop (I0.1) + NC E-Stop (I0.2) + Start (I0.0)
    const inputsV: Record<string, number> = {
      'I0.0': 24,
      'I0.1': 24,
      'I0.2': 24,
      'I0.3': 24, // a0
      'I0.5': 24, // b0
      'I0.7': 24, // c0
      'I1.1': 24, // d0
      'I1.3': 24, // e0
      'I1.5': 24, // f0
    };
    const out1 = plc.scan(tpl!.program, inputsV, 20);
    expect(out1['Q0.0']).toBe(24); // Step 1 A+ (Y1)
    expect(out1['Q1.5']).toBe(24); // Run lamp

    // Release Start (latched via M1.7) and trip a1 (I0.4) -> Step 2 B+ (Q0.2)
    const out2 = plc.scan(tpl!.program, { ...inputsV, 'I0.0': 0, 'I0.3': 0, 'I0.4': 24 }, 20);
    expect(out2['Q0.0']).toBe(0);
    expect(out2['Q0.2']).toBe(24); // B+ (Y3)
  });

  it('executes SET/RESET, CTU C1=12, TON T1=6s, and CTU_RESET in plcEngine 16I/16O scan cycle', () => {
    const homeV: Record<string, number> = {
      'I0.0': 24, // Start
      'I0.1': 24, // Stop NC closed
      'I0.2': 24, // E-Stop NC closed
      'I0.3': 24, // a0
      'I0.4': 0,  // a1
      'I0.5': 24, // b0
      'I0.6': 0,  // b1
      'I0.7': 24, // c0
      'I1.0': 0,  // c1
      'I1.1': 24, // d0
      'I1.2': 0,  // d1
      'I1.3': 24, // e0
      'I1.4': 0,  // e1
      'I1.5': 24, // f0
      'I1.6': 0,  // f1
    };
    const testProg = MTE3205_PLC_PROGRAM.replace(
      'CTU(C1, M1.3 AND I1.5, 12, T1.Q)',
      'CTU(C1, M1.3 AND I1.5, 2, T1.Q)'
    );

    const reedState = { ...homeV };
    let mem = executePlcScanCycle(
      testProg,
      reedState,
      undefined,
      0.02,
      true,
      true,
      PLC_16_INPUT_PORTS,
      PLC_16_OUTPUT_PORTS
    );
    expect(mem.outputs['Q0.0']).toBe(true); // A+

    const advanceStep = (patch: Record<string, number>) => {
      Object.assign(reedState, patch);
      mem = executePlcScanCycle(
        testProg,
        reedState,
        mem,
        0.02,
        true,
        true,
        PLC_16_INPUT_PORTS,
        PLC_16_OUTPUT_PORTS
      );
    };

    // Helper to run 1 complete 12-step sequence with realistic persistent reed states
    const runOneCycle = () => {
      advanceStep({ 'I0.3': 0, 'I0.4': 24 }); // a1 -> B+
      expect(mem.outputs['Q0.2']).toBe(true);
      advanceStep({ 'I0.5': 0, 'I0.6': 24 }); // b1 -> B-
      expect(mem.outputs['Q0.3']).toBe(true);
      advanceStep({ 'I0.5': 24, 'I0.6': 0 }); // b0 -> C+
      expect(mem.outputs['Q0.4']).toBe(true);
      advanceStep({ 'I0.7': 0, 'I1.0': 24 }); // c1 -> D+
      expect(mem.outputs['Q0.6']).toBe(true);
      advanceStep({ 'I1.1': 0, 'I1.2': 24 }); // d1 -> D-
      expect(mem.outputs['Q0.7']).toBe(true);
      advanceStep({ 'I1.1': 24, 'I1.2': 0 }); // d0 -> C-
      expect(mem.outputs['Q0.5']).toBe(true);
      advanceStep({ 'I0.7': 24, 'I1.0': 0 }); // c0 -> E+
      expect(mem.outputs['Q1.0']).toBe(true);
      advanceStep({ 'I1.3': 0, 'I1.4': 24 }); // e1 -> E-
      expect(mem.outputs['Q1.1']).toBe(true);
      advanceStep({ 'I1.3': 24, 'I1.4': 0 }); // e0 -> A-
      expect(mem.outputs['Q0.1']).toBe(true);
      advanceStep({ 'I0.3': 24, 'I0.4': 0 }); // a0 -> F+
      expect(mem.outputs['Q1.2']).toBe(true);
      advanceStep({ 'I1.5': 0, 'I1.6': 24 }); // f1 -> F-
      expect(mem.outputs['Q1.3']).toBe(true);
      advanceStep({ 'I1.5': 24, 'I1.6': 0 }); // f0 -> completes cycle
    };

    runOneCycle();
    expect(mem.counters['C1']?.acc).toBe(1);
    expect(mem.counters['C1']?.done).toBe(false);
    // Cycle 2 auto-launches immediately on next scan
    advanceStep({});
    expect(mem.outputs['Q0.0']).toBe(true);

    runOneCycle();
    expect(mem.counters['C1']?.acc).toBe(2);
    expect(mem.counters['C1']?.done).toBe(true);
    expect(mem.outputs['Q1.4']).toBe(true); // Pause lamp ON

    // Verify Step 1 is blocked during the 6.0 s pause
    for (let i = 0; i < 25; i++) {
      mem = executePlcScanCycle(
        testProg,
        reedState,
        mem,
        0.2,
        true,
        true,
        PLC_16_INPUT_PORTS,
        PLC_16_OUTPUT_PORTS
      );
    }
    expect(mem.timers['T1']?.acc).toBeGreaterThanOrEqual(4.9);
    expect(mem.outputs['Q0.0']).toBe(false);

    // Reach 6.0 s -> T1.Q triggers CTU_RESET C1 and launches next batch immediately
    for (let i = 0; i < 6; i++) {
      mem = executePlcScanCycle(
        testProg,
        reedState,
        mem,
        0.2,
        true,
        true,
        PLC_16_INPUT_PORTS,
        PLC_16_OUTPUT_PORTS
      );
    }
    expect(mem.counters['C1']?.acc).toBe(0);
    expect(mem.counters['C1']?.done).toBe(false);
    expect(mem.outputs['Q0.0']).toBe(true);
  });

  it('verifies ISO cylinder force sizing (6 bar, 85% efficiency) and C2 cushioning', () => {
    const cases = [
      { bore: 40, minForceN: 600 },
      { bore: 50, minForceN: 900 },
      { bore: 63, minForceN: 1200 },
      { bore: 80, minForceN: 2000 },
    ];
    for (const c of cases) {
      const comp: CircuitComponent = {
        id: `cyl_${c.bore}`,
        type: 'pneu_cylinder_double',
        name: `Cyl ${c.bore}`,
        x: 0,
        y: 0,
        width: 140,
        height: 60,
        rotation: 0,
        properties: { bore: c.bore, stroke: 120, rod_diameter: 16, mass: 2, friction: 0, efficiency: 85 },
      };
      const res = stepCylinderDynamics(comp, makeTestCylState(0.5, 0), 6.0, 0.0, 0.01, 'pneumatic');
      expect(res.forceNetN).toBeGreaterThanOrEqual(c.minForceN);
    }

    // End-of-stroke cushioning reduces velocity more aggressively near 90% stroke without hitting stop
    const baseCyl: CircuitComponent = {
      id: 'c2',
      type: 'pneu_cylinder_double',
      name: 'C2',
      x: 0,
      y: 0,
      width: 140,
      height: 60,
      rotation: 0,
      properties: { bore: 50, stroke: 150, rod_diameter: 20, mass: 2, friction: 15, efficiency: 85, cushioning: false },
    };
    const cushCyl: CircuitComponent = {
      ...baseCyl,
      properties: { ...baseCyl.properties, cushioning: true },
    };
    const rBase = stepCylinderDynamics(baseCyl, makeTestCylState(0.92, 0.4), 4.0, 2.0, 0.005, 'pneumatic');
    const rCush = stepCylinderDynamics(cushCyl, makeTestCylState(0.92, 0.4), 4.0, 2.0, 0.005, 'pneumatic');
    expect(rBase.velocity).toBeGreaterThan(0);
    expect(rCush.velocity).toBeLessThan(rBase.velocity);
  });

  it('validates the MTE 3205 preset schema and 3D plc_16i16o port mapping cleanly', () => {
    const preset = CIRCUIT_PRESETS.find((p) => p.id === 'mte3205_carton_packaging_machine');
    expect(preset).toBeDefined();
    expect(preset!.data.components.length).toBeGreaterThanOrEqual(55);
    expect(preset!.data.connections.length).toBeGreaterThanOrEqual(80);

    const validation = validateCircuitData(preset!.data);
    expect(validation.errors).toEqual([]);

    const plcComp = preset!.data.components.find((c) => c.type === 'plc_16i16o')!;
    expect(plcComp).toBeDefined();
    const portMap = getComponentPortMap3D(plcComp);
    expect(portMap.ports['I1.6']).toBeDefined();
    expect(portMap.ports['Q1.5']).toBeDefined();
    expect(portMap.ports['24V']).toBeDefined();
    expect(portMap.ports['0V']).toBeDefined();

    const valErrs = validateCircuit(
      preset!.data.components,
      preset!.data.connections,
      preset!.mode
    ).filter((i) => i.level === 'error');
    expect(valErrs).toEqual([]);

    const comps = preset!.data.components;
    const conns = preset!.data.connections;
    for (let i = 0; i < comps.length; i++) {
      for (let j = i + 1; j < comps.length; j++) {
        const a = comps[i];
        const b = comps[j];
        if (a.type === 'sticky_note' || b.type === 'sticky_note') continue;
        const overlap =
          a.x < b.x + b.width &&
          a.x + a.width > b.x &&
          a.y < b.y + b.height &&
          a.y + a.height > b.y;
        expect(overlap, `Components ${a.id} and ${b.id} overlap`).toBe(false);
      }
    }

    const segs: Array<{ id: string; a: { x: number; y: number }; b: { x: number; y: number } }> = [];
    for (const c of conns) {
      for (let i = 0; i < c.points.length - 1; i++) {
        const a = c.points[i];
        const b = c.points[i + 1];
        expect(
          Math.abs(a.x - b.x) < 0.75 || Math.abs(a.y - b.y) < 0.75,
          `Diagonal wire segment in ${c.id}`
        ).toBe(true);
        segs.push({ id: c.id, a, b });

        for (const box of comps) {
          if (box.type === 'sticky_note' || box.type === 'text_label') continue;
          if ((i === 0 && box.id === c.from_component) || (i === c.points.length - 2 && box.id === c.to_component)) {
            continue;
          }
          const rot = (((box.rotation || 0) % 180) + 180) % 180;
          const isQuarter = Math.abs(rot - 90) < 1;
          const w = isQuarter ? box.height : box.width;
          const h = isQuarter ? box.width : box.height;
          const cx = box.x + box.width / 2;
          const cy = box.y + box.height / 2;
          const bx = cx - w / 2;
          const by = cy - h / 2;
          const crosses =
            Math.max(a.x, b.x) > bx + 2 &&
            Math.min(a.x, b.x) < bx + w - 2 &&
            Math.max(a.y, b.y) > by + 2 &&
            Math.min(a.y, b.y) < by + h - 2;
          expect(crosses, `Wire ${c.id} crosses body of ${box.id}`).toBe(false);
        }
      }
    }

    for (let i = 0; i < segs.length; i++) {
      for (let j = i + 1; j < segs.length; j++) {
        const s1 = segs[i];
        const s2 = segs[j];
        if (s1.id === s2.id) continue;
        if (Math.abs(s1.a.y - s1.b.y) < 0.75 && Math.abs(s2.a.y - s2.b.y) < 0.75 && Math.abs(s1.a.y - s2.a.y) < 0.75) {
          const overlapX =
            Math.min(Math.max(s1.a.x, s1.b.x), Math.max(s2.a.x, s2.b.x)) -
            Math.max(Math.min(s1.a.x, s1.b.x), Math.min(s2.a.x, s2.b.x));
          expect(overlapX, `Horizontal overlap between ${s1.id} and ${s2.id} at y=${s1.a.y}`).toBeLessThanOrEqual(1);
        }
        if (Math.abs(s1.a.x - s1.b.x) < 0.75 && Math.abs(s2.a.x - s2.b.x) < 0.75 && Math.abs(s1.a.x - s2.a.x) < 0.75) {
          const overlapY =
            Math.min(Math.max(s1.a.y, s1.b.y), Math.max(s2.a.y, s2.b.y)) -
            Math.max(Math.min(s1.a.y, s1.b.y), Math.min(s2.a.y, s2.b.y));
          expect(overlapY, `Vertical overlap between ${s1.id} and ${s2.id} at x=${s1.a.x}`).toBeLessThanOrEqual(1);
        }
      }
    }

    const rebuilt = rebuildConnections(comps, conns, 20);
    expect(rebuilt.map((c) => c.points)).toEqual(conns.map((c) => c.points));
  });

  it('runs closed-loop FluidSimEngine simulation verifying exact A+ B+ B- C+ D+ D- C- E+ E- A- F+ F- sequence, quick exhaust, and batch pause/resume', () => {
    const preset = CIRCUIT_PRESETS.find((p) => p.id === 'mte3205_carton_packaging_machine')!;
    const components = preset.data.components.map((c) => ({
      ...c,
      properties: { ...c.properties },
    }));
    const connections = preset.data.connections;

    // Override CTU PV from 12 -> 2 so a full 2-cycle + 6s pause + cycle-3 resume test completes quickly in headless physics
    const plc = components.find((c) => c.id === 'mte_plc')!;
    plc.properties.program = String(plc.properties.program).replace(
      'CTU(C1, M1.3 AND I1.5, 12, T1.Q)',
      'CTU(C1, M1.3 AND I1.5, 2, T1.Q)'
    );

    const engine = new FluidSimEngine();
    engine.setMode('pneumatic');

    // Verify idle holding at home after pneumatic supply pressurizes header (~1.2s)
    let idleSnap = engine.step(components, connections);
    for (let i = 0; i < 60; i++) idleSnap = engine.step(components, connections);
    expect(idleSnap.componentStates['mte_plc']?.plcInputs?.['I0.3']).toBe(true); // a0
    expect(idleSnap.componentStates['mte_plc']?.plcInputs?.['I1.5']).toBe(true); // f0
    expect(idleSnap.componentStates['mte_c1']?.position).toBeLessThan(0.05);
    expect(idleSnap.componentStates['mte_gauge_sup']?.pressureA).toBeGreaterThanOrEqual(5.4);

    // Start the machine
    const startSw = components.find((c) => c.id === 'mte_start')!;
    startSw.properties.actuated = true;

    const motionEvents: string[] = [];
    const reached: Record<string, boolean> = {
      A_ext: false,
      B_ext: false,
      B_ret: false,
      C_ext: false,
      D_ext: false,
      D_ret: false,
      C_ret: false,
      E_ext: false,
      E_ret: false,
      A_ret: false,
      F_ext: false,
      F_ret: false,
    };

    let firstBatchDoneTime: number | null = null;
    let pauseSeen = false;
    let resumedCycle3 = false;

    for (let step = 0; step < 1500; step++) {
      const snap = engine.step(components, connections);
      const plcSt = snap.componentStates['mte_plc'];
      const pA = snap.componentStates['mte_c1']?.position ?? 0;
      const pB = snap.componentStates['mte_c2']?.position ?? 0;
      const pC = snap.componentStates['mte_c3']?.position ?? 0;
      const pD = snap.componentStates['mte_c4']?.position ?? 0;
      const pE = snap.componentStates['mte_c5']?.position ?? 0;
      const pF = snap.componentStates['mte_c6']?.position ?? 0;

      // Record first cycle motion order
      if ((plcSt?.plcCounters?.['C1']?.acc ?? 0) === 0 && !reached.F_ret) {
        if (!reached.A_ext && pA >= 0.92) {
          reached.A_ext = true;
          motionEvents.push('A+');
        } else if (reached.A_ext && !reached.B_ext && pB >= 0.92) {
          reached.B_ext = true;
          motionEvents.push('B+');
        } else if (reached.B_ext && !reached.B_ret && pB <= 0.08) {
          reached.B_ret = true;
          motionEvents.push('B-');
        } else if (reached.B_ret && !reached.C_ext && pC >= 0.92) {
          reached.C_ext = true;
          motionEvents.push('C+');
        } else if (reached.C_ext && !reached.D_ext && pD >= 0.92) {
          reached.D_ext = true;
          motionEvents.push('D+');
        } else if (reached.D_ext && !reached.D_ret && pD <= 0.08) {
          reached.D_ret = true;
          motionEvents.push('D-');
        } else if (reached.D_ret && !reached.C_ret && pC <= 0.08) {
          reached.C_ret = true;
          motionEvents.push('C-');
        }
        // Assert Task 2 critical catch: C- must have retracted BEFORE E begins extending!
        if (pE > 0.15 && !reached.C_ret) {
          throw new Error(`Critical collision catch failed: E+ started before C- retracted (pC=${pC})`);
        }
        if (reached.C_ret && !reached.E_ext && pE >= 0.92) {
          reached.E_ext = true;
          motionEvents.push('E+');
        } else if (reached.E_ext && !reached.E_ret && pE <= 0.08) {
          reached.E_ret = true;
          motionEvents.push('E-');
        } else if (reached.E_ret && !reached.A_ret && pA <= 0.08) {
          reached.A_ret = true;
          motionEvents.push('A-');
        } else if (reached.A_ret && !reached.F_ext && pF >= 0.92) {
          reached.F_ext = true;
          motionEvents.push('F+');
        }
      }
      if (reached.F_ext && !reached.F_ret && pF <= 0.08 && (plcSt?.plcCounters?.['C1']?.acc ?? 0) >= 1) {
        reached.F_ret = true;
        motionEvents.push('F-');
      }

      if (plcSt?.plcCounters?.['C1']?.done) {
        if (firstBatchDoneTime === null) firstBatchDoneTime = snap.time;
        pauseSeen = true;
        // Release Start toggle to prove M1.7 latches across pause
        startSw.properties.actuated = false;
      }

      if (pauseSeen && !plcSt?.plcCounters?.['C1']?.done && plcSt?.plcOutputs?.['Q0.0']) {
        resumedCycle3 = true;
        expect(snap.time - (firstBatchDoneTime ?? 0)).toBeGreaterThanOrEqual(5.8);
        break;
      }
    }

    expect(motionEvents).toEqual([
      'A+',
      'B+',
      'B-',
      'C+',
      'D+',
      'D-',
      'C-',
      'E+',
      'E-',
      'A-',
      'F+',
      'F-',
    ]);
    expect(pauseSeen).toBe(true);
    expect(resumedCycle3).toBe(true);

    // Engage E-Stop -> outputs immediately drop safely
    const estop = components.find((c) => c.id === 'mte_estop')!;
    estop.properties.actuated = true;
    const estopSnap = engine.step(components, connections);
    expect(estopSnap.componentStates['mte_plc']?.plcOutputs?.['Q0.0']).toBe(false);
    expect(estopSnap.componentStates['mte_plc']?.plcOutputs?.['Q1.5']).toBe(false);
  }, 20000);

  it('does not glow NC buttons or NC contacts in 2D schematic rendering', () => {
    for (const ncType of ['switch_push_nc', 'estop_nc', 'limit_switch_nc', 'relay_contact_nc']) {
      const idleSvg = renderToStaticMarkup(
        React.createElement(SymbolGraphic, {
          type: ncType,
          width: 80,
          height: 48,
          properties: { actuated: false, tag: 'S1' },
        })
      );
      expect(idleSvg, `${ncType} should not glow amber (#D97706) at rest`).not.toContain('#D97706');

      const pressedSvg = renderToStaticMarkup(
        React.createElement(SymbolGraphic, {
          type: ncType,
          width: 80,
          height: 48,
          properties: { actuated: true, tag: 'S1' },
          simState: {
            portPressures: {},
            pressureA: 0,
            pressureB: 0,
            position: 0,
            velocity: 0,
            speed: 0,
            torque: 0,
            valvePos: 0,
            energized: true,
            actuated: false,
            voltage: 24,
            currentA: 0,
            logicOut: false,
          },
        })
      );
      expect(pressedSvg, `${ncType} should not glow amber (#D97706) when opened`).not.toContain('#D97706');
    }

    // NO pushbutton still highlights when pressed
    const noPressedSvg = renderToStaticMarkup(
      React.createElement(SymbolGraphic, {
        type: 'switch_push',
        width: 80,
        height: 48,
        properties: { actuated: true },
      })
    );
    expect(noPressedSvg).toContain('#D97706');
  });
});
