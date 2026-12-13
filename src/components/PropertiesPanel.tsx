import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  AudioWaveform,
  BookmarkPlus,
  Check,
  Copy,
  Cpu,
  Eye,
  EyeOff,
  FileBox,
  FileCode2,
  Mic,
  Palette,
  Plus,
  RotateCcw,
  RotateCw,
  Route,
  Tag,
  Trash2,
  Upload,
  Usb,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import {
  CircuitComponent,
  CircuitConnection,
  ComponentFaultMode,
  ComponentSimState,
  WireSegmentRef,
} from '../types/circuit';
import { TelemetryPoint } from './TelemetryGraph';
import { MediaInterface } from './MediaInterface';
import { Esp32CamInspectorFeed } from './Esp32CamSimulator';
import { WIRE_COLOR_PRESETS, normalizeHexColor } from '../utils/wireVisuals';
import { SounderPattern, soundFX } from '../utils/sound';
import { audioStreamBus, MicPermissionStatus } from '../engine/audioStreamBus';
import {
  getAvailableFaultsForComponent,
  getComponentFaultMode,
} from '../engine/faultSimulation';
import {
  addComponentTag,
  collectAllCustomTags,
  getComponentCustomNotes,
  parseComponentTags,
  removeComponentTag,
} from '../utils/componentTags';
import {
  buildPartSnapshotSpecSummary,
  normalizeSnapshotThumbnailSvg,
} from '../utils/partSnapshots';
import { generateComponentThumbnailSvg } from '../utils/partSnapshotThumbnail';
import { SymbolGraphic } from '../symbols/renderer';
import {
  CadKinematicLink,
  CadMaterialFinish,
  CadUnitSystem,
  ImportedCadModel,
} from '../core/cad/types';
import {
  AC_SOURCE_TYPES,
  CYLINDER_TYPES,
  DIRECTIONAL_VALVE_TYPES,
  DIODE_TYPES,
  DRAIN_TYPES,
  ELECTRICAL_TYPES,
  FLUID_COUNTER_TYPES,
  GAUGE_TYPES,
  INDUSTRIAL_SENSOR_TYPES,
  INTERACTIVE_SWITCH_TYPES,
  LIMIT_SWITCH_TYPES,
  MCU_TYPES,
  METER_TYPES,
  MOTOR_TYPES,
  PRESSURE_SOURCE_TYPES,
  SYMBOL_MAP,
  THREE_POS_VALVE_TYPES,
  TIME_DELAY_VALVE_TYPES,
  VOLTAGE_SOURCE_TYPES,
  isActuatable,
} from '../symbols/catalog';
import { getMcuBoardSpec } from '../engine/mcuEngine';
import { computeTransformerScaling } from '../engine/electricalSolver';
import {
  CYLINDER_MATERIAL_OPTIONS,
  resolveCylinderMaterialId,
} from './digitalTwin/materials';
import {
  CheckboxRow,
  CollapsibleSection,
  FieldRow,
  LiveRow,
  NumberRow,
} from './properties/PropertyControls';
import { PhysicsSection, hasPhysicsFields } from './properties/PhysicsSection';
import {
  PlcTagsSection,
  getPlcTagsSummaryBadge,
  hasPlcTagsFields,
} from './properties/PlcTagsSection';
import { ComponentComparisonPanel } from './properties/ComponentComparisonPanel';
import {
  computeBodeResponseCurve,
  isGraphCapableComponent,
  synthesizeOscillatorWaveform,
} from './VirtualInstrumentModal';

export type PropertySectionId =
  | 'telemetry'
  | 'basic'
  | 'physics'
  | 'plc_tags'
  | 'diagnostics'
  | 'compare'
  | 'cad_info'
  | 'cad_transform'
  | 'cad_kinematics'
  | 'cad_tree';

export const DEFAULT_PROPERTY_SECTION_STATE: Record<PropertySectionId, boolean> = {
  telemetry: true,
  basic: true,
  physics: false,
  plc_tags: false,
  diagnostics: false,
  compare: false,
  cad_info: true,
  cad_transform: true,
  cad_kinematics: false,
  cad_tree: false,
};

interface PropertiesPanelProps {
  component: CircuitComponent | null;
  connection: CircuitConnection | null;
  selectedCompIds?: string[];
  selectedConnIds?: string[];
  selectedWireSegments?: WireSegmentRef[];
  selectedCadModel?: ImportedCadModel | null;
  allComponents?: CircuitComponent[];
  allConnections?: CircuitConnection[];
  simState?: ComponentSimState;
  telemetrySeries?: TelemetryPoint[];
  simRunning: boolean;
  defaultExpandedSections?: Partial<Record<PropertySectionId, boolean>>;
  onUpdateField: (compId: string, field: 'name' | 'x' | 'y' | 'rotation', value: string | number) => void;
  onUpdateProperty: (compId: string, key: string, value: number | string | boolean) => void;
  onUpdateProperties: (compId: string, patch: Record<string, number | string | boolean>) => void;
  onChangeComponentType?: (compId: string, nextType: string) => void;
  onToggleActuation: (compId: string) => void;
  onMasterResetLights?: () => void;
  onOpenPlcEditor?: (compId: string) => void;
  onOpenMcuIde?: (compId: string) => void;
  onOpenHardwareLab?: (compId: string) => void;
  onOpenPowerAnalysis?: () => void;
  onOpenInstrumentGraph?: (compId: string, target: 'scope' | 'fft' | 'graph' | 'panel') => void;
  onRotate: () => void;
  onDuplicate?: () => void;
  onDelete: () => void;
  onUpdateCadModel?: (cadId: string, updater: (m: ImportedCadModel) => ImportedCadModel) => void;
  onDeleteCadModel?: (cadId: string) => void;
  onUpdateConnectionColor?: (connId: string, color: string | undefined, coalesce?: boolean) => void;
  onUpdateConnectionsColor?: (connIds: string[], color: string | undefined, coalesce?: boolean) => void;
  onUpdateConnectionZIndex?: (
    connId: string,
    target: number | 'front' | 'back' | 'forward' | 'backward' | undefined
  ) => void;
   onSavePartSnapshot?: (
    component: CircuitComponent,
    snapshotName: string,
    notes?: string
  ) => void;
  onAutoRouteConnection?: (connId: string) => void;
  onAutoRouteWires?: (connIds: string[]) => void;
}

/**
 * Non-destructive Properties Panel:
 * Never tears down inputs during simulation ticks, keeping focus stable while
 * updating live pressure/position/RPM readouts in tabular monospace figures.
 * Also acts as the 3D CAD Asset Inspector when an imported CAD file is selected.
 */
