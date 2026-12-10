import { describe, expect, it } from 'vitest';
import {
  buildManualOrthogonalPath,
  buildWireVisualTopology,
  findNearestPointOnConnections,
  routeOrthogonalWireAvoidObstacles,
  segmentIntersectsBox,
  snapCoord,
  snapPointToGrid,
} from '../utils/wireRouter';
import {
  DEFAULT_PLC_PROGRAM,
  executePlcScanCycle,
  samplePlcInputVoltage,
} from '../engine/plcEngine';
import { FluidSimEngine } from '../engine/simulation';
import { CIRCUIT_PRESETS } from '../presets/circuits';
import { CircuitComponent, CircuitConnection } from '../types/circuit';
import { buildDisplacementStepPoint } from '../hooks/useSimulationLifecycle';
import { rebuildConnections } from '../hooks/useHistoryManager';
import { validateCircuitData } from '../core/validation/circuitSchema';
import { PLCMemory } from '../plc/types';
import { dispatchPlcOutputImage } from '../plc/ioMapping';

describe('Grid snapping & obstacle-avoiding orthogonal schematic router', () => {
  it('snaps coordinates cleanly to 10px, 20px, and 40px grids and respects disabled snap', () => {
    expect(snapCoord(27, 20, true)).toBe(20);
    expect(snapCoord(31, 20, true)).toBe(40);
    expect(snapCoord(27, 10, true)).toBe(30);
    expect(snapCoord(55, 40, true)).toBe(40);
    expect(snapCoord(27.4, 20, false)).toBe(27);

    const pt = snapPointToGrid({ x: 113, y: 189 }, 20, true);
    expect(pt).toEqual({ x: 120, y: 180 });
  });

  it('routes orthogonal wires around blocking component obstacles instead of cutting through them', () => {
    const blocker: CircuitComponent = {
      id: 'blocker',
      type: 'switch_toggle',
      name: 'Obstacle Switch',
      x: 160,
      y: 80,
      width: 80,
      height: 60,
      rotation: 0,
      properties: {},
    };

    const pts = routeOrthogonalWireAvoidObstacles(
      { x: 100, y: 110 },
      { x: 300, y: 110 },
      'right',
      'left',
      [blocker],
      20
    );

    expect(pts.length).toBeGreaterThan(2);
    const box = { id: blocker.id, x: blocker.x, y: blocker.y, w: blocker.width, h: blocker.height };
    for (let i = 0; i < pts.length - 1; i++) {
      expect(segmentIntersectsBox(pts[i], pts[i + 1], box, 0)).toBe(false);
    }
  });

  it('generates semicircular jump-over bridge arcs at unrelated orthogonal crossings and junction dots at tees', () => {
    const conns: CircuitConnection[] = [
      {
        id: 'h_wire',
        from_component: 'a',
        from_port: '1',
        to_component: 'b',
        to_port: '1',
        points: [
          { x: 0, y: 100 },
          { x: 200, y: 100 },
        ],
      },
      {
        id: 'v_wire',
        from_component: 'c',
        from_port: '1',
        to_component: 'd',
        to_port: '1',
        points: [
          { x: 100, y: 0 },
          { x: 100, y: 200 },
        ],
      },
      {
        id: 'branch_wire',
        from_component: 'a',
        from_port: '1',
        to_component: 'e',
        to_port: '1',
        points: [
          { x: 0, y: 100 },
          { x: 0, y: 200 },
        ],
      },
    ];

    const topo = buildWireVisualTopology(conns, 6);
    expect(topo.crossings.length).toBe(1);
    expect(topo.crossings[0].x).toBe(100);
    expect(topo.crossings[0].y).toBe(100);
    expect(topo.pathByConnId['h_wire']).toContain('A 6 6 0 0 1 106 100');
    expect(topo.junctionDots.some((d) => d.x === 0 && d.y === 100)).toBe(true);
  });

  it('builds strictly orthogonal multi-waypoint routes through user-clicked points', () => {
    const start = { x: 100, y: 100 };
    const waypoints = [
      { x: 180, y: 100 },
      { x: 180, y: 240 },
      { x: 320, y: 240 },
    ];
    const end = { x: 320, y: 160 };

    const pts = buildManualOrthogonalPath(start, waypoints, end, 'right', 'bottom');
    expect(pts[0]).toEqual(start);
    expect(pts[pts.length - 1]).toEqual(end);
    // Every user-clicked corner must appear in the resulting orthogonal path
    for (const wp of waypoints) {
      expect(pts.some((p) => p.x === wp.x && p.y === wp.y)).toBe(true);
    }
    // Every segment must be strictly horizontal or vertical
    for (let i = 0; i < pts.length - 1; i++) {
      const dx = Math.abs(pts[i + 1].x - pts[i].x);
      const dy = Math.abs(pts[i + 1].y - pts[i].y);
      expect(dx < 0.5 || dy < 0.5).toBe(true);
    }
  });

  it('snaps cursor onto existing wire segments for T-junction tapping and emits mid-segment junction dots', () => {
    const trunk: CircuitConnection = {
      id: 'trunk',
      from_component: 'a',
      from_port: '1',
      to_component: 'b',
      to_port: '1',
      points: [
        { x: 40, y: 100 },
        { x: 240, y: 100 },
      ],
    };

    const hit = findNearestPointOnConnections({ x: 137, y: 106 }, [trunk], 14, 20, true);
    expect(hit).not.toBeNull();
    expect(hit!.conn.id).toBe('trunk');
    expect(hit!.isHoriz).toBe(true);
    expect(hit!.pos).toEqual({ x: 140, y: 100 });

    const branch: CircuitConnection = {
      id: 'branch_t',
      from_component: 'c',
      from_port: '1',
      to_component: 'a',
      to_port: '1',
      to_junction: { x: 140, y: 100 },
      points: [
        { x: 140, y: 220 },
        { x: 140, y: 100 },
      ],
    };

    const topo = buildWireVisualTopology([trunk, branch], 6);
    expect(topo.junctionDots.some((d) => d.x === 140 && d.y === 100)).toBe(true);
  });

  it('preserves manual waypoints and T-junction anchors across rebuildConnections and JSON validation', () => {
    const components: CircuitComponent[] = [
      {
        id: 'sw1',
        type: 'switch_toggle',
        name: 'S1',
        x: 100,
        y: 100,
        width: 80,
        height: 40,
        rotation: 0,
        properties: {},
      },
      {
        id: 'lamp1',
        type: 'lamp',
        name: 'H1',
        x: 340,
        y: 220,
        width: 60,
        height: 60,
        rotation: 0,
        properties: {},
      },
    ];
    const conns: CircuitConnection[] = [
      {
        id: 'custom_w',
        from_component: 'sw1',
        from_port: '2',
        to_component: 'lamp1',
        to_port: 'A',
        waypoints: [
          { x: 220, y: 120 },
          { x: 220, y: 260 },
        ],
        to_junction: { x: 300, y: 260 },
        points: [],
      },
    ];

    const rebuilt = rebuildConnections(components, conns, 20);
    expect(rebuilt[0].waypoints).toEqual(conns[0].waypoints);
    expect(rebuilt[0].to_junction).toEqual({ x: 300, y: 260 });
    expect(rebuilt[0].points[rebuilt[0].points.length - 1]).toEqual({ x: 300, y: 260 });
    expect(rebuilt[0].points.some((p) => p.x === 220 && p.y === 260)).toBe(true);

    const parsed = validateCircuitData({
      name: 'Waypoint Test',
      mode: 'pneumatic',
      components,
      connections: rebuilt,
    });
    expect(parsed.valid).toBe(true);
    expect(parsed.data?.connections[0].waypoints).toEqual(conns[0].waypoints);
    expect(parsed.data?.connections[0].to_junction).toEqual({ x: 300, y: 260 });
  });
});

