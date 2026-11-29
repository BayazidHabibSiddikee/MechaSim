import React, { useState } from 'react';
import { Flame, X } from 'lucide-react';
import { SimMode } from '../types/circuit';
import {
  HEAT_GRADIENT_CSS,
  HeatMapConfig,
  HeatMapFocus,
  HeatSeverity,
  TopStressComponentEntry,
  getHeatSensitivityGain,
  getHeatThresholdTiers,
  resolveHeatMapConfig,
} from '../utils/heatMap';

interface HeatMapLegendOverlayProps {
  simMode: SimMode;
  simTime: number | null;
  heatMapFocus: HeatMapFocus;
  heatMapConfig?: HeatMapConfig;
  activeTierFilter: HeatSeverity | null;
  severityCounts: Record<HeatSeverity, number>;
  topComponents: TopStressComponentEntry[];
  collapsed: boolean;
  placement?: '2d' | '3d';
  onToggleCollapse: () => void;
  onClose?: () => void;
  onChangeFocus?: (focus: HeatMapFocus) => void;
  onToggleTierFilter: (severity: HeatSeverity) => void;
  onSelectComponent: (compId: string) => void;
  onHoverComponent?: (compId: string | null) => void;
}

/**
 * Interactive Heat Map Legend Overlay:
 * - Renders calibrated Green-to-Red thermal/load gradient scale with interactive threshold tiers
 * - Clicking any threshold tier isolates matching components on the 2D schematic or 3D Digital Twin
 * - Lists the hottest / suffering components experiencing thermal, pressure, or electrical fault stress
 */
