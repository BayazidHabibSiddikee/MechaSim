import { afterEach, describe, expect, it } from 'vitest';
import {
  AUTO_SAVE_INTERVAL_MAX_MS,
  AUTO_SAVE_INTERVAL_MIN_MS,
  FILE_SYSTEM_ADDONS,
  HEAT_MAP_ELEC_CURRENT_MAX,
  HEAT_MAP_ELEC_CURRENT_MIN,
  HEAT_MAP_HYD_PRESSURE_MAX,
  HEAT_MAP_HYD_PRESSURE_MIN,
  HEAT_MAP_PNEU_PRESSURE_MAX,
  HEAT_MAP_PNEU_PRESSURE_MIN,
  LEFT_PANEL_DEFAULT,
  LEFT_PANEL_MAX,
  LEFT_PANEL_MIN,
  RIGHT_PANEL_DEFAULT,
  RIGHT_PANEL_MAX,
  RIGHT_PANEL_MIN,
  UI_THEMES,
  buildAcceptStringFromAddons,
  clampAutoSaveIntervalMs,
  clampPanelWidth,
  createDefaultEnabledAddons,
  createDefaultHeatMapConfig,
  createDefaultWorkspaceSettings,
  createProjectSnapshot,
  deleteProjectSnapshot,
  loadProjectSnapshots,
  loadWorkspaceSettings,
  resolveFileSupportStatus,
  sanitizeWorkspaceSettings,
  saveWorkspaceSettings,
} from '../core/workspace/workspaceSettings';
import { createDefaultFluidSimProject } from '../core/filesystem/projectStore';
import { parseCtFile } from '../core/filesystem/ctFormat';
import {
  DEFAULT_KEYBINDINGS,
  resolveTriggeredShortcut,
} from '../core/workspace/keyboardShortcuts';

function installMockWindowStorage() {
  const store = new Map<string, string>();
  const mockLocalStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
  };
  (globalThis as unknown as { window?: unknown }).window = {
    localStorage: mockLocalStorage,
  };
  return store;
}