describe('Deterministic 3-phase PLC Scan Engine', () => {
  it('applies IEC 61131-2 24V input voltage hysteresis (>15V HIGH, <5V LOW, 5-15V hold)', () => {
    expect(samplePlcInputVoltage(24, false)).toBe(true);
    expect(samplePlcInputVoltage(10, true)).toBe(true);
    expect(samplePlcInputVoltage(10, false)).toBe(false);
    expect(samplePlcInputVoltage(2, true)).toBe(false);
  });

  it('evaluates TON, TOF, and CTU instructions deterministically across scan cycles', () => {
    const program = [
      'TON(T1, I0.0, 0.5)',
      'TOF(T2, I0.1, 0.4)',
      'CTU(C1, I0.2, 2, I0.3)',
      'Q0.0 = T1',
      'Q0.1 = T2',
      'Q0.2 = C1',
    ].join('\n');

    let mem = executePlcScanCycle(program, { 'I0.0': 24, 'I0.1': 24, 'I0.2': 0 }, undefined, 0.1);
    expect(mem.outputs['Q0.0']).toBe(false);
    expect(mem.outputs['Q0.1']).toBe(true);

    // Advance 0.5s total -> TON T1 finishes
    for (let i = 0; i < 4; i++) {
      mem = executePlcScanCycle(program, { 'I0.0': 24, 'I0.1': 24, 'I0.2': 0 }, mem, 0.1);
    }
    expect(mem.outputs['Q0.0']).toBe(true);

    // Drop I0.1 -> TOF T2 holds output TRUE for 0.4s then drops FALSE
    mem = executePlcScanCycle(program, { 'I0.0': 0, 'I0.1': 0, 'I0.2': 24 }, mem, 0.2);
    expect(mem.outputs['Q0.1']).toBe(true);
    expect(mem.counters['C1'].acc).toBe(1);
    expect(mem.outputs['Q0.2']).toBe(false);

    // Release & pulse I0.2 second time -> CTU C1 reaches preset 2; TOF T2 expires
    mem = executePlcScanCycle(program, { 'I0.0': 0, 'I0.1': 0, 'I0.2': 0 }, mem, 0.25);
    expect(mem.outputs['Q0.1']).toBe(false);
    mem = executePlcScanCycle(program, { 'I0.0': 0, 'I0.1': 0, 'I0.2': 24 }, mem, 0.05);
    expect(mem.counters['C1'].acc).toBe(2);
    expect(mem.outputs['Q0.2']).toBe(true);

    // Reset counter via I0.3
    mem = executePlcScanCycle(program, { 'I0.0': 0, 'I0.1': 0, 'I0.2': 0, 'I0.3': 24 }, mem, 0.05);
    expect(mem.counters['C1'].acc).toBe(0);
    expect(mem.outputs['Q0.2']).toBe(false);
  });

  it('executes full Electro-Pneumatic PLC Auto Cycle (A+ -> Reed a1 -> TON Dwell -> A- -> E-Stop)', () => {
    const preset = CIRCUIT_PRESETS.find((p) => p.id === 'plc_electro_pneumatic_cycle');
    expect(preset).toBeDefined();

    const components = preset!.data.components.map((c) => ({
      ...c,
      properties: { ...c.properties },
    }));
    const connections = preset!.data.connections;

    const engine = new FluidSimEngine();
    engine.setMode('pneumatic');

    // 1. Idle before pressing Start: Reed a0 is triggered at 0% stroke, E-Stop NC is armed, Start is OFF
    let snap = engine.step(components, connections);
    expect(snap.componentStates['plc_a0']?.actuated).toBe(true);
    expect(snap.componentStates['plc_a1']?.actuated).toBe(false);
    expect(snap.componentStates['plc_cpu']?.plcInputs?.['I0.1']).toBe(true);
    expect(snap.componentStates['plc_cpu']?.plcInputs?.['I0.2']).toBe(true);
    expect(snap.componentStates['plc_cpu']?.plcOutputs?.['Q0.0']).toBe(false);
    expect(snap.componentStates['plc_cyl']?.position).toBeLessThan(0.05);

    // 2. Press Start S1 momentarily (then release -> M0 stays sealed in!)
    const startSw = components.find((c) => c.id === 'plc_start')!;
    startSw.properties.actuated = true;
    snap = engine.step(components, connections);
    expect(snap.componentStates['plc_cpu']?.plcMarkers?.['M0']).toBe(true);
    expect(snap.componentStates['plc_cpu']?.plcOutputs?.['Q0.0']).toBe(true);
    expect(snap.componentStates['plc_y1']?.energized).toBe(true);
    startSw.properties.actuated = false;

    // 3. Run simulation until Cylinder 1A1 extends to 100% and trips Reed Switch a1
    let reachedExtended = false;
    for (let i = 0; i < 120; i++) {
      snap = engine.step(components, connections);
      if ((snap.componentStates['plc_cyl']?.position ?? 0) > 0.95) {
        reachedExtended = true;
        break;
      }
    }
    expect(reachedExtended).toBe(true);
    expect(snap.componentStates['plc_a1']?.actuated).toBe(true);
    expect(snap.componentStates['plc_cpu']?.plcInputs?.['I0.3']).toBe(true);

    // 4. Advance through 1.0s TON dwell -> Q0.1 energizes Y2 -> 5/2 Bistable shifts -> Cylinder retracts!
    let retractedAfterDwell = false;
    for (let i = 0; i < 180; i++) {
      snap = engine.step(components, connections);
      if ((snap.componentStates['plc_cyl']?.position ?? 1) < 0.2) {
        retractedAfterDwell = true;
        break;
      }
    }
    expect(retractedAfterDwell).toBe(true);

    // 5. Engage E-Stop S0 (NC opens) -> PLC immediately drops M0 & all outputs safely
    const estop = components.find((c) => c.id === 'plc_estop')!;
    estop.properties.actuated = true;
    snap = engine.step(components, connections);
    expect(snap.componentStates['plc_cpu']?.plcInputs?.['I0.1']).toBe(false);
    expect(snap.componentStates['plc_cpu']?.plcMarkers?.['M0']).toBe(false);
    expect(snap.componentStates['plc_cpu']?.plcOutputs?.['Q0.0']).toBe(false);
    expect(snap.componentStates['plc_cpu']?.plcOutputs?.['Q0.1']).toBe(false);
    expect(snap.componentStates['plc_cpu']?.plcOutputs?.['Q0.2']).toBe(false);
    expect(DEFAULT_PLC_PROGRAM).toContain('TON');
  });

  it('samples Displacement-Step Diagram channels (0-100% cylinder stroke + valve, reed, solenoid & PLC I/Q waveforms)', () => {
    const preset = CIRCUIT_PRESETS.find((p) => p.id === 'plc_electro_pneumatic_cycle')!;
    const components = preset.data.components.map((c) => ({
      ...c,
      properties: { ...c.properties },
    }));
    const connections = preset.data.connections;
    const engine = new FluidSimEngine();
    engine.setMode('pneumatic');

    const startSw = components.find((c) => c.id === 'plc_start')!;
    startSw.properties.actuated = true;
    const snap = engine.step(components, connections);

    const ladderMem: PLCMemory = {
      I: { 'I0.0': true, 'I0.1': false, 'I0.2': false, 'I0.3': false },
      Q: { 'Q0.0': true, 'Q0.1': false, 'Q0.2': false, 'Q0.3': false },
      M: {},
      T: {},
      C: {},
      edges: {},
    };

    const pt = buildDisplacementStepPoint(snap, components, ladderMem);
    expect(pt.t).toBeCloseTo(snap.time, 2);
    expect(pt['cyl_plc_cyl']).toBeGreaterThanOrEqual(0);
    expect(pt['cyl_plc_cyl']).toBeLessThanOrEqual(100);
    expect(pt['sol_plc_y1']).toBe(1);
    expect(pt['lim_plc_a0']).toBe(1);
    expect(pt['plc_plc_cpu_Q0.0']).toBe(1);
    expect(pt['plc_plc_cpu_I0.1']).toBe(1);
    expect(pt['ladder_I0.0']).toBe(1);
    expect(pt['ladder_Q0.0']).toBe(1);
    expect(pt['ladder_Q0.1']).toBe(0);
  });
});


