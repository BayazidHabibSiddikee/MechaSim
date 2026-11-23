import React from 'react';
import { ComponentSimState } from '../types/circuit';
import { PLC_INPUT_PORTS, PLC_OUTPUT_PORTS } from '../engine/plcEngine';

interface SymbolRendererProps {
  type: string;
  width: number;
  height: number;
  simState?: ComponentSimState;
  properties?: Record<string, number | string | boolean>;
  selected?: boolean;
  /** Compact mode for library thumbnails */
  thumbnail?: boolean;
}

const STROKE = '#1E293B';
const STROKE_ACTIVE = '#0284C7';
const FILL_FLUID = '#38BDF8';
const FILL_ACTUATED = '#FEF3C7';
const STROKE_ACTUATED = '#D97706';

/**
 * Crisp ISO 1219 & IEC vector symbol renderer for both the main CAD canvas
 * and Symbol Library thumbnails. Every component renders cleanly with live animations.
 */
export const SymbolGraphic: React.FC<SymbolRendererProps> = ({
  type,
  width: w,
  height: h,
  simState,
  properties,
  selected,
  thumbnail = false,
}) => {
  const sw = thumbnail ? 2 : 1.7;
  const stroke = selected ? STROKE_ACTIVE : STROKE;
  const cx = w / 2;
  const cy = h / 2;

  // ---------- PUMPS & COMPRESSORS ----------
  if (
    type === 'pump' ||
    type === 'gear_pump' ||
    type === 'pump_vane' ||
    type === 'piston_pump' ||
    type === 'variable_pump' ||
    type === 'compressor'
  ) {
    const r = Math.min(w, h) * 0.34;
    const isPneumatic = type === 'compressor';
    const running = properties?.running !== false;
    const isActive = running && (simState?.reading ?? 0) > 0;
    return (
      <g>
        <line x1={cx} y1={0} x2={cx} y2={cy - r} stroke={stroke} strokeWidth={sw} />
        {!isPneumatic && (
          <line x1={cx} y1={cy + r} x2={cx} y2={h} stroke={stroke} strokeWidth={sw} />
        )}
        <circle
          cx={cx}
          cy={cy}
          r={r}
          fill={isActive ? '#E0F2FE' : '#FFFFFF'}
          stroke={stroke}
          strokeWidth={sw}
        />
        {/* ISO flow direction triangle (filled = hydraulic, hollow = pneumatic) */}
        <polygon
          points={`${cx},${cy - r + 2} ${cx - r * 0.42},${cy - r * 0.15} ${cx + r * 0.42},${cy - r * 0.15}`}
          fill={isPneumatic ? '#FFFFFF' : stroke}
          stroke={stroke}
          strokeWidth={1.3}
        />
        {type === 'gear_pump' && (
          <>
            <circle cx={cx - r * 0.28} cy={cy + r * 0.25} r={r * 0.22} fill="none" stroke={stroke} strokeWidth={1.2} />
            <circle cx={cx + r * 0.28} cy={cy + r * 0.25} r={r * 0.22} fill="none" stroke={stroke} strokeWidth={1.2} />
          </>
        )}
        {type === 'variable_pump' && (
          <line
            x1={cx - r * 1.1}
            y1={cy + r * 1.0}
            x2={cx + r * 1.1}
            y2={cy - r * 1.0}
            stroke={stroke}
            strokeWidth={1.4}
          />
        )}
        {/* Drive shaft lines */}
        <line x1={cx + r} y1={cy - 3} x2={cx + r + 8} y2={cy - 3} stroke={stroke} strokeWidth={1.3} />
        <line x1={cx + r} y1={cy + 3} x2={cx + r + 8} y2={cy + 3} stroke={stroke} strokeWidth={1.3} />
      </g>
    );
  }

  if (type === 'hydraulic_power_unit') {
    const r = Math.min(w, h) * 0.24;
    const px = w * 0.34;
    const isActive = properties?.running !== false && (simState?.reading ?? 0) > 0;
    return (
      <g>
        <rect
          x={6}
          y={10}
          width={w - 12}
          height={h - 20}
          rx={3}
          fill={isActive ? '#F0F9FF' : '#FFFFFF'}
          stroke={stroke}
          strokeWidth={1.2}
          strokeDasharray="4 2"
        />
        <line x1={cx} y1={0} x2={cx} y2={10} stroke={stroke} strokeWidth={sw} />
        <line x1={cx} y1={h - 10} x2={cx} y2={h} stroke={stroke} strokeWidth={sw} />
        <circle cx={px} cy={cy} r={r} fill="#FFFFFF" stroke={stroke} strokeWidth={sw} />
        <polygon
          points={`${px},${cy - r + 2} ${px - r * 0.45},${cy + r * 0.1} ${px + r * 0.45},${cy + r * 0.1}`}
          fill={stroke}
        />
        {/* Integrated tank symbol */}
        <path
          d={`M ${w * 0.58} ${cy - 8} L ${w * 0.58} ${cy + 10} L ${w * 0.85} ${cy + 10} L ${w * 0.85} ${cy - 8}`}
          fill="none"
          stroke={stroke}
          strokeWidth={sw}
        />
      </g>
    );
  }

  if (type === 'air_supply') {
    const isActive = properties?.running !== false && (simState?.reading ?? 0) > 0;
    return (
      <g>
        <line x1={cx} y1={0} x2={cx} y2={cy - 8} stroke={stroke} strokeWidth={sw} />
        <polygon
          points={`${cx},${cy - 8} ${cx - 14},${cy + 14} ${cx + 14},${cy + 14}`}
          fill={isActive ? '#E0F2FE' : '#FFFFFF'}
          stroke={stroke}
          strokeWidth={sw}
        />
        <circle cx={cx} cy={cy + 6} r={3} fill={isActive ? STROKE_ACTIVE : stroke} />
      </g>
    );
  }

  // ---------- CYLINDERS (LIVE ANIMATED PISTON & PRESSURE CHAMBERS) ----------
  if (
    type === 'cylinder_double' ||
    type === 'cylinder_single' ||
    type === 'cylinder_cushioned' ||
    type === 'cylinder_telescopic' ||
    type === 'plunger_cylinder' ||
    type === 'pneu_cylinder_single' ||
    type === 'pneu_cylinder_double'
  ) {
    const isSingle =
      type === 'cylinder_single' ||
      type === 'plunger_cylinder' ||
      type === 'pneu_cylinder_single';
    const pos = Math.max(0, Math.min(1, simState?.position ?? 0));
    const pA = simState?.pressureA ?? 0;
    const pB = simState?.pressureB ?? 0;

    const barrelX = w * 0.08;
    const barrelY = h * 0.16;
    const barrelW = w * 0.62;
    const barrelH = h * 0.56;
    const pistonW = Math.max(6, barrelW * 0.12);
    const travel = barrelW - pistonW - 8;
    const pistonX = barrelX + 4 + pos * travel;
    const rodLen = w * 0.24 + pos * travel * 0.45;

    return (
      <g>
        {/* Cylinder Barrel */}
        <rect
          x={barrelX}
          y={barrelY}
          width={barrelW}
          height={barrelH}
          fill="#FFFFFF"
          stroke={stroke}
          strokeWidth={sw}
        />

        {/* Pressurized Chamber A Shading */}
        {pA > 0.5 && (
          <rect
            x={barrelX + 1}
            y={barrelY + 1}
            width={Math.max(2, pistonX - barrelX - 1)}
            height={barrelH - 2}
            fill={FILL_FLUID}
            opacity={0.35}
          />
        )}

        {/* Pressurized Chamber B Shading (Double-acting) */}
        {!isSingle && pB > 0.5 && (
          <rect
            x={pistonX + pistonW}
            y={barrelY + 1}
            width={Math.max(2, barrelX + barrelW - (pistonX + pistonW) - 1)}
            height={barrelH - 2}
            fill={FILL_FLUID}
            opacity={0.35}
          />
        )}

        {/* Return Spring (Single-acting) */}
        {isSingle && (
          <path
            d={buildSpringPath(
              pistonX + pistonW + 2,
              barrelX + barrelW - 2,
              barrelY + barrelH / 2,
              barrelH * 0.34,
              5
            )}
            fill="none"
            stroke="#64748B"
            strokeWidth={1.3}
          />
        )}

        {/* Piston & Extending Rod */}
        <rect
          x={pistonX}
          y={barrelY + 1.5}
          width={pistonW}
          height={barrelH - 3}
          fill={pos > 0.02 ? '#0284C7' : '#334155'}
        />
        <rect
          x={pistonX + pistonW}
          y={barrelY + barrelH * 0.38}
          width={Math.min(w - (pistonX + pistonW) + 12, rodLen)}
          height={barrelH * 0.24}
          fill="#CBD5E1"
          stroke={stroke}
          strokeWidth={1.2}
        />

        {/* Cushion indicators */}
        {type === 'cylinder_cushioned' && (
          <>
            <rect x={barrelX + 2} y={barrelY + barrelH * 0.35} width={5} height={barrelH * 0.3} fill={stroke} />
            <rect x={barrelX + barrelW - 7} y={barrelY + barrelH * 0.35} width={5} height={barrelH * 0.3} fill={stroke} />
          </>
        )}

        {/* Port stems connecting to bottom ports */}
        <line
          x1={w * 0.25}
          y1={barrelY + barrelH}
          x2={w * 0.25}
          y2={h}
          stroke={pA > 0.5 ? STROKE_ACTIVE : stroke}
          strokeWidth={sw}
        />
        {type !== 'plunger_cylinder' && type !== 'pneu_cylinder_single' && (
          <line
            x1={w * 0.75}
            y1={barrelY + barrelH}
            x2={w * 0.75}
            y2={h}
            stroke={pB > 0.5 ? STROKE_ACTIVE : stroke}
            strokeWidth={sw}
          />
        )}
        {/* Cylinder ruler bar & stroke markers (a0 / a1) when cylinder has a tag */}
        {!thumbnail && properties?.tag && (
          <g>
            <line
              x1={barrelX}
              y1={4}
              x2={barrelX + barrelW}
              y2={4}
              stroke="#64748B"
              strokeWidth={1}
            />
            <line x1={barrelX + 4} y1={1} x2={barrelX + 4} y2={7} stroke={pos <= 0.08 ? '#059669' : '#64748B'} strokeWidth={1.3} />
            <line x1={barrelX + barrelW - 4} y1={1} x2={barrelX + barrelW - 4} y2={7} stroke={pos >= 0.92 ? '#059669' : '#64748B'} strokeWidth={1.3} />
            <text
              x={barrelX + 10}
              y={8}
              fontSize={7.5}
              fontFamily="IBM Plex Mono, monospace"
              fontWeight={700}
              fill={pos <= 0.08 ? '#059669' : '#64748B'}
            >
              a0
            </text>
            <text
              x={barrelX + barrelW - 18}
              y={8}
              fontSize={7.5}
              fontFamily="IBM Plex Mono, monospace"
              fontWeight={700}
              fill={pos >= 0.92 ? '#059669' : '#64748B'}
            >
              a1
            </text>
          </g>
        )}
        {/* Extension percentage micro readout when running */}
        {!thumbnail && simState && (
          <text
            x={barrelX + barrelW / 2}
            y={barrelY - 3}
            textAnchor="middle"
            fontSize={9}
            fontFamily="IBM Plex Mono, monospace"
            fill="#475569"
          >
            {Math.round(pos * 100)}%
          </text>
        )}
      </g>
    );
  }

  // ---------- HYDRAULIC / AIR MOTORS (SPINNING) ----------
  if (type === 'motor' || type === 'air_motor' || type === 'motor_bi') {
    const r = Math.min(w, h) * 0.34;
    const isPneu = type === 'air_motor';
    const angle = simState?.angle ?? 0;
    const spinning = Math.abs(simState?.speed ?? 0) > 1;
    return (
      <g>
        {type === 'motor_bi' ? (
          <>
            <line x1={0} y1={cy} x2={cx - r} y2={cy} stroke={stroke} strokeWidth={sw} />
            <line x1={cx + r} y1={cy} x2={w} y2={cy} stroke={stroke} strokeWidth={sw} />
          </>
        ) : (
          <>
            <line x1={cx} y1={0} x2={cx} y2={cy - r} stroke={stroke} strokeWidth={sw} />
            <line x1={cx} y1={cy + r} x2={cx} y2={h} stroke={stroke} strokeWidth={sw} />
          </>
        )}
        <circle
          cx={cx}
          cy={cy}
          r={r}
          fill={spinning ? '#E0F2FE' : '#FFFFFF'}
          stroke={stroke}
          strokeWidth={sw}
        />
        {/* Rotating rotor spoke */}
        <g transform={`rotate(${angle}, ${cx}, ${cy})`}>
          <line x1={cx - r * 0.55} y1={cy} x2={cx + r * 0.55} y2={cy} stroke="#94A3B8" strokeWidth={1.3} />
          <line x1={cx} y1={cy - r * 0.55} x2={cx} y2={cy + r * 0.55} stroke="#94A3B8" strokeWidth={1.3} />
        </g>
        {/* Inward ISO triangle (motor) */}
        <polygon
          points={`${cx},${cy - 2} ${cx - r * 0.42},${cy - r + 3} ${cx + r * 0.42},${cy - r + 3}`}
          fill={isPneu ? '#FFFFFF' : stroke}
          stroke={stroke}
          strokeWidth={1.2}
        />
      </g>
    );
  }

  // ---------- DIRECTIONAL VALVES (2/2, 3/2, 4/2, 4/3, 5/2, 5/2 Bistable, 5/3) ----------
  if (
    type === 'valve_2_2' ||
    type === 'valve_3_2' ||
    type === 'valve_3_2_unloaded' ||
    type === 'valve_4_2' ||
    type === 'valve_4_3' ||
    type === 'valve_5_2' ||
    type === 'valve_5_2_bistable' ||
    type === 'valve_5_3'
  ) {
    const is3Pos = type === 'valve_4_3' || type === 'valve_5_3';
    const isBistable = type === 'valve_5_2_bistable';
    const boxCount = is3Pos ? 3 : 2;
    const vpos = simState?.valvePos ?? Number(properties?.valve_pos ?? (properties?.actuated ? 1 : 0));
    const actuated = vpos !== 0;

    const padX = w * 0.14;
    const padY = h * 0.16;
    const bodyW = w - padX * 2;
    const bodyH = h - padY * 2;
    const cellW = bodyW / boxCount;

    // Highlight active spool cell
    const activeIdx = is3Pos ? (vpos === 1 ? 0 : vpos === -1 ? 2 : 1) : vpos === 1 ? 0 : 1;
    const tagA = String(properties?.solenoid_a ?? '').trim();
    const tagB = String(properties?.solenoid_b ?? '').trim();

    return (
      <g>
        {/* Left solenoid / manual actuator operator */}
        <rect
          x={2}
          y={cy - 7}
          width={padX - 2}
          height={14}
          fill={vpos === 1 ? FILL_ACTUATED : '#F1F5F9'}
          stroke={vpos === 1 ? STROKE_ACTUATED : stroke}
          strokeWidth={1.3}
        />
        <line
          x1={4}
          y1={cy + 6}
          x2={padX - 2}
          y2={cy - 6}
          stroke={vpos === 1 ? STROKE_ACTUATED : stroke}
          strokeWidth={1.2}
        />

        {/* Right pilot solenoid (for 5/2 Bistable or 3-pos) OR return spring */}
        {isBistable || (is3Pos && tagB) ? (
          <g>
            <rect
              x={padX + bodyW}
              y={cy - 7}
              width={padX - 2}
              height={14}
              fill={vpos <= 0 && (isBistable ? vpos === 0 : vpos === -1) ? '#E0F2FE' : '#F1F5F9'}
              stroke={vpos === -1 ? STROKE_ACTUATED : stroke}
              strokeWidth={1.3}
            />
            <line
              x1={padX + bodyW + 2}
              y1={cy + 6}
              x2={w - 4}
              y2={cy - 6}
              stroke={stroke}
              strokeWidth={1.2}
            />
          </g>
        ) : (
          <path
            d={buildSpringPath(padX + bodyW, w - 2, cy, 6, 3)}
            fill="none"
            stroke={stroke}
            strokeWidth={1.2}
          />
        )}

        {/* Solenoid link tag micro-labels (Y1 / Y2) */}
        {!thumbnail && tagA && (
          <text
            x={padX * 0.5}
            y={cy - 10}
            textAnchor="middle"
            fontSize={8}
            fontFamily="IBM Plex Mono, monospace"
            fontWeight={700}
            fill={vpos === 1 ? '#B45309' : '#475569'}
          >
            {tagA}
          </text>
        )}
        {!thumbnail && (isBistable || is3Pos) && tagB && (
          <text
            x={w - padX * 0.5}
            y={cy - 10}
            textAnchor="middle"
            fontSize={8}
            fontFamily="IBM Plex Mono, monospace"
            fontWeight={700}
            fill={vpos === -1 ? '#B45309' : '#475569'}
          >
            {tagB}
          </text>
        )}

        {/* Valve spool cells */}
        {Array.from({ length: boxCount }).map((_, idx) => {
          const bx = padX + idx * cellW;
          const isActiveCell = idx === activeIdx;
          return (
            <g key={idx}>
              <rect
                x={bx}
                y={padY}
                width={cellW}
                height={bodyH}
                fill={isActiveCell ? (actuated ? FILL_ACTUATED : '#E0F2FE') : '#FFFFFF'}
                stroke={isActiveCell && actuated ? STROKE_ACTUATED : stroke}
                strokeWidth={sw}
              />
              {renderValveCellArrows(type, idx, bx, padY, cellW, bodyH, stroke)}
            </g>
          );
        })}

        {/* Port stems */}
        {type === 'valve_2_2' && (
          <>
            <line x1={cx} y1={0} x2={cx} y2={padY} stroke={stroke} strokeWidth={sw} />
            <line x1={cx} y1={padY + bodyH} x2={cx} y2={h} stroke={stroke} strokeWidth={sw} />
          </>
        )}
        {(type === 'valve_3_2' || type === 'valve_3_2_unloaded') && (
          <>
            <line x1={cx} y1={0} x2={cx} y2={padY} stroke={stroke} strokeWidth={sw} />
            <line x1={w * 0.3} y1={padY + bodyH} x2={w * 0.3} y2={h} stroke={stroke} strokeWidth={sw} />
            <line x1={w * 0.7} y1={padY + bodyH} x2={w * 0.7} y2={h} stroke={stroke} strokeWidth={sw} />
          </>
        )}
        {(type === 'valve_4_2' || type === 'valve_4_3') && (
          <>
            <line x1={w * 0.3} y1={0} x2={w * 0.3} y2={padY} stroke={stroke} strokeWidth={sw} />
            <line x1={w * 0.7} y1={0} x2={w * 0.7} y2={padY} stroke={stroke} strokeWidth={sw} />
            <line x1={w * 0.3} y1={padY + bodyH} x2={w * 0.3} y2={h} stroke={stroke} strokeWidth={sw} />
            <line x1={w * 0.7} y1={padY + bodyH} x2={w * 0.7} y2={h} stroke={stroke} strokeWidth={sw} />
          </>
        )}
        {(type === 'valve_5_2' || type === 'valve_5_2_bistable' || type === 'valve_5_3') && (
          <>
            <line x1={w * 0.3} y1={0} x2={w * 0.3} y2={padY} stroke={stroke} strokeWidth={sw} />
            <line x1={w * 0.7} y1={0} x2={w * 0.7} y2={padY} stroke={stroke} strokeWidth={sw} />
            <line x1={w * 0.2} y1={padY + bodyH} x2={w * 0.2} y2={h} stroke={stroke} strokeWidth={sw} />
            <line x1={w * 0.5} y1={padY + bodyH} x2={w * 0.5} y2={h} stroke={stroke} strokeWidth={sw} />
            <line x1={w * 0.8} y1={padY + bodyH} x2={w * 0.8} y2={h} stroke={stroke} strokeWidth={sw} />
          </>
        )}
      </g>
    );
  }

  // ---------- CHECK VALVES ----------
  if (type === 'check_valve' || type === 'pilot_check_valve') {
    const open = simState?.open;
    const r = Math.min(w, h) * 0.16;
    return (
      <g>
        <line x1={0} y1={cy} x2={cx - r * 1.4} y2={cy} stroke={stroke} strokeWidth={sw} />
        <line x1={cx + r * 0.9} y1={cy} x2={w} y2={cy} stroke={stroke} strokeWidth={sw} />
        {/* Seat V */}
        <polyline
          points={`${cx + r * 0.6},${cy - r * 1.6} ${cx - r * 1.3},${cy} ${cx + r * 0.6},${cy + r * 1.6}`}
          fill="none"
          stroke={stroke}
          strokeWidth={sw}
        />
        {/* Ball */}
        <circle
          cx={open ? cx + r * 0.5 : cx}
          cy={cy}
          r={r}
          fill={open ? '#BAE6FD' : '#FFFFFF'}
          stroke={stroke}
          strokeWidth={sw}
        />
        {type === 'pilot_check_valve' && (
          <line x1={cx} y1={cy + r * 1.6} x2={cx} y2={h} stroke={stroke} strokeWidth={1.3} strokeDasharray="3 2" />
        )}
      </g>
    );
  }

  // ---------- RELIEF VALVE ----------
  if (type === 'relief_valve') {
    const open = Boolean(simState?.open);
    const s = Math.min(w, h) * 0.54;
    const bx = cx - s / 2;
    const by = cy - s / 2;
    return (
      <g>
        <line x1={cx} y1={0} x2={cx} y2={by} stroke={stroke} strokeWidth={sw} />
        <line x1={cx} y1={by + s} x2={cx} y2={h} stroke={stroke} strokeWidth={sw} />
        <rect
          x={bx}
          y={by}
          width={s}
          height={s}
          fill={open ? '#FEE2E2' : '#FFFFFF'}
          stroke={open ? '#DC2626' : stroke}
          strokeWidth={sw}
        />
        {/* Arrow inside box */}
        <line x1={cx} y1={by + 4} x2={cx} y2={by + s - 4} stroke={open ? '#DC2626' : stroke} strokeWidth={1.5} />
        <polygon points={`${cx},${by + s - 3} ${cx - 4},${by + s - 10} ${cx + 4},${by + s - 10}`} fill={open ? '#DC2626' : stroke} />
        {/* Pilot dashed line */}
        <path
          d={`M ${cx} ${by - 4} L ${bx - 8} ${by - 4} L ${bx - 8} ${cy} L ${bx} ${cy}`}
          fill="none"
          stroke={stroke}
          strokeWidth={1.2}
          strokeDasharray="3 2"
        />
        {/* Spring on right */}
        <path d={buildSpringPath(bx + s, bx + s + 12, cy, 5, 3)} fill="none" stroke={stroke} strokeWidth={1.2} />
      </g>
    );
  }

  // ---------- PRESSURE REDUCER / FRL ----------
  if (type === 'pressure_reducer' || type === 'air_service_unit') {
    const s = Math.min(w, h) * 0.54;
    const bx = cx - s / 2;
    const by = cy - s / 2;
    return (
      <g>
        <line x1={0} y1={cy} x2={bx} y2={cy} stroke={stroke} strokeWidth={sw} />
        <line x1={bx + s} y1={cy} x2={w} y2={cy} stroke={stroke} strokeWidth={sw} />
        <rect x={bx} y={by} width={s} height={s} fill="#FFFFFF" stroke={stroke} strokeWidth={sw} />
        <line x1={bx + 4} y1={cy} x2={bx + s - 4} y2={cy} stroke={stroke} strokeWidth={1.5} />
        <polygon points={`${bx + s - 3},${cy} ${bx + s - 10},${cy - 4} ${bx + s - 10},${cy + 4}`} fill={stroke} />
        {type === 'air_service_unit' && (
          <text x={cx} y={by + s - 4} textAnchor="middle" fontSize={8} fill="#475569" fontWeight={600}>
            FRL
          </text>
        )}
      </g>
    );
  }

  // ---------- THROTTLE / FLOW CONTROL ----------
  if (type === 'throttle' || type === 'one_way_flow_control') {
    const opening = Number(properties?.opening ?? 50);
    return (
      <g>
        <line x1={0} y1={cy} x2={w} y2={cy} stroke={stroke} strokeWidth={sw} />
        <path
          d={`M ${cx - 14} ${cy - 12} Q ${cx} ${cy - 3} ${cx + 14} ${cy - 12}`}
          fill="none"
          stroke={stroke}
          strokeWidth={sw}
        />
        <path
          d={`M ${cx - 14} ${cy + 12} Q ${cx} ${cy + 3} ${cx + 14} ${cy + 12}`}
          fill="none"
          stroke={stroke}
          strokeWidth={sw}
        />
        <line x1={cx - 10} y1={cy + 14} x2={cx + 10} y2={cy - 14} stroke={stroke} strokeWidth={1.4} />
        {!thumbnail && (
          <text x={cx} y={h - 4} textAnchor="middle" fontSize={9} fontFamily="IBM Plex Mono, monospace" fill="#475569">
            {opening}%
          </text>
        )}
      </g>
    );
  }

  // ---------- SHUTTLE (OR) / TWO-PRESSURE (AND) / QUICK EXHAUST ----------
  if (type === 'shuttle_valve' || type === 'two_pressure_valve' || type === 'quick_exhaust') {
    const label = type === 'shuttle_valve' ? 'OR' : type === 'two_pressure_valve' ? 'AND' : 'QE';
    return (
      <g>
        <line x1={0} y1={cy} x2={14} y2={cy} stroke={stroke} strokeWidth={sw} />
        <line x1={w - 14} y1={cy} x2={w} y2={cy} stroke={stroke} strokeWidth={sw} />
        <line x1={cx} y1={0} x2={cx} y2={12} stroke={stroke} strokeWidth={sw} />
        <rect x={14} y={12} width={w - 28} height={h - 24} rx={3} fill="#FFFFFF" stroke={stroke} strokeWidth={sw} />
        <text x={cx} y={cy + 4} textAnchor="middle" fontSize={11} fontWeight={700} fill={stroke}>
          {label}
        </text>
      </g>
    );
  }

  // ---------- PRESSURE GAUGE & SWITCH (ANIMATED NEEDLE!) ----------
  if (type === 'pressure_gauge' || type === 'bourdon_gauge' || type === 'pressure_switch') {
    const r = Math.min(w, h) * 0.36;
    const gcy = cy - 4;
    const maxRange = Number(properties?.range_max ?? 250);
    const reading = simState?.reading ?? 0;
    const frac = Math.max(0, Math.min(1, reading / Math.max(1, maxRange)));
    const angleDeg = -130 + frac * 260;
    const rad = ((angleDeg - 90) * Math.PI) / 180;
    const nx = cx + r * 0.72 * Math.cos(rad);
    const ny = gcy + r * 0.72 * Math.sin(rad);

    return (
      <g>
        <line x1={cx} y1={gcy + r} x2={cx} y2={h} stroke={stroke} strokeWidth={sw} />
        {type === 'pressure_switch' && (
          <line x1={cx} y1={0} x2={cx} y2={gcy - r} stroke={simState?.open ? STROKE_ACTUATED : stroke} strokeWidth={sw} />
        )}
        <circle
          cx={cx}
          cy={gcy}
          r={r}
          fill={simState?.open ? FILL_ACTUATED : '#FFFFFF'}
          stroke={stroke}
          strokeWidth={sw}
        />
        <line x1={cx} y1={gcy} x2={nx} y2={ny} stroke="#DC2626" strokeWidth={2} strokeLinecap="round" />
        <circle cx={cx} cy={gcy} r={2.5} fill={stroke} />
        {!thumbnail && (
          <text
            x={cx}
            y={gcy + r * 0.62}
            textAnchor="middle"
            fontSize={8}
            fontFamily="IBM Plex Mono, monospace"
            fill="#0F172A"
          >
            {reading.toFixed(0)}b
          </text>
        )}
      </g>
    );
  }

  // ---------- FLOW METER ----------
  if (type === 'flow_meter') {
    const r = Math.min(w, h) * 0.34;
    return (
      <g>
        <line x1={0} y1={cy} x2={cx - r} y2={cy} stroke={stroke} strokeWidth={sw} />
        <line x1={cx + r} y1={cy} x2={w} y2={cy} stroke={stroke} strokeWidth={sw} />
        <circle cx={cx} cy={cy} r={r} fill="#FFFFFF" stroke={stroke} strokeWidth={sw} />
        <text x={cx} y={cy + 3} textAnchor="middle" fontSize={10} fontWeight={700} fill={stroke}>
          Q
        </text>
      </g>
    );
  }

  // ---------- TANK / SILENCER / FILTER / ACCUMULATOR / COOLER ----------
  if (type === 'tank') {
    const tw = w * 0.64;
    const th = h * 0.44;
    const tx = cx - tw / 2;
    const ty = h * 0.42;
    return (
      <g>
        <line x1={cx} y1={0} x2={cx} y2={ty + th * 0.55} stroke={stroke} strokeWidth={sw} />
        <rect x={tx + 1} y={ty + th * 0.35} width={tw - 2} height={th * 0.65 - 1} fill="#BAE6FD" opacity={0.65} />
        <path
          d={`M ${tx} ${ty} L ${tx} ${ty + th} L ${tx + tw} ${ty + th} L ${tx + tw} ${ty}`}
          fill="none"
          stroke={stroke}
          strokeWidth={sw + 0.4}
        />
      </g>
    );
  }

  if (type === 'silencer') {
    return (
      <g>
        <line x1={cx} y1={0} x2={cx} y2={cy - 6} stroke={stroke} strokeWidth={sw} />
        <polygon points={`${cx},${cy - 6} ${cx - 12},${h - 6} ${cx + 12},${h - 6}`} fill="#FFFFFF" stroke={stroke} strokeWidth={sw} />
      </g>
    );
  }

  if (type === 'filter' || type === 'heat_exchanger') {
    const d = Math.min(w, h) * 0.34;
    return (
      <g>
        <line x1={0} y1={cy} x2={cx - d} y2={cy} stroke={stroke} strokeWidth={sw} />
        <line x1={cx + d} y1={cy} x2={w} y2={cy} stroke={stroke} strokeWidth={sw} />
        <polygon
          points={`${cx},${cy - d} ${cx + d},${cy} ${cx},${cy + d} ${cx - d},${cy}`}
          fill="#FFFFFF"
          stroke={stroke}
          strokeWidth={sw}
        />
        {type === 'filter' ? (
          <line x1={cx} y1={cy - d + 4} x2={cx} y2={cy + d - 4} stroke={stroke} strokeWidth={1.4} strokeDasharray="3 2" />
        ) : (
          <>
            <line x1={cx - d * 0.45} y1={cy - 4} x2={cx + d * 0.45} y2={cy - 4} stroke="#0284C7" strokeWidth={1.4} />
            <line x1={cx - d * 0.45} y1={cy + 4} x2={cx + d * 0.45} y2={cy + 4} stroke="#0284C7" strokeWidth={1.4} />
          </>
        )}
      </g>
    );
  }

  if (type === 'accumulator') {
    const rx = w * 0.28;
    const ry = h * 0.36;
    const acy = cy - 4;
    const charge = Math.max(0, Math.min(1, simState?.level ?? 0));
    const bladderY = acy + ry * (0.55 - charge * 1.1);
    return (
      <g>
        <line x1={cx} y1={acy + ry} x2={cx} y2={h} stroke={charge > 0.02 ? STROKE_ACTIVE : stroke} strokeWidth={sw} />
        <ellipse cx={cx} cy={acy} rx={rx} ry={ry} fill="#FFFFFF" stroke={stroke} strokeWidth={sw} />
        {charge > 0.02 && (
          <path
            d={`M ${cx - rx * 0.85} ${bladderY} L ${cx + rx * 0.85} ${bladderY} A ${rx * 0.9} ${ry * 0.9} 0 0 1 ${cx - rx * 0.85} ${bladderY} Z`}
            fill="#BAE6FD"
            opacity={0.75}
          />
        )}
        <path
          d={`M ${cx - rx + 2} ${bladderY} Q ${cx} ${bladderY + 6} ${cx + rx - 2} ${bladderY}`}
          fill="none"
          stroke={stroke}
          strokeWidth={1.3}
        />
        <text x={cx} y={acy - 6} textAnchor="middle" fontSize={9} fontWeight={600} fill="#475569">
          N₂
        </text>
      </g>
    );
  }

  // ---------- ELECTRICAL COMPONENTS ----------
  if (type === 'dc_supply' || type === 'battery') {
    const v = Number(properties?.voltage ?? (type === 'battery' ? 12 : 24));
    const on = properties?.running !== false;
    return (
      <g>
        <line x1={cx} y1={0} x2={cx} y2={cy - 7} stroke={on ? STROKE_ACTUATED : stroke} strokeWidth={sw} />
        <line x1={cx} y1={cy + 7} x2={cx} y2={h} stroke={stroke} strokeWidth={sw} />
        <line x1={cx - 14} y1={cy - 7} x2={cx + 14} y2={cy - 7} stroke={stroke} strokeWidth={2.2} />
        <line x1={cx - 8} y1={cy + 7} x2={cx + 8} y2={cy + 7} stroke={stroke} strokeWidth={3.2} />
        {!thumbnail && (
          <text x={w - 4} y={cy + 3} textAnchor="end" fontSize={9} fontFamily="IBM Plex Mono, monospace" fill="#B45309" fontWeight={600}>
            {v}V
          </text>
        )}
      </g>
    );
  }

  if (type === 'ground') {
    return (
      <g>
        <line x1={cx} y1={0} x2={cx} y2={cy} stroke={stroke} strokeWidth={sw} />
        <line x1={cx - 14} y1={cy} x2={cx + 14} y2={cy} stroke={stroke} strokeWidth={2} />
        <line x1={cx - 9} y1={cy + 6} x2={cx + 9} y2={cy + 6} stroke={stroke} strokeWidth={1.8} />
        <line x1={cx - 4} y1={cy + 12} x2={cx + 4} y2={cy + 12} stroke={stroke} strokeWidth={1.6} />
      </g>
    );
  }

  if (
    type === 'switch_toggle' ||
    type === 'switch_push' ||
    type === 'switch_push_nc' ||
    type === 'estop_nc' ||
    type === 'limit_switch_no' ||
    type === 'limit_switch_nc' ||
    type === 'relay_contact_no' ||
    type === 'relay_contact_nc'
  ) {
    const isRelayContact = type === 'relay_contact_no' || type === 'relay_contact_nc';
    const isLimitSwitch = type === 'limit_switch_no' || type === 'limit_switch_nc';
    const isEstop = type === 'estop_nc';
    const closed =
      isRelayContact || isLimitSwitch
        ? simState?.actuated !== undefined
          ? Boolean(simState.actuated)
          : type === 'relay_contact_nc' || type === 'limit_switch_nc'
        : type === 'switch_push_nc' || isEstop
          ? !Boolean(properties?.actuated)
          : Boolean(properties?.actuated);
    const sensorTripped = isLimitSwitch && Boolean(simState?.open);

    return (
      <g>
        <line x1={0} y1={cy} x2={w * 0.28} y2={cy} stroke={stroke} strokeWidth={sw} />
        <line x1={w * 0.72} y1={cy} x2={w} y2={cy} stroke={stroke} strokeWidth={sw} />
        <circle cx={w * 0.28} cy={cy} r={3} fill="#FFFFFF" stroke={stroke} strokeWidth={1.6} />
        <circle cx={w * 0.72} cy={cy} r={3} fill="#FFFFFF" stroke={stroke} strokeWidth={1.6} />
        {/* Contact blade */}
        <line
          x1={w * 0.28}
          y1={cy}
          x2={w * 0.72}
          y2={closed ? cy : cy - 12}
          stroke={isEstop && !closed ? '#DC2626' : closed ? STROKE_ACTUATED : stroke}
          strokeWidth={2.2}
          strokeLinecap="round"
        />
        {(type === 'switch_push' || type === 'switch_push_nc') && (
          <line x1={cx} y1={cy - 18} x2={cx} y2={closed ? cy - 2 : cy - 8} stroke="#64748B" strokeWidth={1.3} strokeDasharray="2 2" />
        )}
        {/* Red mushroom actuator cap for E-Stop NC */}
        {isEstop && (
          <g>
            <line x1={cx} y1={cy - 14} x2={cx} y2={closed ? cy - 2 : cy - 7} stroke="#DC2626" strokeWidth={1.6} />
            <path
              d={`M ${cx - 11} ${cy - 13} A 11 8 0 0 1 ${cx + 11} ${cy - 13} Z`}
              fill={closed ? '#EF4444' : '#991B1B'}
              stroke="#7F1D1D"
              strokeWidth={1.2}
            />
          </g>
        )}
        {/* Magnetic Reed / Limit Switch diamond badge + live emerald trigger LED */}
        {isLimitSwitch && (
          <g>
            <polygon
              points={`${cx},${cy - 17} ${cx + 6},${cy - 11} ${cx},${cy - 5} ${cx - 6},${cy - 11}`}
              fill={sensorTripped ? '#10B981' : '#FFFFFF'}
              stroke={sensorTripped ? '#047857' : stroke}
              strokeWidth={1.2}
            />
            {!thumbnail && (
              <text
                x={cx}
                y={cy + 14}
                textAnchor="middle"
                fontSize={9}
                fontFamily="IBM Plex Mono, monospace"
                fontWeight={700}
                fill={sensorTripped ? '#047857' : '#475569'}
              >
                {String(properties?.tag ?? (type === 'limit_switch_nc' ? 'a0' : 'a1'))}
              </text>
            )}
          </g>
        )}
        {isRelayContact && !thumbnail && (
          <text x={cx} y={cy - 14} textAnchor="middle" fontSize={9} fontFamily="IBM Plex Mono, monospace" fontWeight={700} fill={closed ? STROKE_ACTUATED : '#475569'}>
            {String(properties?.tag ?? 'K1')}
          </text>
        )}
      </g>
    );
  }

  // ---------- IEC +24V & 0V HORIZONTAL POWER RAILS ----------
  if (type === 'rail_24v' || type === 'rail_0v') {
    const is24 = type === 'rail_24v';
    const busY = is24 ? h * 0.42 : h * 0.58;
    const railColor = is24 ? '#DC2626' : '#2563EB';
    const taps = [0.14, 0.38, 0.62, 0.86];
    return (
      <g>
        <line x1={6} y1={busY} x2={w - 6} y2={busY} stroke={railColor} strokeWidth={3.2} strokeLinecap="round" />
        {taps.map((frac, idx) => (
          <g key={idx}>
            <line
              x1={w * frac}
              y1={busY}
              x2={w * frac}
              y2={is24 ? h : 0}
              stroke={railColor}
              strokeWidth={1.6}
            />
            <circle cx={w * frac} cy={busY} r={2.8} fill={railColor} />
          </g>
        ))}
        {!thumbnail && (
          <text
            x={10}
            y={is24 ? busY - 5 : busY + 11}
            fontSize={9.5}
            fontWeight={700}
            fontFamily="IBM Plex Mono, monospace"
            fill={railColor}
          >
            {is24 ? `+${Number(properties?.voltage ?? 24)}V BUS` : '0V RETURN BUS'}
          </text>
        )}
      </g>
    );
  }

  if (type === 'lamp') {
    const r = Math.min(w, h) * 0.3;
    const on = Boolean(simState?.energized);
    return (
      <g>
        <line x1={0} y1={cy} x2={cx - r} y2={cy} stroke={stroke} strokeWidth={sw} />
        <line x1={cx + r} y1={cy} x2={w} y2={cy} stroke={stroke} strokeWidth={sw} />
        <circle
          cx={cx}
          cy={cy}
          r={r}
          fill={on ? '#FDE047' : '#FFFFFF'}
          stroke={on ? '#CA8A04' : stroke}
          strokeWidth={sw}
        />
        <line x1={cx - r * 0.65} y1={cy - r * 0.65} x2={cx + r * 0.65} y2={cy + r * 0.65} stroke={stroke} strokeWidth={1.4} />
        <line x1={cx + r * 0.65} y1={cy - r * 0.65} x2={cx - r * 0.65} y2={cy + r * 0.65} stroke={stroke} strokeWidth={1.4} />
      </g>
    );
  }

  if (type === 'solenoid' || type === 'relay' || type === 'fuse') {
    const on = Boolean(simState?.energized);
    const blown = Boolean(simState?.blown);
    const bw = w * 0.56;
    const bh = h * 0.52;
    return (
      <g>
        <line x1={0} y1={cy} x2={cx - bw / 2} y2={cy} stroke={stroke} strokeWidth={sw} />
        <line x1={cx + bw / 2} y1={cy} x2={w} y2={cy} stroke={stroke} strokeWidth={sw} />
        <rect
          x={cx - bw / 2}
          y={cy - bh / 2}
          width={bw}
          height={bh}
          fill={blown ? '#FEE2E2' : on ? FILL_ACTUATED : '#FFFFFF'}
          stroke={blown ? '#DC2626' : on ? STROKE_ACTUATED : stroke}
          strokeWidth={sw}
        />
        {type === 'solenoid' && (
          <>
            <line x1={cx - bw / 2 + 4} y1={cy + bh / 2 - 4} x2={cx + bw / 2 - 4} y2={cy - bh / 2 + 4} stroke={stroke} strokeWidth={1.3} opacity={0.45} />
            {!thumbnail && (
              <text x={cx} y={cy + 3.5} textAnchor="middle" fontSize={9.5} fontFamily="IBM Plex Mono, monospace" fontWeight={700} fill={on ? '#92400E' : stroke}>
                {String(properties?.tag ?? 'Y1')}
              </text>
            )}
          </>
        )}
        {type === 'relay' && (
          <text x={cx} y={cy + 4} textAnchor="middle" fontSize={10} fontWeight={700} fill={stroke}>
            {String(properties?.tag ?? 'K1')}
          </text>
        )}
        {type === 'fuse' &&
          (blown ? (
            <>
              <line x1={cx - bw / 2} y1={cy} x2={cx - 4} y2={cy} stroke="#DC2626" strokeWidth={1.6} />
              <line x1={cx + 4} y1={cy} x2={cx + bw / 2} y2={cy} stroke="#DC2626" strokeWidth={1.6} />
            </>
          ) : (
            <line x1={cx - bw / 2} y1={cy} x2={cx + bw / 2} y2={cy} stroke={stroke} strokeWidth={1.4} />
          ))}
      </g>
    );
  }

  // ---------- COMPACT INDUSTRIAL PLC (8 DI / 8 DO) ----------
  if (type === 'plc_8i8o') {
    const powered = simState?.energized !== false;
    const padX = 10;
    const padY = 12;
    const bw = w - padX * 2;
    const bh = h - padY * 2;
    return (
      <g>
        {/* Power terminal stems */}
        <line x1={0} y1={h * 0.3} x2={padX} y2={h * 0.3} stroke="#DC2626" strokeWidth={sw} />
        <line x1={0} y1={h * 0.7} x2={padX} y2={h * 0.7} stroke="#2563EB" strokeWidth={sw} />

        {/* Chassis body */}
        <rect
          x={padX}
          y={padY}
          width={bw}
          height={bh}
          rx={4}
          fill="#F8FAFC"
          stroke={stroke}
          strokeWidth={sw}
        />
        {/* Header stripe */}
        <rect x={padX + 1} y={padY + 1} width={bw - 2} height={bh * 0.34} rx={3} fill="#1E293B" />

        {/* Input stems + live LEDs (I0.0..I0.7) */}
        {PLC_INPUT_PORTS.map((lbl, idx) => {
          const px = w * (0.1 + idx * (0.8 / 7));
          const active = Boolean(simState?.plcInputs?.[lbl]);
          return (
            <g key={lbl}>
              <line x1={px} y1={0} x2={px} y2={padY} stroke={active ? '#059669' : stroke} strokeWidth={1.4} />
              <circle
                cx={px}
                cy={padY + 12}
                r={thumbnail ? 2 : 3.2}
                fill={active ? '#10B981' : '#475569'}
                stroke="#0F172A"
                strokeWidth={0.8}
              />
            </g>
          );
        })}

        {/* Output stems + live LEDs (Q0.0..Q0.7) */}
        {PLC_OUTPUT_PORTS.map((lbl, idx) => {
          const px = w * (0.1 + idx * (0.8 / 7));
          const active = Boolean(simState?.plcOutputs?.[lbl]);
          return (
            <g key={lbl}>
              <line x1={px} y1={padY + bh} x2={px} y2={h} stroke={active ? '#D97706' : stroke} strokeWidth={1.4} />
              <circle
                cx={px}
                cy={padY + bh - 12}
                r={thumbnail ? 2 : 3.2}
                fill={active ? '#F59E0B' : '#CBD5E1'}
                stroke="#475569"
                strokeWidth={0.8}
              />
            </g>
          );
        })}

        {!thumbnail && (
          <>
            <circle cx={padX + 12} cy={cy + 2} r={3.5} fill={powered ? '#10B981' : '#94A3B8'} />
            <text
              x={cx}
              y={cy + 5}
              textAnchor="middle"
              fontSize={10.5}
              fontWeight={700}
              fontFamily="IBM Plex Mono, monospace"
              fill="#0F172A"
            >
              PLC 8I/8O · RUN
            </text>
          </>
        )}
      </g>
    );
  }

  // ---------- DIGITAL LOGIC & CONTROLLERS ----------
  const logicLabels: Record<string, string> = {
    and_gate: '&',
    or_gate: '≥1',
    not_gate: '1',
    nand_gate: '&',
    nor_gate: '≥1',
    xor_gate: '=1',
    timer: 'TON',
    sr_latch: 'SR',
    plc: 'PLC',
  };

  if (type in logicLabels) {
    const out = Boolean(simState?.logicOut);
    const negated = type === 'not_gate' || type === 'nand_gate' || type === 'nor_gate';
    const bx = w * 0.18;
    const bw = w * 0.64;
    const by = h * 0.14;
    const bh = h * 0.72;
    return (
      <g>
        {/* Input stems */}
        {type === 'not_gate' || type === 'timer' ? (
          <line x1={0} y1={cy} x2={bx} y2={cy} stroke={stroke} strokeWidth={sw} />
        ) : (
          <>
            <line x1={0} y1={h * 0.3} x2={bx} y2={h * 0.3} stroke={stroke} strokeWidth={sw} />
            <line x1={0} y1={h * 0.7} x2={bx} y2={h * 0.7} stroke={stroke} strokeWidth={sw} />
          </>
        )}
        {/* Output stems */}
        {type === 'plc' ? (
          <>
            <line x1={bx + bw} y1={h * 0.3} x2={w} y2={h * 0.3} stroke={out ? '#059669' : stroke} strokeWidth={sw} />
            <line x1={bx + bw} y1={h * 0.7} x2={w} y2={h * 0.7} stroke={!out ? '#059669' : stroke} strokeWidth={sw} />
          </>
        ) : (
          <line x1={bx + bw} y1={cy} x2={w} y2={cy} stroke={out ? '#059669' : stroke} strokeWidth={sw} />
        )}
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
        {negated && <circle cx={bx + bw + 3.5} cy={cy} r={3.5} fill="#FFFFFF" stroke={stroke} strokeWidth={1.5} />}
        <text x={cx} y={cy + 4} textAnchor="middle" fontSize={12} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill={stroke}>
          {logicLabels[type]}
        </text>
      </g>
    );
  }

  // Fallback box
  return (
    <g>
      <rect x={4} y={4} width={w - 8} height={h - 8} rx={4} fill="#FFFFFF" stroke={stroke} strokeWidth={sw} />
      <text x={cx} y={cy + 4} textAnchor="middle" fontSize={10} fill={stroke}>
        {type.slice(0, 8)}
      </text>
    </g>
  );
};

