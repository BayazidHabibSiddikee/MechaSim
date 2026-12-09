import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { DocumentTabBar } from '../components/DocumentTabBar';
import { HardwareLabView } from '../components/HardwareLabView';
import { ProjectExplorerPanel } from '../components/ProjectExplorerPanel';
import { SpicePcbWorkbenchModal } from '../components/SpicePcbWorkbenchModal';
import {
  exportPrjArchive,
  importPrjArchive,
  parsePlcFile,
  serializePlcFile,
} from '../core/filesystem/ctFormat';
import {
  DEFAULT_FOLDER_IDS,
  createDefaultFluidSimProject,
  createPlcNode,
  savePlcNode,
} from '../core/filesystem/projectStore';
import { createDefaultHardwareRealismConfig } from '../engine/efficiencySystem';
import { createBlankPlcProgram } from '../plc/buildPlc';
import { CIRCUIT_PRESETS } from '../presets/circuits';

function installMockWindow() {
  const store = new Map<string, string>();
  (globalThis as unknown as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => store.clear(),
    },
    addEventListener: () => {},
    removeEventListener: () => {},
  };
}

describe('PLC Filesystem Tabs, Hardware Left Libraries & SPICE/PCB Main Workspace', () => {
  afterEach(() => {
    delete (globalThis as unknown as { window?: unknown }).window;
  });

  it('creates Blank and Saved PLC documents in the filesystem and roundtrips .plc and .prj archives', () => {
    const base = createDefaultFluidSimProject();
    const savedInitial = Object.values(base.nodes).filter((n) => n.kind === 'plc');
    expect(savedInitial.length).toBeGreaterThanOrEqual(1);
    expect(savedInitial[0].plcSaved).toBe(true);

    // Create a Blank (unsaved) PLC document
    const blankProgram = createBlankPlcProgram('Conveyor Start');
    const created = createPlcNode(base, 'Blank PLC', blankProgram, DEFAULT_FOLDER_IDS.plc, {
      plcSaved: false,
    });
    const blankNode = created.project.nodes[created.nodeId];
    expect(blankNode.kind).toBe('plc');
    expect(blankNode.plcSaved).toBe(false);
    expect(created.project.activePlcTabId).toBe(created.nodeId);
    expect(created.project.openPlcTabIds).toContain(created.nodeId);

    // Save the Blank PLC document under a .plc filename
    const savedProject = savePlcNode(
      created.project,
      created.nodeId,
      blankProgram,
      'Conveyor_Start'
    );
    const savedNode = savedProject.nodes[created.nodeId];
    expect(savedNode.name).toBe('Conveyor_Start.plc');
    expect(savedNode.plcSaved).toBe(true);

    // Serialize & parse standalone .plc file
    const rawPlc = serializePlcFile(blankProgram);
    const parsedPlc = parsePlcFile(rawPlc, savedNode.name);
    expect(parsedPlc.ok).toBe(true);
    if (parsedPlc.ok) {
      expect(parsedPlc.program.name).toBe('Conveyor Start');
      expect(parsedPlc.program.rungs.length).toBe(blankProgram.rungs.length);
    }

    // Roundtrip inside .prj ZIP archive
    const prjBytes = exportPrjArchive(savedProject);
    const restoredProject = importPrjArchive(prjBytes.slice().buffer, savedProject.fileName);
    const restoredPlc = restoredProject.nodes[created.nodeId];
    expect(restoredPlc?.kind).toBe('plc');
    expect(restoredPlc?.name).toBe('Conveyor_Start.plc');
    expect(restoredPlc?.plcSaved).toBe(true);
    expect(restoredProject.activePlcTabId).toBe(created.nodeId);
    expect(restoredProject.openPlcTabIds).toContain(created.nodeId);
  });

  it('hides .ct circuit filenames in DocumentTabBar PLC mode and shows Blank/Saved PLC status', () => {
    const base = createDefaultFluidSimProject();
    const blankProgram = createBlankPlcProgram('Custom Blank');
    const { project } = createPlcNode(base, 'Blank PLC', blankProgram, DEFAULT_FOLDER_IDS.plc, {
      plcSaved: false,
    });

    const html = renderToStaticMarkup(
      React.createElement(DocumentTabBar, {
        mode: 'plc',
        project,
        dirtyTabIds: new Set<string>(),
        dirtyPlcTabIds: new Set<string>(),
        onSelectTab: () => {},
        onCloseTab: () => {},
        onNewCircuitTab: () => {},
        onSelectPlcTab: () => {},
        onClosePlcTab: () => {},
        onNewPlcTab: () => {},
        onSavePlcTab: () => {},
      })
    );

    expect(html).toContain('data-testid="plc-document-tab-bar"');
    expect(html).toContain('Blank PLC');
    expect(html).toContain('Blank');
    expect(html).toContain('Auto_Cylinder_Dwell.plc');
    expect(html).toContain('Saved');
    expect(html).toContain('data-testid="new-blank-plc-tab-btn"');
    expect(html).toContain('data-testid="save-plc-doc-btn"');
    // Must not expose .ct circuit filenames in the PLC 2nd top bar
    expect(html).not.toContain('.ct');
  });

  it('lists saved .plc files inside ProjectExplorerPanel', () => {
    const project = createDefaultFluidSimProject();
    const html = renderToStaticMarkup(
      React.createElement(ProjectExplorerPanel, {
        project,
        dirtyTabIds: new Set<string>(),
        dirtyPlcTabIds: new Set<string>(),
        selectedCadId: null,
        onOpenCircuit: () => {},
        onOpenPlc: () => {},
        onSelectCad: () => {},
        onToggleCadVisibility: () => {},
        onCreateCircuit: () => {},
        onCreatePlc: () => {},
        onCreateFolder: () => {},
        onRenameNode: () => {},
        onDuplicateNode: () => {},
        onDeleteNode: () => {},
        onOpenCadModal: () => {},
        onImportFiles: () => {},
        onExportPrj: () => {},
        onRenameProject: () => {},
        onResetWorkspace: () => {},
      })
    );

    expect(html).toContain('PLC Programs');
    expect(html).toContain('Auto_Cylinder_Dwell.plc');
  });

  it('renders the Hardware Libraries list as a left sidebar beside the C++ sketch editor', () => {
    const mcuPreset =
      CIRCUIT_PRESETS.find((p) => p.id === 'elec_arduino_uno_servo_led') ?? CIRCUIT_PRESETS[0];

    const html = renderToStaticMarkup(
      React.createElement(HardwareLabView, {
        components: mcuPreset.data.components,
        connections: mcuPreset.data.connections,
        simSnapshot: null,
        simRunning: false,
        selectedMcuId: null,
        hardwareRealism: createDefaultHardwareRealismConfig(),
        onSelectMcuId: () => {},
        onUpdateComponentProperties: () => {},
        onUploadMcuFirmware: () => {},
        onClearMcuSerial: () => {},
        onHardResetMcu: () => {},
        onUpdateHardwareRealism: () => {},
        onOpenSimCanvas: () => {},
        onLoadCircuitPreset: () => {},
        onStatus: () => {},
      })
    );

    expect(html).toContain('data-testid="hardware-lab-view"');
    expect(html).toContain('data-testid="hardware-libraries-panel"');
    expect(html).toContain('data-testid="hardware-libraries-tab"');
    // Left library sidebar AND right C++ sketch editor appear simultaneously
    expect(html).toContain('Servo');
    expect(html).toContain('void setup()');
    expect(html).toContain('void loop()');
    const libIdx = html.indexOf('data-testid="hardware-libraries-panel"');
    const editorIdx = html.indexOf('void setup()');
    expect(libIdx).toBeGreaterThan(-1);
    expect(editorIdx).toBeGreaterThan(libIdx);
    // Still keeps Hardware context focused without 2D/SPICE/Realism clutter
    expect(html).not.toContain('2D Circuit');
    expect(html).not.toContain('hardware-open-pcb-btn');
    expect(html).not.toContain('Realism');
  });

  it('renders PCB Studio separately in header and mounts SPICE Analysis Toolbar inside the 2D/3D editor', () => {
    installMockWindow();
    const appHtml = renderToStaticMarkup(React.createElement(App));
    expect(appHtml).toContain('data-testid="header-open-pcb-btn"');
    expect(appHtml).toContain('PCB Studio');
    expect(appHtml).toContain('data-testid="spice-analysis-toolbar"');

    const analogPreset =
      CIRCUIT_PRESETS.find((p) => p.id === 'elec_spice_ce_amp') ?? CIRCUIT_PRESETS[0];

    const embeddedHtml = renderToStaticMarkup(
      React.createElement(SpicePcbWorkbenchModal, {
        embedded: true,
        open: true,
        initialTab: 'validation',
        circuitName: analogPreset.title,
        components: analogPreset.data.components,
        connections: analogPreset.data.connections,
        onClose: () => {},
      })
    );

    expect(embeddedHtml).toContain('data-testid="spice-pcb-workbench-modal"');
    expect(embeddedHtml).toContain('SPICE &amp; PCB Studio');
    expect(embeddedHtml).toContain('Step 1 · Check &amp; ERC');
    expect(embeddedHtml).toContain('Step 2 · SPICE Sweep');
    expect(embeddedHtml).toContain('Step 3 · Yield');
    expect(embeddedHtml).toContain('Step 4 · 2-Layer PCB');
    expect(embeddedHtml).toContain('data-testid="workbench-next-step-btn"');
    expect(embeddedHtml).toContain('Next: Simulate SPICE');
    expect(embeddedHtml).toContain('Step 1 · Verify electrical connections');
    // Embedded main workspace renders without modal close button
    expect(embeddedHtml).not.toContain('data-testid="workbench-close-btn"');
  });
});
