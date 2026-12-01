import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { ProjectExplorerPanel } from '../components/ProjectExplorerPanel';
import { exportPrjArchive, importPrjArchive } from '../core/filesystem/ctFormat';
import {
  createDefaultFluidSimProject,
  setCircuitNodeThumbnail,
} from '../core/filesystem/projectStore';
import { CircuitData } from '../types/circuit';
import {
  buildCircuitThumbnailSvgMarkup,
  computeCircuitSchematicBounds,
  pngDataUrlToUint8Array,
  uint8ArrayToPngDataUrl,
} from '../utils/circuitThumbnail';

// Minimal valid 1x1 PNG bytes encoded as base64
const SAMPLE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const SAMPLE_PNG_DATA_URL = `data:image/png;base64,${SAMPLE_PNG_BASE64}`;

describe('Circuit Schematic PNG Thumbnail Preview', () => {
  it('builds fitted standalone schematic SVG markup for components, wires, and sticky notes without foreignObject', () => {
    const circuit: CircuitData = {
      name: 'Electro-Hydraulic Bench',
      mode: 'hydraulic',
      components: [
        {
          id: 'pump_1',
          type: 'gear_pump',
          name: 'Pump 1',
          x: 120,
          y: 160,
          width: 80,
          height: 60,
          rotation: 0,
          properties: {},
        },
        {
          id: 'cyl_1',
          type: 'cylinder_double',
          name: 'Cyl 1',
          x: 340,
          y: 100,
          width: 120,
          height: 60,
          rotation: 90,
          properties: {},
        },
        {
          id: 'note_1',
          type: 'sticky_note',
          name: 'Note 1',
          x: 120,
          y: 40,
          width: 140,
          height: 70,
          rotation: 0,
          properties: { title: 'Safety', text: 'Check relief pressure' },
        },
      ],
      connections: [
        {
          id: 'w1',
          from_component: 'pump_1',
          from_port: 'P',
          to_component: 'cyl_1',
          to_port: 'A',
          points: [
            { x: 160, y: 160 },
            { x: 160, y: 130 },
            { x: 370, y: 130 },
          ],
          color: '#0284c7',
        },
      ],
    };

    const bounds = computeCircuitSchematicBounds(circuit);
    expect(bounds).not.toBeNull();
    expect(bounds!.minX).toBeLessThanOrEqual(120);
    expect(bounds!.maxY).toBeGreaterThanOrEqual(220);

    const svg = buildCircuitThumbnailSvgMarkup(circuit, 192, 120);
    expect(svg).toContain('<svg');
    expect(svg).toContain('width="192"');
    expect(svg).toContain('height="120"');
    expect(svg).toContain('viewBox="0 0 192 120"');
    expect(svg).toContain('<polyline');
    expect(svg).toContain('stroke="#0284c7"');
    expect(svg).not.toContain('<foreignObject');

    // Empty schematic renders a clean fallback SVG frame
    const emptySvg = buildCircuitThumbnailSvgMarkup({
      name: 'Blank',
      mode: 'hydraulic',
      components: [],
      connections: [],
    });
    expect(emptySvg).toContain('viewBox="0 0 192 120"');
    expect(emptySvg).toContain('stroke-dasharray="4 3"');
  });

  it('round-trips PNG binary data URLs and embeds .thumbnails/<id>.png inside exported .prj archives', () => {
    const rawBytes = pngDataUrlToUint8Array(SAMPLE_PNG_DATA_URL);
    expect(rawBytes).not.toBeNull();
    expect(rawBytes![0]).toBe(0x89); // PNG magic signature byte 0
    expect(rawBytes![1]).toBe(0x50); // 'P'
    expect(rawBytes![2]).toBe(0x4e); // 'N'
    expect(rawBytes![3]).toBe(0x47); // 'G'
    expect(uint8ArrayToPngDataUrl(rawBytes!)).toBe(SAMPLE_PNG_DATA_URL);
    expect(pngDataUrlToUint8Array('data:image/jpeg;base64,abc')).toBeNull();

    let project = createDefaultFluidSimProject();
    const circuitNode = Object.values(project.nodes).find((n) => n.kind === 'circuit')!;
    const originalUpdatedAt = circuitNode.updatedAt;

    project = setCircuitNodeThumbnail(project, circuitNode.id, SAMPLE_PNG_DATA_URL);
    expect(project.nodes[circuitNode.id].thumbnailDataUrl).toBe(SAMPLE_PNG_DATA_URL);
    // Setting a thumbnail must not falsify file edit timestamps
    expect(project.nodes[circuitNode.id].updatedAt).toBe(originalUpdatedAt);

    const prjBytes = exportPrjArchive(project);
    const unzipped = unzipSync(prjBytes);
    expect(unzipped[`.thumbnails/${circuitNode.id}.png`]).toBeDefined();
    expect(unzipped[`.thumbnails/${circuitNode.id}.png`].length).toBe(rawBytes!.length);

    const reimported = importPrjArchive(prjBytes.buffer.slice(0) as ArrayBuffer, project.fileName);
    expect(reimported.nodes[circuitNode.id].thumbnailDataUrl).toBe(SAMPLE_PNG_DATA_URL);
  });

  it('renders PNG thumbnail previews in ProjectExplorerPanel with clean fallback when absent', () => {
    let project = createDefaultFluidSimProject();
    const circuits = Object.values(project.nodes).filter((n) => n.kind === 'circuit');
    expect(circuits.length).toBeGreaterThanOrEqual(2);

    const withPreview = circuits[0];
    const withoutPreview = circuits[1];
    project = setCircuitNodeThumbnail(project, withPreview.id, SAMPLE_PNG_DATA_URL);

    const noop = () => {};
    const html = renderToStaticMarkup(
      React.createElement(ProjectExplorerPanel, {
        project,
        dirtyTabIds: new Set<string>(),
        selectedCadId: null,
        onOpenCircuit: noop,
        onSelectCad: noop,
        onToggleCadVisibility: noop,
        onCreateCircuit: noop,
        onCreateFolder: noop,
        onRenameNode: noop,
        onDuplicateNode: noop,
        onDeleteNode: noop,
        onOpenCadModal: noop,
        onImportFiles: noop,
        onExportPrj: noop,
        onRenameProject: noop,
        onResetWorkspace: noop,
      })
    );

    expect(html).toContain(`data-testid="circuit-thumbnail-${withPreview.id}"`);
    expect(html).toContain(`data-testid="circuit-thumbnail-img-${withPreview.id}"`);
    expect(html).toContain(`src="${SAMPLE_PNG_DATA_URL}"`);
    expect(html).toContain('referrerPolicy="no-referrer"');
    expect(html).toContain(`${withPreview.name} schematic preview`);

    expect(html).toContain(`data-testid="circuit-thumbnail-${withoutPreview.id}"`);
    expect(html).toContain(`data-testid="circuit-thumbnail-fallback-${withoutPreview.id}"`);
    expect(html).not.toContain(`data-testid="circuit-thumbnail-img-${withoutPreview.id}"`);

    // Existing timestamps remain intact alongside the thumbnail
    expect(html).toContain(`data-testid="circuit-timestamps-${withPreview.id}"`);
    expect(html).toContain('Created At:');
    expect(html).toContain('Last Modified:');
  });
});
