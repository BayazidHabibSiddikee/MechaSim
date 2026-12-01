import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { CircuitCanvas } from '../components/CircuitCanvas';
import { PropertiesPanel } from '../components/PropertiesPanel';
import { SymbolLibraryPanel } from '../components/SymbolLibraryPanel';
import { CircuitComponent } from '../types/circuit';
import {
  PART_SNAPSHOT_STORAGE_KEY,
  PartSnapshotTemplate,
  buildPartSnapshotSpecSummary,
  buildPlacedNameForSnapshot,
  buildSnapshotThumbnailDataUri,
  createPartSnapshotFromComponent,
  decodeSnapshotSymbolId,
  encodeSnapshotSymbolId,
  loadPartSnapshotsFromStorage,
  normalizeSnapshotThumbnailSvg,
  parsePartSnapshotsJson,
  removePartSnapshot,
  savePartSnapshotsToStorage,
  upsertPartSnapshot,
} from '../utils/partSnapshots';
import { generateComponentThumbnailSvg } from '../utils/partSnapshotThumbnail';

function makeSampleResistor(resistance = 4700): CircuitComponent {
  return {
    id: 'c_res_1',
    type: 'resistor',
    name: 'R1',
    x: 120,
    y: 120,
    width: 70,
    height: 36,
    rotation: 0,
    properties: {
      resistance,
      custom_tags: 'pullup, i2c',
    },
  };
}

function makeSamplePneumaticCylinder(): CircuitComponent {
  return {
    id: 'c_pneu_cyl_1',
    type: 'pneu_cylinder_double',
    name: 'Clamp Cyl',
    x: 240,
    y: 180,
    width: 110,
    height: 60,
    rotation: 0,
    properties: {
      bore: 50,
      stroke: 250,
      mass: 8,
    },
  };
}

afterEach(() => {
  if ('window' in globalThis) {
    delete (globalThis as Record<string, unknown>).window;
  }
});

