import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownUp,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircuitBoard,
  Copy,
  Cpu,
  Download,
  FileCode2,
  FolderOpen,
  Layers,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import { CircuitComponent, CircuitConnection, CircuitData } from '../types/circuit';
import {
  createLibraryPresetsFromKiCadImport,
  exportCircuitToKiCadSch,
  exportPcbLayoutToKiCadPcb,
} from '../core/ecad/kicadBridge';
import { exportCircuitToSpiceNetlist } from '../core/ecad/spiceBridge';
import { exportCircuitToEdif } from '../core/ecad/edifExporter';
import {
  ECAD_ACCEPT_STRING,
  ParsedEcadFileResult,
  parseEcadFileContent,
} from '../core/ecad/ecadFileImport';
import {
  PcbLayoutResult,
  buildPcbLayoutFromCircuit,
  createDefaultPcbBoardConfig,
} from '../engine/ultiboardPcbEngine';
import { downloadTextArtifact } from '../utils/graphExport';
import { PartSnapshotTemplate } from '../utils/partSnapshots';
import { generateComponentThumbnailSvg } from '../utils/partSnapshotThumbnail';

export type EcadInteropTab = 'export' | 'import' | 'matrix';
export type EcadFormatId = 'kicad' | 'kicad_pcb' | 'spice' | 'edif';

