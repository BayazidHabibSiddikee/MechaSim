import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import {
  Activity,
  Clock,
  Cpu,
  Pause,
  Play,
  RotateCcw,
  Sliders,
  X,
} from 'lucide-react';
import { CircuitComponent, ComponentSimState } from '../types/circuit';
import { MCU_BOARD_SPECS, McuBoardType } from '../engine/mcuEngine';
import {
  McuPeripheralSample,
  PERIPHERAL_CHANNEL_COLORS,
  appendPeripheralHistory,
  buildPwmSquareWavePoints,
  extractMcuPeripheralSnapshot,
  getBoardAdcResolution,
} from '../utils/mcuPeripheralMonitor';

export type PeripheralFilterTab = 'all' | 'timers' | 'pwm' | 'adc';

interface McuPeripheralMonitorDrawerProps {
  open: boolean;
  boardType: McuBoardType;
  component: CircuitComponent;
  simState?: ComponentSimState;
  simRunning: boolean;
  onClose: () => void;
}

function useContainerWidth(ref: React.RefObject<HTMLDivElement | null>, fallback = 380): number {
  const [width, setWidth] = useState(fallback);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const next = Math.max(240, Math.floor(el.getBoundingClientRect().width));
      setWidth((prev) => (prev === next ? prev : next));
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [ref]);

  return width;
}

const TimerArcGauge: React.FC<{
  label: string;
  progressPct: number;
  centerText: string;
  subText: string;
  active: boolean;
  done: boolean;
}> = ({ label, progressPct, centerText, subText, active, done }) => {
  const size = 84;
  const cx = size / 2;
  const cy = size / 2;
  const innerR = 27;
  const outerR = 35;

  const { trackPath, valuePath } = useMemo(() => {
    const startAngle = -Math.PI * 0.75;
    const fullSpan = Math.PI * 1.5;
    const clamped = Math.max(0, Math.min(100, progressPct));
    const endAngle = startAngle + (clamped / 100) * fullSpan;

    const arcGen = d3.arc<unknown>().cornerRadius(3);
    const track =
      arcGen({
        innerRadius: innerR,
        outerRadius: outerR,
        startAngle,
        endAngle: startAngle + fullSpan,
      } as unknown as d3.DefaultArcObject) ?? '';
    const value =
      clamped > 0.2
        ? arcGen({
            innerRadius: innerR,
            outerRadius: outerR,
            startAngle,
            endAngle,
          } as unknown as d3.DefaultArcObject) ?? ''
        : '';
    return { trackPath: track, valuePath: value };
  }, [progressPct]);

  const strokeColor = done
    ? '#34d399'
    : active
      ? '#f59e0b'
      : '#22d3ee';

  return (
    <div className="rounded border border-slate-800 bg-[#070b13] p-2 flex flex-col items-center">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="overflow-visible">
        <g transform={`translate(${cx}, ${cy})`}>
          <path d={trackPath} fill="#1e293b" />
          {valuePath && <path d={valuePath} fill={strokeColor} />}
          <text
            x={0}
            y={-1}
            textAnchor="middle"
            className="font-mono tabular-nums"
            fontSize={12}
            fontWeight={700}
            fill="#f8fafc"
          >
            {centerText}
          </text>
          <text
            x={0}
            y={12}
            textAnchor="middle"
            className="font-mono tabular-nums"
            fontSize={8.5}
            fill="#94a3b8"
          >
            {subText}
          </text>
        </g>
      </svg>
      <div className="text-[10px] font-mono text-slate-300 truncate max-w-full text-center mt-0.5">
        {label}
      </div>
    </div>
  );
};

