import React from 'react';
import type { TooltipContentProps } from 'recharts';
import type { NameType, ValueType } from 'recharts/types/component/DefaultTooltipContent';
import type { TooltipPayload, TooltipPayloadEntry } from 'recharts/types/state/tooltipSlice';

export interface CrosshairPointerState {
  y: number;
  width: number;
}

export interface RechartsCrosshairCursorProps {
  /** Injected by Recharts on Line/Area/Composed charts */
  points?: Array<{ x: number; y: number }>;
  /** Injected by Recharts on Bar charts */
  x?: number;
  y?: number;
  /** Plot offset bounds injected by Recharts */
  left?: number;
  top?: number;
  width?: number;
  height?: number;
  /** Pointer tracking state from the chart container wrapper */
  pointer?: CrosshairPointerState | null;
  /** Optional fixed Y-axis domain [min, max] to display live cursor Y coordinate on the axis */
  yDomain?: [number, number];
  yUnit?: string;
  accentColor?: string;
  isBarChart?: boolean;
}

/**
 * Custom SVG cursor rendered inside Recharts `<Tooltip cursor={...} />`.
 * Draws synchronized vertical + horizontal crosshair lines, intersection reticle,
 * and optional live Y-axis coordinate badge when hovering over traces.
 */
export const RechartsCrosshairCursor: React.FC<RechartsCrosshairCursorProps> = ({
  points,
  x,
  y,
  left = 0,
  top = 0,
  width = 0,
  height = 0,
  pointer,
  yDomain,
  yUnit = '',
  accentColor = '#38bdf8',
  isBarChart = false,
}) => {
  const hasPoints = Array.isArray(points) && points.length > 0;
  const cx = hasPoints
    ? points[0].x
    : typeof x === 'number'
      ? x + (isBarChart ? width / 2 : 0)
      : null;

  if (cx === null || !Number.isFinite(cx) || height <= 0) {
    return null;
  }

  const plotTop = top;
  const plotBottom = top + height;
  const plotLeft = left;
  const plotRight = isBarChart
    ? Math.max(cx + width / 2 + 8, (pointer?.width ?? cx + 200) - 16)
    : left + width;

  const rawCy =
    pointer && Number.isFinite(pointer.y)
      ? pointer.y
      : hasPoints
        ? points[0].y
        : typeof y === 'number'
          ? y
          : null;

  const cy =
    rawCy !== null && Number.isFinite(rawCy)
      ? Math.max(plotTop, Math.min(plotBottom, rawCy))
      : null;

  let axisReadout: string | null = null;
  if (cy !== null && yDomain && yDomain[1] !== yDomain[0] && height > 0) {
    const frac = 1 - (cy - plotTop) / height;
    const val = yDomain[0] + frac * (yDomain[1] - yDomain[0]);
    axisReadout = `${val.toFixed(1)}${yUnit}`;
  }

  return (
    <g pointerEvents="none" data-testid="recharts-crosshair-cursor">
      {isBarChart && typeof x === 'number' && width > 0 && (
        <rect
          x={x}
          y={plotTop}
          width={width}
          height={height}
          fill={accentColor}
          fillOpacity={0.07}
        />
      )}

      {/* Vertical crosshair */}
      <line
        x1={cx}
        y1={plotTop}
        x2={cx}
        y2={plotBottom}
        stroke={accentColor}
        strokeWidth={1.15}
        strokeDasharray="3 3"
        strokeOpacity={0.85}
      />

      {/* Horizontal crosshair */}
      {cy !== null && plotRight > plotLeft && (
        <>
          <line
            x1={plotLeft}
            y1={cy}
            x2={plotRight}
            y2={cy}
            stroke="#94a3b8"
            strokeWidth={1}
            strokeDasharray="3 3"
            strokeOpacity={0.65}
          />
          <circle
            cx={cx}
            cy={cy}
            r={3.5}
            fill="#0b1322"
            stroke={accentColor}
            strokeWidth={1.5}
          />
          {axisReadout && (
            <g>
              <rect
                x={plotLeft + 3}
                y={Math.max(plotTop + 1, Math.min(plotBottom - 15, cy - 8))}
                width={Math.max(38, axisReadout.length * 6.5 + 8)}
                height={15}
                rx={3}
                fill="#0b1322"
                fillOpacity={0.92}
                stroke={accentColor}
                strokeOpacity={0.65}
                strokeWidth={0.8}
              />
              <text
                x={plotLeft + 7}
                y={Math.max(plotTop + 11, Math.min(plotBottom - 4, cy + 3))}
                fill="#e2e8f0"
                fontSize={9}
                fontFamily="IBM Plex Mono, monospace"
              >
                {axisReadout}
              </text>
            </g>
          )}
        </>
      )}
    </g>
  );
};

export interface RechartsCoordinateTooltipProps {
  formatLabel?: (label: unknown, payload: TooltipPayload) => string;
  formatEntry?: (
    value: unknown,
    name: unknown,
    entry: TooltipPayloadEntry
  ) => { valueText: string; labelText: string };
  cursorCoordHint?: string | null;
}

/**
 * Custom Recharts `<Tooltip content={...} />` card showing exact X and Y coordinates
 * for every active trace in crisp tabular monospace typography.
 */
export function renderRechartsCoordinateTooltip(
  options: RechartsCoordinateTooltipProps = {}
) {
  const TooltipContent = (props: TooltipContentProps<ValueType, NameType>) => {
    const { active, payload, label } = props;
    if (!active || !payload || payload.length === 0) return null;

    const headerText = options.formatLabel
      ? options.formatLabel(label, payload)
      : `x = ${typeof label === 'number' ? label.toFixed(3) : String(label ?? '')}`;

    return (
      <div
        data-testid="recharts-crosshair-tooltip"
        className="rounded-md border border-slate-700 bg-[#0b1322]/95 px-2.5 py-2 shadow-xl backdrop-blur-sm text-[11px] font-mono tabular-nums text-slate-100 pointer-events-none min-w-[170px]"
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-800 pb-1 mb-1 text-[10.5px] font-semibold text-sky-300">
          <span>{headerText}</span>
          {options.cursorCoordHint && (
            <span className="text-[10px] text-slate-400 font-normal">
              {options.cursorCoordHint}
            </span>
          )}
        </div>
        <div className="space-y-0.5">
          {payload.map((entry, idx) => {
            const color = entry.color || entry.stroke || entry.fill || '#38bdf8';
            const formatted = options.formatEntry
              ? options.formatEntry(entry.value, entry.dataKey ?? entry.name, entry)
              : {
                  valueText:
                    typeof entry.value === 'number'
                      ? entry.value.toFixed(3)
                      : String(entry.value ?? ''),
                  labelText: String(entry.name ?? entry.dataKey ?? `Trace ${idx + 1}`),
                };

            return (
              <div
                key={`${String(entry.dataKey ?? entry.name ?? idx)}-${idx}`}
                className="flex items-center justify-between gap-3 leading-tight"
              >
                <span className="inline-flex items-center gap-1.5 text-slate-300 truncate max-w-[165px]">
                  <span
                    className="w-2 h-2 rounded-xs shrink-0"
                    style={{ backgroundColor: color }}
                  />
                  <span className="truncate">{formatted.labelText}</span>
                </span>
                <span className="font-semibold text-slate-50 shrink-0">
                  {formatted.valueText}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return TooltipContent;
}