function buildSpringPath(x1: number, x2: number, cy: number, amp: number, coils: number): string {
  const len = Math.max(4, x2 - x1);
  const step = len / (coils * 2);
  let d = `M ${x1} ${cy}`;
  for (let i = 1; i <= coils * 2 - 1; i++) {
    const px = x1 + i * step;
    const py = i % 2 === 1 ? cy - amp : cy + amp;
    d += ` L ${px.toFixed(1)} ${py.toFixed(1)}`;
  }
  d += ` L ${x2} ${cy}`;
  return d;
}

function renderValveCellArrows(
  type: string,
  cellIdx: number,
  bx: number,
  by: number,
  cw: number,
  ch: number,
  stroke: string
) {
  const xL = bx + cw * 0.28;
  const xR = bx + cw * 0.72;
  const xM = bx + cw * 0.5;
  const yT = by + 4;
  const yB = by + ch - 4;

  // Center-closed cell for 4/3 or 5/3
  if ((type === 'valve_4_3' || type === 'valve_5_3') && cellIdx === 1) {
    return (
      <g stroke={stroke} strokeWidth={1.4}>
        <line x1={xL} y1={yT} x2={xL} y2={yT + 6} />
        <line x1={xL - 3} y1={yT + 6} x2={xL + 3} y2={yT + 6} />
        <line x1={xR} y1={yT} x2={xR} y2={yT + 6} />
        <line x1={xR - 3} y1={yT + 6} x2={xR + 3} y2={yT + 6} />
        <line x1={xL} y1={yB} x2={xL} y2={yB - 6} />
        <line x1={xL - 3} y1={yB - 6} x2={xL + 3} y2={yB - 6} />
        <line x1={xR} y1={yB} x2={xR} y2={yB - 6} />
        <line x1={xR - 3} y1={yB - 6} x2={xR + 3} y2={yB - 6} />
      </g>
    );
  }

  // Parallel flow (P->A, B->T) on left cell (actuated)
  if (cellIdx === 0) {
    if (type === 'valve_2_2' || type === 'valve_3_2' || type === 'valve_3_2_unloaded') {
      return (
        <g stroke={stroke} strokeWidth={1.4}>
          <line x1={xM} y1={yB} x2={xM} y2={yT} />
          <polygon points={`${xM},${yT} ${xM - 3},${yT + 6} ${xM + 3},${yT + 6}`} fill={stroke} />
        </g>
      );
    }
    return (
      <g stroke={stroke} strokeWidth={1.4}>
        <line x1={xL} y1={yB} x2={xL} y2={yT} />
        <polygon points={`${xL},${yT} ${xL - 2.5},${yT + 5} ${xL + 2.5},${yT + 5}`} fill={stroke} />
        <line x1={xR} y1={yT} x2={xR} y2={yB} />
        <polygon points={`${xR},${yB} ${xR - 2.5},${yB - 5} ${xR + 2.5},${yB - 5}`} fill={stroke} />
      </g>
    );
  }

  // Right cell: blocked (2/2), vent (3/2), or crossed (4/2, 4/3, 5/2, 5/3)
  if (type === 'valve_2_2') {
    return (
      <g stroke={stroke} strokeWidth={1.4}>
        <line x1={xM} y1={yT} x2={xM} y2={yT + 6} />
        <line x1={xM - 4} y1={yT + 6} x2={xM + 4} y2={yT + 6} />
        <line x1={xM} y1={yB} x2={xM} y2={yB - 6} />
        <line x1={xM - 4} y1={yB - 6} x2={xM + 4} y2={yB - 6} />
      </g>
    );
  }
  if (type === 'valve_3_2' || type === 'valve_3_2_unloaded') {
    return (
      <g stroke={stroke} strokeWidth={1.4}>
        <line x1={xL} y1={yB} x2={xL} y2={yB - 6} />
        <line x1={xL - 3} y1={yB - 6} x2={xL + 3} y2={yB - 6} />
        <line x1={xM} y1={yT} x2={xR} y2={yB} />
        <polygon points={`${xR},${yB} ${xR - 5},${yB - 4} ${xR - 1},${yB - 6}`} fill={stroke} />
      </g>
    );
  }

  // Crossed arrows (P->B, A->T)
  return (
    <g stroke={stroke} strokeWidth={1.4}>
      <line x1={xL} y1={yB} x2={xR} y2={yT} />
      <polygon points={`${xR},${yT} ${xR - 5},${yT + 3} ${xR - 2},${yT + 6}`} fill={stroke} />
      <line x1={xL} y1={yT} x2={xR} y2={yB} />
      <polygon points={`${xR},${yB} ${xR - 5},${yB - 3} ${xR - 2},${yB - 6}`} fill={stroke} />
    </g>
  );
}
