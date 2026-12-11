import { GridSizePx } from '../../types/circuit';
import {
  HardwareRealismConfig,
  createDefaultHardwareRealismConfig,
  sanitizeHardwareRealismConfig,
} from '../../engine/efficiencySystem';
import { CadUnitSystem } from '../cad/types';
import { FluidSimProject } from '../filesystem/types';
import {
  DEFAULT_KEYBINDINGS,
  KeybindingMap,
  sanitizeKeybindings,
} from './keyboardShortcuts';
import { serializeBrowserStorageValue } from '../../utils/browserStoragePolicy';

export type UiThemeId = 'dark' | 'white' | 'skyblue' | 'green' | 'pink' | 'brown';

export interface UiThemeMeta {
  id: UiThemeId;
  label: string;
  shortLabel: string;
  isLight: boolean;
  swatchBg: string;
  swatchSurface: string;
  swatchAccent: string;
  swatchText: string;
  description: string;
}

export const UI_THEMES: UiThemeMeta[] = [
  {
    id: 'dark',
    label: 'Dark Slate',
    shortLabel: 'Dark',
    isLight: false,
    swatchBg: '#14171D',
    swatchSurface: '#1B1F26',
    swatchAccent: '#0EA5E9',
    swatchText: '#F1F5F9',
    description: 'Low-glare charcoal engineering workbench with crisp slate borders.',
  },
  {
    id: 'white',
    label: 'White Paper',
    shortLabel: 'White',
    isLight: true,
    swatchBg: '#E8EEF5',
    swatchSurface: '#FFFFFF',
    swatchAccent: '#0284C7',
    swatchText: '#0F172A',
    description: 'High-contrast daylight CAD paper UI for bright labs and print review.',
  },
  {
    id: 'skyblue',
    label: 'Skyblue Blueprint',
    shortLabel: 'Skyblue',
    isLight: false,
    swatchBg: '#0B1626',
    swatchSurface: '#112136',
    swatchAccent: '#38BDF8',
    swatchText: '#F0F9FF',
    description: 'Deep aerospace cerulean panels with vivid sky-blue technical highlights.',
  },
  {
    id: 'green',
    label: 'Green Industrial',
    shortLabel: 'Green',
    isLight: false,
    swatchBg: '#0B1410',
    swatchSurface: '#111F19',
    swatchAccent: '#10B981',
    swatchText: '#ECFDF5',
    description: 'Forest-emerald plant control console aesthetic for extended monitoring.',
  },
  {
    id: 'pink',
    label: 'Pink Quartz',
    shortLabel: 'Pink',
    isLight: false,
    swatchBg: '#170E16',
    swatchSurface: '#221520',
    swatchAccent: '#EC4899',
    swatchText: '#FDF2F8',
    description: 'Rich plum-rose studio palette with vibrant magenta active controls.',
  },
  {
    id: 'brown',
    label: 'Black Brown White',
    shortLabel: 'Brown',
    isLight: false,
    swatchBg: '#000000',
    swatchSurface: '#2B1B11',
    swatchAccent: '#8B5A2B',
    swatchText: '#FFFFFF',
    description: 'Strict black, espresso brown, and pure white high-contrast studio theme.',
  },
];

export type StorageBackendMode = 'indexeddb' | 'disk_handle' | 'session';
export type CircuitSaveFormat = '.ct' | '.json' | '.fct';

export interface FileSettings {
  defaultCircuitFormat: CircuitSaveFormat;
  autoSaveEnabled: boolean;
  autoSaveIntervalMs: number;
  storageBackend: StorageBackendMode;
  strictSchemaOnImport: boolean;
  autoBackupOnSave: boolean;
  cadDefaultUnits: CadUnitSystem;
}

export type FileSystemAddonId =
  | 'native_ct_prj'
  | 'festo_legacy_ct'
  | 'disk_fs_bridge'
  | 'cad_mesh_exchange'
  | 'cad_brep_adapters'
  | 'telemetry_data_export'
  | 'project_snapshots';

export interface FileSystemAddon {
  id: FileSystemAddonId;
  name: string;
  version: string;
  planPhase: 'Phase 1' | 'Phase 3' | 'Phase 4' | 'Phase 5';
  category: 'Core Formats' | 'Disk & Native FS' | '3D CAD Exchange' | 'Telemetry & Backups';
  extensions: string[];
  required?: boolean;
  defaultEnabled: boolean;
  planAlignment: string;
  description: string;
}

