import React from 'react';
import { ComponentSimState } from '../types/circuit';

export interface DigitalIcRenderParams {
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
const HIGH_COL = '#059669';
const ACT_COL = '#0284C7';
const WARN_COL = '#D97706';

/**
 * High-fidelity IEEE Std 91a / IEC 60617 Digital IC, Mixed-Signal & Mechatronics symbols.
 * Eliminates every generic DIP box or placeholder fallback across the 253-component catalog.
 */
export function renderDigitalIcSymbol({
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
}: DigitalIcRenderParams): React.ReactElement | null {
  const bx = 18;
  const bw = w - 36;
  const by = 8;
  const bh = h - 16;

  // ==================== 1. IEEE SEQUENTIAL FLIP-FLOPS & COUNTERS ====================
  if (type === 'd_flipflop') {
    const q = Boolean(simState?.logicOut);
    return (
      <g>
        <line x1={0} y1={h * 0.3} x2={bx} y2={h * 0.3} stroke={stroke} strokeWidth={sw} />
        <line x1={0} y1={h * 0.7} x2={bx} y2={h * 0.7} stroke={stroke} strokeWidth={sw} />
        <line x1={bx + bw} y1={h * 0.3} x2={w} y2={h * 0.3} stroke={q ? HIGH_COL : stroke} strokeWidth={sw} />
        <line x1={bx + bw + 7} y1={h * 0.7} x2={w} y2={h * 0.7} stroke={!q ? HIGH_COL : stroke} strokeWidth={sw} />
        <rect x={bx} y={by} width={bw} height={bh} rx={2} fill={q ? '#ECFDF5' : '#FFFFFF'} stroke={q ? HIGH_COL : stroke} strokeWidth={sw} />
        {/* Dynamic Clock Wedge */}
        <polyline points={`${bx},${h * 0.7 - 5} ${bx + 7},${h * 0.7} ${bx},${h * 0.7 + 5}`} fill="none" stroke={stroke} strokeWidth={1.4} />
        {/* Inverted Qn bubble */}
        <circle cx={bx + bw + 3.5} cy={h * 0.7} r={3.5} fill="#FFFFFF" stroke={!q ? HIGH_COL : stroke} strokeWidth={1.4} />
        <text x={bx + 6} y={h * 0.3 + 3.5} fontSize={9} fontWeight={700} fontFamily={MONO} fill={stroke}>D</text>
        <text x={bx + bw - 6} y={h * 0.3 + 3.5} textAnchor="end" fontSize={9} fontWeight={700} fontFamily={MONO} fill={q ? HIGH_COL : stroke}>Q</text>
        <text x={bx + bw - 6} y={h * 0.7 + 3.5} textAnchor="end" fontSize={9} fontWeight={700} fontFamily={MONO} fill={stroke}>Q̄</text>
        {!thumbnail && (
          <text x={cx} y={cy + 3} textAnchor="middle" fontSize={7.5} fontWeight={700} fontFamily={MONO} fill="#64748B">DFF</text>
        )}
      </g>
    );
  }

  if (type === 'jk_flipflop') {
    const q = Boolean(simState?.logicOut);
    return (
      <g>
        {[0.22, 0.5, 0.78].map((f) => (
          <line key={f} x1={0} y1={h * f} x2={bx} y2={h * f} stroke={stroke} strokeWidth={sw} />
        ))}
        <line x1={bx + bw} y1={h * 0.3} x2={w} y2={h * 0.3} stroke={q ? HIGH_COL : stroke} strokeWidth={sw} />
        <line x1={bx + bw + 7} y1={h * 0.7} x2={w} y2={h * 0.7} stroke={!q ? HIGH_COL : stroke} strokeWidth={sw} />
        <rect x={bx} y={by} width={bw} height={bh} rx={2} fill={q ? '#ECFDF5' : '#FFFFFF'} stroke={q ? HIGH_COL : stroke} strokeWidth={sw} />
        <polyline points={`${bx},${cy - 5} ${bx + 7},${cy} ${bx},${cy + 5}`} fill="none" stroke={stroke} strokeWidth={1.4} />
        <circle cx={bx + bw + 3.5} cy={h * 0.7} r={3.5} fill="#FFFFFF" stroke={!q ? HIGH_COL : stroke} strokeWidth={1.4} />
        <text x={bx + 6} y={h * 0.22 + 3.5} fontSize={9} fontWeight={700} fontFamily={MONO} fill={stroke}>J</text>
        <text x={bx + 6} y={h * 0.78 + 3.5} fontSize={9} fontWeight={700} fontFamily={MONO} fill={stroke}>K</text>
        <text x={bx + bw - 6} y={h * 0.3 + 3.5} textAnchor="end" fontSize={9} fontWeight={700} fontFamily={MONO} fill={q ? HIGH_COL : stroke}>Q</text>
        <text x={bx + bw - 6} y={h * 0.7 + 3.5} textAnchor="end" fontSize={9} fontWeight={700} fontFamily={MONO} fill={stroke}>Q̄</text>
        {!thumbnail && (
          <text x={cx} y={cy + 3} textAnchor="middle" fontSize={7.5} fontWeight={700} fontFamily={MONO} fill="#64748B">JK</text>
        )}
      </g>
    );
  }

  if (type === 'mux_4_1') {
    const out = Boolean(simState?.logicOut);
    return (
      <g>
        {[0.16, 0.39, 0.61, 0.84].map((f) => (
          <line key={f} x1={0} y1={h * f} x2={bx} y2={h * f} stroke={stroke} strokeWidth={sw} />
        ))}
        <line x1={w * 0.35} y1={h} x2={w * 0.35} y2={h - 14} stroke={stroke} strokeWidth={sw} />
        <line x1={w * 0.65} y1={h} x2={w * 0.65} y2={h - 19} stroke={stroke} strokeWidth={sw} />
        <line x1={w - bx} y1={cy} x2={w} y2={cy} stroke={out ? HIGH_COL : stroke} strokeWidth={sw} />
        {/* Classic IEEE Trapezoid Multiplexer */}
        <polygon
          points={`${bx},6 ${w - bx},22 ${w - bx},${h - 22} ${bx},${h - 10}`}
          fill={out ? '#ECFDF5' : '#FFFFFF'}
          stroke={out ? HIGH_COL : stroke}
          strokeWidth={sw}
        />
        <text x={cx} y={cy - 2} textAnchor="middle" fontSize={9} fontWeight={700} fontFamily={MONO} fill={stroke}>MUX</text>
        <text x={cx} y={cy + 9} textAnchor="middle" fontSize={8} fontWeight={700} fontFamily={MONO} fill={ACT_COL}>4:1</text>
      </g>
    );
  }

  if (type === 'demux_1_4') {
    const active = Boolean(simState?.logicOut);
    const sel = Math.round(simState?.count ?? 0) & 3;
    return (
      <g>
        <line x1={0} y1={cy} x2={bx} y2={cy} stroke={active ? HIGH_COL : stroke} strokeWidth={sw} />
        <line x1={w * 0.33} y1={h} x2={w * 0.33} y2={h - 18} stroke={stroke} strokeWidth={sw} />
        <line x1={w * 0.67} y1={h} x2={w * 0.67} y2={h - 14} stroke={stroke} strokeWidth={sw} />
        {[0.2, 0.4, 0.6, 0.8].map((f, idx) => (
          <line key={f} x1={w - bx} y1={h * f} x2={w} y2={h * f} stroke={active && sel === idx ? HIGH_COL : stroke} strokeWidth={sw} />
        ))}
        {/* Reverse Trapezoid Demultiplexer */}
        <polygon
          points={`${bx},22 ${w - bx},6 ${w - bx},${h - 10} ${bx},${h - 22}`}
          fill={active ? '#ECFDF5' : '#FFFFFF'}
          stroke={active ? HIGH_COL : stroke}
          strokeWidth={sw}
        />
        <text x={cx} y={cy - 2} textAnchor="middle" fontSize={8.5} fontWeight={700} fontFamily={MONO} fill={stroke}>DEMUX</text>
        <text x={cx} y={cy + 9} textAnchor="middle" fontSize={8} fontWeight={700} fontFamily={MONO} fill={ACT_COL}>Y{sel}</text>
      </g>
    );
  }

  if (type === 'counter_4bit') {
    const cnt = Math.round(simState?.count ?? 0) & 15;
    return (
      <g>
        <line x1={0} y1={h * 0.3} x2={bx} y2={h * 0.3} stroke={stroke} strokeWidth={sw} />
        <line x1={0} y1={h * 0.7} x2={bx} y2={h * 0.7} stroke={stroke} strokeWidth={sw} />
        {[0.16, 0.39, 0.61, 0.84].map((f, idx) => (
          <line key={f} x1={bx + bw} y1={h * f} x2={w} y2={h * f} stroke={(cnt & (1 << idx)) !== 0 ? HIGH_COL : stroke} strokeWidth={sw} />
        ))}
        <rect x={bx} y={by} width={bw} height={bh} rx={2} fill="#FFFFFF" stroke={cnt > 0 ? HIGH_COL : stroke} strokeWidth={sw} />
        <polyline points={`${bx},${h * 0.3 - 4} ${bx + 7},${h * 0.3} ${bx},${h * 0.3 + 4}`} fill="none" stroke={stroke} strokeWidth={1.3} />
        <text x={cx} y={cy - 4} textAnchor="middle" fontSize={9} fontWeight={700} fontFamily={MONO} fill={stroke}>CTR4</text>
        <text x={cx} y={cy + 10} textAnchor="middle" fontSize={9.5} fontWeight={800} fontFamily={MONO} fill={ACT_COL}>
          {cnt.toString(2).padStart(4, '0')}
        </text>
      </g>
    );
  }

  if (type === 'adc_8bit') {
    const code = Math.max(0, Math.min(15, Math.round(simState?.count ?? 0)));
    return (
      <g>
        {[0.25, 0.55, 0.82].map((f) => (
          <line key={f} x1={0} y1={h * f} x2={bx} y2={h * f} stroke={stroke} strokeWidth={sw} />
        ))}
        {[0.2, 0.4, 0.6, 0.8].map((f, idx) => (
          <line key={f} x1={bx + bw} y1={h * f} x2={w} y2={h * f} stroke={(code & (1 << idx)) !== 0 ? HIGH_COL : stroke} strokeWidth={sw} />
        ))}
        {/* Beveled Mixed-Signal ADC Block */}
        <polygon
          points={`${bx + 10},${by} ${bx + bw},${by} ${bx + bw},${by + bh} ${bx + 10},${by + bh} ${bx},${cy}`}
          fill="#FFFFFF"
          stroke={code > 0 ? ACT_COL : stroke}
          strokeWidth={sw}
        />
        {/* Analog wave -> staircase icon */}
        <polyline points={`${cx - 10},${cy - 8} ${cx - 4},${cy - 8} ${cx - 4},${cy - 12} ${cx + 2},${cy - 12} ${cx + 2},${cy - 16} ${cx + 8},${cy - 16}`} fill="none" stroke={ACT_COL} strokeWidth={1.3} />
        <text x={cx + 3} y={cy + 3} textAnchor="middle" fontSize={9} fontWeight={700} fontFamily={MONO} fill={stroke}>ADC</text>
        {!thumbnail && (
          <text x={cx + 3} y={cy + 15} textAnchor="middle" fontSize={8} fontWeight={700} fontFamily={MONO} fill={HIGH_COL}>
            0x{code.toString(16).toUpperCase()}
          </text>
        )}
      </g>
    );
  }

  if (type === 'dac_4bit') {
    const vOut = simState?.voltage ?? 0;
    return (
      <g>
        {[0.2, 0.4, 0.6, 0.8].map((f) => (
          <line key={f} x1={0} y1={h * f} x2={bx} y2={h * f} stroke={stroke} strokeWidth={sw} />
        ))}
        <line x1={w * 0.3} y1={h} x2={w * 0.3} y2={by + bh - 8} stroke={stroke} strokeWidth={sw} />
        <line x1={w * 0.7} y1={h} x2={w * 0.7} y2={by + bh - 8} stroke={stroke} strokeWidth={sw} />
        <line x1={bx + bw} y1={cy} x2={w} y2={cy} stroke={vOut > 0.1 ? HIGH_COL : stroke} strokeWidth={sw} />
        <polygon
          points={`${bx},${by} ${bx + bw - 10},${by} ${bx + bw},${cy} ${bx + bw - 10},${by + bh - 8} ${bx},${by + bh - 8}`}
          fill="#FFFFFF"
          stroke={vOut > 0.1 ? ACT_COL : stroke}
          strokeWidth={sw}
        />
        <text x={cx - 3} y={cy - 2} textAnchor="middle" fontSize={9} fontWeight={700} fontFamily={MONO} fill={stroke}>DAC</text>
        {!thumbnail && (
          <text x={cx - 3} y={cy + 10} textAnchor="middle" fontSize={8} fontWeight={700} fontFamily={MONO} fill={HIGH_COL}>
            {vOut.toFixed(2)}V
          </text>
        )}
      </g>
    );
  }

  if (type === 'bcd_7seg_decoder') {
    const val = Math.round(simState?.count ?? 0);
    return (
      <g>
        {[0.2, 0.4, 0.6, 0.8].map((f) => (
          <line key={f} x1={0} y1={h * f} x2={bx} y2={h * f} stroke={stroke} strokeWidth={sw} />
        ))}
        {[0.2, 0.4, 0.6, 0.8].map((f) => (
          <line key={`r${f}`} x1={bx + bw} y1={h * f} x2={w} y2={h * f} stroke={stroke} strokeWidth={sw} />
        ))}
        <line x1={cx} y1={h} x2={cx} y2={by + bh} stroke={stroke} strokeWidth={sw} />
        <rect x={bx} y={by} width={bw} height={bh} rx={2} fill="#FFFFFF" stroke={stroke} strokeWidth={sw} />
        <text x={cx} y={cy - 4} textAnchor="middle" fontSize={8} fontWeight={700} fontFamily={MONO} fill={stroke}>BCD→7</text>
        <rect x={cx - 11} y={cy + 1} width={22} height={18} rx={2} fill="#0F172A" />
        <text x={cx} y={cy + 14} textAnchor="middle" fontSize={11} fontWeight={800} fontFamily={MONO} fill="#F87171">{val}</text>
      </g>
    );
  }

  if (type === 'adder_4bit') {
    const sum = Math.round(simState?.count ?? 0);
    return (
      <g>
        {[0.18, 0.36, 0.56, 0.74].map((f) => (
          <line key={f} x1={0} y1={h * f} x2={bx} y2={h * f} stroke={stroke} strokeWidth={sw} />
        ))}
        {[0.25, 0.5, 0.78].map((f) => (
          <line key={`r${f}`} x1={bx + bw} y1={h * f} x2={w} y2={h * f} stroke={sum > 0 ? HIGH_COL : stroke} strokeWidth={sw} />
        ))}
        <line x1={cx} y1={h} x2={cx} y2={by + bh} stroke={stroke} strokeWidth={sw} />
        <rect x={bx} y={by} width={bw} height={bh} rx={2} fill="#FFFFFF" stroke={sum > 0 ? ACT_COL : stroke} strokeWidth={sw} />
        <text x={cx} y={cy + 1} textAnchor="middle" fontSize={16} fontWeight={800} fill={stroke}>Σ</text>
        {!thumbnail && (
          <text x={cx} y={by + bh - 6} textAnchor="middle" fontSize={8} fontWeight={700} fontFamily={MONO} fill={ACT_COL}>
            SUM={sum}
          </text>
        )}
      </g>
    );
  }

  if (type === 'shift_reg_4bit') {
    const reg = Math.max(0, Math.min(15, Math.round(simState?.count ?? 0)));
    return (
      <g>
        {[0.25, 0.55, 0.82].map((f) => (
          <line key={f} x1={0} y1={h * f} x2={bx} y2={h * f} stroke={stroke} strokeWidth={sw} />
        ))}
        {[0.2, 0.4, 0.6, 0.8].map((f, idx) => (
          <line key={`r${f}`} x1={bx + bw} y1={h * f} x2={w} y2={h * f} stroke={(reg & (1 << idx)) !== 0 ? HIGH_COL : stroke} strokeWidth={sw} />
        ))}
        <rect x={bx} y={by} width={bw} height={bh} rx={2} fill="#FFFFFF" stroke={reg > 0 ? HIGH_COL : stroke} strokeWidth={sw} />
        <polyline points={`${bx},${h * 0.55 - 4} ${bx + 7},${h * 0.55} ${bx},${h * 0.55 + 4}`} fill="none" stroke={stroke} strokeWidth={1.3} />
        <text x={cx} y={by + 16} textAnchor="middle" fontSize={8.5} fontWeight={700} fontFamily={MONO} fill={stroke}>SRG4</text>
        {[0, 1, 2, 3].map((bit) => {
          const on = (reg & (1 << (3 - bit))) !== 0;
          return (
            <g key={bit}>
              <rect x={cx - 24 + bit * 12} y={cy - 2} width={11} height={15} fill={on ? '#DCFCE7' : '#F8FAFC'} stroke={stroke} strokeWidth={1} />
              <text x={cx - 18.5 + bit * 12} y={cy + 9} textAnchor="middle" fontSize={8} fontWeight={700} fontFamily={MONO} fill={on ? HIGH_COL : '#64748B'}>
                {on ? '1' : '0'}
              </text>
            </g>
          );
        })}
      </g>
    );
  }

  // ==================== 2. POWER ICs, TIMERS, SWITCHES, DISPLAYS, MOTORS ====================
  if (type === 'ne555_timer') {
    const out = Boolean(simState?.logicOut);
    return (
      <g>
        <line x1={w * 0.3} y1={0} x2={w * 0.3} y2={by + 4} stroke="#DC2626" strokeWidth={sw} />
        <line x1={w * 0.7} y1={0} x2={w * 0.7} y2={by + 4} stroke={stroke} strokeWidth={sw} />
        <line x1={0} y1={cy} x2={bx} y2={cy} stroke={stroke} strokeWidth={sw} />
        <line x1={cx} y1={h} x2={cx} y2={by + bh - 4} stroke="#2563EB" strokeWidth={sw} />
        <line x1={bx + bw} y1={cy} x2={w} y2={cy} stroke={out ? HIGH_COL : stroke} strokeWidth={sw} />
        <rect x={bx} y={by + 4} width={bw} height={bh - 8} rx={3} fill="#FFFFFF" stroke={out ? HIGH_COL : stroke} strokeWidth={sw} />
        <text x={cx} y={cy - 2} textAnchor="middle" fontSize={10.5} fontWeight={800} fontFamily={MONO} fill={stroke}>555</text>
        {/* Square wave pulse icon */}
        <polyline points={`${cx - 14},${cy + 12} ${cx - 8},${cy + 12} ${cx - 8},${cy + 5} ${cx},${cy + 5} ${cx},${cy + 12} ${cx + 8},${cy + 12} ${cx + 8},${cy + 5} ${cx + 14},${cy + 5}`} fill="none" stroke={out ? HIGH_COL : ACT_COL} strokeWidth={1.3} />
      </g>
    );
  }

  if (type === 'reg_7805' || type === 'reg_ams1117_3v3' || type === 'reg_7812') {
    const regName = type === 'reg_7805' ? '7805' : type === 'reg_ams1117_3v3' ? '1117' : '7812';
    const vText = type === 'reg_7805' ? '5.0V' : type === 'reg_ams1117_3v3' ? '3.3V' : '12V';
    const on = Boolean(simState?.energized);
    return (
      <g>
        <line x1={0} y1={cy} x2={bx} y2={cy} stroke="#DC2626" strokeWidth={sw} />
        <line x1={cx} y1={h} x2={cx} y2={h - 12} stroke="#2563EB" strokeWidth={sw} />
        <line x1={w - bx} y1={cy} x2={w} y2={cy} stroke={on ? HIGH_COL : stroke} strokeWidth={sw} />
        {/* TO-220 heatsink tab */}
        <rect x={bx + 6} y={4} width={w - 2 * bx - 12} height={8} rx={1} fill="#CBD5E1" stroke={stroke} strokeWidth={1.2} />
        <circle cx={cx} cy={8} r={2} fill="#FFFFFF" stroke={stroke} strokeWidth={0.9} />
        {/* Body */}
        <rect x={bx} y={12} width={w - 2 * bx} height={h - 24} rx={2} fill={on ? '#ECFDF5' : '#FFFFFF'} stroke={on ? HIGH_COL : stroke} strokeWidth={sw} />
        <text x={cx} y={cy} textAnchor="middle" fontSize={9.5} fontWeight={800} fontFamily={MONO} fill={stroke}>{regName}</text>
        <text x={cx} y={cy + 11} textAnchor="middle" fontSize={8} fontWeight={700} fontFamily={MONO} fill={ACT_COL}>{vText}</text>
      </g>
    );
  }

  if (type === 'dip_switch_4') {
    return (
      <g>
        {[0.16, 0.39, 0.61, 0.84].map((f, idx) => {
          const on = Boolean(properties?.[`sw${idx + 1}`]);
          const ry = h * f;
          return (
            <g key={idx}>
              <line x1={0} y1={ry} x2={bx} y2={ry} stroke={stroke} strokeWidth={sw} />
              <line x1={w - bx} y1={ry} x2={w} y2={ry} stroke={on ? HIGH_COL : stroke} strokeWidth={sw} />
            </g>
          );
        })}
        <rect x={bx} y={5} width={w - 2 * bx} height={h - 10} rx={3} fill="#DC2626" stroke={stroke} strokeWidth={sw} />
        {[0.16, 0.39, 0.61, 0.84].map((f, idx) => {
          const on = Boolean(properties?.[`sw${idx + 1}`]);
          const ry = h * f;
          return (
            <g key={`sl${idx}`}>
              <rect x={bx + 8} y={ry - 4.5} width={w - 2 * bx - 16} height={9} rx={1.5} fill="#7F1D1D" />
              <rect x={on ? w - bx - 22 : bx + 10} y={ry - 3.5} width={12} height={7} rx={1} fill="#FFFFFF" stroke="#1E293B" strokeWidth={0.9} />
            </g>
          );
        })}
      </g>
    );
  }

  if (type === 'thermistor_ntc') {
    const tempC = Number(properties?.temp_c ?? 25);
    return (
      <g>
        <line x1={0} y1={cy} x2={18} y2={cy} stroke={stroke} strokeWidth={sw} />
        <line x1={w - 18} y1={cy} x2={w} y2={cy} stroke={stroke} strokeWidth={sw} />
        <rect x={18} y={cy - 9} width={w - 36} height={18} fill="#FFFFFF" stroke={stroke} strokeWidth={sw} />
        {/* IEC diagonal thermistor line with horizontal knee */}
        <polyline points={`24,${cy + 14} 31,${cy + 14} ${w - 24},${cy - 14}`} fill="none" stroke={WARN_COL} strokeWidth={1.6} />
        <text x={cx} y={cy + 3} textAnchor="middle" fontSize={7.5} fontWeight={700} fontFamily={MONO} fill={stroke}>
          -t° {tempC}°C
        </text>
      </g>
    );
  }

  if (type === 'photoresistor_ldr') {
    const lux = Number(properties?.light_lux ?? 300);
    return (
      <g>
        <line x1={0} y1={cy} x2={18} y2={cy} stroke={stroke} strokeWidth={sw} />
        <line x1={w - 18} y1={cy} x2={w} y2={cy} stroke={stroke} strokeWidth={sw} />
        <circle cx={cx} cy={cy} r={16} fill="#FEF9C3" stroke={stroke} strokeWidth={1.3} />
        <rect x={20} y={cy - 7} width={w - 40} height={14} fill="#FFFFFF" stroke={stroke} strokeWidth={sw} />
        {/* Incoming photon arrows */}
        <line x1={cx - 16} y1={4} x2={cx - 7} y2={13} stroke={WARN_COL} strokeWidth={1.4} />
        <polygon points={`${cx - 6},14 ${cx - 11},13 ${cx - 8},9`} fill={WARN_COL} />
        <line x1={cx - 6} y1={4} x2={cx + 3} y2={13} stroke={WARN_COL} strokeWidth={1.4} />
        <polygon points={`${cx + 4},14 ${cx - 1},13 ${cx + 2},9`} fill={WARN_COL} />
        <text x={cx} y={cy + 2.5} textAnchor="middle" fontSize={7} fontWeight={700} fontFamily={MONO} fill={stroke}>
          {lux}lx
        </text>
      </g>
    );
  }

  if (type === 'speaker_8ohm') {
    const active = Boolean(simState?.energized);
    return (
      <g>
        <line x1={0} y1={h * 0.3} x2={22} y2={h * 0.3} stroke="#DC2626" strokeWidth={sw} />
        <line x1={0} y1={h * 0.7} x2={22} y2={h * 0.7} stroke="#2563EB" strokeWidth={sw} />
        {/* IEC Loudspeaker Magnet & Cone */}
        <rect x={22} y={cy - 14} width={16} height={28} rx={1.5} fill="#CBD5E1" stroke={stroke} strokeWidth={sw} />
        <polygon points={`38,${cy - 14} 58,${cy - 26} 58,${cy + 26} 38,${cy + 14}`} fill={active ? '#DBEAFE' : '#FFFFFF'} stroke={active ? ACT_COL : stroke} strokeWidth={sw} />
        {/* Acoustic wave arcs */}
        <path d={`M 63 ${cy - 10} A 12 12 0 0 1 63 ${cy + 10}`} fill="none" stroke={active ? ACT_COL : '#94A3B8'} strokeWidth={1.6} />
        <path d={`M 69 ${cy - 16} A 18 18 0 0 1 69 ${cy + 16}`} fill="none" stroke={active ? ACT_COL : '#94A3B8'} strokeWidth={1.4} />
      </g>
    );
  }

  if (type === 'rgb_led') {
    const pv = simState?.portVoltages ?? {};
    const rOn = (pv.R ?? 0) >= 1.6;
    const gOn = (pv.G ?? 0) >= 1.6;
    const bOn = (pv.B ?? 0) >= 1.6;
    const r = rOn ? 239 : 226;
    const g = gOn ? 200 : 232;
    const b = bOn ? 246 : 240;
    const ledFill = rOn || gOn || bOn ? `rgb(${rOn ? 239 : 40}, ${gOn ? 210 : 40}, ${bOn ? 245 : 40})` : '#F8FAFC';
    return (
      <g>
        {[0.22, 0.5, 0.78].map((f, idx) => (
          <line key={f} x1={0} y1={h * f} x2={24} y2={h * f} stroke={['#EF4444', '#10B981', '#3B82F6'][idx]} strokeWidth={sw} />
        ))}
        <line x1={cx} y1={h} x2={cx} y2={cy + 20} stroke={stroke} strokeWidth={sw} />
        <circle cx={cx + 6} cy={cy - 2} r={20} fill={ledFill} stroke={stroke} strokeWidth={sw} />
        <circle cx={cx + 6} cy={cy - 2} r={12} fill="none" stroke={stroke} strokeWidth={1.1} strokeDasharray="3 2" />
        {/* R/G/B chips inside dome */}
        <circle cx={cx + 1} cy={cy - 7} r={3} fill={rOn ? '#EF4444' : '#FCA5A5'} />
        <circle cx={cx + 11} cy={cy - 2} r={3} fill={gOn ? '#10B981' : '#86EFAC'} />
        <circle cx={cx + 1} cy={cy + 4} r={3} fill={bOn ? '#3B82F6' : '#93C5FD'} />
      </g>
    );
  }

  if (type === 'oled_ssd1306') {
    const on = Boolean(simState?.energized);
    const rawLines = simState?.displayLines;
    const lines =
      rawLines && rawLines.length > 0
        ? rawLines.slice(0, 4)
        : [
            String(properties?.title ?? 'SSD1306').slice(0, 20),
            String(properties?.message ?? 'I2C 128x64').slice(0, 20),
          ];
    const hasMultiLine = lines.length > 2 && lines.slice(2).some((l) => l.trim().length > 0);
    return (
      <g>
        {[0.2, 0.4, 0.6, 0.8].map((f) => (
          <line key={f} x1={w * f} y1={0} x2={w * f} y2={12} stroke={stroke} strokeWidth={sw} />
        ))}
        <rect x={8} y={12} width={w - 16} height={h - 18} rx={4} fill="#1D4ED8" stroke={stroke} strokeWidth={sw} />
        <rect x={14} y={24} width={w - 28} height={h - 36} rx={2} fill="#0F172A" stroke="#334155" strokeWidth={1.2} />
        {on ? (
          hasMultiLine ? (
            <>
              {lines.map((ln, i) => (
                <text
                  key={i}
                  x={18}
                  y={34 + i * 10}
                  fontSize={6.8}
                  fontWeight={i === 0 ? 700 : 500}
                  fontFamily={MONO}
                  fill={i === 0 ? '#38BDF8' : '#E0F2FE'}
                >
                  {ln.slice(0, 19)}
                </text>
              ))}
            </>
          ) : (
            <>
              <text x={cx} y={44} textAnchor="middle" fontSize={8.2} fontWeight={700} fontFamily={MONO} fill="#38BDF8">
                {(lines[0] ?? 'SSD1306').slice(0, 16)}
              </text>
              <text x={cx} y={58} textAnchor="middle" fontSize={7.2} fontFamily={MONO} fill="#E0F2FE">
                {(lines[1] ?? '').slice(0, 18)}
              </text>
            </>
          )
        ) : (
          <text x={cx} y={50} textAnchor="middle" fontSize={8} fontFamily={MONO} fill="#475569">OLED OFF</text>
        )}
      </g>
    );
  }

  if (type === 'stepper_nema17') {
    const active = Boolean(simState?.energized);
    const ang = simState?.angle ?? 0;
    const rad = ((ang - 90) * Math.PI) / 180;
    return (
      <g>
        {[0.15, 0.38, 0.62, 0.85].map((f) => (
          <line key={f} x1={0} y1={h * f} x2={22} y2={h * f} stroke={stroke} strokeWidth={sw} />
        ))}
        {/* Square NEMA-17 Flange */}
        <rect x={22} y={10} width={w - 30} height={h - 20} rx={6} fill="#334155" stroke={active ? ACT_COL : stroke} strokeWidth={sw} />
        {[
          [30, 18],
          [w - 16, 18],
          [30, h - 18],
          [w - 16, h - 18],
        ].map(([mx, my], idx) => (
          <circle key={idx} cx={mx} cy={my} r={2.5} fill="#94A3B8" />
        ))}
        <circle cx={cx + 7} cy={cy} r={26} fill="#E2E8F0" stroke="#0F172A" strokeWidth={1.4} />
        <circle cx={cx + 7} cy={cy} r={9} fill="#94A3B8" stroke="#0F172A" strokeWidth={1.3} />
        <line x1={cx + 7} y1={cy} x2={cx + 7 + Math.cos(rad) * 20} y2={cy + Math.sin(rad) * 20} stroke={active ? WARN_COL : '#0F172A'} strokeWidth={2.4} />
      </g>
    );
  }

  if (type === 'stepper_28byj') {
    const active = Boolean(simState?.energized);
    const ang = simState?.angle ?? 0;
    const rad = ((ang - 90) * Math.PI) / 180;
    return (
      <g>
        {[0.2, 0.5, 0.8].map((f) => (
          <g key={f}>
            <line x1={w * f} y1={0} x2={w * f} y2={14} stroke={stroke} strokeWidth={sw} />
            <line x1={w * f} y1={h - 14} x2={w * f} y2={h} stroke={stroke} strokeWidth={sw} />
          </g>
        ))}
        {/* Gearbox housing */}
        <rect x={26} y={14} width={w - 52} height={h - 28} rx={12} fill="#DBEAFE" stroke={active ? ACT_COL : stroke} strokeWidth={sw} />
        <circle cx={cx} cy={cy} r={22} fill="#CBD5E1" stroke={stroke} strokeWidth={1.5} />
        {/* Brass shaft */}
        <circle cx={cx + 8} cy={cy} r={7} fill="#F59E0B" stroke="#78350F" strokeWidth={1.2} />
        <line x1={cx + 8} y1={cy} x2={cx + 8 + Math.cos(rad) * 15} y2={cy + Math.sin(rad) * 15} stroke="#78350F" strokeWidth={2} />
        <text x={cx - 28} y={cy + 3} textAnchor="middle" fontSize={8} fontWeight={700} fontFamily={MONO} fill={stroke}>28BYJ</text>
      </g>
    );
  }

  if (type === 'bldc_motor') {
    const active = Boolean(simState?.energized);
    const ang = simState?.angle ?? 0;
    const rad = ((ang - 90) * Math.PI) / 180;
    return (
      <g>
        {[0.25, 0.5, 0.75].map((f, idx) => (
          <line key={f} x1={0} y1={h * f} x2={24} y2={h * f} stroke={['#DC2626', '#2563EB', WARN_COL][idx]} strokeWidth={sw} />
        ))}
        <circle cx={cx + 10} cy={cy} r={27} fill={active ? '#DBEAFE' : '#FFFFFF'} stroke={active ? ACT_COL : stroke} strokeWidth={sw} />
        <circle cx={cx + 10} cy={cy} r={19} fill="none" stroke={stroke} strokeWidth={1.2} strokeDasharray="4 3" />
        <line x1={cx + 10} y1={cy} x2={cx + 10 + Math.cos(rad) * 18} y2={cy + Math.sin(rad) * 18} stroke={active ? ACT_COL : stroke} strokeWidth={2.2} />
        <text x={cx + 10} y={cy + 3} textAnchor="middle" fontSize={8.5} fontWeight={800} fontFamily={MONO} fill={stroke}>BLDC</text>
      </g>
    );
  }

  if (type === 'vibration_motor') {
    const active = Boolean(simState?.energized);
    return (
      <g>
        <line x1={0} y1={cy} x2={22} y2={cy} stroke="#DC2626" strokeWidth={sw} />
        <line x1={w - 22} y1={cy} x2={w} y2={cy} stroke="#2563EB" strokeWidth={sw} />
        <circle cx={cx} cy={cy} r={18} fill={active ? '#FEF3C7' : '#E2E8F0'} stroke={active ? WARN_COL : stroke} strokeWidth={sw} />
        {/* Vibration arcs */}
        <path d={`M ${cx - 24} ${cy - 10} Q ${cx - 28} ${cy} ${cx - 24} ${cy + 10}`} fill="none" stroke={active ? WARN_COL : '#94A3B8'} strokeWidth={1.5} />
        <path d={`M ${cx + 24} ${cy - 10} Q ${cx + 28} ${cy} ${cx + 24} ${cy + 10}`} fill="none" stroke={active ? WARN_COL : '#94A3B8'} strokeWidth={1.5} />
        <text x={cx} y={cy + 3} textAnchor="middle" fontSize={8} fontWeight={700} fontFamily={MONO} fill={stroke}>VIB</text>
      </g>
    );
  }

  if (type === 'l298n_driver' || type === 'tb6612_driver' || type === 'a4988_driver') {
    const on = Boolean(simState?.energized);
    const leftOffsets = [0.16, 0.34, 0.52, 0.7, 0.88];
    const rightOffsets = type === 'a4988_driver' ? [0.16, 0.34, 0.52, 0.7, 0.88] : [0.32, 0.68];
    const boardColor = type === 'l298n_driver' ? '#FEE2E2' : type === 'tb6612_driver' ? '#E0F2FE' : '#FCE7F3';
    const title = type === 'l298n_driver' ? 'L298N' : type === 'tb6612_driver' ? 'TB6612' : 'A4988';
    return (
      <g>
        {leftOffsets.map((f) => (
          <line key={`l${f}`} x1={0} y1={h * f} x2={18} y2={h * f} stroke={stroke} strokeWidth={sw} />
        ))}
        {rightOffsets.map((f) => (
          <line key={`r${f}`} x1={w - 18} y1={h * f} x2={w} y2={h * f} stroke={on ? HIGH_COL : stroke} strokeWidth={sw} />
        ))}
        <rect x={18} y={6} width={w - 36} height={h - 12} rx={4} fill={boardColor} stroke={on ? ACT_COL : stroke} strokeWidth={sw} />
        {/* Driver IC / Heatsink emblem */}
        <rect x={cx - 18} y={cy - 22} width={36} height={36} rx={2} fill="#1E293B" stroke="#0F172A" strokeWidth={1.2} />
        {type === 'l298n_driver' && (
          <>
            <line x1={cx - 14} y1={cy - 14} x2={cx + 14} y2={cy - 14} stroke="#64748B" strokeWidth={1.5} />
            <line x1={cx - 14} y1={cy - 8} x2={cx + 14} y2={cy - 8} stroke="#64748B" strokeWidth={1.5} />
          </>
        )}
        <text x={cx} y={cy + 28} textAnchor="middle" fontSize={9.5} fontWeight={800} fontFamily={MONO} fill={stroke}>
          {title}
        </text>
      </g>
    );
  }

  return null;
}
