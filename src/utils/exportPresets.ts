import { CircuitComponent } from '../types/circuit';
import { buildPartsList } from './partsList';
import { serializeBrowserStorageValue } from './browserStoragePolicy';

export type ExportPrimaryFormatId =
  | 'kicad'
  | 'kicad_pcb'
  | 'spice'
  | 'edif'
  | 'svg'
  | 'png'
  | 'bom_csv'
  | 'ct'
  | 'prj'
  | 'gerber';

export type ExportPngScaleId = 'standard_1x' | 'web_2x' | 'print_4x';
export type ExportBackgroundId = 'paper' | 'white' | 'dark' | 'transparent';
export type ExportBomFormatId = 'csv' | 'json';

export interface ExportPresetSettings {
  primaryTarget: ExportPrimaryFormatId;
  includeSchematic: boolean;
  includeBom: boolean;
  includeNetlist: boolean;
  includePcbCam: boolean;
  pngScale: ExportPngScaleId;
  pngBackground: ExportBackgroundId;
  bomFormat: ExportBomFormatId;
  kicadIncludePwrFlags: boolean;
  spiceInductiveSolenoid: boolean;
  excludeFluidParts: boolean;
}

export interface NamedExportPreset {
  id: string;
  name: string;
  description: string;
  builtIn: boolean;
  settings: ExportPresetSettings;
}

export const EXPORT_PRESETS_STORAGE_KEY = 'robosim_named_export_presets_v1';

export const BUILTIN_EXPORT_PRESETS: NamedExportPreset[] = [
  {
    id: 'preset_web_friendly',
    name: 'Web-Friendly',
    description: 'Lightweight vector SVG & 2× web PNG with clean white background.',
    builtIn: true,
    settings: {
      primaryTarget: 'svg',
      includeSchematic: true,
      includeBom: false,
      includeNetlist: false,
      includePcbCam: false,
      pngScale: 'web_2x',
      pngBackground: 'white',
      bomFormat: 'csv',
      kicadIncludePwrFlags: true,
      spiceInductiveSolenoid: true,
      excludeFluidParts: true,
    },
  },
  {
    id: 'preset_print_highres',
    name: 'Print-HighRes',
    description: '4× ultra-sharp PNG, KiCad schematic, SPICE netlist, and BOM.',
    builtIn: true,
    settings: {
      primaryTarget: 'png',
      includeSchematic: true,
      includeBom: true,
      includeNetlist: true,
      includePcbCam: false,
      pngScale: 'print_4x',
      pngBackground: 'paper',
      bomFormat: 'csv',
      kicadIncludePwrFlags: true,
      spiceInductiveSolenoid: true,
      excludeFluidParts: true,
    },
  },
  {
    id: 'preset_bom_only',
    name: 'BOM-Only',
    description: 'Parts List & Bill of Materials export only (no schematic/netlist).',
    builtIn: true,
    settings: {
      primaryTarget: 'bom_csv',
      includeSchematic: false,
      includeBom: true,
      includeNetlist: false,
      includePcbCam: false,
      pngScale: 'standard_1x',
      pngBackground: 'white',
      bomFormat: 'csv',
      kicadIncludePwrFlags: true,
      spiceInductiveSolenoid: false,
      excludeFluidParts: false,
    },
  },
  {
    id: 'preset_kicad_complete',
    name: 'KiCad Complete',
    description: 'KiCad 8/9 schematic + PCB board + SPICE netlist + BOM package.',
    builtIn: true,
    settings: {
      primaryTarget: 'kicad',
      includeSchematic: true,
      includeBom: true,
      includeNetlist: true,
      includePcbCam: true,
      pngScale: 'web_2x',
      pngBackground: 'paper',
      bomFormat: 'csv',
      kicadIncludePwrFlags: true,
      spiceInductiveSolenoid: true,
      excludeFluidParts: true,
    },
  },
];

export function clonePresetSettings(s: ExportPresetSettings): ExportPresetSettings {
  return { ...s };
}

export function areExportSettingsEqual(
  a: ExportPresetSettings,
  b: ExportPresetSettings
): boolean {
  return (
    a.primaryTarget === b.primaryTarget &&
    a.includeSchematic === b.includeSchematic &&
    a.includeBom === b.includeBom &&
    a.includeNetlist === b.includeNetlist &&
    a.includePcbCam === b.includePcbCam &&
    a.pngScale === b.pngScale &&
    a.pngBackground === b.pngBackground &&
    a.bomFormat === b.bomFormat &&
    a.kicadIncludePwrFlags === b.kicadIncludePwrFlags &&
    a.spiceInductiveSolenoid === b.spiceInductiveSolenoid &&
    a.excludeFluidParts === b.excludeFluidParts
  );
}

