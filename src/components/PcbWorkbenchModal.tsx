import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  Copy,
  Download,
  FileCheck,
  FolderOpen,
  Layers,
  RotateCcw,
  RotateCw,
  Redo2,
  ShieldAlert,
  Undo2,
  Upload,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { CircuitComponent, CircuitConnection, CircuitData } from '../types/circuit';
import {
  GerberFileArtifact,
  PcbBoardConfig,
  PcbDrcViolation,
  PcbFootprint,
  PcbLayoutResult,
  PcbPackageStyle,
  PcbManualRoute,
  applyManualPcbRoutes,
  buildPcbLayoutFromCircuit,
  createDefaultPcbBoardConfig,
  exportGerberBundle,
  reroutePcbLayoutAfterPlacement,
} from '../engine/ultiboardPcbEngine';
import {
  exportPcbLayoutToKiCadPcb,
  importKiCadPcb,
  importKiCadSchematic,
} from '../core/ecad/kicadBridge';
import { extractUnifiedEcadGraph } from '../core/ecad/ecadNetlist';
import { importSpiceNetlistToCircuit } from '../core/ecad/spiceBridge';
import { createPcbDocument, PcbDocument, restorePcbEditorOverrides } from '../core/ecad/pcbDocument';
import { getEstimatedFootprintGerberBlockReason } from '../core/ecad/fabricationExportPolicy';
import { exportPcbLayoutToKiCadProjectBundle } from '../core/ecad/kicadProjectExport';
import { triggerBinaryDownload } from '../utils/download';
import { SYMBOL_MAP } from '../symbols/catalog';

export type PcbEntryMode = 'create' | 'inspect';
export type PcbViewportSubMode = 'artwork' | 'inspector' | 'gerber' | 'report';

export interface PcbWorkbenchModalProps {
  open: boolean;
  embedded?: boolean;
  circuitName: string;
  components: CircuitComponent[];
  connections: CircuitConnection[];
  externalKiCadPcb?: { name: string; layout: PcbLayoutResult; seq: number } | null;
  savedDocument?: PcbDocument | null;
  onSaveDocument?: (document: PcbDocument) => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => boolean;
  onRedo?: () => boolean;
  onDeleteComponents?: (componentIds: string[]) => void;
  onDuplicateComponents?: (componentIds: string[]) => { compIds: string[]; connIds: string[] };
  onAddComponent?: (symbolType: string) => string | null;
  onClose: () => void;
  onStatus?: (msg: string) => void;
}

interface AssociatedNetlistSource {
  label: string;
  kind: 'active_schematic' | 'kicad_sch' | 'spice_cir';
  expectedDesignators: string[];
  expectedNets: string[];
}

interface ConnectivityIssue {
  id: string;
  severity: 'error' | 'warning';
  message: string;
  xMm?: number;
  yMm?: number;
}

type PcbPlacementOverrides = Record<string, { dxMm: number; dyMm: number; rotDeg: number }>;

const CREATE_STEPS = [
  '1. Load Schematic',
  '2. Package Estimates',
  '3. Board Setup',
  '4. Place Parts',
  '5. Route Copper',
  '6. Validate PCB',
  '7. Export Options',
] as const;

const INSPECT_STEPS = [
  '1. Import KiCad PCB',
  '2. Inspect Layers',
  '3. Link Schematic',
  '4. Run Validation',
  '5. Board Markers',
  '6. Export Report',
] as const;

const PCB_ADDABLE_SYMBOL_IDS = [
  'resistor', 'capacitor', 'diode', 'led_indicator', 'npn_transistor',
  'nmos_fet', 'opamp_741', 'ne555_timer', 'dc_supply', 'ground',
] as const;

const SAMPLE_KICAD_PCB_S_EXPR = `(kicad_pcb
  (version 20240108)
  (generator "pcbnew")
  (general (thickness 1.6))
  (title_block (title "ESP32_MOSFET_Motor_Controller_2L"))
  (layers
    (0 "F.Cu" signal)
    (31 "B.Cu" signal)
    (37 "F.SilkS" user)
    (39 "F.Mask" user)
    (44 "Edge.Cuts" user)
  )
  (net 0 "")
  (net 1 "VCC_12V")
  (net 2 "VCC_3V3")
  (net 3 "GND")
  (net 4 "PWM_GATE")
  (net 5 "GATE_DRV")
  (net 6 "MOTOR_DRAIN")
  (gr_rect (start 0 0) (end 115 78) (stroke (width 0.18) (type solid)) (fill none) (layer "Edge.Cuts"))
  (footprint "Package_DIP:ESP32_DevKitC_DIP28" (layer "F.Cu") (at 26 39 0)
    (property "Reference" "U1")
    (property "Value" "ESP32-WROOM-32")
    (pad "3V3" thru_hole rect (at -7.62 -7.62) (size 1.6 1.6) (drill 0.9) (layers "*.Cu" "*.Mask") (net 2 "VCC_3V3"))
    (pad "GND" thru_hole circle (at -7.62 -5.08) (size 1.6 1.6) (drill 0.9) (layers "*.Cu" "*.Mask") (net 3 "GND"))
    (pad "GPIO18" thru_hole circle (at 7.62 -2.54) (size 1.6 1.6) (drill 0.9) (layers "*.Cu" "*.Mask") (net 4 "PWM_GATE"))
  )
  (footprint "Resistor_SMD:R_0805" (layer "F.Cu") (at 52 36.46 0)
    (property "Reference" "R1")
    (property "Value" "220R_Gate")
    (pad "1" smd roundrect (at -1.6 0) (size 1.4 1.5) (layers "F.Cu" "F.Mask") (net 4 "PWM_GATE"))
    (pad "2" smd roundrect (at 1.6 0) (size 1.4 1.5) (layers "F.Cu" "F.Mask") (net 5 "GATE_DRV"))
  )
  (footprint "Package_TO_SOT_THT:TO-220-3_Vertical" (layer "F.Cu") (at 78 36.46 0)
    (property "Reference" "Q1")
    (property "Value" "IRLZ44N")
    (pad "1" thru_hole rect (at -2.54 0) (size 1.7 1.7) (drill 1.0) (layers "*.Cu" "*.Mask") (net 5 "GATE_DRV"))
    (pad "2" thru_hole circle (at 0 0) (size 1.7 1.7) (drill 1.0) (layers "*.Cu" "*.Mask") (net 6 "MOTOR_DRAIN"))
    (pad "3" thru_hole circle (at 2.54 0) (size 1.7 1.7) (drill 1.0) (layers "*.Cu" "*.Mask") (net 3 "GND"))
  )
  (segment (start 33.62 36.46) (end 50.4 36.46) (width 0.35) (layer "F.Cu") (net 4))
  (segment (start 53.6 36.46) (end 75.46 36.46) (width 0.35) (layer "F.Cu") (net 5))
  (segment (start 18.38 33.92) (end 18.38 56.0) (width 0.65) (layer "B.Cu") (net 3))
  (segment (start 18.38 56.0) (end 80.54 56.0) (width 0.65) (layer "B.Cu") (net 3))
  (segment (start 80.54 56.0) (end 80.54 36.46) (width 0.65) (layer "B.Cu") (net 3))
  (via (at 64.0 36.46) (size 0.9) (drill 0.45) (layers "F.Cu" "B.Cu") (net 5))
)`;

const SAMPLE_KICAD_PCB_DRC_ERRORS = `(kicad_pcb
  (version 20240108)
  (generator "pcbnew")
  (general (thickness 1.6))
  (title_block (title "Edge_Violation_Test_Board"))
  (layers
    (0 "F.Cu" signal)
    (31 "B.Cu" signal)
    (44 "Edge.Cuts" user)
  )
  (net 0 "")
  (net 1 "VCC")
  (net 2 "OUT")
  (net 3 "UNROUTED_AUX")
  (gr_rect (start 0 0) (end 80 55) (stroke (width 0.18) (type solid)) (fill none) (layer "Edge.Cuts"))
  (footprint "Resistor_SMD:R_0805" (layer "F.Cu") (at 2.0 10.0 0)
    (property "Reference" "R1")
    (property "Value" "10k")
    (pad "1" smd roundrect (at -1.4 0) (size 1.4 1.5) (layers "F.Cu" "F.Mask") (net 1 "VCC"))
    (pad "2" smd roundrect (at 1.4 0) (size 1.4 1.5) (layers "F.Cu" "F.Mask") (net 2 "OUT"))
  )
  (footprint "Resistor_SMD:R_0805" (layer "F.Cu") (at 40.0 25.0 0)
    (property "Reference" "R2")
    (property "Value" "4.7k")
    (pad "1" smd roundrect (at -1.4 0) (size 1.4 1.5) (layers "F.Cu" "F.Mask") (net 2 "OUT"))
    (pad "2" smd roundrect (at 1.4 0) (size 1.4 1.5) (layers "F.Cu" "F.Mask") (net 3 "UNROUTED_AUX"))
  )
  (segment (start 3.4 10.0) (end 38.6 25.0) (width 0.35) (layer "F.Cu") (net 2))
)`;

