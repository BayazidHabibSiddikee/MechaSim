import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import App from '../App';
import { PlcLibraryPanel, PLC_LIBRARY_ITEMS } from '../components/PlcLibraryPanel';
import { LadderEditor, insertPlcElementIntoProgram } from '../components/LadderEditor';
import { PlcBuildModal } from '../components/PlcBuildModal';
import { PlcIoMappingDashboard } from '../components/PlcIoMappingDashboard';
import { PlcTimingDiagramView } from '../components/PlcTimingDiagramView';
import { executePlcScanCycle } from '../engine/plcEngine';
import { detectConnectionFault } from '../engine/validator';
import {
  buildPlcDeploymentFor2D,
  compileLadderProgramToPlcCode,
  createBlankPlcProgram,
} from '../plc/buildPlc';
import {
  PLC_TEMPLATES,
  moveNodeInTree,
  moveNodeToAdjacentRung,
  relocateNodeInProgram,
  reorderRung,
} from '../plc/editorUtils';
import {
  PLC_LADDER_MACROS,
  filterPlcMacros,
  insertPlcMacroIntoProgram,
} from '../plc/macros';
import { PLCEngine } from '../plc/PLCEngine';
import { findPortOnComponent } from '../symbols/catalog';

describe('PLC Workbench UI/UX & Library Overhaul', () => {
  it('renders dedicated PlcLibraryPanel with all IEC 61131-3 PLC components', () => {
    const html = renderToStaticMarkup(
      React.createElement(PlcLibraryPanel, {
        selectedNodeLabel: 'NO (I0.0)',
        activeTemplateName: PLC_TEMPLATES[0].program.name,
        onInsertElement: vi.fn(),
        onAddNewRung: vi.fn(),
        onNewBlankPlc: vi.fn(),
        onLoadTemplate: vi.fn(),
      })
    );

    expect(html).toContain('data-testid="plc-library-panel"');
    expect(html).toContain('Add New Rung');
    expect(html).toContain('Blank');
    for (const item of PLC_LIBRARY_ITEMS) {
      expect(html).toContain(item.name);
      expect(html).toContain(`data-plc-library-item="${item.kind}"`);
    }
    expect(html).toContain('PLC Templates');
    expect(html).toContain(PLC_TEMPLATES[0].title);
  });

  it('inserts contacts, timers, counters, coils, and OR branches cleanly via insertPlcElementIntoProgram', () => {
    const base = PLC_TEMPLATES[1].program;
    const { nextProgram: withTon, insertedNodeId: tonId } = insertPlcElementIntoProgram(
      base,
      'TON',
      null
    );
    expect(tonId).toBeTruthy();
    expect(JSON.stringify(withTon)).toContain('"kind":"TON"');

    const { nextProgram: withOr } = insertPlcElementIntoProgram(withTon, 'OR_BRANCH', tonId);
    expect(JSON.stringify(withOr)).toContain('"kind":"PARALLEL"');
  });

  it('moves NO/NC contacts and timers left/right within rungs and relocates elements across rungs', () => {
    const base = PLC_TEMPLATES[1].program; // Two-Hand Press Safety: [n_lh, n_rh, n_gd, n_q0]
    const rungRoot = base.rungs[0].root;
    const { nextRoot: movedRight, moved } = moveNodeInTree(rungRoot, 'n_lh', 'right');
    expect(moved).toBe(true);
    expect(movedRight.kind).toBe('SERIES');
    if (movedRight.kind === 'SERIES') {
      expect(movedRight.children.map((c) => c.id)).toEqual(['n_rh', 'n_lh', 'n_gd', 'n_q0']);
    }

    const { nextRoot: movedLeft, moved: movedBack } = moveNodeInTree(movedRight, 'n_lh', 'left');
    expect(movedBack).toBe(true);
    if (movedLeft.kind === 'SERIES') {
      expect(movedLeft.children.map((c) => c.id)).toEqual(['n_lh', 'n_rh', 'n_gd', 'n_q0']);
    }

    // Relocate n_gd before n_lh in the same rung
    const reordered = relocateNodeInProgram(base, 'n_gd', 'r_safe', 'n_lh', 'before');
    const reorderedRoot = reordered.rungs[0].root;
    if (reorderedRoot.kind === 'SERIES') {
      expect(reorderedRoot.children.map((c) => c.id)).toEqual(['n_gd', 'n_lh', 'n_rh', 'n_q0']);
    }

    // Move contact to adjacent rung in multi-rung template (template 0: r_latch, r_ext, r_ret)
    const multi = PLC_TEMPLATES[0].program;
    const movedDown = moveNodeToAdjacentRung(multi, 'n_a0', 'down');
    expect(JSON.stringify(movedDown.rungs[1].root)).not.toContain('"n_a0"');
    expect(JSON.stringify(movedDown.rungs[2].root)).toContain('"n_a0"');
  });

  it('reorders PLC rungs immutably via reorderRung for drag-and-drop before/after placement', () => {
    const rungs = PLC_TEMPLATES[0].program.rungs; // [r_latch, r_ext, r_ret]
    expect(rungs.map((r) => r.id)).toEqual(['r_latch', 'r_ext', 'r_ret']);

    // Drag last rung before first rung
    const retFirst = reorderRung(rungs, 'r_ret', 'r_latch', 'before');
    expect(retFirst.map((r) => r.id)).toEqual(['r_ret', 'r_latch', 'r_ext']);

    // Drag first rung after last rung
    const latchLast = reorderRung(rungs, 'r_latch', 'r_ret', 'after');
    expect(latchLast.map((r) => r.id)).toEqual(['r_ext', 'r_ret', 'r_latch']);

    // Drag middle rung after last rung
    const extLast = reorderRung(rungs, 'r_ext', 'r_ret', 'after');
    expect(extLast.map((r) => r.id)).toEqual(['r_latch', 'r_ret', 'r_ext']);

    // No-op drops return original reference
    expect(reorderRung(rungs, 'r_latch', 'r_latch', 'before')).toBe(rungs);
    expect(reorderRung(rungs, 'r_latch', 'r_ext', 'before')).toBe(rungs);
    expect(reorderRung(rungs, 'missing', 'r_ext', 'before')).toBe(rungs);
  });

  it('replaces PLC program name input with Build button and exposes move controls for selected ladder nodes', () => {
    const engine = new PLCEngine(8, 8);
    const html = renderToStaticMarkup(
      React.createElement(LadderEditor, {
        program: PLC_TEMPLATES[0].program,
        memory: engine.snapshotMemory(),
        telemetry: { ...engine.lastTelemetry },
        warnings: [],
        forces: {},
        plcRunning: false,
        selectedNodeId: 'n_a0',
        onChangeProgram: vi.fn(),
        onSetForce: vi.fn(),
        onLoadTemplate: vi.fn(),
      })
    );

    expect(html).toContain('Ladder Diagram');
    expect(html).toContain('I/O Mapping');
    expect(html).toContain('Timing Diagram');
    expect(html).toContain('>Build<');
    expect(html).toContain('draggable="true"');
    expect(html).toContain('data-ladder-rung="r_latch"');
    expect(html).toContain('data-rung-drag-handle="r_latch"');
    expect(html).toContain('aria-label="Drag to reorder Network 1"');
    expect(html).toContain('data-ladder-node="n_a0"');
    expect(html).toContain('aria-label="Move element left"');
    expect(html).toContain('aria-label="Move element right"');
    expect(html).toContain('aria-label="Move element to rung above"');
    expect(html).toContain('aria-label="Move element to rung below"');
    expect(html).not.toContain('aria-label="PLC program name"');
    expect(html).not.toContain('PLC RUN');
    expect(html).not.toContain('PLC STOP');
    expect(html).not.toContain('Step 1 Scan');
    expect(html).not.toContain('Scan #0');
    expect(html).toContain('bg-[var(--fs-bg)]');
    expect(html).not.toContain('bg-[#14171D]');
    expect(html).not.toContain('bg-[#1B1F26]');
  });

  it('renders PlcBuildModal with pneumatic, hydraulic, and I/O build options', () => {
    const html = renderToStaticMarkup(
      React.createElement(PlcBuildModal, {
        open: true,
        program: PLC_TEMPLATES[0].program,
        warnings: [],
        components: [],
        onChangeProgramName: vi.fn(),
        onClose: vi.fn(),
        onDeploy: vi.fn(),
      })
    );

    expect(html).toContain('Build PLC to 2D Workspace');
    expect(html).toContain('Pneumatic PLC Station');
    expect(html).toContain('Hydraulic PLC Station');
    expect(html).toContain('PLC + 24V/0V + Field I/O');
    expect(html).toContain('PLC Module Only');
    expect(html).toContain('Build &amp; Deploy to 2D');
  });

  it('compiles ladder diagrams (including R_TRIG/F_TRIG, TON, PARALLEL SET/RESET) and executes accurately in plcEngine', () => {
    const compiledDwell = compileLadderProgramToPlcCode(PLC_TEMPLATES[0].program);
    expect(compiledDwell).toContain('M0.0 = (I0.0 OR M0.0) AND I0.1');
    expect(compiledDwell).toContain('TON(T1, M0.0 AND I0.3, 2)');
    expect(compiledDwell).toContain('Q0.1 = T1.Q');

    let mem = executePlcScanCycle(
      compiledDwell,
      { 'I0.0': 24, 'I0.1': 24, 'I0.2': 24, 'I0.3': 0 },
      undefined,
      0.05,
      true,
      true
    );
    expect(mem.markers['M0.0']).toBe(true);
    expect(mem.outputs['Q0.0']).toBe(true);
    expect(mem.outputs['Q0.1']).toBe(false);

    // Release Start button: seal-in M0.0 remains latched, cylinder reaches a1 (I0.3=24V) for 2.1s
    mem = executePlcScanCycle(
      compiledDwell,
      { 'I0.0': 0, 'I0.1': 24, 'I0.2': 0, 'I0.3': 24 },
      mem,
      1.0,
      true,
      true
    );
    mem = executePlcScanCycle(
      compiledDwell,
      { 'I0.0': 0, 'I0.1': 24, 'I0.2': 0, 'I0.3': 24 },
      mem,
      1.0,
      true,
      true
    );
    mem = executePlcScanCycle(
      compiledDwell,
      { 'I0.0': 0, 'I0.1': 24, 'I0.2': 0, 'I0.3': 24 },
      mem,
      0.1,
      true,
      true
    );
    expect(mem.timers.T1?.done).toBe(true);
    expect(mem.outputs['Q0.1']).toBe(true);

    // Verify R_TRIG / F_TRIG edge instructions pulse for exactly 1 scan
    const edgeCode = 'Q0.0 = R_TRIG(I0.0)\nQ0.1 = F_TRIG(I0.0)';
    let edgeMem = executePlcScanCycle(edgeCode, { 'I0.0': 24 }, undefined, 0.05, true, true);
    expect(edgeMem.outputs['Q0.0']).toBe(true);
    expect(edgeMem.outputs['Q0.1']).toBe(false);
    edgeMem = executePlcScanCycle(edgeCode, { 'I0.0': 24 }, edgeMem, 0.05, true, true);
    expect(edgeMem.outputs['Q0.0']).toBe(false);
    edgeMem = executePlcScanCycle(edgeCode, { 'I0.0': 0 }, edgeMem, 0.05, true, true);
    expect(edgeMem.outputs['Q0.1']).toBe(true);
  });

  it('builds valid fault-free Pneumatic and Hydraulic 2D PLC stations from Ladder programs', () => {
    const pneuBuilt = buildPlcDeploymentFor2D({
      program: PLC_TEMPLATES[0].program,
      plcModel: 'plc_8i8o',
      bundle: 'pneumatic_stage',
      target: 'replace_canvas',
      existingComponents: [],
      existingConnections: [],
    });
    expect(pneuBuilt.recommendedSimMode).toBe('pneumatic');
    expect(pneuBuilt.components.some((c) => c.type === 'plc_8i8o')).toBe(true);
    expect(pneuBuilt.components.some((c) => c.type === 'pneu_cylinder_double')).toBe(true);
    expect(pneuBuilt.connections.length).toBeGreaterThanOrEqual(16);

    for (const conn of pneuBuilt.connections) {
      const a = pneuBuilt.components.find((c) => c.id === conn.from_component);
      const b = pneuBuilt.components.find((c) => c.id === conn.to_component);
      expect(a && b).toBeTruthy();
      expect(findPortOnComponent(a!, conn.from_port)).toBeTruthy();
      expect(findPortOnComponent(b!, conn.to_port)).toBeTruthy();
      expect(detectConnectionFault(a!, conn.from_port, b!, conn.to_port)).toBeNull();
    }

    const blankProg = createBlankPlcProgram('Hydraulic Press');
    const hydBuilt = buildPlcDeploymentFor2D({
      program: blankProg,
      plcModel: 'plc_8i8o',
      bundle: 'hydraulic_stage',
      target: 'replace_canvas',
      existingComponents: [],
      existingConnections: [],
    });
    expect(hydBuilt.recommendedSimMode).toBe('hydraulic');
    expect(hydBuilt.components.some((c) => c.type === 'gear_pump')).toBe(true);
    expect(hydBuilt.components.some((c) => c.type === 'cylinder_double')).toBe(true);
    expect(hydBuilt.components.some((c) => c.type === 'valve_4_2')).toBe(true);

    for (const conn of hydBuilt.connections) {
      const a = hydBuilt.components.find((c) => c.id === conn.from_component);
      const b = hydBuilt.components.find((c) => c.id === conn.to_component);
      expect(a && b).toBeTruthy();
      expect(findPortOnComponent(a!, conn.from_port)).toBeTruthy();
      expect(findPortOnComponent(b!, conn.to_port)).toBeTruthy();
      expect(detectConnectionFault(a!, conn.from_port, b!, conn.to_port)).toBeNull();
    }
  });

  it('renders PlcIoMappingDashboard domain filters, bidirectional port bindings, and PlcTimingDiagramView controls', async () => {
    const { extractPhysicalIoDevices } = await import('../plc/ioMapping');
    const mixedComponents = [
      {
        id: 'c_ps',
        type: 'pressure_switch',
        name: 'Line Pressure Switch',
        x: 100,
        y: 100,
        width: 50,
        height: 50,
        rotation: 0,
        properties: { plc_input: 'I0.0', threshold_bar: 60 },
      },
      {
        id: 'c_hyd_v',
        type: 'valve_4_2',
        name: 'Hydraulic 4/2 Valve',
        x: 200,
        y: 100,
        width: 80,
        height: 50,
        rotation: 0,
        properties: { plc_output: 'Q0.0' },
      },
      {
        id: 'c_pneu_v',
        type: 'valve_5_2',
        name: 'Pneumatic 5/2 Valve',
        x: 300,
        y: 100,
        width: 80,
        height: 50,
        rotation: 0,
        properties: { medium: 'pneumatic', plc_output: 'Q0.1' },
      },
      {
        id: 'c_ssr',
        type: 'ssr_module',
        name: 'Heater SSR',
        x: 400,
        y: 100,
        width: 60,
        height: 50,
        rotation: 0,
        properties: { plc_output: 'Q0.2' },
      },
      {
        id: 'c_vfd',
        type: 'vfd_drive',
        name: 'Main VFD',
        x: 500,
        y: 100,
        width: 70,
        height: 60,
        rotation: 0,
        properties: {},
      },
      {
        id: 'c_buz',
        type: 'buzzer',
        name: 'Fault Buzzer',
        x: 600,
        y: 100,
        width: 50,
        height: 50,
        rotation: 0,
        properties: {},
      },
    ];

    const devices = extractPhysicalIoDevices(mixedComponents as any, null);
    expect(devices.find((d) => d.compId === 'c_ps')?.domain).toBe('hydraulic');
    expect(devices.find((d) => d.compId === 'c_hyd_v')?.domain).toBe('hydraulic');
    expect(devices.find((d) => d.compId === 'c_pneu_v')?.domain).toBe('pneumatic');
    expect(devices.find((d) => d.compId === 'c_ssr')?.domain).toBe('electrical');
    expect(devices.find((d) => d.compId === 'c_vfd')?.domain).toBe('electrical');
    expect(devices.find((d) => d.compId === 'c_buz')?.domain).toBe('electrical');
    expect(devices.find((d) => d.compId === 'c_ssr')?.portName).toBe('Control Input (IN)');

    const engine = new PLCEngine(8, 8);
    const emptyIoHtml = renderToStaticMarkup(
      React.createElement(PlcIoMappingDashboard, {
        program: PLC_TEMPLATES[0].program,
        memory: engine.snapshotMemory(),
        forces: {},
        components: [],
        onChangeProgram: vi.fn(),
        onSetForce: vi.fn(),
        onOpenBuildModal: vi.fn(),
        onJumpToLadderNode: vi.fn(),
      })
    );
    expect(emptyIoHtml).toContain('Build Components');
    expect(emptyIoHtml).toContain('Build 2D PLC &amp; Components');

    const ioHtml = renderToStaticMarkup(
      React.createElement(PlcIoMappingDashboard, {
        program: PLC_TEMPLATES[0].program,
        memory: engine.snapshotMemory(),
        forces: {},
        components: mixedComponents as any,
        onChangeProgram: vi.fn(),
        onUpdateComponentProperties: vi.fn(),
        onSetForce: vi.fn(),
        onOpenBuildModal: vi.fn(),
        onJumpToLadderNode: vi.fn(),
      })
    );
    expect(ioHtml).toContain('bg-[var(--fs-bg)]');
    expect(ioHtml).not.toContain('bg-[#14171D]');
    expect(ioHtml).toContain('Auto-Map');
    expect(ioHtml).toContain('All Domains');
    expect(ioHtml).toContain('Hydraulic');
    expect(ioHtml).toContain('Pneumatic');
    expect(ioHtml).toContain('Electrical');
    expect(ioHtml).toContain('>HYD<');
    expect(ioHtml).toContain('>PNEU<');
    expect(ioHtml).toContain('>ELEC<');
    expect(ioHtml).toContain('Control Input (IN)');
    expect(ioHtml).toContain('aria-label="Bind component port to I0.0"');
    expect(ioHtml).toContain('aria-label="Bind component port to Q0.0"');
    expect(ioHtml).toContain('data-terminal-row="I0.0"');
    expect(ioHtml).toContain('data-io-device-card=');
    expect(ioHtml).toContain('draggable="true"');

    const timingHtml = renderToStaticMarkup(
      React.createElement(PlcTimingDiagramView, {
        program: PLC_TEMPLATES[0].program,
        components: [],
        forces: {},
        plcRunning: false,
        timingHistory: [
          {
            scanIndex: 1,
            timeMs: 25,
            dtMs: 25,
            plcRunning: true,
            inputs: { 'I0.0': true },
            outputs: { 'Q0.0': false },
            markers: { 'M0.0': false },
            rungsActive: { r_latch: false },
            coilWriteStates: {},
            timers: {},
            counters: {},
          },
          {
            scanIndex: 2,
            timeMs: 50,
            dtMs: 25,
            plcRunning: true,
            inputs: { 'I0.0': true },
            outputs: { 'Q0.0': true },
            markers: { 'M0.0': true },
            rungsActive: { r_latch: true },
            coilWriteStates: {},
            timers: {},
            counters: {},
          },
        ],
        timingRecording: true,
        onSetTimingRecording: vi.fn(),
        onClearTimingHistory: vi.fn(),
        onTogglePlcRun: vi.fn(),
        onSingleScan: vi.fn(),
        onJumpToLadderRung: vi.fn(),
      })
    );
    expect(timingHtml).toContain('bg-[var(--fs-bg)]');
    expect(timingHtml).not.toContain('bg-[#14171D]');
    expect(timingHtml).not.toContain('Step 1 Scan');
    expect(timingHtml).toContain('aria-label="Previous scan"');
    expect(timingHtml).toContain('aria-label="Next scan"');
    expect(timingHtml).toContain('aria-label="Single PLC scan"');
    expect(timingHtml).toContain('+1 Scan');
    expect(timingHtml).toContain('>Run<');
  });

  it('renders App with unified PLC header styling and Diagnostics bar present in 2D mode', () => {
    const html = renderToStaticMarkup(React.createElement(App));
    expect(html).toContain('>PLC<');
    expect(html).not.toContain('bg-emerald-600/20 text-[var(--fs-ok-text)] border border-emerald-500/50');
    expect(html).toContain('Diagnostics');
  });

  it('exposes searchable draggable Ladder Macros in PlcLibraryPanel and drop targets in LadderEditor', () => {
    expect(PLC_LADDER_MACROS.some((m) => m.id === 'estop_latch' && m.name === 'Emergency Stop Latch')).toBe(
      true
    );
    expect(
      PLC_LADDER_MACROS.some(
        (m) => m.id === 'motor_start_stop_interlock' && m.name === 'Motor Start/Stop Interlock'
      )
    ).toBe(true);
    expect(filterPlcMacros(PLC_LADDER_MACROS, 'emergency').map((m) => m.id)).toContain('estop_latch');
    expect(filterPlcMacros(PLC_LADDER_MACROS, 'interlock').map((m) => m.id)).toContain(
      'motor_start_stop_interlock'
    );

    const libraryHtml = renderToStaticMarkup(
      React.createElement(PlcLibraryPanel, {
        selectedNodeLabel: 'NO (I0.0)',
        activeTemplateName: PLC_TEMPLATES[0].program.name,
        onInsertElement: vi.fn(),
        onInsertMacro: vi.fn(),
        onAddNewRung: vi.fn(),
        onNewBlankPlc: vi.fn(),
        onLoadTemplate: vi.fn(),
      })
    );
    expect(libraryHtml).toContain('data-testid="plc-macros-section"');
    expect(libraryHtml).toContain('Ladder Macros');
    expect(libraryHtml).toContain('data-plc-macro-item="estop_latch"');
    expect(libraryHtml).toContain('data-plc-macro-item="motor_start_stop_interlock"');
    expect(libraryHtml).toContain('Emergency Stop Latch');
    expect(libraryHtml).toContain('Motor Start/Stop Interlock');

    const engine = new PLCEngine(8, 8);
    const editorHtml = renderToStaticMarkup(
      React.createElement(LadderEditor, {
        program: PLC_TEMPLATES[0].program,
        memory: engine.snapshotMemory(),
        telemetry: { ...engine.lastTelemetry },
        warnings: [],
        forces: {},
        plcRunning: false,
        plcTargets: [{ id: 'plc-main', name: 'Main PLC', modelLabel: '16 DI / 16 DO' }],
        activePlcTargetId: 'plc-main',
        physicalPlcTarget: true,
        onSelectPlcTarget: vi.fn(),
        onChangeProgram: vi.fn(),
        onSetForce: vi.fn(),
        onLoadTemplate: vi.fn(),
      })
    );
    expect(editorHtml).toContain('data-testid="plc-controller-target"');
    expect(editorHtml).toContain('value="plc-main"');
    expect(editorHtml).toContain('Main PLC · 16 DI / 16 DO');
    expect(editorHtml).toContain('SCHEMATIC PLC');
    expect(editorHtml).toContain('data-testid="ladder-canvas-dropzone"');
    expect(editorHtml).toContain('data-testid="ladder-macro-dropzone"');
  });

  it('inserts Ladder Macros immutably with fresh IDs, preserves existing symbols, and executes interlocks deterministically', () => {
    const base = {
      ...createBlankPlcProgram('Macro Test'),
      rungs: [],
      symbolTable: { 'I0.1': 'CUSTOM_STOP' },
    };

    const first = insertPlcMacroIntoProgram(base, 'estop_latch');
    expect(first.insertedRungIds).toHaveLength(2);
    expect(first.firstInsertedNodeId).toBeTruthy();
    expect(first.nextProgram.symbolTable?.['I0.1']).toBe('CUSTOM_STOP');
    expect(first.nextProgram.symbolTable?.['M0.7']).toBe('SAFE_OK');

    // Insert Motor Start/Stop Interlock before the second rung and verify unique IDs on repeated insertion
    const second = insertPlcMacroIntoProgram(first.nextProgram, 'motor_start_stop_interlock', {
      targetRungId: first.insertedRungIds[1],
      position: 'before',
    });
    expect(second.nextProgram.rungs.map((r) => r.id)).toEqual([
      first.insertedRungIds[0],
      second.insertedRungIds[0],
      first.insertedRungIds[1],
    ]);

    const repeat = insertPlcMacroIntoProgram(second.nextProgram, 'estop_latch');
    expect(repeat.insertedRungIds[0]).not.toBe(first.insertedRungIds[0]);
    expect(repeat.insertedRungIds[1]).not.toBe(first.insertedRungIds[1]);

    // Verify Emergency Stop Latch behavior
    const estopProg = insertPlcMacroIntoProgram(base, 'estop_latch').nextProgram;
    const estopCode = compileLadderProgramToPlcCode(estopProg);
    let estopMem = executePlcScanCycle(
      estopCode,
      { 'I0.1': 24, 'I0.2': 0 },
      undefined,
      0.05,
      true,
      true
    );
    expect(estopMem.markers['M0.7']).toBe(false);
    expect(estopMem.outputs['Q0.7']).toBe(true);

    // Press Reset while E-Stop NC closed -> SAFE_OK latches, fault lamp clears
    estopMem = executePlcScanCycle(estopCode, { 'I0.1': 24, 'I0.2': 24 }, estopMem, 0.05, true, true);
    expect(estopMem.markers['M0.7']).toBe(true);
    expect(estopMem.outputs['Q0.7']).toBe(false);

    // Release Reset -> stays latched; trip E-Stop -> drops latch and lights fault lamp
    estopMem = executePlcScanCycle(estopCode, { 'I0.1': 24, 'I0.2': 0 }, estopMem, 0.05, true, true);
    expect(estopMem.markers['M0.7']).toBe(true);
    estopMem = executePlcScanCycle(estopCode, { 'I0.1': 0, 'I0.2': 0 }, estopMem, 0.05, true, true);
    expect(estopMem.markers['M0.7']).toBe(false);
    expect(estopMem.outputs['Q0.7']).toBe(true);

    // Verify Motor Start/Stop Interlock behavior
    const motorProg = insertPlcMacroIntoProgram(base, 'motor_start_stop_interlock').nextProgram;
    const motorCode = compileLadderProgramToPlcCode(motorProg);
    let motorMem = executePlcScanCycle(
      motorCode,
      { 'I0.0': 24, 'I0.1': 24, 'I0.4': 24 },
      undefined,
      0.05,
      true,
      true
    );
    expect(motorMem.outputs['Q0.0']).toBe(true);
    // Release Start button -> self-holding seal keeps Q0.0 energized
    motorMem = executePlcScanCycle(
      motorCode,
      { 'I0.0': 0, 'I0.1': 24, 'I0.4': 24 },
      motorMem,
      0.05,
      true,
      true
    );
    expect(motorMem.outputs['Q0.0']).toBe(true);
    // Opposing reverse contactor active or Stop pressed -> drops Q0.0
    motorMem = executePlcScanCycle(
      motorCode,
      { 'I0.0': 0, 'I0.1': 0, 'I0.4': 24 },
      motorMem,
      0.05,
      true,
      true
    );
    expect(motorMem.outputs['Q0.0']).toBe(false);
  });
});