export const PropertiesPanel: React.FC<PropertiesPanelProps> = ({
  component,
  connection,
  selectedCompIds = [],
  selectedConnIds = [],
  selectedWireSegments = [],
  selectedCadModel,
  allComponents = [],
  allConnections: _allConnections = [],
  simState,
  telemetrySeries = [],
  simRunning,
  defaultExpandedSections,
  onUpdateField,
  onUpdateProperty,
  onUpdateProperties,
  onChangeComponentType,
  onToggleActuation,
  onMasterResetLights,
  onOpenPlcEditor,
  onOpenMcuIde,
  onOpenHardwareLab,
  onOpenPowerAnalysis,
  onOpenInstrumentGraph,
  onRotate,
  onDuplicate,
  onDelete,
  onUpdateCadModel,
  onDeleteCadModel,
  onUpdateConnectionColor,
  onUpdateConnectionsColor,
  onUpdateConnectionZIndex,
  onSavePartSnapshot,
  onAutoRouteConnection,
  onAutoRouteWires,
}) => {
  const [expandedSections, setExpandedSections] = useState<Record<PropertySectionId, boolean>>(() => ({
    ...DEFAULT_PROPERTY_SECTION_STATE,
    ...defaultExpandedSections,
  }));
  const [snapshotFormOpen, setSnapshotFormOpen] = useState(false);
  const [snapshotName, setSnapshotName] = useState('');
  const [snapshotNotes, setSnapshotNotes] = useState('');
  const [snapshotSavedLabel, setSnapshotSavedLabel] = useState<string | null>(null);
  const [quickTagInput, setQuickTagInput] = useState('');
  const [compareSwapped, setCompareSwapped] = useState(false);
  const [compareTargetId, setCompareTargetId] = useState<string>('');
  const [micPermState, setMicPermState] = useState<{
    status: MicPermissionStatus;
    error: string | null;
  }>(() => audioStreamBus.getMicPermissionStatus());

  useEffect(() => {
    return audioStreamBus.onPermissionChange((status, error) => {
      setMicPermState({ status, error });
    });
  }, []);

  const selectedCompsKey = selectedCompIds.join(',');
  useEffect(() => {
    setSnapshotFormOpen(false);
    setSnapshotSavedLabel(null);
    setSnapshotName('');
    setSnapshotNotes('');
    setQuickTagInput('');
    setCompareTargetId('');
    setCompareSwapped(false);
  }, [component?.id, selectedCompsKey]);

  useEffect(() => {
    if (!snapshotSavedLabel) return;
    const timer = window.setTimeout(() => setSnapshotSavedLabel(null), 2600);
    return () => window.clearTimeout(timer);
  }, [snapshotSavedLabel]);

  const toggleSection = (sectionId: PropertySectionId) => {
    setExpandedSections((prev) => ({
      ...prev,
      [sectionId]: !prev[sectionId],
    }));
  };

  const bulkCount = selectedCompIds.length + selectedConnIds.length;
  if (bulkCount > 1) {
    const selectedCompsList = allComponents.filter((c) => selectedCompIds.includes(c.id));
    const summaryParts: string[] = [];
    if (selectedCompIds.length > 0) {
      summaryParts.push(
        `${selectedCompIds.length} ${selectedCompIds.length === 1 ? 'component' : 'components'}`
      );
    }
    if (selectedConnIds.length > 0) {
      summaryParts.push(
        selectedWireSegments.length > 0
          ? `${selectedConnIds.length} ${selectedConnIds.length === 1 ? 'wire' : 'wires'} (${selectedWireSegments.length} segments)`
          : `${selectedConnIds.length} ${selectedConnIds.length === 1 ? 'wire' : 'wires'}`
      );
    }

    return (
      <div className="w-full flex-1 min-h-0 bg-[var(--fs-surface)] flex flex-col overflow-y-auto">
        <div className="p-3.5 border-b border-[var(--fs-border)]">
          <h2 className="text-sm font-semibold text-[var(--fs-text-1)]">Bulk Selection</h2>
          <div className="text-[11px] font-mono tabular-nums text-[var(--fs-text-3)] mt-0.5">
            {summaryParts.join(' · ')}
          </div>
        </div>

        <div className="p-3.5 border-b border-[var(--fs-border)] space-y-2">
          <div className="text-xs font-semibold text-[var(--fs-text-2)]">Bulk Operations</div>
          {selectedCompIds.length > 0 && (
            <button
              type="button"
              onClick={onRotate}
              className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium rounded-md bg-[var(--fs-elevated)] border border-[var(--fs-border-strong)] text-[var(--fs-text-1)] hover:border-[var(--fs-accent)] transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <RotateCw className="w-3.5 h-3.5 text-[var(--fs-accent-text)]" />
                <span>Rotate 90° CW ({selectedCompIds.length})</span>
              </span>
              <kbd className="font-mono text-[10px] text-[var(--fs-text-4)]">R</kbd>
            </button>
          )}
          {selectedCompIds.length > 0 && onDuplicate && (
            <button
              type="button"
              onClick={onDuplicate}
              className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium rounded-md bg-[var(--fs-elevated)] border border-[var(--fs-border-strong)] text-[var(--fs-text-1)] hover:border-[var(--fs-accent)] transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Copy className="w-3.5 h-3.5 text-[var(--fs-text-3)]" />
                <span>Duplicate Subcircuit</span>
              </span>
              <kbd className="font-mono text-[10px] text-[var(--fs-text-4)]">Ctrl+D</kbd>
            </button>
          )}
          <button
            type="button"
            onClick={onDelete}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium rounded-md bg-rose-500/15 text-[var(--fs-err-text)] border border-rose-500/35 hover:bg-rose-500/25 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete Selected ({bulkCount})</span>
            </span>
            <kbd className="font-mono text-[10px] opacity-75">Del</kbd>
          </button>
        </div>

        {selectedConnIds.length > 0 && onUpdateConnectionsColor && (
          <div className="p-3.5 border-b border-[var(--fs-border)]">
            <WireColorControl
              label={`Wire Color (${selectedConnIds.length} selected)`}
              color={connection?.color}
              simRunning={simRunning}
              onChangeColor={(nextColor, coalesce) =>
                onUpdateConnectionsColor(selectedConnIds, nextColor, coalesce)
              }
            />
          </div>
        )}

        {selectedConnIds.length > 0 && onAutoRouteWires && (
          <div className="p-3.5 border-b border-[var(--fs-border)]">
            <button
              type="button"
              onClick={() => onAutoRouteWires(selectedConnIds)}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-md bg-[var(--fs-elevated)] border border-[var(--fs-border-strong)] text-[var(--fs-text-1)] hover:border-[var(--fs-accent)] transition-colors cursor-pointer"
            >
              <Route className="w-3.5 h-3.5 text-[var(--fs-accent-text)]" />
              <span>Auto-Route Selected Wires ({selectedConnIds.length})</span>
            </button>
          </div>
        )}

        {selectedCompsList.length === 2 && selectedConnIds.length === 0 && (() => {
          const compA = compareSwapped ? selectedCompsList[1] : selectedCompsList[0];
          const compB = compareSwapped ? selectedCompsList[0] : selectedCompsList[1];
          return (
            <div className="p-3.5 border-b border-[var(--fs-border)] space-y-2">
              <div className="text-xs font-semibold text-[var(--fs-text-2)]">
                Side-by-Side Comparison
              </div>
              <ComponentComparisonPanel
                compA={compA}
                compB={compB}
                onSwap={() => setCompareSwapped((s) => !s)}
                onUpdateProperty={onUpdateProperty}
                onUpdateProperties={onUpdateProperties}
              />
            </div>
          );
        })()}

        {selectedCompsList.length > 0 && (
          <div className="p-3.5 space-y-1.5">
            <div className="text-xs font-semibold text-[var(--fs-text-2)]">
              Selected Components ({selectedCompsList.length})
            </div>
            <div className="divide-y divide-[var(--fs-border)] border-t border-b border-[var(--fs-border)]">
              {selectedCompsList.slice(0, 12).map((c) => (
                <div key={c.id} className="py-1.5 flex items-center justify-between gap-2 text-xs">
                  <span className="text-[var(--fs-text-1)] truncate">{c.name}</span>
                  <span className="font-mono tabular-nums text-[10px] text-[var(--fs-text-4)] shrink-0">
                    {c.rotation || 0}°
                  </span>
                </div>
              ))}
              {selectedCompsList.length > 12 && (
                <div className="py-1.5 text-[11px] text-[var(--fs-text-3)]">
                  +{selectedCompsList.length - 12} more components
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (!component && !connection && selectedCadModel && onUpdateCadModel) {
    const bbox = selectedCadModel.metadata.boundingBox;
    const t = selectedCadModel.transform;
    return (
      <div className="w-full flex-1 min-h-0 bg-[var(--fs-surface)] flex flex-col overflow-y-auto">
        <div className="p-3.5 border-b border-[var(--fs-border)]">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <FileBox className="w-3.5 h-3.5 text-[var(--fs-ok-text)] shrink-0" />
                <h2 className="text-sm font-semibold text-[var(--fs-text-1)] truncate">
                  {selectedCadModel.name}
                </h2>
              </div>
              <div className="text-[11px] text-[var(--fs-text-3)] mt-0.5 truncate">
                {selectedCadModel.metadata.software} · .{selectedCadModel.format.toUpperCase()}
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                title={selectedCadModel.visible ? 'Hide in 3D' : 'Show in 3D'}
                onClick={() =>
                  onUpdateCadModel(selectedCadModel.id, (m) => ({ ...m, visible: !m.visible }))
                }
                className="p-1.5 rounded bg-[var(--fs-elevated)] text-[var(--fs-text-2)] hover:bg-[var(--fs-elevated-hover)] hover:text-[var(--fs-text-1)] cursor-pointer"
              >
                {selectedCadModel.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              </button>
              {onDeleteCadModel && (
                <button
                  type="button"
                  title="Remove CAD asset from project"
                  onClick={() => onDeleteCadModel(selectedCadModel.id)}
                  className="p-1.5 rounded bg-[var(--fs-elevated)] text-[var(--fs-err-text)] hover:bg-rose-500/20 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {selectedCadModel.metadata.previewDataUrl && (
            <img
              src={selectedCadModel.metadata.previewDataUrl}
              alt={`${selectedCadModel.name} CAD thumbnail`}
              referrerPolicy="no-referrer"
              className="mt-2.5 w-full h-24 object-contain rounded bg-[var(--fs-bg)] border border-[var(--fs-border)]"
            />
          )}
        </div>

        {/* CAD Geometry Metrics */}
        <CollapsibleSection
          title="CAD Geometry Info"
          open={expandedSections.cad_info}
          onToggle={() => toggleSection('cad_info')}
          testId="prop-section-cad-info"
          surfaceAlt
        >
          <div className="space-y-1.5 text-xs">
            <LiveRow label="Triangles" value={selectedCadModel.metadata.triangleCount.toLocaleString()} />
            <LiveRow label="B-Rep Edges" value={selectedCadModel.metadata.edgeCount.toLocaleString()} />
            <LiveRow
              label="Bounds (mm)"
              value={`${bbox.size[0].toFixed(0)}×${bbox.size[1].toFixed(0)}×${bbox.size[2].toFixed(0)}`}
            />
            {selectedCadModel.metadata.version && (
              <LiveRow label="Version" value={selectedCadModel.metadata.version} />
            )}
          </div>
        </CollapsibleSection>

        {/* 3D Bench Transform */}
        <CollapsibleSection
          title="3D Workbench Transform"
          open={expandedSections.cad_transform}
          onToggle={() => toggleSection('cad_transform')}
          testId="prop-section-cad-transform"
        >
          <div className="space-y-2.5">
            <div className="grid grid-cols-3 gap-1.5">
              {(['x', 'y', 'z'] as const).map((axis) => (
                <NumberRow
                  key={axis}
                  label={axis.toUpperCase()}
                  value={Number(t[axis].toFixed(2))}
                  min={-100}
                  max={100}
                  step={0.25}
                  compact
                  onChange={(v) =>
                    onUpdateCadModel(selectedCadModel.id, (m) => ({
                      ...m,
                      transform: { ...m.transform, [axis]: v },
                    }))
                  }
                />
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <NumberRow
                label="Rotation Y (°)"
                value={Math.round(t.ry)}
                min={-360}
                max={360}
                step={15}
                onChange={(v) =>
                  onUpdateCadModel(selectedCadModel.id, (m) => ({
                    ...m,
                    transform: { ...m.transform, ry: v },
                  }))
                }
              />
              <NumberRow
                label="Scale"
                value={Number(t.scale.toFixed(2))}
                min={0.1}
                max={10}
                step={0.1}
                onChange={(v) =>
                  onUpdateCadModel(selectedCadModel.id, (m) => ({
                    ...m,
                    transform: { ...m.transform, scale: Math.max(0.1, v) },
                  }))
                }
              />
            </div>
            <FieldRow label="Unit Conversion">
              <select
                value={selectedCadModel.unitSystem}
                onChange={(e) =>
                  onUpdateCadModel(selectedCadModel.id, (m) => ({
                    ...m,
                    unitSystem: e.target.value as CadUnitSystem,
                  }))
                }
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
              >
                <option value="auto">Auto-Fit Bench</option>
                <option value="mm">Millimeters (mm)</option>
                <option value="cm">Centimeters (cm)</option>
                <option value="in">Inches (in)</option>
                <option value="m">Meters (m)</option>
              </select>
            </FieldRow>
            <FieldRow label="Material Finish">
              <select
                value={selectedCadModel.materialFinish}
                onChange={(e) =>
                  onUpdateCadModel(selectedCadModel.id, (m) => ({
                    ...m,
                    materialFinish: e.target.value as CadMaterialFinish,
                  }))
                }
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
              >
                <option value="machined_steel">Machined Steel</option>
                <option value="anodized_aluminum">Anodized Aluminum</option>
                <option value="cast_iron">Cast Iron</option>
                <option value="hydraulic_blue">Hydraulic Blue</option>
                <option value="brass">Machined Brass</option>
                <option value="cad_original">Original CAD Colors</option>
              </select>
            </FieldRow>
            <CheckboxRow
              label="CAD Edge Wireframe Overlay"
              checked={selectedCadModel.wireframeOverlay}
              onChange={(v) =>
                onUpdateCadModel(selectedCadModel.id, (m) => ({ ...m, wireframeOverlay: v }))
              }
            />
          </div>
        </CollapsibleSection>

        {/* Simulation Kinematic Coupling */}
        <CollapsibleSection
          title="Physics Kinematic Link"
          open={expandedSections.cad_kinematics}
          onToggle={() => toggleSection('cad_kinematics')}
          testId="prop-section-cad-kinematics"
        >
          <div className="space-y-2.5">
            <FieldRow label="Motion Coupling">
              <select
                value={selectedCadModel.kinematicLink}
                onChange={(e) =>
                  onUpdateCadModel(selectedCadModel.id, (m) => ({
                    ...m,
                    kinematicLink: e.target.value as CadKinematicLink,
                  }))
                }
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
              >
                <option value="static">Static Fixture</option>
                <option value="cylinder_rod">Translate w/ Cylinder Rod</option>
                <option value="motor_rotor">Spin w/ Pump / Motor</option>
                <option value="valve_spool">Shift w/ Valve Spool</option>
              </select>
            </FieldRow>
            <FieldRow label="Driven By Circuit Part">
              <select
                value={selectedCadModel.linkedComponentId ?? ''}
                disabled={selectedCadModel.kinematicLink === 'static'}
                onChange={(e) =>
                  onUpdateCadModel(selectedCadModel.id, (m) => ({
                    ...m,
                    linkedComponentId: e.target.value || null,
                  }))
                }
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] disabled:opacity-50 focus:outline-none focus:border-[var(--fs-accent)]"
              >
                <option value="">None</option>
                {allComponents.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </FieldRow>
          </div>
        </CollapsibleSection>

        {/* Feature / Assembly Tree */}
        <CollapsibleSection
          title="Assembly Tree"
          badge={`${selectedCadModel.assemblyTree.length}`}
          open={expandedSections.cad_tree}
          onToggle={() => toggleSection('cad_tree')}
          testId="prop-section-cad-tree"
        >
          <div className="space-y-2">
            <div className="space-y-1 text-[11px] font-mono text-[var(--fs-text-2)]">
              {selectedCadModel.assemblyTree.slice(0, 14).map((node) => (
                <div key={node.id} className="flex items-center justify-between gap-2 truncate">
                  <span className="truncate">{node.name}</span>
                  <span className="text-[10px] text-[var(--fs-text-4)] shrink-0">{node.type}</span>
                </div>
              ))}
            </div>
            {selectedCadModel.metadata.notes.length > 0 && (
              <div className="pt-2 border-t border-[var(--fs-border)] text-[11px] text-[var(--fs-text-3)] space-y-1 leading-relaxed">
                {selectedCadModel.metadata.notes.map((n, i) => (
                  <p key={i}>{n}</p>
                ))}
              </div>
            )}
          </div>
        </CollapsibleSection>
      </div>
    );
  }

  if (!component && connection) {
    return (
      <div className="w-full flex-1 min-h-0 bg-[var(--fs-surface)] flex flex-col overflow-y-auto">
        <div className="p-3.5 border-b border-[var(--fs-border)]">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[var(--fs-text-1)]">Wire Connection</h2>
              <p className="text-xs text-[var(--fs-text-3)] mt-0.5 font-mono">
                Port {connection.from_port} → Port {connection.to_port}
              </p>
            </div>
            <span
              className="w-4 h-4 rounded-full border border-[var(--fs-border-strong)] shrink-0 mt-0.5"
              style={{ backgroundColor: connection.color ?? '#334155' }}
              title={connection.color ? `Custom color: ${connection.color.toUpperCase()}` : 'Automatic domain color'}
            />
          </div>
          {connection.waypoints && connection.waypoints.length > 0 && (
            <div className="mt-2 text-[11px] font-mono text-[var(--fs-text-3)]">
              Manual bend points: {connection.waypoints.length}
            </div>
          )}
        </div>

        <div className="p-3.5 border-b border-[var(--fs-border)]">
          <WireColorControl
            color={connection.color}
            simRunning={simRunning}
            onChangeColor={(nextColor, coalesce) =>
              onUpdateConnectionColor?.(connection.id, nextColor, coalesce)
            }
          />
        </div>

        {onAutoRouteConnection && (
          <div className="p-3.5 border-b border-[var(--fs-border)]">
            <button
              type="button"
              onClick={() => onAutoRouteConnection(connection.id)}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-md bg-[var(--fs-elevated)] border border-[var(--fs-border-strong)] text-[var(--fs-text-1)] hover:border-[var(--fs-accent)] transition-colors cursor-pointer"
            >
              <Route className="w-3.5 h-3.5 text-[var(--fs-accent-text)]" />
              <span>Auto-Route Manhattan (Avoid Obstacles)</span>
            </button>
          </div>
        )}

        {onUpdateConnectionZIndex && (
          <div className="p-3.5 border-b border-[var(--fs-border)] space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fs-text-3)]">
                Wire Layer Order (Z-Index)
              </span>
              <span className="text-xs font-mono tabular-nums text-[var(--fs-text-2)]">
                z = {connection.zIndex ?? 0}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1">
              <button
                type="button"
                data-testid="inspector-wire-z-front"
                onClick={() => onUpdateConnectionZIndex(connection.id, 'front')}
                className="px-2 py-1 rounded text-[11px] font-medium bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] border border-[var(--fs-border-strong)] text-[var(--fs-text-1)] cursor-pointer"
              >
                Front
              </button>
              <button
                type="button"
                data-testid="inspector-wire-z-forward"
                onClick={() => onUpdateConnectionZIndex(connection.id, 'forward')}
                className="px-2 py-1 rounded text-[11px] font-medium bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] border border-[var(--fs-border-strong)] text-[var(--fs-text-1)] cursor-pointer"
              >
                +1 Up
              </button>
              <button
                type="button"
                data-testid="inspector-wire-z-backward"
                onClick={() => onUpdateConnectionZIndex(connection.id, 'backward')}
                className="px-2 py-1 rounded text-[11px] font-medium bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] border border-[var(--fs-border-strong)] text-[var(--fs-text-1)] cursor-pointer"
              >
                -1 Down
              </button>
              <button
                type="button"
                data-testid="inspector-wire-z-back"
                onClick={() => onUpdateConnectionZIndex(connection.id, 'back')}
                className="px-2 py-1 rounded text-[11px] font-medium bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] border border-[var(--fs-border-strong)] text-[var(--fs-text-1)] cursor-pointer"
              >
                Back
              </button>
            </div>
          </div>
        )}

        <div className="p-3.5">
          <button
            type="button"
            onClick={onDelete}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-md bg-rose-500/15 text-[var(--fs-err-text)] border border-rose-500/35 hover:bg-rose-500/25 transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Delete Wire
          </button>
        </div>
      </div>
    );
  }

  if (!component) {
    return (
      <div className="w-full flex-1 min-h-0 bg-[var(--fs-surface)] flex flex-col p-4 overflow-y-auto">
        <h2 className="text-sm font-semibold text-[var(--fs-text-1)] mb-1.5">Inspector</h2>
        {simRunning ? (
          <div className="text-xs text-[var(--fs-text-3)]">Simulation running</div>
        ) : (
          <>
            <p className="text-xs text-[var(--fs-text-3)] leading-relaxed mb-4">
              Click any component or wire on the canvas to view live readings, adjust settings, or operate valves and switches.
            </p>
            <div className="border-t border-[var(--fs-border)] pt-3.5 space-y-3 text-xs">
              <div className="font-semibold text-[var(--fs-text-2)]">Quick Start Guide</div>
              <div className="space-y-2.5 text-[var(--fs-text-3)] leading-relaxed">
                <div>
                  <div className="font-medium text-[var(--fs-text-1)]">1. Add Components</div>
                  <div>Search the <span className="text-[var(--fs-text-2)]">Symbols</span> panel on the left and drag any part onto the grid.</div>
                </div>
                <div>
                  <div className="font-medium text-[var(--fs-text-1)]">2. Connect Ports</div>
                  <div>Select <span className="font-mono text-[var(--fs-text-1)]">Wire (W)</span>, then click two port dots to draw a pipe or wire.</div>
                </div>
                <div>
                  <div className="font-medium text-[var(--fs-text-1)]">3. Run &amp; Interact</div>
                  <div>Click <span className="font-mono text-[var(--fs-text-1)]">Start (F5)</span> to run live physics, and click valves or switches to toggle them.</div>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    );
  }

  const def = SYMBOL_MAP[component.type];
  const props = component.properties;
  const actuatable = isActuatable(component.type);
  const is3Pos = THREE_POS_VALVE_TYPES.has(component.type);
  const hasPhysics = hasPhysicsFields(component.type);
  const hasPlcTags = hasPlcTagsFields(component.type);
  const plcSummaryBadge = hasPlcTags ? getPlcTagsSummaryBadge(component) : undefined;
  const faultOptions = getAvailableFaultsForComponent(component.type);
  const hasDiagnostics = faultOptions.length > 0;
  const activeFault: ComponentFaultMode = hasDiagnostics
    ? getComponentFaultMode(component)
    : 'none';
  const activeFaultMeta = hasDiagnostics
    ? (faultOptions.find((o) => o.id === activeFault) ?? faultOptions[0])
    : null;

  return (
    <div className="w-full flex-1 min-h-0 bg-[var(--fs-surface)] flex flex-col overflow-y-auto">
      {/* Header */}
      <div className="p-3.5 border-b border-[var(--fs-border)]">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-[var(--fs-text-1)] truncate">
              {def?.name ?? component.type}
            </h2>
            {!simRunning && (
              <div className="text-[11px] text-[var(--fs-text-4)] mt-0.5 capitalize">
                {def?.domain ?? 'fluid'} · {def?.category ?? 'component'}
              </div>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {onSavePartSnapshot && (
              <button
                type="button"
                data-testid="save-part-snapshot-btn"
                aria-expanded={snapshotFormOpen}
                onClick={() => {
                  if (!snapshotFormOpen) {
                    const defaultLabel = `${component.name?.trim() || def?.shortName || component.type} Template`;
                    setSnapshotName(defaultLabel);
                    setSnapshotNotes('');
                    setSnapshotFormOpen(true);
                  } else {
                    setSnapshotFormOpen(false);
                  }
                }}
                title="Save Part Snapshot to Library"
                className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border transition-colors cursor-pointer ${
                  snapshotFormOpen
                    ? 'bg-[var(--fs-accent)] border-[var(--fs-accent)] text-white'
                    : 'bg-[var(--fs-elevated)] border-[var(--fs-border-strong)] text-[var(--fs-text-1)] hover:border-[var(--fs-accent)] hover:text-[var(--fs-accent-text)]'
                }`}
              >
                <BookmarkPlus className="w-3.5 h-3.5 shrink-0" />
                <span>Snapshot</span>
              </button>
            )}
            <button
              type="button"
              onClick={onRotate}
              title="Rotate 90° (R)"
              className="p-1.5 rounded bg-[var(--fs-elevated)] text-[var(--fs-text-2)] hover:bg-[var(--fs-elevated-hover)] hover:text-[var(--fs-text-1)] transition-colors cursor-pointer"
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onDelete}
              title="Delete (Del)"
              className="p-1.5 rounded bg-[var(--fs-elevated)] text-[var(--fs-err-text)] hover:bg-rose-500/20 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {onSavePartSnapshot && snapshotFormOpen && (
          <form
            data-testid="part-snapshot-form"
            onSubmit={(e) => {
              e.preventDefault();
              const resolved =
                snapshotName.trim() ||
                `${component.name?.trim() || def?.shortName || component.type} Template`;
              onSavePartSnapshot(component, resolved, snapshotNotes.trim() || undefined);
              setSnapshotFormOpen(false);
              setSnapshotSavedLabel(resolved);
            }}
            className="mt-2.5 p-2.5 rounded-md border border-[var(--fs-accent-border)] bg-[var(--fs-surface-alt)] space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-[var(--fs-accent-text)]">
                Save Part Snapshot
              </span>
              <button
                type="button"
                data-testid="cancel-part-snapshot-btn"
                onClick={() => setSnapshotFormOpen(false)}
                aria-label="Cancel save snapshot"
                className="p-0.5 rounded text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="block space-y-0.5">
                <span className="text-[10.5px] text-[var(--fs-text-3)]">Template Name</span>
                <input
                  type="text"
                  data-testid="part-snapshot-name-input"
                  value={snapshotName}
                  onChange={(e) => setSnapshotName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.stopPropagation();
                      setSnapshotFormOpen(false);
                    }
                  }}
                  placeholder={`${def?.shortName ?? component.type} Template`}
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                  autoFocus
                />
              </label>

              <label className="block space-y-0.5">
                <span className="text-[10.5px] text-[var(--fs-text-3)]">Notes / Spec Tag (optional)</span>
                <input
                  type="text"
                  data-testid="part-snapshot-notes-input"
                  value={snapshotNotes}
                  onChange={(e) => setSnapshotNotes(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.stopPropagation();
                      setSnapshotFormOpen(false);
                    }
                  }}
                  placeholder="e.g. Pull-up R, 50mm cylinder preset..."
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                />
              </label>
            </div>

            <div className="text-[10.5px] font-mono text-[var(--fs-text-3)] truncate">
              Captures: {buildPartSnapshotSpecSummary(component.type, component.properties)}
            </div>

            <div className="flex items-center justify-end gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={() => setSnapshotFormOpen(false)}
                className="px-2.5 py-1 rounded text-[11px] font-medium bg-[var(--fs-elevated)] border border-[var(--fs-border-strong)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                data-testid="confirm-part-snapshot-btn"
                className="flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold bg-[var(--fs-accent)] text-white hover:opacity-95 cursor-pointer"
              >
                <Check className="w-3 h-3" />
                <span>Save to Library</span>
              </button>
            </div>
          </form>
        )}

        {snapshotSavedLabel && !snapshotFormOpen && (
          <div
            data-testid="part-snapshot-saved-banner"
            className="mt-2 px-2.5 py-1.5 rounded border border-emerald-500/40 bg-emerald-500/10 text-[11px] text-emerald-400 flex items-center gap-1.5"
          >
            <Check className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Saved &ldquo;{snapshotSavedLabel}&rdquo; to Library</span>
          </div>
        )}

        {/* Direct Actuation Control for Valves & Switches */}
        {actuatable && (
          <div className="mt-3">
            {is3Pos ? (
              <div className="grid grid-cols-3 gap-1 p-0.5 bg-[var(--fs-input)] rounded-md border border-[var(--fs-border)]">
                {[
                  { val: 1, label: 'Extend' },
                  { val: 0, label: 'Center' },
                  { val: -1, label: 'Retract' },
                ].map((opt) => {
                  const cur = Number(props.valve_pos ?? 0);
                  const active = cur === opt.val;
                  return (
                    <button
                      key={opt.val}
                      type="button"
                      onClick={() => {
                        onUpdateProperties(component.id, {
                          valve_pos: opt.val,
                          actuated: opt.val !== 0,
                        });
                      }}
                      className={`py-1.5 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                        active ? 'bg-amber-600 text-white' : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => onToggleActuation(component.id)}
                className={`w-full flex items-center justify-center gap-2 py-2 px-3 rounded-md text-xs font-semibold border transition-colors cursor-pointer ${
                  props.actuated
                    ? component.type === 'estop_nc'
                      ? 'bg-rose-500/20 border-rose-500 text-[var(--fs-err-text)]'
                      : 'bg-amber-500/20 border-amber-500 text-[var(--fs-warn-text)]'
                    : 'bg-[var(--fs-elevated)] border-[var(--fs-border-strong)] text-[var(--fs-text-1)] hover:border-[var(--fs-accent)]'
                }`}
              >
                <Zap className="w-3.5 h-3.5" />
                {component.type === 'circuit_breaker'
                  ? simState?.tripped || props.actuated === false
                    ? 'Tripped / Open — Click to Reset MCB'
                    : 'Closed (Armed) — Click to Open'
                  : component.type === 'ssr_module'
                    ? props.actuated
                      ? 'Gate Test Forced ON — Click for DC Control'
                      : 'Auto (DC Signal Control) — Click to Test Gate'
                    : component.type === 'lighting_controller'
                      ? props.actuated
                        ? 'Lighting ON — Click to Turn OFF'
                        : 'Lighting OFF — Click to Turn ON'
                    : component.type === 'ac_source' ||
                        component.type === 'three_phase_source' ||
                        component.type === 'current_source' ||
                        component.type === 'clock_generator' ||
                        component.type === 'function_generator' ||
                        component.type === 'word_generator' ||
                        component.type === 'crystal_osc'
                      ? props.running !== false
                        ? component.type === 'clock_generator' || component.type === 'crystal_osc'
                          ? 'Clock Running — Click to Pause'
                          : 'Output Enabled — Click to Disable'
                        : component.type === 'clock_generator' || component.type === 'crystal_osc'
                          ? 'Clock Paused — Click to Start'
                          : 'Output Off — Click to Enable'
                    : component.type === 'dpdt_switch'
                      ? props.actuated
                        ? 'Position B (NO1/NO2) — Click to Toggle'
                        : 'Position A (NC1/NC2) — Click to Toggle'
                    : component.type === 'logic_state'
                      ? props.actuated
                        ? 'Logic 1 (HIGH) — Click to Toggle 0'
                        : 'Logic 0 (LOW) — Click to Toggle 1'
                    : component.type === 'estop_nc'
                      ? props.actuated
                        ? 'Pressed (Open) — Click to Reset'
                        : 'Armed (NC) — Click to Press E-Stop'
                      : component.type === 'switch_push_nc'
                        ? props.actuated
                          ? 'Open — Click to Release'
                          : 'Closed (NC) — Click to Open'
                        : INDUSTRIAL_SENSOR_TYPES.has(component.type)
                          ? props.actuated
                            ? 'Target Present — Click to Clear'
                            : 'No Target — Click to Simulate Target'
                          : component.type === 'switch_toggle' || component.type === 'switch_push'
                            ? props.actuated
                              ? 'Closed — Click to Open'
                              : 'Open — Click to Close'
                            : props.actuated
                              ? 'Actuated — Click to Release'
                              : 'Neutral — Click to Actuate'}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Live Simulation Telemetry */}
      {simState && (
        <CollapsibleSection
          title="Live Telemetry"
          badge={simRunning ? 'Active' : 'Paused'}
          badgeTone="accent"
          open={expandedSections.telemetry}
          onToggle={() => toggleSection('telemetry')}
          testId="prop-section-telemetry"
          surfaceAlt
        >
          <div className="space-y-1.5 text-xs">
            {CYLINDER_TYPES.has(component.type) && (
              <>
                <LiveRow label="Extension" value={`${Math.round((simState.position ?? 0) * 100)}%`} />
                <LiveRow label="Velocity" value={`${(simState.velocity ?? 0).toFixed(2)} m/s`} />
                <LiveRow label="Net Force" value={`${Math.round(simState.forceNetN ?? 0)} N`} />
                <LiveRow label="Port A Pressure" value={`${(simState.pressureA ?? 0).toFixed(1)} bar`} />
                {component.type !== 'cylinder_single' &&
                  component.type !== 'plunger_cylinder' &&
                  component.type !== 'pneu_cylinder_single' && (
                    <LiveRow label="Port B Pressure" value={`${(simState.pressureB ?? 0).toFixed(1)} bar`} />
                  )}
                {simState.cavitation && (
                  <div className="text-[11px] font-mono font-semibold text-rose-400 bg-rose-500/15 border border-rose-500/40 rounded px-2 py-1">
                    CHAMBER CAVITATION
                  </div>
                )}
              </>
            )}
            {DIRECTIONAL_VALVE_TYPES.has(component.type) && (
              <>
                <LiveRow
                  label="Spool State"
                  value={
                    simState.valvePos === 1
                      ? 'Actuated (P→A)'
                      : simState.valvePos === -1
                        ? 'Reverse (P→B)'
                        : 'Neutral'
                  }
                />
                {simState.valveTimerPreset !== undefined && (
                  <LiveRow
                    label="Timer Progress"
                    value={`${(simState.valveTimerAcc ?? 0).toFixed(2)} / ${simState.valveTimerPreset.toFixed(2)} s${simState.valveTimerActive ? ' (Counting)' : ''}`}
                  />
                )}
                <LiveRow label="Port P" value={`${(simState.portPressures.P ?? 0).toFixed(1)} bar`} />
                <LiveRow label="Port A" value={`${(simState.portPressures.A ?? 0).toFixed(1)} bar`} />
                {simState.portPressures.B !== undefined && (
                  <LiveRow label="Port B" value={`${(simState.portPressures.B ?? 0).toFixed(1)} bar`} />
                )}
                <LiveRow label="Flow Rate" value={`${(simState.flowRate ?? 0).toFixed(1)} L/min`} />
              </>
            )}
            {TIME_DELAY_VALVE_TYPES.has(component.type) && (() => {
              const isHydTimer = component.type === 'hyd_timer';
              const isOffDelay =
                component.type === 'time_delay_valve_off_nc' ||
                ((component.type === 'pneu_timer' || component.type === 'hyd_timer') &&
                  String(props.timer_mode ?? 'on_delay').toLowerCase() === 'off_delay');
              const isNo =
                component.type === 'time_delay_valve_no' ||
                ((component.type === 'pneu_timer' || component.type === 'hyd_timer') &&
                  Boolean(props.normally_open));
              const pilotLabel = isHydTimer ? 'Pilot X' : 'Pilot Z';
              const pilotPressureVal = isHydTimer
                ? (simState.portPressures.X ?? 0)
                : (simState.portPressures.Z ?? 0);
              return (
                <>
                  <LiveRow
                    label="Valve State"
                    value={
                      simState.valvePos === 1
                        ? isOffDelay
                          ? isNo
                            ? 'Actuated (A→T Holding)'
                            : 'Actuated (P→A Holding)'
                          : isNo
                            ? `Actuated (${isHydTimer ? 'X' : 'Z'} Shifted A→T)`
                            : `Actuated (${isHydTimer ? 'X' : 'Z'} Shifted P→A)`
                        : isNo
                          ? 'Resting (P→A NO)'
                          : 'Resting (Spring)'
                    }
                  />
                  <LiveRow
                    label="Timer Chamber"
                    value={`${(simState.valveTimerAcc ?? 0).toFixed(2)} / ${(simState.valveTimerPreset ?? Number(props.delay_s ?? 2.0)).toFixed(2)} s${
                      simState.valveTimerActive
                        ? isOffDelay
                          ? ' (Counting Down)'
                          : ' (Charging)'
                        : ''
                    }`}
                  />
                  <LiveRow label={pilotLabel} value={`${pilotPressureVal.toFixed(1)} bar`} />
                  <LiveRow label="Port P" value={`${(simState.portPressures.P ?? 0).toFixed(1)} bar`} />
                  <LiveRow label="Port A" value={`${(simState.portPressures.A ?? 0).toFixed(1)} bar`} />
                  <LiveRow label="Flow Rate" value={`${(simState.flowRate ?? 0).toFixed(1)} L/min`} />
                </>
              );
            })()}
            {FLUID_COUNTER_TYPES.has(component.type) && (() => {
              const isHydCounter = component.type === 'hyd_counter';
              return (
                <>
                  <LiveRow
                    label="Count Remaining"
                    value={`${simState.count ?? Number(props.preset_count ?? 3)} / ${Number(props.preset_count ?? 3)}`}
                  />
                  <LiveRow
                    label="Output Signal A"
                    value={(simState.valvePos ?? 0) === 1 ? 'ACTIVE (P→A)' : 'WAITING (A→T)'}
                  />
                  <LiveRow
                    label={isHydCounter ? 'Count Pilot X' : 'Count Pilot Z (12)'}
                    value={`${(isHydCounter ? (simState.portPressures.X ?? 0) : (simState.portPressures.Z ?? 0)).toFixed(1)} bar`}
                  />
                  <LiveRow
                    label={isHydCounter ? 'Reset Pilot Y' : 'Reset Pilot Y (10)'}
                    value={`${(simState.portPressures.Y ?? 0).toFixed(1)} bar`}
                  />
                  <LiveRow
                    label="Port P / A"
                    value={`${(simState.portPressures.P ?? 0).toFixed(1)} / ${(simState.portPressures.A ?? 0).toFixed(1)} bar`}
                  />
                </>
              );
            })()}
            {component.type === 'pneu_pulse_generator' && (
              <>
                <LiveRow
                  label="Pulse Output"
                  value={(simState.valvePos ?? 0) === 1 ? 'HIGH (P→A)' : 'LOW (A→T)'}
                />
                <LiveRow
                  label="Cycle Phase"
                  value={`${(simState.valveTimerAcc ?? 0).toFixed(2)} / ${(simState.valveTimerPreset ?? Number(props.period_s ?? 1.2)).toFixed(2)} s`}
                />
                <LiveRow label="Port P / A" value={`${(simState.portPressures.P ?? 0).toFixed(1)} / ${(simState.portPressures.A ?? 0).toFixed(1)} bar`} />
              </>
            )}
            {component.type === 'pneu_sequence_valve' && (
              <>
                <LiveRow
                  label="Sequence State"
                  value={(simState.valvePos ?? 0) === 1 ? 'OPEN (Above Set)' : 'CLOSED (Holding)'}
                />
                <LiveRow label="Sensing Pilot Z" value={`${(simState.portPressures.Z ?? 0).toFixed(1)} bar`} />
                <LiveRow label="Port P / A" value={`${(simState.portPressures.P ?? 0).toFixed(1)} / ${(simState.portPressures.A ?? 0).toFixed(1)} bar`} />
              </>
            )}
            {component.type === 'pneu_air_reservoir' && (
              <>
                <LiveRow label="Receiver Pressure" value={`${(simState.reading ?? 0).toFixed(2)} bar`} />
                <LiveRow label="Stored Free Air" value={`${(simState.tankVolumeL ?? 0).toFixed(1)} L (std)`} />
                <LiveRow label="Flow Rate" value={`${(simState.flowRate ?? 0).toFixed(1)} L/min`} />
              </>
            )}
            {component.type === 'pneu_pressure_regulator' && (
              <>
                <LiveRow label="Inlet Pressure P" value={`${(simState.portPressures.P ?? 0).toFixed(1)} bar`} />
                <LiveRow label="Regulated Outlet A" value={`${(simState.portPressures.A ?? 0).toFixed(1)} bar`} />
                <LiveRow label="Flow Rate" value={`${(simState.flowRate ?? 0).toFixed(1)} L/min`} />
              </>
            )}
            {component.type === 'pneu_manifold' && (
              <LiveRow label="Manifold Pressure" value={`${(simState.reading ?? 0).toFixed(1)} bar`} />
            )}
            {component.type === 'pneu_indicator' && (
              <>
                <LiveRow
                  label="Optical Indicator"
                  value={simState.open ? 'ILLUMINATED (ON)' : 'OFF'}
                />
                <LiveRow label="Signal Pressure" value={`${(simState.reading ?? 0).toFixed(1)} bar`} />
              </>
            )}
            {(component.type === 'sequence_valve' || component.type === 'hyd_counterbalance_valve') && (
              <>
                <LiveRow label="Inlet P" value={`${(simState.portPressures.P ?? simState.pressureA ?? 0).toFixed(1)} bar`} />
                <LiveRow label="Outlet A" value={`${(simState.portPressures.A ?? 0).toFixed(1)} bar`} />
                <LiveRow
                  label={component.type === 'hyd_counterbalance_valve' ? 'Counterbalance' : 'Sequence State'}
                  value={simState.open ? 'Open (Above Set)' : 'Closed (Holding)'}
                />
                <LiveRow label="Flow Rate" value={`${(simState.flowRate ?? 0).toFixed(1)} L/min`} />
              </>
            )}
            {PRESSURE_SOURCE_TYPES.has(component.type) && (
              <>
                <LiveRow label="Outlet Pressure" value={`${(simState.reading ?? 0).toFixed(1)} bar`} />
                <LiveRow label="Flow Rate" value={`${(simState.flowRate ?? 0).toFixed(1)} L/min`} />
                {simState.cavitation && (
                  <div className="text-[11px] font-mono font-semibold text-rose-400 bg-rose-500/15 border border-rose-500/40 rounded px-2 py-1">
                    SUCTION CAVITATION
                  </div>
                )}
              </>
            )}
            {GAUGE_TYPES.has(component.type) && (
              <>
                {component.type === 'hyd_temp_gauge' ? (
                  <LiveRow
                    label="Oil Temperature"
                    value={`${Number(props.oil_temp_c ?? simState.reading ?? 45).toFixed(1)} °C`}
                  />
                ) : (
                  <LiveRow label="Reading" value={`${(simState.reading ?? 0).toFixed(1)} bar`} />
                )}
                {component.type === 'pressure_switch' && (
                  <LiveRow label="Contact" value={simState.open ? 'Triggered' : 'Open'} />
                )}
                <InstrumentInlineWaveformCard
                  comp={component}
                  simState={simState}
                  allComponents={allComponents}
                  series={telemetrySeries}
                  unit={component.type === 'hyd_temp_gauge' ? '°C' : 'bar'}
                  valueExtractor={(pt) => pt.pressure}
                  onOpenGraph={onOpenInstrumentGraph}
                />
              </>
            )}
            {(component.type === 'vacuum_generator' || component.type === 'vacuum_cup') && (
              <>
                <LiveRow
                  label="Vacuum Level"
                  value={`${(simState.portPressures.A ?? simState.pressureA ?? 0).toFixed(2)} bar`}
                />
                <LiveRow
                  label="Suction State"
                  value={simState.open || (simState.pressureA ?? 0) < -0.05 ? 'Active Suction' : 'Idle'}
                />
              </>
            )}
            {component.type === 'flow_meter' && (
              <>
                <LiveRow label="Measured Flow" value={`${(simState.reading ?? 0).toFixed(1)} L/min`} />
                <InstrumentInlineWaveformCard
                  comp={component}
                  simState={simState}
                  allComponents={allComponents}
                  series={telemetrySeries}
                  unit="L/min"
                  valueExtractor={(pt) => pt.flow || pt.pressure}
                  onOpenGraph={onOpenInstrumentGraph}
                />
              </>
            )}
            {component.type === 'relief_valve' && (
              <>
                <LiveRow label="Line Pressure" value={`${(simState.pressureA ?? 0).toFixed(1)} bar`} />
                <LiveRow label="Relief State" value={simState.open ? 'Venting' : 'Seated'} />
                <LiveRow label="Bypass Flow" value={`${(simState.reliefFlowLpm ?? 0).toFixed(1)} L/min`} />
              </>
            )}
            {(component.type === 'accumulator' || component.type === 'hyd_bladder_accum') && (
              <>
                <LiveRow label="Line Pressure" value={`${(simState.pressureA ?? 0).toFixed(1)} bar`} />
                <LiveRow label="Stored Oil" value={`${(simState.tankVolumeL ?? 0).toFixed(3)} L`} />
                <LiveRow label="Gas Charge" value={`${Math.round((simState.level ?? 0) * 100)}%`} />
              </>
            )}
            {MOTOR_TYPES.has(component.type) && (
              <>
                <LiveRow label="Speed" value={`${simState.speed ?? 0} RPM`} />
                <LiveRow label="Torque" value={`${(simState.torque ?? 0).toFixed(1)} Nm`} />
                <LiveRow label="Flow Rate" value={`${(simState.flowRate ?? 0).toFixed(1)} L/min`} />
              </>
            )}
            {DRAIN_TYPES.has(component.type) && (
              <>
                <LiveRow label="Pressure" value="0.0 bar (Atm)" />
                {component.type === 'tank' && (
                  <>
                    <LiveRow
                      label="Fluid Level"
                      value={`${Math.round((simState.level ?? 0.78) * 100)}% (${(simState.tankVolumeL ?? 39).toFixed(1)} L)`}
                    />
                    <LiveRow label="Return Flow" value={`${(simState.flowRate ?? 0).toFixed(1)} L/min`} />
                  </>
                )}
              </>
            )}
            {(ELECTRICAL_TYPES.has(component.type) || simState.logicOut !== undefined || component.type === 'plc_8i8o') && (
              <>
                {(component.type === 'relay_contact_no' || component.type === 'relay_contact_nc') && (
                  <LiveRow label="Contact" value={simState.actuated ? 'Closed' : 'Open'} />
                )}
                {LIMIT_SWITCH_TYPES.has(component.type) && (
                  <LiveRow label="Reed Sensor" value={simState.actuated ? 'Triggered' : 'Idle'} />
                )}
                {INDUSTRIAL_SENSOR_TYPES.has(component.type) && (
                  <>
                    <LiveRow label="Target State" value={simState.open ? 'Detected' : 'Clear'} />
                    <LiveRow
                      label="Output Stage"
                      value={
                        simState.energized
                          ? `${String(props.output_type ?? 'PNP')} Active`
                          : 'Off'
                      }
                    />
                    <LiveRow
                      label={
                        component.type === 'ldr_sensor'
                          ? 'Illuminance'
                          : component.type === 'temp_sensor'
                            ? 'Temperature'
                            : 'Target Distance'
                      }
                      value={
                        component.type === 'ldr_sensor'
                          ? `${(simState.reading ?? Number(props.light_lux ?? 150)).toFixed(0)} lx`
                          : component.type === 'temp_sensor'
                            ? `${(simState.reading ?? Number(props.ambient_temp_c ?? 25)).toFixed(1)} °C`
                            : `${(simState.reading ?? Number(props.target_distance_mm ?? 0)).toFixed(1)} mm`
                      }
                    />
                  </>
                )}
                {component.type === 'estop_nc' && (
                  <LiveRow label="E-Stop Latch" value={component.properties.actuated ? 'PRESSED (OPEN)' : 'Armed (NC)'} />
                )}
                {component.type === 'plc_8i8o' && (
                  <div className="space-y-1.5 pt-0.5">
                    <LiveRow label="Scan Cycles" value={String(simState.plcScanCount ?? 0)} />
                    <div>
                      <div className="text-[10px] text-[var(--fs-text-4)] mb-1">Inputs (I0.0–I0.7)</div>
                      <div className="grid grid-cols-8 gap-1">
                        {['I0.0', 'I0.1', 'I0.2', 'I0.3', 'I0.4', 'I0.5', 'I0.6', 'I0.7'].map((pin) => {
                          const on = Boolean(simState.plcInputs?.[pin]);
                          return (
                            <span
                              key={pin}
                              title={`${pin}: ${on ? 'HIGH' : 'LOW'}`}
                              className={`text-center py-0.5 rounded text-[9px] font-mono ${
                                on
                                  ? 'bg-emerald-500/25 text-[var(--fs-ok-text)] border border-emerald-500/50'
                                  : 'bg-[var(--fs-input)] text-[var(--fs-text-4)] border border-[var(--fs-border)]'
                              }`}
                            >
                              {pin.slice(-1)}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[var(--fs-text-4)] mb-1">Outputs (Q0.0–Q0.7)</div>
                      <div className="grid grid-cols-8 gap-1">
                        {['Q0.0', 'Q0.1', 'Q0.2', 'Q0.3', 'Q0.4', 'Q0.5', 'Q0.6', 'Q0.7'].map((pin) => {
                          const on = Boolean(simState.plcOutputs?.[pin]);
                          return (
                            <span
                              key={pin}
                              title={`${pin}: ${on ? 'HIGH' : 'LOW'}`}
                              className={`text-center py-0.5 rounded text-[9px] font-mono ${
                                on
                                  ? 'bg-amber-500/25 text-[var(--fs-warn-text)] border border-amber-500/50'
                                  : 'bg-[var(--fs-input)] text-[var(--fs-text-4)] border border-[var(--fs-border)]'
                              }`}
                            >
                              {pin.slice(-1)}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
                {METER_TYPES.has(component.type) && (
                  <div className="rounded border border-sky-500/40 bg-sky-500/10 px-2.5 py-2 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] uppercase tracking-wider text-sky-300 font-semibold">
                        {component.type === 'multimeter'
                          ? `DMM · ${String(props.meter_mode ?? 'VOLTS')}`
                          : component.type === 'voltage_probe'
                            ? `Probe ${String(props.label ?? 'V1')}`
                            : component.type === 'current_probe'
                              ? `Probe ${String(props.label ?? 'I1')}`
                              : component.type === 'bode_plotter'
                                ? 'Bode Gain'
                                : component.type === 'frequency_counter'
                                  ? 'Frequency'
                                  : component.type === 'oscilloscope_2ch'
                                    ? 'CH1 / CH2'
                                    : component.type === 'logic_analyzer'
                                      ? 'Logic Bus'
                                      : 'Meter Readout'}
                      </span>
                      <span className="text-sm font-mono tabular-nums font-bold text-sky-200">
                        {component.type === 'logic_analyzer'
                          ? `0x${((simState.count ?? 0) & 0xf).toString(16).toUpperCase()} (${((simState.count ?? 0) & 0xf).toString(2).padStart(4, '0')})`
                          : component.type === 'oscilloscope_2ch'
                            ? `${(simState.portVoltages?.CH1 ?? 0).toFixed(2)}V / ${(simState.portVoltages?.CH2 ?? 0).toFixed(2)}V`
                            : `${(simState.measuredValue ?? 0).toFixed(2)} ${simState.measuredUnit ?? ''}`}
                      </span>
                    </div>

                    <InstrumentInlineWaveformCard
                      comp={component}
                      simState={simState}
                      allComponents={allComponents}
                      series={telemetrySeries}
                      unit={
                        simState.measuredUnit ??
                        (component.type === 'ammeter' || component.type === 'current_probe'
                          ? 'A'
                          : component.type === 'wattmeter'
                            ? 'W'
                            : component.type === 'bode_plotter'
                              ? 'dB'
                              : component.type === 'frequency_counter'
                                ? 'Hz'
                                : 'V')
                      }
                      valueExtractor={(pt) =>
                        pt.measuredValue ??
                        (component.type === 'ammeter' || component.type === 'current_probe'
                          ? pt.currentA ?? 0
                          : pt.voltage ?? 0)
                      }
                      onOpenGraph={onOpenInstrumentGraph}
                    />
                  </div>
                )}
                {component.type === 'word_generator' && (
                  <LiveRow
                    label="Pattern Out"
                    value={`0x${((simState.count ?? 0) & 0xf).toString(16).toUpperCase()} (${((simState.count ?? 0) & 0xf).toString(2).padStart(4, '0')})`}
                  />
                )}
                {component.type === 'microphone_input' && (() => {
                  const micStream = audioStreamBus.getMicStream(component.id);
                  return (
                    <>
                      <LiveRow
                        label="Hardware Mic"
                        value={
                          micStream?.hardwareActive
                            ? 'LIVE PCM STREAM'
                            : micPermState.status === 'denied'
                              ? 'PERMISSION DENIED'
                              : Boolean(props.mic_live)
                                ? 'ARMED'
                                : 'STANDBY'
                        }
                      />
                      <LiveRow
                        label="Acoustic Level"
                        value={`${Math.round(micStream?.active ? micStream.levelDb : Number(simState.analogValue ?? props.sound_db ?? 40))} dB SPL`}
                      />
                      <LiveRow
                        label="PCM RMS / ADC"
                        value={`${((micStream?.rms ?? 0) * 100).toFixed(1)}% · ${(simState.portVoltages?.OUT ?? micStream?.adcVoltageV ?? 0).toFixed(2)} V`}
                      />
                      <LiveRow
                        label="Audio Bus Channel"
                        value={`${String(props.bus_channel ?? 'MIC_IN_0')} @ ${Number(props.sample_rate_hz ?? 16000)} Hz`}
                      />
                    </>
                  );
                })()}
                {component.type === 'speaker_output' && (() => {
                  const spkStream = audioStreamBus.getSpeakerStream(component.id);
                  return (
                    <>
                      <LiveRow
                        label="Audio Source Mode"
                        value={(simState.audioMode ?? 'tone').toUpperCase()}
                      />
                      <LiveRow
                        label="Bus PCM Stream"
                        value={
                          spkStream?.active
                            ? `ACTIVE · RMS ${(spkStream.rms * 100).toFixed(1)}%`
                            : 'IDLE'
                        }
                      />
                      <LiveRow
                        label="Drive / Impedance"
                        value={`${(simState.voltage ?? 0).toFixed(2)} V · ${Number(props.resistance ?? 8)} Ω`}
                      />
                      <LiveRow
                        label="Frequency"
                        value={`${Math.round(Number(simState.freqHz ?? props.tone_hz ?? 440))} Hz`}
                      />
                    </>
                  );
                })()}
                {(component.type === 'adc_8bit' ||
                  component.type === 'bcd_7seg_decoder' ||
                  component.type === 'adder_4bit' ||
                  component.type === 'shift_reg_4bit') && (
                  <LiveRow
                    label={
                      component.type === 'adc_8bit'
                        ? 'Digital Code'
                        : component.type === 'adder_4bit'
                          ? 'Binary Sum'
                          : component.type === 'shift_reg_4bit'
                            ? 'Register Q3..Q0'
                            : 'BCD Value'
                    }
                    value={`${simState.count ?? 0} (0b${((simState.count ?? 0) & 0xf).toString(2).padStart(4, '0')})`}
                  />
                )}
                {component.type === 'dac_4bit' && (
                  <LiveRow label="Analog VOUT" value={`${(simState.voltage ?? 0).toFixed(3)} V`} />
                )}
                {component.type === 'varactor_diode' && (
                  <LiveRow
                    label="Junction Cap"
                    value={`${(simState.measuredValue ?? Number(props.c0_pf ?? 100)).toFixed(1)} pF`}
                  />
                )}
                {(component.type === 'scr_thyristor' || component.type === 'triac_switch') && (
                  <LiveRow
                    label="Conduction State"
                    value={simState.energized ? 'Latched / Conducting' : 'Blocking (Off)'}
                  />
                )}
                {component.type === 'ssr_module' && (
                  <>
                    <LiveRow
                      label="DC Gate Control"
                      value={`${(simState.voltage ?? 0).toFixed(2)} V (≥ ${Number(props.trigger_v ?? 3.0).toFixed(1)} V)`}
                    />
                    <LiveRow
                      label="TRIAC AC Output"
                      value={simState.energized ? 'Conducting (L1↔T1)' : 'Isolated (Open)'}
                    />
                  </>
                )}
                {component.type === 'lighting_controller' && (
                  <>
                    <LiveRow
                      label="Lighting State"
                      value={simState.energized ? 'ON (ENERGIZED)' : 'OFF'}
                    />
                    <LiveRow
                      label="Dimmer Output"
                      value={`${Math.round(simState.ledBrightnessPct ?? 0)}% · ${(simState.voltage ?? 0).toFixed(2)} V`}
                    />
                    <LiveRow
                      label="External CTRL"
                      value={simState.logicOut ? 'HIGH (ACTIVE)' : 'LOW / IDLE'}
                    />
                  </>
                )}
                {component.type === 'transformer' && (() => {
                  const np = Math.max(1, Number(props.primary_turns ?? 100));
                  const ns = Math.max(1, Number(props.secondary_turns ?? 50));
                  const vPri = simState.voltage ?? 0;
                  const vSec = simState.rmsVoltage ?? 0;
                  const iSec = simState.currentA ?? 0;
                  const { iPrimary } = computeTransformerScaling(
                    vPri,
                    np,
                    ns,
                    iSec,
                    Number(props.efficiency ?? 100)
                  );
                  return (
                    <>
                      <LiveRow label="Turns Ratio (Np:Ns)" value={`${np} : ${ns}`} />
                      <LiveRow label="Primary Voltage (Vp)" value={`${vPri.toFixed(2)} V`} />
                      <LiveRow label="Secondary Voltage (Vs)" value={`${vSec.toFixed(2)} V`} />
                      <LiveRow label="Primary Current (Ip)" value={`${iPrimary.toFixed(3)} A`} />
                      <LiveRow label="Secondary Current (Is)" value={`${iSec.toFixed(3)} A`} />
                    </>
                  );
                })()}
                {DIODE_TYPES.has(component.type) && (() => {
                  const vDiff = simState.voltage ?? 0;
                  const cond = Boolean(simState.energized);
                  const biasLabel =
                    component.type === 'zener_diode' && cond && vDiff < -0.5
                      ? `Zener Clamp (−${Math.abs(vDiff).toFixed(2)} V)`
                      : cond
                        ? 'Forward-Biased (Conducting)'
                        : vDiff < -0.05
                          ? 'Reverse-Biased (Blocking)'
                          : 'Zero-Biased (Off)';
                  return (
                    <>
                      <LiveRow label="Junction Bias" value={biasLabel} />
                      {simState.portVoltages && (
                        <LiveRow
                          label="Anode / Cathode"
                          value={`${(simState.portVoltages.A ?? 0).toFixed(2)}V / ${(simState.portVoltages.K ?? 0).toFixed(2)}V`}
                        />
                      )}
                    </>
                  );
                })()}
                {simState.instantVoltage !== undefined && (
                  <LiveRow label="Instantaneous V" value={`${simState.instantVoltage.toFixed(2)} V`} />
                )}
                {simState.rmsVoltage !== undefined && component.type !== 'transformer' && (
                  <LiveRow
                    label={component.type === 'ssr_module' ? 'Switched AC Load' : 'RMS Voltage'}
                    value={`${simState.rmsVoltage.toFixed(1)} Vrms`}
                  />
                )}
                {simState.freqHz !== undefined && (
                  <LiveRow label="Frequency" value={`${simState.freqHz.toFixed(1)} Hz`} />
                )}
                {simState.phaseVoltages && (
                  <LiveRow
                    label="Phases L1/L2/L3"
                    value={`${simState.phaseVoltages.L1.toFixed(0)}/${simState.phaseVoltages.L2.toFixed(0)}/${simState.phaseVoltages.L3.toFixed(0)} V`}
                  />
                )}
                {simState.capVoltage !== undefined && (
                  <LiveRow label="Capacitor Vc" value={`${simState.capVoltage.toFixed(2)} V`} />
                )}
                {simState.indCurrentA !== undefined && (
                  <LiveRow label="Inductor IL" value={`${simState.indCurrentA.toFixed(3)} A`} />
                )}
                {simState.voltage !== undefined &&
                  component.type !== 'ssr_module' &&
                  component.type !== 'transformer' && (
                    <LiveRow label="Voltage" value={`${simState.voltage.toFixed(2)} V`} />
                  )}
                {simState.currentA !== undefined && component.type !== 'transformer' && (
                  <LiveRow label="Current" value={`${simState.currentA.toFixed(3)} A`} />
                )}
                {simState.reactanceOhm !== undefined && (
                  <LiveRow
                    label={component.type === 'capacitor' ? 'Reactance (Xc)' : 'Reactance (Xl)'}
                    value={`${simState.reactanceOhm.toFixed(2)} Ω`}
                  />
                )}
                {simState.impedanceOhm !== undefined && (
                  <LiveRow label="Impedance |Z|" value={`${simState.impedanceOhm.toFixed(2)} Ω`} />
                )}
                {simState.inputPowerW !== undefined && (
                  <LiveRow label="Input Power" value={`${simState.inputPowerW.toFixed(1)} W`} />
                )}
                {simState.outputPowerW !== undefined && (
                  <LiveRow label="Useful Output" value={`${simState.outputPowerW.toFixed(1)} W`} />
                )}
                {simState.lossW !== undefined && simState.lossW > 0.01 && (
                  <LiveRow label="Thermal / Eff Loss" value={`${simState.lossW.toFixed(1)} W`} />
                )}
                {simState.efficiencyPct !== undefined && (
                  <LiveRow label="Effective Efficiency" value={`${simState.efficiencyPct.toFixed(0)}%`} />
                )}
                {simState.shortCircuit && (
                  <div className="text-[11px] font-mono font-semibold text-[var(--fs-err-text)] bg-rose-500/15 border border-rose-500/40 rounded px-2 py-1">
                    SHORT CIRCUIT DETECTED
                  </div>
                )}
                {simState.blown && (
                  <div className="text-[11px] font-mono font-semibold text-[var(--fs-err-text)] bg-rose-500/15 border border-rose-500/40 rounded px-2 py-1">
                    FUSE BLOWN (Reset F7)
                  </div>
                )}
                {simState.tripped && (
                  <div className="text-[11px] font-mono font-semibold text-[var(--fs-err-text)] bg-rose-500/15 border border-rose-500/40 rounded px-2 py-1">
                    MCB TRIPPED — OVERCURRENT
                  </div>
                )}
                {simState.energized !== undefined && (
                  <LiveRow label="State" value={simState.energized ? 'Energized' : 'Off'} />
                )}
                {simState.logicOut !== undefined && (
                  <LiveRow label="Logic Output" value={simState.logicOut ? 'HIGH (1)' : 'LOW (0)'} />
                )}
              </>
            )}
            {!GAUGE_TYPES.has(component.type) &&
              component.type !== 'flow_meter' &&
              !METER_TYPES.has(component.type) && (
                <InstrumentInlineWaveformCard
                  comp={component}
                  simState={simState}
                  allComponents={allComponents}
                  series={telemetrySeries}
                  unit={
                    ELECTRICAL_TYPES.has(component.type) || simState.logicOut !== undefined
                      ? 'V'
                      : MOTOR_TYPES.has(component.type)
                        ? 'RPM'
                        : 'bar'
                  }
                  valueExtractor={(pt) =>
                    ELECTRICAL_TYPES.has(component.type) || simState.logicOut !== undefined
                      ? pt.voltage ?? pt.measuredValue ?? 0
                      : pt.pressure ?? pt.flow ?? 0
                  }
                  onOpenGraph={onOpenInstrumentGraph}
                />
              )}
          </div>
        </CollapsibleSection>
      )}

      {!simState && isGraphCapableComponent(component.type) && (
        <CollapsibleSection
          title="Instrument Graph Preview"
          badge="Inside View"
          badgeTone="accent"
          open={expandedSections.telemetry}
          onToggle={() => toggleSection('telemetry')}
          testId="prop-section-instrument-preview"
          surfaceAlt
        >
          <InstrumentInlineWaveformCard
            comp={component}
            simState={undefined}
            allComponents={allComponents}
            series={telemetrySeries}
            unit={
              component.type === 'bode_plotter'
                ? 'dB'
                : component.type === 'ammeter' || component.type === 'current_probe'
                  ? 'A'
                  : component.type === 'wattmeter'
                    ? 'W'
                    : component.type === 'frequency_counter'
                      ? 'Hz'
                      : component.type === 'pressure_gauge' || component.type === 'analog_pressure_transducer'
                        ? 'bar'
                        : component.type === 'flow_meter'
                          ? 'L/min'
                          : 'V'
            }
            valueExtractor={(pt) => pt.measuredValue ?? pt.voltage ?? pt.pressure ?? 0}
            onOpenGraph={onOpenInstrumentGraph}
          />
        </CollapsibleSection>
      )}

      {/* Basic Properties (Identity, Placement & Primary Settings) */}
      <CollapsibleSection
        title="Basic"
        open={expandedSections.basic}
        onToggle={() => toggleSection('basic')}
        testId="prop-section-basic"
      >
        <div className="space-y-2.5">
          <FieldRow label="Name">
            <input
              type="text"
              value={component.name}
              onChange={(e) => onUpdateField(component.id, 'name', e.target.value)}
              className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
            />
          </FieldRow>
          <FieldRow label="Custom Tags">
            {(() => {
              const customTagList = parseComponentTags(props.custom_tags);
              const assignedLower = new Set(customTagList.map((t) => t.toLowerCase()));
              const suggestedTags = collectAllCustomTags(allComponents)
                .map((item) => item.tag)
                .filter((tag) => !assignedLower.has(tag.toLowerCase()))
                .slice(0, 6);

              const handleAddQuickTag = () => {
                if (!quickTagInput.trim()) return;
                const next = addComponentTag(props.custom_tags, quickTagInput);
                onUpdateProperty(component.id, 'custom_tags', next);
                setQuickTagInput('');
              };

              return (
                <div className="space-y-1.5">
                  <input
                    type="text"
                    data-testid="component-custom-tags-input"
                    value={String(props.custom_tags ?? '')}
                    placeholder="e.g. safety, clamp, line-a"
                    aria-label="Custom Tags"
                    onChange={(e) => onUpdateProperty(component.id, 'custom_tags', e.target.value)}
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] placeholder:text-[var(--fs-text-4)] focus:outline-none focus:border-[var(--fs-accent)]"
                  />
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      data-testid="component-add-tag-input"
                      value={quickTagInput}
                      placeholder="Add tag & press Enter"
                      aria-label="Quick add custom tag"
                      onChange={(e) => setQuickTagInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddQuickTag();
                        }
                      }}
                      className="flex-1 min-w-0 bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-0.5 text-[11px] text-[var(--fs-text-1)] placeholder:text-[var(--fs-text-4)] focus:outline-none focus:border-[var(--fs-accent)]"
                    />
                    <button
                      type="button"
                      data-testid="component-add-tag-btn"
                      onClick={handleAddQuickTag}
                      disabled={!quickTagInput.trim()}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] disabled:opacity-45 text-[10.5px] font-medium text-[var(--fs-text-1)] cursor-pointer disabled:cursor-default shrink-0"
                    >
                      <Plus className="w-2.5 h-2.5" />
                      <span>Add</span>
                    </button>
                  </div>
                  {customTagList.length > 0 && (
                    <div
                      data-testid="component-custom-tag-list"
                      className="flex flex-wrap gap-1 pt-0.5"
                    >
                      {customTagList.map((tag) => (
                        <span
                          key={tag}
                          data-testid="component-custom-tag-pill"
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--fs-accent-soft)] border border-[var(--fs-accent-border)] text-[10.5px] font-mono text-[var(--fs-accent-text)]"
                        >
                          <Tag className="w-2.5 h-2.5 shrink-0" />
                          <span>{tag}</span>
                          <button
                            type="button"
                            aria-label={`Remove tag ${tag}`}
                            onClick={() =>
                              onUpdateProperty(
                                component.id,
                                'custom_tags',
                                removeComponentTag(props.custom_tags, tag)
                              )
                            }
                            className="hover:text-[var(--fs-text-1)] cursor-pointer"
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  {suggestedTags.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1 pt-0.5">
                      <span className="text-[10px] text-[var(--fs-text-4)] mr-0.5">Circuit tags:</span>
                      {suggestedTags.map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          data-testid="component-suggested-tag-btn"
                          onClick={() =>
                            onUpdateProperty(
                              component.id,
                              'custom_tags',
                              addComponentTag(props.custom_tags, tag)
                            )
                          }
                          className="px-1.5 py-0.5 rounded border border-[var(--fs-border)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[10px] font-mono text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] cursor-pointer"
                        >
                          + {tag}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}
          </FieldRow>
          <FieldRow label="Notes">
            {(() => {
              const notesValue = getComponentCustomNotes(component);
              return (
                <div className="space-y-1">
                  <textarea
                    data-testid="component-notes-input"
                    aria-label="Component Notes"
                    rows={2}
                    value={notesValue}
                    placeholder="Add custom notes, wiring reminders, or design rationale..."
                    onChange={(e) => onUpdateProperty(component.id, 'custom_notes', e.target.value)}
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] placeholder:text-[var(--fs-text-4)] focus:outline-none focus:border-[var(--fs-accent)] resize-y min-h-[48px]"
                  />
                  {notesValue.length > 0 && !simRunning && (
                    <div className="flex items-center justify-between text-[10px] text-[var(--fs-text-4)]">
                      <span className="font-mono tabular-nums">{notesValue.length} chars</span>
                      <button
                        type="button"
                        data-testid="component-notes-clear-btn"
                        onClick={() => onUpdateProperty(component.id, 'custom_notes', '')}
                        className="hover:text-[var(--fs-text-2)] cursor-pointer"
                      >
                        Clear note
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}
          </FieldRow>
          <div className="grid grid-cols-2 gap-2">
            <NumberRow
              label="X"
              value={Math.round(component.x)}
              min={-10000}
              max={10000}
              step={20}
              onChange={(v) => onUpdateField(component.id, 'x', v)}
            />
            <NumberRow
              label="Y"
              value={Math.round(component.y)}
              min={-10000}
              max={10000}
              step={20}
              onChange={(v) => onUpdateField(component.id, 'y', v)}
            />
          </div>
          <FieldRow label="Rotation">
            <div className="grid grid-cols-4 gap-1">
              {[0, 90, 180, 270].map((deg) => {
                const normRot = (((component.rotation || 0) % 360) + 360) % 360;
                return (
                  <button
                    key={deg}
                    type="button"
                    onClick={() => onUpdateField(component.id, 'rotation', deg)}
                    className={`py-1 text-[11px] font-mono rounded border transition-colors cursor-pointer ${
                      normRot === deg
                        ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent)] text-[var(--fs-accent-text)]'
                        : 'bg-[var(--fs-input)] border-[var(--fs-border-strong)] text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                    }`}
                  >
                    {deg}°
                  </button>
                );
              })}
            </div>
          </FieldRow>

        {PRESSURE_SOURCE_TYPES.has(component.type) && (
          <>
            <CheckboxRow
              label="Running"
              checked={props.running !== false}
              onChange={(v) => onUpdateProperty(component.id, 'running', v)}
            />
            <NumberRow
              label={component.type === 'air_supply' ? 'Supply Pressure (bar)' : 'Max Pressure (bar)'}
              value={Number(props.pressure ?? props.pressure_max ?? (component.type === 'compressor' || component.type === 'air_supply' ? 6 : 150))}
              min={0}
              max={component.type === 'compressor' || component.type === 'air_supply' ? 30 : 500}
              step={1}
              onChange={(v) =>
                onUpdateProperty(
                  component.id,
                  component.type === 'air_supply' ? 'pressure' : 'pressure_max',
                  v
                )
              }
            />
            <NumberRow
              label="Flow Rate (L/min)"
              value={Number(props.flow_rate ?? 30)}
              min={0}
              max={2000}
              step={5}
              onChange={(v) => onUpdateProperty(component.id, 'flow_rate', v)}
            />
          </>
        )}

        {CYLINDER_TYPES.has(component.type) && (() => {
          const activeMaterialId = resolveCylinderMaterialId(props.material);
          const activeMaterialOpt =
            CYLINDER_MATERIAL_OPTIONS.find((m) => m.id === activeMaterialId) ??
            CYLINDER_MATERIAL_OPTIONS[0];
          const boreVal = Number(props.bore ?? 50);
          return (
            <>
              <FieldRow label="3D Body Material">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className={`w-4 h-4 rounded-sm border border-[#3C4658] shrink-0 ${activeMaterialOpt.swatchClass}`}
                    />
                    <select
                      aria-label="Cylinder 3D material"
                      value={activeMaterialId}
                      onChange={(e) => onUpdateProperty(component.id, 'material', e.target.value)}
                      className="flex-1 bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)] cursor-pointer"
                    >
                      {CYLINDER_MATERIAL_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  {!simRunning && (
                    <div className="text-[10px] text-slate-500">{activeMaterialOpt.finishNote}</div>
                  )}
                </div>
              </FieldRow>
              <NumberRow
                label="Bore Diameter (mm)"
                value={boreVal}
                min={10}
                max={400}
                step={5}
                onChange={(v) => onUpdateProperty(component.id, 'bore', v)}
              />
              <NumberRow
                label="Stroke Length (mm)"
                value={Number(props.stroke ?? 200)}
                min={20}
                max={2000}
                step={10}
                onChange={(v) => onUpdateProperty(component.id, 'stroke', v)}
              />
              {component.type === 'cylinder_telescopic' && (
                <NumberRow
                  label="Telescopic Stages"
                  value={Number(props.stages ?? 3)}
                  min={2}
                  max={5}
                  step={1}
                  onChange={(v) => onUpdateProperty(component.id, 'stages', Math.max(2, Math.min(5, Math.round(v))))}
                />
              )}
            </>
          );
        })()}

        {DIRECTIONAL_VALVE_TYPES.has(component.type) && (
          <>
            <NumberRow
              label="Rated Flow Capacity (L/min)"
              value={Number(props.flow_max ?? 60)}
              min={5}
              max={600}
              step={5}
              onChange={(v) => onUpdateProperty(component.id, 'flow_max', v)}
            />
            {component.type === 'hyd_proportional_valve' && (
              <NumberRow
                label="Proportional Command (%)"
                value={Number(props.command_pct ?? 50)}
                min={0}
                max={100}
                step={5}
                onChange={(v) => onUpdateProperty(component.id, 'command_pct', v)}
              />
            )}
            {THREE_POS_VALVE_TYPES.has(component.type) && (
              <FieldRow label="Center Configuration">
                <select
                  value={String(props.center_type ?? 'closed')}
                  onChange={(e) => onUpdateProperty(component.id, 'center_type', e.target.value)}
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                >
                  <option value="closed">Closed Center (All Blocked)</option>
                  <option value="open">Open Center (P, A, B → T)</option>
                  <option value="tandem">Tandem Center (P → T, A/B Locked)</option>
                  <option value="float">Float Center (P Blocked, A/B → T)</option>
                </select>
              </FieldRow>
            )}
          </>
        )}

        {TIME_DELAY_VALVE_TYPES.has(component.type) && (() => {
          const isConfigurableTimer = component.type === 'pneu_timer' || component.type === 'hyd_timer';
          const isHydTimer = component.type === 'hyd_timer';
          const timerMode =
            component.type === 'time_delay_valve_off_nc'
              ? 'off_delay'
              : String(props.timer_mode ?? 'on_delay').toLowerCase() === 'off_delay'
                ? 'off_delay'
                : 'on_delay';
          return (
            <>
              <NumberRow
                label={timerMode === 'off_delay' ? 'Off-Delay Hold (s)' : 'Delay Time (s)'}
                value={Number(props.delay_s ?? 2.0)}
                min={0.1}
                max={60}
                step={0.1}
                onChange={(v) => onUpdateProperty(component.id, 'delay_s', v)}
              />
              {isConfigurableTimer && (
                <>
                  <FieldRow label="Timer Mode">
                    <select
                      aria-label="Timer Mode"
                      value={timerMode}
                      onChange={(e) => onUpdateProperty(component.id, 'timer_mode', e.target.value)}
                      className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)] cursor-pointer"
                    >
                      <option value="on_delay">On-Delay (TON)</option>
                      <option value="off_delay">Off-Delay (TOF)</option>
                    </select>
                  </FieldRow>
                  <FieldRow label="Valve Logic">
                    <select
                      aria-label="Valve Logic"
                      value={Boolean(props.normally_open) ? 'no' : 'nc'}
                      onChange={(e) => onUpdateProperty(component.id, 'normally_open', e.target.value === 'no')}
                      className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)] cursor-pointer"
                    >
                      <option value="nc">Normally Closed (NC)</option>
                      <option value="no">Normally Open (NO)</option>
                    </select>
                  </FieldRow>
                  <NumberRow
                    label={isHydTimer ? 'Pilot Threshold X (bar)' : 'Pilot Threshold Z (bar)'}
                    value={Number(props.pilot_pressure ?? (isHydTimer ? 15 : 1.5))}
                    min={isHydTimer ? 1 : 0.2}
                    max={isHydTimer ? 250 : 12}
                    step={isHydTimer ? 1 : 0.2}
                    onChange={(v) => onUpdateProperty(component.id, 'pilot_pressure', v)}
                  />
                </>
              )}
            </>
          );
        })()}

        {FLUID_COUNTER_TYPES.has(component.type) && (() => {
          const isHydCounter = component.type === 'hyd_counter';
          return (
            <>
              <NumberRow
                label="Preset Count (Pulses)"
                value={Number(props.preset_count ?? 3)}
                min={1}
                max={99}
                step={1}
                onChange={(v) => onUpdateProperty(component.id, 'preset_count', Math.max(1, Math.round(v)))}
              />
              <NumberRow
                label={isHydCounter ? 'Pilot Threshold X/Y (bar)' : 'Pilot Threshold Z/Y (bar)'}
                value={Number(props.pilot_pressure ?? (isHydCounter ? 15 : 1.5))}
                min={isHydCounter ? 1 : 0.2}
                max={isHydCounter ? 250 : 12}
                step={isHydCounter ? 1 : 0.2}
                onChange={(v) => onUpdateProperty(component.id, 'pilot_pressure', v)}
              />
              <div className="grid grid-cols-2 gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateProperty(component.id, 'pulse_token', Number(props.pulse_token ?? 0) + 1)
                  }
                  className="px-2 py-1 text-[11px] font-medium rounded bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] border border-[var(--fs-accent-border)] hover:brightness-110 cursor-pointer"
                >
                  Count Pulse (-1)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateProperty(component.id, 'reset_token', Number(props.reset_token ?? 0) + 1)
                  }
                  className="px-2 py-1 text-[11px] font-medium rounded bg-[var(--fs-surface-alt)] text-[var(--fs-text-2)] border border-[var(--fs-border-strong)] hover:text-[var(--fs-text-1)] cursor-pointer"
                >
                  Reset Counter
                </button>
              </div>
            </>
          );
        })()}

        {component.type === 'pneu_pulse_generator' && (
          <>
            <NumberRow
              label="Pulse Period (s)"
              value={Number(props.period_s ?? 1.2)}
              min={0.2}
              max={30}
              step={0.1}
              onChange={(v) => onUpdateProperty(component.id, 'period_s', v)}
            />
            <NumberRow
              label="Duty Cycle (%)"
              value={Number(props.duty_pct ?? 50)}
              min={10}
              max={90}
              step={5}
              onChange={(v) => onUpdateProperty(component.id, 'duty_pct', v)}
            />
          </>
        )}

        {component.type === 'pneu_5_2_air_pilot' && (
          <NumberRow
            label="Pilot Pressure 14/12 (bar)"
            value={Number(props.pilot_pressure ?? 1.5)}
            min={0.2}
            max={12}
            step={0.2}
            onChange={(v) => onUpdateProperty(component.id, 'pilot_pressure', v)}
          />
        )}

        {component.type === 'pneu_air_reservoir' && (
          <NumberRow
            label="Receiver Volume (L)"
            value={Number(props.volume ?? 2.0)}
            min={0.2}
            max={100}
            step={0.2}
            onChange={(v) => onUpdateProperty(component.id, 'volume', v)}
          />
        )}

        {component.type === 'pneu_indicator' && (
          <>
            <NumberRow
              label="Trigger Pressure (bar)"
              value={Number(props.trigger_bar ?? 1.5)}
              min={0.2}
              max={12}
              step={0.2}
              onChange={(v) => onUpdateProperty(component.id, 'trigger_bar', v)}
            />
            <FieldRow label="Indicator Color">
              <select
                value={String(props.color ?? 'emerald')}
                onChange={(e) => onUpdateProperty(component.id, 'color', e.target.value)}
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
              >
                <option value="emerald">Emerald (Green)</option>
                <option value="amber">Amber (Yellow)</option>
                <option value="sky">Sky (Blue)</option>
                <option value="rose">Rose (Red)</option>
              </select>
            </FieldRow>
          </>
        )}

        {(component.type === 'accumulator' || component.type === 'hyd_bladder_accum') && (
          <>
            <NumberRow
              label="Gas Volume V₀ (L)"
              value={Number(props.volume ?? 1.0)}
              min={0.2}
              max={100}
              step={0.2}
              onChange={(v) => onUpdateProperty(component.id, 'volume', v)}
            />
            <NumberRow
              label="Pre-Charge N₂ (bar)"
              value={Number(props.pre_charge ?? 80)}
              min={2}
              max={300}
              step={5}
              onChange={(v) => onUpdateProperty(component.id, 'pre_charge', v)}
            />
          </>
        )}

        {component.type === 'hyd_temp_gauge' && (
          <NumberRow
            label="Oil Temperature (°C)"
            value={Number(props.oil_temp_c ?? 45)}
            min={-20}
            max={140}
            step={1}
            onChange={(v) => onUpdateProperty(component.id, 'oil_temp_c', v)}
          />
        )}

        {(component.type === 'relief_valve' ||
          component.type === 'sequence_valve' ||
          component.type === 'pneu_sequence_valve' ||
          component.type === 'hyd_counterbalance_valve' ||
          component.type === 'pressure_reducer' ||
          component.type === 'pneu_pressure_regulator' ||
          component.type === 'air_service_unit' ||
          component.type === 'pressure_switch') && (
          <NumberRow
            label="Set Pressure (bar)"
            value={Number(
              props.set_pressure ??
                (component.type === 'pneu_pressure_regulator'
                  ? 4.0
                  : component.type === 'pneu_sequence_valve'
                    ? 4.5
                    : component.type === 'air_service_unit'
                      ? 6.0
                      : 100)
            )}
            min={0.5}
            max={400}
            step={
              component.type === 'pneu_pressure_regulator' ||
              component.type === 'pneu_sequence_valve' ||
              component.type === 'air_service_unit'
                ? 0.5
                : 5
            }
            onChange={(v) => onUpdateProperty(component.id, 'set_pressure', v)}
          />
        )}

        {(component.type === 'check_valve' || component.type === 'pilot_check_valve') && (
          <NumberRow
            label="Cracking Pressure (bar)"
            value={Number(props.cracking_pressure ?? 0.5)}
            min={0}
            max={20}
            step={0.1}
            onChange={(v) => onUpdateProperty(component.id, 'cracking_pressure', v)}
          />
        )}

        {MOTOR_TYPES.has(component.type) && (
          <>
            <NumberRow
              label="Displacement (cc/rev)"
              value={Number(props.displacement ?? 25)}
              min={1}
              max={500}
              step={1}
              onChange={(v) => onUpdateProperty(component.id, 'displacement', v)}
            />
            <NumberRow
              label="Max Speed (RPM)"
              value={Number(props.rpm_max ?? 1500)}
              min={100}
              max={10000}
              step={100}
              onChange={(v) => onUpdateProperty(component.id, 'rpm_max', v)}
            />
          </>
        )}

        {component.type === 'tank' && (
          <NumberRow
            label="Reservoir Volume (L)"
            value={Number(props.volume ?? 50)}
            min={5}
            max={2000}
            step={5}
            onChange={(v) => onUpdateProperty(component.id, 'volume', v)}
          />
        )}

        {(component.type === 'throttle' || component.type === 'one_way_flow_control') && (
            <div className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--fs-text-3)]">Throttle Opening</span>
                <span className="font-mono tabular-nums text-[var(--fs-text-1)]">{Number(props.opening ?? 50)}%</span>
              </div>
              <input
                type="range"
                min={5}
                max={100}
                step={5}
                value={Number(props.opening ?? 50)}
                onChange={(e) => onUpdateProperty(component.id, 'opening', Number(e.target.value))}
                className="w-full accent-sky-500 cursor-pointer"
              />
            </div>
        )}

        {(component.type === 'pressure_gauge' || component.type === 'bourdon_gauge') && (
          <NumberRow
            label="Max Scale (bar)"
            value={Number(props.range_max ?? 250)}
            min={5}
            max={1000}
            step={10}
            onChange={(v) => onUpdateProperty(component.id, 'range_max', v)}
          />
        )}

        {VOLTAGE_SOURCE_TYPES.has(component.type) && onChangeComponentType && (
          <FieldRow label="Voltage Source Type">
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  { id: 'dc_supply', label: 'DC Source' },
                  { id: 'battery', label: 'Battery' },
                  { id: 'ac_source', label: 'AC Source' },
                ] as const
              ).map((opt) => {
                const active = component.type === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeComponentType(component.id, opt.id)}
                    className={`px-1.5 py-1 rounded text-[11px] font-medium border transition-colors ${
                      active
                        ? 'bg-[var(--fs-accent)] text-white border-[var(--fs-accent)]'
                        : 'bg-[var(--fs-surface-alt)] text-[var(--fs-text-2)] border-[var(--fs-border-strong)] hover:border-[var(--fs-accent)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </FieldRow>
        )}

        {(component.type === 'dc_supply' || component.type === 'battery' || component.type === 'rail_24v') && (
          <>
            <CheckboxRow
              label="Power On"
              checked={props.running !== false}
              onChange={(v) => onUpdateProperty(component.id, 'running', v)}
            />
            <NumberRow
              label="Voltage (V DC)"
              value={Number(props.voltage ?? 24)}
              min={0}
              max={600}
              step={1}
              onChange={(v) => onUpdateProperty(component.id, 'voltage', v)}
            />
            <div className="flex flex-wrap gap-1">
              {[5, 12, 24, 48, 110].map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => onUpdateProperty(component.id, 'voltage', v)}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums border transition-colors ${
                    Number(props.voltage ?? 24) === v
                      ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] border-[var(--fs-accent)]'
                      : 'bg-[var(--fs-surface-alt)] text-[var(--fs-text-3)] border-[var(--fs-border)] hover:text-[var(--fs-text-1)]'
                  }`}
                >
                  {v}V
                </button>
              ))}
            </div>
          </>
        )}

        {(component.type === 'ac_source' || component.type === 'three_phase_source') && (() => {
          const acVoltage = Number(props.voltage ?? (component.type === 'three_phase_source' ? 400 : 24));
          const acFreq = Math.max(0.5, Number(props.freq_hz ?? 50));
          return (
            <>
              <CheckboxRow
                label="AC Output Enabled"
                checked={props.running !== false}
                onChange={(v) => onUpdateProperty(component.id, 'running', v)}
              />
              <NumberRow
                label="Voltage (V RMS)"
                value={acVoltage}
                min={1}
                max={1000}
                step={1}
                onChange={(v) => onUpdateProperty(component.id, 'voltage', v)}
              />
              <div className="flex flex-wrap gap-1">
                {[12, 24, 120, 230, 400].map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => onUpdateProperty(component.id, 'voltage', v)}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums border transition-colors ${
                      acVoltage === v
                        ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] border-[var(--fs-accent)]'
                        : 'bg-[var(--fs-surface-alt)] text-[var(--fs-text-3)] border-[var(--fs-border)] hover:text-[var(--fs-text-1)]'
                    }`}
                  >
                    {v}V
                  </button>
                ))}
              </div>
              <NumberRow
                label="Frequency (Hz)"
                value={acFreq}
                min={0.5}
                max={400}
                step={1}
                onChange={(v) => onUpdateProperty(component.id, 'freq_hz', v)}
              />
              <div className="flex flex-wrap gap-1">
                {[1, 50, 60, 400].map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => onUpdateProperty(component.id, 'freq_hz', f)}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums border transition-colors ${
                      acFreq === f
                        ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] border-[var(--fs-accent)]'
                        : 'bg-[var(--fs-surface-alt)] text-[var(--fs-text-3)] border-[var(--fs-border)] hover:text-[var(--fs-text-1)]'
                    }`}
                  >
                    {f} Hz
                  </button>
                ))}
              </div>
              {component.type === 'ac_source' && (
                <FieldRow label="Waveform Shape">
                  <select
                    aria-label="Waveform Shape"
                    value={String(props.waveform ?? 'sine')}
                    onChange={(e) => onUpdateProperty(component.id, 'waveform', e.target.value)}
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                  >
                    <option value="sine">Pure Sinewave</option>
                    <option value="square">Square Wave</option>
                    <option value="triangle">Triangle Wave</option>
                  </select>
                </FieldRow>
              )}
            </>
          );
        })()}

        {component.type === 'current_source' && (
          <>
            <CheckboxRow
              label="Loop Enabled"
              checked={props.running !== false}
              onChange={(v) => onUpdateProperty(component.id, 'running', v)}
            />
            <NumberRow
              label="Target Current (A)"
              value={Number(props.current_a ?? 0.02)}
              min={0.001}
              max={20}
              step={0.005}
              onChange={(v) => onUpdateProperty(component.id, 'current_a', v)}
            />
          </>
        )}

        {METER_TYPES.has(component.type) && (
          <>
            {component.type === 'multimeter' && (
              <FieldRow label="Multimeter Selector Mode">
                <select
                  aria-label="Multimeter Mode"
                  value={String(props.meter_mode ?? 'VOLTS')}
                  onChange={(e) => onUpdateProperty(component.id, 'meter_mode', e.target.value)}
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                >
                  <option value="VOLTS">VOLTS (DC/RMS Voltage)</option>
                  <option value="AMPS">AMPS (Series Current Shunt)</option>
                  <option value="OHMS">OHMS (Loop Resistance)</option>
                  <option value="POWER">POWER (Watts Active)</option>
                </select>
              </FieldRow>
            )}
            {component.type === 'voltmeter' && (
              <NumberRow
                label="Full-Scale Range (V)"
                value={Number(props.range_v ?? 500)}
                min={5}
                max={2000}
                step={10}
                onChange={(v) => onUpdateProperty(component.id, 'range_v', v)}
              />
            )}
            {component.type === 'ammeter' && (
              <NumberRow
                label="Full-Scale Range (A)"
                value={Number(props.range_a ?? 20)}
                min={0.1}
                max={500}
                step={1}
                onChange={(v) => onUpdateProperty(component.id, 'range_a', v)}
              />
            )}
            <CheckboxRow
              label="Show Live Waveform on Symbol"
              checked={props.show_mini_graph !== false}
              onChange={(v) => onUpdateProperty(component.id, 'show_mini_graph', v)}
            />
          </>
        )}

        {onOpenInstrumentGraph && (
          <div className="rounded-md border border-sky-500/35 bg-sky-500/10 p-2 space-y-1.5">
            <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-sky-400">
              <span>Signal Waveform, FFT &amp; Graph</span>
              <span className="font-mono text-[9px] text-[var(--fs-text-3)]">Universal Scope</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                data-testid="inspector-plot-in-scope-btn"
                onClick={() => onOpenInstrumentGraph(component.id, 'scope')}
                className="px-2 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-medium inline-flex items-center justify-center gap-1 transition-colors cursor-pointer"
              >
                <AudioWaveform className="w-3.5 h-3.5 shrink-0" />
                <span>Plot Wave</span>
              </button>
              <button
                type="button"
                data-testid="inspector-plot-fft-in-scope-btn"
                onClick={() => onOpenInstrumentGraph(component.id, 'fft')}
                className="px-2 py-1.5 rounded bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-medium inline-flex items-center justify-center gap-1 transition-colors cursor-pointer"
              >
                <Activity className="w-3.5 h-3.5 shrink-0" />
                <span>FFT Spectrum</span>
              </button>
              <button
                type="button"
                data-testid="inspector-open-telemetry-graph-btn"
                onClick={() => onOpenInstrumentGraph(component.id, 'graph')}
                className="px-2 py-1.5 rounded border border-sky-500/40 bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-1)] text-[11px] font-medium inline-flex items-center justify-center gap-1 transition-colors cursor-pointer"
              >
                <Activity className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                <span>Telemetry</span>
              </button>
            </div>
            {isGraphCapableComponent(component.type) && (
              <button
                type="button"
                data-testid="inspector-open-front-panel-btn"
                onClick={() => onOpenInstrumentGraph(component.id, 'panel')}
                className="w-full px-2 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Activity className="w-3.5 h-3.5 shrink-0" />
                <span>Open Instrument Front Panel</span>
              </button>
            )}
          </div>
        )}

        {component.type === 'resistor' && (
          <>
            <NumberRow
              label="Resistance (Ω)"
              value={Number(props.resistance ?? 100)}
              min={0.1}
              max={1000000}
              step={10}
              onChange={(v) => onUpdateProperty(component.id, 'resistance', v)}
            />
            <NumberRow
              label="Power Rating (W)"
              value={Number(props.power_rating_w ?? 5)}
              min={0.1}
              max={5000}
              step={0.5}
              onChange={(v) => onUpdateProperty(component.id, 'power_rating_w', v)}
            />
          </>
        )}

        {component.type === 'potentiometer' && (
          <>
            <NumberRow
              label="Total Resistance (Ω)"
              value={Number(props.resistance ?? 1000)}
              min={10}
              max={1000000}
              step={50}
              onChange={(v) => onUpdateProperty(component.id, 'resistance', v)}
            />
            <div className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--fs-text-3)]">Wiper Position</span>
                <span className="font-mono tabular-nums text-[var(--fs-text-1)]">
                  {Math.round(Number(props.wiper_pct ?? 50))}%
                </span>
              </div>
              <input
                type="range"
                aria-label="Potentiometer Wiper Position"
                min={0}
                max={100}
                step={2}
                value={Number(props.wiper_pct ?? 50)}
                onChange={(e) => onUpdateProperty(component.id, 'wiper_pct', Number(e.target.value))}
                className="w-full accent-sky-500 cursor-pointer"
              />
            </div>
          </>
        )}

        {component.type === 'capacitor' && (
          <>
            <NumberRow
              label="Capacitance (µF)"
              value={Number(props.capacitance_uf ?? 1000)}
              min={0.1}
              max={100000}
              step={50}
              onChange={(v) => onUpdateProperty(component.id, 'capacitance_uf', v)}
            />
            <NumberRow
              label="Rated Voltage (V)"
              value={Number(props.rated_v ?? 50)}
              min={5}
              max={1000}
              step={5}
              onChange={(v) => onUpdateProperty(component.id, 'rated_v', v)}
            />
          </>
        )}

        {component.type === 'inductor' && (
          <NumberRow
            label="Inductance (mH)"
            value={Number(props.inductance_mh ?? 100)}
            min={0.1}
            max={10000}
            step={5}
            onChange={(v) => onUpdateProperty(component.id, 'inductance_mh', v)}
          />
        )}

        {component.type === 'ideal_diode' && (
          <NumberRow
            label="Max Current Rating (A)"
            value={Number(props.max_current_a ?? 20)}
            min={0.1}
            max={500}
            step={1}
            onChange={(v) => onUpdateProperty(component.id, 'max_current_a', v)}
          />
        )}

        {(component.type === 'diode' || component.type === 'schottky_diode') && (
          <NumberRow
            label="Max Current (A)"
            value={Number(props.max_current_a ?? (component.type === 'schottky_diode' ? 15 : 10))}
            min={0.1}
            max={200}
            step={1}
            onChange={(v) => onUpdateProperty(component.id, 'max_current_a', v)}
          />
        )}

        {component.type === 'zener_diode' && (() => {
          const vz = Number(props.vz ?? 5.1);
          return (
            <>
              <NumberRow
                label="Zener Voltage Vz (V)"
                value={vz}
                min={1.0}
                max={200}
                step={0.1}
                onChange={(v) => onUpdateProperty(component.id, 'vz', v)}
              />
              <NumberRow
                label="Max Current (A)"
                value={Number(props.max_current_a ?? 5)}
                min={0.1}
                max={100}
                step={0.5}
                onChange={(v) => onUpdateProperty(component.id, 'max_current_a', v)}
              />
              <div className="flex flex-wrap gap-1">
                {[3.3, 5.1, 12, 24].map((vPreset) => (
                  <button
                    key={vPreset}
                    type="button"
                    onClick={() => onUpdateProperty(component.id, 'vz', vPreset)}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums border transition-colors ${
                      Math.abs(vz - vPreset) < 0.05
                        ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] border-[var(--fs-accent)]'
                        : 'bg-[var(--fs-surface-alt)] text-[var(--fs-text-3)] border-[var(--fs-border)] hover:text-[var(--fs-text-1)]'
                    }`}
                  >
                    {vPreset} V
                  </button>
                ))}
              </div>
            </>
          );
        })()}

        {component.type === 'bridge_rectifier' && (
          <NumberRow
            label="Bridge Drop Vf (V)"
            value={Number(props.vf ?? 1.4)}
            min={0.2}
            max={5}
            step={0.1}
            onChange={(v) => onUpdateProperty(component.id, 'vf', v)}
          />
        )}

        {component.type === 'transformer' && (() => {
          const np = Math.max(1, Number(props.primary_turns ?? 100));
          const ns = Math.max(1, Number(props.secondary_turns ?? 50));
          const presets: Array<{ label: string; np: number; ns: number }> = [
            { label: '10:1 Step-Down', np: 1000, ns: 100 },
            { label: '2:1 Step-Down', np: 100, ns: 50 },
            { label: '1:1 Isolation', np: 100, ns: 100 },
            { label: '1:2 Step-Up', np: 100, ns: 200 },
          ];
          return (
            <>
              <div className="grid grid-cols-2 gap-2">
                <NumberRow
                  label="Primary Turns (Np)"
                  value={np}
                  min={1}
                  max={100000}
                  step={10}
                  onChange={(v) => onUpdateProperty(component.id, 'primary_turns', Math.max(1, Math.round(v)))}
                />
                <NumberRow
                  label="Secondary Turns (Ns)"
                  value={ns}
                  min={1}
                  max={100000}
                  step={10}
                  onChange={(v) => onUpdateProperty(component.id, 'secondary_turns', Math.max(1, Math.round(v)))}
                />
              </div>
              <div className="flex flex-wrap gap-1">
                {presets.map((p) => {
                  const active = np === p.np && ns === p.ns;
                  return (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() =>
                        onUpdateProperties(component.id, {
                          primary_turns: p.np,
                          secondary_turns: p.ns,
                        })
                      }
                      className={`px-1.5 py-0.5 rounded text-[10px] font-mono border transition-colors ${
                        active
                          ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] border-[var(--fs-accent)]'
                          : 'bg-[var(--fs-surface-alt)] text-[var(--fs-text-3)] border-[var(--fs-border)] hover:text-[var(--fs-text-1)]'
                      }`}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
            </>
          );
        })()}

        {(component.type === 'lamp' || component.type === 'led_indicator') && (() => {
          const curColor = String(
            props.color ?? (component.type === 'led_indicator' ? 'emerald' : '#f59e0b')
          );
          const colorSwatches = [
            { id: 'emerald', label: 'Green', hex: '#10b981' },
            { id: 'amber', label: 'Amber', hex: '#f59e0b' },
            { id: 'rose', label: 'Red', hex: '#f43f5e' },
            { id: 'sky', label: 'Blue', hex: '#0ea5e9' },
            { id: 'violet', label: 'Violet', hex: '#8b5cf6' },
            { id: 'white', label: 'White', hex: '#f8fafc' },
          ];
          const pickerHex = curColor.startsWith('#')
            ? curColor
            : colorSwatches.find((s) => s.id === curColor)?.hex ?? '#10b981';

          return (
            <div className="space-y-2">
              <FieldRow label="Indicator Color">
                <div className="flex items-center gap-1.5">
                  <select
                    aria-label="Indicator Color"
                    value={curColor.startsWith('#') ? '__custom__' : curColor}
                    onChange={(e) => {
                      if (e.target.value !== '__custom__') {
                        onUpdateProperty(component.id, 'color', e.target.value);
                      }
                    }}
                    className="flex-1 bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                  >
                    <option value="emerald">Emerald Green</option>
                    <option value="amber">Amber Gold</option>
                    <option value="rose">Safety Red</option>
                    <option value="sky">Pilot Blue</option>
                    <option value="violet">UV / Violet</option>
                    <option value="white">Warm White</option>
                    {curColor.startsWith('#') && <option value="__custom__">Custom ({curColor})</option>}
                  </select>
                  {component.type === 'led_indicator' && (
                    <input
                      type="color"
                      aria-label="Custom LED Color"
                      title="Pick custom LED emission color"
                      value={pickerHex}
                      onChange={(e) => onUpdateProperty(component.id, 'color', e.target.value)}
                      className="w-7 h-7 p-0.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-input)] cursor-pointer shrink-0"
                    />
                  )}
                </div>
              </FieldRow>

              {component.type === 'led_indicator' && (
                <>
                  <div className="flex items-center gap-1.5">
                    {colorSwatches.map((sw) => {
                      const active = curColor.toLowerCase() === sw.id;
                      return (
                        <button
                          key={sw.id}
                          type="button"
                          title={sw.label}
                          aria-label={`LED Color ${sw.label}`}
                          onClick={() => onUpdateProperty(component.id, 'color', sw.id)}
                          className={`w-5 h-5 rounded-full border transition-transform cursor-pointer ${
                            active
                              ? 'border-white scale-110 ring-1 ring-[var(--fs-accent)]'
                              : 'border-black/40 opacity-80 hover:opacity-100'
                          }`}
                          style={{ backgroundColor: sw.hex }}
                        />
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <FieldRow label="Package / Size">
                      <select
                        aria-label="LED Package Size"
                        value={String(props.led_style ?? '5mm')}
                        onChange={(e) => onUpdateProperty(component.id, 'led_style', e.target.value)}
                        className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                      >
                        <option value="3mm">3mm T-1</option>
                        <option value="5mm">5mm T-1 3/4</option>
                        <option value="10mm">10mm Jumbo</option>
                        <option value="panel_22mm">22mm Panel Bezel</option>
                      </select>
                    </FieldRow>

                    <FieldRow label="Display Mode">
                      <select
                        aria-label="LED Display Mode"
                        value={String(props.blink_mode ?? 'steady')}
                        onChange={(e) => onUpdateProperty(component.id, 'blink_mode', e.target.value)}
                        className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                      >
                        <option value="steady">Steady On</option>
                        <option value="blink_1hz">Blink 1 Hz</option>
                        <option value="blink_2hz">Blink 2 Hz</option>
                        <option value="pulse">Smooth Pulse</option>
                      </select>
                    </FieldRow>
                  </div>

                  {simState && (
                    <div className="rounded border border-[var(--fs-border)] bg-[var(--fs-elevated)] px-2 py-1.5 text-[11px] font-mono tabular-nums space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[var(--fs-text-3)]">Brightness</span>
                        <span className={simState.shortCircuit ? 'text-rose-400 font-semibold' : 'text-[var(--fs-text-1)]'}>
                          {Math.round(simState.ledBrightnessPct ?? 0)}% · {((simState.currentA ?? 0) * 1000).toFixed(1)} mA
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[var(--fs-input)] overflow-hidden">
                        <div
                          className={`h-full transition-all ${simState.shortCircuit ? 'bg-rose-500' : 'bg-emerald-400'}`}
                          style={{ width: `${Math.max(0, Math.min(100, simState.ledBrightnessPct ?? 0))}%` }}
                        />
                      </div>
                      {simState.shortCircuit && (
                        <div className="text-[10px] text-rose-400">
                          Overcurrent fault! Current exceeds {Number(props.max_current_ma ?? 20)} mA limit.
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          );
        })()}

        {component.type === 'buzzer' && (
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <NumberRow
                label="Impedance (Ω)"
                value={Number(props.resistance ?? 120)}
                min={8}
                max={2000}
                step={10}
                onChange={(v) => onUpdateProperty(component.id, 'resistance', v)}
              />
              <NumberRow
                label="Tone Freq (Hz)"
                value={Number(props.freq_hz ?? 2400)}
                min={200}
                max={8000}
                step={100}
                onChange={(v) => onUpdateProperty(component.id, 'freq_hz', v)}
              />
            </div>
            <FieldRow label="Alarm Sound Pattern">
              <select
                value={String(props.sound_pattern ?? 'steady')}
                onChange={(e) => onUpdateProperty(component.id, 'sound_pattern', e.target.value)}
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
              >
                <option value="steady">Steady Piezo Tone</option>
                <option value="pulse">Intermittent Pulse (4 Hz)</option>
                <option value="chirp">Double-Chirp Annunciator</option>
                <option value="siren">Emergency Sweep Siren</option>
              </select>
            </FieldRow>
            <button
              type="button"
              onClick={() =>
                soundFX.playBuzzerTest(
                  Number(simState?.freqHz ?? props.freq_hz ?? 2400),
                  String(props.sound_pattern ?? 'steady') as SounderPattern
                )
              }
              className="w-full py-1.5 px-2.5 rounded border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 text-xs font-medium text-amber-300 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Volume2 className="w-3.5 h-3.5" />
              Test Buzzer Audio ({Math.round(Number(simState?.freqHz ?? props.freq_hz ?? 2400))} Hz)
            </button>
          </div>
        )}

        {component.type === 'speaker_8ohm' && (
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <NumberRow
                label="Impedance (Ω)"
                value={Number(props.resistance ?? 8)}
                min={2}
                max={64}
                step={2}
                onChange={(v) => onUpdateProperty(component.id, 'resistance', v)}
              />
              <NumberRow
                label="Tone Freq (Hz)"
                value={Number(props.tone_hz ?? 440)}
                min={40}
                max={8000}
                step={20}
                onChange={(v) => onUpdateProperty(component.id, 'tone_hz', v)}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <FieldRow label="Waveform">
                <select
                  value={String(props.waveform ?? 'triangle')}
                  onChange={(e) => onUpdateProperty(component.id, 'waveform', e.target.value)}
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                >
                  <option value="triangle">Triangle (Warm Cone)</option>
                  <option value="sine">Sine (Pure Tone)</option>
                  <option value="square">Square (MCU PWM / Chime)</option>
                  <option value="sawtooth">Sawtooth (Synth Horn)</option>
                </select>
              </FieldRow>
              <FieldRow label="Pattern">
                <select
                  value={String(props.sound_pattern ?? 'steady')}
                  onChange={(e) => onUpdateProperty(component.id, 'sound_pattern', e.target.value)}
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                >
                  <option value="steady">Continuous</option>
                  <option value="pulse">Pulse Beep</option>
                  <option value="chirp">Chirp Alert</option>
                  <option value="siren">Siren Sweep</option>
                </select>
              </FieldRow>
            </div>
            <button
              type="button"
              onClick={() =>
                soundFX.playSpeakerTest(
                  Number(simState?.freqHz ?? props.tone_hz ?? 440),
                  String(props.waveform ?? 'triangle') as OscillatorType
                )
              }
              className="w-full py-1.5 px-2.5 rounded border border-sky-500/40 bg-sky-500/15 hover:bg-sky-500/25 text-xs font-medium text-sky-300 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Volume2 className="w-3.5 h-3.5" />
              Test Speaker Audio ({Math.round(Number(simState?.freqHz ?? props.tone_hz ?? 440))} Hz)
            </button>

            <MediaInterface
              component={component}
              simState={simState}
              mode="transducer"
              onUpdateProperty={onUpdateProperty}
              onUpdateProperties={onUpdateProperties}
            />
          </div>
        )}

        {component.type === 'microphone_input' && (() => {
          const micStream = audioStreamBus.getMicStream(component.id);
          const isHwLive = soundFX.isLiveMicrophoneActive(component.id) && Boolean(micStream?.hardwareActive);
          return (
            <div className="space-y-2.5" data-testid="microphone-input-controls">
              <div className="flex items-center justify-between text-[10.5px]">
                <span className="text-[var(--fs-text-3)] font-medium">PC Mic Permission</span>
                <span
                  data-testid="mic-permission-badge"
                  className={`font-mono px-1.5 py-0.5 rounded border text-[9.5px] font-semibold ${
                    micPermState.status === 'granted' && isHwLive
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/45'
                      : micPermState.status === 'denied' || micPermState.status === 'unavailable'
                        ? 'bg-rose-500/20 text-rose-300 border-rose-500/45'
                        : micPermState.status === 'requesting'
                          ? 'bg-amber-500/20 text-amber-300 border-amber-500/45'
                          : 'bg-slate-500/20 text-slate-300 border-slate-500/40'
                  }`}
                >
                  {isHwLive ? 'GRANTED · PC MIC ON' : micPermState.status.toUpperCase()}
                </span>
              </div>

              <button
                type="button"
                data-testid="microphone-input-live-btn"
                onClick={async () => {
                  if (isHwLive || Boolean(props.mic_live)) {
                    soundFX.stopLiveMicrophone(component.id);
                    onUpdateProperty(component.id, 'mic_live', false);
                    return;
                  }
                  const res = await soundFX.startLiveMicrophone(
                    component.id,
                    (db) => {
                      onUpdateProperty(component.id, 'sound_db', db);
                    },
                    {
                      sampleRateHz: Number(props.sample_rate_hz ?? 16000),
                      biasV: Number(props.bias_v ?? 2.5),
                      gainDb: Number(props.gain_db ?? 0),
                      busChannel: String(props.bus_channel ?? 'MIC_IN_0'),
                    }
                  );
                  onUpdateProperty(component.id, 'mic_live', res.active);
                }}
                className={`w-full py-2 px-2.5 rounded border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                  isHwLive || Boolean(props.mic_live)
                    ? 'border-emerald-500/60 bg-emerald-500/25 text-emerald-200'
                    : 'border-sky-500/50 bg-sky-500/20 hover:bg-sky-500/30 text-sky-200'
                }`}
              >
                <Mic className="w-3.5 h-3.5" />
                <span>
                  {isHwLive || Boolean(props.mic_live)
                    ? `PC Mic Active (${Math.round(micStream?.levelDb ?? Number(props.sound_db ?? 40))} dB) · Stop`
                    : 'Allow PC Mic & Start Live Audio Stream'}
                </span>
              </button>

              {(micPermState.status === 'denied' || micPermState.status === 'unavailable') && (
                <div
                  data-testid="mic-permission-error-banner"
                  className="text-[10.5px] rounded border border-rose-500/45 bg-rose-500/15 px-2.5 py-1.5 text-rose-200 leading-snug"
                >
                  {micPermState.error ??
                    'Browser blocked microphone access. Allow microphone permission in your browser site settings and retry.'}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <FieldRow label="Sample Rate">
                  <select
                    value={String(props.sample_rate_hz ?? 16000)}
                    onChange={(e) => onUpdateProperty(component.id, 'sample_rate_hz', Number(e.target.value))}
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                  >
                    <option value="8000">8 kHz</option>
                    <option value="16000">16 kHz</option>
                    <option value="22050">22.05 kHz</option>
                    <option value="44100">44.1 kHz</option>
                    <option value="48000">48 kHz</option>
                  </select>
                </FieldRow>
                <NumberRow
                  label="Preamp Gain (dB)"
                  value={Number(props.gain_db ?? 0)}
                  min={-12}
                  max={30}
                  step={1}
                  onChange={(v) => onUpdateProperty(component.id, 'gain_db', v)}
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <NumberRow
                  label="ADC Bias (V)"
                  value={Number(props.bias_v ?? 2.5)}
                  min={0.5}
                  max={3.3}
                  step={0.1}
                  onChange={(v) => onUpdateProperty(component.id, 'bias_v', v)}
                />
                <FieldRow label="Bus Channel">
                  <input
                    type="text"
                    value={String(props.bus_channel ?? 'MIC_IN_0')}
                    onChange={(e) => onUpdateProperty(component.id, 'bus_channel', e.target.value)}
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                  />
                </FieldRow>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-[var(--fs-text-3)]">Manual Test Level (dB SPL)</span>
                  <span className="font-mono tabular-nums text-[var(--fs-accent-text)]">
                    {Math.round(Number(props.sound_db ?? 40))} dB
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Manual Test Level"
                  min={30}
                  max={110}
                  step={1}
                  value={Math.min(110, Math.max(30, Number(props.sound_db ?? 40)))}
                  onChange={(e) => onUpdateProperty(component.id, 'sound_db', Number(e.target.value))}
                  className="w-full accent-sky-500 cursor-pointer"
                />
              </div>

              <div className="text-[10px] text-[var(--fs-text-3)] leading-snug rounded border border-[var(--fs-border)] bg-[var(--fs-input)] px-2 py-1.5">
                Wire <span className="font-mono text-sky-300">OUT</span> or <span className="font-mono text-sky-300">BUS</span> to an MCU pin (e.g. <span className="font-mono">A0</span> / <span className="font-mono">D2</span>) and read live PCM in C++ with <span className="font-mono text-emerald-300">audioRead(A0)</span>, <span className="font-mono text-emerald-300">audioLevel(D2)</span>, or <span className="font-mono text-emerald-300">audioPassthrough(D2, D9)</span>.
              </div>
            </div>
          );
        })()}

        {component.type === 'speaker_output' && (
          <div className="space-y-2" data-testid="speaker-output-controls">
            <div className="grid grid-cols-2 gap-2">
              <NumberRow
                label="Impedance (Ω)"
                value={Number(props.resistance ?? 8)}
                min={2}
                max={64}
                step={2}
                onChange={(v) => onUpdateProperty(component.id, 'resistance', v)}
              />
              <NumberRow
                label="Volume (%)"
                value={Number(props.volume_pct ?? 85)}
                min={0}
                max={150}
                step={5}
                onChange={(v) => onUpdateProperty(component.id, 'volume_pct', v)}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <FieldRow label="Sample Rate">
                <select
                  value={String(props.sample_rate_hz ?? 16000)}
                  onChange={(e) => onUpdateProperty(component.id, 'sample_rate_hz', Number(e.target.value))}
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                >
                  <option value="8000">8 kHz</option>
                  <option value="16000">16 kHz</option>
                  <option value="22050">22.05 kHz</option>
                  <option value="44100">44.1 kHz</option>
                  <option value="48000">48 kHz</option>
                </select>
              </FieldRow>
              <NumberRow
                label="Tone Freq (Hz)"
                value={Number(props.tone_hz ?? 440)}
                min={40}
                max={8000}
                step={20}
                onChange={(v) => onUpdateProperty(component.id, 'tone_hz', v)}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <FieldRow label="Waveform">
                <select
                  value={String(props.waveform ?? 'triangle')}
                  onChange={(e) => onUpdateProperty(component.id, 'waveform', e.target.value)}
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                >
                  <option value="triangle">Triangle (Warm Cone)</option>
                  <option value="sine">Sine (Pure Tone)</option>
                  <option value="square">Square (MCU PWM)</option>
                  <option value="sawtooth">Sawtooth (Synth)</option>
                </select>
              </FieldRow>
              <FieldRow label="Bus Channel">
                <input
                  type="text"
                  value={String(props.bus_channel ?? 'SPK_OUT_0')}
                  onChange={(e) => onUpdateProperty(component.id, 'bus_channel', e.target.value)}
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                />
              </FieldRow>
            </div>
            <button
              type="button"
              onClick={() =>
                soundFX.playSpeakerTest(
                  Number(simState?.freqHz ?? props.tone_hz ?? 440),
                  String(props.waveform ?? 'triangle') as OscillatorType
                )
              }
              className="w-full py-1.5 px-2.5 rounded border border-sky-500/40 bg-sky-500/15 hover:bg-sky-500/25 text-xs font-medium text-sky-300 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Volume2 className="w-3.5 h-3.5" />
              Test Speaker Audio ({Math.round(Number(simState?.freqHz ?? props.tone_hz ?? 440))} Hz)
            </button>

            <MediaInterface
              component={component}
              simState={simState}
              mode="transducer"
              onUpdateProperty={onUpdateProperty}
              onUpdateProperties={onUpdateProperties}
            />
          </div>
        )}

        {component.type === 'circuit_breaker' && (
          <>
            <NumberRow
              label="Trip Current Rating (A)"
              value={Number(props.rating_a ?? 6)}
              min={0.5}
              max={200}
              step={0.5}
              onChange={(v) => onUpdateProperty(component.id, 'rating_a', v)}
            />
            <button
              type="button"
              onClick={() =>
                onUpdateProperties(component.id, {
                  actuated: true,
                  reset_token: Date.now(),
                })
              }
              className="w-full py-1.5 px-2.5 rounded border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-xs font-medium text-emerald-300 cursor-pointer"
            >
              Reset MCB Trip &amp; Close Contact
            </button>
          </>
        )}

        {component.type === 'vfd_drive' && (
          <>
            <CheckboxRow
              label="Auto-Power Logic Stage"
              checked={props.auto_power !== false}
              onChange={(v) => onUpdateProperty(component.id, 'auto_power', v)}
            />
            <div className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--fs-text-3)]">Drive Output Frequency</span>
                <span className="font-mono tabular-nums text-[var(--fs-text-1)]">
                  {Number(props.freq_hz ?? 50).toFixed(1)} Hz
                </span>
              </div>
              <input
                type="range"
                aria-label="VFD Frequency"
                min={1}
                max={120}
                step={1}
                value={Number(props.freq_hz ?? 50)}
                onChange={(e) => onUpdateProperty(component.id, 'freq_hz', Number(e.target.value))}
                className="w-full accent-emerald-500 cursor-pointer"
              />
            </div>
            <NumberRow
              label="Nominal V/f Output (V)"
              value={Number(props.voltage ?? 230)}
              min={12}
              max={690}
              step={5}
              onChange={(v) => onUpdateProperty(component.id, 'voltage', v)}
            />
            {onOpenPowerAnalysis && (
              <button
                type="button"
                data-testid="properties-open-power-fft-btn"
                onClick={onOpenPowerAnalysis}
                className="w-full py-1.5 px-2.5 rounded border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 text-xs font-medium text-amber-300 cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Zap className="w-3.5 h-3.5" />
                <span>Open SPWM Harmonic &amp; FFT Analyzer</span>
              </button>
            )}
          </>
        )}

        {component.type === 'buck_converter' && (
          <NumberRow
            label="Regulated Output (V DC)"
            value={Number(props.v_out ?? 12)}
            min={1.2}
            max={60}
            step={0.5}
            onChange={(v) => onUpdateProperty(component.id, 'v_out', v)}
          />
        )}

        {component.type === 'ssr_module' && (
          <>
            <NumberRow
              label="DC Trigger (V)"
              value={Number(props.trigger_v ?? 3.0)}
              min={1.0}
              max={24}
              step={0.5}
              onChange={(v) => onUpdateProperty(component.id, 'trigger_v', v)}
            />
            <div className="flex flex-wrap gap-1">
              {[
                { v: 2.5, label: '2.5V (3.3V MCU)' },
                { v: 3.0, label: '3.0V (Std SSR)' },
                { v: 4.0, label: '4.0V (5V Logic)' },
                { v: 12.0, label: '12V (PLC)' },
              ].map((preset) => (
                <button
                  key={preset.v}
                  type="button"
                  onClick={() => onUpdateProperty(component.id, 'trigger_v', preset.v)}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums border transition-colors ${
                    Number(props.trigger_v ?? 3.0) === preset.v
                      ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] border-[var(--fs-accent)]'
                      : 'bg-[var(--fs-surface-alt)] text-[var(--fs-text-3)] border-[var(--fs-border)] hover:text-[var(--fs-text-1)]'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </>
        )}

        {component.type === 'lighting_controller' && (
          <div className="space-y-2.5" data-testid="lighting-controller-controls">
            <NumberRow
              label="Brightness (%)"
              value={Number(props.brightness_pct ?? 100)}
              min={0}
              max={100}
              step={5}
              onChange={(v) => onUpdateProperty(component.id, 'brightness_pct', Math.max(0, Math.min(100, v)))}
            />
            <NumberRow
              label="Standalone Supply (V)"
              value={Number(props.supply_v ?? 24)}
              min={3.3}
              max={240}
              step={1}
              onChange={(v) => onUpdateProperty(component.id, 'supply_v', v)}
            />
            <CheckboxRow
              label="Auto-Power Standalone Output"
              checked={props.auto_power !== false}
              onChange={(v) => onUpdateProperty(component.id, 'auto_power', v)}
            />
            {onMasterResetLights && (
              <button
                type="button"
                data-testid="master-reset-lights-btn"
                onClick={onMasterResetLights}
                className="w-full py-1.5 px-2.5 rounded border border-rose-500/45 bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 text-[11px] font-semibold transition-colors cursor-pointer"
              >
                Master Reset All Lights (OFF)
              </button>
            )}
          </div>
        )}

        {LIMIT_SWITCH_TYPES.has(component.type) && (
          <>
            {onChangeComponentType && (
              <FieldRow label="Reed Contact Type">
                <select
                  aria-label="Reed Contact Type"
                  value={component.type}
                  onChange={(e) => onChangeComponentType(component.id, e.target.value)}
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                >
                  <option value="limit_switch_no">Normally Open (NO · a1)</option>
                  <option value="limit_switch_nc">Normally Closed (NC · a0)</option>
                </select>
              </FieldRow>
            )}
            <div className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--fs-text-3)]">Trigger Position</span>
                <span className="font-mono tabular-nums text-[var(--fs-text-1)]">
                  {Math.round(Number(props.trigger_pos ?? 0) * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={Math.round(Number(props.trigger_pos ?? 0) * 100)}
                onChange={(e) => onUpdateProperty(component.id, 'trigger_pos', Number(e.target.value) / 100)}
                className="w-full accent-sky-500 cursor-pointer"
              />
            </div>
          </>
        )}

        {INDUSTRIAL_SENSOR_TYPES.has(component.type) && (() => {
          const nomSn = Math.max(1, Number(props.sensing_range_mm ?? 8));
          const distSliderMax = Math.max(
            component.type === 'optical_sensor' ||
              component.type === 'laser_sensor' ||
              component.type === 'ultrasonic_sensor' ||
              component.type === 'pir_sensor'
              ? Math.max(1000, Math.round(nomSn * 1.5))
              : component.type === 'ir_sensor'
                ? Math.max(300, Math.round(nomSn * 2))
                : Math.max(40, Math.round(nomSn * 2.5)),
            Number(props.target_distance_mm ?? 0)
          );
          const distStep =
            component.type === 'optical_sensor' ||
            component.type === 'laser_sensor' ||
            component.type === 'ultrasonic_sensor' ||
            component.type === 'pir_sensor'
              ? 10
              : 1;
          return (
            <>
              {onChangeComponentType && (
                <FieldRow label="Sensor Type">
                  <select
                    aria-label="Sensor Type"
                    value={component.type}
                    onChange={(e) => onChangeComponentType(component.id, e.target.value)}
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                  >
                    <option value="inductive_sensor">Inductive Proximity</option>
                    <option value="capacitive_sensor">Capacitive Proximity</option>
                    <option value="optical_sensor">Optical Photoelectric</option>
                    <option value="laser_sensor">Laser Precision Distance</option>
                    <option value="ir_sensor">IR Obstacle Sensor (FC-51)</option>
                    <option value="ultrasonic_sensor">Ultrasonic Distance (HC-SR04)</option>
                    <option value="pir_sensor">PIR Motion Sensor (HC-SR501)</option>
                    <option value="ldr_sensor">LDR Photoresistor (Light)</option>
                    <option value="temp_sensor">LM35 / NTC Temperature</option>
                    <option value="hall_sensor">Hall-Effect Magnetic Sensor</option>
                  </select>
                </FieldRow>
              )}
              {component.type === 'ldr_sensor' ? (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <NumberRow
                      label="Light (Lux)"
                      value={Number(props.light_lux ?? 150)}
                      min={0}
                      max={5000}
                      step={10}
                      onChange={(v) => onUpdateProperty(component.id, 'light_lux', v)}
                    />
                    <NumberRow
                      label="Trip (Lux)"
                      value={Number(props.lux_threshold ?? 400)}
                      min={1}
                      max={5000}
                      step={10}
                      onChange={(v) => onUpdateProperty(component.id, 'lux_threshold', v)}
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-[var(--fs-text-3)]">Sweep Ambient Light</span>
                      <span className="font-mono tabular-nums text-[var(--fs-accent-text)]">
                        {Number(props.light_lux ?? 150).toFixed(0)} lx
                      </span>
                    </div>
                    <input
                      type="range"
                      aria-label="Sweep Ambient Light"
                      min={0}
                      max={2000}
                      step={10}
                      value={Math.min(2000, Math.max(0, Number(props.light_lux ?? 150)))}
                      onChange={(e) => onUpdateProperty(component.id, 'light_lux', Number(e.target.value))}
                      className="w-full accent-amber-400 cursor-pointer"
                    />
                  </div>
                </>
              ) : component.type === 'temp_sensor' ? (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <NumberRow
                      label="Temp (°C)"
                      value={Number(props.ambient_temp_c ?? 25)}
                      min={-40}
                      max={150}
                      step={1}
                      onChange={(v) => onUpdateProperty(component.id, 'ambient_temp_c', v)}
                    />
                    <NumberRow
                      label="Trip (°C)"
                      value={Number(props.temp_threshold_c ?? 60)}
                      min={-40}
                      max={150}
                      step={1}
                      onChange={(v) => onUpdateProperty(component.id, 'temp_threshold_c', v)}
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-[var(--fs-text-3)]">Sweep Temperature</span>
                      <span className="font-mono tabular-nums text-[var(--fs-accent-text)]">
                        {Number(props.ambient_temp_c ?? 25).toFixed(1)} °C
                      </span>
                    </div>
                    <input
                      type="range"
                      aria-label="Sweep Temperature"
                      min={-20}
                      max={150}
                      step={1}
                      value={Math.min(150, Math.max(-20, Number(props.ambient_temp_c ?? 25)))}
                      onChange={(e) => onUpdateProperty(component.id, 'ambient_temp_c', Number(e.target.value))}
                      className="w-full accent-rose-500 cursor-pointer"
                    />
                  </div>
                </>
              ) : component.type === 'sound_mic_sensor' ? (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <NumberRow
                      label="Sound (dB SPL)"
                      value={Number(props.sound_db ?? 45)}
                      min={30}
                      max={120}
                      step={1}
                      onChange={(v) => onUpdateProperty(component.id, 'sound_db', v)}
                    />
                    <NumberRow
                      label="Trigger (dB)"
                      value={Number(props.sound_threshold_db ?? 70)}
                      min={35}
                      max={115}
                      step={1}
                      onChange={(v) => onUpdateProperty(component.id, 'sound_threshold_db', v)}
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-[var(--fs-text-3)]">Sweep Acoustic Level</span>
                      <span className="font-mono tabular-nums text-[var(--fs-accent-text)]">
                        {Math.round(Number(props.sound_db ?? 45))} dB SPL
                      </span>
                    </div>
                    <input
                      type="range"
                      aria-label="Sweep Acoustic Level"
                      min={30}
                      max={110}
                      step={1}
                      value={Math.min(110, Math.max(30, Number(props.sound_db ?? 45)))}
                      onChange={(e) => onUpdateProperty(component.id, 'sound_db', Number(e.target.value))}
                      className="w-full accent-sky-500 cursor-pointer"
                    />
                  </div>
                  <button
                    type="button"
                    data-testid="live-mic-toggle-btn"
                    onClick={async () => {
                      const next = !Boolean(props.mic_live);
                      if (next) {
                        const res = await soundFX.startLiveMicrophone(component.id, (db) => {
                          onUpdateProperty(component.id, 'sound_db', db);
                        });
                        if (!res.active) {
                          onUpdateProperty(component.id, 'mic_live', false);
                          return;
                        }
                      } else {
                        soundFX.stopLiveMicrophone(component.id);
                      }
                      onUpdateProperty(component.id, 'mic_live', next);
                    }}
                    className={`w-full py-1.5 px-2.5 rounded border text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      Boolean(props.mic_live)
                        ? 'border-emerald-500/60 bg-emerald-500/25 text-emerald-200'
                        : 'border-sky-500/40 bg-sky-500/15 hover:bg-sky-500/25 text-sky-300'
                    }`}
                  >
                    <Mic className="w-3.5 h-3.5" />
                    <span>
                      {Boolean(props.mic_live)
                        ? `Live Mic Active (${Math.round(Number(props.sound_db ?? 45))} dB) · Stop`
                        : 'Talk to Mic → Stream to Speaker'}
                    </span>
                  </button>
                  {(micPermState.status === 'denied' || micPermState.status === 'unavailable') && (
                    <div
                      data-testid="sound-mic-permission-error"
                      className="text-[10px] rounded border border-rose-500/40 bg-rose-500/15 px-2 py-1 text-rose-200 leading-snug"
                    >
                      {micPermState.error ?? 'Microphone access was blocked by the browser.'}
                    </div>
                  )}
                  <div className="text-[10px] text-[var(--fs-text-3)] leading-snug px-0.5">
                    Want to play an MP3 instead? Select the connected <span className="text-indigo-300 font-medium">8Ω Speaker</span> or <span className="text-indigo-300 font-medium">Arduino</span> and click <span className="font-mono text-indigo-300">Upload MP3 / WAV</span>.
                  </div>
                </>
              ) : (
                <>
                  <NumberRow
                    label="Target Dist (mm)"
                    value={Number(props.target_distance_mm ?? 20)}
                    min={0}
                    max={15000}
                    step={distStep}
                    onChange={(v) => onUpdateProperty(component.id, 'target_distance_mm', v)}
                  />
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-[var(--fs-text-3)]">Sweep Target Distance</span>
                      <span className="font-mono tabular-nums text-[var(--fs-accent-text)]">
                        {Number(props.target_distance_mm ?? 20).toFixed(1)} mm
                      </span>
                    </div>
                    <input
                      type="range"
                      aria-label="Sweep Target Distance"
                      min={0}
                      max={distSliderMax}
                      step={distStep}
                      value={Number(props.target_distance_mm ?? 20)}
                      onChange={(e) => onUpdateProperty(component.id, 'target_distance_mm', Number(e.target.value))}
                      className="w-full accent-emerald-500 cursor-pointer"
                    />
                  </div>
                </>
              )}
              {component.type === 'pir_sensor' && (
                <label className="flex items-center justify-between px-2 py-1.5 rounded bg-[var(--fs-input)] border border-[var(--fs-border)] text-xs cursor-pointer">
                  <span className="text-[var(--fs-text-2)]">Warm-Body Motion Active</span>
                  <input
                    type="checkbox"
                    checked={Boolean(props.motion_detected)}
                    onChange={(e) => onUpdateProperty(component.id, 'motion_detected', e.target.checked)}
                    className="accent-emerald-500"
                  />
                </label>
              )}
              {(component.type === 'laser_sensor' || component.type === 'ultrasonic_sensor') && (
                <NumberRow
                  label="Window Setpoint (mm)"
                  value={Number(props.setpoint_mm ?? (component.type === 'ultrasonic_sensor' ? 300 : 250))}
                  min={5}
                  max={10000}
                  step={10}
                  onChange={(v) => onUpdateProperty(component.id, 'setpoint_mm', v)}
                />
              )}
            </>
          );
        })()}

        {component.type === 'timer' && (
          <NumberRow
            label="On-Delay (seconds)"
            value={Number(props.delay_s ?? 2.0)}
            min={0.2}
            max={30}
            step={0.2}
            onChange={(v) => onUpdateProperty(component.id, 'delay_s', v)}
          />
        )}

        {component.type === 'plc' && (
          <FieldRow label="Program Logic">
            <select
              value={String(props.logic ?? 'AND')}
              onChange={(e) => onUpdateProperty(component.id, 'logic', e.target.value)}
              className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
            >
              <option value="AND">AND (I1 &amp; I2)</option>
              <option value="OR">OR (I1 | I2)</option>
              <option value="XOR">XOR (I1 ^ I2)</option>
            </select>
          </FieldRow>
        )}

        {component.type === 'plc_8i8o' && onOpenPlcEditor && (
          <button
            type="button"
            onClick={() => onOpenPlcEditor(component.id)}
            className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-md text-xs font-semibold bg-[var(--fs-accent-soft)] hover:opacity-90 border border-[var(--fs-accent-border)] text-[var(--fs-accent-text)] transition-colors cursor-pointer"
          >
            <Cpu className="w-3.5 h-3.5" />
            <span>Open PLC Ladder / ST Editor</span>
          </button>
        )}

        {component.type === 'sticky_note' && (
          <div className="space-y-3 pt-2">
            <p className="text-[10px] leading-relaxed text-[var(--fs-text-3)]">
              Click the note once, then edit its title or content here. Double-click the note body to edit on the canvas; press Ctrl+Enter to finish.
            </p>
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-[var(--fs-text-2)]">Note Title</span>
              <input
                type="text"
                value={String(component.properties.title ?? 'Note')}
                onChange={(e) => onUpdateProperty(component.id, 'title', e.target.value)}
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-[var(--fs-text-2)]">Note Content / Warning</span>
              <textarea
                rows={4}
                value={String(component.properties.text ?? '')}
                onChange={(e) => onUpdateProperty(component.id, 'text', e.target.value)}
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1.5 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)] font-mono"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-[var(--fs-text-2)]">Color Theme</span>
              <select
                value={String(component.properties.note_color ?? 'amber')}
                onChange={(e) => onUpdateProperty(component.id, 'note_color', e.target.value)}
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1.5 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
              >
                <option value="amber">Amber Note</option>
                <option value="yellow">Yellow Note</option>
                <option value="cyan">Cyan Note</option>
                <option value="emerald">Emerald Note</option>
                <option value="rose">Rose Note</option>
              </select>
            </label>
          </div>
        )}

        {component.type === 'text_label' && (
          <div className="space-y-3 pt-2">
            <p className="text-[10px] leading-relaxed text-[var(--fs-text-3)]">
              Click the label once, then change its text here. Double-click the label to edit it directly on the canvas.
            </p>
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-[var(--fs-text-2)]">Label Text</span>
              <input
                type="text"
                value={String(component.properties.text ?? '')}
                onChange={(e) => onUpdateProperty(component.id, 'text', e.target.value)}
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)] font-medium"
              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--fs-text-2)]">Font Size (px)</span>
                <input
                  type="number"
                  min={10}
                  max={36}
                  value={Number(component.properties.font_size ?? 14)}
                  onChange={(e) => onUpdateProperty(component.id, 'font_size', Number(e.target.value) || 14)}
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--fs-text-2)]">Text Color</span>
                <input
                  type="color"
                  value={String(component.properties.text_color ?? '#E2E8F0')}
                  onChange={(e) => onUpdateProperty(component.id, 'text_color', e.target.value)}
                  className="w-full h-7 bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1 cursor-pointer"
                />
              </label>
            </div>
          </div>
        )}

        {MCU_TYPES.has(component.type) && (() => {
          const spec = getMcuBoardSpec(component.type);
          if (!spec) return null;
          const mcuMode = String(props.mode ?? 'follow');
          const fwFile = String(props.firmware_filename ?? 'sketch.ino');
          const fwRev = Number(props.firmware_revision ?? 1);
          const fwErrors = simState?.mcuFirmwareErrors ?? [];
          const serialLines = simState?.mcuConsole ?? [];
          return (
            <div className="space-y-2.5">
              <div className="rounded border border-[var(--fs-border)] bg-[var(--fs-elevated)] px-2 py-1.5 text-[11px] space-y-0.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[var(--fs-text-1)]">{spec.modelName}</span>
                  <span className="font-mono text-[10px] text-[var(--fs-accent-text)]">{spec.logicVoltage}V Logic</span>
                </div>
                <div className="text-[10px] font-mono text-[var(--fs-text-3)]">
                  {spec.architecture} · {spec.clockMhz} MHz
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                {onOpenMcuIde && (
                  <button
                    type="button"
                    onClick={() => onOpenMcuIde(component.id)}
                    className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <FileCode2 className="w-3.5 h-3.5" />
                    <span>Open Code IDE &amp; Upload Firmware</span>
                  </button>
                )}
                {onOpenHardwareLab && (
                  <button
                    type="button"
                    onClick={() => onOpenHardwareLab(component.id)}
                    className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded border border-emerald-500/45 bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-200 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Usb className="w-3.5 h-3.5 text-emerald-300" />
                    <span>Open Hardware Lab / Flash USB</span>
                  </button>
                )}
              </div>

              {(component.type.startsWith('esp32') || component.type.startsWith('esp8266') || component.type === 'rpi_pico_w') && (
                <div className="rounded-md border border-sky-500/40 bg-sky-950/25 p-2.5 space-y-2 text-[11px]">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-sky-300">
                      Wi-Fi &amp; {component.type === 'esp32_cam' ? 'ESP32-CAM Vision' : 'Network'} Diagnostics
                    </span>
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                      {props.wifi_connected !== false ? '802.11n CONNECTED' : 'OFFLINE'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 text-[10px] font-mono text-slate-300">
                    <div className="bg-black/30 px-2 py-1 rounded border border-white/10">
                      SSID: {String(props.wifi_ssid ?? 'MechaSim_Lab_5G')}
                    </div>
                    <div className="bg-black/30 px-2 py-1 rounded border border-white/10">
                      IP: {String(props.wifi_ip ?? '192.168.1.142')}
                    </div>
                    <div className="bg-black/30 px-2 py-1 rounded border border-white/10">
                      RSSI: {Number(props.wifi_rssi ?? -48)} dBm
                    </div>
                    <div className="bg-black/30 px-2 py-1 rounded border border-white/10">
                      Ping: {props.wifi_ping_ms ? `${props.wifi_ping_ms} ms (OK)` : '12 ms (OK)'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateProperty(
                          component.id,
                          'wifi_ping_ms',
                          Math.floor(8 + Math.random() * 14)
                        )
                      }
                      className="flex-1 py-1 px-2 rounded bg-sky-600/30 hover:bg-sky-600/45 border border-sky-500/50 text-sky-200 font-medium cursor-pointer"
                    >
                      Test Wi-Fi Ping &amp; HTTP
                    </button>
                    {component.type === 'esp32_cam' && (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateProperty(
                            component.id,
                            'cam_frame_seq',
                            Number(props.cam_frame_seq ?? 0) + 1
                          )
                        }
                        className="flex-1 py-1 px-2 rounded bg-amber-600/30 hover:bg-amber-600/45 border border-amber-500/50 text-amber-200 font-medium cursor-pointer"
                      >
                        Capture OV2640 Frame
                      </button>
                    )}
                  </div>
                  {component.type === 'esp32_cam' && (
                    <Esp32CamInspectorFeed
                      simRunning={simRunning}
                      frameSeqOffset={Number(props.cam_frame_seq ?? 0)}
                      onOpenHardwareLab={
                        onOpenHardwareLab ? () => onOpenHardwareLab(component.id) : undefined
                      }
                    />
                  )}
                </div>
              )}

              {simState?.brownout && (
                <div className="flex items-center gap-1.5 px-2 py-1.5 rounded border border-rose-500/50 bg-rose-500/15 text-[11px] font-medium text-rose-200">
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                  <span>
                    Brownout reset: core rail {(simState.voltage ?? 0).toFixed(2)}V below{' '}
                    {(spec.logicVoltage * 0.72).toFixed(2)}V threshold
                  </span>
                </div>
              )}

              <CheckboxRow
                label="USB / Onboard Regulator Power"
                checked={props.auto_power !== false}
                onChange={(v) => onUpdateProperty(component.id, 'auto_power', v)}
              />

              <FieldRow label="Firmware Behavior Mode">
                <select
                  aria-label="MCU Firmware Behavior Mode"
                  value={mcuMode}
                  onChange={(e) => onUpdateProperty(component.id, 'mode', e.target.value)}
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                >
                  <option value="firmware">Uploaded C++ / Arduino Firmware</option>
                  <option value="follow">Direct Mirror (IN -&gt; OUT)</option>
                  <option value="latch">Start / Stop Latch (IN0 Set · IN1 Reset)</option>
                  <option value="toggle">Rising-Edge Toggle (Flip-Flop)</option>
                  <option value="timer">On-Delay Timer (IN0 -&gt; OUT0)</option>
                  <option value="blink">Square-Wave Blink / Clock</option>
                  <option value="script">Custom Pin Rules Script</option>
                </select>
              </FieldRow>

              {mcuMode === 'firmware' && (
                <div className="rounded border border-[var(--fs-border)] bg-[var(--fs-elevated)] px-2 py-1.5 text-[10px] font-mono space-y-1">
                  <div className="flex items-center justify-between text-[var(--fs-text-2)]">
                    <span>{fwFile}</span>
                    <span className="text-cyan-400">rev #{fwRev}</span>
                  </div>
                  <div className="flex items-center justify-between text-[var(--fs-text-3)] tabular-nums">
                    <span>
                      {simState?.mcuMemory?.phase ?? 'IDLE'} · {simState?.mcuMemory?.segment ?? 'SETUP'}[{simState?.mcuMemory?.pc ?? 0}]
                    </span>
                    <span className="text-cyan-300">{simState?.mcuMemory?.cycleCount ?? 0} cyc</span>
                  </div>
                  {fwErrors.length > 0 ? (
                    <div className="text-rose-400">
                      Compile error L{fwErrors[0].line}: {fwErrors[0].message}
                    </div>
                  ) : serialLines.length > 0 ? (
                    <div className="text-emerald-300 truncate">
                      &gt; {serialLines[serialLines.length - 1]}
                    </div>
                  ) : (
                    <div className="text-[var(--fs-text-4)]">C++ firmware compiled &amp; flashed.</div>
                  )}
                </div>
              )}

              {mcuMode === 'timer' && (
                <NumberRow
                  label="Timer Delay (s)"
                  value={Number(props.delay_s ?? 1.5)}
                  min={0.1}
                  max={60}
                  step={0.1}
                  onChange={(v) => onUpdateProperty(component.id, 'delay_s', v)}
                />
              )}

              {mcuMode === 'blink' && (
                <NumberRow
                  label="Blink Frequency (Hz)"
                  value={Number(props.blink_hz ?? 1.0)}
                  min={0.2}
                  max={20}
                  step={0.2}
                  onChange={(v) => onUpdateProperty(component.id, 'blink_hz', v)}
                />
              )}

              {mcuMode === 'script' && (
                <FieldRow label="Pin Logic Rules (AND / OR / NOT / TON / BLINK)">
                  <textarea
                    rows={5}
                    value={String(props.program ?? spec.defaultProgram)}
                    onChange={(e) => onUpdateProperty(component.id, 'program', e.target.value)}
                    spellCheck={false}
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1.5 text-[11px] font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                  />
                </FieldRow>
              )}

              <MediaInterface
                component={component}
                simState={simState}
                gpioPins={spec.gpioPins}
                mode="mcu"
                onUpdateProperty={onUpdateProperty}
                onUpdateProperties={onUpdateProperties}
              />

            </div>
          );
        })()}

        {component.type === 'relay_module' && (
          <div className="space-y-2">
            <CheckboxRow
              label="Auto-Power Logic Stage (VCC)"
              checked={props.auto_power !== false}
              onChange={(v) => onUpdateProperty(component.id, 'auto_power', v)}
            />
            <FieldRow label="Opto Trigger Polarity">
              <select
                aria-label="Relay Trigger Polarity"
                value={String(props.trigger_level ?? 'HIGH')}
                onChange={(e) => onUpdateProperty(component.id, 'trigger_level', e.target.value)}
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
              >
                <option value="HIGH">Active HIGH (&ge; 2.0V · MCU/PLC)</option>
                <option value="LOW">Active LOW (&le; 1.0V Sink)</option>
              </select>
            </FieldRow>
            <div className="grid grid-cols-2 gap-1.5 pt-1">
              {(['K1', 'K2'] as const).map((ch) => {
                const on = Boolean(simState?.plcOutputs?.[ch]);
                return (
                  <div
                    key={ch}
                    className={`flex items-center justify-between px-2 py-1 rounded border text-[11px] font-mono ${
                      on
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                        : 'bg-[var(--fs-elevated)] border-[var(--fs-border)] text-[var(--fs-text-3)]'
                    }`}
                  >
                    <span>{ch}</span>
                    <span>{on ? 'CLOSED' : 'OPEN'}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {(component.type === 'solenoid' || component.type === 'relay') && (
          <NumberRow
            label="Load Resistance (Ω)"
            value={Number(props.resistance ?? (component.type === 'solenoid' ? 24 : 120))}
            min={1}
            max={10000}
            step={1}
            onChange={(v) => onUpdateProperty(component.id, 'resistance', v)}
          />
        )}

        {component.type === 'fuse' && (
          <NumberRow
            label="Fuse Rating (A)"
            value={Number(props.rating_a ?? 5)}
            min={0.5}
            max={100}
            step={0.5}
            onChange={(v) => onUpdateProperty(component.id, 'rating_a', v)}
          />
        )}

        {component.type === 'logic_state' && (
          <div className="space-y-2">
            <FieldRow label="Logic HIGH Output Level">
              <select
                value={Number(props.high_v ?? 5)}
                onChange={(e) => onUpdateProperty(component.id, 'high_v', Number(e.target.value))}
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
              >
                <option value={3.3}>3.3 V (CMOS / ESP / STM32)</option>
                <option value={5}>5.0 V (TTL / Arduino)</option>
                <option value={12}>12.0 V (12V Logic)</option>
                <option value={24}>24.0 V (PLC Industrial)</option>
              </select>
            </FieldRow>
            <button
              type="button"
              onClick={() => onUpdateProperty(component.id, 'actuated', !Boolean(props.actuated))}
              className={`w-full py-1.5 rounded text-xs font-mono font-semibold border transition-colors cursor-pointer ${
                Boolean(props.actuated)
                  ? 'bg-red-500/20 border-red-500/50 text-red-200 hover:bg-red-500/30'
                  : 'bg-[var(--fs-elevated)] border-[var(--fs-border-strong)] text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated-hover)]'
              }`}
            >
              State: {Boolean(props.actuated) ? `1 (HIGH ${Number(props.high_v ?? 5)}V)` : '0 (LOW 0V)'} — Toggle
            </button>
          </div>
        )}

        {component.type === 'logic_probe' && (
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <NumberRow
                label="HIGH Threshold (V)"
                value={Number(props.threshold_v ?? 2.0)}
                min={0.5}
                max={20}
                step={0.1}
                onChange={(v) => onUpdateProperty(component.id, 'threshold_v', v)}
              />
              <NumberRow
                label="LOW Max (V)"
                value={Number(props.low_max_v ?? 0.8)}
                min={0.1}
                max={5}
                step={0.1}
                onChange={(v) => onUpdateProperty(component.id, 'low_max_v', v)}
              />
            </div>
            <div className="rounded border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] px-2.5 py-1.5 text-xs font-mono tabular-nums flex items-center justify-between">
              <span className="text-[var(--fs-text-3)]">Probe State</span>
              <span className="font-bold text-[var(--fs-text-1)]">
                {simState?.open ? '? Hi-Z' : simState?.logicOut ? '1 (HIGH)' : '0 (LOW)'}
              </span>
            </div>
          </div>
        )}

        {component.type === 'clock_generator' && (
          <div className="space-y-2">
            <CheckboxRow
              label="Clock Oscillator Enabled"
              checked={props.running !== false}
              onChange={(v) => onUpdateProperty(component.id, 'running', v)}
            />
            <div className="grid grid-cols-2 gap-2">
              <NumberRow
                label="Frequency (Hz)"
                value={Number(props.freq_hz ?? 2)}
                min={0.1}
                max={50}
                step={0.5}
                onChange={(v) => onUpdateProperty(component.id, 'freq_hz', v)}
              />
              <NumberRow
                label="Amplitude (V)"
                value={Number(props.voltage ?? 5)}
                min={1.8}
                max={24}
                step={0.1}
                onChange={(v) => onUpdateProperty(component.id, 'voltage', v)}
              />
            </div>
            <NumberRow
              label="Duty Cycle (%)"
              value={Number(props.duty_pct ?? 50)}
              min={5}
              max={95}
              step={5}
              onChange={(v) => onUpdateProperty(component.id, 'duty_pct', v)}
            />
          </div>
        )}

        {component.type === 'npn_transistor' && (
          <div className="space-y-2">
            <NumberRow
              label="Max Ic (A)"
              value={Number(props.max_current_a ?? 2)}
              min={0.1}
              max={50}
              step={0.5}
              onChange={(v) => onUpdateProperty(component.id, 'max_current_a', v)}
            />
            <div className="rounded border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] px-2 py-1 text-[11px] font-mono tabular-nums flex items-center justify-between">
              <span className="text-[var(--fs-text-3)]">Conduction</span>
              <span className={simState?.actuated ? 'text-emerald-400 font-semibold' : 'text-[var(--fs-text-3)]'}>
                {simState?.actuated ? 'SATURATED (ON)' : 'CUTOFF (OFF)'}
              </span>
            </div>
          </div>
        )}

        {component.type === 'nmos_fet' && (
          <div className="space-y-2">
            <NumberRow
              label="Max Drain Current Id (A)"
              value={Number(props.max_current_a ?? 10)}
              min={0.5}
              max={100}
              step={1}
              onChange={(v) => onUpdateProperty(component.id, 'max_current_a', v)}
            />
            <div className="rounded border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] px-2 py-1 text-[11px] font-mono tabular-nums flex items-center justify-between">
              <span className="text-[var(--fs-text-3)]">MOSFET Channel</span>
              <span className={simState?.actuated ? 'text-sky-400 font-semibold' : 'text-[var(--fs-text-3)]'}>
                {simState?.actuated ? 'ENHANCED (ON)' : 'BLOCKED (OFF)'}
              </span>
            </div>
          </div>
        )}

        {component.type === 'optocoupler' && (
          <div className="rounded border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] px-2 py-1 text-[11px] font-mono tabular-nums flex items-center justify-between">
            <span className="text-[var(--fs-text-3)]">Isolated Output</span>
            <span className={simState?.actuated ? 'text-emerald-400 font-semibold' : 'text-[var(--fs-text-3)]'}>
              {simState?.actuated ? 'COUPLED (ON)' : 'ISOLATED (OFF)'}
            </span>
          </div>
        )}

        {component.type === 'dc_motor' && (
          <div className="space-y-2">
            <NumberRow
              label="Rated Voltage (V)"
              value={Number(props.rated_v ?? 12)}
              min={1}
              max={48}
              step={1}
              onChange={(v) => onUpdateProperty(component.id, 'rated_v', v)}
            />
            <NumberRow
              label="No-Load Speed (RPM)"
              value={Number(props.max_rpm ?? 3000)}
              min={100}
              max={20000}
              step={100}
              onChange={(v) => onUpdateProperty(component.id, 'max_rpm', v)}
            />
            <div className="rounded border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] px-2 py-1.5 text-[11px] font-mono tabular-nums flex items-center justify-between">
              <span className="text-[var(--fs-text-3)]">Shaft Speed</span>
              <span className={simState?.energized ? 'text-amber-300 font-semibold' : 'text-[var(--fs-text-3)]'}>
                {Math.round(simState?.speed ?? 0)} RPM ({(simState?.speed ?? 0) >= 0 ? 'CW' : 'CCW'})
              </span>
            </div>
          </div>
        )}

        {component.type === 'servo_motor' && (
          <div className="space-y-2">
            <CheckboxRow
              label="Auto-Power VCC (5V Internal)"
              checked={props.auto_power !== false}
              onChange={(v) => onUpdateProperty(component.id, 'auto_power', v)}
            />
            <FieldRow label="PWM Logic Reference">
              <select
                value={Number(props.logic_v ?? 5)}
                onChange={(e) => onUpdateProperty(component.id, 'logic_v', Number(e.target.value))}
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
              >
                <option value={5}>5.0 V (Arduino AVR)</option>
                <option value={3.3}>3.3 V (ESP32 / STM32 / Pico)</option>
              </select>
            </FieldRow>
            <div className="grid grid-cols-2 gap-2">
              <NumberRow
                label="Min Angle (°)"
                value={Number(props.min_angle ?? 0)}
                min={0}
                max={90}
                step={5}
                onChange={(v) => onUpdateProperty(component.id, 'min_angle', v)}
              />
              <NumberRow
                label="Max Angle (°)"
                value={Number(props.max_angle ?? 180)}
                min={90}
                max={360}
                step={5}
                onChange={(v) => onUpdateProperty(component.id, 'max_angle', v)}
              />
            </div>
            <div className="rounded border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] px-2 py-1.5 text-[11px] font-mono tabular-nums flex items-center justify-between">
              <span className="text-[var(--fs-text-3)]">Horn Position</span>
              <span className="text-sky-300 font-semibold">{(simState?.angle ?? 90).toFixed(1)}°</span>
            </div>
          </div>
        )}

        {component.type === 'seven_seg' && (
          <div className="space-y-2">
            <FieldRow label="LED Segment Color">
              <select
                value={String(props.color ?? 'red')}
                onChange={(e) => onUpdateProperty(component.id, 'color', e.target.value)}
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
              >
                <option value="red">Red (Classic Proteus)</option>
                <option value="emerald">Emerald Green</option>
                <option value="amber">Amber Gold</option>
                <option value="sky">Ice Blue</option>
              </select>
            </FieldRow>
            <NumberRow
              label="Preview Digit (-1=Pins)"
              value={Number(props.manual_digit ?? -1)}
              min={-1}
              max={15}
              step={1}
              onChange={(v) => onUpdateProperty(component.id, 'manual_digit', v)}
            />
            <div className="rounded border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] px-2 py-1.5 text-[11px] font-mono tabular-nums flex items-center justify-between">
              <span className="text-[var(--fs-text-3)]">Decoded BCD/Hex</span>
              <span className="text-red-300 font-semibold">
                {Math.max(0, Math.min(15, Math.floor(simState?.count ?? 0))).toString(16).toUpperCase()} ({simState?.count ?? 0})
              </span>
            </div>
          </div>
        )}

        {component.type === 'lcd_16x2' && (
          <div className="space-y-2">
            <CheckboxRow
              label="Auto-Power Backlight (5V)"
              checked={props.auto_power !== false}
              onChange={(v) => onUpdateProperty(component.id, 'auto_power', v)}
            />
            <FieldRow label="Backlight Style">
              <select
                value={String(props.backlight_color ?? 'green')}
                onChange={(e) => onUpdateProperty(component.id, 'backlight_color', e.target.value)}
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
              >
                <option value="green">Yellow-Green (LM016L)</option>
                <option value="blue">Blue White-Text (HD44780)</option>
              </select>
            </FieldRow>
            <FieldRow label="Default Row 1 (16 chars)">
              <input
                type="text"
                maxLength={16}
                value={String(props.line1 ?? 'MechaSim')}
                onChange={(e) => onUpdateProperty(component.id, 'line1', e.target.value)}
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
              />
            </FieldRow>
            <FieldRow label="Default Row 2 (16 chars)">
              <input
                type="text"
                maxLength={16}
                value={String(props.line2 ?? 'Ready 5.0V')}
                onChange={(e) => onUpdateProperty(component.id, 'line2', e.target.value)}
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
              />
            </FieldRow>
            {simState?.displayLines && (
              <div className="rounded border border-emerald-500/40 bg-[#0d1f12] px-2.5 py-2 font-mono text-xs text-lime-300 space-y-0.5">
                <div className="text-[10px] uppercase tracking-wider text-emerald-400/80 mb-1">
                  Live MCU Screen Output
                </div>
                <div className="whitespace-pre">{(simState.displayLines[0] ?? '').padEnd(16, ' ')}</div>
                <div className="whitespace-pre">{(simState.displayLines[1] ?? '').padEnd(16, ' ')}</div>
              </div>
            )}
          </div>
        )}

        {component.type === 'oled_ssd1306' && (
          <div className="space-y-2">
            <CheckboxRow
              label="Auto-Power Logic (3.3V)"
              checked={props.auto_power !== false}
              onChange={(v) => onUpdateProperty(component.id, 'auto_power', v)}
            />
            <FieldRow label="Header Title (Row 1)">
              <input
                type="text"
                maxLength={21}
                value={String(props.title ?? 'OLED 128x64')}
                onChange={(e) => onUpdateProperty(component.id, 'title', e.target.value)}
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
              />
            </FieldRow>
            <FieldRow label="Status Line (Row 2)">
              <input
                type="text"
                maxLength={21}
                value={String(props.message ?? 'I2C: 0x3C Ready')}
                onChange={(e) => onUpdateProperty(component.id, 'message', e.target.value)}
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
              />
            </FieldRow>
            {simState?.displayLines && (
              <div className="rounded border border-sky-500/40 bg-[#09131f] px-2.5 py-2 font-mono text-xs text-sky-200 space-y-0.5">
                <div className="text-[10px] uppercase tracking-wider text-sky-400/80 mb-1">
                  Live I²C OLED 128×64 Output
                </div>
                {simState.displayLines.slice(0, 4).map((ln, idx) => (
                  <div key={idx} className={`whitespace-pre ${idx === 0 ? 'text-sky-300 font-semibold' : ''}`}>
                    {ln}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {!simRunning && INTERACTIVE_SWITCH_TYPES.has(component.type) && (
          <p className="text-[11px] text-[var(--fs-text-3)] leading-relaxed">
            {component.type === 'estop_nc'
              ? 'Normally-closed latching emergency stop. Use the button above or select Actuate (A) and click it once to press or twist-reset.'
              : component.type === 'switch_push_nc'
                ? 'Normally-closed pushbutton contact. Opens the circuit while actuated.'
                : 'Manual electrical contact. Use the toggle button above or select Actuate (A) and click it once to change state.'}
          </p>
        )}

        {/* Multisim Virtual Instruments, Analog ICs, SPICE Sources, Power Semis & Mixed-Signal ICs */}
        {component.type === 'function_generator' && (
          <>
            <FieldRow label="Waveform">
              <select
                value={String(props.waveform ?? 'sine')}
                onChange={(e) => onUpdateProperty(component.id, 'waveform', e.target.value)}
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
              >
                <option value="sine">Sine Wave</option>
                <option value="square">Square Wave</option>
                <option value="triangle">Triangle Wave</option>
                <option value="sawtooth">Sawtooth Ramp</option>
              </select>
            </FieldRow>
            <NumberRow
              label="Frequency (Hz)"
              value={Number(props.freq_hz ?? 2)}
              min={0.1}
              max={100000}
              step={0.5}
              onChange={(v) => onUpdateProperty(component.id, 'freq_hz', v)}
            />
            <NumberRow
              label="Amplitude (Vpk)"
              value={Number(props.amplitude_v ?? 5)}
              min={0.1}
              max={100}
              step={0.5}
              onChange={(v) => onUpdateProperty(component.id, 'amplitude_v', v)}
            />
            <NumberRow
              label="DC Offset (V)"
              value={Number(props.offset_v ?? 0)}
              min={-50}
              max={50}
              step={0.5}
              onChange={(v) => onUpdateProperty(component.id, 'offset_v', v)}
            />
            <NumberRow
              label="Duty Cycle (%)"
              value={Number(props.duty_pct ?? 50)}
              min={5}
              max={95}
              step={5}
              onChange={(v) => onUpdateProperty(component.id, 'duty_pct', v)}
            />
          </>
        )}

        {component.type === 'oscilloscope_2ch' && (
          <>
            <NumberRow
              label="Timebase (ms/div)"
              value={Number(props.timebase_ms ?? 10)}
              min={0.1}
              max={1000}
              step={1}
              onChange={(v) => onUpdateProperty(component.id, 'timebase_ms', v)}
            />
            <NumberRow
              label="CH1 Scale (V/div)"
              value={Number(props.ch1_scale_v ?? 5)}
              min={0.1}
              max={100}
              step={0.5}
              onChange={(v) => onUpdateProperty(component.id, 'ch1_scale_v', v)}
            />
            <NumberRow
              label="CH2 Scale (V/div)"
              value={Number(props.ch2_scale_v ?? 5)}
              min={0.1}
              max={100}
              step={0.5}
              onChange={(v) => onUpdateProperty(component.id, 'ch2_scale_v', v)}
            />
            <NumberRow
              label="Trigger Level (V)"
              value={Number(props.trig_level_v ?? 1)}
              min={-50}
              max={50}
              step={0.5}
              onChange={(v) => onUpdateProperty(component.id, 'trig_level_v', v)}
            />
          </>
        )}

        {component.type === 'bode_plotter' && (
          <>
            <FieldRow label="Plot Mode">
              <select
                value={String(props.mode ?? 'magnitude')}
                onChange={(e) => onUpdateProperty(component.id, 'mode', e.target.value)}
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
              >
                <option value="magnitude">Magnitude (dB)</option>
                <option value="phase">Phase (deg)</option>
              </select>
            </FieldRow>
            <NumberRow
              label="Start Freq (Hz)"
              value={Number(props.f_start_hz ?? 1)}
              min={0.1}
              max={100000}
              step={1}
              onChange={(v) => onUpdateProperty(component.id, 'f_start_hz', v)}
            />
            <NumberRow
              label="Stop Freq (Hz)"
              value={Number(props.f_stop_hz ?? 100000)}
              min={1}
              max={10000000}
              step={100}
              onChange={(v) => onUpdateProperty(component.id, 'f_stop_hz', v)}
            />
          </>
        )}

        {component.type === 'logic_analyzer' && (
          <NumberRow
            label="Logic Threshold (V)"
            value={Number(props.threshold_v ?? 2.0)}
            min={0.5}
            max={12}
            step={0.1}
            onChange={(v) => onUpdateProperty(component.id, 'threshold_v', v)}
          />
        )}

        {component.type === 'word_generator' && (
          <>
            <FieldRow label="Pattern Mode">
              <select
                value={String(props.mode ?? 'counter')}
                onChange={(e) => onUpdateProperty(component.id, 'mode', e.target.value)}
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
              >
                <option value="counter">Up Counter (0..F)</option>
                <option value="shift">Shift Ring</option>
                <option value="static">Static Hex Word</option>
              </select>
            </FieldRow>
            <FieldRow label="Hex Word (0–F)">
              <input
                type="text"
                maxLength={2}
                value={String(props.pattern_hex ?? 'A')}
                onChange={(e) =>
                  onUpdateProperty(component.id, 'pattern_hex', e.target.value.toUpperCase())
                }
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
              />
            </FieldRow>
            <NumberRow
              label="Clock Rate (Hz)"
              value={Number(props.freq_hz ?? 1)}
              min={0.1}
              max={1000}
              step={0.5}
              onChange={(v) => onUpdateProperty(component.id, 'freq_hz', v)}
            />
            <NumberRow
              label="Logic HIGH (V)"
              value={Number(props.voltage ?? 5)}
              min={1.8}
              max={24}
              step={0.1}
              onChange={(v) => onUpdateProperty(component.id, 'voltage', v)}
            />
          </>
        )}

        {component.type === 'frequency_counter' && (
          <NumberRow
            label="Trigger Level (V)"
            value={Number(props.trigger_v ?? 0.5)}
            min={-20}
            max={20}
            step={0.1}
            onChange={(v) => onUpdateProperty(component.id, 'trigger_v', v)}
          />
        )}

        {(component.type === 'voltage_probe' || component.type === 'current_probe') && (
          <FieldRow label="Probe Tag">
            <input
              type="text"
              maxLength={8}
              value={String(props.label ?? (component.type === 'voltage_probe' ? 'V1' : 'I1'))}
              onChange={(e) => onUpdateProperty(component.id, 'label', e.target.value)}
              className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
            />
          </FieldRow>
        )}

        {component.type === 'opamp_741' && (
          <>
            <FieldRow label="Topology Mode">
              <select
                value={String(props.mode ?? 'amplifier')}
                onChange={(e) => onUpdateProperty(component.id, 'mode', e.target.value)}
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
              >
                <option value="amplifier">Differential Amplifier</option>
                <option value="follower">Unity Voltage Follower</option>
                <option value="comparator">Open-Loop Comparator</option>
              </select>
            </FieldRow>
            <NumberRow
              label="Closed-Loop Gain (V/V)"
              value={Number(props.gain ?? 10)}
              min={0.1}
              max={10000}
              step={1}
              onChange={(v) => onUpdateProperty(component.id, 'gain', v)}
            />
          </>
        )}

        {component.type === 'comparator_lm339' && (
          <NumberRow
            label="Hysteresis (V)"
            value={Number(props.hysteresis_v ?? 0.05)}
            min={0}
            max={2}
            step={0.01}
            onChange={(v) => onUpdateProperty(component.id, 'hysteresis_v', v)}
          />
        )}

        {component.type === 'inst_amp_ina128' && (
          <>
            <NumberRow
              label="Gain Resistor Rg (Ω)"
              value={Number(props.rg_ohm ?? 5000)}
              min={50}
              max={500000}
              step={100}
              onChange={(v) => onUpdateProperty(component.id, 'rg_ohm', v)}
            />
            <div className="text-[11px] font-mono text-[var(--fs-text-4)]">
              Computed Gain G = 1 + 50kΩ/Rg = {(1 + 50000 / Math.max(50, Number(props.rg_ohm ?? 5000))).toFixed(2)}×
            </div>
          </>
        )}

        {component.type === 'vcvs_source' && (
          <NumberRow
            label="Voltage Gain E (V/V)"
            value={Number(props.gain ?? 2.0)}
            min={-1000}
            max={1000}
            step={0.5}
            onChange={(v) => onUpdateProperty(component.id, 'gain', v)}
          />
        )}

        {component.type === 'vccs_source' && (
          <NumberRow
            label="Transconductance gm (S)"
            value={Number(props.gm ?? 0.01)}
            min={0.0001}
            max={10}
            step={0.005}
            onChange={(v) => onUpdateProperty(component.id, 'gm', v)}
          />
        )}

        {component.type === 'ccvs_source' && (
          <NumberRow
            label="Transresistance Rm (Ω)"
            value={Number(props.rm ?? 100)}
            min={0.1}
            max={100000}
            step={10}
            onChange={(v) => onUpdateProperty(component.id, 'rm', v)}
          />
        )}

        {component.type === 'cccs_source' && (
          <NumberRow
            label="Current Gain F (A/A)"
            value={Number(props.gain ?? 5.0)}
            min={0.1}
            max={1000}
            step={0.5}
            onChange={(v) => onUpdateProperty(component.id, 'gain', v)}
          />
        )}

        {component.type === 'crystal_osc' && (
          <>
            <NumberRow
              label="Frequency (Hz)"
              value={Number(props.freq_hz ?? 1000)}
              min={1}
              max={100000000}
              step={100}
              onChange={(v) => onUpdateProperty(component.id, 'freq_hz', v)}
            />
            <NumberRow
              label="Output Amplitude (V)"
              value={Number(props.voltage ?? 5)}
              min={1.8}
              max={15}
              step={0.1}
              onChange={(v) => onUpdateProperty(component.id, 'voltage', v)}
            />
          </>
        )}

        {component.type === 'cap_electrolytic' && (
          <>
            <NumberRow
              label="Capacitance (µF)"
              value={Number(props.capacitance_uf ?? 470)}
              min={1}
              max={100000}
              step={10}
              onChange={(v) => onUpdateProperty(component.id, 'capacitance_uf', v)}
            />
            <NumberRow
              label="Voltage Rating (V)"
              value={Number(props.voltage_rating ?? 50)}
              min={6.3}
              max={450}
              step={5}
              onChange={(v) => onUpdateProperty(component.id, 'voltage_rating', v)}
            />
          </>
        )}

        {component.type === 'cap_variable' && (
          <>
            <NumberRow
              label="Max Capacitance (µF)"
              value={Number(props.capacitance_uf ?? 100)}
              min={0.1}
              max={10000}
              step={5}
              onChange={(v) => onUpdateProperty(component.id, 'capacitance_uf', v)}
            />
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--fs-text-2)]">Tuning Rotor</span>
                <span className="font-mono tabular-nums text-[var(--fs-accent-text)]">
                  {Math.round(Number(props.position_pct ?? 50))}%
                </span>
              </div>
              <input
                type="range"
                min={5}
                max={100}
                step={5}
                value={Number(props.position_pct ?? 50)}
                onChange={(e) => onUpdateProperty(component.id, 'position_pct', Number(e.target.value))}
                className="w-full accent-sky-500 cursor-pointer"
              />
            </div>
          </>
        )}

        {component.type === 'transformer_ct' && (
          <NumberRow
            label="Turns Ratio (Ns/Np)"
            value={Number(props.turns_ratio ?? 0.1)}
            min={0.01}
            max={10}
            step={0.05}
            onChange={(v) => onUpdateProperty(component.id, 'turns_ratio', v)}
          />
        )}

        {(component.type === 'adc_8bit' || component.type === 'dac_4bit') && (
          <NumberRow
            label="Reference Vref (V)"
            value={Number(props.vref_v ?? 5.0)}
            min={1.0}
            max={24}
            step={0.5}
            onChange={(v) => onUpdateProperty(component.id, 'vref_v', v)}
          />
        )}

        {(component.type === 'bcd_7seg_decoder' ||
          component.type === 'adder_4bit' ||
          component.type === 'demux_1_4' ||
          component.type === 'shift_reg_4bit') && (
          <NumberRow
            label="Logic Supply (V)"
            value={Number(props.voltage ?? 5)}
            min={1.8}
            max={15}
            step={0.1}
            onChange={(v) => onUpdateProperty(component.id, 'voltage', v)}
          />
        )}

        </div>
      </CollapsibleSection>

      {/* Physics & Calibration (±η) */}
      {hasPhysics && (
        <CollapsibleSection
          title="Physics"
          open={expandedSections.physics}
          onToggle={() => toggleSection('physics')}
          testId="prop-section-physics"
        >
          <PhysicsSection
            component={component}
            def={def}
            simState={simState}
            onUpdateProperty={onUpdateProperty}
            onUpdateProperties={onUpdateProperties}
          />
        </CollapsibleSection>
      )}

      {/* PLC Tags & Channel Mapping */}
      {hasPlcTags && (
        <CollapsibleSection
          title="PLC Tags"
          badge={plcSummaryBadge}
          open={expandedSections.plc_tags}
          onToggle={() => toggleSection('plc_tags')}
          testId="prop-section-plc-tags"
        >
          <PlcTagsSection
            component={component}
            simState={simState}
            simRunning={simRunning}
            onUpdateProperty={onUpdateProperty}
          />
        </CollapsibleSection>
      )}

      {/* Diagnostics & Fault Simulation */}
      {hasDiagnostics && activeFaultMeta && (
        <CollapsibleSection
          title="Diagnostics"
          badge={activeFault !== 'none' ? 'Fault Active' : undefined}
          badgeTone={activeFault !== 'none' ? 'danger' : 'muted'}
          open={expandedSections.diagnostics}
          onToggle={() => toggleSection('diagnostics')}
          testId="prop-section-diagnostics"
        >
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[var(--fs-text-1)]">
                Diagnostic Fault Simulation
              </span>
              {activeFault !== 'none' && (
                <button
                  type="button"
                  onClick={() => onUpdateProperty(component.id, 'fault_mode', 'none')}
                  className="text-[10px] font-medium px-1.5 py-0.5 rounded border border-red-500/40 bg-red-500/15 text-red-300 hover:bg-red-500/25 cursor-pointer"
                >
                  Clear Fault
                </button>
              )}
            </div>
            <select
              aria-label="Diagnostic Fault Simulation"
              value={activeFault}
              onChange={(e) => onUpdateProperty(component.id, 'fault_mode', e.target.value)}
              className={`w-full bg-[var(--fs-input)] border rounded px-2 py-1.5 text-xs focus:outline-none ${
                activeFault !== 'none'
                  ? 'border-red-500/70 text-red-200 focus:border-red-400'
                  : 'border-[var(--fs-border-strong)] text-[var(--fs-text-1)] focus:border-[var(--fs-accent)]'
              }`}
            >
              {faultOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
            {!simRunning && (
              <p
                className={`text-[11px] leading-snug ${
                  activeFault !== 'none' ? 'text-amber-300' : 'text-[var(--fs-text-4)]'
                }`}
              >
                {activeFaultMeta.description}
              </p>
            )}
          </div>
        </CollapsibleSection>
      )}

      {/* Side-by-Side Component Comparison */}
      {allComponents.length > 1 && (() => {
        const otherComps = allComponents.filter((c) => c.id !== component.id);
        const effectiveTarget =
          otherComps.find((c) => c.id === compareTargetId) ?? otherComps[0];
        if (!effectiveTarget) return null;
        const compA = compareSwapped ? effectiveTarget : component;
        const compB = compareSwapped ? component : effectiveTarget;
        return (
          <CollapsibleSection
            title="Compare Side-by-Side"
            open={expandedSections.compare}
            onToggle={() => toggleSection('compare')}
            testId="prop-section-compare"
          >
            <ComponentComparisonPanel
              compA={compA}
              compB={compB}
              selectablePool={allComponents}
              onSelectCompA={compareSwapped ? (id) => setCompareTargetId(id) : undefined}
              onSelectCompB={!compareSwapped ? (id) => setCompareTargetId(id) : undefined}
              onSwap={() => setCompareSwapped((s) => !s)}
              onUpdateProperty={onUpdateProperty}
              onUpdateProperties={onUpdateProperties}
            />
          </CollapsibleSection>
        );
      })()}
    </div>
  );
};

const WireColorControl: React.FC<{
  label?: string;
  color: string | undefined;
  simRunning?: boolean;
  onChangeColor: (color: string | undefined, coalesce?: boolean) => void;
}> = ({ label = 'Wire Color', color, simRunning = false, onChangeColor }) => {
  const normalizedCurrent = color ? normalizeHexColor(color) : null;
  const [hexDraft, setHexDraft] = useState(normalizedCurrent ?? '');
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setHexDraft(normalizedCurrent ?? '');
    }
  }, [normalizedCurrent, focused]);

  const commitHexDraft = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      onChangeColor(undefined, false);
      return;
    }
    const candidate = trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
    const valid = normalizeHexColor(candidate);
    if (valid) {
      onChangeColor(valid, false);
    } else {
      setHexDraft(normalizedCurrent ?? '');
    }
  };

  return (
    <div data-testid="wire-color-section" className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--fs-text-2)]">
          <Palette className="w-3.5 h-3.5 text-[var(--fs-accent-text)]" />
          <span>{label}</span>
        </span>
        <span className="text-[10px] font-mono tabular-nums text-[var(--fs-text-3)]">
          {normalizedCurrent ? normalizedCurrent.toUpperCase() : 'Auto'}
        </span>
      </div>

      {/* Preset Schematic Swatches */}
      <div className="grid grid-cols-5 gap-1.5" role="group" aria-label="Preset wire colors">
        {WIRE_COLOR_PRESETS.map((preset) => {
          const isActive = normalizedCurrent === preset.hex;
          return (
            <button
              key={preset.hex}
              type="button"
              data-testid={`wire-color-swatch-${preset.hex.slice(1)}`}
              title={preset.label}
              aria-label={preset.label}
              aria-pressed={isActive}
              onClick={() => onChangeColor(preset.hex, false)}
              className={`h-6 rounded border transition-transform cursor-pointer flex items-center justify-center ${
                isActive
                  ? 'border-white ring-2 ring-[var(--fs-accent)] scale-105'
                  : 'border-[var(--fs-border-strong)] hover:scale-105'
              }`}
              style={{ backgroundColor: preset.hex }}
            >
              {isActive && <span className="w-1.5 h-1.5 rounded-full bg-white shadow" />}
            </button>
          );
        })}
      </div>

      {/* Custom Color Picker + Hex Input + Auto Reset */}
      <div className="flex items-center gap-1.5">
        <label
          title="Pick custom wire color"
          className="relative w-8 h-7 shrink-0 rounded border border-[var(--fs-border-strong)] overflow-hidden cursor-pointer bg-[var(--fs-input)]"
        >
          <input
            type="color"
            data-testid="wire-color-picker"
            aria-label="Custom wire color picker"
            value={normalizedCurrent ?? '#334155'}
            onChange={(e) => onChangeColor(e.target.value, true)}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
          <span
            className="block w-full h-full"
            style={{ backgroundColor: normalizedCurrent ?? '#334155' }}
          />
        </label>

        <input
          type="text"
          data-testid="wire-color-hex-input"
          aria-label="Wire color hex code"
          placeholder="Auto (#RRGGBB)"
          value={focused ? hexDraft : normalizedCurrent ?? ''}
          onFocus={() => {
            setFocused(true);
            setHexDraft(normalizedCurrent ?? '');
          }}
          onChange={(e) => {
            const val = e.target.value;
            setHexDraft(val);
            const candidate = val.trim().startsWith('#') ? val.trim() : `#${val.trim()}`;
            if (/^#[0-9a-fA-F]{6}$/.test(candidate)) {
              onChangeColor(candidate.toLowerCase(), false);
            }
          }}
          onBlur={() => {
            setFocused(false);
            commitHexDraft(hexDraft);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              commitHexDraft(hexDraft);
              (e.currentTarget as HTMLInputElement).blur();
            } else if (e.key === 'Escape') {
              setHexDraft(normalizedCurrent ?? '');
              (e.currentTarget as HTMLInputElement).blur();
            }
          }}
          className="min-w-0 flex-1 h-7 px-2 text-xs font-mono bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
        />

        <button
          type="button"
          data-testid="wire-color-reset-btn"
          disabled={!normalizedCurrent}
          onClick={() => {
            setHexDraft('');
            onChangeColor(undefined, false);
          }}
          title="Reset wire color to automatic domain color"
          className="h-7 px-2 rounded text-[11px] font-medium border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated-hover)] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer inline-flex items-center gap-1 shrink-0 transition-colors"
        >
          <RotateCcw className="w-3 h-3" />
          <span>Auto</span>
        </button>
      </div>

      {!simRunning && (
        <p className="text-[10px] text-[var(--fs-text-4)] leading-snug">
          Overrides default hydraulic/electrical coloring for schematic grouping and is saved with the circuit.
        </p>
      )}
    </div>
  );
};

interface InstrumentInlineWaveformCardProps {
  comp: CircuitComponent;
  simState?: ComponentSimState;
  allComponents?: CircuitComponent[];
  series?: TelemetryPoint[];
  unit: string;
  valueExtractor: (pt: TelemetryPoint) => number;
  onOpenGraph?: (compId: string, target: 'scope' | 'fft' | 'graph' | 'panel') => void;
}

const InstrumentInlineWaveformCard: React.FC<InstrumentInlineWaveformCardProps> = ({
  comp,
  simState,
  allComponents = [],
  series = [],
  unit,
  valueExtractor,
  onOpenGraph,
}) => {
  const [inlineView, setInlineView] = useState<'wave' | 'fft'>('wave');

  const liveFallback =
    simState?.measuredValue ??
    (comp.type === 'ammeter' || comp.type === 'current_probe'
      ? simState?.currentA ?? 0
      : comp.type === 'wattmeter'
        ? simState?.powerW ?? 0
        : ELECTRICAL_TYPES.has(comp.type) || METER_TYPES.has(comp.type)
          ? simState?.instantVoltage ?? simState?.voltage ?? 0
          : comp.type === 'flow_meter'
            ? simState?.flowRate ?? simState?.reading ?? 0
            : MOTOR_TYPES.has(comp.type)
              ? simState?.speed ?? 0
              : simState?.reading ?? simState?.pressureA ?? 0);

  const rawValues = (() => {
    if (series.length >= 2) {
      return series.slice(-64).map((pt) => {
        const v = valueExtractor(pt);
        return Number.isFinite(v) ? v : 0;
      });
    }
    if (comp.type === 'bode_plotter') {
      return computeBodeResponseCurve(
        comp,
        simState,
        allComponents.length > 0 ? allComponents : [comp],
        48
      ).points.map((p) => p.magDb);
    }
    if (
      comp.type === 'function_generator' ||
      comp.type === 'ne555_timer' ||
      comp.type === 'crystal_osc' ||
      comp.type === 'clock_generator' ||
      comp.type === 'ac_source'
    ) {
      return synthesizeOscillatorWaveform(comp, simState, 64).samples.map((s) => s.vOut);
    }
    if (comp.type === 'oscilloscope_2ch') {
      const ch1Scale = Math.max(0.5, Number(comp.properties.ch1_scale_v ?? 2));
      return Array.from({ length: 48 }, (_, i) => Math.sin((i / 47) * Math.PI * 4) * ch1Scale);
    }
    return [liveFallback, liveFallback];
  })();

  const minVal = Math.min(...rawValues);
  const maxVal = Math.max(...rawValues);
  const avgVal = rawValues.reduce((sum, v) => sum + v, 0) / Math.max(1, rawValues.length);
  const rmsVal = Math.sqrt(
    rawValues.reduce((sum, v) => sum + v * v, 0) / Math.max(1, rawValues.length)
  );
  const pkToPk = maxVal - minVal;

  // Compute inline harmonic DFT bars (H1..H9) from rawValues
  const harmonicBins = React.useMemo(() => {
    const N = rawValues.length;
    const mean = avgVal;
    const ac = rawValues.map((v) => v - mean);
    const maxCycles = Math.max(1, Math.min(8, Math.floor(N / 4)));
    // Find dominant fundamental cycle count in window
    let bestK = 1;
    let bestMag = 0;
    for (let k = 1; k <= maxCycles; k++) {
      let re = 0;
      let im = 0;
      for (let n = 0; n < N; n++) {
        const ang = (2 * Math.PI * k * n) / Math.max(1, N);
        re += ac[n] * Math.cos(ang);
        im -= ac[n] * Math.sin(ang);
      }
      const mag = (2 / Math.max(1, N)) * Math.hypot(re, im);
      if (mag > bestMag) {
        bestMag = mag;
        bestK = k;
      }
    }
    const orders = [1, 2, 3, 4, 5, 6, 7, 8, 9];
    const bins = orders.map((order) => {
      const k = bestK * order;
      if (N < 4 || k >= N / 2) {
        return { order, mag: order === 1 ? Math.abs(pkToPk) * 0.5 : 0 };
      }
      let re = 0;
      let im = 0;
      for (let n = 0; n < N; n++) {
        const ang = (2 * Math.PI * k * n) / N;
        re += ac[n] * Math.cos(ang);
        im -= ac[n] * Math.sin(ang);
      }
      const mag = (2 / N) * Math.hypot(re, im);
      return { order, mag };
    });
    const h1 = Math.max(1e-6, bins[0]?.mag ?? 0);
    const harmSq = bins.slice(1).reduce((s, b) => s + b.mag * b.mag, 0);
    const thdPct = bins[0] && bins[0].mag > 1e-4 ? (Math.sqrt(harmSq) / h1) * 100 : 0;
    return { bins, thdPct, h1 };
  }, [rawValues, avgVal, pkToPk]);

  const svgW = 220;
  const svgH = 64;
  const padX = 6;
  const padY = 8;
  const plotW = svgW - padX * 2;
  const plotH = svgH - padY * 2;
  const span = Math.max(Math.abs(pkToPk), Math.abs(maxVal) * 0.2, 1e-3);
  const lowBound = pkToPk < 1e-4 ? minVal - span * 0.5 : minVal - span * 0.08;
  const highBound = pkToPk < 1e-4 ? maxVal + span * 0.5 : maxVal + span * 0.08;
  const denom = Math.max(1e-6, highBound - lowBound);

  const toY = (val: number) => {
    const norm = (val - lowBound) / denom;
    return Math.max(padY, Math.min(svgH - padY, padY + plotH * (1 - norm)));
  };

  const pointsAttr = rawValues
    .map((val, idx) => {
      const x = padX + (idx / Math.max(1, rawValues.length - 1)) * plotW;
      const y = toY(val);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const zeroY = toY(0);
  const areaPoints = `${padX},${zeroY.toFixed(1)} ${pointsAttr} ${padX + plotW},${zeroY.toFixed(1)}`;
  const maxHarmMag = Math.max(
    1e-4,
    ...harmonicBins.bins.map((b) => b.mag),
    Math.abs(avgVal) * 0.25
  );

  return (
    <div
      data-testid="instrument-inline-waveform-card"
      className="mt-1.5 rounded-md border border-slate-700/80 bg-slate-950/95 p-2 space-y-1.5"
    >
      <div className="flex items-center justify-between gap-1 text-[10px] font-mono">
        <div className="inline-flex items-center rounded bg-slate-900 p-0.5 border border-slate-800">
          <button
            type="button"
            data-testid="inline-card-mode-wave"
            onClick={() => setInlineView('wave')}
            className={`px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase tracking-wider cursor-pointer transition-colors ${
              inlineView === 'wave'
                ? 'bg-sky-600 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Wave
          </button>
          <button
            type="button"
            data-testid="inline-card-mode-fft"
            onClick={() => setInlineView('fft')}
            className={`px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase tracking-wider cursor-pointer transition-colors ${
              inlineView === 'fft'
                ? 'bg-amber-600 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            FFT
          </button>
        </div>
        <span className="text-slate-400 tabular-nums truncate">
          {inlineView === 'fft'
            ? `THD ${harmonicBins.thdPct.toFixed(1)}% · RMS ${rmsVal.toFixed(2)} ${unit}`
            : `${series.length} pts · Δ${pkToPk.toFixed(2)} ${unit}`}
        </span>
      </div>

      {inlineView === 'wave' ? (
        <svg
          data-testid="instrument-inline-waveform-svg"
          viewBox={`0 0 ${svgW} ${svgH}`}
          className="w-full h-16 rounded bg-slate-900/90 border border-slate-800 overflow-hidden"
        >
          {/* Graticule grid lines */}
          <line x1={padX} y1={padY + plotH * 0.25} x2={svgW - padX} y2={padY + plotH * 0.25} stroke="#1E293B" strokeWidth={0.75} strokeDasharray="2 2" />
          <line x1={padX} y1={padY + plotH * 0.5} x2={svgW - padX} y2={padY + plotH * 0.5} stroke="#1E293B" strokeWidth={0.75} />
          <line x1={padX} y1={padY + plotH * 0.75} x2={svgW - padX} y2={padY + plotH * 0.75} stroke="#1E293B" strokeWidth={0.75} strokeDasharray="2 2" />
          <line x1={padX + plotW * 0.25} y1={padY} x2={padX + plotW * 0.25} y2={svgH - padY} stroke="#1E293B" strokeWidth={0.75} strokeDasharray="2 2" />
          <line x1={padX + plotW * 0.5} y1={padY} x2={padX + plotW * 0.5} y2={svgH - padY} stroke="#1E293B" strokeWidth={0.75} />
          <line x1={padX + plotW * 0.75} y1={padY} x2={padX + plotW * 0.75} y2={svgH - padY} stroke="#1E293B" strokeWidth={0.75} strokeDasharray="2 2" />

          {/* Zero Reference */}
          <line x1={padX} y1={zeroY} x2={svgW - padX} y2={zeroY} stroke="#334155" strokeWidth={0.9} strokeDasharray="3 2" />

          {/* Shaded Envelope */}
          <polygon points={areaPoints} fill="rgba(56, 189, 248, 0.14)" />

          {/* Waveform Trace */}
          <polyline
            fill="none"
            stroke="#38BDF8"
            strokeWidth={1.75}
            strokeLinecap="round"
            strokeLinejoin="round"
            points={pointsAttr}
          />
        </svg>
      ) : (
        <svg
          data-testid="instrument-inline-fft-svg"
          viewBox={`0 0 ${svgW} ${svgH}`}
          className="w-full h-16 rounded bg-slate-900/90 border border-slate-800 overflow-hidden"
        >
          <line x1={padX} y1={padY + plotH * 0.5} x2={svgW - padX} y2={padY + plotH * 0.5} stroke="#1E293B" strokeWidth={0.75} strokeDasharray="2 2" />
          <line x1={padX} y1={svgH - padY} x2={svgW - padX} y2={svgH - padY} stroke="#334155" strokeWidth={0.9} />
          {harmonicBins.bins.map((b, idx) => {
            const slotW = plotW / harmonicBins.bins.length;
            const barW = Math.max(6, slotW * 0.56);
            const bx = padX + idx * slotW + (slotW - barW) * 0.5;
            const normH = Math.max(0.04, Math.min(1, b.mag / maxHarmMag));
            const bh = normH * (plotH - 8);
            const by = svgH - padY - bh;
            return (
              <g key={b.order}>
                <rect
                  x={bx}
                  y={by}
                  width={barW}
                  height={bh}
                  rx={1.5}
                  fill={b.order === 1 ? '#F59E0B' : '#38BDF8'}
                />
                <text
                  x={bx + barW * 0.5}
                  y={svgH - 1.5}
                  textAnchor="middle"
                  fontSize={6.5}
                  fontFamily="IBM Plex Mono, monospace"
                  fill="#94A3B8"
                >
                  H{b.order}
                </text>
              </g>
            );
          })}
        </svg>
      )}

      <div className="grid grid-cols-3 gap-1 text-[10px] font-mono tabular-nums text-slate-300">
        <div className="bg-slate-900/80 rounded px-1.5 py-0.5 border border-slate-800">
          <span className="text-slate-500 block text-[9px]">MIN / DC</span>
          <span>{(inlineView === 'fft' ? avgVal : minVal).toFixed(2)} {unit}</span>
        </div>
        <div className="bg-slate-900/80 rounded px-1.5 py-0.5 border border-slate-800">
          <span className="text-slate-500 block text-[9px]">RMS</span>
          <span>{rmsVal.toFixed(2)} {unit}</span>
        </div>
        <div className="bg-slate-900/80 rounded px-1.5 py-0.5 border border-slate-800">
          <span className="text-slate-500 block text-[9px]">{inlineView === 'fft' ? 'THD' : 'MAX'}</span>
          <span>{inlineView === 'fft' ? `${harmonicBins.thdPct.toFixed(1)}%` : `${maxVal.toFixed(2)} ${unit}`}</span>
        </div>
      </div>

      {onOpenGraph && (
        <div className="space-y-1 pt-0.5">
          <div className="grid grid-cols-3 gap-1">
            <button
              type="button"
              data-testid="instrument-open-scope-btn"
              onClick={() => onOpenGraph(comp.id, 'scope')}
              className="px-1.5 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white text-[10px] font-semibold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer"
            >
              <AudioWaveform className="w-3 h-3 shrink-0" />
              <span>Scope</span>
            </button>
            <button
              type="button"
              data-testid="instrument-open-fft-btn"
              onClick={() => onOpenGraph(comp.id, 'fft')}
              className="px-1.5 py-1 rounded bg-amber-600 hover:bg-amber-500 text-white text-[10px] font-semibold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer"
            >
              <Activity className="w-3 h-3 shrink-0" />
              <span>FFT</span>
            </button>
            <button
              type="button"
              data-testid="instrument-open-telemetry-btn"
              onClick={() => onOpenGraph(comp.id, 'graph')}
              className="px-1.5 py-1 rounded border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-semibold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer"
            >
              <Activity className="w-3 h-3 text-sky-400 shrink-0" />
              <span>Graph</span>
            </button>
          </div>
          {isGraphCapableComponent(comp.type) && (
            <button
              type="button"
              data-testid="instrument-open-front-panel-btn"
              onClick={() => onOpenGraph(comp.id, 'panel')}
              className="w-full px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-semibold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer"
            >
              <Activity className="w-3 h-3 shrink-0" />
              <span>Open Front Panel</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};