function downloadTextArtifact(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const PcbWorkbenchModal: React.FC<PcbWorkbenchModalProps> = ({
  open,
  embedded = false,
  circuitName,
  components,
  connections,
  externalKiCadPcb,
  savedDocument,
  onSaveDocument,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  onDeleteComponents,
  onDuplicateComponents,
  onAddComponent,
  onClose,
  onStatus,
}) => {
  const cleanInitialBoardName =
    circuitName.replace(/[^A-Za-z0-9_-]/g, '_') || 'MechaSim_Mechatronics_PCB';

  const [entryMode, setEntryMode] = useState<PcbEntryMode>(
    externalKiCadPcb ? 'inspect' : 'create'
  );
  const [activeStepIdx, setActiveStepIdx] = useState<number>(externalKiCadPcb ? 1 : 0);

  const [pcbConfig, setPcbConfig] = useState<PcbBoardConfig>(() =>
    savedDocument && !externalKiCadPcb
      ? savedDocument.layout.config
      : externalKiCadPcb
      ? externalKiCadPcb.layout.config
      : {
          ...createDefaultPcbBoardConfig(cleanInitialBoardName),
          excludeFluidComponents: true,
        }
  );

  // Interactive overrides for Create New PCB placement & footprint packages
  const [footprintOverrides, setFootprintOverrides] = useState<Record<string, PcbPackageStyle>>(() => {
    if (!savedDocument || externalKiCadPcb) return {};
    const base = buildPcbLayoutFromCircuit(components, connections, savedDocument.layout.config);
    return restorePcbEditorOverrides(base, savedDocument).footprintOverrides;
  });
  const [placementOverrides, setPlacementOverrides] = useState<PcbPlacementOverrides>(() => {
    if (!savedDocument || externalKiCadPcb) return {};
    const base = buildPcbLayoutFromCircuit(components, connections, savedDocument.layout.config);
    return restorePcbEditorOverrides(base, savedDocument).placementOverrides;
  });
  const [placementHistory, setPlacementHistory] = useState<PcbPlacementOverrides[]>([]);
  const [placementFuture, setPlacementFuture] = useState<PcbPlacementOverrides[]>([]);
  const [manualRoutes, setManualRoutes] = useState<PcbManualRoute[]>(() => savedDocument?.manualRoutes ?? []);
  const [manualRouteMode, setManualRouteMode] = useState(false);
  const [manualRouteLayer, setManualRouteLayer] = useState<'F.Cu' | 'B.Cu'>('F.Cu');
  const [manualRouteStartPad, setManualRouteStartPad] = useState<string | null>(null);
  const [manualRouteWaypoints, setManualRouteWaypoints] = useState<Array<{ xMm: number; yMm: number }>>([]);

  // Visibility & viewport state
  const [showTopCopper, setShowTopCopper] = useState<boolean>(true);
  const [showBottomCopper, setShowBottomCopper] = useState<boolean>(true);
  const [showSilkscreen, setShowSilkscreen] = useState<boolean>(true);
  const [showVias, setShowVias] = useState<boolean>(true);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [pcbZoom, setPcbZoom] = useState<number>(1);
  const [pcbHoverCoord, setPcbHoverCoord] = useState<{ xMm: number; yMm: number } | null>(null);
  const [selectedGerberIdx, setSelectedGerberIdx] = useState<number>(0);
  const [pcbSubMode, setPcbSubMode] = useState<PcbViewportSubMode>('artwork');
  const [selectedFootprintId, setSelectedFootprintId] = useState<string | null>(null);
  const [selectedFootprintIds, setSelectedFootprintIds] = useState<string[]>([]);
  const [addComponentType, setAddComponentType] = useState<string>(PCB_ADDABLE_SYMBOL_IDS[0]);
  const [pendingDeleteRequest, setPendingDeleteRequest] = useState<{
    componentIds: string[];
    connectedWireCount: number;
  } | null>(null);
  const pcbDragRef = useRef<{
    compIds: string[];
    pointerId: number;
    startXmm: number;
    startYmm: number;
    startOffsets: Record<string, { dxMm: number; dyMm: number; rotDeg: number }>;
    beforeOverrides: PcbPlacementOverrides;
  } | null>(null);
  const [selectedNetName, setSelectedNetName] = useState<string | null>(null);
  const [selectedViolationId, setSelectedViolationId] = useState<string | null>(null);

  // Inspect Existing PCB state
  const [importedKiCadPcbLayout, setImportedKiCadPcbLayout] = useState<PcbLayoutResult | null>(
    () => externalKiCadPcb?.layout ?? null
  );
  const [associatedNetlist, setAssociatedNetlist] = useState<AssociatedNetlistSource | null>(null);
  const [ecadImportBanner, setEcadImportBanner] = useState<{
    kind: 'ok' | 'warn';
    message: string;
  } | null>(() =>
    externalKiCadPcb
      ? {
          kind: 'ok',
          message: `Imported KiCad PCB "${externalKiCadPcb.name}" (${externalKiCadPcb.layout.footprints.length} footprints, ${externalKiCadPcb.layout.traces.length} tracks)`,
        }
      : null
  );

  const pcbFileInputRef = useRef<HTMLInputElement>(null);
  const schFileInputRef = useRef<HTMLInputElement>(null);
  const pcbSvgRef = useRef<SVGSVGElement>(null);
  const commitPlacementOverrides = (next: PcbPlacementOverrides) => {
    if (JSON.stringify(next) === JSON.stringify(placementOverrides)) return;
    setPlacementHistory((history) => [...history, placementOverrides]);
    setPlacementFuture([]);
    setPlacementOverrides(next);
  };

  const undoPlacement = () => {
    const previous = placementHistory[placementHistory.length - 1];
    if (!previous) return;
    setPlacementHistory((history) => history.slice(0, -1));
    setPlacementFuture((future) => [...future, placementOverrides]);
    setPlacementOverrides(previous);
  };

  const redoPlacement = () => {
    const next = placementFuture[placementFuture.length - 1];
    if (!next) return;
    setPlacementFuture((future) => future.slice(0, -1));
    setPlacementHistory((history) => [...history, placementOverrides]);
    setPlacementOverrides(next);
  };

  React.useEffect(() => {
    if (!open || entryMode !== 'create') return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      if (event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) {
          if (placementFuture.length > 0) redoPlacement();
          else onRedo?.();
        } else if (placementHistory.length > 0) {
          undoPlacement();
        } else {
          onUndo?.();
        }
      } else if (event.key.toLowerCase() === 'y') {
        event.preventDefault();
        if (placementFuture.length > 0) redoPlacement();
        else onRedo?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, entryMode, placementHistory, placementFuture, placementOverrides, onUndo, onRedo]);

  React.useEffect(() => {
    if (!externalKiCadPcb) return;
    setEntryMode('inspect');
    setActiveStepIdx(1);
    setImportedKiCadPcbLayout(externalKiCadPcb.layout);
    setPcbConfig(externalKiCadPcb.layout.config);
    setSelectedFootprintId(null);
    setSelectedNetName(null);
    setSelectedViolationId(null);
    setPcbSubMode('artwork');
    setEcadImportBanner({
      kind: 'ok',
      message: `Imported KiCad PCB "${externalKiCadPcb.name}" (${externalKiCadPcb.layout.footprints.length} footprints, ${externalKiCadPcb.layout.traces.length} tracks)`,
    });
  }, [externalKiCadPcb]);

  React.useEffect(() => {
    const liveIds = new Set(components.map((component) => component.id));
    setSelectedFootprintIds((ids) => {
      const next = ids.filter((id) => liveIds.has(id));
      return next.length === ids.length ? ids : next;
    });
    setSelectedFootprintId((id) => id && !liveIds.has(id) ? null : id);
  }, [components]);

  const cleanBoardName = useMemo(
    () => circuitName.replace(/[^A-Za-z0-9_-]/g, '_') || 'MechaSim_Mechatronics_PCB',
    [circuitName]
  );

  // Auto-generated PCB layout from active schematic with user footprint & placement overrides
  const createModePcbLayout: PcbLayoutResult = useMemo(() => {
    const base = buildPcbLayoutFromCircuit(components, connections, {
      ...pcbConfig,
      boardName: cleanBoardName,
    });
    if (Object.keys(placementOverrides).length === 0) return applyManualPcbRoutes(base, manualRoutes);

    const updatedFootprints: PcbFootprint[] = base.footprints.map((fp) => {
      const pkg = fp.packageStyle;
      const dims = { w: fp.widthMm, h: fp.heightMm };
      const ov = placementOverrides[fp.compId];
      const dx = ov?.dxMm ?? 0;
      const dy = ov?.dyMm ?? 0;
      const rot = ov?.rotDeg ?? fp.rotationDeg;
      const rad = ((rot - fp.rotationDeg) * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const rotatedPadOffsets = fp.pads.map((pad) => {
        const lx = pad.xMm - fp.xMm;
        const ly = pad.yMm - fp.yMm;
        return { x: lx * cos - ly * sin, y: lx * sin + ly * cos };
      });
      const halfW = Math.max(dims.w / 2, ...rotatedPadOffsets.map((pad) => Math.abs(pad.x))) + 1.5;
      const halfH = Math.max(dims.h / 2, ...rotatedPadOffsets.map((pad) => Math.abs(pad.y))) + 1.5;
      const newX = Number(Math.max(halfW, Math.min(base.config.widthMm - halfW, fp.xMm + dx)).toFixed(2));
      const newY = Number(Math.max(halfH, Math.min(base.config.heightMm - halfH, fp.yMm + dy)).toFixed(2));
      return {
        ...fp,
        packageStyle: pkg,
        widthMm: dims.w,
        heightMm: dims.h,
        xMm: newX,
        yMm: newY,
        rotationDeg: rot,
        pads: fp.pads.map((p) => {
          const lx = p.xMm - fp.xMm;
          const ly = p.yMm - fp.yMm;
          return {
            ...p,
            xMm: Number((newX + (lx * cos - ly * sin)).toFixed(2)),
            yMm: Number((newY + (lx * sin + ly * cos)).toFixed(2)),
          };
        }),
      };
    });

    return applyManualPcbRoutes(reroutePcbLayoutAfterPlacement(base, updatedFootprints), manualRoutes);
  }, [components, connections, pcbConfig, cleanBoardName, placementOverrides, manualRoutes]);

  const activeLayout: PcbLayoutResult =
    entryMode === 'inspect' && importedKiCadPcbLayout
      ? importedKiCadPcbLayout
      : createModePcbLayout;
  const createExportBlockReason =
    entryMode !== 'create'
      ? null
      : activeLayout.footprints.length === 0
        ? 'No electronic parts are available. Add PCB components or disable fluid-symbol filtering.'
        : activeLayout.nets.length === 0
          ? 'No connected electrical nets were found. Wire the schematic before exporting a PCB.'
          : activeLayout.unmappedConnections?.length
            ? 'Some schematic wires do not match known footprint pads. Resolve the pin mapping before exporting.'
            : !activeLayout.drc.passed
              ? `PCB validation has ${activeLayout.drc.errorCount} blocking error(s). Resolve them before exporting fabrication files.`
          : null;
  const gerberExportBlockReason = createExportBlockReason ??
    getEstimatedFootprintGerberBlockReason(entryMode, activeLayout);

  React.useEffect(() => {
    if (entryMode === 'create') onSaveDocument?.(createPcbDocument(createModePcbLayout, savedDocument?.sourceCircuitId ?? null, manualRoutes));
  }, [createModePcbLayout, entryMode, onSaveDocument, manualRoutes]);

  // Schematic / Netlist cross-check for Inspect Existing PCB (or Create mode consistency)
  const connectivityCheck = useMemo<{
    verifiedAgainstSchematic: boolean;
    issues: ConnectivityIssue[];
  }>(() => {
    if (entryMode === 'create') {
      return {
        verifiedAgainstSchematic: true,
        issues: [],
      };
    }

    if (!associatedNetlist) {
      return {
        verifiedAgainstSchematic: false,
        issues: [],
      };
    }

    const issues: ConnectivityIssue[] = [];
    const boardRefs = new Set(activeLayout.footprints.map((f) => f.designator.toUpperCase()));
    const boardNets = new Set(activeLayout.nets.map((n) => n.netName.toUpperCase()));

    for (const expRef of associatedNetlist.expectedDesignators) {
      if (!boardRefs.has(expRef.toUpperCase())) {
        issues.push({
          id: `conn_missing_fp_${expRef}`,
          severity: 'error',
          message: `Schematic part "${expRef}" is missing from the imported PCB footprints.`,
          xMm: activeLayout.config.widthMm / 2,
          yMm: activeLayout.config.heightMm / 2,
        });
      }
    }

    for (const expNet of associatedNetlist.expectedNets) {
      const upper = expNet.toUpperCase();
      if (upper === '0' || upper === 'GND') {
        if (!boardNets.has('GND') && !boardNets.has('0') && !boardNets.has('0V')) {
          issues.push({
            id: `conn_missing_net_${expNet}`,
            severity: 'warning',
            message: `Schematic ground net "${expNet}" was not matched on PCB copper nets.`,
            xMm: 10,
            yMm: 10,
          });
        }
      } else if (!boardNets.has(upper)) {
        issues.push({
          id: `conn_missing_net_${expNet}`,
          severity: 'warning',
          message: `Schematic net "${expNet}" is absent on imported PCB net table.`,
          xMm: activeLayout.config.widthMm - 12,
          yMm: 12,
        });
      }
    }

    return {
      verifiedAgainstSchematic: true,
      issues,
    };
  }, [entryMode, associatedNetlist, activeLayout]);

  const gerberFiles: GerberFileArtifact[] = useMemo(
    () => exportGerberBundle(activeLayout),
    [activeLayout]
  );
  const activeGerber =
    gerberFiles[Math.min(selectedGerberIdx, gerberFiles.length - 1)] ?? gerberFiles[0];

  const allViolations: Array<PcbDrcViolation | ConnectivityIssue> = useMemo(
    () => [...activeLayout.drc.violations, ...connectivityCheck.issues],
    [activeLayout.drc.violations, connectivityCheck.issues]
  );

  const validationReportMarkdown = useMemo(() => {
    const lines = [
      `# PCB Validation Report — ${activeLayout.config.boardName}`,
      `Mode: ${entryMode === 'create' ? 'Created from Active Schematic' : 'Inspected External KiCad PCB'}`,
      `Board Dimensions: ${activeLayout.config.widthMm.toFixed(1)} mm × ${activeLayout.config.heightMm.toFixed(1)} mm`,
      `Footprints: ${activeLayout.footprints.length} | Nets: ${activeLayout.nets.length} | Tracks: ${activeLayout.traces.length} | Vias: ${activeLayout.vias.length}`,
      entryMode === 'inspect'
        ? `PCB Copper Connectivity: ${activeLayout.drc.routedCompletionPct.toFixed(1)}% (${activeLayout.drc.routedNetCount}/${activeLayout.drc.totalNetCount} PCB nets connected)`
        : `Routed Completion: ${activeLayout.drc.routedCompletionPct.toFixed(1)}% (${activeLayout.drc.routedNetCount}/${activeLayout.drc.totalNetCount} schematic nets)`,
      ``,
      `## Verification Scope`,
      connectivityCheck.verifiedAgainstSchematic
        ? `Schematic references and net names were cross-checked against ${
            entryMode === 'create'
              ? `active schematic "${circuitName}"`
              : associatedNetlist?.label ?? 'associated schematic'
          }. This name-level check does not prove copper routing continuity.`
        : `WARNING: Geometric DRC only — no associated schematic or netlist loaded; full electrical connectivity cannot be verified.`,
      ``,
      `## Findings (${allViolations.length})`,
    ];
    if (allViolations.length === 0) {
      lines.push(`- PASS: 0 geometric DRC errors or warnings detected.`);
    } else {
      for (const v of allViolations) {
        const coord =
          typeof v.xMm === 'number' && typeof v.yMm === 'number'
            ? ` @ (${v.xMm.toFixed(2)} mm, ${v.yMm.toFixed(2)} mm)`
            : '';
        lines.push(`- [${v.severity.toUpperCase()}] ${v.message}${coord}`);
      }
    }
    return `${lines.join('\n')}\n`;
  }, [activeLayout, entryMode, connectivityCheck, circuitName, associatedNetlist, allViolations]);

  const processImportedPcb = (text: string, filename = 'board.kicad_pcb') => {
    try {
      const res = importKiCadPcb(text, filename.replace(/\.[^.]+$/, ''));
      setEntryMode('inspect');
      setActiveStepIdx(1);
      setImportedKiCadPcbLayout(res.layout);
      setPcbConfig(res.layout.config);
      setSelectedFootprintId(null);
      setSelectedNetName(null);
      setSelectedViolationId(null);
      setPcbSubMode('artwork');
      const msg = `Imported KiCad PCB "${res.boardTitle}" (${res.footprintCount} footprints, ${res.traceCount} tracks)`;
      setEcadImportBanner({
        kind: res.warnings.length > 0 ? 'warn' : 'ok',
        message: msg,
      });
      onStatus?.(msg);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Invalid KiCad PCB format';
      setEcadImportBanner({ kind: 'warn', message: errMsg });
      onStatus?.(`PCB import error: ${errMsg}`);
    }
  };

  const handlePcbFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      processImportedPcb(text, file.name);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleSchematicAssocFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      try {
        if (file.name.toLowerCase().endsWith('.cir') || file.name.toLowerCase().endsWith('.net')) {
          const parsed = importSpiceNetlistToCircuit(text, file.name);
          const graph = extractUnifiedEcadGraph(parsed.circuit);
          setAssociatedNetlist({
            label: file.name,
            kind: 'spice_cir',
            expectedDesignators: parsed.elements.map((el) => el.ref),
            expectedNets: graph.nets.map((n) => n.name),
          });
        } else {
          const sch = importKiCadSchematic(text);
          const graph = extractUnifiedEcadGraph(sch.circuit);
          setAssociatedNetlist({
            label: file.name,
            kind: 'kicad_sch',
            expectedDesignators: sch.circuit.components.map((c) => c.name),
            expectedNets: graph.nets.map((n) => n.name),
          });
        }
        setActiveStepIdx(3);
        onStatus?.(`Associated schematic/netlist "${file.name}" for PCB connectivity validation`);
      } catch (err) {
        onStatus?.(
          `Failed to parse schematic/netlist: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleAssociateActiveSchematic = () => {
    const data: CircuitData = {
      name: circuitName,
      components,
      connections,
    };
    const graph = extractUnifiedEcadGraph(data);
    setAssociatedNetlist({
      label: `Active Schematic (${circuitName})`,
      kind: 'active_schematic',
      expectedDesignators: graph.electricalComponents.map(
        (c, i) => String(c.properties?.tag || c.name || `U${i + 1}`)
      ),
      expectedNets: graph.nets.map((n) => n.name),
    });
    setActiveStepIdx(3);
    onStatus?.(`Associated active schematic "${circuitName}" for PCB connectivity checks`);
  };

  if (!open) return null;

  const steps = entryMode === 'create' ? CREATE_STEPS : INSPECT_STEPS;
  const selectedFp =
    activeLayout.footprints.find((f) => f.compId === selectedFootprintId) ??
    activeLayout.footprints[0] ??
    null;

  const pcbPointFromClient = (clientX: number, clientY: number) => {
    const svg = pcbSvgRef.current;
    const matrix = svg?.getScreenCTM();
    if (!svg || !matrix) return null;
    const point = svg.createSVGPoint();
    point.x = clientX;
    point.y = clientY;
    const boardPoint = point.matrixTransform(matrix.inverse());
    return { xMm: boardPoint.x, yMm: boardPoint.y };
  };

  const startPcbFootprintDrag = (event: React.PointerEvent, footprint: PcbFootprint) => {
    if (manualRouteMode) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (entryMode !== 'create' || event.button !== 0) return;
    const point = pcbPointFromClient(event.clientX, event.clientY);
    if (!point) return;
    event.preventDefault();
    event.stopPropagation();
    const compIds = selectedFootprintIds.includes(footprint.compId)
      ? selectedFootprintIds
      : event.shiftKey
        ? [...selectedFootprintIds, footprint.compId]
        : [footprint.compId];
    const startOffsets = Object.fromEntries(compIds.map((compId) => {
      const current = placementOverrides[compId];
      const selected = activeLayout.footprints.find((item) => item.compId === compId);
      return [compId, {
        dxMm: current?.dxMm ?? 0,
        dyMm: current?.dyMm ?? 0,
        rotDeg: current?.rotDeg ?? selected?.rotationDeg ?? 0,
      }];
    }));
    pcbDragRef.current = {
      compIds,
      pointerId: event.pointerId,
      startXmm: point.xMm,
      startYmm: point.yMm,
      startOffsets,
      beforeOverrides: placementOverrides,
    };
    setSelectedFootprintId(footprint.compId);
    setSelectedFootprintIds(compIds);
    try {
      pcbSvgRef.current?.setPointerCapture(event.pointerId);
    } catch {
      // Continue with ordinary bubbling pointer events when capture is unavailable.
    }
    onStatus?.(`Moving ${footprint.designator}; drag to place on the ${pcbConfig.gridPitchMm} mm grid.`);
  };

  const selectPadForManualRoute = (event: React.MouseEvent, padId: string) => {
    if (!manualRouteMode || entryMode !== 'create') return;
    event.preventDefault();
    event.stopPropagation();
    if (!manualRouteStartPad) {
      setManualRouteStartPad(padId);
      setManualRouteWaypoints([]);
      const pad = activeLayout.footprints.flatMap((footprint) => footprint.pads).find((item) => item.id === padId);
      onStatus?.(pad?.netName
        ? `Start selected on ${pad.netName}. Choose another pad on the same net.`
        : 'This pad has no mapped schematic net and cannot be routed.');
      return;
    }
    const from = activeLayout.footprints.flatMap((footprint) => footprint.pads).find((item) => item.id === manualRouteStartPad);
    const to = activeLayout.footprints.flatMap((footprint) => footprint.pads).find((item) => item.id === padId);
    if (from?.id === to?.id) {
      setManualRouteStartPad(null);
      onStatus?.('Manual route canceled.');
      return;
    }
    if (!from?.netName || from.netName !== to?.netName) {
      onStatus?.('Route blocked: both pads must belong to the same mapped net.');
      setManualRouteStartPad(null);
      return;
    }
    const net = activeLayout.nets.find((item) => item.netName === from.netName &&
      item.padIds.includes(from.id) && item.padIds.includes(to!.id));
    if (!net) {
      onStatus?.('Choose two pads mapped to the same schematic net.');
      setManualRouteStartPad(null);
      return;
    }
    const route: PcbManualRoute = {
      id: `${from.id}_${to!.id}_${manualRouteLayer}`,
      fromPadId: from.id,
      toPadId: to!.id,
      layer: manualRouteLayer,
      waypoints: manualRouteWaypoints,
    };
    const nextRoutes = [...manualRoutes.filter((item) =>
      !((item.fromPadId === from.id && item.toPadId === to!.id) || (item.fromPadId === to!.id && item.toPadId === from.id))), route];
    const preview = applyManualPcbRoutes(createModePcbLayout, nextRoutes);
    if (!preview.traces.some((trace) => trace.id === `manual_${route.id.replace(/[^A-Za-z0-9_-]/g, '_')}`)) {
      onStatus?.('No valid path was found on this layer. The existing board route was kept.');
      setManualRouteStartPad(null);
      return;
    }
    setManualRoutes(nextRoutes);
    setSelectedNetName(from.netName);
    setManualRouteStartPad(null);
    setManualRouteWaypoints([]);
    onStatus?.(`Routed ${from.netName} on ${manualRouteLayer}; run DRC before fabrication export.`);
  };

  const addManualRouteWaypoint = (event: React.MouseEvent<SVGSVGElement>) => {
    if (!manualRouteMode || entryMode !== 'create' || !manualRouteStartPad) return;
    const target = event.target as Element;
    if (target.closest('[data-testid^="pcb-pad-"]') || target.closest('[data-testid^="pcb-footprint-"]') ||
        target.closest('[data-testid^="pcb-board-marker-"]')) return;
    const point = pcbPointFromClient(event.clientX, event.clientY);
    if (!point) return;
    const pitch = Math.max(0.1, pcbConfig.gridPitchMm);
    const snapped = {
      xMm: Number((Math.round(point.xMm / pitch) * pitch).toFixed(2)),
      yMm: Number((Math.round(point.yMm / pitch) * pitch).toFixed(2)),
    };
    if (snapped.xMm < 1 || snapped.yMm < 1 || snapped.xMm > activeLayout.config.widthMm - 1 ||
        snapped.yMm > activeLayout.config.heightMm - 1) return;
    setManualRouteWaypoints((waypoints) => [...waypoints, snapped]);
    onStatus?.(`Waypoint ${manualRouteWaypoints.length + 1} added at ${snapped.xMm.toFixed(2)}, ${snapped.yMm.toFixed(2)} mm.`);
  };

  const movePcbFootprintDrag = (event: React.PointerEvent<SVGSVGElement>) => {
    const drag = pcbDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId || entryMode !== 'create') return;
    const point = pcbPointFromClient(event.clientX, event.clientY);
    if (!point) return;
    const pitch = Math.max(0.1, pcbConfig.gridPitchMm);
    const deltaXmm = Math.round((point.xMm - drag.startXmm) / pitch) * pitch;
    const deltaYmm = Math.round((point.yMm - drag.startYmm) / pitch) * pitch;
    setPlacementOverrides((prev) => {
      const next = { ...prev };
      for (const compId of drag.compIds) {
        const start = drag.startOffsets[compId];
        next[compId] = {
          dxMm: Number((start.dxMm + deltaXmm).toFixed(2)),
          dyMm: Number((start.dyMm + deltaYmm).toFixed(2)),
          rotDeg: start.rotDeg,
        };
      }
      return next;
    });
  };

  const finishPcbFootprintDrag = (event: React.PointerEvent<SVGSVGElement>) => {
    const drag = pcbDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    pcbDragRef.current = null;
    if (JSON.stringify(drag.beforeOverrides) !== JSON.stringify(placementOverrides)) {
      setPlacementHistory((history) => [...history, drag.beforeOverrides]);
      setPlacementFuture([]);
    }
    const moved = drag.compIds.length === 1
      ? activeLayout.footprints.find((fp) => fp.compId === drag.compIds[0])?.designator ?? 'footprint'
      : `${drag.compIds.length} selected footprints`;
    onStatus?.(`Moved ${moved}; copper and DRC recalculated.`);
  };

  const nudgeSelectedFootprint = (dxMm: number, dyMm: number, deltaRot = 0) => {
    if (!selectedFp || entryMode !== 'create') return;
    const compIds = selectedFootprintIds.length > 0 ? selectedFootprintIds : [selectedFp.compId];
    const next = { ...placementOverrides };
    for (const compId of compIds) {
      const footprint = activeLayout.footprints.find((item) => item.compId === compId);
      if (!footprint) continue;
      const cur = placementOverrides[compId] ?? { dxMm: 0, dyMm: 0, rotDeg: footprint.rotationDeg };
      next[compId] = {
        dxMm: Number((cur.dxMm + dxMm).toFixed(2)),
        dyMm: Number((cur.dyMm + dyMm).toFixed(2)),
        rotDeg: (cur.rotDeg + deltaRot + 360) % 360,
      };
    }
    commitPlacementOverrides(next);
  };

  const getExplicitlySelectedComponentIds = () =>
    selectedFootprintIds.length > 0
      ? selectedFootprintIds
      : selectedFootprintId
        ? [selectedFootprintId]
        : [];

  const duplicateSelectedComponents = () => {
    const ids = getExplicitlySelectedComponentIds();
    if (entryMode !== 'create' || ids.length === 0 || !onDuplicateComponents) return;
    const duplicated = onDuplicateComponents(ids);
    if (duplicated.compIds.length === 0) return;
    setSelectedFootprintIds(duplicated.compIds);
    setSelectedFootprintId(duplicated.compIds[0]);
    onStatus?.(`Added ${duplicated.compIds.length} part(s) to the schematic and PCB.`);
  };

  const addComponentToSource = () => {
    if (entryMode !== 'create' || !onAddComponent) return;
    const componentId = onAddComponent(addComponentType);
    if (!componentId) return;
    setSelectedFootprintIds([]);
    setSelectedFootprintId(componentId);
    onStatus?.(`${SYMBOL_MAP[addComponentType]?.name ?? 'Part'} added to the source schematic and PCB.`);
  };

  const deleteSelectedComponents = () => {
    const ids = getExplicitlySelectedComponentIds();
    if (entryMode !== 'create' || ids.length === 0 || !onDeleteComponents) return;
    const idSet = new Set(ids);
    const connectedWireCount = connections.filter((connection) =>
      idSet.has(connection.from_component) || idSet.has(connection.to_component)
    ).length;
    setPendingDeleteRequest({ componentIds: ids, connectedWireCount });
  };

  const confirmDeleteSelectedComponents = () => {
    if (!pendingDeleteRequest || !onDeleteComponents) return;
    const { componentIds: ids, connectedWireCount } = pendingDeleteRequest;
    const idSet = new Set(ids);
    const itemLabel = ids.length === 1 ? 'part' : `${ids.length} parts`;
    const wireLabel = connectedWireCount === 1 ? 'wire' : 'wires';
    const removedPadIds = new Set(activeLayout.footprints
      .filter((footprint) => idSet.has(footprint.compId))
      .flatMap((footprint) => footprint.pads.map((pad) => pad.id)));
    setManualRoutes((routes) => routes.filter((route) =>
      !removedPadIds.has(route.fromPadId) && !removedPadIds.has(route.toPadId)
    ));
    onDeleteComponents(ids);
    setSelectedFootprintIds([]);
    setSelectedFootprintId(null);
    setPendingDeleteRequest(null);
    onStatus?.(`Removed ${itemLabel} and ${connectedWireCount} connected ${wireLabel} from the source design.`);
  };

  const handleDeleteDialogKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setPendingDeleteRequest(null);
      return;
    }
    if (event.key !== 'Tab') return;

    const focusable = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
    );
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const setSelectedFootprintCoordinate = (axis: 'xMm' | 'yMm', raw: string) => {
    if (!selectedFp || entryMode !== 'create') return;
    const requested = Number(raw);
    if (!Number.isFinite(requested)) return;
    const max = axis === 'xMm' ? pcbConfig.widthMm - 4 : pcbConfig.heightMm - 4;
    const target = Number(Math.max(4, Math.min(max, requested)).toFixed(2));
    const delta = Number((target - selectedFp[axis]).toFixed(2));
    const current = placementOverrides[selectedFp.compId] ?? { dxMm: 0, dyMm: 0, rotDeg: selectedFp.rotationDeg };
    const offsetKey = axis === 'xMm' ? 'dxMm' : 'dyMm';
    commitPlacementOverrides({
      ...placementOverrides,
      [selectedFp.compId]: {
        ...current,
        [offsetKey]: Number((current[offsetKey] + delta).toFixed(2)),
      },
    });
  };

  const setSelectedFootprintRotation = (raw: string) => {
    if (!selectedFp || entryMode !== 'create') return;
    const requested = Number(raw);
    if (!Number.isFinite(requested)) return;
    const rotDeg = Number((((requested % 360) + 360) % 360).toFixed(2));
    commitPlacementOverrides({
      ...placementOverrides,
      [selectedFp.compId]: {
        dxMm: placementOverrides[selectedFp.compId]?.dxMm ?? 0,
        dyMm: placementOverrides[selectedFp.compId]?.dyMm ?? 0,
        rotDeg,
      },
    });
  };

  const workbenchShell = (
    <div
      data-testid="pcb-workbench-modal"
      className={
        embedded
          ? 'flex-1 min-w-0 min-h-0 flex flex-col bg-[var(--fs-bg)] text-[var(--fs-text-1)] overflow-hidden'
          : 'w-full max-w-[1440px] h-[93vh] rounded-xl border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] text-[var(--fs-text-1)] shadow-2xl flex flex-col overflow-hidden'
      }
      onClick={embedded ? undefined : (e) => e.stopPropagation()}
    >
      <input
        ref={pcbFileInputRef}
        type="file"
        accept=".kicad_pcb,.txt"
        onChange={handlePcbFileChange}
        className="hidden"
        data-testid="pcb-file-input"
      />
      <input
        ref={schFileInputRef}
        type="file"
        accept=".kicad_sch,.cir,.net,.txt"
        onChange={handleSchematicAssocFileChange}
        className="hidden"
        data-testid="pcb-assoc-sch-input"
      />

      {/* Top Header */}
      <div className="px-4 py-2 border-b border-[var(--fs-border)] bg-[var(--fs-surface)] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded bg-emerald-600/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shrink-0">
            <Layers className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold tracking-tight text-[var(--fs-text-1)] truncate">
              PCB Board Design &amp; Gerber Studio
            </div>
            <div className="text-[11px] text-[var(--fs-text-3)] font-mono tabular-nums truncate">
              {activeLayout.config.boardName}
              {' · '}
              {activeLayout.footprints.length} Footprints
              {' · '}
              {activeLayout.traces.length} Tracks
              {' · '}
              {activeLayout.vias.length} Vias
              {' · '}
              {activeLayout.drc.passed ? (
                <span data-testid="pcb-top-drc-status" className="text-emerald-400 font-semibold">
                  {entryMode === 'inspect' ? 'GEOMETRIC DRC PASS' : 'DRC PASS'}
                </span>
              ) : (
                <span data-testid="pcb-top-drc-status" className="text-rose-400 font-semibold">
                  {activeLayout.drc.errorCount}{' '}
                  {entryMode === 'inspect' ? 'GEOMETRIC DRC ERRORS' : 'DRC ERRORS'}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Dual Entry Mode Switcher */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div
            data-testid="pcb-entry-mode-tabs"
            className="flex items-center bg-[var(--fs-bg)] border border-[var(--fs-border-strong)] rounded p-0.5 text-xs"
          >
            <button
              type="button"
              data-testid="pcb-mode-create-btn"
              onClick={() => {
                setEntryMode('create');
                setActiveStepIdx(0);
                setPcbSubMode('artwork');
              }}
              className={`px-2.5 py-1 rounded font-semibold cursor-pointer ${
                entryMode === 'create'
                  ? 'bg-emerald-600 text-white'
                  : 'text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
              }`}
            >
              Create New PCB
            </button>
            <button
              type="button"
              data-testid="pcb-mode-inspect-btn"
              onClick={() => {
                setEntryMode('inspect');
                setActiveStepIdx(0);
                setPcbSubMode('artwork');
              }}
              className={`px-2.5 py-1 rounded font-semibold cursor-pointer ${
                entryMode === 'inspect'
                  ? 'bg-sky-600 text-white'
                  : 'text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
              }`}
            >
              Inspect Existing PCB
            </button>
          </div>

          <button
            type="button"
            onClick={() => pcbFileInputRef.current?.click()}
            data-testid="pcb-open-kicad-btn"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium border border-emerald-500/40 bg-emerald-600/15 text-emerald-300 hover:bg-emerald-600/25 cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span>Open .kicad_pcb</span>
          </button>

          {!embedded && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded border border-[var(--fs-border)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-2)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <div className="flex items-center gap-1" aria-label="PCB edit history">
            <button
              type="button"
              data-testid="pcb-history-undo-btn"
              title="Undo last schematic edit (Ctrl+Z)"
              aria-label="Undo last schematic edit"
              disabled={!canUndo}
              onClick={() => onUndo?.()}
              className="p-1.5 rounded border border-[var(--fs-border)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] disabled:opacity-40"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              data-testid="pcb-history-redo-btn"
              title="Redo last schematic edit (Ctrl+Y)"
              aria-label="Redo last schematic edit"
              disabled={!canRedo}
              onClick={() => onRedo?.()}
              className="p-1.5 rounded border border-[var(--fs-border)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] disabled:opacity-40"
            >
              <Redo2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Guided Workflow Step Rail */}
      <div
        data-testid="pcb-workflow-steps"
        className="px-4 py-1.5 border-b border-[var(--fs-border)] bg-[var(--fs-surface-alt)] flex items-center gap-1 overflow-x-auto text-[11px] shrink-0"
      >
        {steps.map((label, idx) => (
          <button
            key={label}
            type="button"
            onClick={() => {
              setActiveStepIdx(idx);
              if (entryMode === 'create' && idx === 6) setPcbSubMode('gerber');
              else if (entryMode === 'inspect' && idx === 5) setPcbSubMode('report');
              else setPcbSubMode('artwork');
            }}
            className={`px-2 py-1 rounded font-medium whitespace-nowrap cursor-pointer ${
              activeStepIdx === idx
                ? 'bg-[var(--fs-accent-soft)] border border-[var(--fs-accent-border)] text-[var(--fs-accent-text)] font-semibold'
                : 'border border-transparent text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Honest Validation Warning Banner when Inspecting External PCB without Schematic */}
      {entryMode === 'inspect' && !connectivityCheck.verifiedAgainstSchematic && (
        <div
          data-testid="pcb-geometric-only-warning"
          className="px-4 py-1.5 border-b border-amber-700/70 bg-amber-950/40 text-amber-200 text-xs flex flex-wrap items-center justify-between gap-2 shrink-0"
        >
          <span className="inline-flex items-center gap-1.5 font-mono">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>
              Geometric DRC only — no associated schematic or netlist loaded; full electrical
              connectivity cannot be verified.
            </span>
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleAssociateActiveSchematic}
              className="px-2 py-0.5 rounded bg-amber-500 text-slate-950 font-semibold cursor-pointer"
            >
              Link Active Schematic
            </button>
            <button
              type="button"
              onClick={() => schFileInputRef.current?.click()}
              className="px-2 py-0.5 rounded border border-amber-500/50 text-amber-200 hover:bg-amber-900/40 font-medium cursor-pointer"
            >
              Load .kicad_sch / .cir
            </button>
          </div>
        </div>
      )}

      {ecadImportBanner && (
        <div
          className={`px-4 py-1.5 border-b text-xs flex items-center justify-between gap-2 shrink-0 ${
            ecadImportBanner.kind === 'ok'
              ? 'bg-emerald-950/40 border-emerald-800 text-emerald-300'
              : 'bg-amber-950/40 border-amber-800 text-amber-300'
          }`}
        >
          <div className="font-mono text-[11px] truncate">{ecadImportBanner.message}</div>
          <button
            type="button"
            onClick={() => setEcadImportBanner(null)}
            className="text-xs hover:underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Split Workspace: Left Guided Control Sidebar + Right CAD Canvas/CAM/Report */}
      <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
        {/* Left Guided Controls Sidebar */}
        <aside className="w-full max-h-[42%] md:max-h-none md:w-80 border-b md:border-b-0 md:border-r border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-3 overflow-y-auto space-y-3 text-xs shrink-0">
          {createExportBlockReason && (
            <div
              data-testid="pcb-create-blocked-notice"
              role="alert"
              className="rounded border border-amber-700/70 bg-amber-950/40 p-2 text-amber-200 leading-snug"
            >
              <div className="font-semibold">PCB export is blocked</div>
              <p className="mt-1">{createExportBlockReason}</p>
              {activeLayout.filteredFluidCount ? (
                <p className="mt-1 text-amber-100/80">
                  {activeLayout.filteredFluidCount} hydraulic or pneumatic parts were filtered from this board.
                </p>
              ) : null}
            </div>
          )}
          {gerberExportBlockReason && !createExportBlockReason && (
            <div
              data-testid="pcb-gerber-estimates-blocked-notice"
              role="alert"
              className="rounded border border-amber-700/70 bg-amber-950/40 p-2 text-amber-200 leading-snug"
            >
              <div className="font-semibold">Fabrication export needs verified footprints</div>
              <p className="mt-1">{gerberExportBlockReason}</p>
            </div>
          )}
          {entryMode === 'create' ? (
            <>
              {/* Step-focused Create Controls */}
              <div className="space-y-2 border-b border-[var(--fs-border)] pb-3">
                <div className="font-semibold text-[var(--fs-text-1)]">
                  1. Schematic &amp; Filter
                </div>
                <div className="font-mono text-[11px] text-[var(--fs-text-3)]">
                  Source: {circuitName} ({components.length} parts)
                </div>
                <label className="inline-flex items-center gap-2 cursor-pointer text-[var(--fs-text-2)]">
                  <input
                    type="checkbox"
                    checked={Boolean(pcbConfig.excludeFluidComponents)}
                    onChange={(e) =>
                      setPcbConfig((p) => ({ ...p, excludeFluidComponents: e.target.checked }))
                    }
                  />
                  <span>Filter hydraulic/pneumatic symbols</span>
                </label>
                {typeof activeLayout.filteredFluidCount === 'number' &&
                  activeLayout.filteredFluidCount > 0 && (
                    <div className="text-[11px] font-mono text-emerald-400">
                      Filtered {activeLayout.filteredFluidCount} fluid parts at tag boundary
                    </div>
                  )}
              </div>

              <div className="space-y-2 border-b border-[var(--fs-border)] pb-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[var(--fs-text-1)]">
                    2. Suggested Footprints
                  </span>
                  <label className="inline-flex items-center gap-1 cursor-pointer text-[11px] text-[var(--fs-text-2)]">
                    <input
                      type="checkbox"
                      checked={pcbConfig.preferSmdPassives}
                      onChange={(e) =>
                        setPcbConfig((p) => ({ ...p, preferSmdPassives: e.target.checked }))
                      }
                    />
                      <span>Prefer estimated SMD 0805 passives</span>
                  </label>
                </div>
                {selectedFp ? (
                  <div className="space-y-1.5 bg-[var(--fs-surface)] p-2 rounded border border-[var(--fs-border)]">
                    <div className="font-mono font-semibold text-emerald-400">
                      {selectedFp.designator} · {selectedFp.compName}
                    </div>
                    <div data-testid="pcb-selected-estimated-footprint" className="rounded bg-[var(--fs-input)] border border-[var(--fs-border)] px-2 py-1 font-mono text-xs">
                      Estimated package · {selectedFp.packageStyle}
                    </div>
                    <p className="text-[10px] leading-snug text-[var(--fs-warn-text)]">
                      This generated package is a layout estimate, not a verified manufacturer footprint. Confirm the exact part and pad mapping in KiCad before fabrication; generated Gerber export stays blocked until verified package data is available.
                    </p>
                  </div>
                ) : (
                  <div className="text-[11px] text-[var(--fs-text-3)]">
                    Click a footprint on the board to reassign its package.
                  </div>
                )}
              </div>

              <div className="space-y-1.5 border-b border-[var(--fs-border)] pb-3">
                <label className="block space-y-1">
                  <span className="font-semibold text-[var(--fs-text-1)]">Add an electronic part</span>
                  <select
                    data-testid="pcb-add-component-type"
                    value={addComponentType}
                    onChange={(event) => setAddComponentType(event.target.value)}
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1"
                  >
                    {PCB_ADDABLE_SYMBOL_IDS.map((symbolId) => (
                      <option key={symbolId} value={symbolId}>{SYMBOL_MAP[symbolId]?.name ?? symbolId}</option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  data-testid="pcb-add-component-btn"
                  disabled={!onAddComponent}
                  onClick={addComponentToSource}
                  className="w-full rounded border border-emerald-700 bg-emerald-950/50 px-2 py-1.5 text-emerald-200 hover:bg-emerald-900/60 disabled:opacity-40"
                >
                  Add to schematic and PCB
                </button>
                <p className="text-[10px] leading-snug text-[var(--fs-warn-text)]">
                  Adds the symbol to the source circuit. The generated PCB package is an estimate; fabrication export remains blocked until footprint geometry is verified.
                </p>
              </div>

              <div className="space-y-2 border-b border-[var(--fs-border)] pb-3">
                <div className="font-semibold text-[var(--fs-text-1)]">
                  3–5. Board, Placement &amp; Routing
                </div>
                <div className="grid grid-cols-2 gap-2 font-mono tabular-nums text-[11px]">
                  <label className="space-y-0.5">
                    <span className="text-[var(--fs-text-3)]">Width (mm)</span>
                    <input
                      type="number"
                      min={40}
                      max={300}
                      value={pcbConfig.widthMm}
                      onChange={(e) =>
                        setPcbConfig((p) => ({
                          ...p,
                          widthMm: Math.max(40, Number(e.target.value) || 120),
                        }))
                      }
                      className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[var(--fs-text-3)]">Height (mm)</span>
                    <input
                      type="number"
                      min={30}
                      max={300}
                      value={pcbConfig.heightMm}
                      onChange={(e) =>
                        setPcbConfig((p) => ({
                          ...p,
                          heightMm: Math.max(30, Number(e.target.value) || 85),
                        }))
                      }
                      className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[var(--fs-text-3)]">Sig Trace (mm)</span>
                    <input
                      type="number"
                      step={0.05}
                      min={0.15}
                      max={2.0}
                      value={pcbConfig.signalTraceWidthMm}
                      onChange={(e) =>
                        setPcbConfig((p) => ({
                          ...p,
                          signalTraceWidthMm: Math.max(0.15, Number(e.target.value) || 0.35),
                        }))
                      }
                      className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[var(--fs-text-3)]">Routing</span>
                    <select
                      value={pcbConfig.routingAngleMode}
                      onChange={(e) =>
                        setPcbConfig((p) => ({
                          ...p,
                          routingAngleMode:
                            e.target.value === 'orthogonal' ? 'orthogonal' : '45deg',
                        }))
                      }
                      className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-1"
                    >
                      <option value="45deg">45° Chamfer</option>
                      <option value="orthogonal">90° Ortho</option>
                    </select>
                  </label>
                </div>
                <div className="rounded border border-[var(--fs-border)] bg-[var(--fs-surface)] p-2 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold">Interactive copper routing</span>
                    <button
                      type="button"
                      data-testid="pcb-manual-route-toggle"
                      aria-pressed={manualRouteMode}
                      onClick={() => {
                        setManualRouteMode((enabled) => !enabled);
                        setManualRouteStartPad(null);
                        setManualRouteWaypoints([]);
                      }}
                      className={`rounded px-2 py-1 text-xs border ${manualRouteMode ? 'border-emerald-500 bg-emerald-950 text-emerald-200' : 'border-[var(--fs-border-strong)] bg-[var(--fs-input)]'}`}
                    >{manualRouteMode ? 'Cancel routing' : 'Route pads'}</button>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <label htmlFor="pcb-manual-route-layer">Layer</label>
                    <select id="pcb-manual-route-layer" data-testid="pcb-manual-route-layer" value={manualRouteLayer}
                      onChange={(event) => setManualRouteLayer(event.target.value === 'B.Cu' ? 'B.Cu' : 'F.Cu')}
                      className="rounded border border-[var(--fs-border-strong)] bg-[var(--fs-input)] px-2 py-1">
                      <option value="F.Cu">F.Cu</option><option value="B.Cu">B.Cu</option>
                    </select>
                    <span className="text-[var(--fs-text-3)]">{manualRouteMode ? (manualRouteStartPad ? `Add waypoints (${manualRouteWaypoints.length}), then choose another pad on the same net` : 'Choose a start pad, add board waypoints, then choose an end pad') : 'Select Route pads to edit copper'}</span>
                  </div>
                  {manualRouteMode && manualRouteStartPad && (
                    <div className="flex items-center gap-2">
                      <button type="button" data-testid="pcb-route-undo-waypoint" disabled={manualRouteWaypoints.length === 0}
                        onClick={() => setManualRouteWaypoints((waypoints) => waypoints.slice(0, -1))}
                        className="rounded border border-[var(--fs-border-strong)] px-2 py-1 text-[10px] disabled:opacity-40">Undo waypoint</button>
                      <button type="button" data-testid="pcb-route-clear-waypoints" disabled={manualRouteWaypoints.length === 0}
                        onClick={() => setManualRouteWaypoints([])}
                        className="rounded border border-[var(--fs-border-strong)] px-2 py-1 text-[10px] disabled:opacity-40">Clear waypoints</button>
                      <span className="text-[10px] text-[var(--fs-text-3)]">Waypoints snap to the board grid.</span>
                    </div>
                  )}
                  <p className="text-[10px] leading-snug text-[var(--fs-text-3)]">The obstacle-aware router finds a clear path through your waypoints. Routes can replace a directly matching trace or add same-net copper; run DRC before fabrication export.</p>
                </div>

                {entryMode === 'create' && (
                  <div data-testid="pcb-selection-summary" role="status" className="text-[10px] text-[var(--fs-text-3)]">
                    {selectedFootprintIds.length || (selectedFootprintId ? 1 : 0)} part(s) selected. Shift-click to add parts; drag any selected part to move them together.
                  </div>
                )}
                {selectedFp && (
                  <div className="pt-1 space-y-1">
                    <div className="text-[11px] font-mono text-[var(--fs-text-2)]">
                      Place {selectedFp.designator}: ({selectedFp.xMm.toFixed(1)},{' '}
                      {selectedFp.yMm.toFixed(1)} mm) · {selectedFp.rotationDeg}°
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {(['xMm', 'yMm'] as const).map((axis) => (
                        <label key={axis} className="text-[11px] text-[var(--fs-text-2)]">
                          {axis === 'xMm' ? 'X (mm)' : 'Y (mm)'}
                          <input
                            key={`${selectedFp.compId}-${axis}-${selectedFp[axis]}`}
                            type="number"
                            step="0.01"
                            min="4"
                            max={axis === 'xMm' ? pcbConfig.widthMm - 4 : pcbConfig.heightMm - 4}
                            defaultValue={selectedFp[axis]}
                            onBlur={(event) => setSelectedFootprintCoordinate(axis, event.target.value)}
                            aria-label={`Footprint ${axis === 'xMm' ? 'X' : 'Y'} position (mm)`}
                            className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 font-mono"
                          />
                        </label>
                      ))}
                    </div>
                    <label className="block text-[11px] text-[var(--fs-text-2)]">
                      Rotation (°)
                      <input
                        key={`${selectedFp.compId}-rotation-${selectedFp.rotationDeg}`}
                        type="number"
                        step="1"
                        defaultValue={selectedFp.rotationDeg}
                        onBlur={(event) => setSelectedFootprintRotation(event.target.value)}
                        aria-label="Footprint rotation (degrees)"
                        className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 font-mono"
                      />
                    </label>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        data-testid="pcb-undo-btn"
                        onClick={undoPlacement}
                        disabled={placementHistory.length === 0}
                        title="Undo placement edit (Ctrl/Cmd+Z)"
                        className="px-2 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] disabled:opacity-40"
                      >
                        Undo
                      </button>
                      <button
                        type="button"
                        data-testid="pcb-redo-btn"
                        onClick={redoPlacement}
                        disabled={placementFuture.length === 0}
                        title="Redo placement edit (Ctrl/Cmd+Shift+Z)"
                        className="px-2 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] disabled:opacity-40"
                      >
                        Redo
                      </button>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => nudgeSelectedFootprint(-2.54, 0)}
                        title="Nudge Left 2.54mm"
                        className="p-1.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] cursor-pointer"
                      >
                        <ArrowLeft className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => nudgeSelectedFootprint(2.54, 0)}
                        title="Nudge Right 2.54mm"
                        className="p-1.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] cursor-pointer"
                      >
                        <ArrowRight className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => nudgeSelectedFootprint(0, -2.54)}
                        title="Nudge Up 2.54mm"
                        className="p-1.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] cursor-pointer"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => nudgeSelectedFootprint(0, 2.54)}
                        title="Nudge Down 2.54mm"
                        className="p-1.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] cursor-pointer"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => nudgeSelectedFootprint(0, 0, 90)}
                        title="Rotate 90°"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] cursor-pointer"
                      >
                        <RotateCw className="w-3 h-3" />
                        <span>90°</span>
                      </button>
                    </div>
                    <div className="rounded border border-[var(--fs-border)] bg-[var(--fs-surface)] p-2 space-y-1.5">
                      <div className="text-[10px] text-[var(--fs-text-3)]">
                        Part actions update the source schematic too. Removing a part also removes its connected wires; use the main Undo action to restore it.
                      </div>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          data-testid="pcb-duplicate-components-btn"
                          disabled={entryMode !== 'create' || !onDuplicateComponents || !(selectedFootprintIds.length || selectedFootprintId)}
                          onClick={duplicateSelectedComponents}
                          className="inline-flex items-center gap-1 rounded border border-[var(--fs-border-strong)] px-2 py-1 disabled:opacity-40"
                        >
                          <Copy className="w-3 h-3" />
                          Duplicate selected
                        </button>
                        <button
                          type="button"
                          data-testid="pcb-delete-components-btn"
                          disabled={entryMode !== 'create' || !onDeleteComponents || !(selectedFootprintIds.length || selectedFootprintId)}
                          onClick={deleteSelectedComponents}
                          className="inline-flex items-center gap-1 rounded border border-rose-800 text-rose-300 px-2 py-1 disabled:opacity-40"
                        >
                          <Trash2 className="w-3 h-3" />
                          Remove from design
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="font-semibold text-[var(--fs-text-1)]">7. Export Fabrication</div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    data-testid="pcb-export-kicad-project-btn"
                    disabled={Boolean(createExportBlockReason)}
                    title={createExportBlockReason ?? 'Download a portable KiCad project with the generated estimate library'}
                    onClick={() => {
                      const projectOut = exportPcbLayoutToKiCadProjectBundle(activeLayout);
                      triggerBinaryDownload(projectOut.content, projectOut.filename, 'application/zip');
                      onStatus?.(`Downloaded ${projectOut.filename}; open its .kicad_pro file in KiCad and verify each estimated footprint.`);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] font-medium cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Download className="w-3 h-3" />
                    <span>KiCad project (.zip)</span>
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(gerberExportBlockReason)}
                    title={gerberExportBlockReason ?? 'Download the selected Gerber layer'}
                    onClick={() => {
                      downloadTextArtifact(activeGerber.filename, activeGerber.content);
                      onStatus?.(`Downloaded ${activeGerber.filename}`);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Download className="w-3 h-3" />
                    <span>Download Active Gerber</span>
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(createExportBlockReason)}
                    title={createExportBlockReason ?? 'Export the current PCB layout to KiCad'}
                    onClick={() => {
                      const kicadOut = exportPcbLayoutToKiCadPcb(activeLayout);
                      downloadTextArtifact(kicadOut.filename, kicadOut.content);
                      onStatus?.(`Exported ${kicadOut.filename}`);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] font-medium cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Download className="w-3 h-3" />
                    <span>.kicad_pcb</span>
                  </button>
                </div>
              </div>
            </>
          ) : (
            /* Inspect Existing PCB Sidebar */
            <>
              <div className="space-y-2 border-b border-[var(--fs-border)] pb-3">
                <div className="font-semibold text-[var(--fs-text-1)]">
                  1. Load KiCad PCB (.kicad_pcb)
                </div>
                <div className="flex flex-col gap-1.5">
                  <button
                    type="button"
                    onClick={() => pcbFileInputRef.current?.click()}
                    className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white font-semibold cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload .kicad_pcb File</span>
                  </button>
                  <button
                    type="button"
                    data-testid="pcb-load-sample-esp32-btn"
                    onClick={() =>
                      processImportedPcb(
                        SAMPLE_KICAD_PCB_S_EXPR,
                        'ESP32_MOSFET_Controller.kicad_pcb'
                      )
                    }
                    className="px-2.5 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-left font-medium cursor-pointer"
                  >
                    Sample: ESP32 2-Layer Controller
                  </button>
                  <button
                    type="button"
                    data-testid="pcb-load-sample-drc-btn"
                    onClick={() =>
                      processImportedPcb(
                        SAMPLE_KICAD_PCB_DRC_ERRORS,
                        'Edge_Violation_Test_Board.kicad_pcb'
                      )
                    }
                    className="px-2.5 py-1 rounded border border-amber-600/40 bg-amber-950/30 hover:bg-amber-900/40 text-amber-200 text-left font-medium cursor-pointer"
                  >
                    Sample: Board With DRC Violations
                  </button>
                  {importedKiCadPcbLayout && (
                    <button
                      type="button"
                      onClick={() => {
                        setImportedKiCadPcbLayout(null);
                        setAssociatedNetlist(null);
                        setEntryMode('create');
                      }}
                      className="inline-flex items-center gap-1 text-[11px] text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] cursor-pointer pt-0.5"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Switch to Active Schematic Board</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-2 border-b border-[var(--fs-border)] pb-3">
                <div className="font-semibold text-[var(--fs-text-1)]">
                  3. Associated Schematic / Netlist
                </div>
                {associatedNetlist ? (
                  <div className="p-2 rounded border border-emerald-700/60 bg-emerald-950/30 text-emerald-200 space-y-1">
                    <div className="font-mono font-semibold truncate">
                      {associatedNetlist.label}
                    </div>
                    <div className="text-[10px] font-mono text-emerald-300">
                      {associatedNetlist.expectedDesignators.length} parts ·{' '}
                      {associatedNetlist.expectedNets.length} nets linked
                    </div>
                    <button
                      type="button"
                      onClick={() => setAssociatedNetlist(null)}
                      className="text-[10px] underline cursor-pointer"
                    >
                      Unlink schematic
                    </button>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <div className="text-[11px] text-amber-300 font-mono">
                      No schematic linked — validation is geometric DRC only.
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={handleAssociateActiveSchematic}
                        className="px-2 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] font-medium cursor-pointer"
                      >
                        Link Active Schematic
                      </button>
                      <button
                        type="button"
                        onClick={() => schFileInputRef.current?.click()}
                        className="px-2 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] font-medium cursor-pointer"
                      >
                        Load .kicad_sch / .cir
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="font-semibold text-[var(--fs-text-1)]">
                  6. Export Validation Report
                </div>
                <button
                  type="button"
                  data-testid="pcb-export-validation-report-btn"
                  onClick={() => {
                    downloadTextArtifact(
                      `${activeLayout.config.boardName}_validation_report.md`,
                      validationReportMarkdown,
                      'text/markdown;charset=utf-8'
                    );
                    onStatus?.('Exported PCB validation report (.md)');
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                >
                  <FileCheck className="w-3.5 h-3.5" />
                  <span>Download Validation Report (.md)</span>
                </button>
              </div>
            </>
          )}

          {/* DRC & Connectivity Findings List (Clickable Markers) */}
          <div className="pt-2 border-t border-[var(--fs-border)] space-y-1.5">
            <div className="flex items-center justify-between font-semibold text-[var(--fs-text-1)]">
              <span className="inline-flex items-center gap-1">
                {allViolations.length === 0 ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
                )}
                <span>Findings ({allViolations.length})</span>
              </span>
              <span
                data-testid="pcb-route-completion-label"
                className="font-mono text-[10px] text-[var(--fs-text-3)]"
              >
                {activeLayout.drc.routedCompletionPct}% {entryMode === 'inspect' ? 'PCB nets connected' : 'routed'}
              </span>
            </div>

            {allViolations.length === 0 ? (
              <div className="p-2 rounded border border-emerald-800/50 bg-emerald-950/30 text-emerald-300 font-mono text-[11px]">
                0 DRC violations detected.
              </div>
            ) : (
              <div className="space-y-1 max-h-48 overflow-y-auto">
                {allViolations.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    data-testid={`pcb-violation-item-${v.id}`}
                    onClick={() => {
                      setSelectedViolationId(v.id);
                      setPcbSubMode('artwork');
                    }}
                    className={`w-full text-left p-2 rounded border font-mono text-[10.5px] cursor-pointer ${
                      selectedViolationId === v.id
                        ? 'border-rose-400 bg-rose-950/60 text-rose-100'
                        : v.severity === 'error'
                          ? 'border-rose-800/70 bg-rose-950/30 text-rose-200 hover:bg-rose-950/50'
                          : 'border-amber-800/70 bg-amber-950/30 text-amber-200 hover:bg-amber-950/50'
                    }`}
                  >
                    <div className="font-semibold">
                      [{v.severity.toUpperCase()}] {v.message}
                    </div>
                    {typeof v.xMm === 'number' && typeof v.yMm === 'number' && (
                      <div className="text-[10px] opacity-80">
                        Location: ({v.xMm.toFixed(2)} mm, {v.yMm.toFixed(2)} mm)
                      </div>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        </aside>

        {/* Right Main Viewport */}
        <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
          {/* Sub-mode & Layer Controls */}
          <div className="px-4 py-1.5 border-b border-[var(--fs-border)] bg-[var(--fs-surface-alt)] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPcbSubMode('artwork')}
                className={`px-2.5 py-1 rounded font-medium cursor-pointer ${
                  pcbSubMode === 'artwork'
                    ? 'bg-emerald-600 text-white font-semibold'
                    : 'bg-[var(--fs-surface)] border border-[var(--fs-border)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
                }`}
              >
                2D CAD Board
              </button>
              <button
                type="button"
                onClick={() => setPcbSubMode('inspector')}
                className={`px-2.5 py-1 rounded font-medium cursor-pointer ${
                  pcbSubMode === 'inspector'
                    ? 'bg-emerald-600 text-white font-semibold'
                    : 'bg-[var(--fs-surface)] border border-[var(--fs-border)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
                }`}
              >
                Footprints &amp; Nets
              </button>
              <button
                type="button"
                onClick={() => setPcbSubMode('gerber')}
                className={`px-2.5 py-1 rounded font-medium cursor-pointer ${
                  pcbSubMode === 'gerber'
                    ? 'bg-emerald-600 text-white font-semibold'
                    : 'bg-[var(--fs-surface)] border border-[var(--fs-border)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
                }`}
              >
                Gerber &amp; Excellon
              </button>
              <button
                type="button"
                onClick={() => setPcbSubMode('report')}
                className={`px-2.5 py-1 rounded font-medium cursor-pointer ${
                  pcbSubMode === 'report'
                    ? 'bg-emerald-600 text-white font-semibold'
                    : 'bg-[var(--fs-surface)] border border-[var(--fs-border)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
                }`}
              >
                Validation Report
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showTopCopper}
                  onChange={(e) => setShowTopCopper(e.target.checked)}
                />
                <span className="text-[var(--fs-text-2)]">F.Cu</span>
              </label>
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showBottomCopper}
                  onChange={(e) => setShowBottomCopper(e.target.checked)}
                />
                <span className="text-[var(--fs-text-2)]">B.Cu</span>
              </label>
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showSilkscreen}
                  onChange={(e) => setShowSilkscreen(e.target.checked)}
                />
                <span className="text-[var(--fs-text-2)]">Silk</span>
              </label>
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showVias}
                  onChange={(e) => setShowVias(e.target.checked)}
                />
                <span className="text-[var(--fs-text-2)]">Vias</span>
              </label>
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showGrid}
                  onChange={(e) => setShowGrid(e.target.checked)}
                />
                <span className="text-[var(--fs-text-2)]">Grid</span>
              </label>
              <div className="flex items-center gap-1 border-l border-[var(--fs-border)] pl-2">
                <button
                  type="button"
                  onClick={() => setPcbZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                  aria-label="Zoom out PCB"
                  className="p-1 rounded border border-[var(--fs-border)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] cursor-pointer"
                >
                  <ZoomOut className="w-3 h-3" />
                </button>
                <span className="font-mono tabular-nums text-[10.5px] w-10 text-center">
                  {(pcbZoom * 100).toFixed(0)}%
                </span>
                <button
                  type="button"
                  onClick={() => setPcbZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}
                  aria-label="Zoom in PCB"
                  className="p-1 rounded border border-[var(--fs-border)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] cursor-pointer"
                >
                  <ZoomIn className="w-3 h-3" />
                </button>
              </div>
            </div>
          </div>

          {/* Sub-view Canvas / Tables / CAM / Report */}
          <div className="flex-1 min-h-0 p-4 bg-[#050b14] flex flex-col justify-center items-center overflow-auto">
            {pcbSubMode === 'gerber' ? (
              <div className="w-full h-full flex flex-col gap-3">
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {gerberFiles.map((gf, idx) => (
                    <button
                      key={gf.filename}
                      onClick={() => setSelectedGerberIdx(idx)}
                      className={`px-3 py-1 rounded text-xs font-mono font-semibold whitespace-nowrap cursor-pointer ${
                        selectedGerberIdx === idx
                          ? 'bg-emerald-600 text-white'
                          : 'bg-[var(--fs-surface)] border border-[var(--fs-border)] text-[var(--fs-text-2)]'
                      }`}
                    >
                      {gf.filename} ({gf.sizeBytes} B)
                    </button>
                  ))}
                </div>
                <div className="flex-1 rounded-lg border border-[var(--fs-border-strong)] bg-[#070c15] p-3 font-mono text-[11px] text-emerald-300 overflow-y-auto">
                  <pre className="whitespace-pre-wrap">{activeGerber.content}</pre>
                </div>
              </div>
            ) : pcbSubMode === 'report' ? (
              <div
                data-testid="pcb-validation-report-view"
                className="w-full h-full rounded-lg border border-[var(--fs-border-strong)] bg-[#070c15] p-4 font-mono text-xs text-slate-200 overflow-y-auto"
              >
                <pre className="whitespace-pre-wrap">{validationReportMarkdown}</pre>
              </div>
            ) : pcbSubMode === 'inspector' ? (
              <div className="w-full h-full grid grid-cols-1 lg:grid-cols-2 gap-3 overflow-y-auto">
                <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-3 space-y-2">
                  <div className="text-xs font-bold">
                    Footprints &amp; Centroid Placement ({activeLayout.footprints.length} Parts)
                  </div>
                  <div className="max-h-96 overflow-y-auto">
                    <table className="w-full text-left border-collapse font-mono text-[11px]">
                      <thead>
                        <tr className="border-b border-[var(--fs-border)] text-[var(--fs-text-3)]">
                          <th className="py-1 pr-2">Ref</th>
                          <th className="py-1 pr-2">Component</th>
                          <th className="py-1 pr-2">Package</th>
                          <th className="py-1 pr-2">X (mm)</th>
                          <th className="py-1 pr-2">Y (mm)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeLayout.footprints.map((fp) => (
                          <tr
                            key={fp.compId}
                            onClick={(event) => {
                              setSelectedFootprintId(fp.compId);
                              setSelectedFootprintIds(event.shiftKey
                                ? [...new Set([...selectedFootprintIds, fp.compId])]
                                : [fp.compId]);
                            }}
                            className={`border-b border-[var(--fs-border)] cursor-pointer ${
                              selectedFootprintIds.includes(fp.compId) || selectedFootprintId === fp.compId
                                ? 'bg-emerald-950/40 text-emerald-300 font-bold'
                                : 'hover:bg-[var(--fs-elevated)]'
                            }`}
                          >
                            <td className="py-1 pr-2 text-emerald-400 font-bold">{fp.designator}</td>
                            <td className="py-1 pr-2 truncate max-w-[140px]">{fp.compName}</td>
                            <td className="py-1 pr-2">{fp.packageStyle}</td>
                            <td className="py-1 pr-2 tabular-nums">{fp.xMm.toFixed(2)}</td>
                            <td className="py-1 tabular-nums">{fp.yMm.toFixed(2)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-3 space-y-2">
                  <div className="text-xs font-bold">
                    Routed Net Topology ({activeLayout.nets.length} Nets)
                  </div>
                  <div className="max-h-96 overflow-y-auto space-y-1.5">
                    {activeLayout.nets.map((net) => (
                      <div
                        key={net.netName}
                        onClick={() => setSelectedNetName(net.netName)}
                        className={`p-2 rounded border font-mono text-[11px] cursor-pointer ${
                          selectedNetName === net.netName
                            ? 'bg-emerald-950/40 border-emerald-700 text-emerald-300'
                            : 'bg-[var(--fs-surface)] border-[var(--fs-border)]'
                        }`}
                      >
                        <div className="flex items-center justify-between font-bold">
                          <span>{net.netName}</span>
                          <span className="text-[10px] text-[var(--fs-text-3)]">
                            {net.padIds.length} pads
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              /* 2D Board CAD Artwork with Copper Traces, Pads, Vias, Silkscreen & DRC Markers */
              <div className="w-full h-full flex items-center justify-center relative overflow-auto">
                <svg
                  ref={pcbSvgRef}
                  data-testid="pcb-board-svg"
                  viewBox={`-4 -4 ${activeLayout.config.widthMm + 8} ${activeLayout.config.heightMm + 8}`}
                  style={{ transform: `scale(${pcbZoom})`, transformOrigin: 'center center' }}
                  className="w-full h-full select-none max-h-[540px] transition-transform"
                  onPointerMove={movePcbFootprintDrag}
                  onPointerUp={finishPcbFootprintDrag}
                  onPointerCancel={finishPcbFootprintDrag}
                  onClick={addManualRouteWaypoint}
                  onMouseMove={(e) => {
                    setPcbHoverCoord(pcbPointFromClient(e.clientX, e.clientY));
                  }}
                  onMouseLeave={() => setPcbHoverCoord(null)}
                >
                  {/* Solder Mask Substrate */}
                  <rect
                    x={0}
                    y={0}
                    width={activeLayout.config.widthMm}
                    height={activeLayout.config.heightMm}
                    rx={1.5}
                    fill="#062214"
                    stroke="#10b981"
                    strokeWidth={0.5}
                  />

                  {/* Optional 5mm engineering grid */}
                  {showGrid &&
                    Array.from(
                      { length: Math.floor(activeLayout.config.widthMm / 10) },
                      (_, i) => (i + 1) * 10
                    ).map((gx) => (
                      <line
                        key={`gx-${gx}`}
                        x1={gx}
                        y1={0}
                        x2={gx}
                        y2={activeLayout.config.heightMm}
                        stroke="#0d3b24"
                        strokeWidth={0.15}
                      />
                    ))}
                  {showGrid &&
                    Array.from(
                      { length: Math.floor(activeLayout.config.heightMm / 10) },
                      (_, i) => (i + 1) * 10
                    ).map((gy) => (
                      <line
                        key={`gy-${gy}`}
                        x1={0}
                        y1={gy}
                        x2={activeLayout.config.widthMm}
                        y2={gy}
                        stroke="#0d3b24"
                        strokeWidth={0.15}
                      />
                    ))}

                  {manualRouteMode && manualRouteStartPad && manualRouteWaypoints.length > 0 && (() => {
                    const start = activeLayout.footprints.flatMap((footprint) => footprint.pads)
                      .find((pad) => pad.id === manualRouteStartPad);
                    if (!start) return null;
                    const points = [start, ...manualRouteWaypoints];
                    return (
                      <g data-testid="pcb-route-waypoint-preview" pointerEvents="none">
                        <polyline points={points.map((point) => `${point.xMm},${point.yMm}`).join(' ')}
                          fill="none" stroke="#fbbf24" strokeWidth={0.45} strokeDasharray="1.2 0.8" />
                        {manualRouteWaypoints.map((point, index) => (
                          <g key={`${point.xMm}-${point.yMm}-${index}`} data-testid="pcb-route-waypoint"
                            data-x-mm={point.xMm} data-y-mm={point.yMm}>
                            <circle cx={point.xMm} cy={point.yMm} r={0.85} fill="#fbbf24" stroke="#111827" strokeWidth={0.2} />
                            <text x={point.xMm} y={point.yMm + 0.32} textAnchor="middle" fontSize={0.75}
                              fontFamily="monospace" fill="#111827">{index + 1}</text>
                          </g>
                        ))}
                      </g>
                    );
                  })()}

                  {/* Bottom Copper Traces */}
                  {showBottomCopper &&
                    activeLayout.traces
                      .filter((t) => t.layer === 'B.Cu')
                      .map((trk) => (
                        <polyline
                          key={trk.id}
                          data-testid={`pcb-trace-${trk.id}`}
                          data-net-name={trk.netName}
                          fill="none"
                          stroke={
                            selectedNetName === trk.netName ? '#7dd3fc' : '#38bdf8'
                          }
                          strokeOpacity={selectedNetName && selectedNetName !== trk.netName ? 0.35 : 0.9}
                          strokeWidth={trk.widthMm}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          points={trk.points.map((p) => `${p.xMm},${p.yMm}`).join(' ')}
                        />
                      ))}

                  {/* Top Copper Traces */}
                  {showTopCopper &&
                    activeLayout.traces
                      .filter((t) => t.layer === 'F.Cu')
                      .map((trk) => (
                        <polyline
                          key={trk.id}
                          data-testid={`pcb-trace-${trk.id}`}
                          data-net-name={trk.netName}
                          fill="none"
                          stroke={
                            selectedNetName === trk.netName ? '#fca5a5' : '#ef4444'
                          }
                          strokeOpacity={selectedNetName && selectedNetName !== trk.netName ? 0.35 : 0.95}
                          strokeWidth={trk.widthMm}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          points={trk.points.map((p) => `${p.xMm},${p.yMm}`).join(' ')}
                        />
                      ))}

                  {/* Vias */}
                  {showVias &&
                    activeLayout.vias.map((v) => (
                      <g key={v.id}>
                        <circle cx={v.xMm} cy={v.yMm} r={v.outerDiaMm / 2} fill="#eab308" />
                        <circle cx={v.xMm} cy={v.yMm} r={v.drillDiaMm / 2} fill="#050b14" />
                      </g>
                    ))}

                  {/* Mounting Holes */}
                  {activeLayout.mountingHoles.map((mh) => (
                    <g key={mh.id}>
                      <circle cx={mh.xMm} cy={mh.yMm} r={mh.annularDiaMm / 2} fill="#ca8a04" />
                      <circle cx={mh.xMm} cy={mh.yMm} r={mh.drillDiaMm / 2} fill="#050b14" />
                    </g>
                  ))}

                  {/* Footprints & Copper Pads */}
                  {activeLayout.footprints.map((fp) => (
                    <g
                      key={fp.compId}
                      data-testid={`pcb-footprint-${fp.compId}`}
                      data-selected={selectedFootprintIds.includes(fp.compId) || selectedFootprintId === fp.compId}
                      data-footprint-x-mm={fp.xMm}
                      data-footprint-y-mm={fp.yMm}
                      onClick={(event) => {
                        setSelectedFootprintId(fp.compId);
                        setSelectedFootprintIds(event.shiftKey
                          ? [...new Set([...selectedFootprintIds, fp.compId])]
                          : [fp.compId]);
                      }}
                      onPointerDown={(event) => startPcbFootprintDrag(event, fp)}
                      className={entryMode === 'create' ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'}
                    >
                      <rect
                        x={fp.xMm - fp.widthMm / 2}
                        y={fp.yMm - fp.heightMm / 2}
                        width={fp.widthMm}
                        height={fp.heightMm}
                        fill={selectedFootprintIds.includes(fp.compId) || selectedFootprintId === fp.compId ? '#38bdf8' : 'transparent'}
                        fillOpacity={0.18}
                        stroke={showSilkscreen ? '#fef08a' : 'transparent'}
                        strokeWidth={0.28}
                        pointerEvents="all"
                      />
                      {fp.pads.map((pad) => (
                        <g key={pad.id} data-testid={`pcb-pad-${pad.id}`} data-pad-net={pad.netName ?? ''}
                          onClick={(event) => selectPadForManualRoute(event, pad.id)}
                          className={manualRouteMode ? 'cursor-crosshair' : undefined}>
                          {pad.shape === 'rect' ? (
                            <rect
                              x={pad.xMm - pad.widthMm / 2}
                              y={pad.yMm - pad.heightMm / 2}
                              width={pad.widthMm}
                              height={pad.heightMm}
                              fill={pad.drillMm === 0 ? '#f87171' : '#facc15'}
                              rx={0.15}
                              stroke={manualRouteStartPad === pad.id ? '#22c55e' : 'transparent'}
                              strokeWidth={manualRouteStartPad === pad.id ? 0.55 : 0}
                            />
                          ) : (
                            <circle
                              cx={pad.xMm}
                              cy={pad.yMm}
                              r={Math.max(pad.widthMm, pad.heightMm) / 2}
                              fill={pad.drillMm === 0 ? '#f87171' : '#facc15'}
                              stroke={manualRouteStartPad === pad.id ? '#22c55e' : 'transparent'}
                              strokeWidth={manualRouteStartPad === pad.id ? 0.55 : 0}
                            />
                          )}
                          {pad.drillMm > 0 && (
                            <circle cx={pad.xMm} cy={pad.yMm} r={pad.drillMm / 2} fill="#050b14" />
                          )}
                        </g>
                      ))}
                      {showSilkscreen && (
                        <text
                          x={fp.xMm}
                          y={fp.yMm - fp.heightMm / 2 - 0.9}
                          textAnchor="middle"
                          fill="#fef9c3"
                          fontSize={2.1}
                          fontFamily="monospace"
                        >
                          {fp.designator}
                        </text>
                      )}
                    </g>
                  ))}

                  {/* Direct Board DRC & Connectivity Error Markers */}
                  {allViolations.map((v, idx) => {
                    if (typeof v.xMm !== 'number' || typeof v.yMm !== 'number') return null;
                    const isSelected = selectedViolationId === v.id;
                    const color = v.severity === 'error' ? '#fb7185' : '#fbbf24';
                    return (
                      <g
                        key={v.id}
                        data-testid={`pcb-board-marker-${v.id}`}
                        // Keep visual DRC markers from stealing clicks from footprints.
                        // Findings remain selectable from the DRC list beside the board.
                        pointerEvents="none"
                        onClick={() => setSelectedViolationId(v.id)}
                        className="cursor-pointer"
                      >
                        <circle
                          cx={v.xMm}
                          cy={v.yMm}
                          r={isSelected ? 3.2 : 2.2}
                          fill={color}
                          fillOpacity={0.25}
                          stroke={color}
                          strokeWidth={isSelected ? 0.6 : 0.4}
                        />
                        <line
                          x1={v.xMm - 1.6}
                          y1={v.yMm - 1.6}
                          x2={v.xMm + 1.6}
                          y2={v.yMm + 1.6}
                          stroke={color}
                          strokeWidth={0.45}
                        />
                        <line
                          x1={v.xMm + 1.6}
                          y1={v.yMm - 1.6}
                          x2={v.xMm - 1.6}
                          y2={v.yMm + 1.6}
                          stroke={color}
                          strokeWidth={0.45}
                        />
                        <text
                          x={v.xMm + 2.4}
                          y={v.yMm - 1.5}
                          fill={color}
                          fontSize={2.2}
                          fontFamily="monospace"
                          fontWeight="bold"
                        >
                          E{idx + 1}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Footer Status */}
      <div className="px-4 py-2 border-t border-[var(--fs-border)] bg-[var(--fs-surface-alt)] flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums shrink-0">
        <span>
          Board: {activeLayout.config.widthMm} × {activeLayout.config.heightMm} mm
          {pcbHoverCoord &&
            ` · Cursor (${pcbHoverCoord.xMm.toFixed(1)}, ${pcbHoverCoord.yMm.toFixed(1)}) mm`}
        </span>
        <span
          className={
            allViolations.some((v) => v.severity === 'error')
              ? 'text-rose-400 font-bold'
              : connectivityCheck.verifiedAgainstSchematic
                ? 'text-emerald-400 font-bold'
                : 'text-amber-300 font-bold'
          }
        >
          {allViolations.some((v) => v.severity === 'error')
            ? `${allViolations.filter((v) => v.severity === 'error').length} Errors · ${allViolations.filter((v) => v.severity === 'warning').length} Warnings`
            : connectivityCheck.verifiedAgainstSchematic
              ? 'Geometric DRC passed · schematic linked'
              : 'Geometric DRC Pass (Schematic Not Linked)'}
        </span>
      </div>

      {pendingDeleteRequest && (
        <div
          data-testid="pcb-delete-confirmation-backdrop"
          className="fixed inset-0 z-[130] flex items-center justify-center bg-black/70 p-4"
          onClick={(event) => {
            if (event.target === event.currentTarget) setPendingDeleteRequest(null);
          }}
        >
          <section
            data-testid="pcb-delete-confirmation-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="pcb-delete-confirmation-title"
            aria-describedby="pcb-delete-confirmation-description"
            onKeyDown={handleDeleteDialogKeyDown}
            className="w-full max-w-md rounded-xl border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] p-5 shadow-2xl"
          >
            <h2 id="pcb-delete-confirmation-title" className="text-base font-semibold text-[var(--fs-text-1)]">
              Remove selected parts?
            </h2>
            <p id="pcb-delete-confirmation-description" className="mt-2 text-sm leading-relaxed text-[var(--fs-text-2)]">
              This removes {pendingDeleteRequest.componentIds.length}{' '}
              {pendingDeleteRequest.componentIds.length === 1 ? 'part' : 'parts'} from the source schematic and PCB,
              along with {pendingDeleteRequest.connectedWireCount}{' '}
              {pendingDeleteRequest.connectedWireCount === 1 ? 'connected wire' : 'connected wires'}.
              You can restore the change with Undo.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                data-testid="pcb-cancel-delete-btn"
                autoFocus
                onClick={() => setPendingDeleteRequest(null)}
                className="rounded-md border border-[var(--fs-border-strong)] px-3 py-2 text-sm font-medium text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)]"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="pcb-confirm-delete-btn"
                onClick={confirmDeleteSelectedComponents}
                className="rounded-md border border-rose-700 bg-rose-700 px-3 py-2 text-sm font-semibold text-white hover:bg-rose-600"
              >
                Remove parts
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );

  if (embedded) return workbenchShell;

  return (
    <div
      data-testid="pcb-workbench-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      {workbenchShell}
    </div>
  );
};