describe('PLC output propagation to physical plant components', () => {
  it('de-energizes a three-position valve, electrical actuator, and pump from a zero output image', () => {
    const components: CircuitComponent[] = [
      {
        id: 'main-valve',
        type: 'valve_4_3',
        name: 'Main directional valve',
        x: 0,
        y: 0,
        width: 100,
        height: 50,
        rotation: 0,
        properties: {
          plc_output: 'Q0.0',
          plc_output_b: 'Q0.1',
          valve_pos: 1,
          actuated: true,
        },
      },
      {
        id: 'run-lamp',
        type: 'lamp',
        name: 'Run lamp',
        x: 120,
        y: 0,
        width: 40,
        height: 40,
        rotation: 0,
        properties: { plc_output: 'Q0.2', actuated: true },
      },
      {
        id: 'pump',
        type: 'gear_pump',
        name: 'Main pump',
        x: 200,
        y: 0,
        width: 50,
        height: 50,
        rotation: 0,
        properties: { plc_output: 'Q0.3', running: true },
      },
    ];

    const driven: Record<string, Record<string, number | string | boolean>> = {};
    const patches = dispatchPlcOutputImage(
      components,
      { 'Q0.0': 0, 'Q0.1': 0, 'Q0.2': 0, 'Q0.3': 0 },
      {
        onDriveComponent: (compId, patch) => { driven[compId] = patch; },
      }
    );

    expect(driven['main-valve']).toEqual({ valve_pos: 0, actuated: false });
    expect(driven['run-lamp']).toEqual({ actuated: false });
    expect(driven.pump).toEqual({ running: false });
    expect(patches.map((patch) => patch.compId).sort()).toEqual(['main-valve', 'pump', 'run-lamp']);
  });

  it('uses the valve compatibility callback when no component dispatcher is supplied', () => {
    const valve: CircuitComponent = {
      id: 'legacy-valve',
      type: 'valve_4_3',
      name: 'Legacy valve',
      x: 0,
      y: 0,
      width: 100,
      height: 50,
      rotation: 0,
      properties: { plc_output: 'Q0.0', valve_pos: 1, actuated: true },
    };
    const driven: Array<{ id: string; position: number; actuated: boolean }> = [];

    dispatchPlcOutputImage([valve], { 'Q0.0': 0 }, {
      onDriveValve: (id, position, actuated) => driven.push({ id, position, actuated }),
    });

    expect(driven).toEqual([{ id: 'legacy-valve', position: 0, actuated: false }]);
  });

  it('retains a bistable valve position when both solenoid outputs are de-energized', () => {
    const valve: CircuitComponent = {
      id: 'bistable-valve',
      type: 'valve_5_2_bistable',
      name: 'Bistable 5/2 valve',
      x: 0,
      y: 0,
      width: 100,
      height: 50,
      rotation: 0,
      properties: { plc_output: 'Q0.0', plc_output_b: 'Q0.1', valve_pos: 1, actuated: true },
    };

    const patches = dispatchPlcOutputImage(
      [valve],
      { 'Q0.0': 0, 'Q0.1': 0 },
      { onDriveComponent: () => { throw new Error('No state transition is expected for a bistable valve.'); } }
    );

    expect(patches).toEqual([]);
  });
});