export interface EcadInteropModalProps {
  open: boolean;
  initialTab?: EcadInteropTab;
  circuitName: string;
  components: CircuitComponent[];
  connections: CircuitConnection[];
  onClose: () => void;
  onImportCircuit: (circuit: CircuitData, sourceFormatLabel: string) => void;
  onAppendCircuit?: (circuit: CircuitData, sourceFormatLabel: string) => void;
  onOpenKiCadPcb?: (rawContent: string, fileName: string, layout: PcbLayoutResult) => void;
  onSaveAsLibraryPresets?: (presets: PartSnapshotTemplate[], sourceTitle: string) => void;
  existingSnapshotIds?: string[];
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

const SAMPLE_KICAD_PCB = `(kicad_pcb
  (version 20240108)
  (generator "pcbnew")
  (title_block (title "24V Solenoid Driver Board"))
  (general (thickness 1.6))
  (layers
    (0 "F.Cu" signal)
    (31 "B.Cu" signal)
    (44 "Edge.Cuts" user)
  )
  (net 0 "")
  (net 1 "VCC_24V")
  (net 2 "GATE_DRV")
  (net 3 "GND")
  (gr_rect (start 100 80) (end 180 135) (layer "Edge.Cuts") (width 0.15))
  (footprint "Package_TO_SOT_THT:TO-220-3_Vertical" (layer "F.Cu") (at 132 106)
    (property "Reference" "Q1")
    (property "Value" "IRLZ44N")
    (pad "1" thru_hole rect (at -2.54 0) (size 1.6 1.6) (drill 0.9) (layers "*.Cu" "*.Mask") (net 2 "GATE_DRV"))
    (pad "2" thru_hole circle (at 0 0) (size 1.6 1.6) (drill 0.9) (layers "*.Cu" "*.Mask") (net 1 "VCC_24V"))
    (pad "3" thru_hole circle (at 2.54 0) (size 1.6 1.6) (drill 0.9) (layers "*.Cu" "*.Mask") (net 3 "GND"))
  )
  (footprint "Resistor_THT:R_Axial_DIN0207_L6.3mm_D2.5mm_P10.16mm_Horizontal" (layer "F.Cu") (at 116 106)
    (property "Reference" "R1")
    (property "Value" "220R")
    (pad "1" thru_hole rect (at -5.08 0) (size 1.6 1.6) (drill 0.8) (layers "*.Cu" "*.Mask") (net 2 "GATE_DRV"))
    (pad "2" thru_hole circle (at 5.08 0) (size 1.6 1.6) (drill 0.8) (layers "*.Cu" "*.Mask") (net 3 "GND"))
  )
  (segment (start 121.08 106) (end 129.46 106) (width 0.5) (layer "F.Cu") (net 2))
  (segment (start 134.54 106) (end 152 106) (width 0.8) (layer "B.Cu") (net 3))
  (via (at 134.54 106) (size 0.9) (drill 0.45) (layers "F.Cu" "B.Cu") (net 3))
)`;

export const EcadInteropModal: React.FC<EcadInteropModalProps> = ({
  open,
  initialTab = 'export',
  circuitName,
  components,
  connections,
  onClose,
  onImportCircuit,
  onAppendCircuit,
  onOpenKiCadPcb,
  onSaveAsLibraryPresets,
  existingSnapshotIds = [],
  onStatus,
}) => {
  const [activeTab, setActiveTab] = useState<EcadInteropTab>(initialTab);
  const [exportFormat, setExportFormat] = useState<EcadFormatId>('kicad');
  const [includePwrFlags, setIncludePwrFlags] = useState(true);
  const [inductiveSolenoid, setInductiveSolenoid] = useState(true);
  const [copied, setCopied] = useState(false);
  const [showExportPreview, setShowExportPreview] = useState(false);

  // Import state (file-first with optional advanced raw source disclosure)
  const [importText, setImportText] = useState('');
  const [importFilename, setImportFilename] = useState('');
  const [importFileSizeBytes, setImportFileSizeBytes] = useState<number | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [showRawImport, setShowRawImport] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (open && initialTab) {
      setActiveTab(initialTab);
    }
  }, [open, initialTab]);

  const circuitData = useMemo<CircuitData>(
    () => ({
      name: circuitName || 'MechaSim_Circuit',
      mode: 'electrical',
      components,
      connections,
    }),
    [circuitName, components, connections]
  );

  const kicadExport = useMemo(
    () => exportCircuitToKiCadSch(circuitData, { includePwrFlags }),
    [circuitData, includePwrFlags]
  );

  const pcbExport = useMemo(() => {
    const cleanBoardName =
      (circuitName || 'MechaSim_Circuit').replace(/[^A-Za-z0-9_-]/g, '_') || 'MechaSim_PCB';
    const layout = buildPcbLayoutFromCircuit(components, connections, {
      ...createDefaultPcbBoardConfig(),
      boardName: cleanBoardName,
    });
    const exported = exportPcbLayoutToKiCadPcb(layout);
    return {
      ...exported,
      footprintCount: layout.footprints.length,
      traceCount: layout.traces.length,
      viaCount: layout.vias.length,
      drcPassed: layout.drc.passed,
      blockingIssues: layout.drc.violations.filter((violation) => violation.severity === 'error').length,
    };
  }, [circuitName, components, connections]);

  const spiceExport = useMemo(
    () =>
      exportCircuitToSpiceNetlist(circuitData, {
        inductiveSolenoidModel: inductiveSolenoid,
        includeDeviceModels: true,
      }),
    [circuitData, inductiveSolenoid]
  );

  const edifExport = useMemo(() => exportCircuitToEdif(circuitData), [circuitData]);

  const activeExportContent =
    exportFormat === 'kicad'
      ? kicadExport.content
      : exportFormat === 'kicad_pcb'
        ? pcbExport.content
        : exportFormat === 'spice'
          ? spiceExport.content
          : edifExport.content;

  const activeExportFilename =
    exportFormat === 'kicad'
      ? kicadExport.filename
      : exportFormat === 'kicad_pcb'
        ? pcbExport.filename
        : exportFormat === 'spice'
          ? spiceExport.filename
          : edifExport.filename;

  const parsedImport = useMemo<{
    result: ParsedEcadFileResult | null;
    error: string | null;
  } | null>(() => {
    if (!importText.trim()) return null;
    try {
      const result = parseEcadFileContent(importText, importFilename || 'imported_design');
      return { result, error: null };
    } catch (err) {
      return {
        result: null,
        error: err instanceof Error ? err.message : 'Failed to parse ECAD file.',
      };
    }
  }, [importText, importFilename]);

  if (!open) return null;

  const handleCopy = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(activeExportContent).catch(() => {});
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  const handleDownload = () => {
    if (exportFormat === 'kicad_pcb' && !pcbExport.drcPassed) {
      onStatus?.('PCB export blocked: resolve footprint mapping and validation errors first.');
      return;
    }
    downloadTextArtifact(activeExportContent, activeExportFilename, 'text/plain;charset=utf-8');
    onStatus?.(`Exported ${activeExportFilename}`);
  };

  const handleDownloadAllFormats = () => {
    const artifacts = [
      { content: kicadExport.content, filename: kicadExport.filename },
      ...(pcbExport.drcPassed ? [{ content: pcbExport.content, filename: pcbExport.filename }] : []),
      { content: spiceExport.content, filename: spiceExport.filename },
      { content: edifExport.content, filename: edifExport.filename },
    ];
    artifacts.forEach((art, idx) => {
      setTimeout(() => {
        downloadTextArtifact(art.content, art.filename, 'text/plain;charset=utf-8');
      }, idx * 120);
    });
    onStatus?.(`Exported ${artifacts.length} ECAD files${pcbExport.drcPassed ? '' : ' (PCB omitted because validation has blocking errors)'}`);
  };

  const loadFileIntoImportState = (file: File) => {
    setImportFilename(file.name);
    setImportFileSizeBytes(file.size);
    const reader = new FileReader();
    reader.onload = () => {
      setImportText(typeof reader.result === 'string' ? reader.result : '');
    };
    reader.readAsText(file);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    loadFileIntoImportState(file);
    e.target.value = '';
  };

  const handleDropFile = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    loadFileIntoImportState(file);
  };

  const handleClearLoadedFile = () => {
    setImportText('');
    setImportFilename('');
    setImportFileSizeBytes(null);
  };

  const exportTargetDescription =
    exportFormat === 'kicad'
      ? 'Open directly in KiCad 8 or 9 Schematic Editor (Eeschema). Includes self-contained lib_symbols, 2.54 mm grid alignment, and T-junction dots.'
      : exportFormat === 'kicad_pcb'
        ? 'Open in KiCad 8 or 9 PCB Editor (Pcbnew) for review. Footprint and pin-map limitations must be resolved and validated before fabrication.'
        : exportFormat === 'spice'
          ? 'Import via Transfer / Open Netlist in NI Multisim, LTspice, or ngspice for transient and AC frequency sweeps.'
          : 'Import via File » Import ECAD Files in Proteus Design Suite or OrCAD Capture with unified power and ground nets.';

  const loadedParsed = parsedImport?.result ?? null;
  const loadedError = parsedImport?.error ?? null;

  return (
    <div
      data-testid="ecad-interop-modal"
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl h-[88vh] bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded-xl shadow-2xl flex flex-col overflow-hidden text-[var(--fs-text-1)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[var(--fs-accent-soft)] border border-[var(--fs-accent-border)] flex items-center justify-center text-[var(--fs-accent-text)] shrink-0">
              <ArrowDownUp className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold tracking-tight truncate">
                ECAD File Import &amp; Export
              </h2>
              <p className="text-xs text-[var(--fs-text-3)] truncate">
                KiCad (.kicad_sch, .kicad_pcb) · Multisim &amp; LTspice (.cir) · Proteus EDIF 2.0 (.edf)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="ecad-tab-export"
              onClick={() => setActiveTab('export')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold border cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'export'
                  ? 'bg-[var(--fs-accent)] text-white border-[var(--fs-accent)]'
                  : 'bg-[var(--fs-elevated)] text-[var(--fs-text-2)] border-[var(--fs-border)] hover:text-[var(--fs-text-1)]'
              }`}
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export File</span>
            </button>
            <button
              type="button"
              data-testid="ecad-tab-import"
              onClick={() => setActiveTab('import')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold border cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'import'
                  ? 'bg-[var(--fs-accent)] text-white border-[var(--fs-accent)]'
                  : 'bg-[var(--fs-elevated)] text-[var(--fs-text-2)] border-[var(--fs-border)] hover:text-[var(--fs-text-1)]'
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import File</span>
            </button>
            <button
              type="button"
              data-testid="ecad-tab-matrix"
              onClick={() => setActiveTab('matrix')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold border cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'matrix'
                  ? 'bg-[var(--fs-accent)] text-white border-[var(--fs-accent)]'
                  : 'bg-[var(--fs-elevated)] text-[var(--fs-text-2)] border-[var(--fs-border)] hover:text-[var(--fs-text-1)]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Compatibility Guide</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close ECAD File Import and Export"
              className="ml-1 p-1.5 rounded-md text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* ================================================================= */}
        {/* EXPORT TAB — FILE-FIRST DOWNLOAD WORKFLOW                         */}
        {/* ================================================================= */}
        {activeTab === 'export' && (
          <div
            data-testid="ecad-panel-export"
            className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden"
          >
            {/* Left format selector & export rules */}
            <div className="w-full lg:w-80 shrink-0 border-b lg:border-b-0 lg:border-r border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-4 overflow-y-auto space-y-4 text-xs">
              <div className="text-xs font-semibold text-[var(--fs-text-2)]">
                Choose Export Format
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  data-testid="ecad-format-kicad"
                  onClick={() => setExportFormat('kicad')}
                  className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                    exportFormat === 'kicad'
                      ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)]'
                      : 'bg-[var(--fs-surface)] border-[var(--fs-border)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
                  }`}
                >
                  <div className="flex items-center justify-between font-semibold">
                    <span>KiCad 8 / 9 Schematic</span>
                    <span className="font-mono text-[11px]">.kicad_sch</span>
                  </div>
                  <div className="text-[11px] opacity-80 mt-0.5">
                    2D schematic sheet · Embedded lib_symbols, wires &amp; junctions
                  </div>
                </button>

                <button
                  type="button"
                  data-testid="ecad-format-kicad-pcb"
                  onClick={() => setExportFormat('kicad_pcb')}
                  className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                    exportFormat === 'kicad_pcb'
                      ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)]'
                      : 'bg-[var(--fs-surface)] border-[var(--fs-border)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
                  }`}
                >
                  <div className="flex items-center justify-between font-semibold">
                    <span>KiCad 8 / 9 2-Layer PCB</span>
                    <span className="font-mono text-[11px]">.kicad_pcb</span>
                  </div>
                  <div className="text-[11px] opacity-80 mt-0.5">
                    Auto-routed footprints, F.Cu / B.Cu tracks &amp; vias
                  </div>
                </button>

                <button
                  type="button"
                  data-testid="ecad-format-spice"
                  onClick={() => setExportFormat('spice')}
                  className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                    exportFormat === 'spice'
                      ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)]'
                      : 'bg-[var(--fs-surface)] border-[var(--fs-border)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
                  }`}
                >
                  <div className="flex items-center justify-between font-semibold">
                    <span>Multisim / SPICE Netlist</span>
                    <span className="font-mono text-[11px]">.cir</span>
                  </div>
                  <div className="text-[11px] opacity-80 mt-0.5">
                    Universal SPICE3f5 netlist for NI Multisim &amp; LTspice
                  </div>
                </button>

                <button
                  type="button"
                  data-testid="ecad-format-edif"
                  onClick={() => setExportFormat('edif')}
                  className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                    exportFormat === 'edif'
                      ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)]'
                      : 'bg-[var(--fs-surface)] border-[var(--fs-border)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
                  }`}
                >
                  <div className="flex items-center justify-between font-semibold">
                    <span>Proteus EDIF 2.0.0</span>
                    <span className="font-mono text-[11px]">.edf</span>
                  </div>
                  <div className="text-[11px] opacity-80 mt-0.5">
                    OrCAD v9.2/v17.2 dialect · 100-mil grid &amp; unified power nets
                  </div>
                </button>
              </div>

              {/* Format-specific export toggles */}
              <div className="pt-3 border-t border-[var(--fs-border)] space-y-2">
                <div className="text-xs font-semibold text-[var(--fs-text-2)]">Export Options</div>
                {exportFormat === 'kicad' && (
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includePwrFlags}
                      onChange={(e) => setIncludePwrFlags(e.target.checked)}
                      className="mt-0.5 accent-sky-600"
                    />
                    <span className="text-[11px] text-[var(--fs-text-2)]">
                      Embed <span className="font-mono">power:PWR_FLAG</span> on +24V / GND rails for clean KiCad ERC
                    </span>
                  </label>
                )}
                {exportFormat === 'kicad_pcb' && (
                  <div className="text-[11px] text-[var(--fs-text-2)] leading-relaxed">
                    Generates a 2-layer <span className="font-mono">F.Cu / B.Cu</span> board ready for KiCad Pcbnew and Gerber fabrication.
                  </div>
                )}
                {exportFormat === 'spice' && (
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={inductiveSolenoid}
                      onChange={(e) => setInductiveSolenoid(e.target.checked)}
                      className="mt-0.5 accent-sky-600"
                    />
                    <span className="text-[11px] text-[var(--fs-text-2)]">
                      Export solenoid coils (Y1/Y2) as inductive <span className="font-mono">100mH + 120Ω</span> loads
                    </span>
                  </label>
                )}
                {exportFormat === 'edif' && (
                  <div className="text-[11px] text-[var(--fs-text-2)] leading-relaxed">
                    Enforces 100-mil spacing, identifier escaping, and unified{' '}
                    <span className="font-mono">VCC_24V</span> / <span className="font-mono">GND</span> nets.
                  </div>
                )}
              </div>
            </div>

            {/* Right: Ready-to-Download File Card + Collapsed Advanced Source Preview */}
            <div className="flex-1 min-w-0 min-h-0 flex flex-col p-5 gap-4 overflow-y-auto">
              {kicadExport.symbolCount === 0 && (
                <div className="rounded-lg border border-[var(--fs-warn-border)] bg-[var(--fs-warn-soft)] p-3 text-xs text-[var(--fs-warn-text)] flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    The current canvas contains only hydraulic/pneumatic symbols ({kicadExport.filteredFluidCount} fluid parts excluded). Add electrical components (power rail, switches, relays, solenoids, PLC, resistors, or transistors) to populate the ECAD export.
                  </span>
                </div>
              )}
              {exportFormat === 'kicad_pcb' && !pcbExport.drcPassed && (
                <div role="alert" data-testid="ecad-pcb-export-blocked" className="rounded-lg border border-[var(--fs-warn-border)] bg-[var(--fs-warn-soft)] p-3 text-xs text-[var(--fs-warn-text)]">
                  PCB download is blocked: {pcbExport.blockingIssues} blocking validation issue(s) remain. Correct the footprint pin mapping and source connectivity first.
                </div>
              )}

              {/* Primary Export File Card */}
              <div className="rounded-xl border border-[var(--fs-border-strong)] bg-[var(--fs-surface-alt)] p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-11 h-11 rounded-lg bg-[var(--fs-surface)] border border-[var(--fs-border)] flex items-center justify-center text-[var(--fs-accent-text)] shrink-0">
                      {exportFormat === 'kicad_pcb' ? (
                        <CircuitBoard className="w-5 h-5" />
                      ) : (
                        <FileCode2 className="w-5 h-5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold font-mono text-[var(--fs-text-1)] truncate">
                        {activeExportFilename}
                      </div>
                      <div className="text-xs text-[var(--fs-text-3)] mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                        <span>{(activeExportContent.length / 1024).toFixed(1)} KB</span>
                        <span aria-hidden="true">·</span>
                        {exportFormat === 'kicad' && (
                          <>
                            <span>{kicadExport.symbolCount} electrical parts</span>
                            <span aria-hidden="true">·</span>
                            <span>{kicadExport.wireSegmentCount} wires</span>
                            <span aria-hidden="true">·</span>
                            <span>{kicadExport.junctionCount} junctions</span>
                          </>
                        )}
                        {exportFormat === 'kicad_pcb' && (
                          <>
                            <span>{pcbExport.footprintCount} footprints</span>
                            <span aria-hidden="true">·</span>
                            <span>{pcbExport.traceCount} tracks</span>
                            <span aria-hidden="true">·</span>
                            <span>{pcbExport.viaCount} vias</span>
                          </>
                        )}
                        {exportFormat === 'spice' && (
                          <>
                            <span>{spiceExport.elementCount} SPICE elements</span>
                            <span aria-hidden="true">·</span>
                            <span>{spiceExport.netCount} nets</span>
                          </>
                        )}
                        {exportFormat === 'edif' && (
                          <>
                            <span>{edifExport.instanceCount} instances</span>
                            <span aria-hidden="true">·</span>
                            <span>{edifExport.netCount} disjoint nets</span>
                          </>
                        )}
                        {kicadExport.filteredFluidCount > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{kicadExport.filteredFluidCount} fluid parts filtered</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <p className="text-xs text-[var(--fs-text-2)] leading-relaxed">
                  {exportTargetDescription}
                </p>

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    data-testid="ecad-download-export-btn"
                    onClick={handleDownload}
                    disabled={exportFormat === 'kicad_pcb' && !pcbExport.drcPassed}
                    title={exportFormat === 'kicad_pcb' && !pcbExport.drcPassed ? 'Resolve PCB validation errors before downloading' : undefined}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Download className="w-4 h-4" />
                    <span>Download {activeExportFilename}</span>
                  </button>

                  <button
                    type="button"
                    data-testid="ecad-download-all-btn"
                    onClick={handleDownloadAllFormats}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-xs font-medium text-[var(--fs-text-1)] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5 text-[var(--fs-accent-text)]" />
                    <span>Download All 4 Formats</span>
                  </button>
                </div>
              </div>

              {/* Collapsed Advanced Raw Source Inspection */}
              <div className="border-t border-[var(--fs-border)] pt-3">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    data-testid="ecad-toggle-export-preview-btn"
                    aria-expanded={showExportPreview}
                    onClick={() => setShowExportPreview((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] cursor-pointer whitespace-nowrap"
                  >
                    {showExportPreview ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5" />
                    )}
                    <span>Inspect Generated File Source (Advanced)</span>
                  </button>

                  {showExportPreview && (
                    <button
                      type="button"
                      data-testid="ecad-copy-export-btn"
                      onClick={handleCopy}
                    disabled={exportFormat === 'kicad_pcb' && !pcbExport.drcPassed}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] hover:bg-[var(--fs-elevated)] text-[11px] font-medium cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {copied ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copied ? 'Copied' : 'Copy Source'}</span>
                    </button>
                  )}
                </div>

                {showExportPreview && (
                  <pre
                    data-testid="ecad-export-preview"
                    className="mt-2.5 max-h-80 overflow-auto rounded-lg border border-[var(--fs-border-strong)] bg-[#070c15] p-3 font-mono text-[11px] leading-relaxed text-sky-100 select-text"
                  >
                    {activeExportContent}
                  </pre>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* IMPORT TAB — DRAG & DROP FILE UPLOAD FIRST                        */}
        {/* ================================================================= */}
        {activeTab === 'import' && (
          <div
            data-testid="ecad-panel-import"
            className="flex-1 min-h-0 flex flex-col p-5 gap-4 overflow-y-auto text-xs"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept={ECAD_ACCEPT_STRING}
              onChange={handleFileChange}
              className="hidden"
            />

            {/* Primary Dropzone */}
            <div
              data-testid="ecad-dropzone"
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={handleDropFile}
              onClick={() => fileInputRef.current?.click()}
              className={`rounded-xl border border-dashed p-6 text-center transition-colors cursor-pointer ${
                dragActive
                  ? 'border-[var(--fs-accent)] bg-[var(--fs-accent-soft)]'
                  : 'border-[var(--fs-border-strong)] bg-[var(--fs-surface-alt)] hover:border-[var(--fs-accent)]'
              }`}
            >
              <Upload
                className="w-7 h-7 mx-auto mb-2.5"
                style={{ color: 'var(--fs-accent-text)' }}
              />
              <div className="text-sm font-semibold text-[var(--fs-text-1)]">
                Drop a KiCad, SPICE, or EDIF file here, or click to browse
              </div>
              <div className="text-xs font-mono text-[var(--fs-text-3)] mt-1">
                .kicad_sch · .kicad_pcb · .cir · .sp · .net · .edf · .edif
              </div>
              <div className="mt-3.5 flex justify-center">
                <button
                  type="button"
                  data-testid="ecad-upload-file-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    fileInputRef.current?.click();
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--fs-accent)] hover:opacity-90 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>Choose File from Computer</span>
                </button>
              </div>
            </div>

            {/* Built-in Sample Files Strip */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-[var(--fs-text-3)] mr-1">
                Or test with a sample file:
              </span>
              <button
                type="button"
                data-testid="ecad-load-sample-kicad"
                onClick={() => {
                  setImportFilename('sample_solenoid.kicad_sch');
                  setImportFileSizeBytes(SAMPLE_KICAD_SCH.length);
                  setImportText(SAMPLE_KICAD_SCH);
                }}
                className="px-3 py-1.5 rounded-md border border-[var(--fs-border-strong)] bg-[var(--fs-surface-alt)] hover:bg-[var(--fs-elevated)] font-medium cursor-pointer whitespace-nowrap"
              >
                Sample KiCad Schematic (.kicad_sch)
              </button>
              <button
                type="button"
                data-testid="ecad-load-sample-kicad-pcb"
                onClick={() => {
                  setImportFilename('solenoid_driver.kicad_pcb');
                  setImportFileSizeBytes(SAMPLE_KICAD_PCB.length);
                  setImportText(SAMPLE_KICAD_PCB);
                }}
                className="px-3 py-1.5 rounded-md border border-[var(--fs-border-strong)] bg-[var(--fs-surface-alt)] hover:bg-[var(--fs-elevated)] font-medium cursor-pointer whitespace-nowrap"
              >
                Sample KiCad PCB (.kicad_pcb)
              </button>
              <button
                type="button"
                data-testid="ecad-load-sample-spice"
                onClick={() => {
                  setImportFilename('multisim_solenoid.cir');
                  setImportFileSizeBytes(SAMPLE_SPICE_NETLIST.length);
                  setImportText(SAMPLE_SPICE_NETLIST);
                }}
                className="px-3 py-1.5 rounded-md border border-[var(--fs-border-strong)] bg-[var(--fs-surface-alt)] hover:bg-[var(--fs-elevated)] font-medium cursor-pointer whitespace-nowrap"
              >
                Sample Multisim SPICE (.cir)
              </button>
              <button
                type="button"
                data-testid="ecad-load-sample-edif"
                onClick={() => {
                  setImportFilename('proteus_roundtrip.edf');
                  setImportFileSizeBytes(edifExport.content.length);
                  setImportText(edifExport.content);
                }}
                className="px-3 py-1.5 rounded-md border border-[var(--fs-border-strong)] bg-[var(--fs-surface-alt)] hover:bg-[var(--fs-elevated)] font-medium cursor-pointer whitespace-nowrap"
              >
                Round-Trip Current Circuit (.edf)
              </button>
            </div>

            {/* Loaded / Parsed File Summary Card */}
            {(loadedParsed || loadedError) && (
              <div
                data-testid="ecad-import-summary"
                className={`rounded-xl border p-4 space-y-3 ${
                  loadedError
                    ? 'border-[var(--fs-err-border)] bg-[var(--fs-err-soft)] text-[var(--fs-err-text)]'
                    : 'border-[var(--fs-border-strong)] bg-[var(--fs-surface-alt)] text-[var(--fs-text-1)]'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    {loadedError ? (
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[var(--fs-err-text)]" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[var(--fs-ok-text)]" />
                    )}
                    <div className="min-w-0">
                      <div className="font-semibold text-sm truncate">
                        {importFilename || 'Loaded ECAD File'}
                      </div>
                      {loadedParsed && (
                        <div className="text-xs text-[var(--fs-text-3)] mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                          <span className="text-[var(--fs-ok-text)] font-medium">
                            {loadedParsed.formatLabel}
                          </span>
                          {importFileSizeBytes !== null && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{(importFileSizeBytes / 1024).toFixed(1)} KB</span>
                            </>
                          )}
                          {loadedParsed.kind === 'schematic' ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{loadedParsed.componentCount} Components</span>
                              <span aria-hidden="true">·</span>
                              <span>{loadedParsed.connectionCount} Wires</span>
                              {loadedParsed.fidelitySummary && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>
                                    {loadedParsed.fidelitySummary.exactCount} exact mapped
                                  </span>
                                </>
                              )}
                            </>
                          ) : (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{loadedParsed.footprintCount} Footprints</span>
                              <span aria-hidden="true">·</span>
                              <span>{loadedParsed.traceCount} Copper Segments</span>
                              <span aria-hidden="true">·</span>
                              <span>{loadedParsed.viaCount} Vias</span>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleClearLoadedFile}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--fs-border)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[11px] font-medium text-[var(--fs-text-2)] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Clear</span>
                  </button>
                </div>

                {loadedError && <div className="text-xs">{loadedError}</div>}

                {loadedParsed && loadedParsed.kind === 'schematic' && loadedParsed.componentCount > 0 && (
                  <div className="pt-2 border-t border-[var(--fs-border)]">
                    <div className="text-[11px] font-medium text-[var(--fs-text-3)] mb-2">
                      Parsed Parts Preview
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5">
                      {loadedParsed.circuit.components.slice(0, 12).map((comp) => (
                        <div
                          key={comp.id}
                          className="px-2.5 py-1.5 rounded border border-[var(--fs-border)] bg-[var(--fs-surface)] text-[11px] truncate"
                        >
                          <span className="font-mono font-semibold text-[var(--fs-text-1)]">
                            {comp.name}
                          </span>
                          <span className="text-[var(--fs-text-3)] ml-1.5">
                            {comp.type.replace(/_/g, ' ')}
                          </span>
                        </div>
                      ))}
                      {loadedParsed.circuit.components.length > 12 && (
                        <div className="px-2.5 py-1.5 rounded border border-[var(--fs-border)] bg-[var(--fs-surface)] text-[11px] text-[var(--fs-text-3)] tabular-nums">
                          +{loadedParsed.circuit.components.length - 12} more parts
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {loadedParsed && loadedParsed.kind === 'pcb' && (
                  <div className="pt-2 border-t border-[var(--fs-border)] text-xs text-[var(--fs-text-2)] tabular-nums">
                    Board: <span className="font-semibold text-[var(--fs-text-1)]">{loadedParsed.boardTitle}</span>
                    {' · '}
                    {loadedParsed.layout.config.widthMm.toFixed(1)} ×{' '}
                    {loadedParsed.layout.config.heightMm.toFixed(1)} mm
                  </div>
                )}

                {loadedParsed && loadedParsed.warnings.length > 0 && (
                  <div className="space-y-1 text-[11px] text-[var(--fs-warn-text)]">
                    {loadedParsed.warnings.map((w, i) => (
                      <div key={i}>• {w}</div>
                    ))}
                  </div>
                )}

                {/* Import Actions */}
                {loadedParsed && loadedParsed.kind === 'schematic' && loadedParsed.componentCount > 0 && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      data-testid="ecad-commit-import-btn"
                      onClick={() => {
                        onImportCircuit(loadedParsed.circuit, loadedParsed.formatLabel);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>
                        Open on Canvas ({loadedParsed.componentCount} Parts)
                      </span>
                    </button>

                    {onAppendCircuit && (
                      <button
                        type="button"
                        data-testid="ecad-append-import-btn"
                        onClick={() => {
                          onAppendCircuit(loadedParsed.circuit, loadedParsed.formatLabel);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[var(--fs-accent-border)] bg-[var(--fs-accent-soft)] hover:bg-[var(--fs-accent)] text-[var(--fs-text-1)] hover:text-white text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap"
                      >
                        <Layers className="w-3.5 h-3.5" />
                        <span>Insert into Current Circuit</span>
                      </button>
                    )}

                    {onSaveAsLibraryPresets && (
                      <button
                        type="button"
                        data-testid="ecad-save-library-preset-btn"
                        onClick={() => {
                          const presets = createLibraryPresetsFromKiCadImport(
                            {
                              circuit: loadedParsed.circuit,
                              componentCount: loadedParsed.componentCount,
                              connectionCount: loadedParsed.connectionCount,
                              warnings: loadedParsed.warnings,
                              unmappedLibIds: loadedParsed.unmappedLibIds ?? [],
                              fidelitySummary: loadedParsed.fidelitySummary ?? {
                                exactCount: loadedParsed.componentCount,
                                behavioralCount: 0,
                                unmappedCount: 0,
                              },
                            },
                            existingSnapshotIds,
                            (comp) => generateComponentThumbnailSvg(comp)
                          );
                          onSaveAsLibraryPresets(
                            presets,
                            loadedParsed.circuit.name || 'ECAD Design'
                          );
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-1)] text-xs font-medium cursor-pointer transition-colors whitespace-nowrap"
                      >
                        <Cpu className="w-3.5 h-3.5 text-[var(--fs-accent-text)]" />
                        <span>Save to Symbol Library</span>
                      </button>
                    )}
                  </div>
                )}

                {loadedParsed && loadedParsed.kind === 'pcb' && onOpenKiCadPcb && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      data-testid="ecad-open-pcb-btn"
                      onClick={() => {
                        onOpenKiCadPcb(
                          importText,
                          importFilename || `${loadedParsed.boardTitle}.kicad_pcb`,
                          loadedParsed.layout
                        );
                        onClose();
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      <CircuitBoard className="w-3.5 h-3.5" />
                      <span>Open in 2-Layer PCB Workbench</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Collapsed Advanced Raw Source Paste / Edit */}
            <div className="border-t border-[var(--fs-border)] pt-3">
              <button
                type="button"
                data-testid="ecad-toggle-raw-import-btn"
                aria-expanded={showRawImport}
                onClick={() => setShowRawImport((prev) => !prev)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] cursor-pointer whitespace-nowrap"
              >
                {showRawImport ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
                <span>Advanced: Paste or Edit Raw Source Text</span>
              </button>

              {showRawImport && (
                <textarea
                  data-testid="ecad-import-textarea"
                  value={importText}
                  onChange={(e) => {
                    setImportText(e.target.value);
                    if (!importFilename) setImportFilename('pasted_source');
                  }}
                  rows={8}
                  placeholder="Optional: paste KiCad (.kicad_sch / .kicad_pcb), SPICE (.cir), or EDIF 2.0 (.edf) text directly..."
                  className="mt-2.5 w-full rounded-lg border border-[var(--fs-border-strong)] bg-[#070c15] p-3 font-mono text-[11px] text-emerald-100 focus:outline-none focus:border-[var(--fs-accent)]"
                />
              )}
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* MATRIX & VERIFICATION GUIDE TAB                                   */}
        {/* ================================================================= */}
        {activeTab === 'matrix' && (
          <div
            data-testid="ecad-panel-matrix"
            className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4 text-xs"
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
                    <td className="py-2 px-3 font-semibold">KiCad 6–9</td>
                    <td className="py-2 px-3 font-mono">.kicad_sch / .kicad_pcb</td>
                    <td className="py-2 px-3 text-[var(--fs-ok-text)] font-semibold">
                      Full 2D Schematic + 2-Layer PCB
                    </td>
                    <td className="py-2 px-3 text-[var(--fs-ok-text)] font-semibold">
                      Valid .kicad_sch &amp; .kicad_pcb
                    </td>
                    <td className="py-2 px-3 text-[var(--fs-text-2)]">
                      Self-contained <span className="font-mono">lib_symbols</span>, Y-flip, 2.54 mm grid, T-junctions &amp; <span className="font-mono">PWR_FLAG</span>
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 font-semibold">NI Multisim / LTspice</td>
                    <td className="py-2 px-3 font-mono">.cir / .sp / .net</td>
                    <td className="py-2 px-3 font-medium">SPICE + Auto-Layout</td>
                    <td className="py-2 px-3 font-medium">SPICE3f5 .cir Netlist</td>
                    <td className="py-2 px-3 text-[var(--fs-text-2)]">
                      Multisim: <span className="font-mono">Transfer » Export SPICE netlist</span>; node <span className="font-mono">0</span> maps to GND
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 font-semibold">Proteus Design Suite</td>
                    <td className="py-2 px-3 font-mono">.edf / .edif</td>
                    <td className="py-2 px-3 font-medium">EDIF 2.0 / SPICE</td>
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
              <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-3.5 space-y-1.5">
                <div className="flex items-center gap-1.5 font-semibold text-[var(--fs-accent-text)]">
                  <Cpu className="w-4 h-4" />
                  <span>Electro-Pneumatic &amp; PLC Tag Boundary</span>
                </div>
                <ul className="space-y-1 text-[var(--fs-text-2)] list-disc pl-4">
                  <li>
                    <strong>Solenoid Coils (Y1, Y2):</strong> Exported as inductive coils (<span className="font-mono">100mH + 120Ω</span>) in SPICE and ISO symbols in KiCad/EDIF.
                  </li>
                  <li>
                    <strong>Reed / Limit Switches (a0, a1):</strong> Exported as SPST contacts preserving physical tag names.
                  </li>
                  <li>
                    <strong>Compact PLC 8I/8O:</strong> Exported as an 18-pin IC block (<span className="font-mono">I0.0–I0.7, Q0.0–Q0.7, +24V, 0V</span>).
                  </li>
                </ul>
              </div>

              <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-3.5 space-y-1.5">
                <div className="font-semibold text-[var(--fs-ok-text)]">
                  Automated KiCad ERC &amp; Proteus Verification
                </div>
                <pre className="rounded bg-[#070c15] p-2.5 font-mono text-[10.5px] text-cyan-200 overflow-x-auto">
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
    </div>
  );
};
