import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Copy,
  Cpu,
  Eye,
  EyeOff,
  FileBox,
  FileCode2,
  Link2,
  Palette,
  RotateCcw,
  RotateCw,
  Trash2,
  Usb,
  Zap,
} from 'lucide-react';
import {
  CircuitComponent,
  CircuitConnection,
  ComponentFaultMode,
  ComponentSimState,
  WireSegmentRef,
} from '../types/circuit';
import { WIRE_COLOR_PRESETS, normalizeHexColor } from '../utils/wireVisuals';
import {
  getAvailableFaultsForComponent,
  getComponentFaultMode,
} from '../engine/faultSimulation';
import {
  EFFICIENCY_BIAS_MAX_PCT,
  EFFICIENCY_BIAS_MIN_PCT,
  EFFICIENCY_TOLERANCE_MAX_PCT,
  adjustEfficiencyBias,
  clampNumber,
  formatEfficiencyDeltaLabel,
} from '../engine/efficiencySystem';
import { parseComponentTags } from '../utils/componentTags';
import {
  CadKinematicLink,
  CadMaterialFinish,
  CadUnitSystem,
  ImportedCadModel,
} from '../core/cad/types';
import {
  AC_SOURCE_TYPES,
  BISTABLE_VALVE_TYPES,
  CYLINDER_TYPES,
  DIRECTIONAL_VALVE_TYPES,
  DIODE_TYPES,
  DRAIN_TYPES,
  ELECTRICAL_TYPES,
  GAUGE_TYPES,
  INDUSTRIAL_SENSOR_TYPES,
  INTERACTIVE_SWITCH_TYPES,
  LIMIT_SWITCH_TYPES,
  MCU_TYPES,
  METER_TYPES,
  MOTOR_TYPES,
  PASSIVE_TYPES,
  PRESSURE_SOURCE_TYPES,
  PROTEUS_COMPONENT_TYPES,
  SEMICONDUCTOR_TYPES,
  SYMBOL_MAP,
  THREE_POS_VALVE_TYPES,
  TIME_DELAY_VALVE_TYPES,
  VOLTAGE_SOURCE_TYPES,
  isActuatable,
  resolveValveOperators,
} from '../symbols/catalog';
import { getMcuBoardSpec } from '../engine/mcuEngine';
import {
  computeCapacitiveImpedance,
  computeInductiveImpedance,
  computeTransformerScaling,
} from '../engine/electricalSolver';
import { PLC_DI_CHANNELS, PLC_DO_CHANNELS } from '../plc/ioMapping';
import {
  CYLINDER_MATERIAL_OPTIONS,
  resolveCylinderMaterialId,
} from './digitalTwin/materials';

