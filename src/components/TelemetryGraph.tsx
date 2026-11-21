import React from 'react';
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
import { Activity, ChevronDown, ChevronUp, Trash2 } from 'lucide-react';
import { CircuitComponent } from '../types/circuit';
import { CYLINDER_TYPES } from '../symbols/catalog';

export interface TelemetryPoint {
  t: number;
  pressure: number;
  pressureB?: number;
  flow: number;
}

interface TelemetryGraphProps {
  open: boolean;
  onToggleOpen: () => void;
  selectedComponent: CircuitComponent | null;
  components: CircuitComponent[];
  onSelectComponent: (id: string) => void;
  series: TelemetryPoint[];
  simRunning: boolean;
  onClearSeries: () => void;
}

export const TelemetryGraph: React.FC<TelemetryGraphProps> = ({
  open,
  onToggleOpen,
  selectedComponent,
  components,
  onSelectComponent,
  series,
  simRunning,
  onClearSeries,
}) => {
  const latest = series.length > 0 ? series[series.length - 1] : null;
  const isDoubleCylinder =
    selectedComponent != null &&
    CYLINDER_TYPES.has(selectedComponent.type) &&
    selectedComponent.type !== 'cylinder_single' &&
    selectedComponent.type !== 'plunger_cylinder' &&
    selectedComponent.type !== 'pneu_cylinder_single';

  return (
    <section
      aria-label="Real-time pressure and flow graph"
      className="shrink-0 bg-[#161A20] border-t border-[#2B313C] flex flex-col select-none"
    >
      {/* Header Bar */}
      <div className="h-9 px-3.5 flex items-center justify-between gap-4 border-b border-[#252B36]">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onToggleOpen}
            className="flex items-center gap-1.5 text-xs font-semibold text-slate-200 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Activity className="w-3.5 h-3.5 text-sky-400" />
            <span>Pressure &amp; Flow Graph</span>
            {open ? (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            ) : (
              <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
            )}
          </button>

          {selectedComponent && (
            <>
              <span className="text-slate-600" aria-hidden="true">
                ·
              </span>
              <span className="text-xs text-slate-300 truncate">{selectedComponent.name}</span>
            </>
          )}
        </div>

        {/* Live Readouts & Controls */}
        <div className="flex items-center gap-4 shrink-0">
          {selectedComponent && latest && (
            <div className="hidden sm:flex items-center gap-4 text-[11px] font-mono tabular-nums">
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
            </div>
          )}

          {open && series.length > 0 && (
            <button
              type="button"
              onClick={onClearSeries}
              title="Clear graph history"
              className="flex items-center gap-1 px-2 py-1 text-[11px] text-slate-400 hover:text-slate-100 hover:bg-[#232933] rounded transition-colors cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              <span>Clear</span>
            </button>
          )}
        </div>
      </div>

      {/* Collapsible Chart Body */}
      {open && (
        <div className="h-[196px] w-full px-3 pt-2 pb-1.5 flex flex-col">
          {!selectedComponent ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center gap-2.5 px-4">
              <p className="text-xs text-slate-400">
                Select a component on the canvas to monitor real-time pressure (bar) and flow rate (L/min).
              </p>
              {components.length > 0 && (
                <div className="flex flex-wrap items-center justify-center gap-1.5 max-w-2xl">
                  {components.slice(0, 6).map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => onSelectComponent(c.id)}
                      className="px-2.5 py-1 text-[11px] font-medium text-slate-300 bg-[#222730] hover:bg-[#2C3442] border border-[#313948] rounded transition-colors cursor-pointer"
                    >
                      {c.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : series.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center gap-1">
              <p className="text-xs text-slate-300 font-medium">
                {simRunning
                  ? `Sampling ${selectedComponent.name}...`
                  : `Press Start (F5) to stream live pressure and flow data for ${selectedComponent.name}.`}
              </p>
              <p className="text-[11px] text-slate-500">
                Toggle valves or adjust throttles during simulation to inspect transient response.
              </p>
            </div>
          ) : (
            <div className="flex-1 min-h-0 w-full">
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
                  <CartesianGrid stroke="#252B36" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="t"
                    type="number"
                    domain={['dataMin', 'dataMax']}
                    tickFormatter={(v: number) => `${v.toFixed(1)}s`}
                    stroke="#64748B"
                    tick={{ fontSize: 10, fontFamily: 'IBM Plex Mono, monospace', fill: '#94A3B8' }}
                    minTickGap={36}
                  />
                  <YAxis
                    yAxisId="pressure"
                    orientation="left"
                    stroke="#0EA5E9"
                    tick={{ fontSize: 10, fontFamily: 'IBM Plex Mono, monospace', fill: '#38BDF8' }}
                    width={48}
                    domain={[0, 'auto']}
                    tickFormatter={(v: number) => `${Math.round(v)}`}
                    label={{
                      value: 'bar',
                      angle: -90,
                      position: 'insideLeft',
                      offset: 8,
                      style: { fill: '#38BDF8', fontSize: 10, fontFamily: 'IBM Plex Mono, monospace' },
                    }}
                  />
                  <YAxis
                    yAxisId="flow"
                    orientation="right"
                    stroke="#10B981"
                    tick={{ fontSize: 10, fontFamily: 'IBM Plex Mono, monospace', fill: '#34D399' }}
                    width={52}
                    domain={[0, 'auto']}
                    tickFormatter={(v: number) => `${Math.round(v)}`}
                    label={{
                      value: 'L/min',
                      angle: 90,
                      position: 'insideRight',
                      offset: 8,
                      style: { fill: '#34D399', fontSize: 10, fontFamily: 'IBM Plex Mono, monospace' },
                    }}
                  />
                  <Tooltip
                    isAnimationActive={false}
                    contentStyle={{
                      backgroundColor: '#1B1F26',
                      border: '1px solid #333B4A',
                      borderRadius: '6px',
                      fontSize: '11px',
                      fontFamily: 'IBM Plex Mono, monospace',
                      color: '#E2E8F0',
                    }}
                    labelFormatter={(v) => `t = ${Number(v).toFixed(2)} s`}
                    formatter={(value: unknown, name: unknown) => {
                      const num = Number(value ?? 0);
                      const key = String(name ?? '');
                      if (key === 'flow') return [`${num.toFixed(1)} L/min`, 'Flow Rate'];
                      if (key === 'pressureB') return [`${num.toFixed(1)} bar`, 'Port B Pressure'];
                      return [
                        `${num.toFixed(1)} bar`,
                        isDoubleCylinder ? 'Port A Pressure' : 'Pressure',
                      ];
                    }}
                  />
                  <Area
                    yAxisId="pressure"
                    type="monotone"
                    dataKey="pressure"
                    stroke="#0EA5E9"
                    strokeWidth={2}
                    fill="url(#pressureFill)"
                    dot={false}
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
                      isAnimationActive={false}
                    />
                  )}
                  <Line
                    yAxisId="flow"
                    type="monotone"
                    dataKey="flow"
                    stroke="#10B981"
                    strokeWidth={2}
                    dot={false}
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
