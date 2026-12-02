import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownUp,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  FileCode2,
  FolderOpen,
  Layers,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { CircuitComponent, CircuitConnection, CircuitData } from '../types/circuit';
import { exportCircuitToKiCadSch, importKiCadSchematic } from '../core/ecad/kicadBridge';
import {
  exportCircuitToSpiceNetlist,
  importSpiceNetlistToCircuit,
} from '../core/ecad/spiceBridge';
import { exportCircuitToEdif, importEdifToCircuit } from '../core/ecad/edifExporter';
import { downloadTextArtifact } from '../utils/graphExport';
import { runCircuitErc, type ErcReport } from '../engine/validationLab';

export type EcadInteropTab = 'export' | 'import' | 'matrix';
export type EcadFormatId = 'kicad' | 'spice' | 'edif';

export interface EcadInteropModalProps {
  open: boolean;
  initialTab?: EcadInteropTab;
  circuitName: string;
  components: CircuitComponent[];
  connections: CircuitConnection[];
  onClose: () => void;
  onImportCircuit: (circuit: CircuitData, sourceFormatLabel: string) => void;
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

function detectImportFormat(text: string, filename = ''): EcadFormatId | null {
  const lowerFile = filename.toLowerCase();
  if (lowerFile.endsWith('.kicad_sch')) return 'kicad';
  if (lowerFile.endsWith('.edf') || lowerFile.endsWith('.edif')) return 'edif';
  if (lowerFile.endsWith('.cir') || lowerFile.endsWith('.net') || lowerFile.endsWith('.sp')) {
    return 'spice';
  }
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('(kicad_sch')) return 'kicad';
  if (trimmed.startsWith('(edif')) return 'edif';
  return 'spice';
}

