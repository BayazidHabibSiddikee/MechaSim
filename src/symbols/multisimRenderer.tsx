import React from 'react';
import { ComponentSimState } from '../types/circuit';

export interface MultisimSymbolParams {
  type: string;
  w: number;
  h: number;
  cx: number;
  cy: number;
  sw: number;
  stroke: string;
  simState?: ComponentSimState;
  properties?: Record<string, number | string | boolean>;
  thumbnail?: boolean;
}

const MONO = 'IBM Plex Mono, monospace';

function fmtVoltage(v: number): string {
  if (!Number.isFinite(v)) return '0.0V';
  if (Math.abs(v) >= 100) return `${v.toFixed(0)}V`;
  if (Math.abs(v) >= 10) return `${v.toFixed(1)}V`;
  return `${v.toFixed(2)}V`;
}

function fmtCurrent(a: number): string {
  if (!Number.isFinite(a)) return '0mA';
  if (Math.abs(a) < 1) return `${(a * 1000).toFixed(1)}mA`;
  return `${a.toFixed(2)}A`;
}

function fmtFreq(hz: number): string {
  if (!Number.isFinite(hz) || hz <= 0) return '0 Hz';
  if (hz >= 1e6) return `${(hz / 1e6).toFixed(2)}MHz`;
  if (hz >= 1e3) return `${(hz / 1e3).toFixed(2)}kHz`;
  return `${hz >= 10 ? hz.toFixed(1) : hz.toFixed(2)}Hz`;
}

/**
 * Renders IEEE/IEC schematic symbols and Multisim-grade benchtop instruments
 * with live tabular readouts. Returns null if `type` is not handled here.
 */