/**
 * File-system support add-on registry mapped directly to PLAN.md & BACKLOG.md capabilities.
 */
export const FILE_SYSTEM_ADDONS: FileSystemAddon[] = [
  {
    id: 'native_ct_prj',
    name: 'FluidSIM .ct & .prj Archive Core',
    version: '1.4.0',
    planPhase: 'Phase 1',
    category: 'Core Formats',
    extensions: ['.ct', '.json', '.prj'],
    required: true,
    defaultEnabled: true,
    planAlignment: 'Strict JSON schema validation, zero silent port fallback, and multi-document ZIP .prj bundles.',
    description: 'Enables FluidSIM-CT-v1 schematics, strict schema checks on load, and full .prj workspace bundling.',
  },
  {
    id: 'festo_legacy_ct',
    name: 'Legacy Festo ASCII .ct / .fct Parser',
    version: '1.1.2',
    planPhase: 'Phase 3',
    category: 'Core Formats',
    extensions: ['.ct', '.fct'],
    defaultEnabled: true,
    planAlignment: 'Imports legacy Festo FluidSIM INI/ASCII schematic definitions with symbol normalization.',
    description: 'Parses [FluidSIM] text schematics and converts valves, actuators, and gauges into ISO 1219 parts.',
  },
  {
    id: 'disk_fs_bridge',
    name: 'Local Disk & Tauri FS Bridge',
    version: '0.9.0',
    planPhase: 'Phase 5',
    category: 'Disk & Native FS',
    extensions: ['.ct', '.prj'],
    defaultEnabled: true,
    planAlignment: 'Direct local directory mounting, file handle sync, and Linux Tauri AppImage/.deb FS readiness.',
    description: 'Connects native browser File System Access handles (open folder / save-in-place) with download fallback.',
  },
  {
    id: 'cad_mesh_exchange',
    name: '3D CAD Mesh Exchange (GLB / STL / OBJ)',
    version: '1.2.0',
    planPhase: 'Phase 5',
    category: '3D CAD Exchange',
    extensions: ['.glb', '.gltf', '.stl', '.obj', '.3mf', '.dxf'],
    defaultEnabled: true,
    planAlignment: 'Lightweight WebGL mesh I/O driving the synchronized Three.js Digital Twin without browser B-Rep bloat.',
    description: 'Enables direct import of universal tessellated 3D meshes and 2D DXF profiles into CAD Models/.',
  },
  {
    id: 'cad_brep_adapters',
    name: 'Parametric CAD Adapters (FreeCAD / STEP)',
    version: '1.0.5',
    planPhase: 'Phase 5',
    category: '3D CAD Exchange',
    extensions: ['.fcstd', '.f3d', '.f3z', '.sldprt', '.sldasm', '.slddrw', '.step', '.stp', '.iges', '.igs'],
    defaultEnabled: true,
    planAlignment: 'Matches PLAN.md explicit non-goal: extracts assembly metadata & envelope meshes without an in-browser B-Rep kernel.',
    description: 'Inspects FreeCAD, Fusion 360, SolidWorks OLE2 containers, and ISO 10303 STEP/IGES files cleanly.',
  },
  {
    id: 'telemetry_data_export',
    name: 'Telemetry CSV & Vector SVG Exporter',
    version: '1.3.0',
    planPhase: 'Phase 3',
    category: 'Telemetry & Backups',
    extensions: ['.csv', '.svg', '.txt'],
    defaultEnabled: true,
    planAlignment: 'Captures live pressure/flow oscilloscope logs to Exports & Data/ alongside print-grade ISO SVG schematics.',
    description: 'Supports CSV oscilloscope export, SVG schematic vector snapshots, and text data import.',
  },
  {
    id: 'project_snapshots',
    name: 'Workspace Revision Snapshots',
    version: '1.0.0',
    planPhase: 'Phase 1',
    category: 'Telemetry & Backups',
    extensions: ['.prj'],
    defaultEnabled: true,
    planAlignment: 'Non-destructive safety restore points stored locally before destructive workspace resets or bulk imports.',
    description: 'Maintains a rolling vault of up to 5 timestamped workspace snapshots for instant one-click rollback.',
  },
];