export const HeatMapLegendOverlay: React.FC<HeatMapLegendOverlayProps> = ({
  simMode,
  simTime,
  heatMapFocus,
  heatMapConfig,
  activeTierFilter,
  severityCounts,
  topComponents,
  collapsed,
  placement = '2d',
  onToggleCollapse,
  onClose,
  onChangeFocus,
  onToggleTierFilter,
  onSelectComponent,
  onHoverComponent,
}) => {
  const [hoveredTier, setHoveredTier] = useState<HeatSeverity | null>(null);
  const resolvedConfig = resolveHeatMapConfig(heatMapConfig);
  const sensitivityGain = getHeatSensitivityGain(resolvedConfig.sensitivity);
  const tiers = getHeatThresholdTiers(simMode, heatMapFocus, resolvedConfig);
  const inspectedTier = hoveredTier ?? activeTierFilter;
  const sufferingCount = (severityCounts.critical ?? 0) + (severityCounts.elevated ?? 0);

  const positionClass =
    placement === '3d' ? 'top-3 right-3' : 'bottom-14 right-3';

  return (
    <section
      aria-label="Heat Map Legend"
      data-testid={placement === '3d' ? 'heatmap-legend-3d' : 'heatmap-legend-2d'}
      className={`absolute ${positionClass} z-20 w-[332px] max-w-[calc(100%-24px)] max-h-[calc(100%-84px)] overflow-y-auto rounded-lg border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] shadow-2xl p-2.5 text-[var(--fs-text-1)] space-y-2.5`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Flame className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span className="text-[11px] font-semibold truncate">
            {placement === '3d' ? '3D Thermal & Stress Map' : 'Thermal & Stress Heat Map'}
          </span>
          <span className="text-[10px] font-mono tabular-nums text-[var(--fs-text-4)] shrink-0">
            {simTime !== null ? `t=${simTime.toFixed(1)}s` : 'Idle'}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {sufferingCount > 0 && (
            <span className="text-[9.5px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/40 text-rose-300 shrink-0">
              {sufferingCount} hot
            </span>
          )}
          <button
            type="button"
            onClick={onToggleCollapse}
            className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-2)] cursor-pointer whitespace-nowrap"
          >
            {collapsed ? 'Expand' : 'Min'}
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Disable Heat Map"
              className="p-0.5 rounded text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {!collapsed && (
        <>
          {/* Continuous Green-to-Red Color Ramp with Interactive Segment Highlight */}
          <div className="space-y-1">
            <div className="relative h-2.5 rounded-sm border border-black/30 overflow-hidden">
              <div
                className="absolute inset-0"
                style={{ background: HEAT_GRADIENT_CSS }}
              />
              {tiers.map((tier) => {
                const isInspected = inspectedTier === tier.severity;
                return (
                  <button
                    key={tier.severity}
                    type="button"
                    aria-label={`Filter ${tier.label} tier (${tier.pctRange})`}
                    title={`${tier.label} · ${tier.thresholdText}`}
                    onMouseEnter={() => setHoveredTier(tier.severity)}
                    onMouseLeave={() => setHoveredTier(null)}
                    onClick={() => onToggleTierFilter(tier.severity)}
                    style={{
                      left: `${tier.minScore * 100}%`,
                      width: `${(tier.maxScore - tier.minScore) * 100}%`,
                    }}
                    className={`absolute top-0 bottom-0 cursor-pointer transition-opacity ${
                      inspectedTier && !isInspected
                        ? 'bg-slate-950/60'
                        : isInspected
                          ? 'ring-1 ring-inset ring-white/90'
                          : 'bg-transparent'
                    }`}
                  />
                );
              })}
            </div>
            <div className="flex items-center justify-between text-[9.5px] font-mono tabular-nums text-[var(--fs-text-3)]">
              <span>Cool</span>
              <span>Warm</span>
              <span>Heated</span>
              <span>Critical</span>
            </div>
          </div>

          {/* Interactive Load Threshold Tiers */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10px]">
              <span className="font-semibold text-[var(--fs-text-3)]">
                Stress Thresholds{' '}
                <span className="font-mono font-normal text-[var(--fs-text-4)]">
                  · {resolvedConfig.sensitivity} ({sensitivityGain.toFixed(2).replace(/0$/, '')}×)
                </span>
              </span>
              {activeTierFilter && (
                <button
                  type="button"
                  onClick={() => onToggleTierFilter(activeTierFilter)}
                  className="text-[10px] font-mono text-[var(--fs-accent-text)] hover:underline cursor-pointer"
                >
                  Show all
                </button>
              )}
            </div>
            <div role="group" aria-label="Load threshold filters" className="grid grid-cols-2 gap-1.5">
              {tiers.map((tier) => {
                const active = activeTierFilter === tier.severity;
                const count = severityCounts[tier.severity] ?? 0;
                return (
                  <button
                    key={tier.severity}
                    type="button"
                    aria-pressed={active}
                    onMouseEnter={() => setHoveredTier(tier.severity)}
                    onMouseLeave={() => setHoveredTier(null)}
                    onClick={() => onToggleTierFilter(tier.severity)}
                    className={`text-left px-2 py-1.5 rounded border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--fs-elevated)] border-white/60'
                        : 'bg-[var(--fs-input)] border-[var(--fs-border)] hover:bg-[var(--fs-elevated)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-[10px] font-mono tabular-nums">
                      <span className="flex items-center gap-1 font-semibold text-[var(--fs-text-1)] min-w-0">
                        <span style={{ color: tier.color }} aria-hidden="true">
                          {tier.symbol}
                        </span>
                        <span className="truncate">{tier.label}</span>
                      </span>
                      <span className="text-[var(--fs-text-2)] font-semibold shrink-0">
                        {count}
                      </span>
                    </div>
                    <div className="text-[9px] font-mono text-[var(--fs-text-3)] truncate mt-0.5" title={tier.thresholdText}>
                      {tier.thresholdText}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Domain Focus Filter */}
          {onChangeFocus && (
            <div className="grid grid-cols-3 gap-1 bg-[var(--fs-input)] p-0.5 rounded border border-[var(--fs-border)]">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'pressure', label: 'Pressure ΔP' },
                  { id: 'electrical', label: 'Elec Load' },
                ] as Array<{ id: HeatMapFocus; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={heatMapFocus === opt.id}
                  onClick={() => onChangeFocus(opt.id)}
                  className={`py-1 rounded text-[10px] font-medium whitespace-nowrap cursor-pointer ${
                    heatMapFocus === opt.id
                      ? 'bg-amber-500/20 text-amber-200 border border-amber-500/40'
                      : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] border border-transparent'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          {/* Heated & Suffering Parts List */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10px]">
              <span className="font-semibold text-[var(--fs-text-3)]">
                Heated / Suffering Parts
              </span>
              <span className="font-mono tabular-nums text-[var(--fs-text-4)]">
                {topComponents.length} active
              </span>
            </div>

            {topComponents.length === 0 ? (
              <div className="text-[10px] font-mono text-[var(--fs-text-3)] py-1.5 px-2 rounded border border-[var(--fs-border)] bg-[var(--fs-input)]">
                {simTime !== null
                  ? activeTierFilter
                    ? `No parts in ${activeTierFilter} tier.`
                    : 'All parts operating cool within nominal limits.'
                  : 'Start simulation (F5) to inspect heated parts.'}
              </div>
            ) : (
              <div className="space-y-1">
                {topComponents.map((item) => {
                  const pct = Math.round(item.score * 100);
                  const glyph =
                    item.severity === 'critical'
                      ? '✖'
                      : item.severity === 'elevated'
                        ? '▲'
                        : item.severity === 'moderate'
                          ? '◆'
                          : '●';
                  return (
                    <button
                      key={item.compId}
                      type="button"
                      onMouseEnter={() => onHoverComponent?.(item.compId)}
                      onMouseLeave={() => onHoverComponent?.(null)}
                      onClick={() => onSelectComponent(item.compId)}
                      className="w-full text-left px-2 py-1.5 rounded border border-[var(--fs-border)] bg-[var(--fs-input)] hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono tabular-nums">
                        <span className="truncate font-semibold text-[var(--fs-text-1)]">
                          <span className="text-[var(--fs-text-4)] mr-1">#{item.rank}</span>
                          <span style={{ color: item.color }} className="mr-1" aria-hidden="true">
                            {glyph}
                          </span>
                          {item.name}
                        </span>
                        <span style={{ color: item.color }} className="font-semibold shrink-0">
                          {item.metricText} · {pct}%
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 rounded-full bg-black/35 overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.max(4, pct)}%`,
                            backgroundColor: item.color,
                          }}
                        />
                      </div>
                      <div className="text-[9.5px] text-[var(--fs-text-3)] truncate mt-0.5" title={item.detailText}>
                        {item.detailText}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
};