export function renderMultisimSymbol({
  type,
  w,
  h,
  cx,
  cy,
  sw,
  stroke,
  simState,
  properties,
  thumbnail = false,
}: MultisimSymbolParams): React.ReactElement | null {
  // ==================== 1. MULTISIM VIRTUAL LAB INSTRUMENTS ====================
  if (type === 'function_generator') {
    const running = properties?.running !== false;
    const wf = String(properties?.waveform ?? 'sine');
    const freq = Number(properties?.freq_hz ?? 2);
    const amp = Number(properties?.amplitude_v ?? 5);
    const duty = Math.min(0.9, Math.max(0.1, Number(properties?.duty_pct ?? 50) / 100));
    const liveV = simState?.instantVoltage ?? simState?.voltage ?? 0;
    const cycleW = 24;
    const hiW = Math.max(3, Math.min(cycleW - 3, cycleW * duty));
    const sqX0 = 16;
    const sqX1 = sqX0 + hiW;
    const sqX2 = sqX0 + cycleW;
    const sqX3 = sqX2 + hiW;
    const sqX4 = Math.min(w - 18, sqX2 + cycleW);

    return (
      <g>
        <rect x={4} y={4} width={w - 14} height={h - 8} rx={4} fill="#0F172A" stroke={running ? '#38BDF8' : stroke} strokeWidth={sw} />
        <rect x={10} y={10} width={w - 26} height={h * 0.42} rx={2} fill="#020617" stroke="#1E293B" strokeWidth={1} />
        {/* Waveform glyph */}
        {wf === 'square' ? (
          <path
            d={`M ${sqX0} ${h * 0.34} L ${sqX0} ${h * 0.19} L ${sqX1} ${h * 0.19} L ${sqX1} ${h * 0.34} L ${sqX2} ${h * 0.34} L ${sqX2} ${h * 0.19} L ${sqX3} ${h * 0.19} L ${sqX3} ${h * 0.34} L ${sqX4} ${h * 0.34}`}
            fill="none"
            stroke="#38BDF8"
            strokeWidth={1.6}
          />
        ) : wf === 'triangle' ? (
          <path d={`M 16 ${h * 0.31} L 28 ${h * 0.18} L 42 ${h * 0.38} L 56 ${h * 0.18} L 68 ${h * 0.31}`} fill="none" stroke="#38BDF8" strokeWidth={1.6} />
        ) : wf === 'sawtooth' ? (
          <path d={`M 16 ${h * 0.36} L 38 ${h * 0.18} L 38 ${h * 0.36} L 60 ${h * 0.18} L 60 ${h * 0.36}`} fill="none" stroke="#38BDF8" strokeWidth={1.6} />
        ) : (
          <path d={`M 16 ${h * 0.29} Q 25 ${h * 0.11} 34 ${h * 0.29} T 52 ${h * 0.29} T 70 ${h * 0.29}`} fill="none" stroke="#38BDF8" strokeWidth={1.6} />
        )}
        <circle cx={w - 20} cy={16} r={3} fill={running ? '#22C55E' : '#475569'} />
        {/* Output pins */}
        <line x1={w - 10} y1={h * 0.25} x2={w} y2={h * 0.25} stroke="#EF4444" strokeWidth={sw} />
        <line x1={w - 10} y1={h * 0.5} x2={w} y2={h * 0.5} stroke="#94A3B8" strokeWidth={sw} />
        <line x1={w - 10} y1={h * 0.75} x2={w} y2={h * 0.75} stroke="#38BDF8" strokeWidth={sw} />
        {!thumbnail && (
          <>
            <text x={11} y={h * 0.67} fontSize={8} fontWeight={700} fontFamily={MONO} fill="#E2E8F0">
              XFG {fmtFreq(freq)}
            </text>
            <text x={11} y={h * 0.85} fontSize={7.5} fontFamily={MONO} fill="#38BDF8">
              ±{amp}V · {fmtVoltage(liveV)}
            </text>
          </>
        )}
      </g>
    );
  }

  if (type === 'oscilloscope_2ch') {
    const ch1 = simState?.portVoltages?.CH1 ?? simState?.voltage ?? 0;
    const ch2 = simState?.portVoltages?.CH2 ?? 0;
    const active = Boolean(simState?.energized);
    return (
      <g>
        <rect x={10} y={4} width={w - 14} height={h - 12} rx={4} fill="#0F172A" stroke={active ? '#0EA5E9' : stroke} strokeWidth={sw} />
        <rect x={16} y={10} width={w - 26} height={h * 0.48} rx={2} fill="#020617" stroke="#1E293B" strokeWidth={1} />
        {/* Graticule */}
        <line x1={16} y1={10 + h * 0.24} x2={w - 10} y2={10 + h * 0.24} stroke="#1E293B" strokeWidth={0.7} />
        <line x1={16 + (w - 26) * 0.5} y1={10} x2={16 + (w - 26) * 0.5} y2={10 + h * 0.48} stroke="#1E293B" strokeWidth={0.7} />
        {/* Dual traces */}
        <path d={`M 18 ${10 + h * 0.24} Q 30 ${10 + h * 0.06} 42 ${10 + h * 0.24} T 66 ${10 + h * 0.24} T 90 ${10 + h * 0.24}`} fill="none" stroke="#FACC15" strokeWidth={1.4} />
        <path d={`M 18 ${10 + h * 0.30} Q 34 ${10 + h * 0.42} 50 ${10 + h * 0.26} T 86 ${10 + h * 0.22}`} fill="none" stroke="#38BDF8" strokeWidth={1.2} />
        {/* Input stems */}
        <line x1={0} y1={h * 0.22} x2={10} y2={h * 0.22} stroke="#FACC15" strokeWidth={sw} />
        <line x1={0} y1={h * 0.48} x2={10} y2={h * 0.48} stroke="#38BDF8" strokeWidth={sw} />
        <line x1={0} y1={h * 0.74} x2={10} y2={h * 0.74} stroke="#94A3B8" strokeWidth={sw} />
        <line x1={cx} y1={h - 8} x2={cx} y2={h} stroke="#64748B" strokeWidth={sw} />
        {!thumbnail && (
          <>
            <text x={16} y={h - 19} fontSize={7.5} fontWeight={700} fontFamily={MONO} fill="#FACC15">
              1:{fmtVoltage(ch1)}
            </text>
            <text x={w - 13} y={h - 19} textAnchor="end" fontSize={7.5} fontWeight={700} fontFamily={MONO} fill="#38BDF8">
              2:{fmtVoltage(ch2)}
            </text>
          </>
        )}
      </g>
    );
  }

  if (type === 'bode_plotter') {
    const gainDb = simState?.measuredValue ?? 0;
    const active = Boolean(simState?.energized);
    const isPhase = String(properties?.mode ?? 'magnitude') === 'phase';
    return (
      <g>
        <rect x={10} y={4} width={w - 20} height={h - 8} rx={4} fill="#0F172A" stroke={active ? '#A855F7' : stroke} strokeWidth={sw} />
        <rect x={16} y={10} width={w - 32} height={h * 0.48} rx={2} fill="#020617" stroke="#1E293B" strokeWidth={1} />
        {/* Bode roll-off & phase overlay */}
        <path
          d={`M 20 ${16} L ${cx + 2} ${16} Q ${cx + 14} ${17} ${w - 20} ${10 + h * 0.42}`}
          fill="none"
          stroke={isPhase ? '#38BDF8' : '#10B981'}
          strokeWidth={1.6}
        />
        <circle cx={cx + 5} cy={17.5} r={2.2} fill="#F59E0B" />
        {/* Ports */}
        <line x1={0} y1={h * 0.3} x2={10} y2={h * 0.3} stroke={stroke} strokeWidth={sw} />
        <line x1={0} y1={h * 0.7} x2={10} y2={h * 0.7} stroke={stroke} strokeWidth={sw} />
        <line x1={w - 10} y1={h * 0.3} x2={w} y2={h * 0.3} stroke={stroke} strokeWidth={sw} />
        <line x1={w - 10} y1={h * 0.7} x2={w} y2={h * 0.7} stroke={stroke} strokeWidth={sw} />
        {!thumbnail && (
          <text x={cx} y={h - 11} textAnchor="middle" fontSize={8} fontWeight={700} fontFamily={MONO} fill="#E9D5FF">
            XBP {gainDb >= 0 ? '+' : ''}{gainDb.toFixed(1)} dB
          </text>
        )}
      </g>
    );
  }

  if (type === 'logic_analyzer' || type === 'word_generator') {
    const isGen = type === 'word_generator';
    const word = Math.max(0, Math.min(15, Math.round(simState?.count ?? 0)));
    const hex = word.toString(16).toUpperCase();
    const bits = [0, 1, 2, 3].map((b) => Boolean((word >> b) & 1));
    const running = !isGen || properties?.running !== false;
    return (
      <g>
        <rect x={isGen ? 4 : 10} y={4} width={w - 14} height={h - 12} rx={4} fill="#0F172A" stroke={running ? '#10B981' : stroke} strokeWidth={sw} />
        <rect x={isGen ? 10 : 16} y={10} width={w - 26} height={h * 0.48} rx={2} fill="#020617" stroke="#1E293B" strokeWidth={1} />
        {/* 4 bit indicator bars */}
        {bits.map((hi, i) => {
          const yRow = 15 + i * 8;
          const x0 = isGen ? 15 : 21;
          return (
            <g key={i}>
              <line x1={x0} y1={yRow} x2={x0 + 36} y2={yRow} stroke={hi ? '#22C55E' : '#334155'} strokeWidth={hi ? 2 : 1.2} />
              <circle cx={x0 + 48} cy={yRow} r={2.3} fill={hi ? '#22C55E' : '#334155'} />
            </g>
          );
        })}
        {/* D0..D3 pins */}
        {[0.2, 0.4, 0.6, 0.8].map((off, i) => (
          <line
            key={i}
            x1={isGen ? w - 10 : 0}
            y1={h * off}
            x2={isGen ? w : 10}
            y2={h * off}
            stroke={bits[i] ? '#22C55E' : stroke}
            strokeWidth={sw}
          />
        ))}
        <line x1={w * 0.3} y1={h - 8} x2={w * 0.3} y2={h} stroke="#38BDF8" strokeWidth={sw} />
        <line x1={w * 0.7} y1={h - 8} x2={w * 0.7} y2={h} stroke="#64748B" strokeWidth={sw} />
        {!thumbnail && (
          <text x={cx} y={h - 16} textAnchor="middle" fontSize={8.5} fontWeight={700} fontFamily={MONO} fill="#86EFAC">
            {isGen ? 'XWG' : 'XLA'} 0x{hex} ({word.toString(2).padStart(4, '0')})
          </text>
        )}
      </g>
    );
  }

  if (type === 'frequency_counter') {
    const hz = simState?.freqHz ?? simState?.measuredValue ?? 0;
    return (
      <g>
        <rect x={10} y={4} width={w - 14} height={h - 12} rx={4} fill="#0F172A" stroke={hz > 0 ? '#F59E0B' : stroke} strokeWidth={sw} />
        <rect x={16} y={10} width={w - 26} height={h - 26} rx={2} fill="#020617" stroke="#1E293B" strokeWidth={1} />
        <line x1={0} y1={cy} x2={10} y2={cy} stroke="#F59E0B" strokeWidth={sw} />
        <line x1={cx} y1={h - 8} x2={cx} y2={h} stroke="#64748B" strokeWidth={sw} />
        <text x={cx + 3} y={cy + 1} textAnchor="middle" fontSize={thumbnail ? 8 : 9} fontWeight={700} fontFamily={MONO} fill="#FBBF24">
          {thumbnail ? 'XFC' : fmtFreq(hz)}
        </text>
      </g>
    );
  }

  if (type === 'voltage_probe') {
    const v = simState?.measuredValue ?? simState?.voltage ?? 0;
    const lbl = String(properties?.label ?? 'V1');
    return (
      <g>
        <rect x={4} y={4} width={w - 8} height={h - 16} rx={4} fill="#FEF3C7" stroke="#D97706" strokeWidth={sw} />
        <polygon points={`${cx - 5},${h - 12} ${cx + 5},${h - 12} ${cx},${h}`} fill="#D97706" />
        <text x={cx} y={thumbnail ? cy - 2 : 16} textAnchor="middle" fontSize={8} fontWeight={700} fontFamily={MONO} fill="#92400E">
          {lbl}
        </text>
        {!thumbnail && (
          <text x={cx} y={28} textAnchor="middle" fontSize={9.5} fontWeight={700} fontFamily={MONO} fill="#0F172A">
            {fmtVoltage(v)}
          </text>
        )}
      </g>
    );
  }

  if (type === 'current_probe') {
    const amps = simState?.measuredValue ?? simState?.currentA ?? 0;
    const lbl = String(properties?.label ?? 'I1');
    return (
      <g>
        <line x1={0} y1={cy} x2={w} y2={cy} stroke="#0284C7" strokeWidth={sw} />
        <rect x={10} y={5} width={w - 20} height={h - 10} rx={4} fill="#E0F2FE" stroke="#0284C7" strokeWidth={sw} />
        <polygon points={`${w - 15},${cy - 3} ${w - 9},${cy} ${w - 15},${cy + 3}`} fill="#0284C7" />
        <text x={cx} y={thumbnail ? cy + 3 : 17} textAnchor="middle" fontSize={7.5} fontWeight={700} fontFamily={MONO} fill="#0369A1">
          {lbl}
        </text>
        {!thumbnail && (
          <text x={cx} y={31} textAnchor="middle" fontSize={9} fontWeight={700} fontFamily={MONO} fill="#0F172A">
            {fmtCurrent(amps)}
          </text>
        )}
      </g>
    );
  }

  // ==================== 2. ANALOG ICs & SPICE CONTROLLED SOURCES ====================
  if (type === 'opamp_741' || type === 'opamp_lm358' || type === 'comparator_lm339' || type === 'inst_amp_ina128') {
    const vOut = simState?.portVoltages?.OUT ?? simState?.voltage ?? 0;
    const active = Math.abs(vOut) > 0.05;
    const leftX = 16;
    const rightX = w - 16;
    const topY = 10;
    const botY = h - 10;
    return (
      <g>
        {/* Input stems */}
        <line x1={0} y1={h * 0.3} x2={leftX} y2={h * 0.3} stroke={stroke} strokeWidth={sw} />
        <line x1={0} y1={h * 0.7} x2={leftX} y2={h * 0.7} stroke={stroke} strokeWidth={sw} />
        {/* Power rail stems */}
        <line x1={cx} y1={0} x2={cx} y2={topY + (cy - topY) * 0.48} stroke="#DC2626" strokeWidth={1.3} />
        {type === 'inst_amp_ina128' ? (
          <>
            <line x1={w * 0.3} y1={h} x2={w * 0.3} y2={botY - (botY - cy) * 0.25} stroke="#475569" strokeWidth={1.3} />
            <line x1={w * 0.7} y1={h} x2={w * 0.7} y2={botY - (botY - cy) * 0.55} stroke="#0284C7" strokeWidth={1.3} />
          </>
        ) : (
          <line x1={cx} y1={h} x2={cx} y2={botY - (botY - cy) * 0.48} stroke="#475569" strokeWidth={1.3} />
        )}
        {/* Output stem */}
        <line x1={rightX} y1={cy} x2={w} y2={cy} stroke={active ? '#0284C7' : stroke} strokeWidth={sw} />
        {/* IEEE Op-Amp triangle */}
        <polygon
          points={`${leftX},${topY} ${rightX},${cy} ${leftX},${botY}`}
          fill={active ? '#EFF6FF' : '#FFFFFF'}
          stroke={active ? '#0284C7' : stroke}
          strokeWidth={sw}
        />
        <text x={leftX + 5} y={h * 0.33} fontSize={10} fontWeight={700} fontFamily={MONO} fill={stroke}>+</text>
        <text x={leftX + 5} y={h * 0.73} fontSize={11} fontWeight={700} fontFamily={MONO} fill={stroke}>-</text>
        {type === 'comparator_lm339' && (
          <path d={`M ${cx - 8} ${cy + 5} L ${cx - 1} ${cy + 5} L ${cx - 1} ${cy - 5} L ${cx + 6} ${cy - 5}`} fill="none" stroke="#D97706" strokeWidth={1.3} />
        )}
        {!thumbnail && (
          <text x={cx - 4} y={cy + 3} textAnchor="middle" fontSize={7.5} fontWeight={700} fontFamily={MONO} fill="#0F172A">
            {type === 'opamp_741' ? '741' : type === 'opamp_lm358' ? '358' : type === 'comparator_lm339' ? '' : 'INA'}
          </text>
        )}
        {!thumbnail && active && (
          <text x={rightX - 2} y={topY + 6} textAnchor="end" fontSize={7.5} fontWeight={700} fontFamily={MONO} fill="#0284C7">
            {fmtVoltage(vOut)}
          </text>
        )}
      </g>
    );
  }

  if (type === 'vcvs_source' || type === 'vccs_source' || type === 'ccvs_source' || type === 'cccs_source') {
    const isVoltageOut = type === 'vcvs_source' || type === 'ccvs_source';
    const isCurrentCtrl = type === 'ccvs_source' || type === 'cccs_source';
    const tag = type === 'vcvs_source' ? 'E' : type === 'vccs_source' ? 'G' : type === 'ccvs_source' ? 'H' : 'F';
    const dx = cx + 12;
    const dr = Math.min(w, h) * 0.3;
    return (
      <g>
        <rect x={6} y={6} width={w - 12} height={h - 12} rx={3} fill="#FFFFFF" stroke={stroke} strokeWidth={1.1} strokeDasharray="3 2" />
        {/* Control terminals */}
        <line x1={0} y1={h * 0.3} x2={20} y2={h * 0.3} stroke={stroke} strokeWidth={sw} />
        <line x1={0} y1={h * 0.7} x2={20} y2={h * 0.7} stroke={stroke} strokeWidth={sw} />
        {isCurrentCtrl ? (
          <line x1={20} y1={h * 0.3} x2={20} y2={h * 0.7} stroke="#0284C7" strokeWidth={1.6} />
        ) : (
          <>
            <text x={12} y={h * 0.34} fontSize={8} fontWeight={700} fontFamily={MONO} fill={stroke}>+</text>
            <text x={12} y={h * 0.74} fontSize={8} fontWeight={700} fontFamily={MONO} fill={stroke}>-</text>
          </>
        )}
        {/* Output terminals */}
        <line x1={dx} y1={h * 0.3} x2={w} y2={h * 0.3} stroke={stroke} strokeWidth={sw} />
        <line x1={dx} y1={h * 0.7} x2={w} y2={h * 0.7} stroke={stroke} strokeWidth={sw} />
        {/* SPICE Diamond */}
        <polygon
          points={`${dx},${cy - dr} ${dx + dr},${cy} ${dx},${cy + dr} ${dx - dr},${cy}`}
          fill="#FEFCE8"
          stroke="#CA8A04"
          strokeWidth={sw}
        />
        {isVoltageOut ? (
          <>
            <text x={dx} y={cy - 4} textAnchor="middle" fontSize={9} fontWeight={700} fontFamily={MONO} fill="#854D0E">+</text>
            <text x={dx} y={cy + 10} textAnchor="middle" fontSize={9} fontWeight={700} fontFamily={MONO} fill="#854D0E">-</text>
          </>
        ) : (
          <path d={`M ${dx} ${cy + 7} L ${dx} ${cy - 7} M ${dx - 4} ${cy - 3} L ${dx} ${cy - 8} L ${dx + 4} ${cy - 3}`} fill="none" stroke="#854D0E" strokeWidth={1.6} />
        )}
        {!thumbnail && (
          <text x={24} y={cy + 3} fontSize={9} fontWeight={700} fontFamily={MONO} fill="#0F172A">
            {tag}
          </text>
        )}
      </g>
    );
  }

  if (type === 'crystal_osc') {
    const freq = Number(properties?.freq_hz ?? 1000);
    const running = properties?.running !== false;
    return (
      <g>
        <line x1={0} y1={cy} x2={cx - 14} y2={cy} stroke={stroke} strokeWidth={sw} />
        <line x1={cx + 14} y1={cy} x2={w} y2={cy} stroke={running ? '#0284C7' : stroke} strokeWidth={sw} />
        <line x1={cx} y1={cy + 14} x2={cx} y2={h} stroke="#64748B" strokeWidth={sw} />
        {/* Crystal plates + slab */}
        <line x1={cx - 14} y1={cy - 14} x2={cx - 14} y2={cy + 14} stroke={stroke} strokeWidth={2} />
        <line x1={cx + 14} y1={cy - 14} x2={cx + 14} y2={cy + 14} stroke={stroke} strokeWidth={2} />
        <rect x={cx - 8} y={cy - 12} width={16} height={24} fill={running ? '#E0F2FE' : '#FFFFFF'} stroke={running ? '#0284C7' : stroke} strokeWidth={sw} />
        {!thumbnail && (
          <text x={cx} y={11} textAnchor="middle" fontSize={7.5} fontWeight={700} fontFamily={MONO} fill={stroke}>
            {fmtFreq(freq)}
          </text>
        )}
      </g>
    );
  }

  // ==================== 3. POWER SEMICONDUCTORS, PASSIVES & SWITCHES ====================
  if (type === 'njfet_transistor' || type === 'igbt_transistor' || type === 'pnp_transistor' || type === 'pmos_fet') {
    const on = Boolean(simState?.energized);
    const r = Math.min(w, h) * 0.34;
    return (
      <g>
        <circle cx={cx + 2} cy={cy} r={r} fill={on ? '#ECFDF5' : '#FFFFFF'} stroke={on ? '#059669' : stroke} strokeWidth={sw} />
        <line x1={0} y1={cy} x2={cx - 6} y2={cy} stroke={stroke} strokeWidth={sw} />
        <line x1={cx} y1={0} x2={cx} y2={cy - r * 0.45} stroke={stroke} strokeWidth={sw} />
        <line x1={cx} y1={cy + r * 0.45} x2={cx} y2={h} stroke={stroke} strokeWidth={sw} />
        {/* Channel/base bar */}
        <line x1={cx - 6} y1={cy - r * 0.55} x2={cx - 6} y2={cy + r * 0.55} stroke={stroke} strokeWidth={2.2} />
        {type === 'igbt_transistor' || type === 'pmos_fet' ? (
          <line x1={cx - 10} y1={cy - r * 0.45} x2={cx - 10} y2={cy + r * 0.45} stroke={stroke} strokeWidth={1.6} />
        ) : null}
        <line x1={cx - 6} y1={cy - r * 0.3} x2={cx} y2={cy - r * 0.45} stroke={stroke} strokeWidth={sw} />
        <line x1={cx - 6} y1={cy + r * 0.3} x2={cx} y2={cy + r * 0.45} stroke={stroke} strokeWidth={sw} />
        {!thumbnail && (
          <text x={w - 3} y={12} textAnchor="end" fontSize={7.5} fontWeight={700} fontFamily={MONO} fill={on ? '#059669' : stroke}>
            {type === 'njfet_transistor' ? 'JFET' : type === 'igbt_transistor' ? 'IGBT' : type === 'pnp_transistor' ? 'PNP' : 'PMOS'}
          </text>
        )}
      </g>
    );
  }

  if (type === 'scr_thyristor') {
    const on = Boolean(simState?.energized);
    return (
      <g>
        <line x1={0} y1={cy} x2={cx - 11} y2={cy} stroke={stroke} strokeWidth={sw} />
        <line x1={cx + 11} y1={cy} x2={w} y2={cy} stroke={on ? '#059669' : stroke} strokeWidth={sw} />
        <polygon points={`${cx - 11},${cy - 11} ${cx + 11},${cy} ${cx - 11},${cy + 11}`} fill={on ? '#BBF7D0' : '#FFFFFF'} stroke={on ? '#059669' : stroke} strokeWidth={sw} />
        <line x1={cx + 11} y1={cy - 12} x2={cx + 11} y2={cy + 12} stroke={stroke} strokeWidth={2.2} />
        {/* Gate lead */}
        <line x1={cx + 11} y1={cy + 6} x2={cx} y2={h} stroke={stroke} strokeWidth={sw} />
        {!thumbnail && (
          <text x={cx} y={11} textAnchor="middle" fontSize={7.5} fontWeight={700} fontFamily={MONO} fill={on ? '#059669' : stroke}>
            SCR {on ? 'ON' : ''}
          </text>
        )}
      </g>
    );
  }

  if (type === 'triac_switch') {
    const on = Boolean(simState?.energized);
    return (
      <g>
        <line x1={cx} y1={0} x2={cx} y2={cy - 12} stroke={stroke} strokeWidth={sw} />
        <line x1={cx} y1={cy + 12} x2={cx} y2={h} stroke={on ? '#059669' : stroke} strokeWidth={sw} />
        <line x1={0} y1={cy} x2={cx - 12} y2={cy + 8} stroke={stroke} strokeWidth={sw} />
        <line x1={cx - 14} y1={cy - 12} x2={cx + 14} y2={cy - 12} stroke={stroke} strokeWidth={2} />
        <line x1={cx - 14} y1={cy + 12} x2={cx + 14} y2={cy + 12} stroke={stroke} strokeWidth={2} />
        <polygon points={`${cx - 11},${cy - 12} ${cx - 1},${cy - 12} ${cx - 6},${cy + 12}`} fill={on ? '#BBF7D0' : '#FFFFFF'} stroke={on ? '#059669' : stroke} strokeWidth={1.4} />
        <polygon points={`${cx + 1},${cy + 12} ${cx + 11},${cy + 12} ${cx + 6},${cy - 12}`} fill={on ? '#BBF7D0' : '#FFFFFF'} stroke={on ? '#059669' : stroke} strokeWidth={1.4} />
      </g>
    );
  }

  if (type === 'varactor_diode') {
    return (
      <g>
        <line x1={0} y1={cy} x2={cx - 12} y2={cy} stroke={stroke} strokeWidth={sw} />
        <line x1={cx + 14} y1={cy} x2={w} y2={cy} stroke={stroke} strokeWidth={sw} />
        <polygon points={`${cx - 12},${cy - 10} ${cx + 6},${cy} ${cx - 12},${cy + 10}`} fill="#FFFFFF" stroke={stroke} strokeWidth={sw} />
        {/* Dual capacitor plates */}
        <line x1={cx + 8} y1={cy - 11} x2={cx + 8} y2={cy + 11} stroke={stroke} strokeWidth={2} />
        <line x1={cx + 14} y1={cy - 11} x2={cx + 14} y2={cy + 11} stroke={stroke} strokeWidth={2} />
      </g>
    );
  }

  if (type === 'cap_electrolytic') {
    const vc = simState?.capVoltage ?? simState?.voltage ?? 0;
    const uf = Number(properties?.capacitance_uf ?? 470);
    return (
      <g>
        <line x1={cx} y1={0} x2={cx} y2={cy - 5} stroke={stroke} strokeWidth={sw} />
        <line x1={cx} y1={cy + 7} x2={cx} y2={h} stroke={stroke} strokeWidth={sw} />
        {/* Straight + plate and curved - plate */}
        <line x1={cx - 16} y1={cy - 5} x2={cx + 16} y2={cy - 5} stroke={stroke} strokeWidth={2.4} />
        <path d={`M ${cx - 16} ${cy + 10} Q ${cx} ${cy + 2} ${cx + 16} ${cy + 10}`} fill="none" stroke={stroke} strokeWidth={2.2} />
        <text x={cx + 10} y={cy - 9} fontSize={10} fontWeight={700} fontFamily={MONO} fill="#DC2626">+</text>
        {!thumbnail && (
          <text x={cx} y={h - 4} textAnchor="middle" fontSize={7.5} fontFamily={MONO} fill="#0284C7">
            {uf}µF {Math.abs(vc) > 0.05 ? fmtVoltage(vc) : ''}
          </text>
        )}
      </g>
    );
  }

  if (type === 'cap_variable') {
    const pct = Math.round(Number(properties?.position_pct ?? 50));
    return (
      <g>
        <line x1={0} y1={cy} x2={cx - 5} y2={cy} stroke={stroke} strokeWidth={sw} />
        <line x1={cx + 5} y1={cy} x2={w} y2={cy} stroke={stroke} strokeWidth={sw} />
        <line x1={cx - 5} y1={cy - 14} x2={cx - 5} y2={cy + 14} stroke={stroke} strokeWidth={2.2} />
        <line x1={cx + 5} y1={cy - 14} x2={cx + 5} y2={cy + 14} stroke={stroke} strokeWidth={2.2} />
        {/* Variable trimmer arrow */}
        <line x1={cx - 15} y1={cy + 14} x2={cx + 15} y2={cy - 14} stroke="#0284C7" strokeWidth={1.6} />
        <polygon points={`${cx + 16},${cy - 15} ${cx + 10},${cy - 13} ${cx + 13},${cy - 9}`} fill="#0284C7" />
        {!thumbnail && (
          <text x={cx} y={h - 3} textAnchor="middle" fontSize={7.5} fontFamily={MONO} fill={stroke}>
            {pct}%
          </text>
        )}
      </g>
    );
  }

  if (type === 'transformer_ct') {
    const ratio = Number(properties?.turns_ratio ?? 0.1);
    return (
      <g>
        {/* Primary */}
        <line x1={0} y1={h * 0.25} x2={22} y2={h * 0.25} stroke={stroke} strokeWidth={sw} />
        <line x1={0} y1={h * 0.75} x2={22} y2={h * 0.75} stroke={stroke} strokeWidth={sw} />
        <path d={`M 22 ${h * 0.25} Q 34 ${h * 0.31} 22 ${h * 0.375} Q 34 ${h * 0.44} 22 ${h * 0.5} Q 34 ${h * 0.56} 22 ${h * 0.625} Q 34 ${h * 0.69} 22 ${h * 0.75}`} fill="none" stroke={stroke} strokeWidth={sw} />
        {/* Iron Core */}
        <line x1={cx - 3} y1={h * 0.18} x2={cx - 3} y2={h * 0.82} stroke={stroke} strokeWidth={1.8} />
        <line x1={cx + 3} y1={h * 0.18} x2={cx + 3} y2={h * 0.82} stroke={stroke} strokeWidth={1.8} />
        {/* Secondary + Center Tap */}
        <line x1={w - 22} y1={h * 0.2} x2={w} y2={h * 0.2} stroke={stroke} strokeWidth={sw} />
        <line x1={w - 22} y1={h * 0.5} x2={w} y2={h * 0.5} stroke="#0284C7" strokeWidth={sw} />
        <line x1={w - 22} y1={h * 0.8} x2={w} y2={h * 0.8} stroke={stroke} strokeWidth={sw} />
        <path d={`M ${w - 22} ${h * 0.2} Q ${w - 34} ${h * 0.275} ${w - 22} ${h * 0.35} Q ${w - 34} ${h * 0.425} ${w - 22} ${h * 0.5} Q ${w - 34} ${h * 0.575} ${w - 22} ${h * 0.65} Q ${w - 34} ${h * 0.725} ${w - 22} ${h * 0.8}`} fill="none" stroke={stroke} strokeWidth={sw} />
        {!thumbnail && (
          <text x={cx} y={11} textAnchor="middle" fontSize={7.5} fontFamily={MONO} fill={stroke}>
            CT 1:{ratio}
          </text>
        )}
      </g>
    );
  }

  if (type === 'dpdt_switch' || type === 'spdt_switch') {
    const act = Boolean(properties?.actuated ?? simState?.actuated);
    const isDpdt = type === 'dpdt_switch';
    const actColor = act ? '#D97706' : stroke;
    return (
      <g>
        <rect x={8} y={4} width={w - 16} height={h - 8} rx={4} fill={act ? '#FFFBEB' : '#FFFFFF'} stroke={actColor} strokeWidth={1.2} />
        {isDpdt ? (
          <>
            {/* Pole 1 */}
            <line x1={0} y1={h * 0.3} x2={22} y2={h * 0.3} stroke={stroke} strokeWidth={sw} />
            <line x1={w - 22} y1={h * 0.15} x2={w} y2={h * 0.15} stroke={stroke} strokeWidth={sw} />
            <line x1={w - 22} y1={h * 0.38} x2={w} y2={h * 0.38} stroke={stroke} strokeWidth={sw} />
            <line x1={22} y1={h * 0.3} x2={w - 22} y2={act ? h * 0.15 : h * 0.38} stroke={actColor} strokeWidth={2.2} />
            {/* Pole 2 */}
            <line x1={0} y1={h * 0.7} x2={22} y2={h * 0.7} stroke={stroke} strokeWidth={sw} />
            <line x1={w - 22} y1={h * 0.62} x2={w} y2={h * 0.62} stroke={stroke} strokeWidth={sw} />
            <line x1={w - 22} y1={h * 0.85} x2={w} y2={h * 0.85} stroke={stroke} strokeWidth={sw} />
            <line x1={22} y1={h * 0.7} x2={w - 22} y2={act ? h * 0.62 : h * 0.85} stroke={actColor} strokeWidth={2.2} />
            {/* Ganged dashed link */}
            <line x1={cx} y1={h * 0.25} x2={cx} y2={h * 0.74} stroke="#94A3B8" strokeWidth={1.2} strokeDasharray="3 2" />
          </>
        ) : (
          <>
            <line x1={0} y1={cy} x2={22} y2={cy} stroke={stroke} strokeWidth={sw} />
            <line x1={w - 22} y1={h * 0.25} x2={w} y2={h * 0.25} stroke={stroke} strokeWidth={sw} />
            <line x1={w - 22} y1={h * 0.75} x2={w} y2={h * 0.75} stroke={stroke} strokeWidth={sw} />
            <line x1={22} y1={cy} x2={w - 22} y2={act ? h * 0.25 : h * 0.75} stroke={actColor} strokeWidth={2.2} />
          </>
        )}
      </g>
    );
  }

  // ==================== 4. 3-INPUT & SCHMITT LOGIC GATES ====================
  if (type === 'and3_gate' || type === 'or3_gate' || type === 'xnor_gate' || type === 'schmitt_trigger') {
    const out = Boolean(simState?.logicOut);
    const label = type === 'and3_gate' ? '&' : type === 'or3_gate' ? '≥1' : type === 'xnor_gate' ? '=1' : '';
    const bx = w * 0.18;
    const bw = w * 0.64;
    const by = h * 0.14;
    const bh = h * 0.72;
    const inputOffsets =
      type === 'and3_gate' || type === 'or3_gate'
        ? [0.22, 0.5, 0.78]
        : type === 'xnor_gate'
          ? [0.3, 0.7]
          : [0.5];
    return (
      <g>
        {inputOffsets.map((f) => (
          <line key={f} x1={0} y1={h * f} x2={bx} y2={h * f} stroke={stroke} strokeWidth={sw} />
        ))}
        <line x1={bx + bw} y1={cy} x2={w} y2={cy} stroke={out ? '#059669' : stroke} strokeWidth={sw} />
        <rect
          x={bx}
          y={by}
          width={bw}
          height={bh}
          rx={3}
          fill={out ? '#DCFCE7' : '#FFFFFF'}
          stroke={out ? '#059669' : stroke}
          strokeWidth={sw}
        />
        {type === 'xnor_gate' && (
          <circle cx={bx + bw + 3.5} cy={cy} r={3.5} fill="#FFFFFF" stroke={out ? '#059669' : stroke} strokeWidth={1.5} />
        )}
        {type === 'schmitt_trigger' ? (
          <path
            d={`M ${cx - 10} ${cy + 5} L ${cx + 2} ${cy + 5} L ${cx + 5} ${cy - 5} L ${cx + 10} ${cy - 5} M ${cx - 5} ${cy + 5} L ${cx - 2} ${cy - 5} L ${cx + 5} ${cy - 5}`}
            fill="none"
            stroke={out ? '#059669' : stroke}
            strokeWidth={1.5}
          />
        ) : (
          <text x={cx} y={cy + 4} textAnchor="middle" fontSize={11} fontWeight={700} fontFamily={MONO} fill={stroke}>
            {label}
          </text>
        )}
      </g>
    );
  }

  return null;
}