export interface AddonRuntimeOptions {
  cadDefaultUnits: CadUnitSystem;
  autoArchiveExports: boolean;
  verifySchemaStrict: boolean;
}

export type HeatMapSensitivity = 'low' | 'medium' | 'high';

export interface HeatMapConfig {
  sensitivity: HeatMapSensitivity;
  hydraulicPressureRefBar: number;
  pneumaticPressureRefBar: number;
  electricalCurrentRefA: number;
}

export const HEAT_MAP_HYD_PRESSURE_MIN = 5;
export const HEAT_MAP_HYD_PRESSURE_MAX = 500;
export const HEAT_MAP_PNEU_PRESSURE_MIN = 0.5;
export const HEAT_MAP_PNEU_PRESSURE_MAX = 25;
export const HEAT_MAP_ELEC_CURRENT_MIN = 0.2;
export const HEAT_MAP_ELEC_CURRENT_MAX = 100;

export interface WorkspaceSettings {
  uiTheme: UiThemeId;
  leftPanelOpen: boolean;
  leftPanelWidth: number;
  rightPanelOpen: boolean;
  rightPanelWidth: number;
  defaultGridSize: GridSizePx;
  defaultSnapToGrid: boolean;
  showPinLabels: boolean;
  favoriteSymbols: string[];
  keybindings: KeybindingMap;
  heatMap: HeatMapConfig;
  hardwareRealism: HardwareRealismConfig;
  fileSettings: FileSettings;
  enabledAddons: Record<FileSystemAddonId, boolean>;
  addonOptions: AddonRuntimeOptions;
}

export interface ProjectSnapshotEntry {
  id: string;
  label: string;
  createdAt: string;
  projectName: string;
  nodeCount: number;
  sizeBytes: number;
  project: FluidSimProject;
}

export const LEFT_PANEL_MIN = 220;
export const LEFT_PANEL_MAX = 480;
export const LEFT_PANEL_DEFAULT = 276;

export const RIGHT_PANEL_MIN = 220;
export const RIGHT_PANEL_MAX = 480;
export const RIGHT_PANEL_DEFAULT = 272;

export const AUTO_SAVE_INTERVAL_MIN_MS = 200;
export const AUTO_SAVE_INTERVAL_MAX_MS = 300_000;
export const AUTO_SAVE_INTERVAL_DEFAULT_MS = 350;
export const AUTO_SAVE_INTERVAL_MIN_SEC = AUTO_SAVE_INTERVAL_MIN_MS / 1000;
export const AUTO_SAVE_INTERVAL_MAX_SEC = AUTO_SAVE_INTERVAL_MAX_MS / 1000;

export function clampAutoSaveIntervalMs(
  value: unknown,
  fallback = AUTO_SAVE_INTERVAL_DEFAULT_MS
): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Math.round(Math.min(AUTO_SAVE_INTERVAL_MAX_MS, Math.max(AUTO_SAVE_INTERVAL_MIN_MS, num)));
}

const SETTINGS_STORAGE_KEY = 'fluidsim_workspace_settings_v1';
const SNAPSHOTS_STORAGE_KEY = 'fluidsim_project_snapshots_v1';
const MAX_SNAPSHOTS = 5;

export function clampPanelWidth(width: number, min: number, max: number): number {
  if (!Number.isFinite(width)) return min;
  return Math.round(Math.min(max, Math.max(min, width)));
}

export function createDefaultEnabledAddons(): Record<FileSystemAddonId, boolean> {
  return {
    native_ct_prj: true,
    festo_legacy_ct: true,
    disk_fs_bridge: true,
    cad_mesh_exchange: true,
    cad_brep_adapters: true,
    telemetry_data_export: true,
    project_snapshots: true,
  };
}

export function createDefaultHeatMapConfig(): HeatMapConfig {
  return {
    sensitivity: 'medium',
    hydraulicPressureRefBar: 60,
    pneumaticPressureRefBar: 3.5,
    electricalCurrentRefA: 4.0,
  };
}

export function isValidHeatMapSensitivity(value: unknown): value is HeatMapSensitivity {
  return value === 'low' || value === 'medium' || value === 'high';
}

export function clampHeatMapThreshold(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
  decimals = 2
): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  const clamped = Math.min(max, Math.max(min, num));
  const factor = Math.pow(10, decimals);
  return Math.round(clamped * factor) / factor;
}

