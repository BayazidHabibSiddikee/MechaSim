import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import { ArrowLeftRight, Activity, ChevronDown, ChevronUp, Download, GitCommitHorizontal, Layers, Trash2 } from 'lucide-react';
import {
  CrosshairPointerState,
  RechartsCrosshairCursor,
  renderRechartsCoordinateTooltip,
} from './RechartsCrosshair';
import { CircuitComponent, SimMode } from '../types/circuit';
import {
  CYLINDER_TYPES,
  DIRECTIONAL_VALVE_TYPES,
  ELECTRICAL_TYPES,
  INDUSTRIAL_SENSOR_TYPES,
  LIMIT_SWITCH_TYPES,
  METER_TYPES,
} from '../symbols/catalog';
import { buildTelemetryCsvFilename, formatDisplacementStepCsv, formatTelemetryCsv } from '../utils/telemetryCsv';
import {
  buildDisplacementStepSvg,
  buildTelemetryPressureFlowSvg,
  downloadTextArtifact,
  exportSvgStringToPng,
  sanitizeExportSlug,
} from '../utils/graphExport';
import {
  DomainScaleMode,
  DomainSignalOption,
  buildCrossDomainOverlaySeries,
  buildDomainComparisonSvg,
  discoverDomainSignals,
  formatDomainComparisonCsv,
  pickDefaultCrossDomainPair,
} from '../utils/domainComparison';

export interface TelemetryPoint {
  t: number;
  pressure: number;
  pressureB?: number;
  flow: number;
  voltage?: number;
  currentA?: number;
  measuredValue?: number;
  measuredUnit?: string;
  positionPct?: number;
  speedRpm?: number;
  energized?: number;
}

export interface DisplacementStepPoint {
  t: number;
  [channelKey: string]: number;
}

export type TelemetryTab = 'pressure' | 'displacement' | 'comparison';

interface TelemetryGraphProps {
  open: boolean;
  onToggleOpen: () => void;
  selectedComponent: CircuitComponent | null;
  components: CircuitComponent[];
  onSelectComponent: (id: string) => void;
  series: TelemetryPoint[];
  telemetryHistory?: Record<string, TelemetryPoint[]>;
  displacementSeries?: DisplacementStepPoint[];
  simRunning: boolean;
  plcRunning?: boolean;
  simMode?: SimMode;
  defaultTab?: TelemetryTab;
  onClearSeries: () => void;
}

const CYL_COLORS = ['#38BDF8', '#A78BFA', '#2DD4BF', '#FB923C'];
const DIG_COLORS = ['#F59E0B', '#10B981', '#F43F5E', '#60A5FA', '#E879F9', '#FACC15'];