export const McuPeripheralMonitorDrawer: React.FC<McuPeripheralMonitorDrawerProps> = ({
  open,
  boardType,
  component,
  simState,
  simRunning,
  onClose,
}) => {
  const spec = MCU_BOARD_SPECS[boardType];
  const { adcMax, adcBits } = getBoardAdcResolution(boardType);

  const [activeTab, setActiveTab] = useState<PeripheralFilterTab>('all');
  const [capturePaused, setCapturePaused] = useState(false);
  const [history, setHistory] = useState<McuPeripheralSample[]>([]);
  const [adcHoverIdx, setAdcHoverIdx] = useState<number | null>(null);
  const sampleCounterRef = useRef(0);

  const timerChartWrapRef = useRef<HTMLDivElement>(null);
  const pwmChartWrapRef = useRef<HTMLDivElement>(null);
  const adcChartWrapRef = useRef<HTMLDivElement>(null);

  const timerAxisSvgRef = useRef<SVGSVGElement>(null);
  const pwmBarSvgRef = useRef<SVGSVGElement>(null);
  const adcTraceSvgRef = useRef<SVGSVGElement>(null);
  const adcMeterSvgRef = useRef<SVGSVGElement>(null);

  const chartWidth = useContainerWidth(adcChartWrapRef, 380);
  const timerWidth = useContainerWidth(timerChartWrapRef, chartWidth);
  const pwmWidth = useContainerWidth(pwmChartWrapRef, chartWidth);

  // Reset history when switching MCU component
  useEffect(() => {
    sampleCounterRef.current = 0;
    const initial = extractMcuPeripheralSnapshot({
      boardType,
      component,
      simState,
      sampleIdx: 0,
      timestampS: 0,
    });
    setHistory([initial]);
    setAdcHoverIdx(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [component.id, boardType]);

  // Append telemetry frames on simState updates (unless user froze trace capture)
  useEffect(() => {
    if (!open || capturePaused) return;
    sampleCounterRef.current += 1;
    const idx = sampleCounterRef.current;
    const next = extractMcuPeripheralSnapshot({
      boardType,
      component,
      simState,
      sampleIdx: idx,
      timestampS: idx * 0.1,
    });
    setHistory((prev) => appendPeripheralHistory(prev, next, 72));
  }, [open, capturePaused, boardType, component, simState]);

  const latest = useMemo(() => {
    if (history.length > 0 && capturePaused) {
      return history[history.length - 1];
    }
    return (
      history[history.length - 1] ??
      extractMcuPeripheralSnapshot({
        boardType,
        component,
        simState,
        sampleIdx: 0,
        timestampS: 0,
      })
    );
  }, [history, capturePaused, boardType, component, simState]);

  // 1. Render D3 Step-Cycle & Timer Activity Area Chart
  useEffect(() => {
    const svgEl = timerAxisSvgRef.current;
    if (!svgEl || (activeTab !== 'all' && activeTab !== 'timers')) return;

    const width = Math.max(240, timerWidth);
    const height = 112;
    const margin = { top: 10, right: 12, bottom: 20, left: 38 };
    const innerW = Math.max(40, width - margin.left - margin.right);
    const innerH = Math.max(24, height - margin.top - margin.bottom);

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();
    svg.attr('viewBox', `0 0 ${width} ${height}`);

    const data = history.length > 0 ? history : [latest];
    const minIdx = data[0]?.sampleIdx ?? 0;
    const maxIdx = Math.max(minIdx + 10, data[data.length - 1]?.sampleIdx ?? 10);
    const maxCycles = Math.max(
      100,
      d3.max(data, (d) => d.lastStepCycles) ?? 100
    );

    const xScale = d3.scaleLinear().domain([minIdx, maxIdx]).range([0, innerW]);
    const yScale = d3.scaleLinear().domain([0, maxCycles * 1.15]).nice().range([innerH, 0]);
    const yWaitScale = d3.scaleLinear().domain([0, 100]).range([innerH, 0]);

    const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

    // Subtle horizontal gridlines
    g.append('g')
      .attr('stroke', '#1e293b')
      .attr('stroke-dasharray', '2,2')
      .call(
        d3
          .axisLeft(yScale)
          .ticks(3)
          .tickSize(-innerW)
          .tickFormat(() => '')
      )
      .call((sel) => sel.select('.domain').remove());

    // Area for step cycles
    const areaGen = d3
      .area<McuPeripheralSample>()
      .x((d) => xScale(d.sampleIdx))
      .y0(innerH)
      .y1((d) => yScale(d.lastStepCycles))
      .curve(d3.curveMonotoneX);

    const lineGen = d3
      .line<McuPeripheralSample>()
      .x((d) => xScale(d.sampleIdx))
      .y((d) => yScale(d.lastStepCycles))
      .curve(d3.curveMonotoneX);

    const waitLineGen = d3
      .line<McuPeripheralSample>()
      .x((d) => xScale(d.sampleIdx))
      .y((d) => {
        const activeWait = d.timers.find((t) => t.kind === 'wait');
        return yWaitScale(activeWait ? activeWait.progressPct : 0);
      })
      .curve(d3.curveStepAfter);

    g.append('path')
      .datum(data)
      .attr('fill', 'rgba(34, 211, 238, 0.14)')
      .attr('d', areaGen);

    g.append('path')
      .datum(data)
      .attr('fill', 'none')
      .attr('stroke', '#22d3ee')
      .attr('stroke-width', 1.6)
      .attr('d', lineGen);

    g.append('path')
      .datum(data)
      .attr('fill', 'none')
      .attr('stroke', '#f59e0b')
      .attr('stroke-width', 1.3)
      .attr('stroke-dasharray', '4,2')
      .attr('d', waitLineGen);

    // Axes
    g.append('g')
      .attr('transform', `translate(0,${innerH})`)
      .call(d3.axisBottom(xScale).ticks(4).tickSizeOuter(0))
      .call((sel) => {
        sel.selectAll('path,line').attr('stroke', '#334155');
        sel.selectAll('text').attr('fill', '#64748b').attr('font-size', '9px').attr('font-family', 'IBM Plex Mono, monospace');
      });

    g.append('g')
      .call(
        d3
          .axisLeft(yScale)
          .ticks(3)
          .tickSizeOuter(0)
          .tickFormat((d) => {
            const num = Number(d);
            return num >= 1000 ? `${(num / 1000).toFixed(1)}k` : String(num);
          })
      )
      .call((sel) => {
        sel.selectAll('path,line').attr('stroke', '#334155');
        sel.selectAll('text').attr('fill', '#64748b').attr('font-size', '9px').attr('font-family', 'IBM Plex Mono, monospace');
      });
  }, [history, latest, timerWidth, activeTab]);

  // 2. Render D3 PWM Duty-Cycle Bars + Multi-Channel Square-Wave Timing Diagram
  useEffect(() => {
    const svgEl = pwmBarSvgRef.current;
    if (!svgEl || (activeTab !== 'all' && activeTab !== 'pwm')) return;

    const channels = latest.pwmChannels;
    const width = Math.max(240, pwmWidth);
    const rowH = 34;
    const margin = { top: 8, right: 12, bottom: 18, left: 54 };
    const innerH = Math.max(40, channels.length * rowH);
    const height = innerH + margin.top + margin.bottom;
    const innerW = Math.max(60, width - margin.left - margin.right);

    const barColW = Math.round(innerW * 0.44);
    const waveGap = 14;
    const waveX0 = barColW + waveGap;
    const waveColW = Math.max(50, innerW - waveX0);

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();
    svg.attr('viewBox', `0 0 ${width} ${height}`);

    const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

    const yBand = d3
      .scaleBand<string>()
      .domain(channels.map((c) => c.pin))
      .range([0, innerH])
      .padding(0.24);

    const xDuty = d3.scaleLinear().domain([0, 100]).range([0, barColW]);
    const xWave = d3.scaleLinear().domain([0, 3]).range([0, waveColW]);

    // Duty axis bottom
    g.append('g')
      .attr('transform', `translate(0,${innerH})`)
      .call(
        d3
          .axisBottom(xDuty)
          .ticks(3)
          .tickValues([0, 50, 100])
          .tickFormat((d) => `${d}%`)
          .tickSizeOuter(0)
      )
      .call((sel) => {
        sel.selectAll('path,line').attr('stroke', '#334155');
        sel.selectAll('text').attr('fill', '#64748b').attr('font-size', '9px').attr('font-family', 'IBM Plex Mono, monospace');
      });

    // Wave axis bottom
    g.append('g')
      .attr('transform', `translate(${waveX0},${innerH})`)
      .call(
        d3
          .axisBottom(xWave)
          .ticks(3)
          .tickValues([0, 1, 2, 3])
          .tickFormat((d) => `${d}T`)
          .tickSizeOuter(0)
      )
      .call((sel) => {
        sel.selectAll('path,line').attr('stroke', '#334155');
        sel.selectAll('text').attr('fill', '#64748b').attr('font-size', '9px').attr('font-family', 'IBM Plex Mono, monospace');
      });

    channels.forEach((ch, idx) => {
      const rowY = yBand(ch.pin) ?? 0;
      const bandH = yBand.bandwidth();
      const color = ch.isPwm
        ? '#f59e0b'
        : ch.active
          ? '#34d399'
          : '#475569';

      // Pin label left
      g.append('text')
        .attr('x', -6)
        .attr('y', rowY + bandH / 2 + 3)
        .attr('text-anchor', 'end')
        .attr('font-size', '10px')
        .attr('font-family', 'IBM Plex Mono, monospace')
        .attr('font-weight', ch.active ? '700' : '500')
        .attr('fill', ch.active ? '#f8fafc' : '#94a3b8')
        .text(ch.pin);

      // Bar background track
      g.append('rect')
        .attr('x', 0)
        .attr('y', rowY)
        .attr('width', barColW)
        .attr('height', bandH)
        .attr('rx', 2)
        .attr('fill', '#0f172a')
        .attr('stroke', '#1e293b');

      // Duty bar fill
      if (ch.dutyPct > 0.2) {
        g.append('rect')
          .attr('x', 0)
          .attr('y', rowY)
          .attr('width', Math.max(2, xDuty(ch.dutyPct)))
          .attr('height', bandH)
          .attr('rx', 2)
          .attr('fill', color)
          .attr('fill-opacity', 0.85);
      }

      // Duty text inside bar
      g.append('text')
        .attr('x', barColW - 4)
        .attr('y', rowY + bandH / 2 + 3)
        .attr('text-anchor', 'end')
        .attr('font-size', '9px')
        .attr('font-family', 'IBM Plex Mono, monospace')
        .attr('font-weight', '600')
        .attr('fill', '#f8fafc')
        .text(`${Math.round(ch.dutyPct)}% · ${ch.avgVoltage.toFixed(1)}V`);

      // Square-wave container
      const waveG = g
        .append('g')
        .attr('transform', `translate(${waveX0},${rowY})`);

      waveG
        .append('rect')
        .attr('x', 0)
        .attr('y', 0)
        .attr('width', waveColW)
        .attr('height', bandH)
        .attr('rx', 2)
        .attr('fill', '#05080f')
        .attr('stroke', '#1e293b');

      const yWave = d3
        .scaleLinear()
        .domain([0, ch.logicVoltage])
        .range([bandH - 4, 4]);

      const pts = buildPwmSquareWavePoints(ch.dutyPct, ch.logicVoltage, 3);
      const waveLine = d3
        .line<{ x: number; v: number }>()
        .x((p) => xWave(p.x))
        .y((p) => yWave(p.v));

      waveG
        .append('path')
        .datum(pts)
        .attr('fill', 'none')
        .attr('stroke', ch.active ? PERIPHERAL_CHANNEL_COLORS[idx % PERIPHERAL_CHANNEL_COLORS.length] : '#475569')
        .attr('stroke-width', 1.6)
        .attr('d', waveLine);
    });
  }, [latest.pwmChannels, pwmWidth, activeTab]);

  // 3a. Render D3 Multi-Channel ADC Input Voltage Oscilloscope Trace
  useEffect(() => {
    const svgEl = adcTraceSvgRef.current;
    if (!svgEl || (activeTab !== 'all' && activeTab !== 'adc')) return;

    const width = Math.max(240, chartWidth);
    const height = 148;
    const margin = { top: 10, right: 12, bottom: 20, left: 34 };
    const innerW = Math.max(40, width - margin.left - margin.right);
    const innerH = Math.max(30, height - margin.top - margin.bottom);

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();
    svg.attr('viewBox', `0 0 ${width} ${height}`);

    const data = history.length > 0 ? history : [latest];
    const minIdx = data[0]?.sampleIdx ?? 0;
    const maxIdx = Math.max(minIdx + 10, data[data.length - 1]?.sampleIdx ?? 10);

    const xScale = d3.scaleLinear().domain([minIdx, maxIdx]).range([0, innerW]);
    const yScale = d3
      .scaleLinear()
      .domain([0, Math.max(spec.logicVoltage, 5) === 5 ? 5.2 : 3.5])
      .range([innerH, 0]);

    const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

    // Horizontal gridlines
    g.append('g')
      .attr('stroke', '#1e293b')
      .attr('stroke-dasharray', '2,2')
      .call(
        d3
          .axisLeft(yScale)
          .ticks(4)
          .tickSize(-innerW)
          .tickFormat(() => '')
      )
      .call((sel) => sel.select('.domain').remove());

    // Logic High Threshold reference line (V_IH)
    const threshY = yScale(spec.logicHighThresholdV);
    g.append('line')
      .attr('x1', 0)
      .attr('x2', innerW)
      .attr('y1', threshY)
      .attr('y2', threshY)
      .attr('stroke', '#f43f5e')
      .attr('stroke-width', 1)
      .attr('stroke-dasharray', '4,3')
      .attr('opacity', 0.75);

    g.append('text')
      .attr('x', innerW - 3)
      .attr('y', Math.max(9, threshY - 3))
      .attr('text-anchor', 'end')
      .attr('font-size', '8.5px')
      .attr('font-family', 'IBM Plex Mono, monospace')
      .attr('fill', '#fda4af')
      .text(`V_IH ${spec.logicHighThresholdV}V`);

    // Multi-series line per input pin
    spec.inputPins.forEach((pin, idx) => {
      const color = PERIPHERAL_CHANNEL_COLORS[idx % PERIPHERAL_CHANNEL_COLORS.length];
      const lineGen = d3
        .line<McuPeripheralSample>()
        .x((d) => xScale(d.sampleIdx))
        .y((d) => {
          const ch = d.adcChannels.find((c) => c.pin === pin);
          return yScale(Math.min(spec.logicVoltage, ch?.voltage ?? 0));
        })
        .curve(d3.curveMonotoneX);

      g.append('path')
        .datum(data)
        .attr('fill', 'none')
        .attr('stroke', color)
        .attr('stroke-width', 1.7)
        .attr('d', lineGen);
    });

    // Interactive crosshair cursor when hovering
    if (adcHoverIdx !== null && data[adcHoverIdx]) {
      const hovered = data[adcHoverIdx];
      const hx = xScale(hovered.sampleIdx);
      g.append('line')
        .attr('x1', hx)
        .attr('x2', hx)
        .attr('y1', 0)
        .attr('y2', innerH)
        .attr('stroke', '#94a3b8')
        .attr('stroke-width', 1)
        .attr('stroke-dasharray', '2,2');
    }

    // Bottom & Left Axes
    g.append('g')
      .attr('transform', `translate(0,${innerH})`)
      .call(d3.axisBottom(xScale).ticks(4).tickSizeOuter(0))
      .call((sel) => {
        sel.selectAll('path,line').attr('stroke', '#334155');
        sel.selectAll('text').attr('fill', '#64748b').attr('font-size', '9px').attr('font-family', 'IBM Plex Mono, monospace');
      });

    g.append('g')
      .call(
        d3
          .axisLeft(yScale)
          .ticks(4)
          .tickSizeOuter(0)
          .tickFormat((d) => `${Number(d).toFixed(1)}V`)
      )
      .call((sel) => {
        sel.selectAll('path,line').attr('stroke', '#334155');
        sel.selectAll('text').attr('fill', '#64748b').attr('font-size', '9px').attr('font-family', 'IBM Plex Mono, monospace');
      });
  }, [history, latest, chartWidth, spec, adcHoverIdx, activeTab]);

  // 3b. Render D3 ADC Quantizer Bar Meters
  useEffect(() => {
    const svgEl = adcMeterSvgRef.current;
    if (!svgEl || (activeTab !== 'all' && activeTab !== 'adc')) return;

    const channels = latest.adcChannels;
    const width = Math.max(240, chartWidth);
    const rowH = 26;
    const margin = { top: 4, right: 10, bottom: 4, left: 54 };
    const innerH = Math.max(30, channels.length * rowH);
    const height = innerH + margin.top + margin.bottom;
    const innerW = Math.max(60, width - margin.left - margin.right);

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();
    svg.attr('viewBox', `0 0 ${width} ${height}`);

    const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

    const yBand = d3
      .scaleBand<string>()
      .domain(channels.map((c) => c.pin))
      .range([0, innerH])
      .padding(0.24);

    const xScale = d3.scaleLinear().domain([0, spec.logicVoltage]).range([0, innerW]);
    const threshX = xScale(spec.logicHighThresholdV);

    channels.forEach((ch, idx) => {
      const y = yBand(ch.pin) ?? 0;
      const bh = yBand.bandwidth();
      const color = PERIPHERAL_CHANNEL_COLORS[idx % PERIPHERAL_CHANNEL_COLORS.length];

      g.append('text')
        .attr('x', -6)
        .attr('y', y + bh / 2 + 3)
        .attr('text-anchor', 'end')
        .attr('font-size', '10px')
        .attr('font-family', 'IBM Plex Mono, monospace')
        .attr('font-weight', ch.digitalHigh ? '700' : '500')
        .attr('fill', ch.digitalHigh ? '#f8fafc' : '#94a3b8')
        .text(ch.pin);

      g.append('rect')
        .attr('x', 0)
        .attr('y', y)
        .attr('width', innerW)
        .attr('height', bh)
        .attr('rx', 2)
        .attr('fill', '#0f172a')
        .attr('stroke', '#1e293b');

      const fillW = Math.max(0, xScale(Math.min(spec.logicVoltage, ch.voltage)));
      if (fillW > 0.5) {
        g.append('rect')
          .attr('x', 0)
          .attr('y', y)
          .attr('width', fillW)
          .attr('height', bh)
          .attr('rx', 2)
          .attr('fill', color)
          .attr('fill-opacity', ch.digitalHigh ? 0.85 : 0.45);
      }

      // Threshold tick mark
      g.append('line')
        .attr('x1', threshX)
        .attr('x2', threshX)
        .attr('y1', y - 1)
        .attr('y2', y + bh + 1)
        .attr('stroke', '#f43f5e')
        .attr('stroke-width', 1.2);

      g.append('text')
        .attr('x', innerW - 5)
        .attr('y', y + bh / 2 + 3)
        .attr('text-anchor', 'end')
        .attr('font-size', '9px')
        .attr('font-family', 'IBM Plex Mono, monospace')
        .attr('font-weight', '600')
        .attr('fill', '#f8fafc')
        .text(`${ch.voltage.toFixed(2)}V · ADC ${ch.rawCount}/${ch.adcMax}`);
    });
  }, [latest.adcChannels, chartWidth, spec, activeTab]);

  if (!open) return null;

  const inspectSample =
    adcHoverIdx !== null && history[adcHoverIdx] ? history[adcHoverIdx] : latest;

  const statusText = !latest.powered
    ? '■ UNPOWERED'
    : latest.phase === 'HALTED'
      ? '■ HALTED'
      : latest.phase === 'DELAY_WAIT'
        ? `▲ WAIT ${latest.waitRemainingMs}ms`
        : simRunning
          ? '● LIVE STREAM'
          : '● ARMED';

  const statusColor = !latest.powered
    ? 'text-slate-400'
    : latest.phase === 'HALTED' || latest.phase === 'FAULT'
      ? 'text-rose-400'
      : latest.phase === 'DELAY_WAIT'
        ? 'text-amber-300'
        : simRunning
          ? 'text-emerald-300'
          : 'text-cyan-300';

  const handleAdcTracePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const svgEl = adcTraceSvgRef.current;
    if (!svgEl || history.length === 0) return;
    const rect = svgEl.getBoundingClientRect();
    const relX = e.clientX - rect.left;
    const marginL = (34 / Math.max(240, chartWidth)) * rect.width;
    const marginR = (12 / Math.max(240, chartWidth)) * rect.width;
    const plotW = Math.max(10, rect.width - marginL - marginR);
    const frac = Math.max(0, Math.min(1, (relX - marginL) / plotW));
    const idx = Math.min(history.length - 1, Math.round(frac * (history.length - 1)));
    setAdcHoverIdx(idx);
  };

  return (
    <aside
      aria-label="MCU Peripheral Monitor Drawer"
      className="w-full sm:w-[440px] lg:w-[460px] shrink-0 h-full border-l border-[var(--fs-border-strong)] bg-[#080d16] flex flex-col overflow-hidden text-slate-100"
    >
      {/* Drawer Header */}
      <div className="px-3 py-2 border-b border-slate-800 bg-[#0b111c] flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Activity className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <h3 className="text-xs font-semibold tracking-tight text-slate-100 truncate">
              Peripheral Monitor
            </h3>
            <span className={`text-[10px] font-mono font-semibold whitespace-nowrap ${statusColor}`}>
              {statusText}
            </span>
          </div>
          <div className="text-[10px] font-mono tabular-nums text-slate-400 truncate mt-0.5">
            {spec.clockMhz} MHz · {adcBits}-bit ADC (0–{adcMax}) · {spec.logicVoltage}V CMOS
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setCapturePaused((v) => !v)}
            title={capturePaused ? 'Resume live D3 trace capture' : 'Pause trace capture'}
            className={`flex items-center gap-1 px-2 py-1 rounded border text-[10px] font-medium whitespace-nowrap shrink-0 cursor-pointer ${
              capturePaused
                ? 'border-amber-500/45 bg-amber-500/15 text-amber-200'
                : 'border-slate-700 bg-slate-800/80 hover:bg-slate-700/80 text-slate-200'
            }`}
          >
            {capturePaused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
            <span>{capturePaused ? 'Resume' : 'Freeze'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              sampleCounterRef.current = 0;
              setHistory([
                extractMcuPeripheralSnapshot({
                  boardType,
                  component,
                  simState,
                  sampleIdx: 0,
                  timestampS: 0,
                }),
              ]);
              setAdcHoverIdx(null);
            }}
            title="Clear trace history buffer"
            aria-label="Clear trace history buffer"
            className="p-1.5 rounded border border-slate-700 bg-slate-800/80 hover:bg-slate-700/80 text-slate-300 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Peripheral Monitor Drawer"
            className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Filter Tab Ribbon */}
      <div className="px-3 py-1.5 border-b border-slate-800 bg-[#090f1a] flex items-center gap-1 shrink-0 overflow-x-auto">
        {(
          [
            { id: 'all', label: 'All Peripherals', icon: <Cpu className="w-3 h-3" /> },
            { id: 'timers', label: 'Timers', icon: <Clock className="w-3 h-3" /> },
            { id: 'pwm', label: 'PWM / Duty', icon: <Sliders className="w-3 h-3" /> },
            { id: 'adc', label: 'ADC Inputs', icon: <Activity className="w-3 h-3" /> },
          ] as Array<{ id: PeripheralFilterTab; label: string; icon: React.ReactNode }>
        ).map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[10px] font-semibold uppercase tracking-wider whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                active
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/45'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent hover:bg-white/[0.04]'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Scrollable Peripheral D3 Telemetry Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
        {/* SECTION 1: HARDWARE TIMERS & CLOCK EXECUTION */}
        {(activeTab === 'all' || activeTab === 'timers') && (
          <section className="rounded-lg border border-slate-800 bg-[#0b111c] p-2.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-300">
                <Clock className="w-3.5 h-3.5 text-cyan-400" />
                <span>Hardware Timers &amp; Cycle Rate</span>
              </div>
              <div className="text-[10px] font-mono tabular-nums text-cyan-300">
                {(latest.cyclesPerSec / 1000).toFixed(1)} kCyc/s · {latest.lastStepCycles} cyc/tick
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {latest.timers.slice(0, 3).map((t) => {
                const centerText =
                  t.kind === 'wait'
                    ? t.remainingMs > 0
                      ? `${t.remainingMs}`
                      : '0'
                    : `${Math.round(t.progressPct)}%`;
                const subText =
                  t.kind === 'wait'
                    ? 'ms rem'
                    : t.kind === 'sys'
                      ? `${t.elapsedMs.toFixed(1)}ms`
                      : `${t.presetMs}ms`;
                return (
                  <TimerArcGauge
                    key={t.id}
                    label={t.label}
                    progressPct={t.progressPct}
                    centerText={centerText}
                    subText={subText}
                    active={t.active}
                    done={t.done}
                  />
                );
              })}
            </div>

            <div ref={timerChartWrapRef} className="w-full rounded border border-slate-800/90 bg-[#070b13] p-1.5">
              <div className="flex items-center justify-between px-1 pb-1 text-[9.5px] font-mono text-slate-400">
                <span>Execution Cycles/Tick (Cyan) · Delay Progress % (Amber)</span>
                <span className="tabular-nums text-slate-300">
                  Total {latest.cycleCount.toLocaleString()} cyc
                </span>
              </div>
              <svg ref={timerAxisSvgRef} className="w-full h-[112px] block" />
            </div>
          </section>
        )}

        {/* SECTION 2: PWM GENERATORS & DUTY CYCLE TIMING */}
        {(activeTab === 'all' || activeTab === 'pwm') && (
          <section className="rounded-lg border border-slate-800 bg-[#0b111c] p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-300">
                <Sliders className="w-3.5 h-3.5 text-amber-400" />
                <span>PWM Duty Cycles &amp; Square Wave</span>
              </div>
              <div className="text-[10px] font-mono tabular-nums text-slate-400">
                {latest.pwmChannels.filter((c) => c.active).length}/{latest.pwmChannels.length} active
              </div>
            </div>

            <div ref={pwmChartWrapRef} className="w-full rounded border border-slate-800/90 bg-[#070b13] p-1.5">
              <div className="grid grid-cols-2 px-1 pb-1 text-[9.5px] font-mono text-slate-400">
                <span>Duty Cycle (%) &amp; Avg V</span>
                <span className="text-right">3-Period Gate Output (T)</span>
              </div>
              <svg ref={pwmBarSvgRef} className="w-full block" />
            </div>
          </section>
        )}

        {/* SECTION 3: ADC INPUT VOLTAGES & LOGIC THRESHOLDS */}
        {(activeTab === 'all' || activeTab === 'adc') && (
          <section className="rounded-lg border border-slate-800 bg-[#0b111c] p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-300">
                <Activity className="w-3.5 h-3.5 text-emerald-400" />
                <span>ADC Input Voltages ({adcBits}-bit)</span>
              </div>
              <div className="text-[10px] font-mono tabular-nums text-rose-300">
                V_IH ≥ {spec.logicHighThresholdV.toFixed(1)}V
              </div>
            </div>

            {/* Channel Legend */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-[10px] font-mono tabular-nums">
              {inspectSample.adcChannels.map((ch, idx) => (
                <div key={ch.pin} className="flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-0.5 inline-block shrink-0"
                    style={{
                      backgroundColor:
                        PERIPHERAL_CHANNEL_COLORS[idx % PERIPHERAL_CHANNEL_COLORS.length],
                    }}
                  />
                  <span className="text-slate-300">{ch.pin}:</span>
                  <span className="text-slate-100 font-semibold">{ch.voltage.toFixed(2)}V</span>
                  <span className={ch.digitalHigh ? 'text-emerald-300' : 'text-slate-500'}>
                    ({ch.rawCount})
                  </span>
                </div>
              ))}
            </div>

            <div ref={adcChartWrapRef} className="w-full rounded border border-slate-800/90 bg-[#070b13] p-1.5">
              <svg
                ref={adcTraceSvgRef}
                onPointerMove={handleAdcTracePointerMove}
                onPointerLeave={() => setAdcHoverIdx(null)}
                className="w-full h-[148px] block cursor-crosshair"
              />
            </div>

            <div className="w-full rounded border border-slate-800/90 bg-[#070b13] p-1.5">
              <svg ref={adcMeterSvgRef} className="w-full block" />
            </div>
          </section>
        )}
      </div>
    </aside>
  );
};