const VALID_TARGETS: ExportPrimaryFormatId[] = [
  'kicad',
  'kicad_pcb',
  'spice',
  'edif',
  'svg',
  'png',
  'bom_csv',
  'ct',
  'prj',
  'gerber',
];
const VALID_SCALES: ExportPngScaleId[] = ['standard_1x', 'web_2x', 'print_4x'];
const VALID_BACKGROUNDS: ExportBackgroundId[] = ['paper', 'white', 'dark', 'transparent'];
const VALID_BOM_FORMATS: ExportBomFormatId[] = ['csv', 'json'];

export function sanitizeExportSettings(raw: unknown): ExportPresetSettings {
  const fallback = BUILTIN_EXPORT_PRESETS[0].settings;
  if (!raw || typeof raw !== 'object') return clonePresetSettings(fallback);
  const r = raw as Partial<ExportPresetSettings>;
  return {
    primaryTarget: VALID_TARGETS.includes(r.primaryTarget as ExportPrimaryFormatId)
      ? (r.primaryTarget as ExportPrimaryFormatId)
      : fallback.primaryTarget,
    includeSchematic:
      typeof r.includeSchematic === 'boolean' ? r.includeSchematic : fallback.includeSchematic,
    includeBom: typeof r.includeBom === 'boolean' ? r.includeBom : fallback.includeBom,
    includeNetlist:
      typeof r.includeNetlist === 'boolean' ? r.includeNetlist : fallback.includeNetlist,
    includePcbCam:
      typeof r.includePcbCam === 'boolean' ? r.includePcbCam : fallback.includePcbCam,
    pngScale: VALID_SCALES.includes(r.pngScale as ExportPngScaleId)
      ? (r.pngScale as ExportPngScaleId)
      : fallback.pngScale,
    pngBackground: VALID_BACKGROUNDS.includes(r.pngBackground as ExportBackgroundId)
      ? (r.pngBackground as ExportBackgroundId)
      : fallback.pngBackground,
    bomFormat: VALID_BOM_FORMATS.includes(r.bomFormat as ExportBomFormatId)
      ? (r.bomFormat as ExportBomFormatId)
      : fallback.bomFormat,
    kicadIncludePwrFlags:
      typeof r.kicadIncludePwrFlags === 'boolean'
        ? r.kicadIncludePwrFlags
        : fallback.kicadIncludePwrFlags,
    spiceInductiveSolenoid:
      typeof r.spiceInductiveSolenoid === 'boolean'
        ? r.spiceInductiveSolenoid
        : fallback.spiceInductiveSolenoid,
    excludeFluidParts:
      typeof r.excludeFluidParts === 'boolean' ? r.excludeFluidParts : fallback.excludeFluidParts,
  };
}

