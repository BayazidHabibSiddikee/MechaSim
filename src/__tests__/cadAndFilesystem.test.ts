import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { importCadFile } from '../core/cad/cadImporter';
import {
  generateSampleFreeCadFile,
  generateSampleFusion360File,
  generateSampleSolidWorksFile,
  generateSampleStepFile,
} from '../core/cad/sampleCadGenerator';
import { parseDxfText, parseIgesText } from '../core/cad/stepParser';
import {
  exportPrjArchive,
  importPrjArchive,
  parseCtFile,
  serializeCtFile,
} from '../core/filesystem/ctFormat';
import {
  DEFAULT_FOLDER_IDS,
  MAX_RECENT_CIRCUITS,
  addCadAssetNode,
  clearRecentCircuits,
  createCircuitNode,
  createDefaultFluidSimProject,
  createFolderNode,
  deleteFsNode,
  duplicateFsNode,
  getAllCadModels,
  getRecentCircuitNodes,
  recordRecentCircuit,
  renameFsNode,
} from '../core/filesystem/projectStore';
import { ProjectExplorerPanel } from '../components/ProjectExplorerPanel';
import { CIRCUIT_PRESETS } from '../presets/circuits';

describe('CAD File Importer (FreeCAD, Fusion 360, SolidWorks, STEP/IGES/DXF)', () => {
  it('imports native FreeCAD (.FCStd) archive with Document.xml tree and mesh triangles', async () => {
    const buf = generateSampleFreeCadFile();
    const model = await importCadFile('hydraulic_manifold.FCStd', buf);

    expect(model.format).toBe('fcstd');
    expect(model.sourceApp).toBe('freecad');
    expect(model.metadata.software).toContain('FreeCAD');
    expect(model.metadata.triangleCount).toBeGreaterThan(0);
    expect(model.assemblyTree.length).toBeGreaterThanOrEqual(4);
    expect(model.metadata.boundingBox.size[0]).toBeGreaterThan(0);
  });

  it('imports Autodesk Fusion 360 (.f3d) archive with Manifest, DesignTree and geometry', async () => {
    const buf = generateSampleFusion360File();
    const model = await importCadFile('actuator_clevis.f3d', buf);

    expect(model.format).toBe('f3d');
    expect(model.sourceApp).toBe('fusion360');
    expect(model.metadata.software).toContain('Fusion 360');
    expect(model.metadata.triangleCount).toBeGreaterThan(0);
    expect(model.assemblyTree.length).toBeGreaterThanOrEqual(4);
    expect(model.metadata.boundingBox.size[1]).toBeGreaterThan(0);
  });

  it('imports SolidWorks (.sldprt) OLE2 compound binary container with FeatureManager metadata', async () => {
    const buf = generateSampleSolidWorksFile();
    const model = await importCadFile('cylinder_housing.sldprt', buf);

    expect(model.format).toBe('sldprt');
    expect(model.sourceApp).toBe('solidworks');
    expect(model.metadata.software).toContain('SOLIDWORKS');
    expect(model.metadata.version).toContain('SOLIDWORKS');
    expect(model.metadata.triangleCount).toBeGreaterThan(0);
    expect(model.assemblyTree.length).toBeGreaterThan(0);
  });

  it('imports ISO 10303-21 STEP (.step) solid with tessellated faces and crisp edges', async () => {
    const buf = generateSampleStepFile();
    const model = await importCadFile('valve_block_iso4401.step', buf);

    expect(model.format).toBe('step');
    expect(model.metadata.schema).toContain('AUTOMOTIVE_DESIGN');
    expect(model.metadata.triangleCount).toBeGreaterThan(0);
    expect(model.metadata.edgeCount).toBeGreaterThan(0);
    expect(model.assemblyTree.some((n) => n.name.includes('Valve_Subplate_Body'))).toBe(true);
  });

  it('parses IGES 5.3 line entities and AutoCAD DXF LINE/3DFACE geometry', () => {
    const padIgesLine = (body: string, col65to72: string, sec: string, seq: number) =>
      body.padEnd(64, ' ') + col65to72.padStart(8, ' ') + sec + String(seq).padStart(7, ' ');

    const igesSample = [
      padIgesLine('SolidWorks IGES Export', '', 'S', 1),
      padIgesLine('1H,,1H;,10Hvalve.igs,10HSolidWorks;', '', 'G', 1),
      padIgesLine('     110       1       0       0       0       0       0       0', '00000000', 'D', 1),
      padIgesLine('     110       0       0       1       0', '', 'D', 2),
      padIgesLine('110,0.0,0.0,0.0,100.0,50.0,0.0;', '1', 'P', 1),
      padIgesLine('S      1G      1D      2P      1', '', 'T', 1),
    ].join('\n');

    const igesRes = parseIgesText(igesSample);
    expect(igesRes.meshes.length).toBeGreaterThan(0);
    expect(igesRes.meshes[0].edgePositions?.length ?? 0).toBeGreaterThanOrEqual(6);

    const dxfSample = [
      '0', 'SECTION', '2', 'ENTITIES',
      '0', 'LINE', '8', '0', '10', '0', '20', '0', '30', '0', '11', '80', '21', '40', '31', '0',
      '0', '3DFACE', '8', '0',
      '10', '0', '20', '0', '30', '0',
      '11', '50', '21', '0', '31', '0',
      '12', '50', '22', '50', '32', '0',
      '13', '0', '23', '50', '33', '0',
      '0', 'ENDSEC', '0', 'EOF',
    ].join('\n');

    const dxfRes = parseDxfText(dxfSample);
    expect(dxfRes.meshes.length).toBeGreaterThan(0);
    expect(dxfRes.meshes[0].positions.length).toBeGreaterThanOrEqual(9);
  });
});

