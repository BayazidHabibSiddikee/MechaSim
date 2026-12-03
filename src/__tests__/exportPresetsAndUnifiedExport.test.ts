import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BUILTIN_EXPORT_PRESETS,
  EXPORT_PRESETS_STORAGE_KEY,
  buildBomJsonArtifact,
  deleteNamedExportPreset,
  filterExportPresets,
  getPngExportOptionsForPreset,
  loadNamedExportPresets,
  saveNamedExportPreset,
} from '../utils/exportPresets';
import { buildStandaloneSvgForExport } from '../utils/exportPng';
import { EcadInteropModal } from '../components/EcadInteropModal';
import {
  buildAcceptStringFromAddons,
  createDefaultEnabledAddons,
} from '../core/workspace/workspaceSettings';
import { CircuitComponent, CircuitConnection } from '../types/circuit';

function installMockLocalStorage() {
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
  return store;
}

const TEST_COMPONENTS: CircuitComponent[] = [
  {
    id: 'v1',
    type: 'dc_supply',
    name: '24V PSU',
    x: 80,
    y: 120,
    width: 60,
    height: 60,
    rotation: 0,
    properties: { voltage: 24 },
  },
  {
    id: 'r1',
    type: 'resistor',
    name: 'R_Load',
    x: 220,
    y: 120,
    width: 64,
    height: 32,
    rotation: 0,
    properties: { resistance_ohm: 470 },
  },
];

const TEST_CONNECTIONS: CircuitConnection[] = [
  {
    id: 'w1',
    from_component: 'v1',
    from_port: '+',
    to_component: 'r1',
    to_port: '1',
    points: [],
  },
];