export function loadNamedExportPresets(): NamedExportPreset[] {
  const defaults = BUILTIN_EXPORT_PRESETS.map((p) => ({
    ...p,
    settings: clonePresetSettings(p.settings),
  }));
  if (typeof window === 'undefined' || !window.localStorage) {
    return defaults;
  }
  try {
    const raw = window.localStorage.getItem(EXPORT_PRESETS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return defaults;
    const custom: NamedExportPreset[] = [];
    const seenIds = new Set(defaults.map((d) => d.id));
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Partial<NamedExportPreset>;
      const name = typeof obj.name === 'string' ? obj.name.trim() : '';
      if (!name) continue;
      const id =
        typeof obj.id === 'string' && obj.id.trim()
          ? obj.id.trim()
          : `preset_custom_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
      if (seenIds.has(id)) continue;
      seenIds.add(id);
      custom.push({
        id,
        name,
        description:
          typeof obj.description === 'string' && obj.description.trim()
            ? obj.description.trim()
            : 'Custom saved export configuration',
        builtIn: false,
        settings: sanitizeExportSettings(obj.settings),
      });
    }
    return [...defaults, ...custom];
  } catch {
    return defaults;
  }
}

export function persistCustomExportPresets(presets: NamedExportPreset[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const customOnly = presets.filter((p) => !p.builtIn);
    window.localStorage.setItem(
      EXPORT_PRESETS_STORAGE_KEY,
      serializeBrowserStorageValue(customOnly)
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function saveNamedExportPreset(
  existingPresets: NamedExportPreset[],
  rawName: string,
  settings: ExportPresetSettings,
  description?: string
): { presets: NamedExportPreset[]; savedPreset: NamedExportPreset; replaced: boolean } {
  const cleanName = rawName.trim() || 'Custom Preset';
  const normalizedLower = cleanName.toLowerCase();
  const existingCustomIdx = existingPresets.findIndex(
    (p) => !p.builtIn && p.name.toLowerCase() === normalizedLower
  );

  if (existingCustomIdx >= 0) {
    const prev = existingPresets[existingCustomIdx];
    const updated: NamedExportPreset = {
      ...prev,
      name: cleanName,
      description: description?.trim() || prev.description,
      settings: clonePresetSettings(settings),
    };
    const next = existingPresets.map((p, idx) => (idx === existingCustomIdx ? updated : p));
    persistCustomExportPresets(next);
    return { presets: next, savedPreset: updated, replaced: true };
  }

  // If the user enters a built-in name, create a distinct custom preset copy so built-ins remain intact
  const slug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'preset';
  let candidateId = `preset_custom_${slug}`;
  let suffix = 2;
  const usedIds = new Set(existingPresets.map((p) => p.id));
  while (usedIds.has(candidateId)) {
    candidateId = `preset_custom_${slug}_${suffix++}`;
  }

  const created: NamedExportPreset = {
    id: candidateId,
    name: cleanName,
    description:
      description?.trim() || summarizeExportPresetSettings(settings),
    builtIn: false,
    settings: clonePresetSettings(settings),
  };
  const next = [...existingPresets, created];
  persistCustomExportPresets(next);
  return { presets: next, savedPreset: created, replaced: false };
}

export function deleteNamedExportPreset(
  existingPresets: NamedExportPreset[],
  presetId: string
): NamedExportPreset[] {
  const next = existingPresets.filter((p) => p.builtIn || p.id !== presetId);
  persistCustomExportPresets(next);
  return next;
}

export function getPngExportOptionsForPreset(settings: ExportPresetSettings): {
  scale: number;
  maxDimension: number;
  backgroundColor: string;
} {
  const scale =
    settings.pngScale === 'print_4x' ? 4 : settings.pngScale === 'web_2x' ? 2 : 1;
  const maxDimension = settings.pngScale === 'print_4x' ? 6144 : 4096;
  const backgroundColor =
    settings.pngBackground === 'white'
      ? '#FFFFFF'
      : settings.pngBackground === 'dark'
        ? '#0F172A'
        : settings.pngBackground === 'transparent'
          ? 'transparent'
          : '#F8FAFC';
  return { scale, maxDimension, backgroundColor };
}

export function summarizeExportPresetSettings(settings: ExportPresetSettings): string {
  const parts: string[] = [];
  if (settings.includeSchematic) parts.push('Schematic');
  if (settings.includeBom) parts.push(`BOM (${settings.bomFormat.toUpperCase()})`);
  if (settings.includeNetlist) parts.push('Netlist');
  if (settings.includePcbCam) parts.push('PCB/Gerber');
  const pngLabel =
    settings.pngScale === 'print_4x'
      ? '4× Print PNG'
      : settings.pngScale === 'web_2x'
        ? '2× Web PNG'
        : '1× PNG';
  if (parts.length === 0) return pngLabel;
  return `${parts.join(' + ')} · ${pngLabel}`;
}

export function filterExportPresets(
  presets: NamedExportPreset[],
  query: string
): NamedExportPreset[] {
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return presets;

  return presets.filter((preset) => {
    const haystack = [
      preset.name,
      preset.description,
      summarizeExportPresetSettings(preset.settings),
      preset.settings.primaryTarget,
      preset.builtIn ? 'built-in builtin' : 'custom saved',
    ]
      .join(' ')
      .toLowerCase();
    return tokens.every((tok) => haystack.includes(tok));
  });
}

export function buildBomJsonArtifact(
  components: CircuitComponent[],
  circuitName: string
): string {
  const bom = buildPartsList(components);
  return JSON.stringify(
    {
      circuitName: circuitName || 'Untitled Circuit',
      exportedAt: new Date().toISOString(),
      totalComponents: bom.totalComponents,
      groupedParts: bom.grouped,
      itemizedParts: bom.items,
    },
    null,
    2
  );
}