export const EcadInteropModal: React.FC<EcadInteropModalProps> = ({
  open,
  initialTab = 'export',
  circuitName,
  components,
  connections,
  onClose,
  onImportCircuit,
  onStatus,
}) => {
  const [activeTab, setActiveTab] = useState<EcadInteropTab>(initialTab);
  const [exportFormat, setExportFormat] = useState<EcadFormatId>('kicad');
  const [includePwrFlags, setIncludePwrFlags] = useState(true);
  const [inductiveSolenoid, setInductiveSolenoid] = useState(true);
  const [copied, setCopied] = useState(false);

  // Import state
  const [importText, setImportText] = useState('');
  const [importFilename, setImportFilename] = useState('');
  const [ercReport, setErcReport] = useState<ErcReport | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (open && initialTab) {
      setActiveTab(initialTab);
    }
  }, [open, initialTab]);

  const circuitData = useMemo<CircuitData>(
    () => ({
      name: circuitName || 'RoboSim_Circuit',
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
      : exportFormat === 'spice'
        ? spiceExport.content
        : edifExport.content;

  const activeExportFilename =
    exportFormat === 'kicad'
      ? kicadExport.filename
      : exportFormat === 'spice'
        ? spiceExport.filename
        : edifExport.filename;

  const parsedImport = useMemo(() => {
    const fmt = detectImportFormat(importText, importFilename);
    if (!fmt || !importText.trim()) return null;
    try {
      if (fmt === 'kicad') {
        const res = importKiCadSchematic(importText);
        return {
          format: 'kicad' as const,
          formatLabel: 'KiCad 8/9 (.kicad_sch)',
          circuit: res.circuit,
          componentCount: res.componentCount,
          connectionCount: res.connectionCount,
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
          componentCount: res.componentCount,
          connectionCount: res.connectionCount,
          warnings: res.warnings,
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
        componentCount: res.componentCount,
        connectionCount: res.connectionCount,
        warnings: res.warnings,
        error: null as string | null,
      };
    } catch (err) {
      return {
        format: fmt,
        formatLabel:
          fmt === 'kicad'
            ? 'KiCad (.kicad_sch)'
            : fmt === 'edif'
              ? 'EDIF 2.0 (.edf)'
              : 'SPICE (.cir)',
        circuit: null,
        componentCount: 0,
        connectionCount: 0,
        warnings: [],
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
    downloadTextArtifact(activeExportContent, activeExportFilename, 'text/plain;charset=utf-8');
    onStatus?.(`Exported ${activeExportFilename}`);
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
    <div role="button" tabIndex={0}
      data-testid="ecad-interop-modal"
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div role="button" tabIndex={0}
        className="w-full max-w-5xl h-[88vh] bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded-xl shadow-2xl flex flex-col overflow-hidden text-[var(--fs-text-1)]"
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
                ECAD Interoperability Bridge — KiCad, Multisim &amp; Proteus
              </h2>
              <p className="text-[11px] text-[var(--fs-text-3)]">
                Unified Electrical Netlist + 2D Schematic Graph · Round-trip{' '}
                <span className="font-mono">.kicad_sch</span>, SPICE{' '}
                <span className="font-mono">.cir</span>, &amp; EDIF 2.0{' '}
                <span className="font-mono">.edf</span>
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
              {ercReport ? (ercReport.passed ? 'ERC: Passed' : `ERC: ${ercReport.errorCount} Errors`) : 'Run ERC Check'}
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
              <span>Export ECAD</span>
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
              <span>Import ECAD</span>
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
              aria-label="Close ECAD Interoperability Bridge"
              className="ml-1 p-1.5 rounded-md text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* ================================================================= */}
        {/* EXPORT TAB                                                        */}
        {/* ================================================================= */}
        {activeTab === 'export' && (
          <div
            data-testid="ecad-panel-export"
            className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden"
          >
            {/* Left format selector & options */}
            <div className="w-full lg:w-72 shrink-0 border-b lg:border-b-0 lg:border-r border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-3.5 overflow-y-auto space-y-3 text-xs">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--fs-text-3)]">
                Target ECAD Format
              </div>

              <div className="space-y-1.5">
                <button
                  type="button"
                  data-testid="ecad-format-kicad"
                  onClick={() => setExportFormat('kicad')}
                  className={`w-full text-left p-2.5 rounded-lg border transition-colors cursor-pointer ${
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
                    Full 2D round-trip · Embedded lib_symbols, 2.54 mm grid, Y-flip &amp; T-junctions
                  </div>
                </button>

                <button
                  type="button"
                  data-testid="ecad-format-spice"
                  onClick={() => setExportFormat('spice')}
                  className={`w-full text-left p-2.5 rounded-lg border transition-colors cursor-pointer ${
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
                    Universal SPICE3f5 netlist for NI Multisim, LTspice &amp; Proteus SPICE
                  </div>
                </button>

                <button
                  type="button"
                  data-testid="ecad-format-edif"
                  onClick={() => setExportFormat('edif')}
                  className={`w-full text-left p-2.5 rounded-lg border transition-colors cursor-pointer ${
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
                    OrCAD v9.2/v17.2 dialect · 100-mil grid, Union-Find nets &amp; PARTS_LIB
                  </div>
                </button>
              </div>

              {/* Format-specific export toggles */}
              <div className="pt-2 border-t border-[var(--fs-border)] space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--fs-text-3)]">
                  Export Rules
                </div>
                {exportFormat === 'kicad' && (
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includePwrFlags}
                      onChange={(e) => setIncludePwrFlags(e.target.checked)}
                      className="mt-0.5 accent-sky-600"
                    />
                    <span className="text-[11px] text-[var(--fs-text-2)]">
                      Embed <span className="font-mono">power:PWR_FLAG</span> on +24V / GND rails for zero-warning KiCad ERC
                    </span>
                  </label>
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
                      Export solenoid coils (Y1/Y2) as inductive <span className="font-mono">100mH + 120Ω</span> loads for flyback simulation
                    </span>
                  </label>
                )}
                {exportFormat === 'edif' && (
                  <div className="text-[11px] text-[var(--fs-text-2)] leading-relaxed">
                    Enforces 100-mil spacing (<span className="font-mono">scale 254e-6</span>),{' '}
                    <span className="font-mono">&amp;</span> identifier escaping, and unified{' '}
                    <span className="font-mono">VCC_24V</span> / <span className="font-mono">GND</span> nets.
                  </div>
                )}
              </div>

              {/* Tag Boundary Extraction Summary */}
              <div className="pt-2 border-t border-[var(--fs-border)] space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--fs-text-3)]">
                  Subgraph Extraction Summary
                </div>
                <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] p-2.5 font-mono text-[11px] space-y-1 tabular-nums">
                  <div className="flex justify-between">
                    <span className="text-[var(--fs-text-3)]">Electrical / PLC:</span>
                    <span className="font-bold text-[var(--fs-ok-text)]">
                      {kicadExport.symbolCount} parts
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--fs-text-3)]">Fluid Filtered:</span>
                    <span className="text-[var(--fs-text-2)]">
                      {kicadExport.filteredFluidCount} parts
                    </span>
                  </div>
                  {exportFormat === 'kicad' && (
                    <>
                      <div className="flex justify-between">
                        <span className="text-[var(--fs-text-3)]">KiCad Wires:</span>
                        <span>{kicadExport.wireSegmentCount} segs</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[var(--fs-text-3)]">T-Junctions:</span>
                        <span>{kicadExport.junctionCount} dots</span>
                      </div>
                    </>
                  )}
                  {exportFormat === 'spice' && (
                    <>
                      <div className="flex justify-between">
                        <span className="text-[var(--fs-text-3)]">SPICE Elements:</span>
                        <span>{spiceExport.elementCount}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[var(--fs-text-3)]">Merged Nets:</span>
                        <span>{spiceExport.netCount}</span>
                      </div>
                    </>
                  )}
                  {exportFormat === 'edif' && (
                    <>
                      <div className="flex justify-between">
                        <span className="text-[var(--fs-text-3)]">EDIF Instances:</span>
                        <span>{edifExport.instanceCount}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[var(--fs-text-3)]">Disjoint Nets:</span>
                        <span>{edifExport.netCount}</span>
                      </div>
                    </>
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
                    ({(activeExportContent.length / 1024).toFixed(1)} KB)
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

              {kicadExport.symbolCount === 0 && (
                <div className="rounded-lg border border-[var(--fs-warn-border)] bg-[var(--fs-warn-soft)] p-3 text-xs text-[var(--fs-warn-text)] flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    The current canvas contains only hydraulic/pneumatic symbols ({kicadExport.filteredFluidCount} fluid parts filtered). Add electrical components (24V rail, switches, relays, solenoids, PLC 8I/8O, resistors, or transistors) to populate the ECAD schematic export.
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
                  accept=".kicad_sch,.cir,.net,.txt,.edf,.edif,.sp"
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
                  <span>Open .kicad_sch / .cir / .edf File</span>
                </button>
                <button
                  type="button"
                  data-testid="ecad-load-sample-kicad"
                  onClick={() => {
                    setImportFilename('sample_solenoid.kicad_sch');
                    setImportText(SAMPLE_KICAD_SCH);
                  }}
                  className="px-2.5 py-1.5 rounded-md border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] font-medium cursor-pointer"
                >
                  Load Sample KiCad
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
                  Load Sample Multisim SPICE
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
                  Test EDIF 2.0 Round-Trip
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
            </div>

            <textarea
              data-testid="ecad-import-textarea"
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder="Paste KiCad (.kicad_sch), Multisim/LTspice SPICE netlist (.cir), or Proteus EDIF 2.0 (.edf) content here, or click Open File above..."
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
                      {parsedImport.componentCount} Components · {parsedImport.connectionCount} Wires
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
                    <th className="py-2 px-3">Import Into RoboSim</th>
                    <th className="py-2 px-3">Export From RoboSim</th>
                    <th className="py-2 px-3">Practical Workflow</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--fs-border)]">
                  <tr>
                    <td className="py-2 px-3 font-bold">KiCad 6–9</td>
                    <td className="py-2 px-3 font-mono">.kicad_sch</td>
                    <td className="py-2 px-3 text-[var(--fs-ok-text)] font-semibold">
                      Full 2D Layout + Wires
                    </td>
                    <td className="py-2 px-3 text-[var(--fs-ok-text)] font-semibold">
                      Full Valid .kicad_sch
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
    </div>
  );
};