describe('Named Export Presets & Unified Import/Export Hub', () => {
  afterEach(() => {
    delete (globalThis as unknown as { window?: unknown }).window;
  });

  it('ships Web-Friendly, Print-HighRes, BOM-Only, and KiCad Complete built-in presets', () => {
    const presets = loadNamedExportPresets();
    const names = presets.map((p) => p.name);
    expect(names).toContain('Web-Friendly');
    expect(names).toContain('Print-HighRes');
    expect(names).toContain('BOM-Only');
    expect(names).toContain('KiCad Complete');

    const web = BUILTIN_EXPORT_PRESETS.find((p) => p.name === 'Web-Friendly')!;
    expect(getPngExportOptionsForPreset(web.settings)).toEqual({
      scale: 2,
      maxDimension: 4096,
      backgroundColor: '#FFFFFF',
    });

    const printHi = BUILTIN_EXPORT_PRESETS.find((p) => p.name === 'Print-HighRes')!;
    expect(getPngExportOptionsForPreset(printHi.settings)).toEqual({
      scale: 4,
      maxDimension: 6144,
      backgroundColor: '#F8FAFC',
    });
    expect(printHi.settings.includeSchematic).toBe(true);
    expect(printHi.settings.includeBom).toBe(true);
    expect(printHi.settings.includeNetlist).toBe(true);

    const bomOnly = BUILTIN_EXPORT_PRESETS.find((p) => p.name === 'BOM-Only')!;
    expect(bomOnly.settings.primaryTarget).toBe('bom_csv');
    expect(bomOnly.settings.includeBom).toBe(true);
    expect(bomOnly.settings.includeSchematic).toBe(false);
    expect(bomOnly.settings.includeNetlist).toBe(false);
    expect(bomOnly.settings.includePcbCam).toBe(false);
  });

  it('saves, persists, updates, and deletes custom Named Export Presets in localStorage', () => {
    const store = installMockLocalStorage();
    const initial = loadNamedExportPresets();

    const customSettings = {
      ...initial[0].settings,
      primaryTarget: 'kicad_pcb' as const,
      includeBom: true,
      includePcbCam: true,
      pngScale: 'print_4x' as const,
      pngBackground: 'transparent' as const,
      bomFormat: 'json' as const,
    };

    const savedRes = saveNamedExportPreset(initial, 'Lab Report', customSettings);
    expect(savedRes.replaced).toBe(false);
    expect(savedRes.savedPreset.name).toBe('Lab Report');
    expect(savedRes.savedPreset.builtIn).toBe(false);
    expect(store.get(EXPORT_PRESETS_STORAGE_KEY)).toContain('Lab Report');

    // Reload from localStorage
    const reloaded = loadNamedExportPresets();
    const found = reloaded.find((p) => p.name === 'Lab Report');
    expect(found).toBeDefined();
    expect(found?.settings.pngBackground).toBe('transparent');
    expect(found?.settings.bomFormat).toBe('json');

    // Updating an existing custom preset by name replaces settings cleanly
    const updatedRes = saveNamedExportPreset(reloaded, 'Lab Report', {
      ...customSettings,
      pngScale: 'standard_1x',
    });
    expect(updatedRes.replaced).toBe(true);
    expect(
      loadNamedExportPresets().find((p) => p.name === 'Lab Report')?.settings.pngScale
    ).toBe('standard_1x');

    // Deleting custom preset leaves built-in presets intact
    const afterDelete = deleteNamedExportPreset(updatedRes.presets, savedRes.savedPreset.id);
    expect(afterDelete.some((p) => p.name === 'Lab Report')).toBe(false);
    expect(afterDelete.some((p) => p.name === 'Web-Friendly')).toBe(true);
  });

  it('supports transparent PNG export background and structured JSON BOM generation', () => {
    const transparentSvg = buildStandaloneSvgForExport('<svg><rect/></svg>', 400, 300, 'transparent');
    expect(transparentSvg).not.toContain('data-export-bg="true"');

    const jsonBom = buildBomJsonArtifact(TEST_COMPONENTS, 'Preset Bench');
    const parsed = JSON.parse(jsonBom) as {
      circuitName: string;
      totalComponents: number;
      itemizedParts: Array<{ name: string }>;
    };
    expect(parsed.circuitName).toBe('Preset Bench');
    expect(parsed.totalComponents).toBe(2);
    expect(parsed.itemizedParts[0].name).toBe('24V PSU');
  });

  it('renders Named Export Presets, KiCad PCB option, and 1-click quick exports inside EcadInteropModal', () => {
    const html = renderToStaticMarkup(
      React.createElement(EcadInteropModal, {
        open: true,
        initialTab: 'export',
        circuitName: 'Solenoid Bench',
        components: TEST_COMPONENTS,
        connections: TEST_CONNECTIONS,
        onClose: () => {},
        onImportCircuit: () => {},
        onExportCt: () => {},
        onExportPrj: () => {},
        onExportSvg: () => {},
        onExportPng: () => {},
        onExportLogs: () => {},
      })
    );

    expect(html).toContain('data-testid="export-presets-bar"');
    expect(html).toContain('Web-Friendly');
    expect(html).toContain('Print-HighRes');
    expect(html).toContain('BOM-Only');
    expect(html).toContain('KiCad Complete');
    expect(html).toContain('data-testid="export-preset-name-input"');
    expect(html).toContain('data-testid="export-preset-save-btn"');
    expect(html).toContain('data-testid="export-preset-bundle-btn"');
    expect(html).toContain('data-testid="ecad-format-kicad-pcb"');
    expect(html).toContain('data-testid="ecad-format-bom"');
    expect(html).toContain('data-testid="quick-export-buttons"');
    expect(html).toContain('data-testid="export-presets-dropdown-trigger"');
    expect(html).toContain('Export Presets:');
    expect(html).toContain('data-testid="quick-export-svg-btn"');
    expect(html).toContain('data-testid="quick-export-png-btn"');
    expect(html).toContain('data-testid="quick-export-bom-btn"');
    expect(html).toContain('data-testid="quick-export-gerber-btn"');
  });

  it('filters built-in and saved named presets and renders a search bar inside the Export Presets dropdown', () => {
    installMockLocalStorage();
    const saved = saveNamedExportPreset(loadNamedExportPresets(), 'Thesis Final PDF', {
      ...BUILTIN_EXPORT_PRESETS[1].settings,
      pngScale: 'print_4x',
    });

    // Filtering by preset name, format/summary, and custom tag
    expect(filterExportPresets(saved.presets, '').length).toBe(saved.presets.length);
    expect(filterExportPresets(saved.presets, 'thesis').map((p) => p.name)).toEqual([
      'Thesis Final PDF',
    ]);
    expect(filterExportPresets(saved.presets, '4× print').length).toBeGreaterThanOrEqual(2);
    expect(filterExportPresets(saved.presets, 'saved').map((p) => p.name)).toEqual([
      'Thesis Final PDF',
    ]);
    expect(filterExportPresets(saved.presets, 'nonexistent_xyz')).toEqual([]);

    const openDropdownHtml = renderToStaticMarkup(
      React.createElement(EcadInteropModal, {
        open: true,
        initialTab: 'export',
        initialPresetDropdownOpen: true,
        circuitName: 'Solenoid Bench',
        components: TEST_COMPONENTS,
        connections: TEST_CONNECTIONS,
        onClose: () => {},
        onImportCircuit: () => {},
      })
    );

    expect(openDropdownHtml).toContain('data-testid="export-presets-dropdown-menu"');
    expect(openDropdownHtml).toContain('data-testid="export-preset-search-input"');
    expect(openDropdownHtml).toContain('Search saved export presets...');
    expect(openDropdownHtml).toContain('data-testid="export-preset-option-preset_web_friendly"');
    expect(openDropdownHtml).toContain(`data-testid="export-preset-option-${saved.savedPreset.id}"`);
    expect(openDropdownHtml).toContain('Thesis Final PDF');
  });

  it('includes KiCad, SPICE, and EDIF extensions in File -> Open accept string', () => {
    const accept = buildAcceptStringFromAddons(createDefaultEnabledAddons());
    expect(accept).toContain('.kicad_sch');
    expect(accept).toContain('.kicad_pcb');
    expect(accept).toContain('.cir');
    expect(accept).toContain('.edf');
    expect(accept).toContain('.ct');
  });
});