describe('FluidSIM Filesystem (.ct, .prj Archive & Project Tree Store)', () => {
  it('round-trips modern FluidSIM-CT JSON .ct files cleanly', () => {
    const preset = CIRCUIT_PRESETS[0];
    const ctText = serializeCtFile(preset.data);
    const parsed = parseCtFile(ctText, 'basic_hydraulic.ct');

    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.components.length).toBe(preset.data.components.length);
      expect(parsed.data.connections.length).toBe(preset.data.connections.length);
      expect(parsed.data.mode).toBe(preset.mode);
    }
  });

  it('imports legacy Festo FluidSIM INI ASCII .ct circuit files', () => {
    const legacyIni = `
[FluidSIM]
Version=4.2
Mode=hydraulic

[Component 1]
ID=p1
Type=HydraulicPump
Name=Main Pump
X=100
Y=260

[Component 2]
ID=t1
Type=Tank
Name=Reservoir
X=100
Y=360

[Component 3]
ID=c1
Type=DoubleActingCylinder
Name=Actuator A
X=340
Y=160

[Connection 1]
From=t1
From_Port=T
To=p1
To_Port=T
`;
    const parsed = parseCtFile(legacyIni, 'legacy_press.ct');
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.mode).toBe('hydraulic');
      expect(parsed.data.components.map((c) => c.type)).toEqual([
        'gear_pump',
        'tank',
        'cylinder_double',
      ]);
      expect(parsed.data.connections).toHaveLength(1);
      expect(parsed.formatNote).toContain('Festo FluidSIM');
    }
  });

  it('supports pure project tree CRUD and full .prj ZIP archive export/import round-trip', async () => {
    let project = createDefaultFluidSimProject();
    expect(Object.keys(project.nodes).length).toBeGreaterThan(5);

    // Create subfolder
    const folderRes = createFolderNode(project, 'Lab_Experiments', DEFAULT_FOLDER_IDS.circuits);
    project = folderRes.project;
    expect(project.nodes[folderRes.nodeId].kind).toBe('folder');

    // Create new .ct circuit inside subfolder
    const ctRes = createCircuitNode(
      project,
      'press_control',
      CIRCUIT_PRESETS[0].data,
      folderRes.nodeId
    );
    project = ctRes.project;
    expect(project.nodes[ctRes.nodeId].name).toBe('press_control.ct');

    // Rename & duplicate circuit
    project = renameFsNode(project, ctRes.nodeId, 'press_control_v2.ct');
    expect(project.nodes[ctRes.nodeId].name).toBe('press_control_v2.ct');

    const dupRes = duplicateFsNode(project, ctRes.nodeId);
    project = dupRes.project;
    expect(dupRes.newNodeId).not.toBeNull();

    // Add an imported FreeCAD model to CAD Models/
    const cadModel = await importCadFile('hydraulic_manifold.FCStd', generateSampleFreeCadFile());
    const cadRes = addCadAssetNode(project, cadModel, DEFAULT_FOLDER_IDS.cad);
    project = cadRes.project;
    expect(getAllCadModels(project)).toHaveLength(1);

    // Export to .prj ZIP archive & re-import
    const prjBytes = exportPrjArchive(project);
    const prjBuffer = prjBytes.buffer.slice(
      prjBytes.byteOffset,
      prjBytes.byteOffset + prjBytes.byteLength
    ) as ArrayBuffer;
    const restored = importPrjArchive(prjBuffer, 'Hydraulics_Lab.prj');

    expect(restored.name).toBe(project.name);
    expect(restored.nodes[ctRes.nodeId]?.name).toBe('press_control_v2.ct');
    expect(restored.nodes[ctRes.nodeId]?.circuitData?.components.length).toBe(
      CIRCUIT_PRESETS[0].data.components.length
    );
    expect(getAllCadModels(restored)).toHaveLength(1);
    expect(getAllCadModels(restored)[0].fileName).toBe('hydraulic_manifold.FCStd');

    // Recursive folder deletion removes subfolder + children
    const afterDelete = deleteFsNode(restored, folderRes.nodeId);
    expect(afterDelete.nodes[folderRes.nodeId]).toBeUndefined();
    expect(afterDelete.nodes[ctRes.nodeId]).toBeUndefined();
  });

  it('tracks and caps Recent Files to the last 5 opened circuits in ProjectExplorerPanel', () => {
    let project = createDefaultFluidSimProject();
    expect(MAX_RECENT_CIRCUITS).toBe(5);

    const circuitIds = Object.values(project.nodes)
      .filter((n) => n.kind === 'circuit')
      .map((n) => n.id);
    expect(circuitIds.length).toBeGreaterThanOrEqual(7);

    // Open 7 circuits in sequence -> retains only the last 5, newest-first
    const openedOrder = circuitIds.slice(0, 7);
    for (const id of openedOrder) {
      project = recordRecentCircuit(project, id);
    }

    expect(project.recentCircuitIds).toEqual(openedOrder.slice(-5).reverse());
    expect(getRecentCircuitNodes(project)).toHaveLength(5);

    // Reopening an older item in the recent list promotes it to the top without duplicating
    const promotedId = openedOrder[3];
    project = recordRecentCircuit(project, promotedId);
    expect(project.recentCircuitIds?.[0]).toBe(promotedId);
    expect(project.recentCircuitIds).toHaveLength(5);

    // Deleting a circuit node removes it from Recent Files cleanly
    project = deleteFsNode(project, promotedId);
    expect(project.recentCircuitIds).not.toContain(promotedId);
    expect(getRecentCircuitNodes(project)).toHaveLength(4);

    // Render ProjectExplorerPanel with Recent Files section
    const html = renderToStaticMarkup(
      React.createElement(ProjectExplorerPanel, {
        project,
        dirtyTabIds: new Set<string>(),
        selectedCadId: null,
        onOpenCircuit: () => {},
        onSelectCad: () => {},
        onToggleCadVisibility: () => {},
        onCreateCircuit: () => {},
        onCreateFolder: () => {},
        onRenameNode: () => {},
        onDuplicateNode: () => {},
        onDeleteNode: () => {},
        onOpenCadModal: () => {},
        onImportFiles: () => {},
        onExportPrj: () => {},
        onRenameProject: () => {},
        onResetWorkspace: () => {},
        onClearRecentFiles: () => {},
      })
    );

    expect(html).toContain('data-testid="recent-files-section"');
    expect(html).toContain('Recent Files');
    expect(html).toContain('4/5');
    expect(html).toContain('data-testid="clear-recent-files-btn"');
    for (const id of project.recentCircuitIds ?? []) {
      expect(html).toContain(`data-testid="recent-file-${id}"`);
    }

    // Clearing recent circuits renders empty hint without breaking legacy fallback
    const cleared = clearRecentCircuits(project);
    expect(getRecentCircuitNodes(cleared)).toEqual([]);
    const clearedHtml = renderToStaticMarkup(
      React.createElement(ProjectExplorerPanel, {
        project: cleared,
        dirtyTabIds: new Set<string>(),
        selectedCadId: null,
        onOpenCircuit: () => {},
        onSelectCad: () => {},
        onToggleCadVisibility: () => {},
        onCreateCircuit: () => {},
        onCreateFolder: () => {},
        onRenameNode: () => {},
        onDuplicateNode: () => {},
        onDeleteNode: () => {},
        onOpenCadModal: () => {},
        onImportFiles: () => {},
        onExportPrj: () => {},
        onRenameProject: () => {},
        onResetWorkspace: () => {},
        onClearRecentFiles: () => {},
      })
    );
    expect(clearedHtml).toContain('No recent circuits opened yet.');
  });
});
