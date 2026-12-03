import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownUp,
  Bookmark,
  Box,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  Copy,
  Cpu,
  Download,
  FileBox,
  FileCode2,
  FolderOpen,
  ImageDown,
  Layers,
  Package,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { CircuitComponent, CircuitConnection, CircuitData } from '../types/circuit';
import type { ImportedCadModel } from '../core/cad/types';
import { serializeCtFile } from '../core/filesystem/ctFormat';
import {
  exportCircuitToKiCadSch,
  exportPcbLayoutToKiCadPcb,
  importKiCadPcb,
  importKiCadSchematic,
} from '../core/ecad/kicadBridge';
import {
  exportCircuitToSpiceNetlist,
  importSpiceNetlistToCircuit,
} from '../core/ecad/spiceBridge';
import { exportCircuitToEdif, importEdifToCircuit } from '../core/ecad/edifExporter';
import {
  buildPcbLayoutFromCircuit,
  createDefaultPcbBoardConfig,
  exportGerberBundle,
  type PcbLayoutResult,
} from '../engine/ultiboardPcbEngine';
import { downloadTextArtifact } from '../utils/graphExport';
import { exportPartsListCsv } from '../utils/partsList';
import { PngExportOptions } from '../utils/exportPng';
import {
  Model3DExportFormat,
  downloadExported3DModel,
  exportCircuitAssemblyTo3DModel,
} from '../utils/export3dModel';
import {
  ExportTargetKind,
  PreExportValidationReport,
  validateCircuitConnectivityForExport,
} from '../utils/exportValidation';
import { PreExportValidationModal } from './PreExportValidationModal';
import {
  ExportBackgroundId,
  ExportBomFormatId,
  ExportPngScaleId,
  ExportPresetSettings,
  NamedExportPreset,
  areExportSettingsEqual,
  buildBomJsonArtifact,
  clonePresetSettings,
  deleteNamedExportPreset,
  filterExportPresets,
  getPngExportOptionsForPreset,
  loadNamedExportPresets,
  saveNamedExportPreset,
  summarizeExportPresetSettings,
} from '../utils/exportPresets';
import { runCircuitErc, type ErcReport } from '../engine/validationLab';

export type EcadInteropTab = 'export' | 'import' | 'matrix';
export type EcadFormatId = 'kicad' | 'kicad_pcb' | 'spice' | 'edif' | 'bom';

export interface EcadInteropModalProps {
  open: boolean;
  initialTab?: EcadInteropTab;
  initialPresetDropdownOpen?: boolean;
  circuitName: string;
  components: CircuitComponent[];
  connections: CircuitConnection[];
  cadModels?: ImportedCadModel[];
  onClose: () => void;
  onImportCircuit: (circuit: CircuitData, sourceFormatLabel: string) => void;
  onImportKiCadPcb?: (pcbLayout: PcbLayoutResult, boardTitle: string, sourceLabel: string) => void;
  onExportCt?: () => void;
  onExportPrj?: () => void;
  onExportSvg?: () => void;
  onExportPng?: (options?: PngExportOptions) => void | Promise<void>;
  onExportLogs?: () => void;
  onExport3DModel?: (format: Model3DExportFormat) => void | Promise<void>;
  onSelectComponent?: (compId: string) => void;
  onOpenCadModal?: () => void;
  onStatus?: (msg: string) => void;
}

const SAMPLE_SPICE_NETLIST = `* Multisim Electro-Pneumatic Solenoid Driver - SPICE Netlist
V1 VCC_24V 0 DC 24V
R_S1 VCC_24V N001 0.05
R_LIM N001 N002 100
L_Y1 N002 0 100m
D_FLY 0 N002 D1N4148
.MODEL D1N4148 D (IS=2.52E-9 RS=0.568)
.TRAN 1m 100m
.END`;

const SAMPLE_KICAD_SCH = `(kicad_sch
  (version 20231120)
  (generator "kicad_sample")
  (uuid "00000000-0000-4000-8000-000000000001")
  (paper "A4")
  (title_block (title "KiCad 24V Solenoid Starter"))
  (wire (pts (xy 50.8 38.1) (xy 60.96 38.1)))
  (wire (pts (xy 71.12 38.1) (xy 81.28 38.1)))
  (wire (pts (xy 81.28 48.26) (xy 81.28 55.88)))
  (symbol (lib_id "power:+24V") (at 50.8 38.1 0) (unit 1)
    (property "Reference" "#PWR01" (at 50.8 35.56 0))
    (property "Value" "+24V" (at 50.8 40.64 0))
  )
  (symbol (lib_id "Switch:SW_Push") (at 66.04 38.1 0) (unit 1)
    (property "Reference" "S1" (at 66.04 33.02 0))
    (property "Value" "Start" (at 66.04 43.18 0))
  )
  (symbol (lib_id "FluidSim:Solenoid_Coil") (at 81.28 43.18 0) (unit 1)
    (property "Reference" "Y1" (at 81.28 38.1 0))
    (property "Value" "Y1" (at 81.28 48.26 0))
  )
  (symbol (lib_id "power:GND") (at 81.28 55.88 0) (unit 1)
    (property "Reference" "#PWR02" (at 81.28 53.34 0))
    (property "Value" "GND" (at 81.28 58.42 0))
  )
)`;

type DetectedImportKind = 'kicad' | 'kicad_pcb' | 'edif' | 'spice' | 'circuit_json';

function detectImportFormat(text: string, filename = ''): DetectedImportKind | null {
  const lowerFile = filename.toLowerCase();
  if (lowerFile.endsWith('.kicad_pcb')) return 'kicad_pcb';
  if (lowerFile.endsWith('.kicad_sch')) return 'kicad';
  if (lowerFile.endsWith('.edf') || lowerFile.endsWith('.edif')) return 'edif';
  if (lowerFile.endsWith('.ct') || lowerFile.endsWith('.json') || lowerFile.endsWith('.fct')) {
    return 'circuit_json';
  }
  if (
    lowerFile.endsWith('.cir') ||
    lowerFile.endsWith('.net') ||
    lowerFile.endsWith('.sp') ||
    lowerFile.endsWith('.spice')
  ) {
    return 'spice';
  }
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('(kicad_pcb')) return 'kicad_pcb';
  if (trimmed.startsWith('(kicad_sch')) return 'kicad';
  if (trimmed.startsWith('(edif')) return 'edif';
  if (trimmed.startsWith('{')) return 'circuit_json';
  return 'spice';
}

function mapPresetTargetToPreviewFormat(target: ExportPresetSettings['primaryTarget']): EcadFormatId {
  if (target === 'kicad_pcb' || target === 'gerber') return 'kicad_pcb';
  if (target === 'spice') return 'spice';
  if (target === 'edif') return 'edif';
  if (target === 'bom_csv') return 'bom';
  return 'kicad';
}