export function createDefaultWorkspaceSettings(): WorkspaceSettings {
  return {
    uiTheme: 'white',
    leftPanelOpen: true,
    leftPanelWidth: LEFT_PANEL_DEFAULT,
    rightPanelOpen: true,
    rightPanelWidth: RIGHT_PANEL_DEFAULT,
    defaultGridSize: 20,
    defaultSnapToGrid: true,
    showPinLabels: true,
    favoriteSymbols: [],
    keybindings: { ...DEFAULT_KEYBINDINGS },
    heatMap: createDefaultHeatMapConfig(),
    hardwareRealism: createDefaultHardwareRealismConfig(),
    fileSettings: {
      defaultCircuitFormat: '.ct',
      autoSaveEnabled: true,
      autoSaveIntervalMs: 350,
      storageBackend: 'indexeddb',
      strictSchemaOnImport: true,
      autoBackupOnSave: false,
      cadDefaultUnits: 'auto',
    },
    enabledAddons: createDefaultEnabledAddons(),
    addonOptions: {
      cadDefaultUnits: 'auto',
      autoArchiveExports: true,
      verifySchemaStrict: true,
    },
  };
}

export function isValidUiTheme(value: unknown): value is UiThemeId {
  return (
    value === 'dark' ||
    value === 'white' ||
    value === 'skyblue' ||
    value === 'green' ||
    value === 'pink' ||
    value === 'brown'
  );
}