interface PropertiesPanelProps {
  component: CircuitComponent | null;
  connection: CircuitConnection | null;
  selectedCompIds?: string[];
  selectedConnIds?: string[];
  selectedWireSegments?: WireSegmentRef[];
  selectedCadModel?: ImportedCadModel | null;
  allComponents?: CircuitComponent[];
  simState?: ComponentSimState;
  simRunning: boolean;
  onUpdateField: (compId: string, field: 'name' | 'x' | 'y' | 'rotation', value: string | number) => void;
  onUpdateProperty: (compId: string, key: string, value: number | string | boolean) => void;
  onUpdateProperties: (compId: string, patch: Record<string, number | string | boolean>) => void;
  onChangeComponentType?: (compId: string, nextType: string) => void;
  onToggleActuation: (compId: string) => void;
  onOpenPlcEditor?: (compId: string) => void;
  onOpenMcuIde?: (compId: string) => void;
  onOpenHardwareLab?: (compId: string) => void;
  onRotate: () => void;
  onDuplicate?: () => void;
  onDelete: () => void;
  onUpdateCadModel?: (cadId: string, updater: (m: ImportedCadModel) => ImportedCadModel) => void;
  onDeleteCadModel?: (cadId: string) => void;
  onUpdateConnectionColor?: (connId: string, color: string | undefined, coalesce?: boolean) => void;
  onUpdateConnectionsColor?: (connIds: string[], color: string | undefined, coalesce?: boolean) => void;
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
  simState,
  simRunning,
  onUpdateField,
  onUpdateProperty,
  onUpdateProperties,
  onChangeComponentType,
  onToggleActuation,
  onOpenPlcEditor,
  onOpenMcuIde,
  onOpenHardwareLab,
  onRotate,
  onDuplicate,
  onDelete,
  onUpdateCadModel,
  onDeleteCadModel,
  onUpdateConnectionColor,
  onUpdateConnectionsColor,
}) => {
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
              onChangeColor={(nextColor, coalesce) =>
                onUpdateConnectionsColor(selectedConnIds, nextColor, coalesce)
              }
            />
          </div>
        )}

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
        <div className="p-3.5 border-b border-[var(--fs-border)] bg-[var(--fs-surface-alt)] space-y-1.5 text-xs">
          <div className="text-xs font-semibold text-[var(--fs-accent-text)] mb-1">CAD Geometry Info</div>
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

        {/* 3D Bench Transform */}
        <div className="p-3.5 border-b border-[var(--fs-border)] space-y-2.5">
          <div className="text-xs font-semibold text-[var(--fs-text-2)]">3D Workbench Transform</div>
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

        {/* Simulation Kinematic Coupling */}
        <div className="p-3.5 border-b border-[var(--fs-border)] space-y-2.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--fs-warn-text)]">
            <Link2 className="w-3.5 h-3.5" />
            <span>Physics Kinematic Link</span>
          </div>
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

        {/* Feature / Assembly Tree */}
        <div className="p-3.5 space-y-2">
          <div className="text-xs font-semibold text-[var(--fs-text-2)]">
            Assembly Tree ({selectedCadModel.assemblyTree.length})
          </div>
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
            onChangeColor={(nextColor, coalesce) =>
              onUpdateConnectionColor?.(connection.id, nextColor, coalesce)
            }
          />
        </div>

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
        <h2 className="text-sm font-semibold text-[var(--fs-text-1)] mb-2">Properties</h2>
        <p className="text-xs text-[var(--fs-text-3)] leading-relaxed mb-4">
          Select a schematic component or an imported 3D CAD model to inspect parameters, kinematics, or live simulation telemetry.
        </p>
        <div className="border-t border-[var(--fs-border)] pt-3 space-y-2 text-xs text-[var(--fs-text-3)]">
          <div className="font-medium text-[var(--fs-text-2)]">Quick Workflow</div>
          <p>1. Press <span className="font-mono text-[var(--fs-text-1)]">F5</span> or click Start to run physics.</p>
          <p>2. Use <span className="font-mono text-[var(--fs-text-1)]">Project Files</span> to manage FluidSIM <span className="font-mono text-[var(--fs-text-1)]">.ct</span> / <span className="font-mono text-[var(--fs-text-1)]">.prj</span> files &amp; CAD models.</p>
          <p>3. Click <span className="font-mono text-[var(--fs-text-1)]">Import CAD</span> for FreeCAD, Fusion 360, SolidWorks, or STEP/STL assemblies.</p>
        </div>
      </div>
    );
  }

  const def = SYMBOL_MAP[component.type];
  const props = component.properties;
  const actuatable = isActuatable(component.type);
  const is3Pos = THREE_POS_VALVE_TYPES.has(component.type);

  return (
    <div className="w-full flex-1 min-h-0 bg-[var(--fs-surface)] flex flex-col overflow-y-auto">
      {/* Header */}
      <div className="p-3.5 border-b border-[var(--fs-border)]">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-[var(--fs-text-1)] truncate">
              {def?.name ?? component.type}
            </h2>
            <div className="text-[11px] text-[var(--fs-text-4)] mt-0.5 capitalize">
              {def?.domain ?? 'fluid'} · {def?.category ?? 'component'}
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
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
                    : component.type === 'ac_source' ||
                        component.type === 'three_phase_source' ||
                        component.type === 'current_source' ||
                        component.type === 'clock_generator'
                      ? props.running !== false
                        ? component.type === 'clock_generator'
                          ? 'Clock Running — Click to Pause'
                          : 'Output Enabled — Click to Disable'
                        : component.type === 'clock_generator'
                          ? 'Clock Paused — Click to Start'
                          : 'Output Off — Click to Enable'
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

      {/* Live Simulation Values */}
      {simState && (
        <div className="p-3.5 border-b border-[var(--fs-border)] bg-[var(--fs-surface-alt)]">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-[var(--fs-accent-text)]">Live Simulation</span>
            <span className="text-[11px] font-mono text-[var(--fs-text-4)]">
              {simRunning ? 'Active' : 'Paused'}
            </span>
          </div>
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
            {TIME_DELAY_VALVE_TYPES.has(component.type) && (
              <>
                <LiveRow
                  label="Valve State"
                  value={simState.valvePos === 1 ? 'Actuated (Z Shifted)' : 'Resting (Spring)'}
                />
                <LiveRow
                  label="Timer Chamber"
                  value={`${(simState.valveTimerAcc ?? 0).toFixed(2)} / ${(simState.valveTimerPreset ?? Number(props.delay_s ?? 2.0)).toFixed(2)} s${simState.valveTimerActive ? ' (Charging)' : ''}`}
                />
                <LiveRow label="Pilot Z" value={`${(simState.portPressures.Z ?? 0).toFixed(1)} bar`} />
                <LiveRow label="Port P" value={`${(simState.portPressures.P ?? 0).toFixed(1)} bar`} />
                <LiveRow label="Port A" value={`${(simState.portPressures.A ?? 0).toFixed(1)} bar`} />
                <LiveRow label="Flow Rate" value={`${(simState.flowRate ?? 0).toFixed(1)} L/min`} />
              </>
            )}
            {component.type === 'sequence_valve' && (
              <>
                <LiveRow label="Inlet P" value={`${(simState.portPressures.P ?? simState.pressureA ?? 0).toFixed(1)} bar`} />
                <LiveRow label="Outlet A" value={`${(simState.portPressures.A ?? 0).toFixed(1)} bar`} />
                <LiveRow label="Sequence State" value={simState.open ? 'Open (Above Set)' : 'Closed (Holding)'} />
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
                <LiveRow label="Reading" value={`${(simState.reading ?? 0).toFixed(1)} bar`} />
                {component.type === 'pressure_switch' && (
                  <LiveRow label="Contact" value={simState.open ? 'Triggered' : 'Open'} />
                )}
              </>
            )}
            {component.type === 'flow_meter' && (
              <LiveRow label="Measured Flow" value={`${(simState.reading ?? 0).toFixed(1)} L/min`} />
            )}
            {component.type === 'relief_valve' && (
              <>
                <LiveRow label="Line Pressure" value={`${(simState.pressureA ?? 0).toFixed(1)} bar`} />
                <LiveRow label="Relief State" value={simState.open ? 'Venting' : 'Seated'} />
                <LiveRow label="Bypass Flow" value={`${(simState.reliefFlowLpm ?? 0).toFixed(1)} L/min`} />
              </>
            )}
            {component.type === 'accumulator' && (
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
                  <div className="rounded border border-sky-500/40 bg-sky-500/10 px-2.5 py-2 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] uppercase tracking-wider text-sky-300 font-semibold">
                        {component.type === 'multimeter'
                          ? `DMM · ${String(props.meter_mode ?? 'VOLTS')}`
                          : 'Meter Readout'}
                      </span>
                      <span className="text-sm font-mono tabular-nums font-bold text-sky-200">
                        {(simState.measuredValue ?? 0).toFixed(2)} {simState.measuredUnit ?? ''}
                      </span>
                    </div>
                  </div>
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
          </div>
        </div>
      )}

      {/* Geometry & Identity */}
      <div className="p-3.5 border-b border-[var(--fs-border)] space-y-2.5">
        <div className="text-xs font-semibold text-[var(--fs-text-2)]">Geometry</div>
        <FieldRow label="Name">
          <input
            type="text"
            value={component.name}
            onChange={(e) => onUpdateField(component.id, 'name', e.target.value)}
            className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
          />
        </FieldRow>
        <FieldRow label="Custom Tags">
          <input
            type="text"
            value={String(props.custom_tags ?? '')}
            placeholder="e.g. safety, clamp, line-a"
            aria-label="Custom Tags"
            onChange={(e) => onUpdateProperty(component.id, 'custom_tags', e.target.value)}
            className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] placeholder:text-[var(--fs-text-4)] focus:outline-none focus:border-[var(--fs-accent)]"
          />
          {(() => {
            const customTagList = parseComponentTags(props.custom_tags);
            if (customTagList.length === 0) return null;
            return (
              <div className="text-[10.5px] font-mono text-[var(--fs-text-3)] truncate pt-0.5">
                {customTagList.join(' · ')}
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
      </div>

      {/* Type-Specific Parameters */}
      <div className="p-3.5 space-y-2.5">
        <div className="text-xs font-semibold text-[var(--fs-text-2)]">Parameters</div>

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
            <FieldRow label="PLC Output Map">
              <select
                aria-label="PLC Output Map"
                value={String(props.plc_output ?? '')}
                onChange={(e) => onUpdateProperty(component.id, 'plc_output', e.target.value)}
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
              >
                <option value="">Unassigned</option>
                {PLC_DO_CHANNELS.map((pin) => (
                  <option key={pin} value={pin}>
                    {pin}
                  </option>
                ))}
              </select>
            </FieldRow>
          </>
        )}

        {CYLINDER_TYPES.has(component.type) && (() => {
          const activeMaterialId = resolveCylinderMaterialId(props.material);
          const activeMaterialOpt =
            CYLINDER_MATERIAL_OPTIONS.find((m) => m.id === activeMaterialId) ??
            CYLINDER_MATERIAL_OPTIONS[0];
          const boreVal = Number(props.bore ?? 50);
          const rodVal = Number(
            props.rod_diameter ?? props.rodDiameter ?? Math.max(8, Math.round(boreVal * 0.4))
          );
          return (
            <>
              <FieldRow label="Actuator Tag (for Reed Sensors)">
                <input
                  type="text"
                  value={String(props.tag ?? '')}
                  placeholder="e.g. 1A1"
                  onChange={(e) => onUpdateProperty(component.id, 'tag', e.target.value)}
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono uppercase text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                />
              </FieldRow>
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
                  <div className="text-[10px] text-slate-500">{activeMaterialOpt.finishNote}</div>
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
              {component.type !== 'plunger_cylinder' && (
                <NumberRow
                  label="Rod Diameter (mm)"
                  value={rodVal}
                  min={6}
                  max={Math.max(8, Math.round(boreVal * 0.85))}
                  step={2}
                  onChange={(v) => onUpdateProperty(component.id, 'rod_diameter', v)}
                />
              )}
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
              {(component.type === 'cylinder_single' ||
                component.type === 'pneu_cylinder_single' ||
                component.type === 'plunger_cylinder') && (
                <NumberRow
                  label="Return Spring k (N/m)"
                  value={Number(props.spring_k ?? 1500)}
                  min={50}
                  max={50000}
                  step={100}
                  onChange={(v) => onUpdateProperty(component.id, 'spring_k', v)}
                />
              )}
              <NumberRow
                label="Load Mass (kg)"
                value={Number(props.mass ?? 4)}
                min={0.5}
                max={500}
                step={0.5}
                onChange={(v) => onUpdateProperty(component.id, 'mass', v)}
              />
              <NumberRow
                label="External Load Force (N)"
                value={Number(props.load_force ?? 0)}
                min={-50000}
                max={100000}
                step={500}
                onChange={(v) => onUpdateProperty(component.id, 'load_force', v)}
              />
              <NumberRow
                label="Seal Friction (N)"
                value={Number(props.friction ?? 40)}
                min={0}
                max={5000}
                step={5}
                onChange={(v) => onUpdateProperty(component.id, 'friction', v)}
              />
            </>
          );
        })()}

        {DIRECTIONAL_VALVE_TYPES.has(component.type) && (() => {
          const ops = resolveValveOperators(component);
          const showSolenoidA =
            ops.leftOp === 'solenoid' || ops.leftOp === 'solenoid_pilot' || ops.leftOp === 'pilot_fluid';
          const showSolenoidB = ops.is3Pos || ops.hasRightActuator || BISTABLE_VALVE_TYPES.has(component.type);
          const usesLeftRoller = ops.leftOp === 'roller' || ops.leftOp === 'idle_roller';
          const usesRightRoller = ops.rightOp === 'roller' || ops.rightOp === 'idle_roller';
          return (
            <>
              <div className="grid grid-cols-2 gap-2">
                <FieldRow label="Left Operator">
                  <select
                    aria-label="Left Operator"
                    value={ops.leftOp}
                    onChange={(e) => onUpdateProperty(component.id, 'left_operator', e.target.value)}
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                  >
                    <option value="solenoid">Solenoid Coil</option>
                    <option value="solenoid_pilot">Solenoid + Pilot</option>
                    <option value="pushbutton">Pushbutton (Momentary)</option>
                    <option value="lever">Hand Lever</option>
                    <option value="detent">Lever w/ Detent</option>
                    <option value="pedal">Foot Pedal</option>
                    <option value="roller">Roller Lever Cam</option>
                    <option value="idle_roller">Idle-Return Roller</option>
                    <option value="pilot_fluid">Pneumatic / Fluid Pilot</option>
                    <option value="none">None</option>
                  </select>
                </FieldRow>

                <FieldRow label="Right Operator / Return">
                  <select
                    aria-label="Right Operator / Return"
                    value={ops.rightOp}
                    onChange={(e) => onUpdateProperty(component.id, 'right_operator', e.target.value)}
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                  >
                    <option value="spring">Spring Return</option>
                    <option value="spring_center">Spring Centered</option>
                    <option value="detent">Detent Latch</option>
                    <option value="solenoid">Solenoid Coil</option>
                    <option value="solenoid_pilot">Solenoid + Pilot</option>
                    <option value="pilot_fluid">Pneumatic / Fluid Pilot</option>
                    <option value="pushbutton">Pushbutton</option>
                    <option value="lever">Hand Lever</option>
                    <option value="roller">Roller Lever Cam</option>
                    <option value="idle_roller">Idle-Return Roller</option>
                    <option value="none">None (Bistable Hold)</option>
                  </select>
                </FieldRow>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <FieldRow label="Valve Timer Mode">
                  <select
                    aria-label="Valve Timer Mode"
                    value={ops.timerMode}
                    onChange={(e) => onUpdateProperty(component.id, 'timer_mode', e.target.value)}
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                  >
                    <option value="none">None (Instant)</option>
                    <option value="on_delay">On-Delay (TON)</option>
                    <option value="off_delay">Off-Delay (TOF)</option>
                  </select>
                </FieldRow>

                {ops.timerMode !== 'none' && (
                  <NumberRow
                    label="Timer Delay (s)"
                    value={ops.timerDelayS}
                    min={0.1}
                    max={60}
                    step={0.1}
                    onChange={(v) => onUpdateProperty(component.id, 'timer_delay_s', v)}
                  />
                )}
              </div>

              {(usesLeftRoller || usesRightRoller) && (
                <div className="p-2 rounded border border-[var(--fs-border)] bg-[var(--fs-input)] space-y-2">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--fs-text-3)]">
                    Mechanical Roller / Cam Target
                  </div>
                  <FieldRow label="Coupled Cylinder Name">
                    <input
                      type="text"
                      value={String(props.cylinder_tag ?? '')}
                      placeholder="Auto / e.g. Double Cyl"
                      onChange={(e) => onUpdateProperty(component.id, 'cylinder_tag', e.target.value)}
                      className="w-full bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                    />
                  </FieldRow>
                  <div className="grid grid-cols-2 gap-2">
                    {usesLeftRoller && (
                      <NumberRow
                        label="Left Trigger (mm)"
                        value={Number(props.trigger_pos ?? 180)}
                        min={0}
                        max={2000}
                        step={5}
                        onChange={(v) => onUpdateProperty(component.id, 'trigger_pos', v)}
                      />
                    )}
                    {usesRightRoller && (
                      <NumberRow
                        label="Right Trigger (mm)"
                        value={Number(props.trigger_pos_b ?? 5)}
                        min={0}
                        max={2000}
                        step={5}
                        onChange={(v) => onUpdateProperty(component.id, 'trigger_pos_b', v)}
                      />
                    )}
                    <NumberRow
                      label="Cam Tol (±mm)"
                      value={Number(props.tolerance ?? 12)}
                      min={1}
                      max={100}
                      step={1}
                      onChange={(v) => onUpdateProperty(component.id, 'tolerance', v)}
                    />
                  </div>
                </div>
              )}

              {showSolenoidA && (
                <FieldRow label="Solenoid A Tag (Extend)">
                  <input
                    type="text"
                    value={String(props.solenoid_a ?? '')}
                    placeholder="e.g. Y1"
                    onChange={(e) => onUpdateProperty(component.id, 'solenoid_a', e.target.value)}
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono uppercase text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                  />
                </FieldRow>
              )}
              {showSolenoidB && (
                <FieldRow label="Solenoid B Tag (Retract)">
                  <input
                    type="text"
                    value={String(props.solenoid_b ?? '')}
                    placeholder="e.g. Y2"
                    onChange={(e) => onUpdateProperty(component.id, 'solenoid_b', e.target.value)}
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono uppercase text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                  />
                </FieldRow>
              )}
              <div className="grid grid-cols-2 gap-2">
                <FieldRow label="PLC Out A">
                  <select
                    aria-label="PLC Out A"
                    value={String(props.plc_output ?? '')}
                    onChange={(e) => onUpdateProperty(component.id, 'plc_output', e.target.value)}
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                  >
                    <option value="">Auto (Q0.0)</option>
                    {PLC_DO_CHANNELS.map((pin) => (
                      <option key={pin} value={pin}>
                        {pin}
                      </option>
                    ))}
                  </select>
                </FieldRow>
                {showSolenoidB && (
                  <FieldRow label="PLC Out B">
                    <select
                      aria-label="PLC Out B"
                      value={String(props.plc_output_b ?? '')}
                      onChange={(e) => onUpdateProperty(component.id, 'plc_output_b', e.target.value)}
                      className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                    >
                      <option value="">Auto (Q0.1)</option>
                      {PLC_DO_CHANNELS.map((pin) => (
                        <option key={pin} value={pin}>
                          {pin}
                        </option>
                      ))}
                    </select>
                  </FieldRow>
                )}
              </div>
              <NumberRow
                label="Rated Flow Capacity (L/min)"
                value={Number(props.flow_max ?? 60)}
                min={5}
                max={600}
                step={5}
                onChange={(v) => onUpdateProperty(component.id, 'flow_max', v)}
              />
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
          );
        })()}

        {TIME_DELAY_VALVE_TYPES.has(component.type) && (
          <>
            <NumberRow
              label="Delay Time (s)"
              value={Number(props.delay_s ?? 2.0)}
              min={0.1}
              max={60}
              step={0.1}
              onChange={(v) => onUpdateProperty(component.id, 'delay_s', v)}
            />
            <NumberRow
              label="Pilot Threshold Z (bar)"
              value={Number(props.pilot_pressure ?? 1.5)}
              min={0.2}
              max={20}
              step={0.2}
              onChange={(v) => onUpdateProperty(component.id, 'pilot_pressure', v)}
            />
          </>
        )}

        {component.type === 'accumulator' && (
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

        {(component.type === 'relief_valve' ||
          component.type === 'sequence_valve' ||
          component.type === 'pressure_reducer' ||
          component.type === 'air_service_unit' ||
          component.type === 'pressure_switch') && (
          <>
            <NumberRow
              label="Set Pressure (bar)"
              value={Number(props.set_pressure ?? 100)}
              min={1}
              max={400}
              step={5}
              onChange={(v) => onUpdateProperty(component.id, 'set_pressure', v)}
            />
            {component.type === 'pressure_switch' && (
              <>
                <NumberRow
                  label="Hysteresis (bar)"
                  value={Number(props.hysteresis ?? 5)}
                  min={0.5}
                  max={50}
                  step={0.5}
                  onChange={(v) => onUpdateProperty(component.id, 'hysteresis', v)}
                />
                <FieldRow label="PLC Input Map">
                  <select
                    aria-label="Pressure Switch PLC Input Map"
                    value={String(props.plc_input ?? '')}
                    onChange={(e) => onUpdateProperty(component.id, 'plc_input', e.target.value)}
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                  >
                    <option value="">Unassigned</option>
                    {PLC_DI_CHANNELS.map((pin) => (
                      <option key={pin} value={pin}>
                        {pin}
                      </option>
                    ))}
                  </select>
                </FieldRow>
              </>
            )}
          </>
        )}

        {(component.type === 'check_valve' || component.type === 'pilot_check_valve') && (
          <>
            <NumberRow
              label="Cracking Pressure (bar)"
              value={Number(props.cracking_pressure ?? 0.5)}
              min={0}
              max={20}
              step={0.1}
              onChange={(v) => onUpdateProperty(component.id, 'cracking_pressure', v)}
            />
            {component.type === 'pilot_check_valve' && (
              <NumberRow
                label="Pilot Pressure (bar)"
                value={Number(props.pilot_pressure ?? 2.0)}
                min={0.2}
                max={50}
                step={0.5}
                onChange={(v) => onUpdateProperty(component.id, 'pilot_pressure', v)}
              />
            )}
          </>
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
          const vPeak = acVoltage * Math.SQRT2;
          const periodMs = 1000 / acFreq;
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
              <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-[var(--fs-text-3)] bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] rounded px-2 py-1">
                <span>Vpk {vPeak.toFixed(1)} V</span>
                <span>T {periodMs >= 10 ? periodMs.toFixed(1) : periodMs.toFixed(2)} ms</span>
              </div>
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
            <NumberRow
              label="Compliance Voltage (V)"
              value={Number(props.compliance_v ?? 24)}
              min={1}
              max={120}
              step={1}
              onChange={(v) => onUpdateProperty(component.id, 'compliance_v', v)}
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
          </>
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

        {component.type === 'capacitor' && (() => {
          const capUf = Number(props.capacitance_uf ?? 1000);
          const esr = Number(props.esr_ohm ?? 0.2);
          const freqVal = Math.max(0, Number(props.frequency ?? 0));
          const effFreq = freqVal > 0 ? freqVal : (simState?.freqHz ?? 0);
          const { xcOhm, impedanceOhm } = computeCapacitiveImpedance(capUf, esr, effFreq);
          return (
            <>
              <NumberRow
                label="Capacitance (µF)"
                value={capUf}
                min={0.1}
                max={100000}
                step={50}
                onChange={(v) => onUpdateProperty(component.id, 'capacitance_uf', v)}
              />
              <div className="grid grid-cols-2 gap-2">
                <NumberRow
                  label="Rated Voltage (V)"
                  value={Number(props.rated_v ?? 50)}
                  min={5}
                  max={1000}
                  step={5}
                  onChange={(v) => onUpdateProperty(component.id, 'rated_v', v)}
                />
                <NumberRow
                  label="ESR (Ω)"
                  value={esr}
                  min={0.01}
                  max={100}
                  step={0.1}
                  onChange={(v) => onUpdateProperty(component.id, 'esr_ohm', v)}
                />
              </div>
              <NumberRow
                label="Frequency (Hz) · 0 = Auto/DC"
                value={freqVal}
                min={0}
                max={10000}
                step={1}
                onChange={(v) => onUpdateProperty(component.id, 'frequency', v)}
              />
              <div className="flex flex-wrap gap-1">
                {[0, 50, 60, 400].map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => onUpdateProperty(component.id, 'frequency', f)}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums border transition-colors ${
                      freqVal === f
                        ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] border-[var(--fs-accent)]'
                        : 'bg-[var(--fs-surface-alt)] text-[var(--fs-text-3)] border-[var(--fs-border)] hover:text-[var(--fs-text-1)]'
                    }`}
                  >
                    {f === 0 ? 'Auto (0)' : `${f} Hz`}
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-[var(--fs-text-3)] bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] rounded px-2 py-1">
                <span>
                  {effFreq > 0 ? `Xc ${xcOhm.toFixed(2)} Ω` : 'DC Block (Transient)'}
                </span>
                <span>
                  {effFreq > 0 ? `|Z| ${impedanceOhm.toFixed(2)} Ω @ ${effFreq}Hz` : `ESR ${esr.toFixed(2)} Ω`}
                </span>
              </div>
            </>
          );
        })()}

        {component.type === 'inductor' && (() => {
          const indMh = Number(props.inductance_mh ?? 100);
          const dcr = Number(props.dcr_ohm ?? 2);
          const freqVal = Math.max(0, Number(props.frequency ?? 0));
          const effFreq = freqVal > 0 ? freqVal : (simState?.freqHz ?? 0);
          const { xlOhm, impedanceOhm } = computeInductiveImpedance(indMh, dcr, effFreq);
          return (
            <>
              <div className="grid grid-cols-2 gap-2">
                <NumberRow
                  label="Inductance (mH)"
                  value={indMh}
                  min={0.1}
                  max={10000}
                  step={5}
                  onChange={(v) => onUpdateProperty(component.id, 'inductance_mh', v)}
                />
                <NumberRow
                  label="Coil DCR (Ω)"
                  value={dcr}
                  min={0.05}
                  max={500}
                  step={0.5}
                  onChange={(v) => onUpdateProperty(component.id, 'dcr_ohm', v)}
                />
              </div>
              <NumberRow
                label="Frequency (Hz) · 0 = Auto/DC"
                value={freqVal}
                min={0}
                max={10000}
                step={1}
                onChange={(v) => onUpdateProperty(component.id, 'frequency', v)}
              />
              <div className="flex flex-wrap gap-1">
                {[0, 50, 60, 400, 1000].map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => onUpdateProperty(component.id, 'frequency', f)}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums border transition-colors ${
                      freqVal === f
                        ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] border-[var(--fs-accent)]'
                        : 'bg-[var(--fs-surface-alt)] text-[var(--fs-text-3)] border-[var(--fs-border)] hover:text-[var(--fs-text-1)]'
                    }`}
                  >
                    {f === 0 ? 'Auto (0)' : f >= 1000 ? `${f / 1000}kHz` : `${f} Hz`}
                  </button>
                ))}
              </div>
              <div className="rounded bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] px-2 py-1.5 space-y-0.5 text-[10px] font-mono tabular-nums">
                <div className="flex items-center justify-between text-[var(--fs-text-2)]">
                  <span>XL = 2πfL: {xlOhm.toFixed(2)} Ω</span>
                  <span>|Z|: {impedanceOhm.toFixed(2)} Ω</span>
                </div>
                <div className="text-[var(--fs-text-4)]">
                  {effFreq > 0 ? `AC Impedance Model @ ${effFreq} Hz` : 'DC Transient Model (0 Hz · Z = DCR)'}
                </div>
              </div>
            </>
          );
        })()}

        {component.type === 'ideal_diode' && (
          <>
            <NumberRow
              label="Max Current Rating (A)"
              value={Number(props.max_current_a ?? 20)}
              min={0.1}
              max={500}
              step={1}
              onChange={(v) => onUpdateProperty(component.id, 'max_current_a', v)}
            />
            <div className="rounded bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] px-2 py-1.5 space-y-0.5 text-[10px] font-mono">
              <div className="text-[var(--fs-text-2)] font-semibold">
                Ideal Forward-Bias Logic (Vf = 0.0 V)
              </div>
              <div className="text-[var(--fs-text-4)]">
                Conducts when Va &gt; Vk · Blocks reverse bias (Va ≤ Vk)
              </div>
            </div>
          </>
        )}

        {(component.type === 'diode' || component.type === 'schottky_diode') && (
          <div className="grid grid-cols-2 gap-2">
            <NumberRow
              label="Forward Drop Vf (V)"
              value={Number(props.vf ?? (component.type === 'schottky_diode' ? 0.3 : 0.7))}
              min={0}
              max={5}
              step={0.1}
              onChange={(v) => onUpdateProperty(component.id, 'vf', v)}
            />
            <NumberRow
              label="Max Current (A)"
              value={Number(props.max_current_a ?? (component.type === 'schottky_diode' ? 15 : 10))}
              min={0.1}
              max={200}
              step={1}
              onChange={(v) => onUpdateProperty(component.id, 'max_current_a', v)}
            />
          </div>
        )}

        {component.type === 'zener_diode' && (() => {
          const vz = Number(props.vz ?? 5.1);
          return (
            <>
              <div className="grid grid-cols-2 gap-2">
                <NumberRow
                  label="Zener Voltage Vz (V)"
                  value={vz}
                  min={1.0}
                  max={200}
                  step={0.1}
                  onChange={(v) => onUpdateProperty(component.id, 'vz', v)}
                />
                <NumberRow
                  label="Forward Drop Vf (V)"
                  value={Number(props.vf ?? 0.7)}
                  min={0.1}
                  max={5}
                  step={0.1}
                  onChange={(v) => onUpdateProperty(component.id, 'vf', v)}
                />
              </div>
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
          const eff = Number(props.efficiency ?? 100);
          const { voltageRatio, currentRatio } = computeTransformerScaling(1, np, ns, 1, eff);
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
              <div className="rounded bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] px-2 py-1.5 space-y-0.5 text-[10px] font-mono tabular-nums">
                <div className="flex items-center justify-between text-[var(--fs-text-2)]">
                  <span>Vs/Vp = {voltageRatio.toFixed(3)}x</span>
                  <span>Is/Ip = {currentRatio.toFixed(3)}x</span>
                </div>
                <div className="text-[var(--fs-text-4)]">
                  Ratio {np}:{ns} · Galvanic AC Isolation (P1/P2 ↔ S1/S2)
                </div>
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

                  <div className="grid grid-cols-2 gap-2">
                    <NumberRow
                      label="Forward Vf (V)"
                      value={Number(props.vf ?? 2.0)}
                      min={0.5}
                      max={30}
                      step={0.1}
                      onChange={(v) => onUpdateProperty(component.id, 'vf', v)}
                    />
                    <NumberRow
                      label="Max Current (mA)"
                      value={Number(props.max_current_ma ?? 20)}
                      min={2}
                      max={500}
                      step={5}
                      onChange={(v) => onUpdateProperty(component.id, 'max_current_ma', v)}
                    />
                  </div>

                  <div className="flex items-center gap-1">
                    <span className="text-[10px] text-[var(--fs-text-4)] mr-1">Vf Preset:</span>
                    {[
                      { label: 'Red 1.8V', vf: 1.8 },
                      { label: 'Grn 2.0V', vf: 2.0 },
                      { label: 'Blu 3.2V', vf: 3.2 },
                      { label: '24V Pilot', vf: 24.0 },
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => onUpdateProperty(component.id, 'vf', preset.vf)}
                        className="px-1.5 py-0.5 rounded border border-[var(--fs-border)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[10px] font-mono text-[var(--fs-text-2)] cursor-pointer"
                      >
                        {preset.label}
                      </button>
                    ))}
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
            <div className="grid grid-cols-2 gap-2">
              <NumberRow
                label="DC Trigger (V)"
                value={Number(props.trigger_v ?? 3.0)}
                min={1.0}
                max={24}
                step={0.5}
                onChange={(v) => onUpdateProperty(component.id, 'trigger_v', v)}
              />
              <NumberRow
                label="Gate Input (Ω)"
                value={Number(props.resistance ?? 240)}
                min={50}
                max={5000}
                step={20}
                onChange={(v) => onUpdateProperty(component.id, 'resistance', v)}
              />
            </div>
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
            <NumberRow
              label="Max AC Load Rating (A)"
              value={Number(props.max_load_a ?? 25)}
              min={1}
              max={100}
              step={1}
              onChange={(v) => onUpdateProperty(component.id, 'max_load_a', v)}
            />
            <CheckboxRow
              label="Zero-Cross AC Switching"
              checked={props.zero_cross !== false}
              onChange={(v) => onUpdateProperty(component.id, 'zero_cross', v)}
            />
          </>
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
            <div className="grid grid-cols-2 gap-2">
              <FieldRow label="Sensor Tag">
                <input
                  type="text"
                  value={String(props.tag ?? 'a0')}
                  placeholder="e.g. a0, a1"
                  onChange={(e) => onUpdateProperty(component.id, 'tag', e.target.value)}
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                />
              </FieldRow>
              <FieldRow label="Linked Cylinder">
                <input
                  type="text"
                  value={String(props.cylinder_tag ?? '1A1')}
                  placeholder="e.g. 1A1"
                  onChange={(e) => onUpdateProperty(component.id, 'cylinder_tag', e.target.value)}
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono uppercase text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                />
              </FieldRow>
            </div>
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
            <div className="grid grid-cols-2 gap-2">
              <NumberRow
                label="Tolerance (%)"
                value={Math.round(Number(props.tolerance ?? 0.06) * 100)}
                min={2}
                max={25}
                step={1}
                onChange={(v) => onUpdateProperty(component.id, 'tolerance', Math.max(0.02, Math.min(0.25, v / 100)))}
              />
              <FieldRow label="PLC Input Map">
                <select
                  value={String(props.plc_input ?? '')}
                  onChange={(e) => onUpdateProperty(component.id, 'plc_input', e.target.value)}
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                >
                  <option value="">Auto (a0/a1)</option>
                  {['I0.0', 'I0.1', 'I0.2', 'I0.3', 'I0.4', 'I0.5', 'I0.6', 'I0.7'].map((pin) => (
                    <option key={pin} value={pin}>
                      {pin}
                    </option>
                  ))}
                </select>
              </FieldRow>
            </div>
            <FieldRow label="Datasheet Spec / Note">
              <input
                type="text"
                value={String(props.spec_note ?? def?.meta?.spec ?? '')}
                placeholder="e.g. 2-Wire NO · Reed"
                onChange={(e) => onUpdateProperty(component.id, 'spec_note', e.target.value)}
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-2)] focus:outline-none focus:border-[var(--fs-accent)]"
              />
            </FieldRow>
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
          const isEnvSensor = component.type === 'ldr_sensor' || component.type === 'temp_sensor';
          const defaultMinV =
            component.type === 'laser_sensor'
              ? 12
              : component.type === 'ultrasonic_sensor' || component.type === 'pir_sensor'
                ? 4.5
                : component.type === 'ir_sensor' ||
                    component.type === 'ldr_sensor' ||
                    component.type === 'temp_sensor' ||
                    component.type === 'hall_sensor'
                  ? 3.3
                  : 10;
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
              <FieldRow label="Sensor Tag">
                <input
                  type="text"
                  value={String(props.tag ?? 'B1')}
                  placeholder="e.g. B1"
                  onChange={(e) => onUpdateProperty(component.id, 'tag', e.target.value)}
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                />
              </FieldRow>
              <div className="grid grid-cols-2 gap-2">
                <FieldRow label="Output Stage">
                  <select
                    value={String(props.output_type ?? 'PNP')}
                    onChange={(e) => onUpdateProperty(component.id, 'output_type', e.target.value)}
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                  >
                    <option value="PNP">PNP (Source)</option>
                    <option value="NPN">NPN (Sink)</option>
                  </select>
                </FieldRow>
                <FieldRow label="Switching Logic">
                  <select
                    value={String(props.contact_mode ?? 'NO')}
                    onChange={(e) => onUpdateProperty(component.id, 'contact_mode', e.target.value)}
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                  >
                    <option value="NO">NO (Light-ON)</option>
                    <option value="NC">NC (Dark-ON)</option>
                  </select>
                </FieldRow>
              </div>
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
                  <NumberRow
                    label="Hysteresis (Lux)"
                    value={Number(props.hysteresis_lux ?? 25)}
                    min={0}
                    max={500}
                    step={5}
                    onChange={(v) => onUpdateProperty(component.id, 'hysteresis_lux', v)}
                  />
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
                  <NumberRow
                    label="Hysteresis (°C)"
                    value={Number(props.hysteresis_c ?? 2)}
                    min={0}
                    max={25}
                    step={0.5}
                    onChange={(v) => onUpdateProperty(component.id, 'hysteresis_c', v)}
                  />
                </>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <NumberRow
                      label="Sensing Sn (mm)"
                      value={nomSn}
                      min={1}
                      max={10000}
                      step={component.type === 'optical_sensor' || component.type === 'laser_sensor' || component.type === 'ultrasonic_sensor' || component.type === 'pir_sensor' ? 25 : 1}
                      onChange={(v) => onUpdateProperty(component.id, 'sensing_range_mm', v)}
                    />
                    <NumberRow
                      label="Target Dist (mm)"
                      value={Number(props.target_distance_mm ?? 20)}
                      min={0}
                      max={15000}
                      step={distStep}
                      onChange={(v) => onUpdateProperty(component.id, 'target_distance_mm', v)}
                    />
                  </div>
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
                  <NumberRow
                    label="Hysteresis (mm)"
                    value={Number(props.hysteresis_mm ?? 1)}
                    min={0.1}
                    max={500}
                    step={0.5}
                    onChange={(v) => onUpdateProperty(component.id, 'hysteresis_mm', v)}
                  />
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
              {(component.type === 'inductive_sensor' || component.type === 'capacitive_sensor') && (
                <FieldRow label="Target Material">
                  <select
                    value={String(props.target_material ?? 'steel')}
                    onChange={(e) => onUpdateProperty(component.id, 'target_material', e.target.value)}
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                  >
                    <option value="steel">Steel (Fe360 · 1.0x)</option>
                    <option value="aluminum">Aluminum (0.4x / Dielectric)</option>
                    <option value="copper">Copper / Brass (0.35x)</option>
                    {component.type === 'capacitive_sensor' && (
                      <>
                        <option value="water">Water / Liquid (1.0x)</option>
                        <option value="wood">Wood / Paper (0.6x)</option>
                      </>
                    )}
                    <option value="plastic">Plastic / PVC</option>
                  </select>
                </FieldRow>
              )}
              {component.type === 'capacitive_sensor' && (
                <NumberRow
                  label="Sensitivity (%)"
                  value={Number(props.sensitivity ?? 100)}
                  min={20}
                  max={200}
                  step={10}
                  onChange={(v) => onUpdateProperty(component.id, 'sensitivity', v)}
                />
              )}
              {component.type === 'optical_sensor' && (
                <FieldRow label="Optical Mode">
                  <select
                    value={String(props.optical_mode ?? 'diffuse')}
                    onChange={(e) => onUpdateProperty(component.id, 'optical_mode', e.target.value)}
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                  >
                    <option value="diffuse">Diffuse Reflective</option>
                    <option value="retroreflective">Retroreflective (2x Range)</option>
                    <option value="thru_beam">Thru-Beam Emitter/Rx (4x)</option>
                  </select>
                </FieldRow>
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
              <div className="grid grid-cols-3 gap-1.5">
                <NumberRow
                  label="Min V"
                  compact
                  value={Number(props.supply_min_v ?? defaultMinV)}
                  min={2.5}
                  max={48}
                  step={0.5}
                  onChange={(v) => onUpdateProperty(component.id, 'supply_min_v', v)}
                />
                <NumberRow
                  label="Max V"
                  compact
                  value={Number(props.supply_max_v ?? (isEnvSensor ? 24 : 30))}
                  min={5}
                  max={60}
                  step={1}
                  onChange={(v) => onUpdateProperty(component.id, 'supply_max_v', v)}
                />
                <NumberRow
                  label="Load mA"
                  compact
                  value={Number(props.load_max_ma ?? 200)}
                  min={20}
                  max={1000}
                  step={25}
                  onChange={(v) => onUpdateProperty(component.id, 'load_max_ma', v)}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <FieldRow label="PLC Input Map">
                  <select
                    value={String(props.plc_input ?? '')}
                    onChange={(e) => onUpdateProperty(component.id, 'plc_input', e.target.value)}
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                  >
                    <option value="">Auto (I0.4–I0.7)</option>
                    {['I0.0', 'I0.1', 'I0.2', 'I0.3', 'I0.4', 'I0.5', 'I0.6', 'I0.7'].map((pin) => (
                      <option key={pin} value={pin}>
                        {pin}
                      </option>
                    ))}
                  </select>
                </FieldRow>
                <FieldRow label="Linked Cylinder">
                  <input
                    type="text"
                    value={String(props.cylinder_tag ?? '')}
                    placeholder="Optional (1A1)"
                    onChange={(e) => onUpdateProperty(component.id, 'cylinder_tag', e.target.value)}
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono uppercase text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                  />
                </FieldRow>
              </div>
              {String(props.cylinder_tag ?? '').trim() !== '' && (
                <div className="grid grid-cols-2 gap-2">
                  <NumberRow
                    label="Trigger Stroke (%)"
                    value={Math.round(Number(props.trigger_pos ?? 0.96) * 100)}
                    min={0}
                    max={100}
                    step={5}
                    onChange={(v) => onUpdateProperty(component.id, 'trigger_pos', v / 100)}
                  />
                  <NumberRow
                    label="Tolerance (%)"
                    value={Math.round(Number(props.tolerance ?? 0.06) * 100)}
                    min={2}
                    max={25}
                    step={1}
                    onChange={(v) => onUpdateProperty(component.id, 'tolerance', Math.max(0.02, Math.min(0.25, v / 100)))}
                  />
                </div>
              )}
              <FieldRow label="Datasheet Spec / Note">
                <input
                  type="text"
                  value={String(props.spec_note ?? def?.meta?.spec ?? '')}
                  placeholder="Custom spec or sensor note"
                  onChange={(e) => onUpdateProperty(component.id, 'spec_note', e.target.value)}
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-2)] focus:outline-none focus:border-[var(--fs-accent)]"
                />
              </FieldRow>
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

        {component.type === 'plc_8i8o' && (
          <div className="space-y-2">
            {onOpenPlcEditor && (
              <button
                type="button"
                onClick={() => onOpenPlcEditor(component.id)}
                className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-md text-xs font-semibold bg-[var(--fs-accent-soft)] hover:opacity-90 border border-[var(--fs-accent-border)] text-[var(--fs-accent-text)] transition-colors cursor-pointer"
              >
                <Cpu className="w-3.5 h-3.5" />
                <span>Open PLC Ladder / ST Editor</span>
              </button>
            )}
            <p className="text-[11px] text-[var(--fs-text-3)] leading-relaxed">
              Wire inputs <span className="font-mono text-[var(--fs-text-1)]">I0.0–I0.7</span> and outputs{' '}
              <span className="font-mono text-[var(--fs-text-1)]">Q0.0–Q0.7</span> to +24V/0V rails, reed sensors, and solenoids.
            </p>
          </div>
        )}

        {component.type === 'sticky_note' && (
          <div className="space-y-3 pt-2">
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

              {/* Live Input & Output GPIO Telemetry Grid */}
              <div className="space-y-1.5 pt-1">
                <div className="text-[10px] uppercase tracking-wider text-[var(--fs-text-3)] font-semibold">
                  Input Pins (HIGH &ge; {spec.logicHighThresholdV}V)
                </div>
                <div className="grid grid-cols-2 gap-1">
                  {spec.inputPins.map((pin) => {
                    const high = Boolean(simState?.plcInputs?.[pin]);
                    return (
                      <div
                        key={pin}
                        className={`flex items-center justify-between px-1.5 py-0.5 rounded border text-[10px] font-mono ${
                          high
                            ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                            : 'bg-[var(--fs-elevated)] border-[var(--fs-border)] text-[var(--fs-text-3)]'
                        }`}
                      >
                        <span>{pin}</span>
                        <span>{high ? 'HIGH' : 'LOW'}</span>
                      </div>
                    );
                  })}
                </div>
                <div className="text-[10px] uppercase tracking-wider text-[var(--fs-text-3)] font-semibold pt-1">
                  Output GPIOs ({spec.logicVoltage}V Drive / PWM)
                </div>
                <div className="grid grid-cols-2 gap-1">
                  {spec.outputPins.map((pin) => {
                    const analogV = simState?.mcuAnalogOutputs?.[pin];
                    const high = Boolean(simState?.plcOutputs?.[pin]);
                    const active = high || (analogV !== undefined && analogV > 0.05);
                    const labelV =
                      analogV !== undefined
                        ? `${analogV.toFixed(1)}V`
                        : high
                          ? `${spec.logicVoltage}V`
                          : '0V';
                    return (
                      <div
                        key={pin}
                        className={`flex items-center justify-between px-1.5 py-0.5 rounded border text-[10px] font-mono tabular-nums ${
                          active
                            ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                            : 'bg-[var(--fs-elevated)] border-[var(--fs-border)] text-[var(--fs-text-3)]'
                        }`}
                      >
                        <span>{pin}</span>
                        <span>{labelV}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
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
            <NumberRow
              label="Opto Input Impedance (Ω)"
              value={Number(props.resistance ?? 240)}
              min={80}
              max={2000}
              step={20}
              onChange={(v) => onUpdateProperty(component.id, 'resistance', v)}
            />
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

        {(component.type === 'solenoid' ||
          component.type === 'relay' ||
          component.type === 'relay_contact_no' ||
          component.type === 'relay_contact_nc') && (
          <FieldRow
            label={
              component.type === 'solenoid'
                ? 'Solenoid Tag'
                : component.type === 'relay'
                  ? 'Relay Coil Tag'
                  : 'Controlled By Relay Tag'
            }
          >
            <input
              type="text"
              value={String(props.tag ?? (component.type === 'solenoid' ? 'Y1' : 'K1'))}
              placeholder={component.type === 'solenoid' ? 'Y1' : 'K1'}
              onChange={(e) => onUpdateProperty(component.id, 'tag', e.target.value)}
              className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono uppercase text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
            />
          </FieldRow>
        )}

        {(component.type === 'lamp' ||
          component.type === 'led_indicator' ||
          component.type === 'solenoid' ||
          component.type === 'relay') && (
          <>
            <NumberRow
              label="Load Resistance (Ω)"
              value={Number(
                props.resistance ??
                  (component.type === 'solenoid'
                    ? 24
                    : component.type === 'relay'
                      ? 120
                      : component.type === 'led_indicator'
                        ? 220
                        : 48)
              )}
              min={1}
              max={10000}
              step={1}
              onChange={(v) => onUpdateProperty(component.id, 'resistance', v)}
            />
            {(component.type === 'solenoid' || component.type === 'relay') && (() => {
              const rCoil = Number(props.resistance ?? (component.type === 'solenoid' ? 24 : 120));
              const indMh = Number(props.inductance_mh ?? (component.type === 'solenoid' ? 40 : 80));
              const freqVal = Math.max(0, Number(props.frequency ?? 0));
              const effFreq = freqVal > 0 ? freqVal : (simState?.freqHz ?? 0);
              const { xlOhm, impedanceOhm } = computeInductiveImpedance(indMh, rCoil, effFreq);
              return (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <NumberRow
                      label="Coil Inductance (mH)"
                      value={indMh}
                      min={0}
                      max={5000}
                      step={5}
                      onChange={(v) => onUpdateProperty(component.id, 'inductance_mh', v)}
                    />
                    <NumberRow
                      label="Frequency (Hz)"
                      value={freqVal}
                      min={0}
                      max={10000}
                      step={1}
                      onChange={(v) => onUpdateProperty(component.id, 'frequency', v)}
                    />
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {[0, 50, 60, 400].map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => onUpdateProperty(component.id, 'frequency', f)}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums border transition-colors ${
                          freqVal === f
                            ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] border-[var(--fs-accent)]'
                            : 'bg-[var(--fs-surface-alt)] text-[var(--fs-text-3)] border-[var(--fs-border)] hover:text-[var(--fs-text-1)]'
                        }`}
                      >
                        {f === 0 ? 'DC (0)' : `${f} Hz`}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-[var(--fs-text-3)] bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] rounded px-2 py-1">
                    <span>XL {xlOhm.toFixed(2)} Ω</span>
                    <span>|Z| {impedanceOhm.toFixed(2)} Ω</span>
                  </div>
                </>
              );
            })()}
            <FieldRow label="PLC Output Map">
              <select
                aria-label="Actuator PLC Output Map"
                value={String(props.plc_output ?? '')}
                onChange={(e) => onUpdateProperty(component.id, 'plc_output', e.target.value)}
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
              >
                <option value="">Unassigned</option>
                {PLC_DO_CHANNELS.map((pin) => (
                  <option key={pin} value={pin}>
                    {pin}
                  </option>
                ))}
              </select>
            </FieldRow>
          </>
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
            <div className="grid grid-cols-2 gap-2">
              <NumberRow
                label="Vbe Turn-On (V)"
                value={Number(props.vbe_on ?? 0.7)}
                min={0.3}
                max={2}
                step={0.1}
                onChange={(v) => onUpdateProperty(component.id, 'vbe_on', v)}
              />
              <NumberRow
                label="Rce On (Ω)"
                value={Number(props.r_on ?? 1.5)}
                min={0.1}
                max={100}
                step={0.5}
                onChange={(v) => onUpdateProperty(component.id, 'r_on', v)}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <NumberRow
                label="Rbe Input (Ω)"
                value={Number(props.r_be ?? 1000)}
                min={100}
                max={50000}
                step={100}
                onChange={(v) => onUpdateProperty(component.id, 'r_be', v)}
              />
              <NumberRow
                label="Max Ic (A)"
                value={Number(props.max_current_a ?? 2)}
                min={0.1}
                max={50}
                step={0.5}
                onChange={(v) => onUpdateProperty(component.id, 'max_current_a', v)}
              />
            </div>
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
            <div className="grid grid-cols-2 gap-2">
              <NumberRow
                label="Gate Threshold Vgs (V)"
                value={Number(props.v_th ?? 2.0)}
                min={0.8}
                max={10}
                step={0.2}
                onChange={(v) => onUpdateProperty(component.id, 'v_th', v)}
              />
              <NumberRow
                label="Rds(on) (Ω)"
                value={Number(props.r_ds_on ?? 0.2)}
                min={0.05}
                max={20}
                step={0.05}
                onChange={(v) => onUpdateProperty(component.id, 'r_ds_on', v)}
              />
            </div>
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
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <NumberRow
                label="LED Vf (V)"
                value={Number(props.vf ?? 1.2)}
                min={0.8}
                max={3.5}
                step={0.1}
                onChange={(v) => onUpdateProperty(component.id, 'vf', v)}
              />
              <NumberRow
                label="LED Series R (Ω)"
                value={Number(props.r_led ?? 100)}
                min={20}
                max={2000}
                step={10}
                onChange={(v) => onUpdateProperty(component.id, 'r_led', v)}
              />
            </div>
            <NumberRow
              label="Phototransistor Ron (Ω)"
              value={Number(props.r_on ?? 2.0)}
              min={0.2}
              max={100}
              step={0.5}
              onChange={(v) => onUpdateProperty(component.id, 'r_on', v)}
            />
            <div className="rounded border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] px-2 py-1 text-[11px] font-mono tabular-nums flex items-center justify-between">
              <span className="text-[var(--fs-text-3)]">Isolated Output</span>
              <span className={simState?.actuated ? 'text-emerald-400 font-semibold' : 'text-[var(--fs-text-3)]'}>
                {simState?.actuated ? 'COUPLED (ON)' : 'ISOLATED (OFF)'}
              </span>
            </div>
          </div>
        )}

        {component.type === 'dc_motor' && (
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <NumberRow
                label="Armature R (Ω)"
                value={Number(props.resistance ?? 12)}
                min={0.5}
                max={500}
                step={1}
                onChange={(v) => onUpdateProperty(component.id, 'resistance', v)}
              />
              <NumberRow
                label="Rated Voltage (V)"
                value={Number(props.rated_v ?? 12)}
                min={1}
                max={48}
                step={1}
                onChange={(v) => onUpdateProperty(component.id, 'rated_v', v)}
              />
            </div>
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
            <div className="grid grid-cols-2 gap-2">
              <NumberRow
                label="Logic Threshold (V)"
                value={Number(props.threshold_v ?? 2.0)}
                min={0.8}
                max={12}
                step={0.2}
                onChange={(v) => onUpdateProperty(component.id, 'threshold_v', v)}
              />
              <NumberRow
                label="Preview Digit (-1=Pins)"
                value={Number(props.manual_digit ?? -1)}
                min={-1}
                max={15}
                step={1}
                onChange={(v) => onUpdateProperty(component.id, 'manual_digit', v)}
              />
            </div>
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
            <FieldRow label="Display Row 1 (16 chars)">
              <input
                type="text"
                maxLength={16}
                value={String(props.line1 ?? 'FluidSim Studio')}
                onChange={(e) => onUpdateProperty(component.id, 'line1', e.target.value)}
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
              />
            </FieldRow>
            <FieldRow label="Display Row 2 (16 chars)">
              <input
                type="text"
                maxLength={16}
                value={String(props.line2 ?? 'Ready 5.0V')}
                onChange={(e) => onUpdateProperty(component.id, 'line2', e.target.value)}
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
              />
            </FieldRow>
          </div>
        )}

        {INTERACTIVE_SWITCH_TYPES.has(component.type) && (
          <>
            <FieldRow label="PLC Input Map">
              <select
                aria-label="Switch PLC Input Map"
                value={String(props.plc_input ?? '')}
                onChange={(e) => onUpdateProperty(component.id, 'plc_input', e.target.value)}
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
              >
                <option value="">Auto ({component.type === 'estop_nc' ? 'I0.1' : 'I0.0'})</option>
                {PLC_DI_CHANNELS.map((pin) => (
                  <option key={pin} value={pin}>
                    {pin}
                  </option>
                ))}
              </select>
            </FieldRow>
            <p className="text-[11px] text-[var(--fs-text-3)] leading-relaxed">
              {component.type === 'estop_nc'
                ? 'Normally-closed latching emergency stop. Use the button above or double-click on the canvas to press or twist-reset.'
                : component.type === 'switch_push_nc'
                  ? 'Normally-closed pushbutton contact. Opens the circuit while actuated.'
                  : 'Manual electrical contact. Click the toggle button above or double-click on the canvas to change state.'}
            </p>
          </>
        )}

        {/* Universal Motor, MCU, Sensor & Device ± Efficiency (η) Control */}
        {(MOTOR_TYPES.has(component.type) ||
          CYLINDER_TYPES.has(component.type) ||
          PRESSURE_SOURCE_TYPES.has(component.type) ||
          AC_SOURCE_TYPES.has(component.type) ||
          MCU_TYPES.has(component.type) ||
          INDUSTRIAL_SENSOR_TYPES.has(component.type) ||
          component.type === 'dc_supply' ||
          component.type === 'battery' ||
          component.type === 'rail_24v' ||
          component.type === 'current_source' ||
          component.type === 'buck_converter' ||
          component.type === 'ssr_module' ||
          component.type === 'relay_module' ||
          component.type === 'circuit_breaker' ||
          component.type === 'lamp' ||
          component.type === 'led_indicator' ||
          component.type === 'buzzer' ||
          component.type === 'solenoid' ||
          component.type === 'relay' ||
          component.type === 'resistor' ||
          component.type === 'potentiometer' ||
          component.type === 'capacitor' ||
          component.type === 'inductor' ||
          DIODE_TYPES.has(component.type) ||
          SEMICONDUCTOR_TYPES.has(component.type) ||
          component.type === 'dc_motor' ||
          component.type === 'servo_motor' ||
          component.type === 'bridge_rectifier' ||
          component.type === 'transformer') && (() => {
          const fallbackMotorEff =
            props.vol_eff !== undefined || props.mech_eff !== undefined
              ? Math.round(Number(props.vol_eff ?? 0.92) * Number(props.mech_eff ?? 0.9) * 100)
              : 85;
          const defaultNominal = MOTOR_TYPES.has(component.type)
            ? fallbackMotorEff
            : MCU_TYPES.has(component.type)
              ? 90
              : INDUSTRIAL_SENSOR_TYPES.has(component.type)
                ? 94
                : def?.defaults.efficiency ?? 90;
          const currentEff = Math.max(
            10,
            Math.min(100, Math.round(Number(props.efficiency ?? defaultNominal)))
          );
          const currentBias = clampNumber(
            Number(props.efficiency_bias ?? 0),
            EFFICIENCY_BIAS_MIN_PCT,
            EFFICIENCY_BIAS_MAX_PCT
          );
          const currentTol = clampNumber(
            Number(props.efficiency_tolerance ?? 0),
            0,
            EFFICIENCY_TOLERANCE_MAX_PCT
          );
          const liveEff = simState?.efficiencyPct;
          const liveDelta = simState?.efficiencyDeltaPct;
          const applyEfficiency = (nextEff: number) => {
            const clamped = Math.max(10, Math.min(100, Math.round(nextEff)));
            if (MOTOR_TYPES.has(component.type)) {
              const factor = Number(Math.sqrt(clamped / 100).toFixed(3));
              onUpdateProperties(component.id, {
                efficiency: clamped,
                vol_eff: factor,
                mech_eff: factor,
              });
            } else if (PRESSURE_SOURCE_TYPES.has(component.type)) {
              onUpdateProperties(component.id, {
                efficiency: clamped,
                volumetric_efficiency: Number((clamped / 100).toFixed(3)),
              });
            } else {
              onUpdateProperty(component.id, 'efficiency', clamped);
            }
          };
          return (
            <div className="pt-2 mt-2 border-t border-[var(--fs-border)] space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[var(--fs-accent-text)]">Device Efficiency (±η)</span>
                <div className="flex items-center gap-1.5 font-mono tabular-nums">
                  {liveDelta !== undefined && Math.abs(liveDelta) >= 0.05 && (
                    <span
                      className={`px-1 py-0.25 rounded text-[10px] font-semibold border ${
                        liveDelta < 0
                          ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                          : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      }`}
                    >
                      Δ {liveDelta >= 0 ? '+' : ''}{liveDelta.toFixed(1)}%
                    </span>
                  )}
                  <span className="font-semibold text-[var(--fs-text-1)]">
                    {liveEff !== undefined ? `${liveEff.toFixed(1)}%` : `${currentEff}%`}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="range"
                  aria-label="Device Efficiency (%)"
                  min={10}
                  max={100}
                  step={1}
                  value={currentEff}
                  onChange={(e) => applyEfficiency(Number(e.target.value))}
                  className="flex-1 accent-emerald-500 cursor-pointer"
                />
                <input
                  type="number"
                  aria-label="Efficiency Percentage"
                  min={10}
                  max={100}
                  step={1}
                  value={currentEff}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n) && n >= 10 && n <= 100) applyEfficiency(n);
                  }}
                  className="w-14 bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 text-xs font-mono tabular-nums text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                />
              </div>

              {/* ± Calibration Bias Trim & Random Variance */}
              <div className="rounded border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-2 space-y-1.5">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-[var(--fs-text-3)] font-medium">± Calibration Trim</span>
                  <span
                    className={`font-mono tabular-nums font-semibold ${
                      currentBias < 0
                        ? 'text-amber-300'
                        : currentBias > 0
                          ? 'text-emerald-300'
                          : 'text-[var(--fs-text-2)]'
                    }`}
                  >
                    {currentBias >= 0 ? '+' : ''}{currentBias.toFixed(1)}%
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-1">
                  {([-5, -1, 0, 1, 5] as const).map((stepDelta) => (
                    <button
                      key={stepDelta}
                      type="button"
                      onClick={() => {
                        const next = stepDelta === 0 ? 0 : adjustEfficiencyBias(currentBias, stepDelta);
                        onUpdateProperty(component.id, 'efficiency_bias', next);
                      }}
                      className={`py-0.5 rounded text-[10px] font-mono tabular-nums border transition-colors cursor-pointer ${
                        stepDelta === 0 && currentBias === 0
                          ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent)] text-[var(--fs-accent-text)]'
                          : 'bg-[var(--fs-elevated)] border-[var(--fs-border)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated-hover)]'
                      }`}
                    >
                      {stepDelta === 0 ? '0%' : stepDelta > 0 ? `+${stepDelta}%` : `${stepDelta}%`}
                    </button>
                  ))}
                </div>
                <input
                  type="range"
                  aria-label="Efficiency Calibration Bias (%)"
                  min={EFFICIENCY_BIAS_MIN_PCT}
                  max={EFFICIENCY_BIAS_MAX_PCT}
                  step={0.5}
                  value={currentBias}
                  onChange={(e) => onUpdateProperty(component.id, 'efficiency_bias', Number(e.target.value))}
                  className="w-full accent-sky-500 cursor-pointer"
                />

                <div className="flex items-center justify-between text-[10px] pt-0.5">
                  <span className="text-[var(--fs-text-3)] font-medium">± Real-Life Tolerance</span>
                  <span className="font-mono tabular-nums text-[var(--fs-text-1)]">±{currentTol.toFixed(1)}%</span>
                </div>
                <input
                  type="range"
                  aria-label="Device Efficiency Tolerance (±%)"
                  min={0}
                  max={EFFICIENCY_TOLERANCE_MAX_PCT}
                  step={0.5}
                  value={currentTol}
                  onChange={(e) => onUpdateProperty(component.id, 'efficiency_tolerance', Number(e.target.value))}
                  className="w-full accent-amber-500 cursor-pointer"
                />
              </div>

              {simState && (simState.inputPowerW !== undefined || simState.outputPowerW !== undefined) && (
                <div className="grid grid-cols-3 gap-1 text-[10px] font-mono tabular-nums bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] rounded p-1.5">
                  <div>
                    <div className="text-[var(--fs-text-4)]">IN</div>
                    <div className="text-[var(--fs-text-1)]">{(simState.inputPowerW ?? 0).toFixed(1)}W</div>
                  </div>
                  <div>
                    <div className="text-[var(--fs-text-4)]">OUT</div>
                    <div className="text-emerald-400">{(simState.outputPowerW ?? 0).toFixed(1)}W</div>
                  </div>
                  <div>
                    <div className="text-[var(--fs-text-4)]">LOSS</div>
                    <div className="text-amber-400">{(simState.lossW ?? 0).toFixed(1)}W</div>
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {(() => {
          const faultOptions = getAvailableFaultsForComponent(component.type);
          if (faultOptions.length === 0) {
            const hasParams =
              PRESSURE_SOURCE_TYPES.has(component.type) ||
              CYLINDER_TYPES.has(component.type) ||
              MOTOR_TYPES.has(component.type) ||
              GAUGE_TYPES.has(component.type) ||
              METER_TYPES.has(component.type) ||
              PASSIVE_TYPES.has(component.type) ||
              AC_SOURCE_TYPES.has(component.type) ||
              INTERACTIVE_SWITCH_TYPES.has(component.type) ||
              LIMIT_SWITCH_TYPES.has(component.type) ||
              INDUSTRIAL_SENSOR_TYPES.has(component.type) ||
              DIRECTIONAL_VALVE_TYPES.has(component.type) ||
              TIME_DELAY_VALVE_TYPES.has(component.type) ||
              MCU_TYPES.has(component.type) ||
              component.type === 'relief_valve' ||
              component.type === 'sequence_valve' ||
              component.type === 'pressure_reducer' ||
              component.type === 'air_service_unit' ||
              component.type === 'check_valve' ||
              component.type === 'pilot_check_valve' ||
              component.type === 'tank' ||
              component.type === 'throttle' ||
              component.type === 'one_way_flow_control' ||
              component.type === 'accumulator' ||
              component.type === 'dc_supply' ||
              component.type === 'battery' ||
              component.type === 'rail_24v' ||
              component.type === 'current_source' ||
              component.type === 'lamp' ||
              component.type === 'led_indicator' ||
              component.type === 'buzzer' ||
              component.type === 'solenoid' ||
              component.type === 'relay' ||
              component.type === 'relay_module' ||
              component.type === 'relay_contact_no' ||
              component.type === 'relay_contact_nc' ||
              component.type === 'fuse' ||
              component.type === 'circuit_breaker' ||
              component.type === 'buck_converter' ||
              component.type === 'ssr_module' ||
              PROTEUS_COMPONENT_TYPES.has(component.type) ||
              component.type === 'timer' ||
              component.type === 'plc' ||
              component.type === 'plc_8i8o';
            if (!hasParams) {
              return (
                <p className="text-xs text-[var(--fs-text-4)]">
                  No configurable parameters for this component.
                </p>
              );
            }
            return null;
          }

          const activeFault: ComponentFaultMode = getComponentFaultMode(component);
          const activeMeta = faultOptions.find((o) => o.id === activeFault) ?? faultOptions[0];
          return (
            <div className="pt-2.5 mt-2.5 border-t border-[var(--fs-border)] space-y-2">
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
              <p
                className={`text-[11px] leading-snug ${
                  activeFault !== 'none' ? 'text-amber-300' : 'text-[var(--fs-text-4)]'
                }`}
              >
                {activeMeta.description}
              </p>
            </div>
          );
        })()}
      </div>
    </div>
  );
};

const FieldRow: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <label className="block space-y-1">
    <span className="text-[11px] text-[var(--fs-text-3)]">{label}</span>
    {children}
  </label>
);

const NumberRow: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  compact?: boolean;
  onChange: (v: number) => void;
}> = ({ label, value, min, max, step = 1, compact = false, onChange }) => {
  const [draft, setDraft] = useState(String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(String(value));
    }
  }, [value, focused]);

  return (
    <FieldRow label={label}>
      <input
        type="number"
        value={focused ? draft : String(value)}
        min={min}
        max={max}
        step={step}
        onFocus={() => {
          setFocused(true);
          setDraft(String(value));
        }}
        onBlur={() => {
          setFocused(false);
          const trimmed = draft.trim();
          if (trimmed === '' || trimmed === '-') {
            setDraft(String(value));
            return;
          }
          const parsed = Number(trimmed);
          if (!Number.isNaN(parsed)) {
            onChange(Math.min(max, Math.max(min, parsed)));
          } else {
            setDraft(String(value));
          }
        }}
        onChange={(e) => {
          const next = e.target.value;
          setDraft(next);
          if (next.trim() === '' || next === '-') return;
          const parsed = Number(next);
          if (!Number.isNaN(parsed)) {
            onChange(parsed);
          }
        }}
        className={`w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded ${
          compact ? 'px-1.5' : 'px-2'
        } py-1 text-xs font-mono tabular-nums text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]`}
      />
    </FieldRow>
  );
};

const CheckboxRow: React.FC<{
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}> = ({ label, checked, onChange }) => (
  <label className="flex items-center justify-between py-1 cursor-pointer">
    <span className="text-xs text-[var(--fs-text-2)]">{label}</span>
    <input
      type="checkbox"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      className="w-4 h-4 accent-sky-500 rounded cursor-pointer"
    />
  </label>
);

const LiveRow: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="flex items-center justify-between">
    <span className="text-[var(--fs-text-3)]">{label}</span>
    <span className="font-mono tabular-nums font-medium text-[var(--fs-text-1)]">{value}</span>
  </div>
);

const WireColorControl: React.FC<{
  label?: string;
  color: string | undefined;
  onChangeColor: (color: string | undefined, coalesce?: boolean) => void;
}> = ({ label = 'Wire Color', color, onChangeColor }) => {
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

      <p className="text-[10px] text-[var(--fs-text-4)] leading-snug">
        Overrides default hydraulic/electrical coloring for schematic grouping and is saved with the circuit.
      </p>
    </div>
  );
};