export const EcadInteropModal: React.FC<EcadInteropModalProps> = ({
  open,
  initialTab = 'export',
  initialPresetDropdownOpen = false,
  circuitName,
  components,
  connections,
  cadModels = [],
  onClose,
  onImportCircuit,
  onImportKiCadPcb,
  onExportCt,
  onExportPrj,
  onExportSvg,
  onExportPng,
  onExportLogs,
  onExport3DModel,
  onSelectComponent,
  onOpenCadModal,
  onStatus,
}) => {
  const [activeTab, setActiveTab] = useState<EcadInteropTab>(initialTab);
  const [presets, setPresets] = useState<NamedExportPreset[]>(() => loadNamedExportPresets());
  const [selectedPresetId, setSelectedPresetId] = useState<string>('preset_web_friendly');
  const [exportSettings, setExportSettings] = useState<ExportPresetSettings>(() =>
    clonePresetSettings(loadNamedExportPresets()[0].settings)
  );
  const [exportFormat, setExportFormat] = useState<EcadFormatId>('kicad');
  const [presetDropdownOpen, setPresetDropdownOpen] = useState<boolean>(initialPresetDropdownOpen);
  const [presetSearchQuery, setPresetSearchQuery] = useState<string>('');
  const [presetNameDraft, setPresetNameDraft] = useState('');
  const [presetBanner, setPresetBanner] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pendingValidation, setPendingValidation] = useState<{
    report: PreExportValidationReport;
    proceed: () => void | Promise<void>;
  } | null>(null);
  const [validationBusy, setValidationBusy] = useState(false);

  // Import state
  const [importText, setImportText] = useState('');
  const [importFilename, setImportFilename] = useState('');
  const [ercReport, setErcReport] = useState<ErcReport | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const presetDropdownRef = useRef<HTMLDivElement | null>(null);
  const presetSearchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open && initialTab) {
      setActiveTab(initialTab);
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) {
      setPresetDropdownOpen(false);
      setPresetSearchQuery('');
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (presetDropdownOpen) {
          setPresetDropdownOpen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, presetDropdownOpen, onClose]);

  useEffect(() => {
    if (!presetDropdownOpen) return;
    const timer = window.setTimeout(() => {
      presetSearchInputRef.current?.focus();
    }, 10);
    const handlePointerDown = (e: MouseEvent) => {
      if (presetDropdownRef.current && !presetDropdownRef.current.contains(e.target as Node)) {
        setPresetDropdownOpen(false);
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('mousedown', handlePointerDown);
    };
  }, [presetDropdownOpen]);

  const activePreset = useMemo(
    () => presets.find((p) => p.id === selectedPresetId) ?? presets[0],
    [presets, selectedPresetId]
  );

  const filteredPresets = useMemo(
    () => filterExportPresets(presets, presetSearchQuery),
    [presets, presetSearchQuery]
  );

  const isPresetModified = useMemo(
    () => Boolean(activePreset && !areExportSettingsEqual(activePreset.settings, exportSettings)),
    [activePreset, exportSettings]
  );

  const updateSetting = <K extends keyof ExportPresetSettings>(
    key: K,
    value: ExportPresetSettings[K]
  ) => {
    setExportSettings((prev) => ({ ...prev, [key]: value }));
    setPresetBanner(null);
  };

  const applyNamedPreset = (preset: NamedExportPreset) => {
    setSelectedPresetId(preset.id);
    setExportSettings(clonePresetSettings(preset.settings));
    setExportFormat(mapPresetTargetToPreviewFormat(preset.settings.primaryTarget));
    setPresetDropdownOpen(false);
    setPresetBanner(`Applied preset "${preset.name}"`);
    onStatus?.(`Applied export preset: ${preset.name}`);
  };

  const handleSaveNamedPreset = () => {
    const clean = presetNameDraft.trim();
    if (!clean) {
      setPresetBanner('Enter a preset name first (e.g. Lab Report or Client PDF).');
      return;
    }
    const { presets: nextList, savedPreset, replaced } = saveNamedExportPreset(
      presets,
      clean,
      exportSettings
    );
    setPresets(nextList);
    setSelectedPresetId(savedPreset.id);
    setPresetNameDraft('');
    const msg = replaced
      ? `Updated preset "${savedPreset.name}"`
      : `Saved preset "${savedPreset.name}"`;
    setPresetBanner(msg);
    onStatus?.(msg);
  };

  const handleDeleteCustomPreset = (presetId: string, presetName: string) => {
    const nextList = deleteNamedExportPreset(presets, presetId);
    setPresets(nextList);
    if (selectedPresetId === presetId && nextList[0]) {
      setSelectedPresetId(nextList[0].id);
      setExportSettings(clonePresetSettings(nextList[0].settings));
    }
    const msg = `Deleted custom preset "${presetName}"`;
    setPresetBanner(msg);
    onStatus?.(msg);
  };

  const circuitData = useMemo<CircuitData>(
    () => ({
      name: circuitName || 'MechaSim_Circuit',
      mode: 'electrical',
      components,
      connections,
    }),
    [circuitName, components, connections]
  );

  const cleanSlug = useMemo(
    () =>
      (circuitName || 'mechasim_circuit')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-_]+/g, '_') || 'mechasim_circuit',
    [circuitName]
  );

  const kicadExport = useMemo(
    () =>
      exportCircuitToKiCadSch(circuitData, {
        includePwrFlags: exportSettings.kicadIncludePwrFlags,
      }),
    [circuitData, exportSettings.kicadIncludePwrFlags]
  );

  const pcbLayout = useMemo(
    () =>
      buildPcbLayoutFromCircuit(components, connections, {
        ...createDefaultPcbBoardConfig(cleanSlug),
        excludeFluidComponents: exportSettings.excludeFluidParts,
      }),
    [components, connections, cleanSlug, exportSettings.excludeFluidParts]
  );

  const kicadPcbExport = useMemo(() => exportPcbLayoutToKiCadPcb(pcbLayout), [pcbLayout]);

  const spiceExport = useMemo(
    () =>
      exportCircuitToSpiceNetlist(circuitData, {
        inductiveSolenoidModel: exportSettings.spiceInductiveSolenoid,
        includeDeviceModels: true,
      }),
    [circuitData, exportSettings.spiceInductiveSolenoid]
  );

  const edifExport = useMemo(() => exportCircuitToEdif(circuitData), [circuitData]);

  const bomExport = useMemo(() => {
    if (exportSettings.bomFormat === 'json') {
      return {
        filename: `${cleanSlug}_parts_list.json`,
        content: buildBomJsonArtifact(components, circuitName),
        mime: 'application/json;charset=utf-8',
      };
    }
    return {
      filename: `${cleanSlug}_parts_list.csv`,
      content: exportPartsListCsv(components, circuitName),
      mime: 'text/csv;charset=utf-8',
    };
  }, [cleanSlug, components, circuitName, exportSettings.bomFormat]);

  const activeExportContent =
    exportFormat === 'kicad'
      ? kicadExport.content
      : exportFormat === 'kicad_pcb'
        ? kicadPcbExport.content
        : exportFormat === 'spice'
          ? spiceExport.content
          : exportFormat === 'edif'
            ? edifExport.content
            : bomExport.content;

  const activeExportFilename =
    exportFormat === 'kicad'
      ? kicadExport.filename
      : exportFormat === 'kicad_pcb'
        ? kicadPcbExport.filename
        : exportFormat === 'spice'
          ? spiceExport.filename
          : exportFormat === 'edif'
            ? edifExport.filename
            : bomExport.filename;

  const parsedImport = useMemo(() => {
    const fmt = detectImportFormat(importText, importFilename);
    if (!fmt || !importText.trim()) return null;
    try {
      if (fmt === 'kicad_pcb') {
        const fallbackBoard = importFilename
          ? importFilename.replace(/\.[^.]+$/, '')
          : circuitName || 'Imported_KiCad_PCB';
        const res = importKiCadPcb(importText, fallbackBoard);
        return {
          format: 'kicad_pcb' as const,
          formatLabel: 'KiCad 8/9 PCB Layout (.kicad_pcb)',
          circuit: null as CircuitData | null,
          pcbLayout: res.layout,
          boardTitle: res.boardTitle,
          componentCount: res.footprintCount,
          connectionCount: res.traceCount,
          viaCount: res.viaCount,
          warnings: res.warnings,
          error: null as string | null,
        };
      }
      if (fmt === 'kicad') {
        const res = importKiCadSchematic(importText);
        return {
          format: 'kicad' as const,
          formatLabel: 'KiCad 8/9 (.kicad_sch)',
          circuit: res.circuit,
          pcbLayout: null as PcbLayoutResult | null,
          boardTitle: res.circuit.name ?? 'KiCad Schematic',
          componentCount: res.componentCount,
          connectionCount: res.connectionCount,
          viaCount: 0,
          warnings: res.warnings,
          error: null as string | null,
        };
      }
      if (fmt === 'edif') {
        const res = importEdifToCircuit(importText);
        return {
          format: 'edif' as const,
          formatLabel: 'Proteus / OrCAD EDIF 2.0 (.edf)',
          circuit: res.circuit,
          pcbLayout: null as PcbLayoutResult | null,
          boardTitle: res.circuit.name ?? 'EDIF Schematic',
          componentCount: res.componentCount,
          connectionCount: res.connectionCount,
          viaCount: 0,
          warnings: res.warnings,
          error: null as string | null,
        };
      }
      if (fmt === 'circuit_json') {
        const parsed = JSON.parse(importText) as CircuitData;
        if (!parsed || !Array.isArray(parsed.components) || !Array.isArray(parsed.connections)) {
          throw new Error('JSON file does not contain valid components and connections arrays.');
        }
        return {
          format: 'circuit_json' as const,
          formatLabel: 'MechaSim Circuit (.ct / .json)',
          circuit: {
            ...parsed,
            name: parsed.name || importFilename.replace(/\.[^.]+$/, '') || 'Imported Circuit',
          },
          pcbLayout: null as PcbLayoutResult | null,
          boardTitle: parsed.name || 'Imported Circuit',
          componentCount: parsed.components.length,
          connectionCount: parsed.connections.length,
          viaCount: 0,
          warnings: [] as string[],
          error: null as string | null,
        };
      }
      const res = importSpiceNetlistToCircuit(
        importText,
        importFilename ? importFilename.replace(/\.[^.]+$/, '') : 'Imported SPICE Netlist'
      );
      return {
        format: 'spice' as const,
        formatLabel: 'Multisim / Universal SPICE (.cir)',
        circuit: res.circuit,
        pcbLayout: null as PcbLayoutResult | null,
        boardTitle: res.circuit.name ?? 'Imported SPICE Netlist',
        componentCount: res.componentCount,
        connectionCount: res.connectionCount,
        viaCount: 0,
        warnings: res.warnings,
        error: null as string | null,
      };
    } catch (err) {
      return {
        format: fmt,
        formatLabel:
          fmt === 'kicad_pcb'
            ? 'KiCad PCB (.kicad_pcb)'
            : fmt === 'kicad'
              ? 'KiCad (.kicad_sch)'
              : fmt === 'edif'
                ? 'EDIF 2.0 (.edf)'
                : fmt === 'circuit_json'
                  ? 'Circuit JSON (.ct / .json)'
                  : 'SPICE (.cir)',
        circuit: null,
        pcbLayout: null,
        boardTitle: '',
        componentCount: 0,
        connectionCount: 0,
        viaCount: 0,
        warnings: [],
        error: err instanceof Error ? err.message : 'Failed to parse file.',
      };
    }
  }, [importText, importFilename, circuitName]);

  if (!open) return null;

  const handleCopy = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(activeExportContent).catch(() => {});
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  const runWithPreExportCheck = (
    targetKind: ExportTargetKind,
    targetLabel: string,
    proceed: () => void | Promise<void>
  ) => {
    const report = validateCircuitConnectivityForExport({
      components,
      connections,
      cadModels,
      targetKind,
      targetLabel,
    });
    if (report.hasIssues) {
      setPendingValidation({ report, proceed });
      setPresetBanner(report.summary);
      onStatus?.(report.summary);
      return;
    }
    void proceed();
  };

  const handleDownload = () => {
    runWithPreExportCheck('ecad_export', activeExportFilename, () => {
      const mime = exportFormat === 'bom' ? bomExport.mime : 'text/plain;charset=utf-8';
      downloadTextArtifact(activeExportContent, activeExportFilename, mime);
      onStatus?.(`Exported ${activeExportFilename}`);
    });
  };

  const handleDownloadBom = () => {
    runWithPreExportCheck('ecad_export', bomExport.filename, () => {
      downloadTextArtifact(bomExport.content, bomExport.filename, bomExport.mime);
      onStatus?.(`Exported BOM (${bomExport.filename})`);
    });
  };

  const executeDownloadCircuitCt = () => {
    if (onExportCt) {
      onExportCt();
      return;
    }
    const ctFilename = `${cleanSlug}.ct`;
    downloadTextArtifact(serializeCtFile(circuitData), ctFilename, 'application/octet-stream');
    onStatus?.(`Downloaded circuit file ${ctFilename}`);
  };

  const handleDownloadCircuitCt = () => {
    runWithPreExportCheck('circuit_file', `${cleanSlug}.ct`, executeDownloadCircuitCt);
  };

  const handleQuickExport3D = (format: Model3DExportFormat) => {
    runWithPreExportCheck('3d_assembly', `3D Model (.${format})`, async () => {
      try {
        if (onExport3DModel) {
          await onExport3DModel(format);
          setPresetBanner(`Exported 3D ${format.toUpperCase()} assembly (${cleanSlug}.${format})`);
          return;
        }
        const artifact = await exportCircuitAssemblyTo3DModel(
          {
            components,
            connections,
            cadModels,
            circuitName: circuitName || 'MechaSim_Assembly',
          },
          format
        );
        downloadExported3DModel(artifact);
        const msg = `Exported 3D ${format.toUpperCase()} (${artifact.filename})`;
        setPresetBanner(msg);
        onStatus?.(msg);
      } catch (err) {
        const msg = err instanceof Error ? err.message : `Failed to export 3D .${format} model.`;
        setPresetBanner(msg);
        onStatus?.(msg);
      }
    });
  };

  const handleDownloadCircuitJson = () => {
    runWithPreExportCheck('circuit_file', `${cleanSlug}.json`, () => {
      downloadTextArtifact(
        JSON.stringify(circuitData, null, 2),
        `${cleanSlug}.json`,
        'application/json;charset=utf-8'
      );
      onStatus?.(`Exported ${cleanSlug}.json`);
    });
  };

  const handleDownloadGerberBundle = () => {
    runWithPreExportCheck('ecad_export', `${cleanSlug}_gerber_cam.txt`, () => {
      const gerbers = exportGerberBundle(pcbLayout);
      const combinedManifest = gerbers
        .map(
          (g) =>
            `====================================================================\nFILE: ${g.filename} (${g.format} — ${g.layerLabel})\n====================================================================\n${g.content}\n`
        )
        .join('\n');
      downloadTextArtifact(
        combinedManifest,
        `${cleanSlug}_gerber_cam.txt`,
        'text/plain;charset=utf-8'
      );
      onStatus?.(`Exported 7-layer Gerber CAM bundle (${cleanSlug}_gerber_cam.txt)`);
    });
  };

  const executeExportPresetBundle = async () => {
    const exportedNames: string[] = [];

    if (exportSettings.includeSchematic) {
      if (exportSettings.primaryTarget === 'svg' && onExportSvg) {
        onExportSvg();
        exportedNames.push(`${cleanSlug}.svg`);
      } else if (exportSettings.primaryTarget === 'png' && onExportPng) {
        await onExportPng(getPngExportOptionsForPreset(exportSettings));
        exportedNames.push(`${cleanSlug}.png`);
      } else if (exportSettings.primaryTarget === 'ct') {
        executeDownloadCircuitCt();
        exportedNames.push(`${cleanSlug}.ct`);
      } else if (exportSettings.primaryTarget === 'prj' && onExportPrj) {
        onExportPrj();
        exportedNames.push(`${cleanSlug}.prj`);
      } else {
        downloadTextArtifact(kicadExport.content, kicadExport.filename, 'text/plain;charset=utf-8');
        exportedNames.push(kicadExport.filename);
      }
    }

    if (exportSettings.primaryTarget === 'svg' && onExportPng && !exportSettings.includeBom && !exportSettings.includeNetlist) {
      // Web-Friendly preset only needs crisp SVG by default; keep quick single-file feel
    } else if (exportSettings.primaryTarget === 'png' && exportSettings.includeSchematic) {
      downloadTextArtifact(kicadExport.content, kicadExport.filename, 'text/plain;charset=utf-8');
      exportedNames.push(kicadExport.filename);
    }

    if (exportSettings.includeBom) {
      downloadTextArtifact(bomExport.content, bomExport.filename, bomExport.mime);
      exportedNames.push(bomExport.filename);
    }

    if (exportSettings.includeNetlist) {
      if (exportSettings.primaryTarget === 'edif') {
        downloadTextArtifact(edifExport.content, edifExport.filename, 'text/plain;charset=utf-8');
        exportedNames.push(edifExport.filename);
      } else {
        downloadTextArtifact(spiceExport.content, spiceExport.filename, 'text/plain;charset=utf-8');
        exportedNames.push(spiceExport.filename);
      }
    }

    if (exportSettings.includePcbCam) {
      downloadTextArtifact(kicadPcbExport.content, kicadPcbExport.filename, 'text/plain;charset=utf-8');
      exportedNames.push(kicadPcbExport.filename);
    }

    if (exportedNames.length === 0) {
      const mime = exportFormat === 'bom' ? bomExport.mime : 'text/plain;charset=utf-8';
      downloadTextArtifact(activeExportContent, activeExportFilename, mime);
      onStatus?.(`Exported ${activeExportFilename}`);
      return;
    }

    const label = activePreset ? activePreset.name : 'Custom Preset';
    const msg = `Exported "${label}" (${exportedNames.join(', ')})`;
    setPresetBanner(msg);
    onStatus?.(msg);
  };

  const handleExportPresetBundle = () => {
    const label = activePreset ? activePreset.name : 'Custom Preset';
    runWithPreExportCheck('ecad_export', `${label} Export Bundle`, executeExportPresetBundle);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportFilename(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      setImportText(typeof reader.result === 'string' ? reader.result : '');
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div
      data-testid="ecad-interop-modal"
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Import and Export Hub"
        className="w-full max-w-5xl h-[90vh] bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded-xl shadow-2xl flex flex-col overflow-hidden text-[var(--fs-text-1)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[var(--fs-accent-soft)] border border-[var(--fs-accent-border)] flex items-center justify-center text-[var(--fs-accent-text)]">
              <ArrowDownUp className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold tracking-tight">
                Import &amp; Export Hub — KiCad, Multisim, Proteus, Images &amp; BOM
              </h2>
              <p className="text-[11px] text-[var(--fs-text-3)]">
                Simple 1-click file exchange · Save Named Export Presets · Round-trip{' '}
                <span className="font-mono">.kicad_sch / .kicad_pcb</span>,{' '}
                <span className="font-mono">.cir</span>, <span className="font-mono">.edf</span>,{' '}
                <span className="font-mono">.svg/.png</span> &amp; <span className="font-mono">.csv</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="ecad-run-erc-btn"
              onClick={() => setErcReport(runCircuitErc(components, connections))}
              className="px-2.5 py-1 rounded text-xs font-medium bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer"
            >
              {ercReport
                ? ercReport.passed
                  ? 'ERC: Passed'
                  : `ERC: ${ercReport.errorCount} Errors`
                : 'Run ERC Check'}
            </button>
            <button
              type="button"
              data-testid="ecad-tab-export"
              onClick={() => setActiveTab('export')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold border cursor-pointer transition-colors ${
                activeTab === 'export'
                  ? 'bg-[var(--fs-accent)] text-white border-[var(--fs-accent)]'
                  : 'bg-[var(--fs-elevated)] text-[var(--fs-text-2)] border-[var(--fs-border)] hover:text-[var(--fs-text-1)]'
              }`}
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export</span>
            </button>
            <button
              type="button"
              data-testid="ecad-tab-import"
              onClick={() => setActiveTab('import')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold border cursor-pointer transition-colors ${
                activeTab === 'import'
                  ? 'bg-[var(--fs-accent)] text-white border-[var(--fs-accent)]'
                  : 'bg-[var(--fs-elevated)] text-[var(--fs-text-2)] border-[var(--fs-border)] hover:text-[var(--fs-text-1)]'
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import</span>
            </button>
            <button
              type="button"
              data-testid="ecad-tab-matrix"
              onClick={() => setActiveTab('matrix')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold border cursor-pointer transition-colors ${
                activeTab === 'matrix'
                  ? 'bg-[var(--fs-accent)] text-white border-[var(--fs-accent)]'
                  : 'bg-[var(--fs-elevated)] text-[var(--fs-text-2)] border-[var(--fs-border)] hover:text-[var(--fs-text-1)]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Matrix &amp; ERC Guide</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Import and Export Hub"
              className="ml-1 p-1.5 rounded-md text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Inline ERC Diagnostic Result Strip (visible after clicking Run ERC Check) */}
        {ercReport && (
          <div
            data-testid="ecad-erc-panel"
            className={`px-4 py-2 border-b text-xs flex flex-wrap items-center justify-between gap-2 shrink-0 ${
              ercReport.passed
                ? 'bg-[var(--fs-ok-soft)] border-[var(--fs-ok-border)] text-[var(--fs-ok-text)]'
                : 'bg-[var(--fs-warn-soft)] border-[var(--fs-warn-border)] text-[var(--fs-warn-text)]'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {ercReport.passed ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              )}
              <span className="font-semibold">
                {ercReport.passed
                  ? `ERC Passed (${ercReport.warningCount} warning${ercReport.warningCount === 1 ? '' : 's'})`
                  : `ERC Found ${ercReport.errorCount} error(s) & ${ercReport.warningCount} warning(s)`}
              </span>
              {ercReport.diagnostics.length > 0 && (
                <span className="truncate font-mono text-[11px] opacity-90">
                  — {ercReport.diagnostics[0].message}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setErcReport(null)}
              className="text-[11px] underline hover:opacity-80 cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* ================================================================= */}
        {/* EXPORT TAB                                                        */}
        {/* ================================================================= */}
        {activeTab === 'export' && (
          <div
            data-testid="ecad-panel-export"
            className="flex-1 min-h-0 flex flex-col overflow-hidden"
          >
            {/* Named Export Presets Bar */}
            <div
              data-testid="export-presets-bar"
              className="px-4 py-2.5 bg-[var(--fs-surface-muted)] border-b border-[var(--fs-border)] space-y-2 shrink-0 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {/* Searchable Export Presets Dropdown */}
                  <div ref={presetDropdownRef} className="relative mr-1">
                    <button
                      type="button"
                      data-testid="export-presets-dropdown-trigger"
                      aria-haspopup="listbox"
                      aria-expanded={presetDropdownOpen}
                      onClick={() => setPresetDropdownOpen((prev) => !prev)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[11px] font-semibold text-[var(--fs-text-1)] cursor-pointer transition-colors"
                    >
                      <Bookmark className="w-3.5 h-3.5 text-[var(--fs-accent-text)] shrink-0" />
                      <span className="text-[var(--fs-text-3)] font-bold uppercase tracking-wider text-[10px]">
                        Export Presets:
                      </span>
                      <span className="text-[var(--fs-text-1)] truncate max-w-[140px]">
                        {activePreset?.name ?? 'Custom'}
                        {isPresetModified ? '*' : ''}
                      </span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 text-[var(--fs-text-3)] transition-transform ${
                          presetDropdownOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>

                    {presetDropdownOpen && (
                      <div
                        data-testid="export-presets-dropdown-menu"
                        className="absolute left-0 top-full mt-1.5 w-80 max-w-[calc(100vw-2rem)] rounded-lg border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] shadow-xl z-40 overflow-hidden"
                      >
                        {/* Search Bar inside Export Presets Dropdown */}
                        <div className="p-2 border-b border-[var(--fs-border)] bg-[var(--fs-surface-alt)]">
                          <div className="relative flex items-center">
                            <Search className="w-3.5 h-3.5 text-[var(--fs-text-3)] absolute left-2.5 pointer-events-none" />
                            <input
                              ref={presetSearchInputRef}
                              type="text"
                              data-testid="export-preset-search-input"
                              value={presetSearchQuery}
                              onChange={(e) => setPresetSearchQuery(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                  e.stopPropagation();
                                  setPresetDropdownOpen(false);
                                } else if (e.key === 'Enter' && filteredPresets.length > 0) {
                                  e.preventDefault();
                                  applyNamedPreset(filteredPresets[0]);
                                }
                              }}
                              placeholder="Search saved export presets..."
                              aria-label="Search export presets"
                              className="w-full pl-8 pr-7 py-1.5 rounded-md bg-[var(--fs-input)] border border-[var(--fs-border-strong)] text-[11px] text-[var(--fs-text-1)] placeholder:text-[var(--fs-text-4)] focus:outline-none focus:border-[var(--fs-accent)]"
                            />
                            {presetSearchQuery && (
                              <button
                                type="button"
                                data-testid="export-preset-search-clear-btn"
                                onClick={() => {
                                  setPresetSearchQuery('');
                                  presetSearchInputRef.current?.focus();
                                }}
                                aria-label="Clear preset search"
                                className="absolute right-1.5 p-0.5 rounded text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] cursor-pointer"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                          <div className="mt-1 flex items-center justify-between text-[10px] text-[var(--fs-text-3)] px-0.5">
                            <span>
                              {filteredPresets.length} of {presets.length} presets
                            </span>
                            {presets.some((p) => !p.builtIn) && (
                              <span>
                                {presets.filter((p) => !p.builtIn).length} saved custom
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Preset Options List */}
                        <div
                          role="listbox"
                          aria-label="Export Presets"
                          className="max-h-60 overflow-y-auto p-1 space-y-0.5"
                        >
                          {filteredPresets.length === 0 ? (
                            <div
                              data-testid="export-preset-search-empty"
                              className="px-3 py-4 text-center text-[11px] text-[var(--fs-text-3)]"
                            >
                              No export presets match &ldquo;{presetSearchQuery.trim()}&rdquo;.
                            </div>
                          ) : (
                            filteredPresets.map((preset) => {
                              const isSelected = preset.id === selectedPresetId;
                              return (
                                <div
                                  key={preset.id}
                                  className={`flex items-start gap-1.5 rounded-md p-1.5 transition-colors ${
                                    isSelected
                                      ? 'bg-[var(--fs-accent-soft)] border border-[var(--fs-accent-border)]'
                                      : 'hover:bg-[var(--fs-elevated)] border border-transparent'
                                  }`}
                                >
                                  <button
                                    type="button"
                                    role="option"
                                    aria-selected={isSelected}
                                    data-testid={`export-preset-option-${preset.id}`}
                                    onClick={() => applyNamedPreset(preset)}
                                    className="flex-1 min-w-0 text-left cursor-pointer"
                                  >
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-semibold text-[11.5px] text-[var(--fs-text-1)] truncate">
                                        {preset.name}
                                      </span>
                                      <span
                                        className={`px-1.5 py-0.5 rounded text-[9px] font-mono uppercase shrink-0 ${
                                          preset.builtIn
                                            ? 'bg-[var(--fs-surface-alt)] text-[var(--fs-text-3)] border border-[var(--fs-border)]'
                                            : 'bg-emerald-500/15 text-[var(--fs-ok-text)] border border-emerald-500/30'
                                        }`}
                                      >
                                        {preset.builtIn ? 'Built-in' : 'Saved'}
                                      </span>
                                      {isSelected && (
                                        <Check className="w-3.5 h-3.5 text-[var(--fs-accent-text)] ml-auto shrink-0" />
                                      )}
                                    </div>
                                    <div className="text-[10px] text-[var(--fs-text-3)] truncate mt-0.5">
                                      {preset.description}
                                    </div>
                                  </button>
                                  {!preset.builtIn && (
                                    <button
                                      type="button"
                                      data-testid={`export-preset-dropdown-delete-${preset.id}`}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleDeleteCustomPreset(preset.id, preset.name);
                                      }}
                                      aria-label={`Delete preset ${preset.name}`}
                                      title={`Delete "${preset.name}"`}
                                      className="p-1 rounded text-[var(--fs-text-3)] hover:text-[var(--fs-err-text)] hover:bg-[var(--fs-surface)] cursor-pointer shrink-0"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                              );
                            })
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Quick 1-click preset pills */}
                  {presets.map((preset) => {
                    const isSelected = preset.id === selectedPresetId;
                    return (
                      <div key={preset.id} className="inline-flex items-center">
                        <button
                          type="button"
                          data-testid={`export-preset-pill-${preset.id}`}
                          aria-pressed={isSelected}
                          onClick={() => applyNamedPreset(preset)}
                          title={preset.description}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold border transition-colors cursor-pointer ${
                            !preset.builtIn ? 'rounded-l-md' : 'rounded-md'
                          } ${
                            isSelected
                              ? 'bg-[var(--fs-accent)] text-white border-[var(--fs-accent)]'
                              : 'bg-[var(--fs-surface)] text-[var(--fs-text-2)] border-[var(--fs-border-strong)] hover:bg-[var(--fs-elevated)] hover:text-[var(--fs-text-1)]'
                          }`}
                        >
                          <span>{preset.name}</span>
                          {isSelected && isPresetModified && (
                            <span className="text-[9.5px] opacity-90 font-mono">*</span>
                          )}
                        </button>
                        {!preset.builtIn && (
                          <button
                            type="button"
                            data-testid={`export-preset-delete-${preset.id}`}
                            onClick={() => handleDeleteCustomPreset(preset.id, preset.name)}
                            aria-label={`Delete preset ${preset.name}`}
                            title={`Delete "${preset.name}"`}
                            className={`px-1.5 py-1 rounded-r-md border border-l-0 text-[11px] cursor-pointer ${
                              isSelected
                                ? 'bg-[var(--fs-accent)] text-white/90 border-[var(--fs-accent)] hover:text-white'
                                : 'bg-[var(--fs-surface)] text-[var(--fs-text-3)] border-[var(--fs-border-strong)] hover:text-[var(--fs-err-text)] hover:bg-[var(--fs-elevated)]'
                            }`}
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    data-testid="export-preset-name-input"
                    value={presetNameDraft}
                    onChange={(e) => setPresetNameDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleSaveNamedPreset();
                      }
                    }}
                    placeholder="Save settings as preset..."
                    className="w-44 bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md px-2 py-1 text-[11px] text-[var(--fs-text-1)] placeholder:text-[var(--fs-text-4)] focus:outline-none focus:border-[var(--fs-accent)]"
                  />
                  <button
                    type="button"
                    data-testid="export-preset-save-btn"
                    onClick={handleSaveNamedPreset}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--fs-accent-border)] bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] hover:opacity-90 text-[11px] font-semibold cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Save Preset</span>
                  </button>
                  <button
                    type="button"
                    data-testid="export-preset-bundle-btn"
                    onClick={() => void handleExportPresetBundle()}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold cursor-pointer"
                    title={summarizeExportPresetSettings(exportSettings)}
                  >
                    <Package className="w-3.5 h-3.5" />
                    <span>Export Selected Bundle</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--fs-text-3)]">
                <span className="font-mono">
                  Active config: <strong className="text-[var(--fs-text-1)]">{activePreset?.name ?? 'Custom'}</strong>
                  {isPresetModified ? ' (Modified)' : ''} — {summarizeExportPresetSettings(exportSettings)}
                </span>
                {presetBanner && (
                  <span
                    data-testid="export-preset-feedback"
                    className="font-medium text-[var(--fs-ok-text)]"
                  >
                    {presetBanner}
                  </span>
                )}
              </div>
            </div>

            <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
              {/* Left format selector, preset settings & quick exports */}
              <div className="w-full lg:w-80 shrink-0 border-b lg:border-b-0 lg:border-r border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-3.5 overflow-y-auto space-y-3.5 text-xs">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--fs-text-3)] mb-1.5">
                    ECAD &amp; BOM Preview Format
                  </div>
                  <div className="space-y-1.5">
                    <button
                      type="button"
                      data-testid="ecad-format-kicad"
                      onClick={() => setExportFormat('kicad')}
                      className={`w-full text-left p-2 rounded-lg border transition-colors cursor-pointer ${
                        exportFormat === 'kicad'
                          ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)]'
                          : 'bg-[var(--fs-surface)] border-[var(--fs-border)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
                      }`}
                    >
                      <div className="flex items-center justify-between font-bold">
                        <span>KiCad 8 / 9 Schematic</span>
                        <span className="font-mono text-[10px]">.kicad_sch</span>
                      </div>
                      <div className="text-[10.5px] opacity-80 mt-0.5">
                        Full 2D symbols, wires, T-junctions &amp; net labels
                      </div>
                    </button>

                    <button
                      type="button"
                      data-testid="ecad-format-kicad-pcb"
                      onClick={() => setExportFormat('kicad_pcb')}
                      className={`w-full text-left p-2 rounded-lg border transition-colors cursor-pointer ${
                        exportFormat === 'kicad_pcb'
                          ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)]'
                          : 'bg-[var(--fs-surface)] border-[var(--fs-border)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
                      }`}
                    >
                      <div className="flex items-center justify-between font-bold">
                        <span>KiCad 8 / 9 PCB Board</span>
                        <span className="font-mono text-[10px]">.kicad_pcb</span>
                      </div>
                      <div className="text-[10.5px] opacity-80 mt-0.5">
                        2-layer footprints, copper traces, pads &amp; vias
                      </div>
                    </button>

                    <button
                      type="button"
                      data-testid="ecad-format-spice"
                      onClick={() => setExportFormat('spice')}
                      className={`w-full text-left p-2 rounded-lg border transition-colors cursor-pointer ${
                        exportFormat === 'spice'
                          ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)]'
                          : 'bg-[var(--fs-surface)] border-[var(--fs-border)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
                      }`}
                    >
                      <div className="flex items-center justify-between font-bold">
                        <span>Multisim / SPICE Netlist</span>
                        <span className="font-mono text-[10px]">.cir</span>
                      </div>
                      <div className="text-[10.5px] opacity-80 mt-0.5">
                        SPICE3f5 netlist for Multisim, LTspice &amp; Proteus
                      </div>
                    </button>

                    <button
                      type="button"
                      data-testid="ecad-format-edif"
                      onClick={() => setExportFormat('edif')}
                      className={`w-full text-left p-2 rounded-lg border transition-colors cursor-pointer ${
                        exportFormat === 'edif'
                          ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)]'
                          : 'bg-[var(--fs-surface)] border-[var(--fs-border)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
                      }`}
                    >
                      <div className="flex items-center justify-between font-bold">
                        <span>Proteus EDIF 2.0.0</span>
                        <span className="font-mono text-[10px]">.edf</span>
                      </div>
                      <div className="text-[10.5px] opacity-80 mt-0.5">
                        OrCAD EDIF 2.0 dialect with Union-Find nets
                      </div>
                    </button>

                    <button
                      type="button"
                      data-testid="ecad-format-bom"
                      onClick={() => setExportFormat('bom')}
                      className={`w-full text-left p-2 rounded-lg border transition-colors cursor-pointer ${
                        exportFormat === 'bom'
                          ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)]'
                          : 'bg-[var(--fs-surface)] border-[var(--fs-border)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
                      }`}
                    >
                      <div className="flex items-center justify-between font-bold">
                        <span>Parts List / BOM</span>
                        <span className="font-mono text-[10px]">.{exportSettings.bomFormat}</span>
                      </div>
                      <div className="text-[10.5px] opacity-80 mt-0.5">
                        Itemized bill of materials ({components.length} parts)
                      </div>
                    </button>
                  </div>
                </div>

                {/* Preset Settings & Rules */}
                <div className="pt-2 border-t border-[var(--fs-border)] space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--fs-text-3)]">
                    Preset Configuration
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={exportSettings.includeSchematic}
                        onChange={(e) => updateSetting('includeSchematic', e.target.checked)}
                        className="accent-sky-600"
                      />
                      <span>Schematic</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={exportSettings.includeBom}
                        onChange={(e) => updateSetting('includeBom', e.target.checked)}
                        className="accent-sky-600"
                      />
                      <span>BOM / Parts</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={exportSettings.includeNetlist}
                        onChange={(e) => updateSetting('includeNetlist', e.target.checked)}
                        className="accent-sky-600"
                      />
                      <span>SPICE / EDIF</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={exportSettings.includePcbCam}
                        onChange={(e) => updateSetting('includePcbCam', e.target.checked)}
                        className="accent-sky-600"
                      />
                      <span>KiCad PCB</span>
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 pt-1">
                    <label className="block space-y-0.5">
                      <span className="text-[10.5px] text-[var(--fs-text-3)]">PNG Quality</span>
                      <select
                        data-testid="export-setting-png-scale"
                        value={exportSettings.pngScale}
                        onChange={(e) =>
                          updateSetting('pngScale', e.target.value as ExportPngScaleId)
                        }
                        className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-1 text-[11px]"
                      >
                        <option value="standard_1x">1× Compact</option>
                        <option value="web_2x">2× Web-Friendly</option>
                        <option value="print_4x">4× Print-HighRes</option>
                      </select>
                    </label>
                    <label className="block space-y-0.5">
                      <span className="text-[10.5px] text-[var(--fs-text-3)]">Background</span>
                      <select
                        data-testid="export-setting-png-bg"
                        value={exportSettings.pngBackground}
                        onChange={(e) =>
                          updateSetting('pngBackground', e.target.value as ExportBackgroundId)
                        }
                        className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-1 text-[11px]"
                      >
                        <option value="paper">Paper (#F8FAFC)</option>
                        <option value="white">Pure White</option>
                        <option value="dark">Dark Slate</option>
                        <option value="transparent">Transparent</option>
                      </select>
                    </label>
                  </div>

                  <label className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-[var(--fs-text-2)]">BOM Format</span>
                    <select
                      data-testid="export-setting-bom-format"
                      value={exportSettings.bomFormat}
                      onChange={(e) =>
                        updateSetting('bomFormat', e.target.value as ExportBomFormatId)
                      }
                      className="bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-0.5 text-[11px]"
                    >
                      <option value="csv">Spreadsheet (.csv)</option>
                      <option value="json">Structured (.json)</option>
                    </select>
                  </label>

                  <div className="space-y-1.5 pt-1">
                    <label className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={exportSettings.kicadIncludePwrFlags}
                        onChange={(e) => updateSetting('kicadIncludePwrFlags', e.target.checked)}
                        className="mt-0.5 accent-sky-600"
                      />
                      <span className="text-[11px] text-[var(--fs-text-2)]">
                        Embed KiCad <span className="font-mono">PWR_FLAG</span> on power rails
                      </span>
                    </label>
                    <label className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={exportSettings.spiceInductiveSolenoid}
                        onChange={(e) =>
                          updateSetting('spiceInductiveSolenoid', e.target.checked)
                        }
                        className="mt-0.5 accent-sky-600"
                      />
                      <span className="text-[11px] text-[var(--fs-text-2)]">
                        Inductive SPICE coils (<span className="font-mono">100mH + 120Ω</span>)
                      </span>
                    </label>
                    <label className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={exportSettings.excludeFluidParts}
                        onChange={(e) => updateSetting('excludeFluidParts', e.target.checked)}
                        className="mt-0.5 accent-sky-600"
                      />
                      <span className="text-[11px] text-[var(--fs-text-2)]">
                        Filter non-electrical fluid parts from PCB
                      </span>
                    </label>
                  </div>
                </div>

                {/* Simple 1-Click Quick Exports */}
                <div
                  data-testid="quick-export-buttons"
                  className="pt-2 border-t border-[var(--fs-border)] space-y-1.5"
                >
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--fs-text-3)]">
                    1-Click File &amp; Image Exports
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {onExportSvg && (
                      <button
                        type="button"
                        data-testid="quick-export-svg-btn"
                        onClick={() => runWithPreExportCheck('circuit_file', `${cleanSlug}.svg`, onExportSvg)}
                        className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] font-semibold cursor-pointer"
                      >
                        <Download className="w-3 h-3 text-sky-400" />
                        <span>SVG</span>
                      </button>
                    )}
                    {onExportPng && (
                      <button
                        type="button"
                        data-testid="quick-export-png-btn"
                        onClick={() =>
                          runWithPreExportCheck('circuit_file', `${cleanSlug}.png`, () =>
                            onExportPng(getPngExportOptionsForPreset(exportSettings))
                          )
                        }
                        className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] font-semibold cursor-pointer"
                      >
                        <ImageDown className="w-3 h-3 text-emerald-400" />
                        <span>
                          PNG ({exportSettings.pngScale === 'print_4x' ? '4×' : exportSettings.pngScale === 'web_2x' ? '2×' : '1×'})
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      data-testid="quick-export-bom-btn"
                      onClick={handleDownloadBom}
                      className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] font-semibold cursor-pointer"
                    >
                      <ClipboardList className="w-3 h-3 text-amber-400" />
                      <span>BOM .{exportSettings.bomFormat}</span>
                    </button>
                    <button
                      type="button"
                      data-testid="quick-export-gerber-btn"
                      onClick={handleDownloadGerberBundle}
                      className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] font-semibold cursor-pointer"
                    >
                      <Layers className="w-3 h-3 text-emerald-500" />
                      <span>Gerber CAM</span>
                    </button>
                    <button
                      type="button"
                      data-testid="quick-export-ct-btn"
                      onClick={handleDownloadCircuitCt}
                      className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] font-semibold cursor-pointer"
                    >
                      <Download className="w-3 h-3 text-[var(--fs-accent-text)]" />
                      <span>Circuit .ct</span>
                    </button>
                    <button
                      type="button"
                      data-testid="quick-export-json-btn"
                      onClick={handleDownloadCircuitJson}
                      className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] font-semibold cursor-pointer"
                    >
                      <FileCode2 className="w-3 h-3 text-[var(--fs-text-2)]" />
                      <span>JSON</span>
                    </button>
                    <button
                      type="button"
                      data-testid="quick-export-glb-btn"
                      onClick={() => handleQuickExport3D('glb')}
                      className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] font-semibold cursor-pointer"
                    >
                      <Box className="w-3 h-3 text-cyan-400" />
                      <span>3D .glb</span>
                    </button>
                    <button
                      type="button"
                      data-testid="quick-export-stl-btn"
                      onClick={() => handleQuickExport3D('stl')}
                      className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] font-semibold cursor-pointer"
                    >
                      <Box className="w-3 h-3 text-indigo-400" />
                      <span>3D .stl</span>
                    </button>
                    <button
                      type="button"
                      data-testid="quick-export-obj-btn"
                      onClick={() => handleQuickExport3D('obj')}
                      className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] font-semibold cursor-pointer"
                    >
                      <Box className="w-3 h-3 text-teal-400" />
                      <span>3D .obj</span>
                    </button>
                    {onExportPrj && (
                      <button
                        type="button"
                        data-testid="quick-export-prj-btn"
                        onClick={() => runWithPreExportCheck('project_bundle', `${cleanSlug}.prj`, onExportPrj)}
                        className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] font-semibold cursor-pointer"
                      >
                        <Package className="w-3 h-3 text-violet-400" />
                        <span>Project .prj</span>
                      </button>
                    )}
                    {onExportLogs && (
                      <button
                        type="button"
                        data-testid="quick-export-logs-btn"
                        onClick={onExportLogs}
                        className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] font-semibold cursor-pointer"
                      >
                        <Download className="w-3 h-3 text-[var(--fs-text-3)]" />
                        <span>Sim Logs</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Right code preview & download bar */}
              <div className="flex-1 min-w-0 min-h-0 flex flex-col p-4 gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs">
                    <FileCode2 className="w-4 h-4 text-[var(--fs-accent-text)]" />
                    <span className="font-mono font-bold">{activeExportFilename}</span>
                    <span className="text-[11px] font-mono text-[var(--fs-text-3)]">
                      ({(activeExportContent.length / 1024).toFixed(1)} KB · {kicadExport.symbolCount} elec / {kicadExport.filteredFluidCount} fluid)
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      data-testid="ecad-copy-export-btn"
                      onClick={handleCopy}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-xs font-semibold cursor-pointer"
                    >
                      {copied ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copied ? 'Copied' : 'Copy Source'}</span>
                    </button>
                    <button
                      type="button"
                      data-testid="ecad-download-export-btn"
                      onClick={handleDownload}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download {activeExportFilename}</span>
                    </button>
                  </div>
                </div>

                {kicadExport.symbolCount === 0 && exportFormat !== 'bom' && (
                  <div className="rounded-lg border border-[var(--fs-warn-border)] bg-[var(--fs-warn-soft)] p-3 text-xs text-[var(--fs-warn-text)] flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      The current canvas contains only hydraulic/pneumatic symbols ({kicadExport.filteredFluidCount} fluid parts filtered). Use SVG, PNG, BOM, or .ct exports above, or add electrical parts for ECAD files.
                    </span>
                  </div>
                )}

                <pre
                  data-testid="ecad-export-preview"
                  className="flex-1 min-h-0 overflow-auto rounded-lg border border-[var(--fs-border-strong)] bg-[#070c15] p-3 font-mono text-[11px] leading-relaxed text-sky-100 select-text"
                >
                  {activeExportContent}
                </pre>
              </div>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* IMPORT TAB                                                        */}
        {/* ================================================================= */}
        {activeTab === 'import' && (
          <div
            data-testid="ecad-panel-import"
            className="flex-1 min-h-0 flex flex-col p-4 gap-3 overflow-y-auto text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".kicad_sch,.kicad_pcb,.cir,.net,.spice,.txt,.edf,.edif,.sp,.ct,.json,.fct"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  data-testid="ecad-upload-file-btn"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[var(--fs-accent)] hover:opacity-90 text-white font-semibold cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>Open .kicad_sch / .kicad_pcb / .cir / .edf / .ct</span>
                </button>
                {onOpenCadModal && (
                  <button
                    type="button"
                    data-testid="ecad-open-cad-import-btn"
                    onClick={() => {
                      onClose();
                      onOpenCadModal();
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] font-medium cursor-pointer"
                  >
                    <FileBox className="w-3.5 h-3.5 text-[var(--fs-ok-text)]" />
                    <span>Import 3D CAD (.STEP / .STL)...</span>
                  </button>
                )}
                <button
                  type="button"
                  data-testid="ecad-load-sample-kicad"
                  onClick={() => {
                    setImportFilename('sample_solenoid.kicad_sch');
                    setImportText(SAMPLE_KICAD_SCH);
                  }}
                  className="px-2.5 py-1.5 rounded-md border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] font-medium cursor-pointer"
                >
                  Sample KiCad
                </button>
                <button
                  type="button"
                  data-testid="ecad-load-sample-spice"
                  onClick={() => {
                    setImportFilename('multisim_solenoid.cir');
                    setImportText(SAMPLE_SPICE_NETLIST);
                  }}
                  className="px-2.5 py-1.5 rounded-md border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] font-medium cursor-pointer"
                >
                  Sample SPICE
                </button>
                <button
                  type="button"
                  data-testid="ecad-load-sample-edif"
                  onClick={() => {
                    setImportFilename('proteus_roundtrip.edf');
                    setImportText(edifExport.content);
                  }}
                  className="px-2.5 py-1.5 rounded-md border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] font-medium cursor-pointer"
                >
                  Test EDIF 2.0
                </button>
              </div>

              {parsedImport?.circuit && parsedImport.componentCount > 0 && (
                <button
                  type="button"
                  data-testid="ecad-commit-import-btn"
                  onClick={() => {
                    if (!parsedImport.circuit) return;
                    onImportCircuit(parsedImport.circuit, parsedImport.formatLabel);
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>
                    Import {parsedImport.componentCount} Parts &amp; {parsedImport.connectionCount}{' '}
                    Wires to Canvas
                  </span>
                </button>
              )}

              {parsedImport?.pcbLayout && onImportKiCadPcb && (
                <button
                  type="button"
                  data-testid="ecad-commit-pcb-btn"
                  onClick={() => {
                    if (!parsedImport.pcbLayout) return;
                    onImportKiCadPcb(
                      parsedImport.pcbLayout,
                      parsedImport.boardTitle,
                      parsedImport.formatLabel
                    );
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>
                    Open PCB ({parsedImport.componentCount} Footprints, {parsedImport.connectionCount} Traces)
                  </span>
                </button>
              )}
            </div>

            <textarea
              data-testid="ecad-import-textarea"
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder="Paste KiCad (.kicad_sch or .kicad_pcb), SPICE netlist (.cir), Proteus EDIF 2.0 (.edf), or Circuit JSON (.ct/.json) content here, or click Open File above..."
              className="flex-1 min-h-[240px] w-full rounded-lg border border-[var(--fs-border-strong)] bg-[#070c15] p-3 font-mono text-[11px] text-emerald-100 focus:outline-none focus:border-[var(--fs-accent)]"
            />

            {parsedImport && (
              <div
                data-testid="ecad-import-summary"
                className={`rounded-lg border p-3 space-y-1.5 ${
                  parsedImport.error
                    ? 'border-[var(--fs-err-border)] bg-[var(--fs-err-soft)] text-[var(--fs-err-text)]'
                    : 'border-[var(--fs-ok-border)] bg-[var(--fs-ok-soft)] text-[var(--fs-ok-text)]'
                }`}
              >
                <div className="flex items-center justify-between font-semibold">
                  <span className="inline-flex items-center gap-1.5">
                    {parsedImport.error ? (
                      <AlertTriangle className="w-4 h-4" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4" />
                    )}
                    <span>
                      Detected: {parsedImport.formatLabel}
                      {importFilename ? ` (${importFilename})` : ''}
                    </span>
                  </span>
                  {!parsedImport.error && (
                    <span className="font-mono text-[11px]">
                      {parsedImport.pcbLayout
                        ? `${parsedImport.componentCount} Footprints · ${parsedImport.connectionCount} Copper Traces · ${parsedImport.viaCount} Vias`
                        : `${parsedImport.componentCount} Components · ${parsedImport.connectionCount} Wires`}
                    </span>
                  )}
                </div>
                {parsedImport.error && <div className="text-[11px]">{parsedImport.error}</div>}
                {parsedImport.warnings.map((w, i) => (
                  <div key={i} className="text-[11px] text-amber-300">
                    • {w}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* MATRIX & VERIFICATION GUIDE TAB                                   */}
        {/* ================================================================= */}
        {activeTab === 'matrix' && (
          <div
            data-testid="ecad-panel-matrix"
            className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4 text-xs"
          >
            <div className="rounded-lg border border-[var(--fs-border)] overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] text-[11px] uppercase text-[var(--fs-text-3)]">
                  <tr>
                    <th className="py-2 px-3">EDA Tool</th>
                    <th className="py-2 px-3">Native File</th>
                    <th className="py-2 px-3">Import Into MechaSim</th>
                    <th className="py-2 px-3">Export From MechaSim</th>
                    <th className="py-2 px-3">Practical Workflow</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--fs-border)]">
                  <tr>
                    <td className="py-2 px-3 font-bold">KiCad 6–9</td>
                    <td className="py-2 px-3 font-mono">.kicad_sch / .kicad_pcb</td>
                    <td className="py-2 px-3 text-[var(--fs-ok-text)] font-semibold">
                      Full 2D Layout + PCB Viewer
                    </td>
                    <td className="py-2 px-3 text-[var(--fs-ok-text)] font-semibold">
                      Valid .kicad_sch &amp; .kicad_pcb
                    </td>
                    <td className="py-2 px-3 text-[var(--fs-text-2)]">
                      Self-contained <span className="font-mono">lib_symbols</span>, Y-flip, 2.54 mm grid, T-junctions &amp; <span className="font-mono">PWR_FLAG</span>
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 font-bold">NI Multisim</td>
                    <td className="py-2 px-3 font-mono">.ms14 (proprietary)</td>
                    <td className="py-2 px-3 font-medium">SPICE .cir + Auto-Layout</td>
                    <td className="py-2 px-3 font-medium">SPICE3f5 .cir Netlist</td>
                    <td className="py-2 px-3 text-[var(--fs-text-2)]">
                      Multisim: <span className="font-mono">Transfer » Export SPICE netlist</span>; node <span className="font-mono">0</span> maps to GND
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 font-bold">Proteus Design Suite</td>
                    <td className="py-2 px-3 font-mono">.pdsprj (proprietary)</td>
                    <td className="py-2 px-3 font-medium">SPICE Netlist / EDIF 2.0</td>
                    <td className="py-2 px-3 text-[var(--fs-ok-text)] font-semibold">
                      OrCAD EDIF 2.0 (.edf)
                    </td>
                    <td className="py-2 px-3 text-[var(--fs-text-2)]">
                      Proteus: <span className="font-mono">File » Import ECAD files</span> (100-mil grid, Union-Find nets)
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-3 space-y-1.5">
                <div className="flex items-center gap-1.5 font-bold text-[var(--fs-accent-text)]">
                  <Cpu className="w-4 h-4" />
                  <span>Electro-Pneumatic &amp; PLC Tag Boundary</span>
                </div>
                <ul className="space-y-1 text-[var(--fs-text-2)] list-disc pl-4">
                  <li>
                    <strong>Solenoid Coils (Y1, Y2):</strong> Exported as inductive coils (<span className="font-mono">100mH + 120Ω</span>) in SPICE and ISO symbols in KiCad/EDIF for flyback diode verification.
                  </li>
                  <li>
                    <strong>Reed / Limit Switches (a0, a1):</strong> Exported as SPST contacts preserving physical tag names.
                  </li>
                  <li>
                    <strong>Compact PLC 8I/8O:</strong> Exported as an 18-pin IC block (<span className="font-mono">I0.0–I0.7, Q0.0–Q0.7, +24V, 0V</span>) ready for PCB harness transfer.
                  </li>
                </ul>
              </div>

              <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-3 space-y-1.5">
                <div className="font-bold text-emerald-400">
                  Automated KiCad ERC &amp; Proteus Verification
                </div>
                <pre className="rounded bg-[#070c15] p-2 font-mono text-[10.5px] text-cyan-200 overflow-x-auto">
{`kicad-cli sch erc --severity-error \\
  --exit-code-violations \\
  --output erc_report.json exported_circuit.kicad_sch`}
                </pre>
                <p className="text-[11px] text-[var(--fs-text-2)] leading-relaxed">
                  In Proteus, inspect <strong>Phase 1 Parse Log</strong> and <strong>Phase 3 Netlist Verification</strong>; verify <span className="font-mono">VCC_24V</span> and <span className="font-mono">GND</span> under <em>Design » Configure Power Rails</em>.
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      <PreExportValidationModal
        open={Boolean(pendingValidation)}
        report={pendingValidation?.report ?? null}
        busy={validationBusy}
        onCancel={() => {
          if (!validationBusy) setPendingValidation(null);
        }}
        onInspectComponent={
          onSelectComponent
            ? (compId) => {
                setPendingValidation(null);
                onClose();
                onSelectComponent(compId);
              }
            : undefined
        }
        onExportAnyway={async () => {
          if (!pendingValidation) return;
          const action = pendingValidation.proceed;
          setValidationBusy(true);
          try {
            await action();
          } finally {
            setValidationBusy(false);
            setPendingValidation(null);
          }
        }}
      />
    </div>
  );
};