export function sanitizeWorkspaceSettings(raw: unknown): WorkspaceSettings {
  const defaults = createDefaultWorkspaceSettings();
  if (!raw || typeof raw !== 'object') return defaults;
  const r = raw as Partial<WorkspaceSettings>;

  const validFormats: CircuitSaveFormat[] = ['.ct', '.json', '.fct'];
  const validBackends: StorageBackendMode[] = ['indexeddb', 'disk_handle', 'session'];
  const validGrids: GridSizePx[] = [10, 20, 40];
  const validUnits: CadUnitSystem[] = ['auto', 'mm', 'cm', 'm', 'in'];

  const enabledAddons = createDefaultEnabledAddons();
  if (r.enabledAddons && typeof r.enabledAddons === 'object') {
    for (const addon of FILE_SYSTEM_ADDONS) {
      if (addon.required) {
        enabledAddons[addon.id] = true;
      } else if (typeof r.enabledAddons[addon.id] === 'boolean') {
        enabledAddons[addon.id] = r.enabledAddons[addon.id];
      }
    }
  }

  return {
    uiTheme: isValidUiTheme(r.uiTheme) ? r.uiTheme : defaults.uiTheme,
    leftPanelOpen: typeof r.leftPanelOpen === 'boolean' ? r.leftPanelOpen : defaults.leftPanelOpen,
    leftPanelWidth: clampPanelWidth(
      Number(r.leftPanelWidth ?? defaults.leftPanelWidth),
      LEFT_PANEL_MIN,
      LEFT_PANEL_MAX
    ),
    rightPanelOpen: typeof r.rightPanelOpen === 'boolean' ? r.rightPanelOpen : defaults.rightPanelOpen,
    rightPanelWidth: clampPanelWidth(
      Number(r.rightPanelWidth ?? defaults.rightPanelWidth),
      RIGHT_PANEL_MIN,
      RIGHT_PANEL_MAX
    ),
    defaultGridSize: validGrids.includes(r.defaultGridSize as GridSizePx)
      ? (r.defaultGridSize as GridSizePx)
      : defaults.defaultGridSize,
    defaultSnapToGrid:
      typeof r.defaultSnapToGrid === 'boolean' ? r.defaultSnapToGrid : defaults.defaultSnapToGrid,
    showPinLabels:
      typeof r.showPinLabels === 'boolean' ? r.showPinLabels : defaults.showPinLabels,
    favoriteSymbols: Array.isArray(r.favoriteSymbols)
      ? Array.from(
          new Set(
            r.favoriteSymbols
              .filter((id): id is string => typeof id === 'string')
              .map((id) => id.trim())
              .filter(Boolean)
          )
        )
      : defaults.favoriteSymbols,
    keybindings: sanitizeKeybindings(r.keybindings),
    heatMap: {
      sensitivity: isValidHeatMapSensitivity(r.heatMap?.sensitivity)
        ? r.heatMap.sensitivity
        : defaults.heatMap.sensitivity,
      hydraulicPressureRefBar: clampHeatMapThreshold(
        r.heatMap?.hydraulicPressureRefBar,
        defaults.heatMap.hydraulicPressureRefBar,
        HEAT_MAP_HYD_PRESSURE_MIN,
        HEAT_MAP_HYD_PRESSURE_MAX,
        1
      ),
      pneumaticPressureRefBar: clampHeatMapThreshold(
        r.heatMap?.pneumaticPressureRefBar,
        defaults.heatMap.pneumaticPressureRefBar,
        HEAT_MAP_PNEU_PRESSURE_MIN,
        HEAT_MAP_PNEU_PRESSURE_MAX,
        2
      ),
      electricalCurrentRefA: clampHeatMapThreshold(
        r.heatMap?.electricalCurrentRefA,
        defaults.heatMap.electricalCurrentRefA,
        HEAT_MAP_ELEC_CURRENT_MIN,
        HEAT_MAP_ELEC_CURRENT_MAX,
        2
      ),
    },
    hardwareRealism: sanitizeHardwareRealismConfig(r.hardwareRealism),
    fileSettings: {
      defaultCircuitFormat: validFormats.includes(r.fileSettings?.defaultCircuitFormat as CircuitSaveFormat)
        ? (r.fileSettings!.defaultCircuitFormat as CircuitSaveFormat)
        : defaults.fileSettings.defaultCircuitFormat,
      autoSaveEnabled:
        typeof r.fileSettings?.autoSaveEnabled === 'boolean'
          ? r.fileSettings.autoSaveEnabled
          : defaults.fileSettings.autoSaveEnabled,
      autoSaveIntervalMs: clampAutoSaveIntervalMs(
        r.fileSettings?.autoSaveIntervalMs,
        defaults.fileSettings.autoSaveIntervalMs
      ),
      storageBackend: validBackends.includes(r.fileSettings?.storageBackend as StorageBackendMode)
        ? (r.fileSettings!.storageBackend as StorageBackendMode)
        : defaults.fileSettings.storageBackend,
      strictSchemaOnImport:
        typeof r.fileSettings?.strictSchemaOnImport === 'boolean'
          ? r.fileSettings.strictSchemaOnImport
          : defaults.fileSettings.strictSchemaOnImport,
      autoBackupOnSave:
        typeof r.fileSettings?.autoBackupOnSave === 'boolean'
          ? r.fileSettings.autoBackupOnSave
          : defaults.fileSettings.autoBackupOnSave,
      cadDefaultUnits: validUnits.includes(r.fileSettings?.cadDefaultUnits as CadUnitSystem)
        ? (r.fileSettings!.cadDefaultUnits as CadUnitSystem)
        : defaults.fileSettings.cadDefaultUnits,
    },
    enabledAddons,
    addonOptions: {
      cadDefaultUnits: validUnits.includes(r.addonOptions?.cadDefaultUnits as CadUnitSystem)
        ? (r.addonOptions!.cadDefaultUnits as CadUnitSystem)
        : defaults.addonOptions.cadDefaultUnits,
      autoArchiveExports:
        typeof r.addonOptions?.autoArchiveExports === 'boolean'
          ? r.addonOptions.autoArchiveExports
          : defaults.addonOptions.autoArchiveExports,
      verifySchemaStrict:
        typeof r.addonOptions?.verifySchemaStrict === 'boolean'
          ? r.addonOptions.verifySchemaStrict
          : defaults.addonOptions.verifySchemaStrict,
    },
  };
}

export function loadWorkspaceSettings(): WorkspaceSettings {
  if (typeof window === 'undefined') return createDefaultWorkspaceSettings();
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return createDefaultWorkspaceSettings();
    return sanitizeWorkspaceSettings(JSON.parse(raw));
  } catch {
    return createDefaultWorkspaceSettings();
  }
}

export function saveWorkspaceSettings(settings: WorkspaceSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, serializeBrowserStorageValue(settings));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Checks whether a file name is permitted by the currently enabled file-system add-ons.
 */