export const TelemetryGraph: React.FC<TelemetryGraphProps> = ({
  open,
  onToggleOpen,
  selectedComponent,
  components,
  onSelectComponent,
  series,
  telemetryHistory,
  displacementSeries = [],
  simRunning,
  plcRunning = false,
  simMode = 'master',
  defaultTab = 'pressure',
  onClearSeries,
}) => {
  const showPressureFlowTab = simMode !== 'electrical';
  const [activeTab, setActiveTab] = useState<TelemetryTab>(
    !showPressureFlowTab && defaultTab === 'pressure' ? 'comparison' : defaultTab
  );
  const effectiveTab: TelemetryTab =
    !showPressureFlowTab && activeTab === 'pressure' ? 'comparison' : activeTab;
  const [compareScaleMode, setCompareScaleMode] = useState<DomainScaleMode>('dual');
  const [userSignalAId, setUserSignalAId] = useState<string>('');
  const [userSignalBId, setUserSignalBId] = useState<string>('');
  const [userSignalCId, setUserSignalCId] = useState<string>('');
  const [telemetryPointer, setTelemetryPointer] = useState<CrosshairPointerState | null>(null);
  const [dispUpperPointer, setDispUpperPointer] = useState<CrosshairPointerState | null>(null);
  const [dispLowerPointer, setDispLowerPointer] = useState<CrosshairPointerState | null>(null);
  const [comparePointer, setComparePointer] = useState<CrosshairPointerState | null>(null);

  const latest = series.length > 0 ? series[series.length - 1] : null;
  const isDoubleCylinder =
    selectedComponent != null &&
    CYLINDER_TYPES.has(selectedComponent.type) &&
    selectedComponent.type !== 'cylinder_single' &&
    selectedComponent.type !== 'plunger_cylinder' &&
    selectedComponent.type !== 'pneu_cylinder_single';

  const isElectricalOrMeter =
    selectedComponent != null &&
    (METER_TYPES.has(selectedComponent.type) || ELECTRICAL_TYPES.has(selectedComponent.type));

  const primaryAxisMeta = useMemo(() => {
    if (!selectedComponent || !isElectricalOrMeter) {
      return {
        primaryKey: 'pressure' as const,
        primaryLabel: isDoubleCylinder ? 'Port A Pressure' : 'Pressure',
        primaryUnit: 'bar',
        secondaryKey: 'flow' as const,
        secondaryLabel: 'Flow Rate',
        secondaryUnit: 'L/min',
      };
    }
    const t = selectedComponent.type;
    if (t === 'ammeter' || t === 'current_probe') {
      return {
        primaryKey: 'measuredValue' as const,
        primaryLabel: 'Measured Current',
        primaryUnit: 'A',
        secondaryKey: 'voltage' as const,
        secondaryLabel: 'Node Voltage',
        secondaryUnit: 'V',
      };
    }
    if (t === 'wattmeter') {
      return {
        primaryKey: 'measuredValue' as const,
        primaryLabel: 'Active Power',
        primaryUnit: 'W',
        secondaryKey: 'currentA' as const,
        secondaryLabel: 'Current',
        secondaryUnit: 'A',
      };
    }
    if (t === 'bode_plotter') {
      return {
        primaryKey: 'measuredValue' as const,
        primaryLabel: 'Bode Gain',
        primaryUnit: 'dB',
        secondaryKey: 'voltage' as const,
        secondaryLabel: 'Output V',
        secondaryUnit: 'V',
      };
    }
    if (t === 'frequency_counter') {
      return {
        primaryKey: 'measuredValue' as const,
        primaryLabel: 'Frequency',
        primaryUnit: 'Hz',
        secondaryKey: 'voltage' as const,
        secondaryLabel: 'Signal V',
        secondaryUnit: 'V',
      };
    }
    if (t === 'voltmeter' || t === 'voltage_probe' || t === 'multimeter' || t === 'oscilloscope_2ch') {
      const unit = latest?.measuredUnit || 'V';
      return {
        primaryKey: 'measuredValue' as const,
        primaryLabel: t === 'multimeter' ? `DMM (${unit})` : 'Measured Voltage',
        primaryUnit: unit,
        secondaryKey: 'currentA' as const,
        secondaryLabel: 'Current',
        secondaryUnit: 'A',
      };
    }
    return {
      primaryKey: 'voltage' as const,
      primaryLabel: 'Voltage',
      primaryUnit: 'V',
      secondaryKey: 'currentA' as const,
      secondaryLabel: 'Current',
      secondaryUnit: 'A',
    };
  }, [selectedComponent, isElectricalOrMeter, isDoubleCylinder, latest?.measuredUnit]);

  // Derive FluidSIM Displacement-Step Diagram tracks dynamically from circuit components + workspace PLC
  const hasLadderActivity = useMemo(() => {
    if (plcRunning) return true;
    return displacementSeries.some(
      (pt) =>
        pt['ladder_Q0.0'] ||
        pt['ladder_Q0.1'] ||
        pt['ladder_I0.0'] ||
        pt['ladder_I0.2'] ||
        pt['ladder_I0.3']
    );
  }, [plcRunning, displacementSeries]);

  const { cylTracks, digitalTracks } = useMemo(() => {
    const cyls: Array<{ key: string; label: string; color: string }> = [];
    const digs: Array<{ key: string; label: string; color: string }> = [];
    let hasSchematicPlc = false;

    for (const c of components) {
      if (CYLINDER_TYPES.has(c.type)) {
        const tag = String(c.properties.tag ?? '').trim();
        cyls.push({
          key: `cyl_${c.id}`,
          label: tag ? `${tag} Stroke` : c.name,
          color: CYL_COLORS[cyls.length % CYL_COLORS.length],
        });
      }
      if (c.type === 'plc_8i8o' || c.type === 'plc_16i16o') {
        hasSchematicPlc = true;
      }
    }

    // Prioritize schematic Solenoids (Y1/Y2), Reed Switches (a0/a1), Compact PLC I/Q, and Directional Valves
    for (const c of components) {
      if (c.type === 'solenoid' && digs.length < 6) {
        const tag = String(c.properties.tag ?? 'Y1').toUpperCase();
        digs.push({
          key: `sol_${c.id}`,
          label: `Coil ${tag}`,
          color: DIG_COLORS[digs.length % DIG_COLORS.length],
        });
      }
    }
    for (const c of components) {
      if (LIMIT_SWITCH_TYPES.has(c.type) && digs.length < 6) {
        const tag = String(c.properties.tag ?? 'a0');
        digs.push({
          key: `lim_${c.id}`,
          label: `Reed ${tag}`,
          color: DIG_COLORS[digs.length % DIG_COLORS.length],
        });
      } else if (INDUSTRIAL_SENSOR_TYPES.has(c.type) && digs.length < 6) {
        const tag = String(c.properties.tag ?? 'B1');
        digs.push({
          key: `sen_${c.id}`,
          label: `Sens ${tag}`,
          color: DIG_COLORS[digs.length % DIG_COLORS.length],
        });
      }
    }
    for (const c of components) {
      if ((c.type === 'plc_8i8o' || c.type === 'plc_16i16o') && digs.length < 6) {
        for (const pin of ['Q0.0', 'Q0.1', 'I0.0', 'I0.1']) {
          if (digs.length < 6) {
            digs.push({
              key: `plc_${c.id}_${pin}`,
              label: `PLC ${pin}`,
              color: DIG_COLORS[digs.length % DIG_COLORS.length],
            });
          }
        }
      }
    }
    // Include workspace IEC 61131-3 Ladder PLC waveforms when active and no schematic PLC block is present
    if (!hasSchematicPlc && hasLadderActivity) {
      const ladderPins: Array<{ pin: string; label: string }> = [
        { pin: 'Q0.0', label: 'PLC Q0.0' },
        { pin: 'Q0.1', label: 'PLC Q0.1' },
        { pin: 'I0.0', label: 'PLC I0.0' },
        { pin: 'I0.2', label: 'PLC I0.2' },
        { pin: 'I0.3', label: 'PLC I0.3' },
      ];
      for (const lp of ladderPins) {
        if (digs.length < 6) {
          digs.push({
            key: `ladder_${lp.pin}`,
            label: lp.label,
            color: DIG_COLORS[digs.length % DIG_COLORS.length],
          });
        }
      }
    }
    if (digs.length < 3) {
      for (const c of components) {
        if (DIRECTIONAL_VALVE_TYPES.has(c.type) && digs.length < 6) {
          digs.push({
            key: `val_${c.id}`,
            label: c.name,
            color: DIG_COLORS[digs.length % DIG_COLORS.length],
          });
        }
      }
    }

    return { cylTracks: cyls, digitalTracks: digs };
  }, [components, hasLadderActivity]);

  // Offset digital step tracks cleanly into stacked 0..1 bands so waveforms never overlap
  const stackedDigitalData = useMemo(() => {
    if (digitalTracks.length === 0 || displacementSeries.length === 0) return [];
    return displacementSeries.map((pt) => {
      const row: Record<string, number> = { t: pt.t };
      digitalTracks.forEach((tr, idx) => {
        const laneBase = (digitalTracks.length - 1 - idx) * 1.35;
        const val = pt[tr.key] ? 1 : 0;
        row[tr.key] = Number((laneBase + val * 0.85).toFixed(2));
        row[`raw_${tr.key}`] = val;
      });
      return row;
    });
  }, [displacementSeries, digitalTracks]);

  const digitalYMax = Math.max(1.2, digitalTracks.length * 1.35);

  const canExportCsv =
    effectiveTab === 'displacement'
      ? displacementSeries.length > 0
      : Boolean(selectedComponent && series.length > 0);

  const handleExportTelemetryCsv = () => {
    if (effectiveTab === 'displacement') {
      if (displacementSeries.length === 0) return;
      const cols = [...cylTracks, ...digitalTracks];
      const csv = formatDisplacementStepCsv(displacementSeries, cols);
      downloadTextArtifact(csv, 'displacement-step-diagram.csv', 'text/csv;charset=utf-8');
      return;
    }

    if (!selectedComponent || series.length === 0) return;
    const csv = formatTelemetryCsv(selectedComponent.name, series, isDoubleCylinder, {
      isElectricalOrMeter,
      defaultUnit: primaryAxisMeta.primaryUnit,
    });
    downloadTextArtifact(
      csv,
      buildTelemetryCsvFilename(selectedComponent.name),
      'text/csv;charset=utf-8'
    );
  };

  const effectiveTelemetryHistory = useMemo(() => {
    if (telemetryHistory && Object.keys(telemetryHistory).length > 0) {
      return telemetryHistory;
    }
    if (selectedComponent && series.length > 0) {
      return { [selectedComponent.id]: series };
    }
    return telemetryHistory ?? {};
  }, [telemetryHistory, selectedComponent, series]);

  const domainSignalOptions = useMemo(
    () => discoverDomainSignals(components, effectiveTelemetryHistory),
    [components, effectiveTelemetryHistory]
  );

  const defaultPair = useMemo(
    () => pickDefaultCrossDomainPair(domainSignalOptions, selectedComponent?.id),
    [domainSignalOptions, selectedComponent?.id]
  );

  const resolvedSignalA: DomainSignalOption | null = useMemo(() => {
    const found = domainSignalOptions.find((o) => o.id === userSignalAId);
    if (found) return found;
    return domainSignalOptions.find((o) => o.id === defaultPair.signalAId) ?? domainSignalOptions[0] ?? null;
  }, [domainSignalOptions, userSignalAId, defaultPair.signalAId]);

  const resolvedSignalB: DomainSignalOption | null = useMemo(() => {
    const found = domainSignalOptions.find((o) => o.id === userSignalBId);
    if (found) return found;
    return domainSignalOptions.find((o) => o.id === defaultPair.signalBId) ?? domainSignalOptions[1] ?? null;
  }, [domainSignalOptions, userSignalBId, defaultPair.signalBId]);

  const resolvedSignalC: DomainSignalOption | null = useMemo(() => {
    if (!userSignalCId) return null;
    return domainSignalOptions.find((o) => o.id === userSignalCId) ?? null;
  }, [domainSignalOptions, userSignalCId]);

  const comparisonOverlay = useMemo(
    () =>
      buildCrossDomainOverlaySeries(
        effectiveTelemetryHistory,
        resolvedSignalA,
        resolvedSignalB,
        resolvedSignalC,
        compareScaleMode
      ),
    [effectiveTelemetryHistory, resolvedSignalA, resolvedSignalB, resolvedSignalC, compareScaleMode]
  );

  const handleSwapComparisonSignals = () => {
    const curA = resolvedSignalA?.id ?? '';
    const curB = resolvedSignalB?.id ?? '';
    setUserSignalAId(curB);
    setUserSignalBId(curA);
  };

  return (
    <section
      aria-label="Real-time telemetry and displacement-step diagram"
      className="shrink-0 bg-[var(--fs-surface-alt)] border-t border-[var(--fs-border)] flex flex-col select-none"
    >
      {/* Header Bar */}
      <div className="h-9 px-3.5 flex items-center justify-between gap-3 border-b border-[var(--fs-border)]">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onToggleOpen}
            className="flex items-center gap-1.5 text-xs font-semibold text-[var(--fs-text-1)] hover:text-[var(--fs-accent-text)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Activity className="w-3.5 h-3.5" style={{ color: 'var(--fs-accent-text)' }} />
            <span>Diagnostics</span>
            {open ? (
              <ChevronDown className="w-3.5 h-3.5 text-[var(--fs-text-3)]" />
            ) : (
              <ChevronUp className="w-3.5 h-3.5 text-[var(--fs-text-3)]" />
            )}
          </button>

          {/* Tab Switcher: Pressure & Flow (Hydraulic/Pneumatic/All Systems), Displacement-Step & Domain Comparison */}
          <div className="flex items-center p-0.5 bg-[var(--fs-input)] border border-[var(--fs-border)] rounded">
            {showPressureFlowTab && (
              <button
                type="button"
                data-testid="telemetry-tab-pressure"
                onClick={() => {
                  setActiveTab('pressure');
                  if (!open) onToggleOpen();
                }}
                className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  effectiveTab === 'pressure'
                    ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)]'
                    : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                }`}
              >
                {isElectricalOrMeter ? 'Instrument & Signal Graph' : 'Pressure & Flow'}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setActiveTab('displacement');
                if (!open) onToggleOpen();
              }}
              className={`flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                effectiveTab === 'displacement'
                  ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)]'
                  : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
              }`}
            >
              <GitCommitHorizontal className="w-3 h-3" />
              <span>Displacement-Step</span>
            </button>
            <button
              type="button"
              data-testid="telemetry-tab-comparison"
              onClick={() => {
                setActiveTab('comparison');
                if (!open) onToggleOpen();
              }}
              className={`flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                effectiveTab === 'comparison'
                  ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)]'
                  : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
              }`}
            >
              <Layers className="w-3 h-3" />
              <span>Domain Comparison</span>
            </button>
          </div>

          {effectiveTab === 'pressure' && selectedComponent && (
            <span className="hidden md:inline text-xs text-[var(--fs-text-3)] truncate">
              · {selectedComponent.name}
            </span>
          )}
          {effectiveTab === 'comparison' && resolvedSignalA && resolvedSignalB && (
            <span className="hidden lg:inline text-[11px] font-mono text-[var(--fs-text-3)] truncate">
              · {resolvedSignalA.domainBadge} ({resolvedSignalA.unit}) vs {resolvedSignalB.domainBadge} ({resolvedSignalB.unit})
            </span>
          )}
        </div>

        {/* Live Readouts & Controls */}
        <div className="flex items-center gap-3 shrink-0">
          {effectiveTab === 'pressure' && selectedComponent && latest && (
            <div className="hidden sm:flex items-center gap-3 text-[11px] font-mono tabular-nums">
              {isElectricalOrMeter ? (
                <>
                  <span className="text-sky-400">
                    {primaryAxisMeta.primaryLabel}:{' '}
                    {Number(latest[primaryAxisMeta.primaryKey] ?? latest.voltage ?? 0).toFixed(2)}{' '}
                    {primaryAxisMeta.primaryUnit}
                  </span>
                  <span className="text-emerald-400">
                    {primaryAxisMeta.secondaryLabel}:{' '}
                    {Number(latest[primaryAxisMeta.secondaryKey] ?? 0).toFixed(3)}{' '}
                    {primaryAxisMeta.secondaryUnit}
                  </span>
                </>
              ) : (
                <>
                  <span className="text-sky-400">
                    P{isDoubleCylinder ? 'A' : ''}: {latest.pressure.toFixed(1)} bar
                  </span>
                  {isDoubleCylinder && latest.pressureB !== undefined && (
                    <span className="text-indigo-300">
                      PB: {latest.pressureB.toFixed(1)} bar
                    </span>
                  )}
                  <span className="text-emerald-400">
                    Q: {latest.flow.toFixed(1)} L/min
                  </span>
                </>
              )}
            </div>
          )}

          {effectiveTab === 'displacement' && (cylTracks.length > 0 || digitalTracks.length > 0) && (
            <div className="hidden lg:flex items-center gap-3 text-[10.5px] font-mono">
              {cylTracks.slice(0, 2).map((tr) => (
                <span key={tr.key} style={{ color: tr.color }}>
                  ● {tr.label}
                </span>
              ))}
              {digitalTracks.slice(0, 4).map((tr) => (
                <span key={tr.key} style={{ color: tr.color }}>
                  ▪ {tr.label}
                </span>
              ))}
            </div>
          )}

          {effectiveTab !== 'comparison' && (
            <button
              type="button"
              data-testid="telemetry-export-csv-btn"
              aria-label="Export Telemetry to CSV"
              disabled={!canExportCsv}
              onClick={handleExportTelemetryCsv}
              title={
                canExportCsv
                  ? `Export Telemetry to CSV (${
                      activeTab === 'displacement' ? displacementSeries.length : series.length
                    } samples)`
                  : 'Run simulation to record telemetry data points before exporting CSV'
              }
              className={`flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap ${
                canExportCsv
                  ? 'border-[var(--fs-accent-border)] bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] hover:brightness-110 cursor-pointer'
                  : 'border-[var(--fs-border)] bg-[var(--fs-elevated)] text-[var(--fs-text-4)] opacity-60 cursor-not-allowed'
              }`}
            >
              <Download className="w-3 h-3 shrink-0" />
              <span>Export Telemetry to CSV</span>
            </button>
          )}
          {open &&
            ((effectiveTab === 'pressure' && series.length > 0) ||
              (effectiveTab === 'displacement' && displacementSeries.length > 0) ||
              (effectiveTab === 'comparison' && comparisonOverlay.rows.length > 0)) && (
            <div className="flex items-center gap-1">
              {effectiveTab === 'pressure' && selectedComponent && series.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const csv = formatTelemetryCsv(
                        selectedComponent.name,
                        series,
                        isDoubleCylinder
                      );
                      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = buildTelemetryCsvFilename(selectedComponent.name);
                      a.click();
                      URL.revokeObjectURL(url);
                    }}
                    title="Export telemetry series as CSV"
                    className="flex items-center gap-1 px-2 py-1 text-[11px] text-sky-300 hover:text-white hover:bg-[#232933] rounded transition-colors cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>CSV</span>
                  </button>
                  <button
                    type="button"
                    data-testid="telemetry-export-svg-btn"
                    onClick={() => {
                      const svg = buildTelemetryPressureFlowSvg(
                        selectedComponent.name,
                        series,
                        isDoubleCylinder
                      );
                      downloadTextArtifact(
                        svg,
                        `telemetry-${sanitizeExportSlug(selectedComponent.name)}.svg`,
                        'image/svg+xml;charset=utf-8'
                      );
                    }}
                    title="Export Pressure & Flow graph as vector SVG"
                    className="flex items-center gap-1 px-2 py-1 text-[11px] text-emerald-300 hover:text-white hover:bg-[#232933] rounded transition-colors cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>SVG</span>
                  </button>
                  <button
                    type="button"
                    data-testid="telemetry-export-png-btn"
                    onClick={() => {
                      const svg = buildTelemetryPressureFlowSvg(
                        selectedComponent.name,
                        series,
                        isDoubleCylinder
                      );
                      exportSvgStringToPng(
                        svg,
                        `telemetry-${sanitizeExportSlug(selectedComponent.name)}.png`
                      );
                    }}
                    title="Export Pressure & Flow graph as high-DPI PNG"
                    className="flex items-center gap-1 px-2 py-1 text-[11px] text-amber-300 hover:text-white hover:bg-[#232933] rounded transition-colors cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>PNG</span>
                  </button>
                </>
              )}
              {effectiveTab === 'displacement' && displacementSeries.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const cols = [...cylTracks, ...digitalTracks];
                      const header = ['time_s', ...cols.map((c) => `"${c.label.replace(/"/g, '""')}"`)].join(',');
                      const rows = displacementSeries.map((pt) =>
                        [pt.t.toFixed(2), ...cols.map((c) => String(pt[c.key] ?? 0))].join(',')
                      );
                      const csv = [header, ...rows].join('\n');
                      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = 'displacement-step-diagram.csv';
                      a.click();
                      URL.revokeObjectURL(url);
                    }}
                    title="Export Displacement-Step Diagram as CSV"
                    className="flex items-center gap-1 px-2 py-1 text-[11px] text-sky-300 hover:text-white hover:bg-[#232933] rounded transition-colors cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>CSV</span>
                  </button>
                  <button
                    type="button"
                    data-testid="telemetry-export-svg-btn"
                    onClick={() => {
                      const svg = buildDisplacementStepSvg(
                        displacementSeries,
                        cylTracks,
                        digitalTracks
                      );
                      downloadTextArtifact(
                        svg,
                        'displacement-step-diagram.svg',
                        'image/svg+xml;charset=utf-8'
                      );
                    }}
                    title="Export Displacement-Step Diagram as vector SVG"
                    className="flex items-center gap-1 px-2 py-1 text-[11px] text-emerald-300 hover:text-white hover:bg-[#232933] rounded transition-colors cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>SVG</span>
                  </button>
                  <button
                    type="button"
                    data-testid="telemetry-export-png-btn"
                    onClick={() => {
                      const svg = buildDisplacementStepSvg(
                        displacementSeries,
                        cylTracks,
                        digitalTracks
                      );
                      exportSvgStringToPng(svg, 'displacement-step-diagram.png');
                    }}
                    title="Export Displacement-Step Diagram as PNG"
                    className="flex items-center gap-1 px-2 py-1 text-[11px] text-amber-300 hover:text-white hover:bg-[#232933] rounded transition-colors cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>PNG</span>
                  </button>
                </>
              )}
              {effectiveTab === 'comparison' && comparisonOverlay.rows.length > 0 && (
                <>
                  <button
                    type="button"
                    data-testid="domain-compare-export-csv-btn"
                    onClick={() => {
                      const csv = formatDomainComparisonCsv(
                        comparisonOverlay.rows,
                        resolvedSignalA,
                        resolvedSignalB,
                        resolvedSignalC
                      );
                      downloadTextArtifact(
                        csv,
                        'domain-comparison-coupling.csv',
                        'text/csv;charset=utf-8'
                      );
                    }}
                    title="Export overlaid cross-domain signals as CSV"
                    className="flex items-center gap-1 px-2 py-1 text-[11px] text-sky-300 hover:text-white hover:bg-[#232933] rounded transition-colors cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>CSV</span>
                  </button>
                  <button
                    type="button"
                    data-testid="domain-compare-export-svg-btn"
                    onClick={() => {
                      const svg = buildDomainComparisonSvg({
                        rows: comparisonOverlay.rows,
                        signalA: resolvedSignalA,
                        signalB: resolvedSignalB,
                        signalC: resolvedSignalC,
                        scaleMode: compareScaleMode,
                        metrics: comparisonOverlay.metrics,
                      });
                      downloadTextArtifact(
                        svg,
                        'domain-comparison-coupling.svg',
                        'image/svg+xml;charset=utf-8'
                      );
                    }}
                    title="Export Cross-Domain Comparison graph as vector SVG"
                    className="flex items-center gap-1 px-2 py-1 text-[11px] text-emerald-300 hover:text-white hover:bg-[#232933] rounded transition-colors cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>SVG</span>
                  </button>
                  <button
                    type="button"
                    data-testid="domain-compare-export-png-btn"
                    onClick={() => {
                      const svg = buildDomainComparisonSvg({
                        rows: comparisonOverlay.rows,
                        signalA: resolvedSignalA,
                        signalB: resolvedSignalB,
                        signalC: resolvedSignalC,
                        scaleMode: compareScaleMode,
                        metrics: comparisonOverlay.metrics,
                      });
                      exportSvgStringToPng(svg, 'domain-comparison-coupling.png', 920, 420);
                    }}
                    title="Export Cross-Domain Comparison graph as high-DPI PNG"
                    className="flex items-center gap-1 px-2 py-1 text-[11px] text-amber-300 hover:text-white hover:bg-[#232933] rounded transition-colors cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>PNG</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={onClearSeries}
                title="Clear graph history"
                className="flex items-center gap-1 px-2 py-1 text-[11px] text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] rounded transition-colors cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                <span>Clear</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Collapsible Chart Body */}
      {open && effectiveTab === 'pressure' && (
        <div className="h-[196px] w-full px-3 pt-2 pb-1.5 flex flex-col">
          {!selectedComponent ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center gap-2.5 px-4">
              <p className="text-xs text-[var(--fs-text-3)]">
                Select a component on the canvas to monitor real-time pressure (bar) and flow rate (L/min).
              </p>
              {components.length > 0 && (
                <div className="flex flex-wrap items-center justify-center gap-1.5 max-w-2xl">
                  {components.slice(0, 6).map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => onSelectComponent(c.id)}
                      className="px-2.5 py-1 text-[11px] font-medium text-[var(--fs-text-2)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] border border-[var(--fs-border)] rounded transition-colors cursor-pointer"
                    >
                      {c.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : series.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center gap-1">
              <p className="text-xs text-[var(--fs-text-2)] font-medium">
                {simRunning
                  ? `Sampling ${selectedComponent.name}...`
                  : `Press Start (F5) to stream live pressure and flow data for ${selectedComponent.name}.`}
              </p>
              <p className="text-[11px] text-[var(--fs-text-4)]">
                Toggle valves or adjust throttles during simulation to inspect transient response.
              </p>
            </div>
          ) : (
            <div
              className="flex-1 min-h-0 w-full cursor-crosshair"
              onMouseMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                setTelemetryPointer({ y: e.clientY - rect.top, width: rect.width });
              }}
              onMouseLeave={() => setTelemetryPointer(null)}
            >
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={series}
                  margin={{ top: 6, right: 12, left: 4, bottom: 2 }}
                >
                  <defs>
                    <linearGradient id="pressureFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#0EA5E9" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#0EA5E9" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="var(--fs-grid-stroke)" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="t"
                    type="number"
                    domain={['dataMin', 'dataMax']}
                    tickFormatter={(v: number) => `${v.toFixed(1)}s`}
                    stroke="#64748B"
                    tick={{ fontSize: 10, fontFamily: 'IBM Plex Mono, monospace', fill: 'var(--fs-text-3)' }}
                    minTickGap={36}
                  />
                  <YAxis
                    yAxisId="pressure"
                    orientation="left"
                    stroke="#0EA5E9"
                    tick={{ fontSize: 10, fontFamily: 'IBM Plex Mono, monospace', fill: 'var(--fs-accent-text)' }}
                    width={48}
                    domain={isElectricalOrMeter ? ['auto', 'auto'] : [0, 'auto']}
                    tickFormatter={(v: number) => `${Number(v.toFixed(1))}`}
                    label={{
                      value: primaryAxisMeta.primaryUnit,
                      angle: -90,
                      position: 'insideLeft',
                      offset: 8,
                      style: { fill: 'var(--fs-accent-text)', fontSize: 10, fontFamily: 'IBM Plex Mono, monospace' },
                    }}
                  />
                  <YAxis
                    yAxisId="flow"
                    orientation="right"
                    stroke="#10B981"
                    tick={{ fontSize: 10, fontFamily: 'IBM Plex Mono, monospace', fill: 'var(--fs-ok-text)' }}
                    width={52}
                    domain={isElectricalOrMeter ? ['auto', 'auto'] : [0, 'auto']}
                    tickFormatter={(v: number) => `${Number(v.toFixed(2))}`}
                    label={{
                      value: primaryAxisMeta.secondaryUnit,
                      angle: 90,
                      position: 'insideRight',
                      offset: 8,
                      style: { fill: 'var(--fs-ok-text)', fontSize: 10, fontFamily: 'IBM Plex Mono, monospace' },
                    }}
                  />
                  <Tooltip
                    isAnimationActive={false}
                    cursor={<RechartsCrosshairCursor pointer={telemetryPointer} accentColor="#0EA5E9" />}
                    content={renderRechartsCoordinateTooltip({
                      formatLabel: (v) => `t = ${Number(v).toFixed(3)} s`,
                      formatEntry: (value, name) => {
                        const num = Number(value ?? 0);
                        const key = String(name ?? '');
                        if (isElectricalOrMeter) {
                          if (key === primaryAxisMeta.secondaryKey) {
                            return {
                              valueText: `${num.toFixed(3)} ${primaryAxisMeta.secondaryUnit}`,
                              labelText: primaryAxisMeta.secondaryLabel,
                            };
                          }
                          return {
                            valueText: `${num.toFixed(3)} ${primaryAxisMeta.primaryUnit}`,
                            labelText: primaryAxisMeta.primaryLabel,
                          };
                        }
                        if (key === 'flow') {
                          return { valueText: `${num.toFixed(2)} L/min`, labelText: 'Flow Rate' };
                        }
                        if (key === 'pressureB') {
                          return { valueText: `${num.toFixed(2)} bar`, labelText: 'Port B Pressure' };
                        }
                        return {
                          valueText: `${num.toFixed(2)} bar`,
                          labelText: isDoubleCylinder ? 'Port A Pressure' : 'Pressure',
                        };
                      },
                    })}
                  />
                  <Area
                    yAxisId="pressure"
                    type="monotone"
                    dataKey={primaryAxisMeta.primaryKey}
                    stroke="#0EA5E9"
                    strokeWidth={2}
                    fill="url(#pressureFill)"
                    dot={false}
                    activeDot={{ r: 4, fill: '#0EA5E9', stroke: '#0b1322', strokeWidth: 1.5 }}
                    isAnimationActive={false}
                  />
                  {isDoubleCylinder && (
                    <Line
                      yAxisId="pressure"
                      type="monotone"
                      dataKey="pressureB"
                      stroke="#818CF8"
                      strokeWidth={1.6}
                      strokeDasharray="4 3"
                      dot={false}
                      activeDot={{ r: 4, fill: '#818CF8', stroke: '#0b1322', strokeWidth: 1.5 }}
                      isAnimationActive={false}
                    />
                  )}
                  <Line
                    yAxisId="flow"
                    type="monotone"
                    dataKey={primaryAxisMeta.secondaryKey}
                    stroke="#10B981"
                    strokeWidth={2}
                    dot={false}
                    activeDot={{ r: 4, fill: '#10B981', stroke: '#0b1322', strokeWidth: 1.5 }}
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      )}

      {/* Displacement-Step Diagram Body (FluidSIM Cylinder Stroke 0–100% + Valve/PLC/Reed Step Waveforms) */}
      {open && effectiveTab === 'displacement' && (
        <div className="h-[196px] w-full px-3 pt-2 pb-1.5 flex flex-col gap-1">
          {displacementSeries.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center gap-1">
              <p className="text-xs text-[var(--fs-text-2)] font-medium">
                {simRunning
                  ? 'Recording cylinder stroke & I/O step waveforms...'
                  : 'Press Start (F5) to plot cylinder displacement (0–100%) alongside valve, reed switch, and PLC I/Q step signals.'}
              </p>
              <p className="text-[11px] text-[var(--fs-text-4)]">
                Try the PLC Electro-Pneumatic Auto Cycle example to inspect live A+ / A- timing.
              </p>
            </div>
          ) : (
            <>
              {/* Upper Band: Cylinder Displacement 0–100% */}
              {cylTracks.length > 0 && (
                <div
                  className={
                    digitalTracks.length > 0
                      ? 'h-[92px] w-full cursor-crosshair'
                      : 'flex-1 w-full cursor-crosshair'
                  }
                  onMouseMove={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    setDispUpperPointer({ y: e.clientY - rect.top, width: rect.width });
                  }}
                  onMouseLeave={() => setDispUpperPointer(null)}
                >
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart
                      data={displacementSeries}
                      syncId="fluidsim-displacement-step"
                      margin={{ top: 4, right: 12, left: 4, bottom: 0 }}
                    >
                      <CartesianGrid stroke="var(--fs-grid-stroke)" strokeDasharray="3 3" />
                      <XAxis
                        dataKey="t"
                        type="number"
                        domain={['dataMin', 'dataMax']}
                        hide={digitalTracks.length > 0}
                        tickFormatter={(v: number) => `${v.toFixed(1)}s`}
                        stroke="#64748B"
                        tick={{ fontSize: 10, fontFamily: 'IBM Plex Mono, monospace', fill: 'var(--fs-text-3)' }}
                      />
                      <YAxis
                        domain={[0, 100]}
                        ticks={[0, 50, 100]}
                        width={46}
                        stroke="#38BDF8"
                        tick={{ fontSize: 10, fontFamily: 'IBM Plex Mono, monospace', fill: 'var(--fs-accent-text)' }}
                        tickFormatter={(v: number) => `${v}%`}
                      />
                      <Tooltip
                        isAnimationActive={false}
                        cursor={
                          <RechartsCrosshairCursor
                            pointer={dispUpperPointer}
                            yDomain={[0, 100]}
                            yUnit="%"
                            accentColor="#38BDF8"
                          />
                        }
                        content={renderRechartsCoordinateTooltip({
                          formatLabel: (v) => `t = ${Number(v).toFixed(3)} s`,
                          formatEntry: (value, name) => {
                            const tr = cylTracks.find((c) => c.key === String(name));
                            return {
                              valueText: `${Number(value ?? 0).toFixed(1)}%`,
                              labelText: tr?.label ?? String(name),
                            };
                          },
                        })}
                      />
                      {cylTracks.map((tr) => (
                        <Line
                          key={tr.key}
                          type="monotone"
                          dataKey={tr.key}
                          stroke={tr.color}
                          strokeWidth={2.2}
                          dot={false}
                          activeDot={{ r: 3.8, fill: tr.color, stroke: '#0b1322', strokeWidth: 1.5 }}
                          isAnimationActive={false}
                        />
                      ))}
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              )}

              {/* Lower Band: Stacked Digital Step Waveforms (Solenoids, Reed Switches, Valves, PLC Q0.x) */}
              {digitalTracks.length > 0 && (
                <div
                  className="flex-1 min-h-0 w-full cursor-crosshair"
                  onMouseMove={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    setDispLowerPointer({ y: e.clientY - rect.top, width: rect.width });
                  }}
                  onMouseLeave={() => setDispLowerPointer(null)}
                >
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart
                      data={stackedDigitalData}
                      syncId="fluidsim-displacement-step"
                      margin={{ top: 2, right: 12, left: 4, bottom: 2 }}
                    >
                      <CartesianGrid stroke="var(--fs-grid-stroke)" strokeDasharray="3 3" vertical={true} horizontal={false} />
                      <XAxis
                        dataKey="t"
                        type="number"
                        domain={['dataMin', 'dataMax']}
                        tickFormatter={(v: number) => `${v.toFixed(1)}s`}
                        stroke="#64748B"
                        tick={{ fontSize: 10, fontFamily: 'IBM Plex Mono, monospace', fill: 'var(--fs-text-3)' }}
                        minTickGap={36}
                      />
                      <YAxis
                        domain={[0, digitalYMax]}
                        width={54}
                        ticks={digitalTracks
                          .map((_, idx) =>
                            Number((idx * 1.35 + 0.4).toFixed(2))
                          )}
                        tickFormatter={(v: number) => {
                          const laneFromBottom = Math.round((Number(v) - 0.4) / 1.35);
                          const trackIdx = digitalTracks.length - 1 - laneFromBottom;
                          return digitalTracks[trackIdx]?.label.slice(0, 8) ?? '';
                        }}
                        stroke="#64748B"
                        tick={{ fontSize: 9, fontFamily: 'IBM Plex Mono, monospace', fill: 'var(--fs-text-2)' }}
                      />
                      <Tooltip
                        isAnimationActive={false}
                        cursor={<RechartsCrosshairCursor pointer={dispLowerPointer} accentColor="#F59E0B" />}
                        content={renderRechartsCoordinateTooltip({
                          formatLabel: (v) => `t = ${Number(v).toFixed(3)} s`,
                          formatEntry: (_value, name, item) => {
                            const key = String(name ?? '');
                            const tr = digitalTracks.find((d) => d.key === key);
                            const payloadObj = item?.payload as Record<string, number> | undefined;
                            const raw = payloadObj?.[`raw_${key}`] ?? 0;
                            return {
                              valueText: raw ? 'HIGH (1)' : 'LOW (0)',
                              labelText: tr?.label ?? key,
                            };
                          },
                        })}
                      />
                      {digitalTracks.map((tr) => (
                        <Line
                          key={tr.key}
                          type="stepAfter"
                          dataKey={tr.key}
                          stroke={tr.color}
                          strokeWidth={1.8}
                          dot={false}
                          activeDot={{ r: 3.5, fill: tr.color, stroke: '#0b1322', strokeWidth: 1.5 }}
                          isAnimationActive={false}
                        />
                      ))}
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Cross-Domain Comparison View (Overlay any two/three physical domain signals) */}
      {open && effectiveTab === 'comparison' && (
        <div
          data-testid="telemetry-domain-comparison-view"
          className="h-[242px] w-full px-3 pt-2 pb-1.5 flex flex-col gap-1.5"
        >
          {/* Calibration & Signal Pairing Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-[var(--fs-border)]">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <label className="flex items-center gap-1.5 text-[11px]">
                <span className="font-mono text-[10px] uppercase tracking-wider text-cyan-400 shrink-0">
                  A (Left)
                </span>
                <select
                  aria-label="Primary Domain Signal A"
                  data-testid="domain-compare-select-a"
                  value={resolvedSignalA?.id ?? ''}
                  onChange={(e) => setUserSignalAId(e.target.value)}
                  className="bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-0.5 text-[11px] font-mono text-[var(--fs-text-1)] max-w-[215px] focus:outline-none focus:border-cyan-500 cursor-pointer"
                >
                  {domainSignalOptions.length === 0 ? (
                    <option value="">No signals in circuit</option>
                  ) : (
                    domainSignalOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        [{opt.domainBadge}] {opt.label}
                      </option>
                    ))
                  )}
                </select>
              </label>

              <button
                type="button"
                data-testid="domain-compare-swap-btn"
                onClick={handleSwapComparisonSignals}
                disabled={!resolvedSignalA || !resolvedSignalB}
                title="Swap Left and Right axis signals"
                className="p-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] disabled:opacity-40 transition-colors cursor-pointer"
              >
                <ArrowLeftRight className="w-3 h-3" />
              </button>

              <label className="flex items-center gap-1.5 text-[11px]">
                <span className="font-mono text-[10px] uppercase tracking-wider text-amber-400 shrink-0">
                  B (Right)
                </span>
                <select
                  aria-label="Secondary Domain Signal B"
                  data-testid="domain-compare-select-b"
                  value={resolvedSignalB?.id ?? ''}
                  onChange={(e) => setUserSignalBId(e.target.value)}
                  className="bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-0.5 text-[11px] font-mono text-[var(--fs-text-1)] max-w-[215px] focus:outline-none focus:border-amber-500 cursor-pointer"
                >
                  {domainSignalOptions.length === 0 ? (
                    <option value="">No signals in circuit</option>
                  ) : (
                    domainSignalOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        [{opt.domainBadge}] {opt.label}
                      </option>
                    ))
                  )}
                </select>
              </label>

              <label className="hidden xl:flex items-center gap-1.5 text-[11px]">
                <span className="font-mono text-[10px] uppercase tracking-wider text-emerald-400 shrink-0">
                  + Overlay
                </span>
                <select
                  aria-label="Optional Third Overlay Signal"
                  data-testid="domain-compare-select-c"
                  value={resolvedSignalC?.id ?? ''}
                  onChange={(e) => setUserSignalCId(e.target.value)}
                  className="bg-[var(--fs-input)] border border-[var(--fs-border)] rounded px-2 py-0.5 text-[11px] font-mono text-[var(--fs-text-2)] max-w-[180px] focus:outline-none focus:border-emerald-500 cursor-pointer"
                >
                  <option value="">None</option>
                  {domainSignalOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      [{opt.domainBadge}] {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {/* Coupling Metrics & Scale Mode Segmented Control */}
            <div className="flex items-center gap-3 shrink-0">
              <div
                data-testid="domain-compare-coupling-summary"
                className="hidden md:flex items-center gap-2 text-[11px] font-mono tabular-nums text-[var(--fs-text-3)]"
              >
                {comparisonOverlay.metrics.statsA && resolvedSignalA && (
                  <span className="text-cyan-400">
                    {comparisonOverlay.metrics.statsA.latest.toFixed(2)} {resolvedSignalA.unit}
                  </span>
                )}
                {comparisonOverlay.metrics.statsB && resolvedSignalB && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-amber-400">
                      {comparisonOverlay.metrics.statsB.latest.toFixed(2)} {resolvedSignalB.unit}
                    </span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span
                  className={
                    comparisonOverlay.metrics.couplingStrength === 'Strong'
                      ? 'text-emerald-400'
                      : comparisonOverlay.metrics.couplingStrength === 'Moderate'
                        ? 'text-sky-400'
                        : 'text-[var(--fs-text-3)]'
                  }
                >
                  {comparisonOverlay.metrics.pearsonR !== null
                    ? `r = ${comparisonOverlay.metrics.pearsonR >= 0 ? '+' : ''}${comparisonOverlay.metrics.pearsonR.toFixed(2)} (${comparisonOverlay.metrics.couplingStrength})`
                    : comparisonOverlay.metrics.couplingStrength}
                </span>
                {comparisonOverlay.metrics.lagSec !== null && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      {Math.abs(comparisonOverlay.metrics.lagSec) < 0.01
                        ? 'Δt = 0.00s (Synced)'
                        : comparisonOverlay.metrics.lagSec > 0
                          ? `B lags A +${comparisonOverlay.metrics.lagSec.toFixed(2)}s`
                          : `A lags B +${Math.abs(comparisonOverlay.metrics.lagSec).toFixed(2)}s`}
                    </span>
                  </>
                )}
              </div>

              <div
                data-testid="domain-compare-scale-toggle"
                className="flex items-center p-0.5 bg-[var(--fs-input)] border border-[var(--fs-border)] rounded"
              >
                <button
                  type="button"
                  data-testid="domain-compare-mode-dual"
                  onClick={() => setCompareScaleMode('dual')}
                  className={`px-2 py-0.5 text-[10.5px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    compareScaleMode === 'dual'
                      ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)]'
                      : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                  }`}
                >
                  Dual-Axis
                </button>
                <button
                  type="button"
                  data-testid="domain-compare-mode-normalized"
                  onClick={() => setCompareScaleMode('normalized')}
                  className={`px-2 py-0.5 text-[10.5px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    compareScaleMode === 'normalized'
                      ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)]'
                      : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                  }`}
                >
                  Normalized %
                </button>
              </div>
            </div>
          </div>

          {/* Chart Canvas or Empty State */}
          {domainSignalOptions.length < 2 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center gap-1">
              <p className="text-xs text-[var(--fs-text-2)] font-medium">
                Add at least two components (e.g. a solenoid/supply and a hydraulic or pneumatic actuator) to compare domains.
              </p>
            </div>
          ) : comparisonOverlay.rows.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center gap-1">
              <p className="text-xs text-[var(--fs-text-2)] font-medium">
                {simRunning
                  ? `Sampling cross-domain coupling (${resolvedSignalA?.shortLabel ?? 'Signal A'} vs ${resolvedSignalB?.shortLabel ?? 'Signal B'})...`
                  : `Press Start (F5) to overlay ${resolvedSignalA?.shortLabel ?? 'Signal A'} (${resolvedSignalA?.unit ?? ''}) against ${resolvedSignalB?.shortLabel ?? 'Signal B'} (${resolvedSignalB?.unit ?? ''}).`}
              </p>
              <p className="text-[11px] text-[var(--fs-text-4)]">
                Switch between Dual-Axis (physical units) and Normalized % to inspect phase lag and electromechanical coupling.
              </p>
            </div>
          ) : (
            <div
              data-testid="domain-compare-chart"
              className="flex-1 min-h-0 w-full cursor-crosshair"
              onMouseMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                setComparePointer({ y: e.clientY - rect.top, width: rect.width });
              }}
              onMouseLeave={() => setComparePointer(null)}
            >
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={comparisonOverlay.rows}
                  margin={{ top: 6, right: 14, left: 4, bottom: 2 }}
                >
                  <CartesianGrid stroke="var(--fs-grid-stroke)" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="t"
                    type="number"
                    domain={['dataMin', 'dataMax']}
                    tickFormatter={(v: number) => `${v.toFixed(1)}s`}
                    stroke="#64748B"
                    tick={{ fontSize: 10, fontFamily: 'IBM Plex Mono, monospace', fill: 'var(--fs-text-3)' }}
                    minTickGap={36}
                  />
                  <YAxis
                    yAxisId="left"
                    orientation="left"
                    stroke="#06B6D4"
                    width={52}
                    domain={compareScaleMode === 'normalized' ? [0, 100] : ['auto', 'auto']}
                    tick={{ fontSize: 10, fontFamily: 'IBM Plex Mono, monospace', fill: '#22D3EE' }}
                    tickFormatter={(v: number) =>
                      compareScaleMode === 'normalized'
                        ? `${Math.round(v)}%`
                        : `${Number(v.toFixed(1))}`
                    }
                    label={{
                      value:
                        compareScaleMode === 'normalized'
                          ? '% Span'
                          : resolvedSignalA?.unit ?? '',
                      angle: -90,
                      position: 'insideLeft',
                      offset: 8,
                      style: { fill: '#22D3EE', fontSize: 10, fontFamily: 'IBM Plex Mono, monospace' },
                    }}
                  />
                  {compareScaleMode === 'dual' && (
                    <YAxis
                      yAxisId="right"
                      orientation="right"
                      stroke="#F59E0B"
                      width={54}
                      domain={['auto', 'auto']}
                      tick={{ fontSize: 10, fontFamily: 'IBM Plex Mono, monospace', fill: '#FBBF24' }}
                      tickFormatter={(v: number) => `${Number(v.toFixed(2))}`}
                      label={{
                        value: resolvedSignalB?.unit ?? '',
                        angle: 90,
                        position: 'insideRight',
                        offset: 8,
                        style: { fill: '#FBBF24', fontSize: 10, fontFamily: 'IBM Plex Mono, monospace' },
                      }}
                    />
                  )}
                  <Tooltip
                    isAnimationActive={false}
                    cursor={
                      <RechartsCrosshairCursor
                        pointer={comparePointer}
                        yDomain={compareScaleMode === 'normalized' ? [0, 100] : undefined}
                        yUnit={compareScaleMode === 'normalized' ? '%' : ''}
                        accentColor="#06B6D4"
                      />
                    }
                    content={renderRechartsCoordinateTooltip({
                      formatLabel: (v) => `t = ${Number(v).toFixed(3)} s`,
                      formatEntry: (value, name, item) => {
                        const key = String(name ?? '');
                        const row = item?.payload as
                          | {
                              rawA?: number | null;
                              rawB?: number | null;
                              rawC?: number | null;
                              normA?: number | null;
                              normB?: number | null;
                              normC?: number | null;
                            }
                          | undefined;
                        if (key === 'plotA' && resolvedSignalA) {
                          const raw = row?.rawA ?? Number(value ?? 0);
                          const suffix =
                            compareScaleMode === 'normalized' && row?.normA != null
                              ? ` (${row.normA.toFixed(1)}%)`
                              : '';
                          return {
                            valueText: `${Number(raw).toFixed(3)} ${resolvedSignalA.unit}${suffix}`,
                            labelText: `[${resolvedSignalA.domainBadge}] ${resolvedSignalA.shortLabel}`,
                          };
                        }
                        if (key === 'plotB' && resolvedSignalB) {
                          const raw = row?.rawB ?? Number(value ?? 0);
                          const suffix =
                            compareScaleMode === 'normalized' && row?.normB != null
                              ? ` (${row.normB.toFixed(1)}%)`
                              : '';
                          return {
                            valueText: `${Number(raw).toFixed(3)} ${resolvedSignalB.unit}${suffix}`,
                            labelText: `[${resolvedSignalB.domainBadge}] ${resolvedSignalB.shortLabel}`,
                          };
                        }
                        if (key === 'plotC' && resolvedSignalC) {
                          const raw = row?.rawC ?? Number(value ?? 0);
                          const suffix =
                            compareScaleMode === 'normalized' && row?.normC != null
                              ? ` (${row.normC.toFixed(1)}%)`
                              : '';
                          return {
                            valueText: `${Number(raw).toFixed(3)} ${resolvedSignalC.unit}${suffix}`,
                            labelText: `[${resolvedSignalC.domainBadge}] ${resolvedSignalC.shortLabel}`,
                          };
                        }
                        return { valueText: String(value ?? ''), labelText: key };
                      },
                    })}
                  />
                  {resolvedSignalA && (
                    <Line
                      yAxisId="left"
                      type="monotone"
                      dataKey="plotA"
                      stroke="#06B6D4"
                      strokeWidth={2}
                      dot={false}
                      activeDot={{ r: 4, fill: '#06B6D4', stroke: '#0b1322', strokeWidth: 1.5 }}
                      connectNulls
                      isAnimationActive={false}
                    />
                  )}
                  {resolvedSignalB && (
                    <Line
                      yAxisId={compareScaleMode === 'normalized' ? 'left' : 'right'}
                      type="monotone"
                      dataKey="plotB"
                      stroke="#F59E0B"
                      strokeWidth={2}
                      strokeDasharray="5 3"
                      dot={false}
                      activeDot={{ r: 4, fill: '#F59E0B', stroke: '#0b1322', strokeWidth: 1.5 }}
                      connectNulls
                      isAnimationActive={false}
                    />
                  )}
                  {resolvedSignalC && (
                    <Line
                      yAxisId="left"
                      type="monotone"
                      dataKey="plotC"
                      stroke="#10B981"
                      strokeWidth={1.7}
                      strokeDasharray="2 2"
                      dot={false}
                      activeDot={{ r: 4, fill: '#10B981', stroke: '#0b1322', strokeWidth: 1.5 }}
                      connectNulls
                      isAnimationActive={false}
                    />
                  )}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