describe('Workspace Settings, Resizable Panels, 6 UI Themes & File System Add-ons', () => {
  afterEach(() => {
    delete (globalThis as unknown as { window?: unknown }).window;
  });

  it('exposes all 6 distinct UI themes including Black Brown White (brown)', () => {
    const ids = UI_THEMES.map((t) => t.id);
    expect(ids).toEqual(['dark', 'white', 'skyblue', 'green', 'pink', 'brown']);
    expect(UI_THEMES.find((t) => t.id === 'white')?.isLight).toBe(true);
    expect(UI_THEMES.find((t) => t.id === 'dark')?.isLight).toBe(false);
    const brownTheme = UI_THEMES.find((t) => t.id === 'brown');
    expect(brownTheme?.label).toBe('Black Brown White');
    expect(brownTheme?.swatchBg).toBe('#000000');
    expect(brownTheme?.swatchText).toBe('#FFFFFF');
    expect(sanitizeWorkspaceSettings({ uiTheme: 'brown' }).uiTheme).toBe('brown');
  });

  it('clamps left and right resizable panel widths within strict bounds and rejects NaN', () => {
    expect(clampPanelWidth(100, LEFT_PANEL_MIN, LEFT_PANEL_MAX)).toBe(LEFT_PANEL_MIN);
    expect(clampPanelWidth(900, LEFT_PANEL_MIN, LEFT_PANEL_MAX)).toBe(LEFT_PANEL_MAX);
    expect(clampPanelWidth(334.6, RIGHT_PANEL_MIN, RIGHT_PANEL_MAX)).toBe(335);
    expect(clampPanelWidth(Number.NaN, RIGHT_PANEL_MIN, RIGHT_PANEL_MAX)).toBe(RIGHT_PANEL_MIN);
  });

  it('sanitizes persisted settings and keeps required core add-on enabled', () => {
    const sanitized = sanitizeWorkspaceSettings({
      uiTheme: 'invalid_theme',
      leftPanelOpen: false,
      leftPanelWidth: 50,
      rightPanelOpen: true,
      rightPanelWidth: 9999,
      defaultGridSize: 99,
      fileSettings: {
        defaultCircuitFormat: '.fct',
        autoSaveIntervalMs: 10,
        storageBackend: 'unknown_backend',
        cadDefaultUnits: 'in',
      },
      enabledAddons: {
        native_ct_prj: false,
        festo_legacy_ct: false,
        cad_mesh_exchange: false,
      },
    });

    expect(sanitized.uiTheme).toBe('white');
    expect(sanitized.leftPanelOpen).toBe(false);
    expect(sanitized.leftPanelWidth).toBe(LEFT_PANEL_MIN);
    expect(sanitized.rightPanelWidth).toBe(RIGHT_PANEL_MAX);
    expect(sanitized.defaultGridSize).toBe(20);
    expect(sanitized.fileSettings.defaultCircuitFormat).toBe('.fct');
    expect(sanitized.fileSettings.autoSaveIntervalMs).toBe(200);
    expect(sanitized.fileSettings.storageBackend).toBe('indexeddb');
    expect(sanitized.fileSettings.cadDefaultUnits).toBe('in');
    // Required core module stays active
    expect(sanitized.enabledAddons.native_ct_prj).toBe(true);
    expect(sanitized.enabledAddons.festo_legacy_ct).toBe(false);
    expect(sanitized.enabledAddons.cad_mesh_exchange).toBe(false);
  });

  it('gates extensions cleanly via resolveFileSupportStatus and buildAcceptStringFromAddons', () => {
    const addons = createDefaultEnabledAddons();
    expect(resolveFileSupportStatus('manifold.FCStd', addons).supported).toBe(true);
    expect(resolveFileSupportStatus('legacy.fct', addons).supported).toBe(true);
    expect(resolveFileSupportStatus('bracket.stl', addons).supported).toBe(true);
    expect(resolveFileSupportStatus('trace.csv', addons).supported).toBe(true);

    addons.festo_legacy_ct = false;
    addons.cad_mesh_exchange = false;
    addons.cad_brep_adapters = false;
    addons.telemetry_data_export = false;

    const fctGate = resolveFileSupportStatus('legacy.fct', addons);
    expect(fctGate.supported).toBe(false);
    expect(fctGate.requiredAddon?.id).toBe('festo_legacy_ct');

    const stlGate = resolveFileSupportStatus('bracket.stl', addons);
    expect(stlGate.supported).toBe(false);
    expect(stlGate.requiredAddon?.id).toBe('cad_mesh_exchange');

    const stepGate = resolveFileSupportStatus('manifold.step', addons);
    expect(stepGate.supported).toBe(false);
    expect(stepGate.requiredAddon?.id).toBe('cad_brep_adapters');

    const csvGate = resolveFileSupportStatus('trace.csv', addons);
    expect(csvGate.supported).toBe(false);
    expect(csvGate.requiredAddon?.id).toBe('telemetry_data_export');

    // Core .ct and .prj remain supported
    expect(resolveFileSupportStatus('main.ct', addons).supported).toBe(true);
    expect(resolveFileSupportStatus('lab.prj', addons).supported).toBe(true);

    const accept = buildAcceptStringFromAddons(addons);
    expect(accept).toContain('.ct');
    expect(accept).not.toContain('.stl');
    expect(accept).not.toContain('.fcstd');
  });

  it('gates legacy Festo ASCII .ct parsing when festo_legacy_ct add-on is disabled', () => {
    const festoAscii = `[FluidSIM]
Version=4.2
[Component 1]
Type=Pump
X=100
Y=200
Name=P1
`;
    const parsedAllowed = parseCtFile(festoAscii, 'legacy.ct', { allowLegacyFesto: true });
    expect(parsedAllowed.ok).toBe(true);

    const parsedBlocked = parseCtFile(festoAscii, 'legacy.ct', { allowLegacyFesto: false });
    expect(parsedBlocked.ok).toBe(false);
    if (!parsedBlocked.ok) {
      expect(parsedBlocked.error).toContain('Legacy Festo ASCII');
    }
  });

  it('persists workspace settings and caps rolling snapshots at 5 entries', () => {
    installMockWindowStorage();

    const defaults = createDefaultWorkspaceSettings();
    expect(defaults.leftPanelWidth).toBe(LEFT_PANEL_DEFAULT);
    expect(defaults.rightPanelWidth).toBe(RIGHT_PANEL_DEFAULT);
    expect(FILE_SYSTEM_ADDONS).toHaveLength(7);

    const custom = { ...defaults, uiTheme: 'pink' as const, leftPanelWidth: 340 };
    saveWorkspaceSettings(custom);
    const loaded = loadWorkspaceSettings();
    expect(loaded.uiTheme).toBe('pink');
    expect(loaded.leftPanelWidth).toBe(340);

    const proj = createDefaultFluidSimProject();
    for (let i = 1; i <= 7; i++) {
      createProjectSnapshot(proj, `Snap ${i}`);
    }
    const snaps = loadProjectSnapshots();
    expect(snaps).toHaveLength(5);
    expect(snaps[0].label).toBe('Snap 7');
    expect(snaps[4].label).toBe('Snap 3');

    const afterDelete = deleteProjectSnapshot(snaps[0].id);
    expect(afterDelete).toHaveLength(4);
    expect(afterDelete[0].label).toBe('Snap 6');
  });

  it('sanitizes, clamps, and persists Heat Map sensitivity and custom thresholds', () => {
    installMockWindowStorage();

    const hmDefaults = createDefaultHeatMapConfig();
    expect(hmDefaults).toEqual({
      sensitivity: 'medium',
      hydraulicPressureRefBar: 60,
      pneumaticPressureRefBar: 3.5,
      electricalCurrentRefA: 4.0,
    });

    const sanitized = sanitizeWorkspaceSettings({
      heatMap: {
        sensitivity: 'ultra_invalid' as unknown as 'medium',
        hydraulicPressureRefBar: 9999,
        pneumaticPressureRefBar: 0.01,
        electricalCurrentRefA: Number.NaN,
      },
    });
    expect(sanitized.heatMap.sensitivity).toBe('medium');
    expect(sanitized.heatMap.hydraulicPressureRefBar).toBe(HEAT_MAP_HYD_PRESSURE_MAX);
    expect(sanitized.heatMap.pneumaticPressureRefBar).toBe(HEAT_MAP_PNEU_PRESSURE_MIN);
    expect(sanitized.heatMap.electricalCurrentRefA).toBe(4.0);

    const tooLowHyd = sanitizeWorkspaceSettings({
      heatMap: {
        sensitivity: 'high',
        hydraulicPressureRefBar: 1,
        pneumaticPressureRefBar: 999,
        electricalCurrentRefA: 999,
      },
    });
    expect(tooLowHyd.heatMap.sensitivity).toBe('high');
    expect(tooLowHyd.heatMap.hydraulicPressureRefBar).toBe(HEAT_MAP_HYD_PRESSURE_MIN);
    expect(tooLowHyd.heatMap.pneumaticPressureRefBar).toBe(HEAT_MAP_PNEU_PRESSURE_MAX);
    expect(tooLowHyd.heatMap.electricalCurrentRefA).toBe(HEAT_MAP_ELEC_CURRENT_MAX);

    const base = createDefaultWorkspaceSettings();
    saveWorkspaceSettings({
      ...base,
      heatMap: {
        sensitivity: 'low',
        hydraulicPressureRefBar: 90,
        pneumaticPressureRefBar: 5.0,
        electricalCurrentRefA: 8.5,
      },
    });
    const loaded = loadWorkspaceSettings();
    expect(loaded.heatMap).toEqual({
      sensitivity: 'low',
      hydraulicPressureRefBar: 90,
      pneumaticPressureRefBar: 5.0,
      electricalCurrentRefA: 8.5,
    });
  });

  it('persists Automatic Saving toggle and multi-second Autosave Interval in localStorage with clamping', () => {
    installMockWindowStorage();

    expect(clampAutoSaveIntervalMs(50)).toBe(AUTO_SAVE_INTERVAL_MIN_MS);
    expect(clampAutoSaveIntervalMs(999_999)).toBe(AUTO_SAVE_INTERVAL_MAX_MS);
    expect(clampAutoSaveIntervalMs(45_000)).toBe(45_000);

    const base = createDefaultWorkspaceSettings();
    saveWorkspaceSettings({
      ...base,
      fileSettings: {
        ...base.fileSettings,
        autoSaveEnabled: false,
        autoSaveIntervalMs: 30_000,
      },
    });

    const loaded = loadWorkspaceSettings();
    expect(loaded.fileSettings.autoSaveEnabled).toBe(false);
    expect(loaded.fileSettings.autoSaveIntervalMs).toBe(30_000);

    const sanitizedHigh = sanitizeWorkspaceSettings({
      fileSettings: {
        autoSaveEnabled: true,
        autoSaveIntervalMs: 999_999,
      },
    });
    expect(sanitizedHigh.fileSettings.autoSaveEnabled).toBe(true);
    expect(sanitizedHigh.fileSettings.autoSaveIntervalMs).toBe(AUTO_SAVE_INTERVAL_MAX_MS);
  });

  it('sanitizes and persists favoriteSymbols cleanly in localStorage', () => {
    installMockWindowStorage();

    const sanitized = sanitizeWorkspaceSettings({
      favoriteSymbols: ['gear_pump', ' gear_pump ', '', 123, 'tank'] as unknown as string[],
    });
    expect(sanitized.favoriteSymbols).toEqual(['gear_pump', 'tank']);

    const base = createDefaultWorkspaceSettings();
    saveWorkspaceSettings({ ...base, favoriteSymbols: ['gear_pump', 'valve_4_3'] });
    const loaded = loadWorkspaceSettings();
    expect(loaded.favoriteSymbols).toEqual(['gear_pump', 'valve_4_3']);
  });

  it('sanitizes, persists, and resolves customizable keyboard shortcuts including Fit View', () => {
    installMockWindowStorage();

    const sanitized = sanitizeWorkspaceSettings({
      keybindings: {
        fit_view: 'ctrl+9',
        open_shortcuts: '',
      },
    });
    expect(sanitized.keybindings.fit_view).toBe('ctrl+9');
    expect(sanitized.keybindings.open_shortcuts).toBe(DEFAULT_KEYBINDINGS.open_shortcuts);

    const makeKeyEvt = (key: string, mods: { ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean } = {}) =>
      ({
        key,
        ctrlKey: Boolean(mods.ctrlKey),
        metaKey: false,
        shiftKey: Boolean(mods.shiftKey),
        altKey: Boolean(mods.altKey),
      }) as KeyboardEvent;

    expect(resolveTriggeredShortcut(makeKeyEvt('f'), DEFAULT_KEYBINDINGS)).toEqual({
      actionId: 'fit_view',
    });
    expect(resolveTriggeredShortcut(makeKeyEvt('0', { ctrlKey: true }), DEFAULT_KEYBINDINGS)).toEqual({
      actionId: 'fit_view',
    });
    expect(resolveTriggeredShortcut(makeKeyEvt('r', { shiftKey: true }), DEFAULT_KEYBINDINGS)).toEqual({
      actionId: 'rotate_cw',
      shiftVariant: true,
    });
  });

  it('uses White Paper ("white") as the default UI theme on fresh workspace settings', () => {
    const defaults = createDefaultWorkspaceSettings();
    expect(defaults.uiTheme).toBe('white');
  });
});