export function resolveFileSupportStatus(
  fileName: string,
  enabledAddons: Record<FileSystemAddonId, boolean>
): { supported: boolean; requiredAddon?: FileSystemAddon } {
  const lower = fileName.toLowerCase();
  const dotIdx = lower.lastIndexOf('.');
  const ext = dotIdx >= 0 ? lower.slice(dotIdx) : '';

  if (ext === '.ct') {
    return { supported: true };
  }
  if (ext === '.fct') {
    return enabledAddons.festo_legacy_ct
      ? { supported: true }
      : {
          supported: false,
          requiredAddon: FILE_SYSTEM_ADDONS.find((a) => a.id === 'festo_legacy_ct'),
        };
  }
  if (ext === '.json' || ext === '.prj') {
    return enabledAddons.native_ct_prj
      ? { supported: true }
      : {
          supported: false,
          requiredAddon: FILE_SYSTEM_ADDONS.find((a) => a.id === 'native_ct_prj'),
        };
  }
  if (['.glb', '.gltf', '.stl', '.obj', '.3mf', '.dxf'].includes(ext)) {
    return enabledAddons.cad_mesh_exchange
      ? { supported: true }
      : {
          supported: false,
          requiredAddon: FILE_SYSTEM_ADDONS.find((a) => a.id === 'cad_mesh_exchange'),
        };
  }
  if (
    ['.fcstd', '.f3d', '.f3z', '.sldprt', '.sldasm', '.slddrw', '.step', '.stp', '.iges', '.igs'].includes(
      ext
    )
  ) {
    return enabledAddons.cad_brep_adapters
      ? { supported: true }
      : {
          supported: false,
          requiredAddon: FILE_SYSTEM_ADDONS.find((a) => a.id === 'cad_brep_adapters'),
        };
  }
  if (['.csv', '.svg', '.txt'].includes(ext)) {
    return enabledAddons.telemetry_data_export
      ? { supported: true }
      : {
          supported: false,
          requiredAddon: FILE_SYSTEM_ADDONS.find((a) => a.id === 'telemetry_data_export'),
        };
  }

  return { supported: true };
}

export function buildAcceptStringFromAddons(
  enabledAddons: Record<FileSystemAddonId, boolean>
): string {
  const exts = new Set<string>([
    '.ct',
    '.plc',
    '.json',
    '.prj',
    '.kicad_sch',
    '.kicad_pcb',
    '.cir',
    '.sp',
    '.net',
    '.spice',
    '.edf',
    '.edif',
  ]);
  for (const addon of FILE_SYSTEM_ADDONS) {
    if (!enabledAddons[addon.id]) continue;
    for (const ext of addon.extensions) {
      exts.add(ext);
    }
  }
  return Array.from(exts).join(',');
}

export function loadProjectSnapshots(): ProjectSnapshotEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SNAPSHOTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ProjectSnapshotEntry[]) : [];
  } catch {
    return [];
  }
}

export function createProjectSnapshot(
  project: FluidSimProject,
  label?: string
): ProjectSnapshotEntry[] {
  const existing = loadProjectSnapshots();
  const serialized = JSON.stringify(project);
  const entry: ProjectSnapshotEntry = {
    id: `snap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    label: label?.trim() || `${project.name} (${new Date().toLocaleTimeString()})`,
    createdAt: new Date().toISOString(),
    projectName: project.fileName,
    nodeCount: Object.keys(project.nodes).length,
    sizeBytes: serialized.length,
    project,
  };
  const next = [entry, ...existing].slice(0, MAX_SNAPSHOTS);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(SNAPSHOTS_STORAGE_KEY, serializeBrowserStorageValue(next));
    } catch {
      // If quota exceeded, keep fewer snapshots
      try {
        window.localStorage.setItem(
          SNAPSHOTS_STORAGE_KEY,
          serializeBrowserStorageValue(next.slice(0, 2))
        );
      } catch {
        // Ignore quota errors
      }
    }
  }
  return next;
}

export function deleteProjectSnapshot(snapshotId: string): ProjectSnapshotEntry[] {
  const next = loadProjectSnapshots().filter((s) => s.id !== snapshotId);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(SNAPSHOTS_STORAGE_KEY, serializeBrowserStorageValue(next));
    } catch {
      // Ignore storage errors
    }
  }
  return next;
}

export function isFileSystemAccessSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as {
    showOpenFilePicker?: unknown;
    showSaveFilePicker?: unknown;
    showDirectoryPicker?: unknown;
  };
  return typeof win.showSaveFilePicker === 'function' || typeof win.showDirectoryPicker === 'function';
}