describe('Part Snapshots Utility & Reusable Library Templates', () => {
  it('captures an immutable deep-cloned property snapshot with physical spec summary and SVG thumbnail', () => {
    const comp = makeSampleResistor(4700);
    const svgThumb = generateComponentThumbnailSvg(comp);
    expect(svgThumb).toMatch(/^<svg\b[\s\S]*<\/svg>$/);
    expect(svgThumb).toContain('xmlns="http://www.w3.org/2000/svg"');

    const snap = createPartSnapshotFromComponent(
      comp,
      '4.7k I2C Pull-Up',
      'Bus pull-up',
      [],
      svgThumb
    );

    expect(snap.name).toBe('4.7k I2C Pull-Up');
    expect(snap.baseType).toBe('resistor');
    expect(snap.notes).toBe('Bus pull-up');
    expect(snap.properties.resistance).toBe(4700);
    expect(snap.properties.custom_tags).toBe('pullup, i2c');
    expect(snap.specSummary).toContain('4.7 kΩ');
    expect(snap.thumbnailSvg).toBe(svgThumb);

    const dataUri = buildSnapshotThumbnailDataUri(snap.thumbnailSvg);
    expect(dataUri).toContain('data:image/svg+xml;charset=utf-8,');

    // Mutating original component later must NOT affect saved snapshot
    comp.properties.resistance = 100;
    comp.properties.custom_tags = 'mutated';
    expect(snap.properties.resistance).toBe(4700);
    expect(snap.properties.custom_tags).toBe('pullup, i2c');
  });

  it('sanitizes and validates stored SVG thumbnail markup safely', () => {
    const rawSvgWithScript =
      '<svg viewBox="0 0 80 60"><script>alert(1)</script><rect x="0" y="0" width="80" height="60" onclick="evil()"/></svg>';
    const sanitized = normalizeSnapshotThumbnailSvg(rawSvgWithScript);
    expect(sanitized).toBeDefined();
    expect(sanitized).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(sanitized).not.toContain('<script');
    expect(sanitized).not.toContain('onclick=');

    expect(normalizeSnapshotThumbnailSvg('<div>not an svg</div>')).toBeUndefined();
    expect(normalizeSnapshotThumbnailSvg('')).toBeUndefined();
  });

  it('summarizes pneumatic cylinder and electrical specs cleanly', () => {
    const cyl = makeSamplePneumaticCylinder();
    const summary = buildPartSnapshotSpecSummary(cyl.type, cyl.properties);
    expect(summary).toContain('Bore 50 mm');
    expect(summary).toContain('Stroke 250 mm');
  });

  it('encodes and decodes virtual snapshot symbol IDs safely', () => {
    const virtualId = encodeSnapshotSymbolId('snap_abc123');
    expect(virtualId).toBe('snapshot:snap_abc123');
    expect(decodeSnapshotSymbolId(virtualId)).toBe('snap_abc123');
    expect(decodeSnapshotSymbolId('resistor')).toBeNull();
    expect(decodeSnapshotSymbolId('snapshot:')).toBeNull();
    expect(decodeSnapshotSymbolId(null)).toBeNull();
  });

  it('persists and loads valid part snapshots (including thumbnailSvg) from localStorage while ignoring corrupt entries', () => {
    const store = new Map<string, string>();
    (globalThis as Record<string, unknown>).window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
      },
    };

    const resComp = makeSampleResistor(220);
    const thumbSvg = generateComponentThumbnailSvg(resComp);
    const snap = createPartSnapshotFromComponent(
      resComp,
      '220R LED Limiter',
      undefined,
      [],
      thumbSvg
    );
    savePartSnapshotsToStorage([snap]);

    const raw = store.get(PART_SNAPSHOT_STORAGE_KEY);
    expect(raw).toBeTruthy();

    const loaded = loadPartSnapshotsFromStorage();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].id).toBe(snap.id);
    expect(loaded[0].name).toBe('220R LED Limiter');
    expect(loaded[0].properties.resistance).toBe(220);
    expect(loaded[0].thumbnailSvg).toBe(thumbSvg);

    // Filter out invalid / unknown baseType entries safely
    const sanitized = parsePartSnapshotsJson([
      loaded[0],
      { id: 'bad1', name: 'Unknown', baseType: 'nonexistent_part_xyz', properties: {} },
      { id: '', name: 'Empty', baseType: 'resistor', properties: {} },
    ]);
    expect(sanitized).toHaveLength(1);
  });

  it('supports upsert, remove, and unique placed instance naming', () => {
    const s1 = createPartSnapshotFromComponent(makeSampleResistor(4700), '4.7k Pull-Up');
    const s2 = createPartSnapshotFromComponent(makeSamplePneumaticCylinder(), '50mm Clamp Cyl');

    let list: PartSnapshotTemplate[] = [];
    list = upsertPartSnapshot(list, s1);
    list = upsertPartSnapshot(list, s2);
    expect(list.map((s) => s.id)).toEqual([s2.id, s1.id]);

    const updatedS1 = { ...s1, name: '4.7k Renamed' };
    list = upsertPartSnapshot(list, updatedS1);
    expect(list.find((s) => s.id === s1.id)?.name).toBe('4.7k Renamed');

    list = removePartSnapshot(list, s2.id);
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe(s1.id);

    const comps: Array<Pick<CircuitComponent, 'name'>> = [
      { name: '4.7k Pull-Up' },
      { name: '4.7k Pull-Up 2' },
    ];
    expect(buildPlacedNameForSnapshot('Fresh Snap', comps)).toBe('Fresh Snap');
    expect(buildPlacedNameForSnapshot('4.7k Pull-Up', comps)).toBe('4.7k Pull-Up 3');
  });

  it('renders Save Part Snapshot button in PropertiesPanel when handler is provided', () => {
    const comp = makeSampleResistor(4700);

    const htmlWithSave = renderToStaticMarkup(
      React.createElement(PropertiesPanel, {
        component: comp,
        connection: null,
        simRunning: false,
        onUpdateField: () => {},
        onUpdateProperty: () => {},
        onUpdateProperties: () => {},
        onToggleActuation: () => {},
        onRotate: () => {},
        onDelete: () => {},
        onSavePartSnapshot: () => {},
      })
    );
    expect(htmlWithSave).toContain('data-testid="save-part-snapshot-btn"');
    expect(htmlWithSave).toContain('Snapshot');

    const htmlWithoutSave = renderToStaticMarkup(
      React.createElement(PropertiesPanel, {
        component: comp,
        connection: null,
        simRunning: false,
        onUpdateField: () => {},
        onUpdateProperty: () => {},
        onUpdateProperties: () => {},
        onToggleActuation: () => {},
        onRotate: () => {},
        onDelete: () => {},
      })
    );
    expect(htmlWithoutSave).not.toContain('data-testid="save-part-snapshot-btn"');
  });

  it('renders Saved Part Snapshots with stored SVG thumbnail in SymbolLibraryPanel scoped by activeDomain and simRunning state', () => {
    const resComp = makeSampleResistor(4700);
    const resSnap = createPartSnapshotFromComponent(
      resComp,
      '4.7k I2C Pull-Up',
      undefined,
      [],
      generateComponentThumbnailSvg(resComp)
    );
    // Snapshot without stored thumbnailSvg verifies live SymbolGraphic fallback
    const pneuSnap = createPartSnapshotFromComponent(
      makeSamplePneumaticCylinder(),
      '50mm Clamp Cylinder'
    );

    const electricalHtml = renderToStaticMarkup(
      React.createElement(SymbolLibraryPanel, {
        activeTool: 'select',
        onSelectTool: () => {},
        activeSymbolId: encodeSnapshotSymbolId(resSnap.id),
        onSelectSymbol: () => {},
        onStartSymbolDrag: () => {},
        activeDomain: 'electrical',
        partSnapshots: [resSnap, pneuSnap],
        onDeletePartSnapshot: () => {},
        simRunning: false,
      })
    );

    expect(electricalHtml).toContain('data-testid="saved-part-snapshots-section"');
    expect(electricalHtml).toContain('Saved Part Snapshots');
    expect(electricalHtml).toContain(`data-testid="part-snapshot-card-${resSnap.id}"`);
    expect(electricalHtml).toContain(`data-testid="part-snapshot-thumbnail-${resSnap.id}"`);
    expect(electricalHtml).toContain('data:image/svg+xml;charset=utf-8,');
    expect(electricalHtml).toContain(`data-symbol-id="snapshot:${resSnap.id}"`);
    expect(electricalHtml).toContain(`data-testid="delete-part-snapshot-${resSnap.id}"`);
    expect(electricalHtml).toContain('4.7k I2C Pull-Up');
    expect(electricalHtml).toContain('4.7 kΩ');
    // Pneumatic cylinder snapshot should be filtered out in electrical domain
    expect(electricalHtml).not.toContain(`part-snapshot-card-${pneuSnap.id}`);

    const simRunningHtml = renderToStaticMarkup(
      React.createElement(SymbolLibraryPanel, {
        activeTool: 'select',
        onSelectTool: () => {},
        activeSymbolId: null,
        onSelectSymbol: () => {},
        activeDomain: 'all',
        partSnapshots: [resSnap, pneuSnap],
        simRunning: true,
      })
    );

    expect(simRunningHtml).toContain(`part-snapshot-card-${resSnap.id}`);
    expect(simRunningHtml).toContain(`part-snapshot-thumbnail-${resSnap.id}`);
    expect(simRunningHtml).toContain(`part-snapshot-card-${pneuSnap.id}`);
    expect(simRunningHtml).toContain(`part-snapshot-fallback-svg-${pneuSnap.id}`);
    expect(simRunningHtml).not.toContain('Drag onto canvas to place');
  });

  it('renders CircuitCanvas placement HUD and App shell cleanly with active snapshot override', () => {
    const resSnap = createPartSnapshotFromComponent(makeSampleResistor(4700), '4.7k I2C Pull-Up');
    const svgRef = React.createRef<SVGSVGElement>();
    const canvasHtml = renderToStaticMarkup(
      React.createElement(CircuitCanvas, {
        components: [],
        connections: [],
        selectedCompId: null,
        selectedConnId: null,
        activeTool: 'place',
        activeSymbolId: encodeSnapshotSymbolId(resSnap.id),
        activeSymbolOverride: {
          symbolId: encodeSnapshotSymbolId(resSnap.id),
          baseType: resSnap.baseType,
          name: resSnap.name,
          properties: resSnap.properties,
        },
        simSnapshot: null,
        simRunning: false,
        zoom: 1,
        pan: { x: 0, y: 0 },
        svgRef,
        onZoomChange: () => {},
        onPanChange: () => {},
        onCursorMove: () => {},
        onSelectComp: () => {},
        onSelectConn: () => {},
        onPlaceSymbol: () => {},
        onMoveCompLive: () => {},
        onCommitMove: () => {},
        onResizeCompLive: () => {},
        onCommitResize: () => {},
        onCreateWire: () => {},
        onDeleteComp: () => {},
        onDeleteConn: () => {},
        onRotateComp: () => {},
        onToggleActuation: () => {},
      })
    );

    expect(canvasHtml).toContain('4.7k I2C Pull-Up');

    const appHtml = renderToStaticMarkup(React.createElement(App));
    expect(appHtml).toContain('data-testid="circuit-canvas"');
  });
});
