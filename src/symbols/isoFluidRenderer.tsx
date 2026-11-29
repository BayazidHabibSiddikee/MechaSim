import React from 'react';
import { ComponentSimState } from '../types/circuit';

export interface IsoFluidRenderParams {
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

const STROKE_ACTIVE = '#0284C7';
const FILL_FLUID = '#38BDF8';
const FILL_ACTUATED = '#FEF3C7';
const STROKE_ACTUATED = '#D97706';

/**
 * Renders dedicated ISO 1219 Hydraulic & Pneumatic vector symbols
 * with live fluid fill, spool/jaw/carriage kinematics, and instrument readouts.
 */
export function renderIsoFluidSymbol({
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
}: IsoFluidRenderParams): React.ReactElement | null {
  const maxStrokeMm = Math.max(1, Number(properties?.stroke ?? 25));
  const strokeFrac = Math.max(0, Math.min(1, (simState?.position ?? 0) / maxStrokeMm));

  // 1. ISO 1219 Parallel Pneumatic Gripper (ports: bottom A@0.25, B@0.75)
  if (type === 'pneu_gripper') {
    const pA = simState?.portPressures?.A ?? simState?.pressureA ?? 0;
    const pB = simState?.portPressures?.B ?? simState?.pressureB ?? 0;
    const active = pA > 0.5 || pB > 0.5;
    const portAX = w * 0.25;
    const portBX = w * 0.75;
    const bodyX = 16;
    const bodyW = w - 32;
    const bodyY = h - 32;
    const bodyH = 18;
    const jawSpread = 8 + (1 - strokeFrac) * 16;

    return (
      <g>
        {/* Bottom port stems A & B */}
        <line x1={portAX} y1={h} x2={portAX} y2={bodyY + bodyH} stroke={pA > 0.5 ? STROKE_ACTIVE : stroke} strokeWidth={sw} />
        <line x1={portBX} y1={h} x2={portBX} y2={bodyY + bodyH} stroke={pB > 0.5 ? STROKE_ACTIVE : stroke} strokeWidth={sw} />

        {/* Pneumatic gripper actuator body */}
        <rect x={bodyX} y={bodyY} width={bodyW} height={bodyH} rx={2} fill="#FFFFFF" stroke={active ? STROKE_ACTIVE : stroke} strokeWidth={sw} />
        {pA > 0.5 && (
          <rect x={bodyX + 2} y={bodyY + 2} width={Math.max(4, (bodyW - 4) * strokeFrac)} height={bodyH - 4} fill={FILL_FLUID} opacity={0.32} />
        )}
        {pB > 0.5 && (
          <rect
            x={bodyX + bodyW - 2 - Math.max(4, (bodyW - 4) * (1 - strokeFrac))}
            y={bodyY + 2}
            width={Math.max(4, (bodyW - 4) * (1 - strokeFrac))}
            height={bodyH - 4}
            fill="#93C5FD"
            opacity={0.32}
          />
        )}
        {/* Internal center divider / double piston */}
        <line x1={cx} y1={bodyY + 1} x2={cx} y2={bodyY + bodyH - 1} stroke={stroke} strokeWidth={1.3} strokeDasharray="2 2" />

        {/* Left & Right opposing gripper jaws */}
        <path
          d={`M ${cx - jawSpread} ${bodyY} L ${cx - jawSpread} 10 L ${cx - jawSpread + 10} 10 L ${cx - jawSpread + 10} 18 L ${cx - jawSpread + 6} 18 L ${cx - jawSpread + 6} ${bodyY} Z`}
          fill="#E2E8F0"
          stroke={stroke}
          strokeWidth={1.5}
        />
        <path
          d={`M ${cx + jawSpread} ${bodyY} L ${cx + jawSpread} 10 L ${cx + jawSpread - 10} 10 L ${cx + jawSpread - 10} 18 L ${cx + jawSpread - 6} 18 L ${cx + jawSpread - 6} ${bodyY} Z`}
          fill="#E2E8F0"
          stroke={stroke}
          strokeWidth={1.5}
        />
        {/* Opposing clamp arrows */}
        <line x1={cx - 12} y1={14} x2={cx - 3} y2={14} stroke={active ? STROKE_ACTIVE : '#64748B'} strokeWidth={1.2} />
        <line x1={cx + 12} y1={14} x2={cx + 3} y2={14} stroke={active ? STROKE_ACTIVE : '#64748B'} strokeWidth={1.2} />
      </g>
    );
  }

  // 2. ISO 1219 Semi-Rotary Pneumatic Actuator (ports: left A, right B)
  if (type === 'pneu_rotary_actuator') {
    const pA = simState?.portPressures?.A ?? simState?.pressureA ?? 0;
    const pB = simState?.portPressures?.B ?? simState?.pressureB ?? 0;
    const active = pA > 0.5 || pB > 0.5;
    const r = 20;
    const angDeg = simState?.angle ?? 0;
    const rad = ((angDeg - 90) * Math.PI) / 180;
    const vx = cx + Math.cos(rad) * (r - 4);
    const vy = cy + 4 + Math.sin(rad) * (r - 4);

    return (
      <g>
        {/* Side stems */}
        <line x1={0} y1={cy} x2={cx - r} y2={cy} stroke={pA > 0.5 ? STROKE_ACTIVE : stroke} strokeWidth={sw} />
        <line x1={cx + r} y1={cy} x2={w} y2={cy} stroke={pB > 0.5 ? STROKE_ACTIVE : stroke} strokeWidth={sw} />

        {/* Semi-rotary arc motion indicator (ISO 1219 hallmark) */}
        <path d={`M ${cx - 16} 12 A 22 22 0 0 1 ${cx + 16} 12`} fill="none" stroke={active ? STROKE_ACTIVE : stroke} strokeWidth={1.4} />
        <polygon points={`${cx - 18},13 ${cx - 13},10 ${cx - 14},15`} fill={active ? STROKE_ACTIVE : stroke} />
        <polygon points={`${cx + 18},13 ${cx + 13},10 ${cx + 14},15`} fill={active ? STROKE_ACTIVE : stroke} />

        {/* Main rotary vane circle */}
        <circle cx={cx} cy={cy + 4} r={r} fill={active ? '#E0F2FE' : '#FFFFFF'} stroke={active ? STROKE_ACTIVE : stroke} strokeWidth={sw} />
        {/* Fixed stator stop triangle */}
        <polygon points={`${cx - 4},${cy + 4 + r} ${cx + 4},${cy + 4 + r} ${cx},${cy + 14}`} fill="#CBD5E1" stroke={stroke} strokeWidth={1} />
        {/* Rotating vane */}
        <line x1={cx} y1={cy + 4} x2={vx} y2={vy} stroke={active ? STROKE_ACTIVE : stroke} strokeWidth={2.4} strokeLinecap="round" />
        <circle cx={cx} cy={cy + 4} r={3.5} fill="#FFFFFF" stroke={stroke} strokeWidth={1.5} />
      </g>
    );
  }

  // 3. ISO 1219 Vacuum Generator / Venturi Ejector (ports: left P, bottom T, right A)
  if (type === 'vacuum_generator') {
    const pIn = simState?.portPressures?.P ?? simState?.pressureA ?? 0;
    const vacOut = simState?.portPressures?.A ?? simState?.pressureB ?? 0;
    const active = pIn > 1.0 || vacOut < -0.05;
    const bx = 18;
    const bw = w - 36;
    const by = 10;
    const bh = h - 22;

    return (
      <g>
        {/* P supply (left), A vacuum (right), T exhaust (bottom) */}
        <line x1={0} y1={cy} x2={bx} y2={cy} stroke={pIn > 1 ? STROKE_ACTIVE : stroke} strokeWidth={sw} />
        <line x1={bx + bw} y1={cy} x2={w} y2={cy} stroke={active ? '#0284C7' : stroke} strokeWidth={sw} />
        <line x1={cx} y1={by + bh} x2={cx} y2={h - 6} stroke={stroke} strokeWidth={sw} />
        {/* Pneumatic open exhaust triangle at T */}
        <polygon points={`${cx - 5},${h - 6} ${cx + 5},${h - 6} ${cx},${h}`} fill="none" stroke={stroke} strokeWidth={1.3} />

        {/* ISO Box */}
        <rect x={bx} y={by} width={bw} height={bh} rx={2} fill={active ? '#F0F9FF' : '#FFFFFF'} stroke={active ? STROKE_ACTIVE : stroke} strokeWidth={sw} />
        {/* Venturi converging/diverging nozzle inside */}
        <polygon points={`${bx + 5},${cy - 7} ${cx - 2},${cy - 2} ${cx - 2},${cy + 2} ${bx + 5},${cy + 7}`} fill="none" stroke={stroke} strokeWidth={1.4} />
        <line x1={cx - 2} y1={cy} x2={cx} y2={by + bh} stroke={stroke} strokeWidth={1.3} />
        <polygon points={`${cx + 2},${cy - 2} ${bx + bw - 5},${cy - 6} ${bx + bw - 5},${cy + 6} ${cx + 2},${cy + 2}`} fill="none" stroke={active ? STROKE_ACTIVE : stroke} strokeWidth={1.3} />
        <line x1={cx - 2} y1={cy} x2={bx + bw} y2={cy} stroke={active ? '#0284C7' : stroke} strokeWidth={1.4} />
        {!thumbnail && (
          <text x={cx} y={by + 10} textAnchor="middle" fontSize={7.5} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill={active ? '#0284C7' : '#64748B'}>
            VAC {vacOut < -0.05 ? `${vacOut.toFixed(2)}bar` : 'EJECT'}
          </text>
        )}
      </g>
    );
  }

  // 4. ISO 1219 Vacuum Suction Cup (port: top A)
  if (type === 'vacuum_cup') {
    const pVac = simState?.portPressures?.A ?? simState?.pressureA ?? 0;
    const active = Boolean(simState?.open || pVac < -0.05);

    return (
      <g>
        <line x1={cx} y1={0} x2={cx} y2={18} stroke={active ? STROKE_ACTIVE : stroke} strokeWidth={sw} />
        {/* Cup collar */}
        <rect x={cx - 7} y={18} width={14} height={6} rx={1.5} fill="#CBD5E1" stroke={stroke} strokeWidth={1.4} />
        {/* Flared bell skirt */}
        <path
          d={`M ${cx - 7} 24 L ${cx - 22} 46 Q ${cx} 52 ${cx + 22} 46 L ${cx + 7} 24 Z`}
          fill={active ? '#BAE6FD' : '#FFFFFF'}
          stroke={active ? STROKE_ACTIVE : stroke}
          strokeWidth={sw}
        />
        {/* Workpiece surface line */}
        <line x1={12} y1={51} x2={w - 12} y2={51} stroke={stroke} strokeWidth={2} />
        {/* Upward suction arrow */}
        <line x1={cx} y1={44} x2={cx} y2={29} stroke={active ? '#0284C7' : '#64748B'} strokeWidth={1.5} />
        <polygon points={`${cx},27 ${cx - 3.5},33 ${cx + 3.5},33`} fill={active ? '#0284C7' : '#64748B'} />
      </g>
    );
  }

  // 5. ISO 1219 Rodless Pneumatic Cylinder (ports: bottom A@0.25, B@0.75)
  if (type === 'pneu_rodless_cyl') {
    const pA = simState?.portPressures?.A ?? simState?.pressureA ?? 0;
    const pB = simState?.portPressures?.B ?? simState?.pressureB ?? 0;
    const portAX = w * 0.25;
    const portBX = w * 0.75;
    const bx = 10;
    const bw = w - 20;
    const by = 24;
    const bh = h - 38;
    const pistonX = bx + 12 + strokeFrac * (bw - 24);

    return (
      <g>
        {/* Bottom stems A & B */}
        <line x1={portAX} y1={h} x2={portAX} y2={by + bh} stroke={pA > 0.5 ? STROKE_ACTIVE : stroke} strokeWidth={sw} />
        <line x1={portBX} y1={h} x2={portBX} y2={by + bh} stroke={pB > 0.5 ? STROKE_ACTIVE : stroke} strokeWidth={sw} />

        {/* Cylinder barrel */}
        <rect x={bx} y={by} width={bw} height={bh} rx={2} fill="#FFFFFF" stroke={stroke} strokeWidth={sw} />
        {/* Left/right pressurized air fill */}
        {pA > 0.3 && (
          <rect x={bx + 2} y={by + 2} width={Math.max(2, pistonX - bx - 5)} height={bh - 4} fill={FILL_FLUID} opacity={0.3} />
        )}
        {pB > 0.3 && (
          <rect x={pistonX + 3} y={by + 2} width={Math.max(2, bx + bw - pistonX - 5)} height={bh - 4} fill="#93C5FD" opacity={0.3} />
        )}
        {/* End cushions */}
        <line x1={bx + 6} y1={by + 2} x2={bx + 6} y2={by + bh - 2} stroke={stroke} strokeWidth={1.1} strokeDasharray="2 2" />
        <line x1={bx + bw - 6} y1={by + 2} x2={bx + bw - 6} y2={by + bh - 2} stroke={stroke} strokeWidth={1.1} strokeDasharray="2 2" />

        {/* Internal magnetic piston */}
        <rect x={pistonX - 5} y={by + 2} width={10} height={bh - 4} fill="#475569" stroke={stroke} strokeWidth={1.3} />
        {/* Magnetic coupling bridge */}
        <line x1={pistonX - 3} y1={by - 2} x2={pistonX - 3} y2={by + 2} stroke={STROKE_ACTIVE} strokeWidth={1.4} />
        <line x1={pistonX + 3} y1={by - 2} x2={pistonX + 3} y2={by + 2} stroke={STROKE_ACTIVE} strokeWidth={1.4} />

        {/* External sliding carriage block riding above barrel */}
        <rect x={pistonX - 16} y={7} width={32} height={14} rx={2} fill="#E2E8F0" stroke={stroke} strokeWidth={1.6} />
        <circle cx={pistonX - 9} cy={14} r={2} fill="#64748B" />
        <circle cx={pistonX + 9} cy={14} r={2} fill="#64748B" />
      </g>
    );
  }

  // 6. ISO 1219 4/3 Proportional Directional Valve (ports: top A@0.3, B@0.7; bottom P@0.3, T@0.7)
  if (type === 'hyd_proportional_valve') {
    const pos = simState?.valvePos ?? Number(properties?.valve_pos ?? 0);
    const active = pos !== 0;
    const cmdPct = Number(properties?.command_pct ?? 50);
    const bodyW = w * 0.64;
    const bx = (w - bodyW) / 2;
    const by = 14;
    const bh = h - 28;
    const cw = bodyW / 3;
    const activeCell = pos === 1 ? 0 : pos === -1 ? 2 : 1;

    return (
      <g>
        {/* Top & bottom port stems */}
        <line x1={w * 0.3} y1={0} x2={w * 0.3} y2={by} stroke={stroke} strokeWidth={sw} />
        <line x1={w * 0.7} y1={0} x2={w * 0.7} y2={by} stroke={stroke} strokeWidth={sw} />
        <line x1={w * 0.3} y1={by + bh} x2={w * 0.3} y2={h} stroke={stroke} strokeWidth={sw} />
        <line x1={w * 0.7} y1={by + bh} x2={w * 0.7} y2={h} stroke={stroke} strokeWidth={sw} />

        {/* ISO 1219 Double Parallel Lines (Proportional Valve Envelope!) */}
        <line x1={bx} y1={by - 4} x2={bx + bodyW} y2={by - 4} stroke={active ? STROKE_ACTUATED : stroke} strokeWidth={1.3} />
        <line x1={bx} y1={by + bh + 4} x2={bx + bodyW} y2={by + bh + 4} stroke={active ? STROKE_ACTUATED : stroke} strokeWidth={1.3} />

        {/* 3 Switching Envelopes */}
        <rect x={bx} y={by} width={bodyW} height={bh} fill="#FFFFFF" stroke={active ? STROKE_ACTUATED : stroke} strokeWidth={sw} />
        {[0, 1, 2].map((cell) => {
          const cx0 = bx + cell * cw;
          const isCur = cell === activeCell;
          return (
            <g key={cell}>
              {isCur && <rect x={cx0} y={by} width={cw} height={bh} fill={FILL_ACTUATED} opacity={0.75} />}
              {cell > 0 && <line x1={cx0} y1={by} x2={cx0} y2={by + bh} stroke={stroke} strokeWidth={1.3} />}
            </g>
          );
        })}

        {/* Left box: Parallel flow arrows */}
        <line x1={bx + cw * 0.28} y1={by + bh - 4} x2={bx + cw * 0.28} y2={by + 4} stroke={stroke} strokeWidth={1.3} />
        <polygon points={`${bx + cw * 0.28},${by + 3} ${bx + cw * 0.28 - 2.5},${by + 8} ${bx + cw * 0.28 + 2.5},${by + 8}`} fill={stroke} />
        <line x1={bx + cw * 0.72} y1={by + 4} x2={bx + cw * 0.72} y2={by + bh - 4} stroke={stroke} strokeWidth={1.3} />
        <polygon points={`${bx + cw * 0.72},${by + bh - 3} ${bx + cw * 0.72 - 2.5},${by + bh - 8} ${bx + cw * 0.72 + 2.5},${by + bh - 8}`} fill={stroke} />

        {/* Center box: Closed center */}
        <line x1={bx + cw + cw * 0.3} y1={by + 4} x2={bx + cw + cw * 0.3} y2={by + 9} stroke={stroke} strokeWidth={1.3} />
        <line x1={bx + cw + cw * 0.3 - 3} y1={by + 9} x2={bx + cw + cw * 0.3 + 3} y2={by + 9} stroke={stroke} strokeWidth={1.3} />
        <line x1={bx + cw + cw * 0.7} y1={by + 4} x2={bx + cw + cw * 0.7} y2={by + 9} stroke={stroke} strokeWidth={1.3} />
        <line x1={bx + cw + cw * 0.7 - 3} y1={by + 9} x2={bx + cw + cw * 0.7 + 3} y2={by + 9} stroke={stroke} strokeWidth={1.3} />
        <line x1={bx + cw + cw * 0.3} y1={by + bh - 4} x2={bx + cw + cw * 0.3} y2={by + bh - 9} stroke={stroke} strokeWidth={1.3} />
        <line x1={bx + cw + cw * 0.3 - 3} y1={by + bh - 9} x2={bx + cw + cw * 0.3 + 3} y2={by + bh - 9} stroke={stroke} strokeWidth={1.3} />
        <line x1={bx + cw + cw * 0.7} y1={by + bh - 4} x2={bx + cw + cw * 0.7} y2={by + bh - 9} stroke={stroke} strokeWidth={1.3} />
        <line x1={bx + cw + cw * 0.7 - 3} y1={by + bh - 9} x2={bx + cw + cw * 0.7 + 3} y2={by + bh - 9} stroke={stroke} strokeWidth={1.3} />

        {/* Right box: Crossed flow arrows */}
        <line x1={bx + 2 * cw + cw * 0.28} y1={by + bh - 4} x2={bx + 2 * cw + cw * 0.72} y2={by + 4} stroke={stroke} strokeWidth={1.3} />
        <polygon points={`${bx + 2 * cw + cw * 0.72},${by + 3} ${bx + 2 * cw + cw * 0.72 - 5},${by + 6} ${bx + 2 * cw + cw * 0.72 - 2},${by + 9}`} fill={stroke} />
        <line x1={bx + 2 * cw + cw * 0.28} y1={by + 4} x2={bx + 2 * cw + cw * 0.72} y2={by + bh - 4} stroke={stroke} strokeWidth={1.3} />
        <polygon points={`${bx + 2 * cw + cw * 0.72},${by + bh - 3} ${bx + 2 * cw + cw * 0.72 - 5},${by + bh - 6} ${bx + 2 * cw + cw * 0.72 - 2},${by + bh - 9}`} fill={stroke} />

        {/* Left & Right Proportional Solenoids (with diagonal variable stroke) */}
        <rect x={3} y={cy - 8} width={bx - 3} height={16} fill={pos === 1 ? FILL_ACTUATED : '#F1F5F9'} stroke={pos === 1 ? STROKE_ACTUATED : stroke} strokeWidth={1.3} />
        <line x1={5} y1={cy + 6} x2={bx - 2} y2={cy - 6} stroke={stroke} strokeWidth={1.2} />
        <line x1={4} y1={cy + 9} x2={bx - 1} y2={cy - 9} stroke={STROKE_ACTIVE} strokeWidth={1.1} />

        <rect x={bx + bodyW} y={cy - 8} width={w - (bx + bodyW) - 3} height={16} fill={pos === -1 ? FILL_ACTUATED : '#F1F5F9'} stroke={pos === -1 ? STROKE_ACTUATED : stroke} strokeWidth={1.3} />
        <line x1={bx + bodyW + 2} y1={cy + 6} x2={w - 5} y2={cy - 6} stroke={stroke} strokeWidth={1.2} />
        <line x1={bx + bodyW + 1} y1={cy + 9} x2={w - 4} y2={cy - 9} stroke={STROKE_ACTIVE} strokeWidth={1.1} />

        {!thumbnail && (
          <text x={w - 6} y={10} textAnchor="end" fontSize={7.5} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill={STROKE_ACTIVE}>
            {cmdPct}%
          </text>
        )}
      </g>
    );
  }

  // 7. ISO 1219 Counterbalance / Overcenter Valve (ports: left P, right A, bottom X pilot)
  if (type === 'hyd_counterbalance_valve') {
    const open = Boolean(simState?.open);
    const setP = Number(properties?.set_pressure ?? 80);

    return (
      <g>
        {/* Main line P <-> A + bypass check path */}
        <line x1={0} y1={cy} x2={cx - 16} y2={cy} stroke={stroke} strokeWidth={sw} />
        <line x1={cx + 16} y1={cy} x2={w} y2={cy} stroke={stroke} strokeWidth={sw} />
        {/* Bottom pilot X stem */}
        <line x1={cx} y1={h} x2={cx} y2={cy + 14} stroke={STROKE_ACTIVE} strokeWidth={1.3} strokeDasharray="3 2" />

        {/* Parallel upper reverse check valve loop (free A -> P return) */}
        <path d={`M 12 ${cy} L 12 12 L ${w - 12} 12 L ${w - 12} ${cy}`} fill="none" stroke={stroke} strokeWidth={1.3} />
        <circle cx={cx - 3} cy={12} r={3.5} fill="#FFFFFF" stroke={stroke} strokeWidth={1.3} />
        <polyline points={`${cx + 3},7 ${cx - 5},12 ${cx + 3},17`} fill="none" stroke={stroke} strokeWidth={1.3} />

        {/* Central sequence/relief throttle box */}
        <rect x={cx - 16} y={cy - 14} width={32} height={28} fill={open ? '#FEF3C7' : '#FFFFFF'} stroke={open ? STROKE_ACTUATED : stroke} strokeWidth={sw} />
        <line x1={cx - 10} y1={cy + 8} x2={cx + 10} y2={cy - 8} stroke={open ? STROKE_ACTUATED : stroke} strokeWidth={1.6} />
        <polygon points={`${cx + 11},${cy - 9} ${cx + 4},${cy - 8} ${cx + 8},${cy - 3}`} fill={open ? STROKE_ACTUATED : stroke} />

        {/* Adjustable spring on right */}
        <path d={`M ${cx + 16} ${cy - 7} L ${cx + 21} ${cy - 3} L ${cx + 16} ${cy + 1} L ${cx + 21} ${cy + 5}`} fill="none" stroke={stroke} strokeWidth={1.2} />
        {!thumbnail && (
          <text x={cx} y={h - 3} textAnchor="middle" fontSize={7} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill="#64748B">
            {setP}bar
          </text>
        )}
      </g>
    );
  }

  // 8. ISO 1219 Hydraulic Temperature Gauge (port: bottom P)
  if (type === 'hyd_temp_gauge') {
    const tempC = Number(properties?.oil_temp_c ?? simState?.reading ?? 45);
    const fillH = Math.max(3, Math.min(18, ((tempC - 10) / 110) * 18));
    const hot = tempC >= 70;

    return (
      <g>
        <line x1={cx} y1={h} x2={cx} y2={cy + 16} stroke={stroke} strokeWidth={sw} />
        <circle cx={cx} cy={cy - 3} r={20} fill={hot ? '#FEF2F2' : '#FFFFFF'} stroke={hot ? '#DC2626' : stroke} strokeWidth={sw} />
        {/* Thermometer tube + bulb */}
        <rect x={cx - 2.5} y={cy - 16} width={5} height={17} rx={2.5} fill="#F1F5F9" stroke={stroke} strokeWidth={1.1} />
        <circle cx={cx} cy={cy + 4} r={4.5} fill={hot ? '#DC2626' : '#F59E0B'} stroke={stroke} strokeWidth={1.1} />
        <rect x={cx - 1.2} y={cy + 2 - fillH} width={2.4} height={fillH} fill={hot ? '#DC2626' : '#F59E0B'} />
        {!thumbnail && (
          <text x={cx + 11} y={cy - 1} fontSize={7.5} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill={hot ? '#DC2626' : stroke}>
            {Math.round(tempC)}°
          </text>
        )}
      </g>
    );
  }

  // 9. ISO 1219 Bladder Accumulator (port: bottom P)
  if (type === 'hyd_bladder_accum') {
    const level = Math.max(0.05, Math.min(0.95, simState?.level ?? 0.35));
    const pBar = simState?.pressureA ?? 0;

    return (
      <g>
        <line x1={cx} y1={h} x2={cx} y2={h - 14} stroke={pBar > 1 ? STROKE_ACTIVE : stroke} strokeWidth={sw} />
        {/* Vessel shell */}
        <rect x={cx - 16} y={10} width={32} height={h - 24} rx={16} fill="#FFFFFF" stroke={pBar > 1 ? STROKE_ACTIVE : stroke} strokeWidth={sw} />
        {/* Stored oil level in lower shell */}
        <rect
          x={cx - 14}
          y={12 + (h - 28) * (1 - level)}
          width={28}
          height={Math.max(4, (h - 28) * level)}
          rx={8}
          fill={FILL_FLUID}
          opacity={0.45}
        />
        {/* Internal N2 gas bladder pouch at top */}
        <path
          d={`M ${cx - 8} 12 C ${cx - 11} 28, ${cx - 6} 36, ${cx} 36 C ${cx + 6} 36, ${cx + 11} 28, ${cx + 8} 12 Z`}
          fill="#E0F2FE"
          stroke={stroke}
          strokeWidth={1.3}
        />
        {/* Bladder stem nut at top */}
        <rect x={cx - 4} y={6} width={8} height={4} fill="#94A3B8" stroke={stroke} strokeWidth={1} />
        <text x={cx} y={26} textAnchor="middle" fontSize={7.5} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill={stroke}>
          N₂
        </text>
      </g>
    );
  }

  return null;
}
