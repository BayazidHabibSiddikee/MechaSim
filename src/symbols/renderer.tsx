import React, { useId } from 'react';
import { ComponentSimState } from '../types/circuit';
import {
  PLC_16_INPUT_PORTS,
  PLC_16_OUTPUT_PORTS,
  PLC_INPUT_PORTS,
  PLC_OUTPUT_PORTS,
} from '../engine/plcEngine';
import { MCU_BOARD_SPECS, McuBoardType, isMcuBoardType } from '../engine/mcuEngine';
import {
  ValveOperatorType,
  ValveRightOperatorType,
  resolveValveOperators,
  SERVO_TYPES,
  EXTRA_3WIRE_SENSOR_TYPES,
  SYMBOL_MAP,
} from './catalog';
import { renderMultisimSymbol } from './multisimRenderer';
import { renderIsoFluidSymbol } from './isoFluidRenderer';
import { renderDigitalIcSymbol } from './digitalIcRenderer';
import { getExpandedFluidGlyphInfo, getExpandedSmdPackageInfo } from './expandedCatalog';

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

const SymbolGraphicBody: React.FC<SymbolRendererProps> = ({
  type,
  width: w,
  height: h,
  simState,
  properties,
  selected,
  thumbnail = false,
}) => {
  const uid = useId();
  const sw = thumbnail ? 2 : 1.7;
  const stroke = selected ? STROKE_ACTIVE : STROKE;
  const cx = w / 2;
  const cy = h / 2;

  // ---------- ANNOTATIONS (STICKY NOTES & FREE-TEXT LABELS) ----------
  if (type === 'sticky_note') {
    const title = String(properties?.title ?? 'Note');
    const text = String(properties?.text ?? 'Document circuit section or safety warning here.');
    const noteColor = String(properties?.note_color ?? 'amber');
    const bgFill =
      noteColor === 'yellow'
        ? '#FEF08A'
        : noteColor === 'cyan'
        ? '#CFFAFE'
        : noteColor === 'emerald'
        ? '#D1FAE5'
        : noteColor === 'rose'
        ? '#FFE4E6'
        : '#FDE68A';
    const borderCol =
      noteColor === 'yellow'
        ? '#CA8A04'
        : noteColor === 'cyan'
        ? '#0891B2'
        : noteColor === 'emerald'
        ? '#059669'
        : noteColor === 'rose'
        ? '#E11D48'
        : '#D97706';
    const textCol = '#1E293B';

    return (
      <g>
        <rect
          x={0}
          y={0}
          width={w}
          height={h}
          rx={4}
          fill={bgFill}
          stroke={borderCol}
          strokeWidth={1.5}
        />
        <path d={`M ${w - 18} 0 L ${w} 18 L ${w - 18} 18 Z`} fill="#FCD34D" stroke={borderCol} strokeWidth={1} />
        <text
          x={10}
          y={18}
          fontSize={11}
          fontWeight={700}
          fill={textCol}
          fontFamily="Plus Jakarta Sans, sans-serif"
        >
          {title}
        </text>
        <line x1={8} y1={24} x2={w - 8} y2={24} stroke={borderCol} strokeWidth={0.75} opacity={0.4} />
        <foreignObject x={8} y={28} width={w - 16} height={h - 34}>
          <div
            style={{
              fontSize: '10px',
              fontFamily: 'Plus Jakarta Sans, sans-serif',
              color: textCol,
              lineHeight: '1.35',
              overflow: 'hidden',
              wordBreak: 'break-word',
              whiteSpace: 'pre-wrap',
            }}
          >
            {text}
          </div>
        </foreignObject>
      </g>
    );
  }

  if (type === 'text_label') {
    const text = String(properties?.text ?? 'Circuit Section Title');
    const fontSize = Number(properties?.font_size ?? 14);
    const textColor = String(properties?.text_color ?? '#E2E8F0');

    return (
      <g>
        <rect
          x={0}
          y={0}
          width={w}
          height={h}
          rx={3}
          fill="rgba(15, 23, 42, 0.75)"
          stroke="#334155"
          strokeWidth={1}
        />
        <text
          x={10}
          y={h / 2 + fontSize * 0.35}
          fontSize={fontSize}
          fontWeight={600}
          fill={textColor}
          fontFamily="Plus Jakarta Sans, sans-serif"
        >
          {text}
        </text>
      </g>
    );
  }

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
    const shaftEnd = Math.min(w - 2, cx + r + 8);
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
            <circle cx={cx - r * 0.28} cy={cy + r * 0.28} r={r * 0.22} fill="none" stroke={stroke} strokeWidth={1.2} />
            <circle cx={cx + r * 0.28} cy={cy + r * 0.28} r={r * 0.22} fill="none" stroke={stroke} strokeWidth={1.2} />
          </>
        )}
        {type === 'pump_vane' && (
          <>
            <circle cx={cx} cy={cy + r * 0.26} r={r * 0.18} fill="none" stroke={stroke} strokeWidth={1.1} />
            <line x1={cx - r * 0.46} y1={cy + r * 0.26} x2={cx + r * 0.46} y2={cy + r * 0.26} stroke={stroke} strokeWidth={1.1} />
            <line x1={cx} y1={cy + r * 0.02} x2={cx} y2={cy + r * 0.56} stroke={stroke} strokeWidth={1.1} />
          </>
        )}
        {type === 'piston_pump' && (
          <>
            <rect x={cx - r * 0.36} y={cy + r * 0.12} width={r * 0.26} height={r * 0.34} fill="none" stroke={stroke} strokeWidth={1.1} />
            <rect x={cx + r * 0.1} y={cy + r * 0.12} width={r * 0.26} height={r * 0.34} fill="none" stroke={stroke} strokeWidth={1.1} />
          </>
        )}
        {type === 'variable_pump' && (
          <>
            <line
              x1={cx - r * 1.08}
              y1={cy + r * 0.96}
              x2={cx + r * 1.08}
              y2={cy - r * 0.96}
              stroke={stroke}
              strokeWidth={1.4}
            />
            <polygon
              points={`${cx + r * 1.15},${cy - r * 1.02} ${cx + r * 0.72},${cy - r * 0.92} ${cx + r * 0.98},${cy - r * 0.62}`}
              fill={stroke}
            />
          </>
        )}
        {/* Drive shaft lines */}
        <line x1={cx + r} y1={cy - 3} x2={shaftEnd} y2={cy - 3} stroke={stroke} strokeWidth={1.3} />
        <line x1={cx + r} y1={cy + 3} x2={shaftEnd} y2={cy + 3} stroke={stroke} strokeWidth={1.3} />
      </g>
    );
  }

  if (type === 'hydraulic_power_unit') {
    const r = Math.min(w, h) * 0.22;
    const px = w * 0.34;
    const txL = w * 0.6;
    const txR = w * 0.86;
    const txM = (txL + txR) / 2;
    const isActive = properties?.running !== false && (simState?.reading ?? 0) > 0;
    return (
      <g>
        <rect
          x={6}
          y={8}
          width={w - 12}
          height={h - 16}
          rx={3}
          fill={isActive ? '#F0F9FF' : '#FFFFFF'}
          stroke={stroke}
          strokeWidth={1.2}
          strokeDasharray="4 2"
        />
        {/* Internal piping connecting top P port to pump outlet and bottom T port to pump suction & tank */}
        <path
          d={`M ${cx} 0 L ${cx} 12 L ${px} 12 L ${px} ${cy - r}`}
          fill="none"
          stroke={isActive ? STROKE_ACTIVE : stroke}
          strokeWidth={sw}
        />
        <path
          d={`M ${px} ${cy + r} L ${px} ${h - 12} L ${cx} ${h - 12} L ${cx} ${h}`}
          fill="none"
          stroke={stroke}
          strokeWidth={sw}
        />
        <path
          d={`M ${cx} ${h - 12} L ${txM} ${h - 12} L ${txM} ${cy + 8}`}
          fill="none"
          stroke={stroke}
          strokeWidth={1.3}
        />
        <circle cx={px} cy={cy} r={r} fill="#FFFFFF" stroke={stroke} strokeWidth={sw} />
        <polygon
          points={`${px},${cy - r + 2} ${px - r * 0.44},${cy + r * 0.08} ${px + r * 0.44},${cy + r * 0.08}`}
          fill={stroke}
        />
        {/* Integrated tank symbol */}
        <rect
          x={txL + 1}
          y={cy + 1}
          width={txR - txL - 2}
          height={9}
          fill="#BAE6FD"
          opacity={0.7}
        />
        <path
          d={`M ${txL} ${cy - 7} L ${txL} ${cy + 10} L ${txR} ${cy + 10} L ${txR} ${cy - 7}`}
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
    const isPlunger = type === 'plunger_cylinder';
    const isTelescopic = type === 'cylinder_telescopic';
    const pos = Math.max(0, Math.min(1, simState?.position ?? 0));
    const pA = simState?.pressureA ?? 0;
    const pB = simState?.pressureB ?? 0;

    // Barrel spans 0.06w..0.80w so both bottom Port A (0.25w) and Port B (0.75w) connect directly to it
    const barrelX = w * 0.06;
    const barrelY = h * 0.22;
    const barrelW = w * 0.74;
    const barrelH = h * 0.54;
    const pistonW = Math.max(6, barrelW * 0.1);
    const travel = barrelW - pistonW - 8;
    const pistonX = barrelX + 4 + pos * travel;
    const rodStartX = pistonX + pistonW;
    const maxRodEnd = w - 3;
    const rodEndX = Math.min(maxRodEnd, barrelX + barrelW + 5 + pos * (maxRodEnd - (barrelX + barrelW) - 5));
    const portAX = isPlunger ? w * 0.5 : w * 0.25;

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
              barrelH * 0.32,
              5
            )}
            fill="none"
            stroke="#64748B"
            strokeWidth={1.3}
          />
        )}

        {/* Piston & Extending Rod (with stepped telescopic sleeves for cylinder_telescopic) */}
        <rect
          x={pistonX}
          y={barrelY + 1.5}
          width={pistonW}
          height={barrelH - 3}
          fill={pos > 0.02 ? '#0284C7' : '#334155'}
        />
        {isTelescopic ? (
          <>
            <rect
              x={rodStartX}
              y={barrelY + barrelH * 0.24}
              width={Math.max(4, (rodEndX - rodStartX) * 0.58)}
              height={barrelH * 0.52}
              fill="#E2E8F0"
              stroke={stroke}
              strokeWidth={1.1}
            />
            <rect
              x={rodStartX + Math.max(4, (rodEndX - rodStartX) * 0.54)}
              y={barrelY + barrelH * 0.35}
              width={Math.max(4, (rodEndX - rodStartX) * 0.46)}
              height={barrelH * 0.3}
              fill="#CBD5E1"
              stroke={stroke}
              strokeWidth={1.1}
            />
          </>
        ) : (
          <rect
            x={rodStartX}
            y={barrelY + barrelH * 0.37}
            width={Math.max(4, rodEndX - rodStartX)}
            height={barrelH * 0.26}
            fill="#CBD5E1"
            stroke={stroke}
            strokeWidth={1.2}
          />
        )}
        {/* Rod end clevis cap */}
        <line
          x1={rodEndX}
          y1={barrelY + barrelH * 0.25}
          x2={rodEndX}
          y2={barrelY + barrelH * 0.75}
          stroke={stroke}
          strokeWidth={1.8}
          strokeLinecap="round"
        />

        {/* Cushion indicators */}
        {type === 'cylinder_cushioned' && (
          <>
            <rect x={barrelX + 2} y={barrelY + barrelH * 0.33} width={5} height={barrelH * 0.34} fill={stroke} />
            <rect x={barrelX + barrelW - 7} y={barrelY + barrelH * 0.33} width={5} height={barrelH * 0.34} fill={stroke} />
          </>
        )}

        {/* Port stems connecting directly to bottom of barrel */}
        <line
          x1={portAX}
          y1={barrelY + barrelH}
          x2={portAX}
          y2={h}
          stroke={pA > 0.5 ? STROKE_ACTIVE : stroke}
          strokeWidth={sw}
        />
        {!isPlunger && type !== 'pneu_cylinder_single' && (
          <line
            x1={w * 0.75}
            y1={barrelY + barrelH}
            x2={w * 0.75}
            y2={h}
            stroke={pB > 0.5 ? STROKE_ACTIVE : stroke}
            strokeWidth={sw}
          />
        )}

        {/* Cylinder stroke markers (a0 / a1) when cylinder has a tag */}
        {!thumbnail && properties?.tag && (
          <g>
            <line
              x1={barrelX}
              y1={barrelY - 6}
              x2={barrelX + barrelW}
              y2={barrelY - 6}
              stroke="#94A3B8"
              strokeWidth={0.9}
            />
            <line
              x1={barrelX + 4}
              y1={barrelY - 9}
              x2={barrelX + 4}
              y2={barrelY - 3}
              stroke={pos <= 0.08 ? '#059669' : '#64748B'}
              strokeWidth={1.3}
            />
            <line
              x1={barrelX + barrelW - 4}
              y1={barrelY - 9}
              x2={barrelX + barrelW - 4}
              y2={barrelY - 3}
              stroke={pos >= 0.92 ? '#059669' : '#64748B'}
              strokeWidth={1.3}
            />
            <text
              x={barrelX + 8}
              y={barrelY - 4}
              fontSize={7.5}
              fontFamily="IBM Plex Mono, monospace"
              fontWeight={700}
              fill={pos <= 0.08 ? '#059669' : '#64748B'}
            >
              a0
            </text>
            <text
              x={barrelX + barrelW - 8}
              y={barrelY - 4}
              textAnchor="end"
              fontSize={7.5}
              fontFamily="IBM Plex Mono, monospace"
              fontWeight={700}
              fill={pos >= 0.92 ? '#059669' : '#64748B'}
            >
              a1
            </text>
          </g>
        )}

        {/* Extension percentage micro readout cleanly centered without colliding with a0/a1 */}
        {!thumbnail && simState && (
          <text
            x={barrelX + barrelW / 2}
            y={barrelY - 4}
            textAnchor="middle"
            fontSize={8.5}
            fontWeight={600}
            fontFamily="IBM Plex Mono, monospace"
            fill="#334155"
            paintOrder="stroke"
            stroke="#F8FAFC"
            strokeWidth={2.5}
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

  // ---------- DIRECTIONAL VALVES (2/2, 3/2, 4/2, 4/3, 5/2, 5/2 Bistable, 5/2 Air Pilot, 5/3) ----------
  if (
    type === 'valve_2_2' ||
    type === 'valve_3_2' ||
    type === 'valve_3_2_unloaded' ||
    type === 'pneu_roller_valve_3_2' ||
    type === 'valve_4_2' ||
    type === 'valve_4_3' ||
    type === 'valve_5_2' ||
    type === 'valve_5_2_bistable' ||
    type === 'pneu_5_2_air_pilot' ||
    type === 'valve_5_3'
  ) {
    const ops = resolveValveOperators(type, properties);
    const is3Pos = ops.is3Pos;
    const boxCount = is3Pos ? 3 : 2;
    const vpos = simState?.valvePos ?? Number(properties?.valve_pos ?? (properties?.actuated ? 1 : 0));
    const actuated = vpos !== 0;

    const padX = w * 0.16;
    const padY = h * 0.16;
    const bodyW = w - padX * 2;
    const bodyH = h - padY * 2;
    const cellW = bodyW / boxCount;

    const activeIdx = is3Pos ? (vpos === 1 ? 0 : vpos === -1 ? 2 : 1) : vpos === 1 ? 0 : 1;
    const tagA = String(properties?.solenoid_a ?? '').trim();
    const tagB = String(properties?.solenoid_b ?? '').trim();
    const centerType = String(properties?.center_type ?? 'closed');
    const timerAcc = simState?.valveTimerAcc ?? 0;
    const timerPreset = simState?.valveTimerPreset ?? ops.timerDelayS;
    const timerActive = Boolean(simState?.valveTimerActive);

    return (
      <g>
        {/* Left operator (ISO 1219: solenoid, pushbutton, lever, detent, pedal, roller, idle roller, fluid pilot) */}
        {renderValveOperatorSymbol(ops.leftOp, 'left', 1, padX, cy, vpos === 1, stroke)}

        {/* Right operator / return (ISO 1219: spring, spring-center, detent, solenoid, pilot, roller, manual) */}
        {renderValveOperatorSymbol(ops.rightOp, 'right', padX + bodyW, w - 1, cy, vpos === -1, stroke)}

        {/* Solenoid / Tag micro-labels (Y1 / Y2) */}
        {!thumbnail && tagA && (ops.leftOp === 'solenoid' || ops.leftOp === 'solenoid_pilot' || ops.leftOp === 'pilot_fluid') && (
          <text
            x={Math.max(8, padX * 0.55)}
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
        {!thumbnail && (ops.hasRightActuator || ops.is3Pos) && tagB && (
          <text
            x={Math.min(w - 8, w - padX * 0.55)}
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

        {/* Optional Valve Timer Badge (TON / TOF) */}
        {!thumbnail && ops.timerMode !== 'none' && (
          <g>
            <rect
              x={cx - 22}
              y={padY - 12}
              width={44}
              height={11}
              rx={2}
              fill={timerActive ? '#FEF3C7' : '#F1F5F9'}
              stroke={timerActive ? '#D97706' : '#64748B'}
              strokeWidth={0.9}
            />
            <text
              x={cx}
              y={padY - 4}
              textAnchor="middle"
              fontSize={7.5}
              fontFamily="IBM Plex Mono, monospace"
              fontWeight={700}
              fill={timerActive ? '#B45309' : '#334155'}
            >
              {ops.timerMode === 'on_delay' ? 'TON' : 'TOF'} {timerActive ? `${timerAcc.toFixed(1)}s` : `${timerPreset.toFixed(1)}s`}
            </text>
          </g>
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
              {renderValveCellArrows(
                type === 'pneu_roller_valve_3_2'
                  ? 'valve_3_2'
                  : type === 'pneu_5_2_air_pilot'
                    ? 'valve_5_2'
                    : type,
                idx,
                bx,
                padY,
                cellW,
                bodyH,
                stroke,
                centerType
              )}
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
        {(type === 'valve_3_2' || type === 'valve_3_2_unloaded' || type === 'pneu_roller_valve_3_2') && (
          <>
            <line x1={cx} y1={0} x2={cx} y2={padY} stroke={stroke} strokeWidth={sw} />
            <line x1={w * 0.3} y1={padY + bodyH} x2={w * 0.3} y2={h} stroke={stroke} strokeWidth={sw} />
            <line x1={w * 0.7} y1={padY + bodyH} x2={w * 0.7} y2={h} stroke={stroke} strokeWidth={sw} />
            {type === 'pneu_roller_valve_3_2' && !thumbnail && (
              <text
                x={cx}
                y={padY - 3}
                textAnchor="middle"
                fontSize={7.2}
                fontFamily="IBM Plex Mono, monospace"
                fontWeight={700}
                fill={actuated ? '#B45309' : '#334155'}
              >
                CAM {Math.round(Number(properties?.trigger_pos ?? 0.95) * 100)}%
              </text>
            )}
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
        {(type === 'valve_5_2' ||
          type === 'valve_5_2_bistable' ||
          type === 'pneu_5_2_air_pilot' ||
          type === 'valve_5_3') && (
          <>
            <line x1={w * 0.3} y1={0} x2={w * 0.3} y2={padY} stroke={stroke} strokeWidth={sw} />
            <line x1={w * 0.7} y1={0} x2={w * 0.7} y2={padY} stroke={stroke} strokeWidth={sw} />
            <line x1={w * 0.2} y1={padY + bodyH} x2={w * 0.2} y2={h} stroke={stroke} strokeWidth={sw} />
            <line x1={w * 0.5} y1={padY + bodyH} x2={w * 0.5} y2={h} stroke={stroke} strokeWidth={sw} />
            <line x1={w * 0.8} y1={padY + bodyH} x2={w * 0.8} y2={h} stroke={stroke} strokeWidth={sw} />
            {type === 'pneu_5_2_air_pilot' && (
              <>
                <line
                  x1={0}
                  y1={cy}
                  x2={padX}
                  y2={cy}
                  stroke={(simState?.portPressures?.Z ?? 0) >= 1.5 ? STROKE_ACTUATED : stroke}
                  strokeWidth={1.3}
                  strokeDasharray="3 2"
                />
                <line
                  x1={padX + bodyW}
                  y1={cy}
                  x2={w}
                  y2={cy}
                  stroke={(simState?.portPressures?.Y ?? 0) >= 1.5 ? STROKE_ACTUATED : stroke}
                  strokeWidth={1.3}
                  strokeDasharray="3 2"
                />
                {!thumbnail && (
                  <>
                    <text x={8} y={cy - 9} fontSize={7.2} fontFamily="IBM Plex Mono, monospace" fontWeight={700} fill="#475569">
                      14
                    </text>
                    <text x={w - 14} y={cy - 9} fontSize={7.2} fontFamily="IBM Plex Mono, monospace" fontWeight={700} fill="#475569">
                      12
                    </text>
                  </>
                )}
              </>
            )}
          </>
        )}
      </g>
    );
  }

  // ---------- PNEUMATIC & HYDRAULIC TIME-DELAY VALVES / TIMERS (TON / TOF, NC / NO, ISO 1219) ----------
  if (
    type === 'time_delay_valve_nc' ||
    type === 'time_delay_valve_no' ||
    type === 'time_delay_valve_off_nc' ||
    type === 'pneu_timer' ||
    type === 'hyd_timer'
  ) {
    const isHyd = type === 'hyd_timer';
    const isNo =
      type === 'time_delay_valve_no' ||
      ((type === 'pneu_timer' || type === 'hyd_timer') && Boolean(properties?.normally_open));
    const isOffDelay =
      type === 'time_delay_valve_off_nc' ||
      ((type === 'pneu_timer' || type === 'hyd_timer') &&
        String(properties?.timer_mode ?? 'on_delay').toLowerCase() === 'off_delay');
    const vpos = simState?.valvePos ?? Number(properties?.valve_pos ?? (properties?.actuated ? 1 : 0));
    const actuated = vpos === 1;
    const padX = w * 0.24;
    const padY = h * 0.18;
    const bodyW = w - padX - w * 0.14;
    const bodyH = h - padY * 2;
    const cellW = bodyW / 2;
    const activeIdx = actuated ? 0 : 1;
    const timerAcc = simState?.valveTimerAcc ?? 0;
    const timerPreset = Math.max(0.05, simState?.valveTimerPreset ?? Number(properties?.delay_s ?? 2.0));
    const timerActive = Boolean(simState?.valveTimerActive);
    const fillRatio = Math.max(0, Math.min(1, timerAcc / timerPreset));
    const restFill = isHyd ? '#FEF3C7' : '#E0F2FE';
    const accentStroke = isHyd ? '#B45309' : STROKE_ACTUATED;
    const modeLabel = isHyd
      ? isOffDelay
        ? 'HYD TOF'
        : isNo
          ? 'HYD TON-NO'
          : 'HYD TON'
      : isOffDelay
        ? 'TOF'
        : isNo
          ? 'TON-NO'
          : 'TON-NC';

    return (
      <g>
        {/* Left pilot (X for hydraulic, Z for pneumatic) through integrated throttle + timer chamber */}
        <line
          x1={0}
          y1={cy}
          x2={6}
          y2={cy}
          stroke={timerActive || actuated ? accentStroke : stroke}
          strokeWidth={1.3}
          strokeDasharray="3 2"
        />
        {/* Mini throttle restriction + accumulator reservoir tank */}
        <circle
          cx={11}
          cy={cy - 6}
          r={3.5}
          fill={isHyd ? '#FEF3C7' : isOffDelay ? '#DBEAFE' : '#FFFFFF'}
          stroke={isHyd ? '#B45309' : stroke}
          strokeWidth={1.1}
        />
        <rect
          x={8}
          y={cy + 2}
          width={8}
          height={9}
          rx={2}
          fill={timerActive ? (isHyd ? '#FDE68A' : '#FEF3C7') : isHyd ? '#FFFBEB' : '#F1F5F9'}
          stroke={timerActive ? accentStroke : isHyd ? '#B45309' : stroke}
          strokeWidth={1.1}
        />
        {timerActive && (
          <rect
            x={9}
            y={cy + 10 - 7 * fillRatio}
            width={6}
            height={Math.max(1, 7 * fillRatio)}
            rx={1}
            fill={isHyd ? '#D97706' : '#0284C7'}
          />
        )}
        <line
          x1={6}
          y1={cy}
          x2={padX}
          y2={cy}
          stroke={timerActive || actuated ? accentStroke : stroke}
          strokeWidth={1.3}
          strokeDasharray="3 2"
        />
        {/* ISO pilot triangle: solid filled for hydraulic, hollow/accented for pneumatic */}
        <polygon
          points={`${padX},${cy} ${padX - 5.5},${cy - 3.2} ${padX - 5.5},${cy + 3.2}`}
          fill={isHyd ? (actuated ? '#B45309' : stroke) : actuated ? STROKE_ACTUATED : '#FFFFFF'}
          stroke={actuated ? accentStroke : stroke}
          strokeWidth={1}
        />

        {/* Right return spring */}
        <path d={buildSpringPath(padX + bodyW, w - 2, cy, 5.5, 3)} fill="none" stroke={stroke} strokeWidth={1.2} />

        {/* Spool cells (2-pos 3/2) */}
        {[0, 1].map((idx) => {
          const bx = padX + idx * cellW;
          const isActiveCell = idx === activeIdx;
          const cellMode = isNo ? (idx === 0 ? 1 : 0) : idx;
          return (
            <g key={idx}>
              <rect
                x={bx}
                y={padY}
                width={cellW}
                height={bodyH}
                fill={isActiveCell ? (actuated ? FILL_ACTUATED : restFill) : '#FFFFFF'}
                stroke={isActiveCell && actuated ? accentStroke : stroke}
                strokeWidth={sw}
              />
              {renderValveCellArrows('valve_3_2', cellMode, bx, padY, cellW, bodyH, stroke, 'closed')}
            </g>
          );
        })}

        {/* Port stems matching catalog offsets: A(top 0.5), P(bottom 0.3), T(bottom 0.7) */}
        <line x1={cx} y1={0} x2={cx} y2={padY} stroke={stroke} strokeWidth={sw} />
        <line x1={w * 0.3} y1={padY + bodyH} x2={w * 0.3} y2={h} stroke={stroke} strokeWidth={sw} />
        <line x1={w * 0.7} y1={padY + bodyH} x2={w * 0.7} y2={h} stroke={stroke} strokeWidth={sw} />

        {!thumbnail && (
          <text
            x={cx}
            y={padY - 3}
            textAnchor="middle"
            fontSize={7.3}
            fontFamily="IBM Plex Mono, monospace"
            fontWeight={700}
            fill={timerActive ? '#B45309' : isHyd ? '#92400E' : isOffDelay ? '#0369A1' : '#334155'}
          >
            {modeLabel} {timerActive ? `${timerAcc.toFixed(1)}/` : ''}{timerPreset.toFixed(1)}s
          </text>
        )}
      </g>
    );
  }

  // ---------- PNEUMATIC & HYDRAULIC PRESET COUNTERS (ISO 1219) ----------
  if (type === 'pneu_preset_counter' || type === 'hyd_counter') {
    const isHyd = type === 'hyd_counter';
    const preset = Math.max(1, Math.round(Number(properties?.preset_count ?? 3)));
    const rem = simState?.count !== undefined ? simState.count : preset;
    const done = rem === 0;
    const pilotThresh = Number(properties?.pilot_pressure ?? (isHyd ? 15 : 1.5));
    const countPilotP = isHyd ? (simState?.portPressures?.X ?? 0) : (simState?.portPressures?.Z ?? 0);
    const zHigh = countPilotP >= pilotThresh;
    const yHigh = (simState?.portPressures?.Y ?? 0) >= pilotThresh;
    const padX = w * 0.24;
    const padY = h * 0.22;
    const bodyW = w - padX - 8;
    const bodyH = h - padY * 2;
    const cellW = bodyW / 2;
    const activeIdx = done ? 0 : 1;
    const restFill = isHyd ? '#FEF3C7' : '#E0F2FE';
    const countAccent = isHyd ? '#B45309' : STROKE_ACTUATED;

    return (
      <g>
        {/* Outer ISO counter dashed enclosure */}
        <rect
          x={padX - 18}
          y={padY - 12}
          width={bodyW + 22}
          height={bodyH + 16}
          rx={3}
          fill={done ? '#ECFDF5' : isHyd ? '#FFFBEB' : '#F8FAFC'}
          stroke={done ? '#059669' : isHyd ? '#B45309' : '#64748B'}
          strokeWidth={1.1}
          strokeDasharray="3 2"
        />
        {/* Count (X for hydraulic, Z for pneumatic) & Reset (Y) pilot lines */}
        <line x1={0} y1={h * 0.3} x2={padX} y2={h * 0.3} stroke={zHigh ? countAccent : stroke} strokeWidth={1.3} strokeDasharray="3 2" />
        <polygon
          points={`${padX},${h * 0.3} ${padX - 5.5},${h * 0.3 - 2.8} ${padX - 5.5},${h * 0.3 + 2.8}`}
          fill={isHyd ? (zHigh ? countAccent : stroke) : zHigh ? STROKE_ACTUATED : '#FFFFFF'}
          stroke={zHigh ? countAccent : stroke}
          strokeWidth={1}
        />
        <line x1={0} y1={h * 0.72} x2={padX} y2={h * 0.72} stroke={yHigh ? '#DC2626' : stroke} strokeWidth={1.3} strokeDasharray="3 2" />
        <polygon
          points={`${padX},${h * 0.72} ${padX - 5.5},${h * 0.72 - 2.8} ${padX - 5.5},${h * 0.72 + 2.8}`}
          fill={isHyd ? (yHigh ? '#DC2626' : stroke) : yHigh ? '#DC2626' : '#FFFFFF'}
          stroke={yHigh ? '#DC2626' : stroke}
          strokeWidth={1}
        />

        {/* Integrated 3/2 spool body */}
        {[0, 1].map((idx) => {
          const bx = padX + idx * cellW;
          const isActiveCell = idx === activeIdx;
          return (
            <g key={idx}>
              <rect
                x={bx}
                y={padY}
                width={cellW}
                height={bodyH}
                fill={isActiveCell ? (done ? '#D1FAE5' : restFill) : '#FFFFFF'}
                stroke={isActiveCell && done ? '#059669' : stroke}
                strokeWidth={sw}
              />
              {renderValveCellArrows('valve_3_2', idx, bx, padY, cellW, bodyH, stroke, 'closed')}
            </g>
          );
        })}

        {/* Port stems: A(top 0.5), P(bottom 0.3), T(bottom 0.7) */}
        <line x1={cx} y1={0} x2={cx} y2={padY} stroke={stroke} strokeWidth={sw} />
        <line x1={w * 0.3} y1={padY + bodyH} x2={w * 0.3} y2={h} stroke={stroke} strokeWidth={sw} />
        <line x1={w * 0.7} y1={padY + bodyH} x2={w * 0.7} y2={h} stroke={stroke} strokeWidth={sw} />

        {/* Digital mechanical counter wheel badge */}
        <rect
          x={padX + 4}
          y={padY - 11}
          width={bodyW - 8}
          height={11}
          rx={2}
          fill={done ? '#059669' : isHyd ? '#78350F' : '#0F172A'}
        />
        <text
          x={padX + bodyW / 2}
          y={padY - 3}
          textAnchor="middle"
          fontSize={7.6}
          fontFamily="IBM Plex Mono, monospace"
          fontWeight={700}
          fill={done ? '#FFFFFF' : isHyd ? '#FDE68A' : '#38BDF8'}
        >
          {done ? `0/${preset} OUT` : `${isHyd ? 'H-CNT' : 'CNT'} ${rem}/${preset}`}
        </text>
      </g>
    );
  }

  // ---------- PNEUMATIC PULSE GENERATOR / OSCILLATOR ----------
  if (type === 'pneu_pulse_generator') {
    const vpos = simState?.valvePos ?? 0;
    const isHigh = vpos === 1;
    const running = Boolean(simState?.valveTimerActive);
    const periodS = Number(properties?.period_s ?? 1.2);
    const padX = w * 0.22;
    const padY = h * 0.2;
    const bodyW = w - padX - w * 0.14;
    const bodyH = h - padY * 2;
    const cellW = bodyW / 2;
    const activeIdx = isHigh ? 0 : 1;

    return (
      <g>
        {/* Left Z enable pilot + feedback oscillator loop */}
        <line x1={0} y1={cy} x2={padX} y2={cy} stroke={running ? '#0284C7' : stroke} strokeWidth={1.3} strokeDasharray="3 2" />
        {/* Square wave oscillator glyph */}
        <polyline
          points={`4,${cy - 4} 8,${cy - 4} 8,${cy - 10} 13,${cy - 10} 13,${cy - 4} 17,${cy - 4}`}
          fill="none"
          stroke={isHigh ? '#D97706' : '#0284C7'}
          strokeWidth={1.3}
        />
        <path d={buildSpringPath(padX + bodyW, w - 2, cy, 5, 3)} fill="none" stroke={stroke} strokeWidth={1.2} />

        {[0, 1].map((idx) => {
          const bx = padX + idx * cellW;
          const isActiveCell = idx === activeIdx;
          return (
            <g key={idx}>
              <rect
                x={bx}
                y={padY}
                width={cellW}
                height={bodyH}
                fill={isActiveCell ? (isHigh ? FILL_ACTUATED : '#E0F2FE') : '#FFFFFF'}
                stroke={isActiveCell && isHigh ? STROKE_ACTUATED : stroke}
                strokeWidth={sw}
              />
              {renderValveCellArrows('valve_3_2', idx, bx, padY, cellW, bodyH, stroke, 'closed')}
            </g>
          );
        })}

        <line x1={cx} y1={0} x2={cx} y2={padY} stroke={stroke} strokeWidth={sw} />
        <line x1={w * 0.3} y1={padY + bodyH} x2={w * 0.3} y2={h} stroke={stroke} strokeWidth={sw} />
        <line x1={w * 0.7} y1={padY + bodyH} x2={w * 0.7} y2={h} stroke={stroke} strokeWidth={sw} />

        {!thumbnail && (
          <text
            x={cx}
            y={padY - 3}
            textAnchor="middle"
            fontSize={7.5}
            fontFamily="IBM Plex Mono, monospace"
            fontWeight={700}
            fill={isHigh ? '#B45309' : running ? '#0369A1' : '#334155'}
          >
            CLK {periodS.toFixed(1)}s {isHigh ? 'HI' : 'LO'}
          </text>
        )}
      </g>
    );
  }

  // ---------- PNEUMATIC PRESSURE SEQUENCE VALVE (3/2 Pilot-Sensed) ----------
  if (type === 'pneu_sequence_valve') {
    const vpos = simState?.valvePos ?? 0;
    const isOpen = vpos === 1;
    const setP = Number(properties?.set_pressure ?? 4.5);
    const padX = w * 0.22;
    const padY = h * 0.2;
    const bodyW = w - padX - w * 0.16;
    const bodyH = h - padY * 2;
    const cellW = bodyW / 2;
    const activeIdx = isOpen ? 0 : 1;

    return (
      <g>
        <line x1={0} y1={cy} x2={padX} y2={cy} stroke={isOpen ? STROKE_ACTUATED : stroke} strokeWidth={1.3} strokeDasharray="3 2" />
        <polygon points={`${padX},${cy} ${padX - 5},${cy - 3} ${padX - 5},${cy + 3}`} fill={isOpen ? STROKE_ACTUATED : stroke} />
        {/* Adjustable spring on right */}
        <path d={buildSpringPath(padX + bodyW, w - 2, cy, 5.5, 3)} fill="none" stroke={stroke} strokeWidth={1.2} />
        <line x1={padX + bodyW + 2} y1={cy + 8} x2={w - 3} y2={cy - 8} stroke={stroke} strokeWidth={1.1} />

        {[0, 1].map((idx) => {
          const bx = padX + idx * cellW;
          const isActiveCell = idx === activeIdx;
          return (
            <g key={idx}>
              <rect
                x={bx}
                y={padY}
                width={cellW}
                height={bodyH}
                fill={isActiveCell ? (isOpen ? FILL_ACTUATED : '#E0F2FE') : '#FFFFFF'}
                stroke={isActiveCell && isOpen ? STROKE_ACTUATED : stroke}
                strokeWidth={sw}
              />
              {renderValveCellArrows('valve_3_2', idx, bx, padY, cellW, bodyH, stroke, 'closed')}
            </g>
          );
        })}

        <line x1={cx} y1={0} x2={cx} y2={padY} stroke={stroke} strokeWidth={sw} />
        <line x1={w * 0.3} y1={padY + bodyH} x2={w * 0.3} y2={h} stroke={stroke} strokeWidth={sw} />
        <line x1={w * 0.7} y1={padY + bodyH} x2={w * 0.7} y2={h} stroke={stroke} strokeWidth={sw} />

        {!thumbnail && (
          <text
            x={cx}
            y={padY - 3}
            textAnchor="middle"
            fontSize={7.5}
            fontFamily="IBM Plex Mono, monospace"
            fontWeight={700}
            fill={isOpen ? '#B45309' : '#334155'}
          >
            SEQ ≥{setP.toFixed(1)}b
          </text>
        )}
      </g>
    );
  }

  // ---------- COMPRESSED AIR RESERVOIR / RECEIVER TANK (ISO 1219) ----------
  if (type === 'pneu_air_reservoir') {
    const pBar = simState?.reading ?? simState?.pressureA ?? 0;
    const level = Math.max(0, Math.min(1, pBar / 10));
    const rx = 14;
    const bodyX = 12;
    const bodyY = 8;
    const bodyW = w - 24;
    const bodyH = h - 16;

    return (
      <g>
        <line x1={0} y1={cy} x2={bodyX} y2={cy} stroke={pBar > 0.5 ? STROKE_ACTIVE : stroke} strokeWidth={sw} />
        <line x1={bodyX + bodyW} y1={cy} x2={w} y2={cy} stroke={pBar > 0.5 ? STROKE_ACTIVE : stroke} strokeWidth={sw} />
        {/* Horizontal pressure vessel */}
        <rect
          x={bodyX}
          y={bodyY}
          width={bodyW}
          height={bodyH}
          rx={rx}
          fill="#FFFFFF"
          stroke={pBar > 0.5 ? STROKE_ACTIVE : stroke}
          strokeWidth={sw}
        />
        {/* Pressure charge fill indicator */}
        {level > 0.02 && (
          <rect
            x={bodyX + 2}
            y={bodyY + bodyH - 2 - (bodyH - 4) * level}
            width={bodyW - 4}
            height={(bodyH - 4) * level}
            rx={Math.min(rx - 2, ((bodyH - 4) * level) / 2)}
            fill="#BAE6FD"
            opacity={0.75}
          />
        )}
        {!thumbnail && (
          <text
            x={cx}
            y={cy + 3.5}
            textAnchor="middle"
            fontSize={9}
            fontFamily="IBM Plex Mono, monospace"
            fontWeight={700}
            fill={pBar > 0.5 ? '#0369A1' : '#334155'}
          >
            {pBar.toFixed(1)} bar
          </text>
        )}
      </g>
    );
  }

  // ---------- PNEUMATIC PRESSURE REGULATOR WITH GAUGE & RELIEF (ISO 1219) ----------
  if (type === 'pneu_pressure_regulator') {
    const pOut = simState?.reading ?? simState?.pressureB ?? 0;
    const setP = Number(properties?.set_pressure ?? 4.0);
    const boxSize = Math.min(w, h) * 0.5;
    const bx = cx - boxSize / 2;
    const by = cy - boxSize / 2 + 4;

    return (
      <g>
        <line x1={0} y1={cy} x2={bx} y2={cy} stroke={stroke} strokeWidth={sw} />
        <line x1={bx + boxSize} y1={cy} x2={w} y2={cy} stroke={pOut > 0.5 ? STROKE_ACTIVE : stroke} strokeWidth={sw} />
        {/* Secondary relief exhaust stem T */}
        <line x1={cx} y1={by + boxSize} x2={cx} y2={h} stroke={stroke} strokeWidth={sw} />
        <polygon points={`${cx},${h - 2} ${cx - 4},${h - 8} ${cx + 4},${h - 8}`} fill="#FFFFFF" stroke={stroke} strokeWidth={1.1} />

        {/* Regulator body square */}
        <rect x={bx} y={by} width={boxSize} height={boxSize} fill="#FFFFFF" stroke={stroke} strokeWidth={sw} />
        {/* Internal flow arrow */}
        <line x1={bx + 5} y1={by + boxSize / 2} x2={bx + boxSize - 5} y2={by + boxSize / 2} stroke={stroke} strokeWidth={1.4} />
        <polygon
          points={`${bx + boxSize - 4},${by + boxSize / 2} ${bx + boxSize - 10},${by + boxSize / 2 - 3.5} ${bx + boxSize - 10},${by + boxSize / 2 + 3.5}`}
          fill={stroke}
        />
        {/* Adjustable spring top + diagonal arrow */}
        <path d={buildSpringPath(cx - 8, cx + 8, by - 5, 3, 2)} fill="none" stroke={stroke} strokeWidth={1.1} />
        <line x1={bx - 3} y1={by + boxSize - 4} x2={bx + boxSize + 4} y2={by - 8} stroke={stroke} strokeWidth={1.1} />

        {/* Mini pressure gauge dial on outlet */}
        <circle cx={w - 14} cy={12} r={8} fill="#FFFFFF" stroke={pOut > 0.5 ? STROKE_ACTIVE : stroke} strokeWidth={1.2} />
        <line x1={w - 14} y1={12} x2={w - 10} y2={8} stroke="#0284C7" strokeWidth={1.3} />

        {!thumbnail && (
          <text
            x={bx + 2}
            y={12}
            fontSize={7.8}
            fontFamily="IBM Plex Mono, monospace"
            fontWeight={700}
            fill="#0369A1"
          >
            {setP.toFixed(1)}b
          </text>
        )}
      </g>
    );
  }

  // ---------- PNEUMATIC 4-PORT AIR DISTRIBUTION MANIFOLD ----------
  if (type === 'pneu_manifold') {
    const pBar = simState?.reading ?? simState?.pressureA ?? 0;
    const hot = pBar >= 0.5;
    const barY = h * 0.42;
    const barH = h * 0.44;

    return (
      <g>
        {/* Main manifold aluminum block */}
        <rect
          x={12}
          y={barY}
          width={w - 20}
          height={barH}
          rx={3}
          fill={hot ? '#E0F2FE' : '#F1F5F9'}
          stroke={hot ? STROKE_ACTIVE : stroke}
          strokeWidth={sw}
        />
        {/* Inlet P on left */}
        <line x1={0} y1={cy} x2={12} y2={cy} stroke={hot ? STROKE_ACTIVE : stroke} strokeWidth={sw} />
        {/* Internal gallery bus */}
        <line
          x1={16}
          y1={barY + barH / 2}
          x2={w - 14}
          y2={barY + barH / 2}
          stroke={hot ? '#0284C7' : '#64748B'}
          strokeWidth={2}
        />
        {/* 4 top outlet risers: A1(0.2), A2(0.4), A3(0.6), A4(0.8) */}
        {[0.2, 0.4, 0.6, 0.8].map((frac, idx) => (
          <g key={idx}>
            <line
              x1={w * frac}
              y1={0}
              x2={w * frac}
              y2={barY + barH / 2}
              stroke={hot ? STROKE_ACTIVE : stroke}
              strokeWidth={sw}
            />
            <circle cx={w * frac} cy={barY + barH / 2} r={2.3} fill={hot ? '#0284C7' : stroke} />
          </g>
        ))}
        {!thumbnail && (
          <text
            x={cx}
            y={h - 2}
            textAnchor="middle"
            fontSize={7.2}
            fontFamily="IBM Plex Mono, monospace"
            fontWeight={700}
            fill={hot ? '#0369A1' : '#475569'}
          >
            MANIFOLD {pBar.toFixed(1)}b
          </text>
        )}
      </g>
    );
  }

  // ---------- PNEUMATIC OPTICAL PRESSURE INDICATOR ----------
  if (type === 'pneu_indicator') {
    const pBar = simState?.reading ?? simState?.pressureA ?? 0;
    const isOn = Boolean(simState?.open);
    const colorKey = String(properties?.color ?? 'emerald');
    const glowFill =
      colorKey === 'rose'
        ? '#F43F5E'
        : colorKey === 'amber'
          ? '#F59E0B'
          : colorKey === 'sky'
            ? '#0EA5E9'
            : '#10B981';
    const r = Math.min(w, h) * 0.34;

    return (
      <g>
        <line x1={cx} y1={cy + r} x2={cx} y2={h} stroke={isOn ? STROKE_ACTIVE : stroke} strokeWidth={sw} />
        <circle cx={cx} cy={cy} r={r} fill={isOn ? `${glowFill}28` : '#FFFFFF'} stroke={isOn ? glowFill : stroke} strokeWidth={sw} />
        <circle cx={cx} cy={cy} r={r * 0.58} fill={isOn ? glowFill : '#CBD5E1'} stroke={stroke} strokeWidth={1.1} />
        {isOn && <circle cx={cx - r * 0.2} cy={cy - r * 0.2} r={r * 0.16} fill="#FFFFFF" opacity={0.85} />}
        {!thumbnail && (
          <text
            x={cx}
            y={9}
            textAnchor="middle"
            fontSize={7.2}
            fontFamily="IBM Plex Mono, monospace"
            fontWeight={700}
            fill={isOn ? glowFill : '#64748B'}
          >
            {isOn ? `${pBar.toFixed(1)}b` : 'OFF'}
          </text>
        )}
      </g>
    );
  }

  // ---------- CHECK VALVES ----------
  if (type === 'check_valve' || type === 'pilot_check_valve') {
    const open = Boolean(simState?.open);
    const r = Math.min(w, h) * 0.16;
    const ballX = open ? cx + r * 0.45 : cx;
    return (
      <g>
        <line x1={0} y1={cy} x2={cx - r * 1.3} y2={cy} stroke={stroke} strokeWidth={sw} />
        <line x1={ballX + r} y1={cy} x2={w} y2={cy} stroke={stroke} strokeWidth={sw} />
        {/* Seat V */}
        <polyline
          points={`${cx + r * 0.55},${cy - r * 1.55} ${cx - r * 1.3},${cy} ${cx + r * 0.55},${cy + r * 1.55}`}
          fill="none"
          stroke={stroke}
          strokeWidth={sw}
        />
        {/* Ball */}
        <circle
          cx={ballX}
          cy={cy}
          r={r}
          fill={open ? '#BAE6FD' : '#FFFFFF'}
          stroke={stroke}
          strokeWidth={sw}
        />
        {type === 'pilot_check_valve' && (
          <line
            x1={cx}
            y1={cy + r * 1.0}
            x2={cx}
            y2={h}
            stroke={stroke}
            strokeWidth={1.3}
            strokeDasharray="3 2"
          />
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

  // ---------- SEQUENCE VALVE (2-Port Pressure Sequence Valve) ----------
  if (type === 'sequence_valve') {
    const open = Boolean(simState?.open);
    const s = Math.min(w, h) * 0.54;
    const bx = cx - s / 2;
    const by = cy - s / 2;
    return (
      <g>
        <line x1={0} y1={cy} x2={bx} y2={cy} stroke={stroke} strokeWidth={sw} />
        <line x1={bx + s} y1={cy} x2={w} y2={cy} stroke={stroke} strokeWidth={sw} />
        <rect
          x={bx}
          y={by}
          width={s}
          height={s}
          fill={open ? '#E0F2FE' : '#FFFFFF'}
          stroke={open ? STROKE_ACTIVE : stroke}
          strokeWidth={sw}
        />
        {/* Arrow inside valve box (left P -> right A) */}
        <line x1={bx + 4} y1={cy} x2={bx + s - 4} y2={cy} stroke={open ? STROKE_ACTIVE : stroke} strokeWidth={1.5} />
        <polygon points={`${bx + s - 3},${cy} ${bx + s - 10},${cy - 4} ${bx + s - 10},${cy + 4}`} fill={open ? STROKE_ACTIVE : stroke} />
        {/* Upstream external pilot sense line from P port to top/side of spool */}
        <path
          d={`M 10 ${cy} L 10 ${by - 5} L ${cx} ${by - 5} L ${cx} ${by}`}
          fill="none"
          stroke={stroke}
          strokeWidth={1.2}
          strokeDasharray="3 2"
        />
        {/* Spring bias */}
        <path d={buildSpringPath(bx + s, bx + s + 11, cy - 8, 4, 3)} fill="none" stroke={stroke} strokeWidth={1.1} />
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
    const isOneWay = type === 'one_way_flow_control';
    const ty = isOneWay ? cy - 8 : cy;
    const byY = cy + 12;
    const br = 4.2;
    return (
      <g>
        <line x1={0} y1={cy} x2={w * 0.16} y2={cy} stroke={stroke} strokeWidth={sw} />
        <line x1={w * 0.84} y1={cy} x2={w} y2={cy} stroke={stroke} strokeWidth={sw} />
        {isOneWay ? (
          <>
            {/* Upper throttle branch */}
            <path
              d={`M ${w * 0.16} ${cy} L ${w * 0.16} ${ty} L ${w * 0.84} ${ty} L ${w * 0.84} ${cy}`}
              fill="none"
              stroke={stroke}
              strokeWidth={sw}
            />
            {/* Lower parallel check valve bypass */}
            <path
              d={`M ${w * 0.16} ${cy} L ${w * 0.16} ${byY} L ${cx - br * 1.3} ${byY}`}
              fill="none"
              stroke={stroke}
              strokeWidth={1.4}
            />
            <path
              d={`M ${cx + br} ${byY} L ${w * 0.84} ${byY} L ${w * 0.84} ${cy}`}
              fill="none"
              stroke={stroke}
              strokeWidth={1.4}
            />
            <polyline
              points={`${cx + br * 0.6},${byY - br * 1.3} ${cx - br * 1.2},${byY} ${cx + br * 0.6},${byY + br * 1.3}`}
              fill="none"
              stroke={stroke}
              strokeWidth={1.4}
            />
            <circle cx={cx} cy={byY} r={br} fill="#FFFFFF" stroke={stroke} strokeWidth={1.4} />
          </>
        ) : (
          <line x1={w * 0.16} y1={cy} x2={w * 0.84} y2={cy} stroke={stroke} strokeWidth={sw} />
        )}
        <path
          d={`M ${cx - 12} ${ty - 9} Q ${cx} ${ty - 2} ${cx + 12} ${ty - 9}`}
          fill="none"
          stroke={stroke}
          strokeWidth={sw}
        />
        <path
          d={`M ${cx - 12} ${ty + 9} Q ${cx} ${ty + 2} ${cx + 12} ${ty + 9}`}
          fill="none"
          stroke={stroke}
          strokeWidth={sw}
        />
        {/* Variable adjustment diagonal arrow with arrowhead */}
        <line x1={cx - 9} y1={ty + 11} x2={cx + 9} y2={ty - 11} stroke={stroke} strokeWidth={1.3} />
        <polygon
          points={`${cx + 10.5},${ty - 12.5} ${cx + 5},${ty - 10.5} ${cx + 9.2},${ty - 6.8}`}
          fill={stroke}
        />
        {!thumbnail && (
          <text x={cx} y={h - 2} textAnchor="middle" fontSize={8.5} fontFamily="IBM Plex Mono, monospace" fill="#475569">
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

  // ---------- PRESSURE GAUGE & SWITCH (ANIMATED NEEDLE + DIAL TICKS) ----------
  if (type === 'pressure_gauge' || type === 'bourdon_gauge' || type === 'pressure_switch') {
    const isSwitch = type === 'pressure_switch';
    const r = Math.min(w, h) * (isSwitch ? 0.31 : 0.36);
    const gcy = isSwitch ? cy + 2 : cy - 4;
    const maxRange = Number(properties?.range_max ?? (isSwitch ? 200 : 250));
    const reading = simState?.reading ?? 0;
    const frac = Math.max(0, Math.min(1, reading / Math.max(1, maxRange)));
    const angleDeg = -130 + frac * 260;
    const rad = ((angleDeg - 90) * Math.PI) / 180;
    const nx = cx + r * 0.7 * Math.cos(rad);
    const ny = gcy + r * 0.7 * Math.sin(rad);

    return (
      <g>
        <line x1={cx} y1={gcy + r} x2={cx} y2={h} stroke={stroke} strokeWidth={sw} />
        {isSwitch && (
          <g>
            <line x1={cx} y1={0} x2={cx} y2={gcy - r - 6} stroke={simState?.open ? STROKE_ACTUATED : stroke} strokeWidth={sw} />
            <line
              x1={cx}
              y1={gcy - r}
              x2={simState?.open ? cx : cx + 5}
              y2={gcy - r - 6}
              stroke={simState?.open ? STROKE_ACTUATED : stroke}
              strokeWidth={1.8}
            />
          </g>
        )}
        <circle
          cx={cx}
          cy={gcy}
          r={r}
          fill={simState?.open ? FILL_ACTUATED : '#FFFFFF'}
          stroke={stroke}
          strokeWidth={sw}
        />
        {/* Crisp dial tick marks */}
        {[-120, -60, 0, 60, 120].map((deg) => {
          const tr = ((deg - 90) * Math.PI) / 180;
          return (
            <line
              key={deg}
              x1={cx + r * 0.78 * Math.cos(tr)}
              y1={gcy + r * 0.78 * Math.sin(tr)}
              x2={cx + r * 0.94 * Math.cos(tr)}
              y2={gcy + r * 0.94 * Math.sin(tr)}
              stroke="#94A3B8"
              strokeWidth={1}
            />
          );
        })}
        <line x1={cx} y1={gcy} x2={nx} y2={ny} stroke="#DC2626" strokeWidth={1.8} strokeLinecap="round" />
        <circle cx={cx} cy={gcy} r={2.3} fill={stroke} />
        {!thumbnail && (
          <g>
            <rect
              x={cx - r * 0.56}
              y={gcy + r * 0.28}
              width={r * 1.12}
              height={10}
              rx={2}
              fill={simState?.open ? FILL_ACTUATED : '#FFFFFF'}
              opacity={0.92}
            />
            <text
              x={cx}
              y={gcy + r * 0.28 + 8}
              textAnchor="middle"
              fontSize={7.5}
              fontWeight={600}
              fontFamily="IBM Plex Mono, monospace"
              fill="#0F172A"
            >
              {reading.toFixed(0)}b
            </text>
          </g>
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
    const rx = Math.min(w * 0.34, h * 0.28);
    const ry = h * 0.37;
    const acy = cy - 4;
    const charge = Math.max(0, Math.min(1, simState?.level ?? 0));
    const bladderY = acy + ry * (0.68 - charge * 1.2);
    const clipId = `acc-clip-${uid.replace(/[^a-zA-Z0-9_-]/g, '')}`;
    return (
      <g>
        <defs>
          <clipPath id={clipId}>
            <ellipse cx={cx} cy={acy} rx={rx - 1} ry={ry - 1} />
          </clipPath>
        </defs>
        <line x1={cx} y1={acy + ry} x2={cx} y2={h} stroke={charge > 0.02 ? STROKE_ACTIVE : stroke} strokeWidth={sw} />
        <ellipse cx={cx} cy={acy} rx={rx} ry={ry} fill="#FFFFFF" stroke={stroke} strokeWidth={sw} />
        {/* Clipped hydraulic oil chamber & bladder curve — never spills outside elliptical shell */}
        <g clipPath={`url(#${clipId})`}>
          {charge > 0.02 && (
            <rect
              x={cx - rx}
              y={bladderY}
              width={rx * 2}
              height={acy + ry - bladderY + 2}
              fill="#BAE6FD"
              opacity={0.85}
            />
          )}
          <path
            d={`M ${cx - rx} ${bladderY} Q ${cx} ${bladderY + 5} ${cx + rx} ${bladderY}`}
            fill="none"
            stroke={stroke}
            strokeWidth={1.3}
          />
        </g>
        <text x={cx} y={acy - ry * 0.28} textAnchor="middle" fontSize={8.5} fontWeight={600} fill="#475569">
          N₂
        </text>
      </g>
    );
  }

  // ---------- ELECTRICAL COMPONENTS ----------
  if (type === 'dc_supply' || type === 'battery') {
    const v = Number(properties?.voltage ?? (type === 'battery' ? 12 : 24));
    const on = properties?.running !== false;
    const isBattery = type === 'battery';
    return (
      <g>
        {isBattery ? (
          <>
            <line x1={cx} y1={0} x2={cx} y2={cy - 10} stroke={on ? STROKE_ACTUATED : stroke} strokeWidth={sw} />
            <line x1={cx} y1={cy + 10} x2={cx} y2={h} stroke={stroke} strokeWidth={sw} />
            <line x1={cx - 12} y1={cy - 10} x2={cx + 12} y2={cy - 10} stroke={stroke} strokeWidth={2} />
            <line x1={cx - 6} y1={cy - 4} x2={cx + 6} y2={cy - 4} stroke={stroke} strokeWidth={2.8} />
            <line x1={cx - 12} y1={cy + 4} x2={cx + 12} y2={cy + 4} stroke={stroke} strokeWidth={2} />
            <line x1={cx - 6} y1={cy + 10} x2={cx + 6} y2={cy + 10} stroke={stroke} strokeWidth={2.8} />
          </>
        ) : (
          <>
            <line x1={cx} y1={0} x2={cx} y2={cy - 6} stroke={on ? STROKE_ACTUATED : stroke} strokeWidth={sw} />
            <line x1={cx} y1={cy + 6} x2={cx} y2={h} stroke={stroke} strokeWidth={sw} />
            <line x1={cx - 12} y1={cy - 6} x2={cx + 12} y2={cy - 6} stroke={stroke} strokeWidth={2.1} />
            <line x1={cx - 7} y1={cy + 6} x2={cx + 7} y2={cy + 6} stroke={stroke} strokeWidth={3} />
          </>
        )}
        {/* Polarity marks on left */}
        <text x={cx - 15} y={cy - 4} textAnchor="end" fontSize={9} fontWeight={700} fill="#DC2626">
          +
        </text>
        <text x={cx - 15} y={cy + 11} textAnchor="end" fontSize={9} fontWeight={700} fill="#475569">
          −
        </text>
        {!thumbnail && (
          <text
            x={w - 1}
            y={cy + 3}
            textAnchor="end"
            fontSize={8.5}
            fontFamily="IBM Plex Mono, monospace"
            fill="#B45309"
            fontWeight={600}
            paintOrder="stroke"
            stroke="#F8FAFC"
            strokeWidth={2}
          >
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

  if (type === 'pwr_flag') {
    return (
      <g>
        <line x1={cx} y1={0} x2={cx} y2={cy + 9} stroke={stroke} strokeWidth={sw} />
        <path
          d={`M ${cx} ${cy - 11} L ${cx + 16} ${cy - 3} L ${cx} ${cy + 5} Z`}
          fill="#FEF3C7"
          stroke="#B45309"
          strokeWidth={1.8}
          strokeLinejoin="round"
        />
        <path d={`M ${cx + 4} ${cy - 3} L ${cx + 12} ${cy - 3}`} stroke="#B45309" strokeWidth={1.2} />
        {!thumbnail && (
          <text x={cx + 1} y={cy + 19} textAnchor="middle" fontSize={7.5} fontWeight={700} fill="#92400E">
            PWR
          </text>
        )}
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
    const isNC =
      type === 'switch_push_nc' ||
      isEstop ||
      type === 'limit_switch_nc' ||
      type === 'relay_contact_nc';
    const closed =
      isRelayContact || isLimitSwitch
        ? simState?.actuated !== undefined
          ? Boolean(simState.actuated)
          : isNC
        : isNC
          ? !Boolean(properties?.actuated)
          : Boolean(properties?.actuated);
    const sensorTripped = isLimitSwitch && Boolean(simState?.open);

    return (
      <g>
        <line x1={0} y1={cy} x2={w * 0.28} y2={cy} stroke={stroke} strokeWidth={sw} />
        <line x1={w * 0.72} y1={cy} x2={w} y2={cy} stroke={stroke} strokeWidth={sw} />
        {/* IEC Normally-Closed vertical catch post on right terminal so NC vs NO is unmistakable */}
        {isNC && (
          <line
            x1={w * 0.72}
            y1={cy}
            x2={w * 0.72}
            y2={cy - 10}
            stroke={stroke}
            strokeWidth={1.8}
          />
        )}
        <circle cx={w * 0.28} cy={cy} r={2.1} fill="#FFFFFF" stroke={stroke} strokeWidth={1.4} />
        <circle cx={w * 0.72} cy={cy} r={2.1} fill="#FFFFFF" stroke={stroke} strokeWidth={1.4} />
        {/* Contact blade */}
        <line
          x1={w * 0.28}
          y1={cy}
          x2={isNC ? w * 0.75 : w * 0.72}
          y2={isNC ? (closed ? cy - 5 : cy + 9) : closed ? cy : cy - 12}
          stroke={isEstop && !closed ? '#DC2626' : !isNC && closed ? STROKE_ACTUATED : stroke}
          strokeWidth={2.2}
          strokeLinecap="round"
        />
        {(type === 'switch_push' || type === 'switch_push_nc') && (
          <g>
            <line
              x1={cx}
              y1={cy - 17}
              x2={cx}
              y2={isNC ? (closed ? cy - 3 : cy + 4) : closed ? cy - 2 : cy - 8}
              stroke="#64748B"
              strokeWidth={1.3}
              strokeDasharray="2 2"
            />
            <line x1={cx - 7} y1={cy - 17} x2={cx + 7} y2={cy - 17} stroke={stroke} strokeWidth={1.8} strokeLinecap="round" />
          </g>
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
          <text x={cx} y={cy - 14} textAnchor="middle" fontSize={9} fontFamily="IBM Plex Mono, monospace" fontWeight={700} fill={!isNC && closed ? STROKE_ACTUATED : '#475569'}>
            {String(properties?.tag ?? 'K1')}
          </text>
        )}
      </g>
    );
  }

  // ---------- 3-WIRE INDUSTRIAL & PROTEUS SENSORS ----------
  if (
    type === 'inductive_sensor' ||
    type === 'capacitive_sensor' ||
    type === 'optical_sensor' ||
    type === 'laser_sensor' ||
    type === 'ir_sensor' ||
    type === 'ultrasonic_sensor' ||
    type === 'pir_sensor' ||
    type === 'ldr_sensor' ||
    type === 'temp_sensor' ||
    type === 'hall_sensor' ||
    EXTRA_3WIRE_SENSOR_TYPES.has(type) ||
    type === 'rotary_encoder' ||
    type === 'joystick_2axis'
  ) {
    const bx = w * 0.18;
    const bw = w * 0.62;
    const by = h * 0.12;
    const bh = h * 0.76;
    const midX = bx + bw * 0.5;
    const defaultMinV =
      type === 'laser_sensor'
        ? 12
        : type === 'ultrasonic_sensor' || type === 'pir_sensor'
          ? 4.5
          : type === 'ir_sensor' ||
              type === 'ldr_sensor' ||
              type === 'temp_sensor' ||
              type === 'hall_sensor'
            ? 3.3
            : 10;
    const supplyMin = Number(properties?.supply_min_v ?? defaultMinV);
    const powered = (simState?.voltage ?? 0) >= supplyMin;
    const detected = Boolean(simState?.open);
    const switchingOn = Boolean(simState?.energized || simState?.actuated);
    const outputType = String(properties?.output_type ?? 'PNP').toUpperCase();
    const contactMode = String(properties?.contact_mode ?? 'NO').toUpperCase();
    const defaultTagMap: Record<string, string> = {
      inductive_sensor: 'B1',
      capacitive_sensor: 'B2',
      optical_sensor: 'B3',
      laser_sensor: 'B4',
      ir_sensor: 'IR1',
      ultrasonic_sensor: 'US1',
      pir_sensor: 'PIR1',
      ldr_sensor: 'LDR1',
      temp_sensor: 'TH1',
      hall_sensor: 'HAL1',
      sound_mic_sensor: 'MIC1',
      dht11_sensor: 'DHT11',
      dht22_sensor: 'DHT22',
      bme280_sensor: 'BME280',
      ds18b20_sensor: 'DS18',
      thermocouple_k: 'TC-K',
      pt100_sensor: 'PT100',
      mq2_gas_sensor: 'MQ2',
      mq135_air_sensor: 'MQ135',
      flame_sensor: 'FLM1',
      soil_moisture_sensor: 'SOIL1',
      rain_level_sensor: 'RAIN1',
      float_switch_sensor: 'FLT1',
      water_flow_sensor: 'WFL1',
      pneu_flow_sensor: 'PFL1',
      tof_vl53l0x: 'TOF1',
      radar_mmwave: 'RDR1',
      vibration_sw420: 'VIB1',
      tilt_sensor: 'TLT1',
      touch_ttp223: 'TCH1',
      color_tcs3200: 'RGB1',
      uv_sensor: 'UV1',
      slot_opto_sensor: 'OPT1',
      acs712_current: 'ACS1',
      hx711_loadcell: 'HX711',
      mpu6050_imu: 'IMU1',
      rotary_encoder: 'ENC1',
      joystick_2axis: 'JOY1',
    };
    const defaultTag = defaultTagMap[type] ?? 'SNS1';
    const tag = String(properties?.tag ?? defaultTag);
    const sensorPorts = SYMBOL_MAP[type]?.ports ?? [
      { label: '+', side: 'left' as const, offset: 0.25 },
      { label: '-', side: 'left' as const, offset: 0.75 },
      { label: 'OUT', side: 'right' as const, offset: 0.5 },
    ];
    const micLive = type === 'sound_mic_sensor' && Boolean(simState) && Boolean(properties?.mic_live);
    const micDb = Number(properties?.sound_db ?? 45);

    return (
      <g>
        {/* Dynamic multi-wire stems connecting every catalog port directly to sensor housing */}
        {sensorPorts.map((p) => {
          const off = p.offset ?? 0.5;
          const px = p.side === 'left' ? 0 : p.side === 'right' ? w : w * off;
          const py = p.side === 'top' ? 0 : p.side === 'bottom' ? h : h * off;
          const xInner = p.side === 'left' ? bx : p.side === 'right' ? bx + bw : px;
          const yInner = p.side === 'top' ? by : p.side === 'bottom' ? by + bh : py;
          const lblUp = p.label.toUpperCase();
          const stemCol =
            lblUp === '+' || lblUp === 'VCC'
              ? '#DC2626'
              : lblUp === '-' || lblUp === 'GND'
                ? '#2563EB'
                : switchingOn
                  ? STROKE_ACTUATED
                  : stroke;
          return (
            <line
              key={`sns-stem-${p.side}-${p.label}`}
              x1={px}
              y1={py}
              x2={xInner}
              y2={yInner}
              stroke={stemCol}
              strokeWidth={sw}
            />
          );
        })}

        {/* Sensor envelope body with IEC chamfer */}
        <rect
          x={bx}
          y={by}
          width={bw}
          height={bh}
          rx={3}
          fill={switchingOn ? '#FEF3C7' : detected ? '#ECFDF5' : '#FFFFFF'}
          stroke={switchingOn ? STROKE_ACTUATED : detected ? '#059669' : stroke}
          strokeWidth={sw}
        />

        {/* Diamond sensing-head emblem (IEC 60617 proximity sensor motif) */}
        <line
          x1={bx + bw * 0.22}
          y1={by}
          x2={bx + bw * 0.22}
          y2={by + bh}
          stroke={stroke}
          strokeWidth={1.1}
          opacity={0.35}
        />

        {/* Domain-authentic internal symbol */}
        {type === 'inductive_sensor' && (
          <g>
            <rect
              x={midX - 6}
              y={cy - 10}
              width={18}
              height={10}
              rx={1.5}
              fill={detected ? '#059669' : stroke}
              opacity={0.88}
            />
            <line x1={midX - 6} y1={cy + 4} x2={midX + 12} y2={cy + 4} stroke={stroke} strokeWidth={1.5} />
            <line x1={midX - 3} y1={cy + 8} x2={midX + 9} y2={cy + 8} stroke={stroke} strokeWidth={1.3} strokeDasharray="3 2" />
          </g>
        )}

        {type === 'capacitive_sensor' && (
          <g>
            <line x1={midX - 2} y1={cy - 11} x2={midX - 2} y2={cy + 7} stroke={detected ? '#0284C7' : stroke} strokeWidth={2.2} />
            <line x1={midX + 6} y1={cy - 11} x2={midX + 6} y2={cy + 7} stroke={detected ? '#0284C7' : stroke} strokeWidth={2.2} />
            <line x1={midX - 10} y1={cy - 2} x2={midX - 2} y2={cy - 2} stroke={stroke} strokeWidth={1.4} />
            <line x1={midX + 6} y1={cy - 2} x2={midX + 14} y2={cy - 2} stroke={stroke} strokeWidth={1.4} />
          </g>
        )}

        {(type === 'optical_sensor' || type === 'slot_opto_sensor') && (
          <g>
            <circle cx={midX - 5} cy={cy - 1} r={5.5} fill="#E0F2FE" stroke="#0284C7" strokeWidth={1.4} />
            <line x1={midX + 2} y1={cy - 5} x2={midX + 14} y2={cy - 9} stroke="#D97706" strokeWidth={1.4} />
            <polygon points={`${midX + 15},${cy - 9.5} ${midX + 10.5},${cy - 10} ${midX + 12},${cy - 6}`} fill="#D97706" />
            <line x1={midX + 2} y1={cy + 3} x2={midX + 14} y2={cy - 1} stroke="#D97706" strokeWidth={1.4} />
            <polygon points={`${midX + 15},${cy - 1.5} ${midX + 10.5},${cy - 2} ${midX + 12},${cy + 2}`} fill="#D97706" />
          </g>
        )}

        {(type === 'laser_sensor' || type === 'tof_vl53l0x') && (
          <g>
            <rect x={midX - 8} y={cy - 7} width={10} height={11} rx={1.5} fill="#1E293B" />
            <line
              x1={midX + 2}
              y1={cy - 1.5}
              x2={bx + bw - 3}
              y2={cy - 1.5}
              stroke="#EF4444"
              strokeWidth={detected ? 2.2 : 1.5}
            />
            <circle
              cx={bx + bw - 5}
              cy={cy - 1.5}
              r={detected ? 3 : 2}
              fill="#EF4444"
            />
          </g>
        )}

        {type === 'ir_sensor' && (
          <g>
            <circle cx={midX - 2} cy={cy - 7} r={4.2} fill="#EFF6FF" stroke="#2563EB" strokeWidth={1.3} />
            <circle cx={midX - 2} cy={cy + 4} r={4.2} fill="#1E293B" stroke="#0F172A" strokeWidth={1.2} />
            <path
              d={`M ${midX + 5} ${cy - 9} Q ${midX + 11} ${cy - 4} ${midX + 5} ${cy + 2}`}
              fill="none"
              stroke={detected ? '#EF4444' : '#F43F5E'}
              strokeWidth={1.4}
            />
            <path
              d={`M ${midX + 10} ${cy - 11} Q ${midX + 17} ${cy - 4} ${midX + 10} ${cy + 4}`}
              fill="none"
              stroke={detected ? '#EF4444' : '#F43F5E'}
              strokeWidth={1.2}
              strokeDasharray="2 1.5"
            />
          </g>
        )}

        {(type === 'ultrasonic_sensor' || type === 'radar_mmwave') && (
          <g>
            <circle cx={midX - 4} cy={cy - 7} r={5.2} fill="#E2E8F0" stroke="#334155" strokeWidth={1.3} />
            <circle cx={midX - 4} cy={cy - 7} r={2.2} fill="#64748B" />
            <circle cx={midX - 4} cy={cy + 6} r={5.2} fill="#E2E8F0" stroke="#334155" strokeWidth={1.3} />
            <circle cx={midX - 4} cy={cy + 6} r={2.2} fill="#64748B" />
            <path
              d={`M ${midX + 4} ${cy - 8} A 8 8 0 0 1 ${midX + 4} ${cy + 7}`}
              fill="none"
              stroke="#0284C7"
              strokeWidth={1.4}
            />
            <path
              d={`M ${midX + 8} ${cy - 11} A 12 12 0 0 1 ${midX + 8} ${cy + 10}`}
              fill="none"
              stroke="#0284C7"
              strokeWidth={1.2}
              opacity={detected ? 1 : 0.65}
            />
          </g>
        )}

        {type === 'pir_sensor' && (
          <g>
            <circle cx={midX + 1} cy={cy - 2} r={8.5} fill="#F8FAFC" stroke="#475569" strokeWidth={1.3} />
            <polygon
              points={`${midX + 1},${cy - 8.5} ${midX + 7},${cy - 4.5} ${midX + 7},${cy + 1.5} ${midX + 1},${cy + 5} ${midX - 5},${cy + 1.5} ${midX - 5},${cy - 4.5}`}
              fill={detected ? '#FDE68A' : '#E2E8F0'}
              stroke="#64748B"
              strokeWidth={0.9}
            />
            <line x1={midX - 5} y1={cy - 2} x2={midX + 7} y2={cy - 2} stroke="#94A3B8" strokeWidth={0.8} />
            <line x1={midX + 1} y1={cy - 8.5} x2={midX + 1} y2={cy + 5} stroke="#94A3B8" strokeWidth={0.8} />
          </g>
        )}

        {(type === 'ldr_sensor' || type === 'uv_sensor') && (
          <g>
            <circle cx={midX + 3} cy={cy - 1} r={8} fill="#FEF9C3" stroke="#B45309" strokeWidth={1.3} />
            <polyline
              points={`${midX - 2},${cy - 1} ${midX},${cy - 4.5} ${midX + 2.5},${cy + 2.5} ${midX + 5},${cy - 4.5} ${midX + 7.5},${cy + 2.5} ${midX + 9},${cy - 1}`}
              fill="none"
              stroke="#92400E"
              strokeWidth={1.3}
              strokeLinejoin="round"
            />
            <line x1={midX - 10} y1={cy - 11} x2={midX - 4} y2={cy - 6} stroke="#D97706" strokeWidth={1.3} />
            <polygon points={`${midX - 3},${cy - 5} ${midX - 6.5},${cy - 5.5} ${midX - 5},${cy - 8.2}`} fill="#D97706" />
          </g>
        )}

        {(type === 'temp_sensor' ||
          type === 'ds18b20_sensor' ||
          type === 'thermocouple_k' ||
          type === 'pt100_sensor') && (
          <g>
            <rect x={midX - 3} y={cy - 12} width={5.5} height={14} rx={2.75} fill="#FEE2E2" stroke="#334155" strokeWidth={1.2} />
            <circle cx={midX - 0.25} cy={cy + 4} r={4.2} fill="#EF4444" stroke="#334155" strokeWidth={1.2} />
            <rect x={midX - 1.3} y={cy - 7} width={2.2} height={10} fill="#EF4444" />
            <line x1={midX + 5} y1={cy - 9} x2={midX + 9} y2={cy - 9} stroke="#475569" strokeWidth={1.1} />
            <line x1={midX + 5} y1={cy - 5} x2={midX + 10.5} y2={cy - 5} stroke="#475569" strokeWidth={1.1} />
            <line x1={midX + 5} y1={cy - 1} x2={midX + 9} y2={cy - 1} stroke="#475569" strokeWidth={1.1} />
          </g>
        )}

        {type === 'hall_sensor' && (
          <g>
            <rect x={midX - 7} y={cy - 9} width={8} height={14} rx={1.5} fill="#EF4444" stroke="#1E293B" strokeWidth={1.1} />
            <rect x={midX + 1} y={cy - 9} width={8} height={14} rx={1.5} fill="#2563EB" stroke="#1E293B" strokeWidth={1.1} />
            <text x={midX - 3} y={cy} textAnchor="middle" fontSize={7.5} fontWeight={800} fill="#FFFFFF">N</text>
            <text x={midX + 5} y={cy} textAnchor="middle" fontSize={7.5} fontWeight={800} fill="#FFFFFF">S</text>
          </g>
        )}

        {type === 'sound_mic_sensor' && (
          <g>
            {/* Electret Condenser Microphone Capsule + Mesh Grille */}
            <circle
              cx={midX - 2}
              cy={cy - 2}
              r={8.2}
              fill={micLive ? '#DBEAFE' : '#E2E8F0'}
              stroke={micLive ? '#0284C7' : '#334155'}
              strokeWidth={1.4}
            />
            <circle
              cx={midX - 2}
              cy={cy - 2}
              r={4.8}
              fill={micLive || detected ? '#0EA5E9' : '#475569'}
            />
            {/* Acoustic sound waves entering mic */}
            <path
              d={`M ${midX + 8} ${cy - 7} A 7 7 0 0 1 ${midX + 8} ${cy + 3}`}
              fill="none"
              stroke={micLive || detected ? '#0284C7' : '#64748B'}
              strokeWidth={1.4}
            />
            <path
              d={`M ${midX + 12} ${cy - 10} A 11 11 0 0 1 ${midX + 12} ${cy + 6}`}
              fill="none"
              stroke={micLive || detected ? '#0EA5E9' : '#94A3B8'}
              strokeWidth={1.2}
            />
            {!thumbnail && (
              <text
                x={midX + 2}
                y={cy - 11}
                textAnchor="middle"
                fontSize={6.2}
                fontFamily="IBM Plex Mono, monospace"
                fontWeight={700}
                fill={micLive ? '#0284C7' : '#475569'}
              >
                {micLive ? `LIVE MIC ${Math.round(micDb)}dB` : `${Math.round(micDb)} dB`}
              </text>
            )}
          </g>
        )}

        {(type === 'dht11_sensor' || type === 'dht22_sensor' || type === 'bme280_sensor') && (
          <g>
            <rect
              x={midX - 7}
              y={cy - 10}
              width={16}
              height={15}
              rx={2}
              fill={type === 'dht11_sensor' ? '#38BDF8' : type === 'dht22_sensor' ? '#F8FAFC' : '#A855F7'}
              stroke="#1E293B"
              strokeWidth={1.1}
            />
            <line x1={midX - 4} y1={cy - 6} x2={midX + 6} y2={cy - 6} stroke="#0F172A" strokeWidth={1} />
            <line x1={midX - 4} y1={cy - 2.5} x2={midX + 6} y2={cy - 2.5} stroke="#0F172A" strokeWidth={1} />
            <line x1={midX - 4} y1={cy + 1} x2={midX + 6} y2={cy + 1} stroke="#0F172A" strokeWidth={1} />
          </g>
        )}

        {(type === 'mq2_gas_sensor' || type === 'mq135_air_sensor') && (
          <g>
            <circle cx={midX + 1} cy={cy - 2} r={8.5} fill="#CBD5E1" stroke="#334155" strokeWidth={1.3} />
            <circle cx={midX + 1} cy={cy - 2} r={5.5} fill="#94A3B8" stroke="#475569" strokeWidth={0.9} strokeDasharray="2 1.5" />
            <line x1={midX - 4} y1={cy - 2} x2={midX + 6} y2={cy - 2} stroke="#334155" strokeWidth={0.8} />
            <line x1={midX + 1} y1={cy - 7} x2={midX + 1} y2={cy + 3} stroke="#334155" strokeWidth={0.8} />
          </g>
        )}

        {type === 'flame_sensor' && (
          <g>
            <path
              d={`M ${midX + 1} ${cy - 11} C ${midX + 7} ${cy - 6}, ${midX + 7} ${cy + 2}, ${midX + 1} ${cy + 5} C ${midX - 5} ${cy + 2}, ${midX - 5} ${cy - 6}, ${midX + 1} ${cy - 11} Z`}
              fill={detected ? '#F97316' : '#FED7AA'}
              stroke="#C2410C"
              strokeWidth={1.2}
            />
            <circle cx={midX + 1} cy={cy + 1} r={2.4} fill="#FACC15" />
          </g>
        )}

        {(type === 'soil_moisture_sensor' ||
          type === 'rain_level_sensor' ||
          type === 'water_flow_sensor' ||
          type === 'pneu_flow_sensor' ||
          type === 'float_switch_sensor') && (
          <g>
            <rect x={midX - 6} y={cy - 10} width={4} height={15} rx={1} fill="#F59E0B" stroke="#78350F" strokeWidth={1} />
            <rect x={midX + 4} y={cy - 10} width={4} height={15} rx={1} fill="#F59E0B" stroke="#78350F" strokeWidth={1} />
            <path d={`M ${midX - 8} ${cy - 1} Q ${midX + 1} ${cy - 4} ${midX + 10} ${cy - 1}`} fill="none" stroke="#0284C7" strokeWidth={1.4} />
          </g>
        )}

        {(type === 'vibration_sw420' || type === 'tilt_sensor' || type === 'mpu6050_imu') && (
          <g>
            <rect x={midX - 7} y={cy - 9} width={15} height={13} rx={2} fill="#1E293B" stroke="#0284C7" strokeWidth={1.1} />
            <polyline
              points={`${midX - 5},${cy - 2} ${midX - 2},${cy - 7} ${midX + 1},${cy + 2} ${midX + 4},${cy - 6} ${midX + 6},${cy - 2}`}
              fill="none"
              stroke="#38BDF8"
              strokeWidth={1.3}
            />
          </g>
        )}

        {(type === 'acs712_current' || type === 'hx711_loadcell') && (
          <g>
            <polygon
              points={`${midX + 1},${cy - 10} ${midX + 9},${cy - 2} ${midX + 1},${cy + 6} ${midX - 7},${cy - 2}`}
              fill="#E0F2FE"
              stroke="#0369A1"
              strokeWidth={1.2}
            />
            <circle cx={midX + 1} cy={cy - 2} r={2.3} fill="#0284C7" />
          </g>
        )}

        {(type === 'touch_ttp223' || type === 'color_tcs3200') && (
          <g>
            <circle cx={midX + 1} cy={cy - 2} r={8} fill="none" stroke="#0284C7" strokeWidth={1.3} />
            <circle cx={midX + 1} cy={cy - 2} r={4.5} fill={detected ? '#0EA5E9' : '#BAE6FD'} stroke="#0369A1" strokeWidth={1} />
          </g>
        )}

        {(type === 'rotary_encoder' || type === 'joystick_2axis') && (
          <g>
            <circle cx={midX + 1} cy={cy - 2} r={8.5} fill="#E2E8F0" stroke="#334155" strokeWidth={1.3} />
            <circle cx={midX + 1} cy={cy - 2} r={4} fill="#475569" />
            <line x1={midX + 1} y1={cy - 2} x2={midX + 7} y2={cy - 7} stroke="#0F172A" strokeWidth={1.8} strokeLinecap="round" />
          </g>
        )}

        {/* Power Green LED (left) & Output Amber LED (right) */}
        <circle
          cx={bx + bw * 0.11}
          cy={by + 6}
          r={thumbnail ? 2 : 2.5}
          fill={powered ? '#10B981' : '#CBD5E1'}
          stroke="#334155"
          strokeWidth={0.7}
        />
        <circle
          cx={bx + bw - 6}
          cy={by + 6}
          r={thumbnail ? 2 : 2.5}
          fill={switchingOn ? '#F59E0B' : '#CBD5E1'}
          stroke="#334155"
          strokeWidth={0.7}
        />

        {!thumbnail && (
          <>
            <text
              x={bx + 2}
              y={h * 0.25 - 4}
              fontSize={7.5}
              fontFamily="IBM Plex Mono, monospace"
              fontWeight={700}
              fill="#DC2626"
            >
              +
            </text>
            <text
              x={bx + 2}
              y={h * 0.75 + 8}
              fontSize={7.5}
              fontFamily="IBM Plex Mono, monospace"
              fontWeight={700}
              fill="#2563EB"
            >
              −
            </text>
            <text
              x={midX + 2}
              y={by + bh - 4}
              textAnchor="middle"
              fontSize={7.5}
              fontFamily="IBM Plex Mono, monospace"
              fontWeight={700}
              fill={switchingOn ? '#B45309' : '#475569'}
            >
              {tag} · {outputType}/{contactMode}
            </text>
          </>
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
            <circle cx={w * frac} cy={busY} r={2.0} fill={railColor} />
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

  if (type === 'solenoid' || type === 'fuse') {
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

  if (type === 'relay') {
    const on = Boolean(simState?.energized);
    const bw = w * 0.6;
    const bh = h * 0.64;
    const bx = cx - bw / 2;
    const by = cy - bh / 2;
    return (
      <g>
        <line x1={0} y1={cy} x2={bx} y2={cy} stroke={on ? '#F59E0B' : stroke} strokeWidth={sw} />
        <line x1={bx + bw} y1={cy} x2={w} y2={cy} stroke={stroke} strokeWidth={sw} />
        {/* DIN Socket Base */}
        <rect x={bx - 2} y={by + bh - 6} width={bw + 4} height={7} rx={1.5} fill="#334155" stroke="#0F172A" strokeWidth={1} />
        {/* Translucent Polycarbonate Ice-Cube Cover */}
        <rect
          x={bx}
          y={by}
          width={bw}
          height={bh - 4}
          rx={3}
          fill={on ? '#FEF3C7' : '#F8FAFC'}
          fillOpacity={0.92}
          stroke={on ? '#D97706' : stroke}
          strokeWidth={sw}
        />
        {/* Internal Copper Coil Bobbin */}
        <rect x={bx + 6} y={by + 6} width={bw * 0.42} height={bh - 16} rx={1.5} fill="#B45309" stroke="#78350F" strokeWidth={0.9} />
        <line x1={bx + 8} y1={by + 10} x2={bx + 6 + bw * 0.42 - 2} y2={by + 10} stroke="#FCD34D" strokeWidth={0.9} />
        <line x1={bx + 8} y1={by + 14} x2={bx + 6 + bw * 0.42 - 2} y2={by + 14} stroke="#FCD34D" strokeWidth={0.9} />
        <line x1={bx + 8} y1={by + 18} x2={bx + 6 + bw * 0.42 - 2} y2={by + 18} stroke="#FCD34D" strokeWidth={0.9} />
        {/* Moving Armature Clapper & Contact */}
        <line
          x1={bx + bw * 0.66}
          y1={by + bh - 12}
          x2={on ? bx + bw * 0.55 : bx + bw * 0.78}
          y2={by + 8}
          stroke="#475569"
          strokeWidth={2}
          strokeLinecap="round"
        />
        <circle cx={bx + bw - 6} cy={by + 6} r={2.3} fill={on ? '#22C55E' : '#64748B'} />
        {!thumbnail && (
          <text x={bx + bw * 0.72} y={by + bh - 10} textAnchor="middle" fontSize={8.5} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill={on ? '#92400E' : '#0F172A'}>
            {String(properties?.tag ?? 'K1')}
          </text>
        )}
      </g>
    );
  }

  // ---------- 2-CHANNEL OPTO-ISOLATED RELAY DRIVER MODULE ----------
  if (type === 'relay_module') {
    const ch1 = Boolean(simState?.plcOutputs?.K1);
    const ch2 = Boolean(simState?.plcOutputs?.K2);
    const bx = 12;
    const by = 6;
    const bw = w - 24;
    const bh = h - 12;
    const leftPorts = [
      { lbl: 'VCC', y: h * 0.2, c: '#DC2626' },
      { lbl: 'GND', y: h * 0.44, c: '#2563EB' },
      { lbl: 'IN1', y: h * 0.68, c: ch1 ? '#10B981' : stroke },
      { lbl: 'IN2', y: h * 0.88, c: ch2 ? '#10B981' : stroke },
    ];
    const rightPorts = [
      { lbl: 'COM1', y: h * 0.2, on: ch1 },
      { lbl: 'NO1', y: h * 0.44, on: ch1 },
      { lbl: 'COM2', y: h * 0.68, on: ch2 },
      { lbl: 'NO2', y: h * 0.88, on: ch2 },
    ];

    return (
      <g>
        {leftPorts.map((p) => (
          <g key={p.lbl}>
            <line x1={0} y1={p.y} x2={bx} y2={p.y} stroke={p.c} strokeWidth={1.6} />
            {!thumbnail && (
              <text x={bx + 9} y={p.y + 3} fontSize={6.6} fontWeight={600} fontFamily="IBM Plex Mono, monospace" fill="#CBD5E1">
                {p.lbl}
              </text>
            )}
          </g>
        ))}
        {rightPorts.map((p) => (
          <g key={p.lbl}>
            <line x1={bx + bw} y1={p.y} x2={w} y2={p.y} stroke={p.on ? '#F59E0B' : stroke} strokeWidth={1.6} />
            {!thumbnail && (
              <text x={bx + bw - 13} y={p.y + 3} textAnchor="end" fontSize={6.6} fontWeight={600} fontFamily="IBM Plex Mono, monospace" fill="#CBD5E1">
                {p.lbl}
              </text>
            )}
          </g>
        ))}

        {/* PCB Carrier with Mounting Holes */}
        <rect x={bx} y={by} width={bw} height={bh} rx={4} fill="#102A33" stroke={ch1 || ch2 ? '#059669' : stroke} strokeWidth={sw} />
        <circle cx={bx + 5} cy={by + 5} r={2} fill="#F59E0B" />
        <circle cx={bx + bw - 5} cy={by + 5} r={2} fill="#F59E0B" />
        <circle cx={bx + 5} cy={by + bh - 5} r={2} fill="#F59E0B" />
        <circle cx={bx + bw - 5} cy={by + bh - 5} r={2} fill="#F59E0B" />

        {/* Gold 4-Pin Header Block on Left */}
        <rect x={bx + 1.5} y={by + 8} width={6} height={bh - 16} rx={1} fill="#1E293B" stroke="#475569" strokeWidth={0.7} />
        {leftPorts.map((p) => (
          <circle key={`pin-${p.lbl}`} cx={bx + 4.5} cy={p.y} r={1.6} fill="#FBBF24" />
        ))}

        {/* Blue Phoenix Screw Terminal Blocks on Right */}
        <rect x={bx + bw - 11} y={by + 7} width={9.5} height={bh - 14} rx={1.5} fill="#0369A1" stroke="#075985" strokeWidth={0.8} />
        {rightPorts.map((p) => (
          <g key={`scr-${p.lbl}`}>
            <circle cx={bx + bw - 6.2} cy={p.y} r={2.4} fill="#CBD5E1" stroke="#334155" strokeWidth={0.6} />
            <line x1={bx + bw - 7.6} y1={p.y - 1.2} x2={bx + bw - 4.8} y2={p.y + 1.2} stroke="#334155" strokeWidth={0.7} />
          </g>
        ))}

        {/* PC817 Optocoupler ICs + Flyback Diodes */}
        <rect x={cx - 33} y={by + 12} width={11} height={bh * 0.25} rx={1} fill="#0F172A" stroke="#64748B" strokeWidth={0.7} />
        <rect x={cx - 33} y={by + bh * 0.58} width={11} height={bh * 0.25} rx={1} fill="#0F172A" stroke="#64748B" strokeWidth={0.7} />

        {/* Two Songle SRD-05VDC Blue Cube Relays K1 & K2 */}
        <rect x={cx - 14} y={by + 9} width={38} height={bh * 0.35} rx={2.5} fill="#0284C7" stroke="#0369A1" strokeWidth={1.2} />
        <rect x={cx - 14} y={by + bh * 0.54} width={38} height={bh * 0.35} rx={2.5} fill="#0284C7" stroke="#0369A1" strokeWidth={1.2} />

        {/* Live K1 / K2 Opto Indicator LEDs */}
        <circle cx={cx - 19} cy={by + 9 + bh * 0.175} r={thumbnail ? 2.4 : 3.0} fill={ch1 ? '#22C55E' : '#475569'} stroke="#0F172A" strokeWidth={0.8} />
        <circle cx={cx - 19} cy={by + bh * 0.54 + bh * 0.175} r={thumbnail ? 2.4 : 3.0} fill={ch2 ? '#22C55E' : '#475569'} stroke="#0F172A" strokeWidth={0.8} />

        {!thumbnail && (
          <>
            <text x={cx + 5} y={by + 9 + bh * 0.17} textAnchor="middle" fontSize={7.8} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill="#FFFFFF">
              K1
            </text>
            <text x={cx + 5} y={by + 9 + bh * 0.29} textAnchor="middle" fontSize={5.2} fontFamily="IBM Plex Mono, monospace" fill="#BAE6FD">
              SRD-5V
            </text>
            <text x={cx + 5} y={by + bh * 0.54 + bh * 0.17} textAnchor="middle" fontSize={7.8} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill="#FFFFFF">
              K2
            </text>
            <text x={cx + 5} y={by + bh * 0.54 + bh * 0.29} textAnchor="middle" fontSize={5.2} fontFamily="IBM Plex Mono, monospace" fill="#BAE6FD">
              SRD-5V
            </text>
          </>
        )}
      </g>
    );
  }

  // ---------- AC, 3-PHASE & CONSTANT CURRENT SOURCES ----------
  if (type === 'ac_source') {
    const on = properties?.running !== false;
    const v = Number(properties?.voltage ?? 24);
    const f = Number(properties?.freq_hz ?? 50);
    const r = Math.min(w, h) * 0.34;
    return (
      <g>
        <line x1={cx} y1={0} x2={cx} y2={cy - r} stroke={on ? '#D97706' : stroke} strokeWidth={sw} />
        <line x1={cx} y1={cy + r} x2={cx} y2={h} stroke={stroke} strokeWidth={sw} />
        <circle cx={cx} cy={cy} r={r} fill={on ? '#FFFBEB' : '#FFFFFF'} stroke={on ? '#D97706' : stroke} strokeWidth={sw} />
        <path
          d={`M ${cx - r * 0.55} ${cy} Q ${cx - r * 0.25} ${cy - r * 0.45} ${cx} ${cy} T ${cx + r * 0.55} ${cy}`}
          fill="none"
          stroke={on ? '#B45309' : stroke}
          strokeWidth={1.8}
        />
        {!thumbnail && (
          <text x={w - 1} y={cy + 3} textAnchor="end" fontSize={7.8} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill="#B45309">
            {v}V {f}Hz
          </text>
        )}
      </g>
    );
  }

  if (type === 'three_phase_source') {
    const on = properties?.running !== false;
    const v = Number(properties?.voltage ?? 400);
    const f = Number(properties?.freq_hz ?? 50);
    const bx = 10;
    const bw = w - 20;
    const by = 10;
    const bh = h - 20;
    return (
      <g>
        {[0.2, 0.5, 0.8].map((off, i) => (
          <line key={i} x1={w * off} y1={0} x2={w * off} y2={by} stroke={on ? ['#DC2626', '#D97706', '#2563EB'][i] : stroke} strokeWidth={sw} />
        ))}
        <line x1={cx} y1={by + bh} x2={cx} y2={h} stroke={stroke} strokeWidth={sw} />
        <rect x={bx} y={by} width={bw} height={bh} rx={4} fill={on ? '#FFFBEB' : '#FFFFFF'} stroke={on ? '#D97706' : stroke} strokeWidth={sw} />
        <text x={cx} y={cy - 1} textAnchor="middle" fontSize={10.5} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill="#B45309">
          3~ {v}V
        </text>
        {!thumbnail && (
          <text x={cx} y={cy + 11} textAnchor="middle" fontSize={8} fontFamily="IBM Plex Mono, monospace" fill="#64748B">
            120° · {f}Hz
          </text>
        )}
      </g>
    );
  }

  if (type === 'current_source') {
    const on = properties?.running !== false;
    const iMa = Math.round(Number(properties?.current_a ?? 0.02) * 1000);
    const r = Math.min(w, h) * 0.34;
    return (
      <g>
        <line x1={cx} y1={0} x2={cx} y2={cy - r} stroke={on ? '#0284C7' : stroke} strokeWidth={sw} />
        <line x1={cx} y1={cy + r} x2={cx} y2={h} stroke={stroke} strokeWidth={sw} />
        <circle cx={cx} cy={cy} r={r} fill={on ? '#F0F9FF' : '#FFFFFF'} stroke={on ? '#0284C7' : stroke} strokeWidth={sw} />
        <line x1={cx} y1={cy + r * 0.5} x2={cx} y2={cy - r * 0.45} stroke={on ? '#0369A1' : stroke} strokeWidth={1.8} />
        <polygon points={`${cx},${cy - r * 0.6} ${cx - 4},${cy - r * 0.25} ${cx + 4},${cy - r * 0.25}`} fill={on ? '#0369A1' : stroke} />
        {!thumbnail && (
          <text x={w - 1} y={cy + 3} textAnchor="end" fontSize={7.8} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill="#0369A1">
            {iMa}mA
          </text>
        )}
      </g>
    );
  }

  // ---------- INSTRUMENTS: VOLTMETER, AMMETER, MULTIMETER, WATTMETER ----------
  if (type === 'voltmeter' || type === 'ammeter' || type === 'multimeter') {
    const isMulti = type === 'multimeter';
    const isAmp = type === 'ammeter';
    const mmMode = String(properties?.meter_mode ?? 'VOLTS').toUpperCase();
    const badge = isMulti ? mmMode.slice(0, 1) : isAmp ? 'A' : 'V';
    const unit = isMulti
      ? (simState?.measuredUnit ?? (mmMode === 'AMPS' ? 'A' : mmMode === 'OHMS' ? 'Ω' : mmMode === 'POWER' ? 'W' : 'V'))
      : isAmp
        ? 'A'
        : 'V';
    const val = simState?.measuredValue ?? (isAmp ? simState?.currentA : simState?.voltage) ?? 0;
    const active = Boolean(simState?.energized) || Math.abs(val) > 1e-4;
    const valText = unit === 'OL' ? 'OL' : `${Math.abs(val) >= 100 ? val.toFixed(1) : val.toFixed(2)}${unit}`;
    const bx = 10;
    const bw = w - 20;
    const by = 6;
    const bh = h - 12;
    const screenX = bx + 5;
    const screenY = by + 5;
    const screenW = bw - 10;
    const screenH = bh * 0.56;
    const showMiniGraph = !thumbnail && properties?.show_mini_graph !== false;

    const fullScale = isAmp
      ? Math.max(0.1, Number(properties?.range_a ?? 20))
      : Math.max(5, Number(properties?.range_v ?? 24));
    const normAmp = Math.min(1, Math.max(0.12, Math.abs(val) / fullScale));
    const waveBaseY = screenY + screenH - 4.5;
    const waveAmpPx = Math.max(1.8, normAmp * 4.5);
    const waveX0 = screenX + 3;
    const waveW = screenW - 6;
    const phase = (val * 0.65) % (Math.PI * 2);
    const wavePts = Array.from({ length: 13 }, (_, idx) => {
      const t = idx / 12;
      const wx = waveX0 + t * waveW;
      const wy =
        waveBaseY -
        (active ? Math.sin(t * Math.PI * 2.5 + phase) * waveAmpPx * 0.55 + waveAmpPx * 0.45 : 0);
      return `${wx.toFixed(1)},${wy.toFixed(1)}`;
    }).join(' ');

    return (
      <g>
        <line x1={0} y1={cy} x2={bx} y2={cy} stroke="#DC2626" strokeWidth={sw} />
        <line x1={bx + bw} y1={cy} x2={w} y2={cy} stroke="#2563EB" strokeWidth={sw} />
        <rect
          x={bx}
          y={by}
          width={bw}
          height={bh}
          rx={5}
          fill={isMulti ? '#1E293B' : '#FFFFFF'}
          stroke={active ? '#0284C7' : stroke}
          strokeWidth={sw}
        />
        <rect
          x={screenX}
          y={screenY}
          width={screenW}
          height={screenH}
          rx={2.5}
          fill="#0F172A"
          stroke="#334155"
          strokeWidth={0.9}
        />
        {showMiniGraph && (
          <>
            <line
              x1={waveX0}
              y1={waveBaseY}
              x2={waveX0 + waveW}
              y2={waveBaseY}
              stroke="#1E293B"
              strokeWidth={0.6}
            />
            <polyline
              data-testid={`meter-mini-waveform-${type}`}
              fill="none"
              stroke={active ? '#38BDF8' : '#334155'}
              strokeWidth={1.1}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={0.85}
              points={wavePts}
            />
          </>
        )}
        <text
          x={cx}
          y={screenY + (showMiniGraph ? screenH * 0.54 : screenH * 0.66)}
          textAnchor="middle"
          fontSize={9.8}
          fontWeight={700}
          fontFamily="IBM Plex Mono, monospace"
          fill={active ? '#38BDF8' : '#64748B'}
        >
          {thumbnail ? badge : valText}
        </text>
        {!thumbnail && (
          <text
            x={cx}
            y={by + bh - 4.5}
            textAnchor="middle"
            fontSize={7.2}
            fontWeight={700}
            fontFamily="IBM Plex Mono, monospace"
            fill={isMulti ? '#FBBF24' : '#475569'}
          >
            {isMulti ? `DMM · ${mmMode}` : isAmp ? 'AMMETER' : 'VOLTMETER'}
          </text>
        )}
      </g>
    );
  }

  if (type === 'wattmeter') {
    const pVal = simState?.powerW ?? simState?.measuredValue ?? 0;
    const active = Boolean(simState?.energized) || Math.abs(pVal) > 1e-3;
    const bx = 10;
    const bw = w - 20;
    const by = 6;
    const bh = h - 14;
    const showMiniGraph = !thumbnail && properties?.show_mini_graph !== false;
    const waveX0 = bx + 6;
    const waveW = bw - 12;
    const waveBaseY = by + bh * 0.62;
    const normP = Math.min(1, Math.max(0.15, Math.abs(pVal) / 500));
    const wavePts = Array.from({ length: 13 }, (_, idx) => {
      const t = idx / 12;
      const wx = waveX0 + t * waveW;
      const wy =
        waveBaseY - (active ? Math.pow(Math.sin(t * Math.PI * 2), 2) * (normP * 5.2) : 0);
      return `${wx.toFixed(1)},${wy.toFixed(1)}`;
    }).join(' ');

    return (
      <g>
        <line x1={0} y1={cy} x2={bx} y2={cy} stroke="#DC2626" strokeWidth={sw} />
        <line x1={bx + bw} y1={cy} x2={w} y2={cy} stroke="#D97706" strokeWidth={sw} />
        <line x1={cx} y1={by + bh} x2={cx} y2={h} stroke="#2563EB" strokeWidth={sw} />
        <rect x={bx} y={by} width={bw} height={bh} rx={5} fill="#0F172A" stroke={active ? '#10B981' : stroke} strokeWidth={sw} />
        {showMiniGraph && (
          <polyline
            data-testid="meter-mini-waveform-wattmeter"
            fill="none"
            stroke={active ? '#10B981' : '#334155'}
            strokeWidth={1.1}
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={0.85}
            points={wavePts}
          />
        )}
        <text x={cx} y={by + bh * 0.42} textAnchor="middle" fontSize={10} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill={active ? '#34D399' : '#64748B'}>
          {thumbnail ? 'W' : `${pVal.toFixed(1)}W`}
        </text>
        {!thumbnail && (
          <text x={cx} y={by + bh - 4.5} textAnchor="middle" fontSize={7.2} fontWeight={600} fontFamily="IBM Plex Mono, monospace" fill="#94A3B8">
            WATTMETER
          </text>
        )}
      </g>
    );
  }

  // ---------- PASSIVES & POWER SEMICONDUCTORS ----------
  if (type === 'resistor') {
    const rOhm = Number(properties?.resistance ?? 100);
    const overload = Boolean(simState?.shortCircuit);
    const active = Boolean(simState?.energized);
    const rw = w * 0.56;
    const rh = 16;
    const rx = cx - rw / 2;
    const ry = cy - rh / 2;
    return (
      <g>
        <line x1={0} y1={cy} x2={rx} y2={cy} stroke={stroke} strokeWidth={sw} />
        <line x1={rx + rw} y1={cy} x2={w} y2={cy} stroke={stroke} strokeWidth={sw} />
        <rect
          x={rx}
          y={ry}
          width={rw}
          height={rh}
          rx={2}
          fill={overload ? '#FEE2E2' : active ? '#FEF3C7' : '#FFFFFF'}
          stroke={overload ? '#DC2626' : stroke}
          strokeWidth={sw}
        />
        <line x1={rx + 8} y1={ry + 1} x2={rx + 8} y2={ry + rh - 1} stroke="#B45309" strokeWidth={2.5} />
        <line x1={rx + 14} y1={ry + 1} x2={rx + 14} y2={ry + rh - 1} stroke="#0F172A" strokeWidth={2.5} />
        <line x1={rx + rw - 10} y1={ry + 1} x2={rx + rw - 10} y2={ry + rh - 1} stroke="#DC2626" strokeWidth={2.5} />
        {!thumbnail && (
          <text x={cx} y={ry - 4} textAnchor="middle" fontSize={8.2} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill={overload ? '#DC2626' : '#475569'}>
            {rOhm >= 1000 ? `${(rOhm / 1000).toFixed(1)}kΩ` : `${rOhm}Ω`}
          </text>
        )}
      </g>
    );
  }

  if (type === 'potentiometer') {
    const rOhm = Number(properties?.resistance ?? 1000);
    const pct = Math.max(0, Math.min(100, Number(properties?.wiper_pct ?? 50)));
    const rw = w * 0.56;
    const rh = 16;
    const rx = cx - rw / 2;
    const ry = cy - rh / 2 + 4;
    const wx = rx + rw * (pct / 100);
    return (
      <g>
        <line x1={0} y1={cy} x2={rx} y2={cy} stroke={stroke} strokeWidth={sw} />
        <line x1={rx + rw} y1={cy} x2={w} y2={cy} stroke={stroke} strokeWidth={sw} />
        <line x1={cx} y1={0} x2={cx} y2={ry - 6} stroke="#0284C7" strokeWidth={sw} />
        <line x1={cx} y1={ry - 6} x2={wx} y2={ry - 6} stroke="#0284C7" strokeWidth={1.5} />
        <line x1={wx} y1={ry - 6} x2={wx} y2={ry} stroke="#0284C7" strokeWidth={sw} />
        <polygon points={`${wx},${ry} ${wx - 3.5},${ry - 5} ${wx + 3.5},${ry - 5}`} fill="#0284C7" />
        <rect x={rx} y={ry} width={rw} height={rh} rx={2} fill="#FFFFFF" stroke={stroke} strokeWidth={sw} />
        {!thumbnail && (
          <text x={cx} y={ry + rh + 11} textAnchor="middle" fontSize={7.8} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill="#475569">
            {rOhm}Ω ({pct}%)
          </text>
        )}
      </g>
    );
  }

  if (type === 'capacitor') {
    const uf = Number(properties?.capacitance_uf ?? 1000);
    const vCap = simState?.voltage ?? 0;
    const charged = Math.abs(vCap) > 0.5;
    const plateCol = charged ? '#0284C7' : stroke;
    return (
      <g>
        <line x1={0} y1={cy} x2={cx - 4.5} y2={cy} stroke={plateCol} strokeWidth={sw} />
        <line x1={cx + 4.5} y1={cy} x2={w} y2={cy} stroke={plateCol} strokeWidth={sw} />
        <line x1={cx - 4.5} y1={cy - 13} x2={cx - 4.5} y2={cy + 13} stroke={plateCol} strokeWidth={2.4} />
        <line x1={cx + 4.5} y1={cy - 13} x2={cx + 4.5} y2={cy + 13} stroke={plateCol} strokeWidth={2.4} />
        {!thumbnail && (
          <text x={cx} y={h - 3} textAnchor="middle" fontSize={7.8} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill="#475569">
            {uf}µF {charged ? `(${vCap.toFixed(1)}V)` : ''}
          </text>
        )}
      </g>
    );
  }

  if (type === 'inductor') {
    const mh = Number(properties?.inductance_mh ?? 100);
    const active = Boolean(simState?.energized);
    const x0 = w * 0.22;
    const x1 = w * 0.78;
    const cw = (x1 - x0) / 4;
    return (
      <g>
        <line x1={0} y1={cy} x2={x0} y2={cy} stroke={active ? '#059669' : stroke} strokeWidth={sw} />
        <line x1={x1} y1={cy} x2={w} y2={cy} stroke={active ? '#059669' : stroke} strokeWidth={sw} />
        {[0, 1, 2, 3].map((i) => (
          <path
            key={i}
            d={`M ${x0 + i * cw} ${cy} A ${cw / 2} 9 0 0 1 ${x0 + (i + 1) * cw} ${cy}`}
            fill="none"
            stroke={active ? '#059669' : stroke}
            strokeWidth={sw}
          />
        ))}
        <line x1={x0} y1={cy - 12} x2={x1} y2={cy - 12} stroke={stroke} strokeWidth={1.3} />
        {!thumbnail && (
          <text x={cx} y={h - 3} textAnchor="middle" fontSize={7.8} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill="#475569">
            {mh}mH{Number(properties?.frequency ?? 0) > 0 ? ` · ${Number(properties?.frequency)}Hz` : ''}
          </text>
        )}
      </g>
    );
  }

  if (type === 'ideal_diode' || type === 'diode' || type === 'schottky_diode' || type === 'zener_diode') {
    const cond = Boolean(simState?.energized);
    const revClamp = type === 'zener_diode' && (simState?.voltage ?? 0) < -0.5 && cond;
    const wireCol = cond ? (revClamp ? '#0284C7' : STROKE_ACTUATED) : stroke;
    const bodyFill = cond ? (revClamp ? '#E0F2FE' : '#FEF3C7') : '#FFFFFF';
    const xTriLeft = cx - 10;
    const xTriTip = cx + 9;
    return (
      <g>
        <line x1={0} y1={cy} x2={xTriLeft} y2={cy} stroke={wireCol} strokeWidth={sw} />
        <line x1={xTriTip} y1={cy} x2={w} y2={cy} stroke={wireCol} strokeWidth={sw} />
        <polygon
          points={`${xTriLeft},${cy - 11} ${xTriTip},${cy} ${xTriLeft},${cy + 11}`}
          fill={bodyFill}
          stroke={wireCol}
          strokeWidth={sw}
        />
        {/* Cathode bar (standard / Schottky S-wings / Zener angled wings) */}
        <line x1={xTriTip} y1={cy - 11} x2={xTriTip} y2={cy + 11} stroke={wireCol} strokeWidth={2.5} />
        {type === 'schottky_diode' && (
          <>
            <path d={`M ${xTriTip} ${cy - 11} h 4.5 v 3.5`} fill="none" stroke={wireCol} strokeWidth={2} />
            <path d={`M ${xTriTip} ${cy + 11} h -4.5 v -3.5`} fill="none" stroke={wireCol} strokeWidth={2} />
          </>
        )}
        {type === 'zener_diode' && (
          <>
            <line x1={xTriTip} y1={cy - 11} x2={xTriTip + 4.5} y2={cy - 14.5} stroke={wireCol} strokeWidth={2.2} />
            <line x1={xTriTip} y1={cy + 11} x2={xTriTip - 4.5} y2={cy + 14.5} stroke={wireCol} strokeWidth={2.2} />
          </>
        )}
        {!thumbnail && (
          <text
            x={cx}
            y={h - 3}
            textAnchor="middle"
            fontSize={7.5}
            fontWeight={700}
            fontFamily="IBM Plex Mono, monospace"
            fill={cond ? wireCol : '#64748B'}
          >
            {type === 'ideal_diode'
              ? cond
                ? 'FWD 0V'
                : 'IDEAL'
              : type === 'zener_diode'
                ? `${Number(properties?.vz ?? 5.1)}V Z`
                : type === 'schottky_diode'
                  ? `${Number(properties?.vf ?? 0.3)}V S`
                  : `${Number(properties?.vf ?? 0.7)}V`}
          </text>
        )}
      </g>
    );
  }

  if (type === 'bridge_rectifier') {
    const active = Boolean(simState?.energized);
    const bx = 14;
    const bw = w - 28;
    const by = 8;
    const bh = h - 16;
    return (
      <g>
        <line x1={0} y1={h * 0.3} x2={bx} y2={h * 0.3} stroke={stroke} strokeWidth={sw} />
        <line x1={0} y1={h * 0.7} x2={bx} y2={h * 0.7} stroke={stroke} strokeWidth={sw} />
        <line x1={bx + bw} y1={h * 0.3} x2={w} y2={h * 0.3} stroke={active ? '#DC2626' : stroke} strokeWidth={sw} />
        <line x1={bx + bw} y1={h * 0.7} x2={w} y2={h * 0.7} stroke="#2563EB" strokeWidth={sw} />
        <rect x={bx} y={by} width={bw} height={bh} rx={4} fill={active ? '#ECFDF5' : '#FFFFFF'} stroke={active ? '#059669' : stroke} strokeWidth={sw} />
        <polygon points={`${cx},${by + 7} ${cx + 20},${cy} ${cx},${by + bh - 7} ${cx - 20},${cy}`} fill="none" stroke={stroke} strokeWidth={1.4} />
        {!thumbnail && (
          <>
            <text x={bx + 4} y={h * 0.3 + 3} fontSize={7} fontWeight={700} fill="#475569">~</text>
            <text x={bx + 4} y={h * 0.7 + 3} fontSize={7} fontWeight={700} fill="#475569">~</text>
            <text x={bx + bw - 5} y={h * 0.3 + 3} textAnchor="end" fontSize={8} fontWeight={700} fill="#DC2626">+</text>
            <text x={bx + bw - 5} y={h * 0.7 + 3} textAnchor="end" fontSize={8} fontWeight={700} fill="#2563EB">−</text>
            <text x={cx} y={cy + 3} textAnchor="middle" fontSize={8} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill="#0F172A">
              {active ? `${(simState?.voltage ?? 0).toFixed(1)}V` : 'RECT'}
            </text>
          </>
        )}
      </g>
    );
  }

  if (type === 'transformer') {
    const np = Math.max(1, Number(properties?.primary_turns ?? 100));
    const ns = Math.max(1, Number(properties?.secondary_turns ?? 50));
    const active = Boolean(simState?.energized);
    const overloaded = Boolean(simState?.shortCircuit);
    const pStroke = overloaded ? '#DC2626' : active ? STROKE_ACTUATED : stroke;
    const sStroke = overloaded ? '#DC2626' : active ? '#0284C7' : stroke;
    const yTop = h * 0.3;
    const yBot = h * 0.7;
    const coilH = yBot - yTop;
    const arcStep = coilH / 3;
    const xPri = cx - 10;
    const xSec = cx + 10;
    return (
      <g>
        {/* Primary leads & winding coils */}
        <line x1={0} y1={yTop} x2={xPri} y2={yTop} stroke={pStroke} strokeWidth={sw} />
        <line x1={0} y1={yBot} x2={xPri} y2={yBot} stroke={pStroke} strokeWidth={sw} />
        {[0, 1, 2].map((i) => {
          const ya = yTop + i * arcStep;
          const yb = ya + arcStep;
          return (
            <path
              key={`p${i}`}
              d={`M ${xPri} ${ya} A 5 ${arcStep / 2} 0 0 1 ${xPri} ${yb}`}
              fill="none"
              stroke={pStroke}
              strokeWidth={sw}
            />
          );
        })}

        {/* Laminated iron core */}
        <line x1={cx - 2.5} y1={yTop - 3} x2={cx - 2.5} y2={yBot + 3} stroke={stroke} strokeWidth={1.8} />
        <line x1={cx + 2.5} y1={yTop - 3} x2={cx + 2.5} y2={yBot + 3} stroke={stroke} strokeWidth={1.8} />

        {/* Secondary winding coils & leads */}
        <line x1={xSec} y1={yTop} x2={w} y2={yTop} stroke={sStroke} strokeWidth={sw} />
        <line x1={xSec} y1={yBot} x2={w} y2={yBot} stroke={sStroke} strokeWidth={sw} />
        {[0, 1, 2].map((i) => {
          const ya = yTop + i * arcStep;
          const yb = ya + arcStep;
          return (
            <path
              key={`s${i}`}
              d={`M ${xSec} ${ya} A 5 ${arcStep / 2} 0 0 0 ${xSec} ${yb}`}
              fill="none"
              stroke={sStroke}
              strokeWidth={sw}
            />
          );
        })}

        {/* Winding polarity dots */}
        <circle cx={xPri - 6} cy={yTop + 4} r={1.8} fill={pStroke} />
        <circle cx={xSec + 6} cy={yTop + 4} r={1.8} fill={sStroke} />

        {!thumbnail && (
          <>
            <text
              x={cx}
              y={10}
              textAnchor="middle"
              fontSize={7.8}
              fontWeight={700}
              fontFamily="IBM Plex Mono, monospace"
              fill={overloaded ? '#DC2626' : '#475569'}
            >
              {np}:{ns}
            </text>
            <text
              x={cx}
              y={h - 3}
              textAnchor="middle"
              fontSize={7.5}
              fontWeight={700}
              fontFamily="IBM Plex Mono, monospace"
              fill={overloaded ? '#DC2626' : active ? '#0284C7' : '#64748B'}
            >
              {overloaded ? 'SHORT' : active ? `${(simState?.rmsVoltage ?? 0).toFixed(1)}V` : 'AC ISO'}
            </text>
          </>
        )}
      </g>
    );
  }

  // ---------- SIGNALING, PROTECTION & LEVEL-5 AUTOMATION MODULES ----------
  if (type === 'led_indicator') {
    const lit = Boolean(simState?.energized);
    const fault = Boolean(simState?.shortCircuit);
    const brightNorm = lit ? Math.max(0.28, Math.min(1, (simState?.ledBrightnessPct ?? 100) / 100)) : 0;
    const colorMap: Record<string, string> = {
      emerald: '#10B981',
      green: '#22C55E',
      amber: '#F59E0B',
      rose: '#F43F5E',
      red: '#EF4444',
      sky: '#0EA5E9',
      violet: '#8B5CF6',
      white: '#F8FAFC',
    };
    const rawC = String(properties?.color ?? 'emerald').toLowerCase();
    const cHex = colorMap[rawC] ?? (rawC.startsWith('#') ? rawC : '#10B981');
    const styleProp = String(properties?.led_style ?? '5mm');
    const domeR = styleProp === '3mm' ? 9 : styleProp === '10mm' ? 14 : styleProp === 'panel_22mm' ? 15 : 11.5;
    return (
      <g>
        <line x1={0} y1={cy} x2={cx - domeR} y2={cy} stroke={lit ? cHex : stroke} strokeWidth={sw} />
        <line x1={cx + domeR} y1={cy} x2={w} y2={cy} stroke={stroke} strokeWidth={sw} />
        {lit && (
          <circle
            cx={cx}
            cy={cy}
            r={domeR + 6}
            fill={fault ? '#F43F5E' : cHex}
            fillOpacity={0.22 * brightNorm}
          />
        )}
        {styleProp === 'panel_22mm' && (
          <circle
            cx={cx}
            cy={cy}
            r={domeR + 2.5}
            fill="#CBD5E1"
            stroke="#475569"
            strokeWidth={1.2}
          />
        )}
        <circle
          cx={cx}
          cy={cy}
          r={domeR}
          fill={lit ? cHex : '#E2E8F0'}
          fillOpacity={lit ? 0.35 + 0.65 * brightNorm : 0.45}
          stroke={fault ? '#DC2626' : lit ? '#0F172A' : stroke}
          strokeWidth={sw}
        />
        {/* Specular lens highlight */}
        <circle cx={cx - domeR * 0.32} cy={cy - domeR * 0.32} r={domeR * 0.24} fill="#FFFFFF" fillOpacity={lit ? 0.65 : 0.4} />
        <line x1={cx + domeR * 0.7} y1={cy - domeR - 3} x2={cx + domeR + 5} y2={cy - domeR - 8} stroke={lit ? cHex : '#94A3B8'} strokeWidth={1.5} />
        <line x1={cx + domeR + 1} y1={cy - domeR + 1} x2={cx + domeR + 9} y2={cy - domeR - 4} stroke={lit ? cHex : '#94A3B8'} strokeWidth={1.5} />
      </g>
    );
  }

  if (type === 'buzzer') {
    const on = Boolean(simState?.energized);
    return (
      <g>
        <line x1={0} y1={cy} x2={cx - 12} y2={cy} stroke={on ? '#D97706' : '#DC2626'} strokeWidth={sw} />
        <line x1={cx + 10} y1={cy} x2={w} y2={cy} stroke="#2563EB" strokeWidth={sw} />
        <rect
          x={cx - 13}
          y={cy - 9}
          width={6}
          height={18}
          rx={1.5}
          fill="#334155"
          stroke={stroke}
          strokeWidth={1.2}
        />
        <path
          d={`M ${cx - 8} ${cy - 8} L ${cx + 10} ${cy - 14} L ${cx + 10} ${cy + 14} L ${cx - 8} ${cy + 8} Z`}
          fill={on ? '#FEF3C7' : '#FFFFFF'}
          stroke={on ? '#D97706' : stroke}
          strokeWidth={sw}
        />
        <circle cx={cx + 2} cy={cy} r={3.2} fill={on ? '#D97706' : '#475569'} />
        {on && (
          <>
            <path d={`M ${cx + 14} ${cy - 8} A 8 8 0 0 1 ${cx + 14} ${cy + 8}`} fill="none" stroke="#D97706" strokeWidth={1.6} />
            <path d={`M ${cx + 18} ${cy - 12} A 13 13 0 0 1 ${cx + 18} ${cy + 12}`} fill="none" stroke="#D97706" strokeWidth={1.4} />
          </>
        )}
      </g>
    );
  }

  if (type === 'circuit_breaker') {
    const tripped = Boolean(simState?.tripped);
    const closed = properties?.actuated !== false && !tripped;
    return (
      <g>
        <line x1={0} y1={cy} x2={w * 0.25} y2={cy} stroke={stroke} strokeWidth={sw} />
        <line x1={w * 0.75} y1={cy} x2={w} y2={cy} stroke={stroke} strokeWidth={sw} />
        <circle cx={w * 0.25} cy={cy} r={2.1} fill="#FFFFFF" stroke={stroke} strokeWidth={1.4} />
        <circle cx={w * 0.75} cy={cy} r={2.1} fill="#FFFFFF" stroke={stroke} strokeWidth={1.4} />
        <line
          x1={w * 0.25}
          y1={cy}
          x2={w * 0.75}
          y2={closed ? cy : cy - 13}
          stroke={tripped ? '#DC2626' : closed ? '#059669' : stroke}
          strokeWidth={2.4}
        />
        {!thumbnail && (
          <text x={cx} y={cy + 14} textAnchor="middle" fontSize={7.8} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill={tripped ? '#DC2626' : '#475569'}>
            {tripped ? 'TRIPPED' : `${Number(properties?.rating_a ?? 6)}A MCB`}
          </text>
        )}
      </g>
    );
  }

  if (type === 'vfd_drive') {
    const on = Boolean(simState?.energized);
    const freq = Number(properties?.freq_hz ?? 50);
    const isSpwmPv = String(properties?.inverter_mode ?? '') === 'spwm_full_bridge';
    const bx = 14;
    const bw = w - 28;
    const by = 6;
    const bh = h - 12;

    if (isSpwmPv) {
      const scheme = String(properties?.spwm_scheme ?? 'unipolar').toUpperCase() === 'BIPOLAR' ? 'BIPOLAR' : 'UNIPOLAR';
      const pvM = simState?.pvInverterMetrics;
      const vOutTxt = pvM ? `${pvM.vOutRms.toFixed(1)}V` : on ? `${(simState?.rmsVoltage ?? 230).toFixed(1)}V` : 'OFF';
      const thdTxt = pvM ? `THD ${pvM.vOutThdPct.toFixed(1)}%` : `${Number(properties?.fs_khz ?? 10)}kHz`;
      const xL1 = bx + bw * 0.28;
      const xL2 = bx + bw * 0.72;
      const yTop = by + 17;
      const yBot = by + bh - 18;
      const yMid = (yTop + yBot) * 0.5;
      return (
        <g>
          {/* DC Link Inputs (DC+, DC-, EN) */}
          <line x1={0} y1={h * 0.25} x2={bx} y2={h * 0.25} stroke="#DC2626" strokeWidth={sw} />
          <line x1={0} y1={h * 0.55} x2={bx} y2={h * 0.55} stroke="#2563EB" strokeWidth={sw} />
          <line x1={0} y1={h * 0.85} x2={bx} y2={h * 0.85} stroke="#10B981" strokeWidth={sw} />
          {/* AC Bridge Outputs (U = +AC, V = Return) */}
          <line x1={bx + bw} y1={h * 0.3} x2={w} y2={h * 0.3} stroke={on ? '#F59E0B' : stroke} strokeWidth={sw} />
          <line x1={bx + bw} y1={h * 0.7} x2={w} y2={h * 0.7} stroke={stroke} strokeWidth={sw} />
          {/* Inverter Housing */}
          <rect x={bx} y={by} width={bw} height={bh} rx={4} fill="#0F172A" stroke={on ? '#38BDF8' : stroke} strokeWidth={sw} />
          {/* Top/Bottom DC rails */}
          <line x1={bx + 8} y1={yTop} x2={bx + bw - 8} y2={yTop} stroke="#EF4444" strokeWidth={1.1} />
          <line x1={bx + 8} y1={yBot} x2={bx + bw - 8} y2={yBot} stroke="#3B82F6" strokeWidth={1.1} />
          {/* Leg A (Q1/Q4) & Leg B (Q3/Q2) vertical trunks */}
          <line x1={xL1} y1={yTop} x2={xL1} y2={yBot} stroke="#64748B" strokeWidth={1} />
          <line x1={xL2} y1={yTop} x2={xL2} y2={yBot} stroke="#64748B" strokeWidth={1} />
          {/* 4 Switches + anti-parallel diodes D1..D4 + gate drivers G1..G4 */}
          {[
            { x: xL1, y: yTop + 12, q: 'Q1', g: 'G1' },
            { x: xL1, y: yBot - 12, q: 'Q4', g: 'G4' },
            { x: xL2, y: yTop + 12, q: 'Q3', g: 'G3' },
            { x: xL2, y: yBot - 12, q: 'Q2', g: 'G2' },
          ].map((swCell) => (
            <g key={swCell.q}>
              {/* Gate driver stub */}
              <line x1={swCell.x - 13} y1={swCell.y} x2={swCell.x - 6} y2={swCell.y} stroke="#22C55E" strokeWidth={1} />
              <rect
                x={swCell.x - 6}
                y={swCell.y - 5}
                width={12}
                height={10}
                rx={1.5}
                fill={on ? '#0EA5E9' : '#334155'}
                stroke="#E2E8F0"
                strokeWidth={0.8}
              />
              {!thumbnail && (
                <>
                  <text x={swCell.x - 15} y={swCell.y + 2.5} textAnchor="end" fontSize={5.8} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill="#86EFAC">
                    {swCell.g}
                  </text>
                  <text x={swCell.x} y={swCell.y + 2.3} textAnchor="middle" fontSize={5.6} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill="#FFFFFF">
                    {swCell.q}
                  </text>
                </>
              )}
              <polygon
                points={`${swCell.x + 8},${swCell.y + 3} ${swCell.x + 12},${swCell.y + 3} ${swCell.x + 10},${swCell.y - 3}`}
                fill={on ? '#F59E0B' : '#94A3B8'}
              />
            </g>
          ))}
          {/* Midpoint bridge taps */}
          <circle cx={xL1} cy={yMid} r={2} fill="#F59E0B" />
          <circle cx={xL2} cy={yMid} r={2} fill="#94A3B8" />
          {/* Header & Telemetry Readout */}
          <text x={cx} y={by + 11} textAnchor="middle" fontSize={7.0} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill="#38BDF8">
            1Φ VSI · {scheme}
          </text>
          {!thumbnail && (
            <text x={cx} y={by + bh - 5} textAnchor="middle" fontSize={7.0} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill={on ? '#34D399' : '#94A3B8'}>
              {vOutTxt} · {thdTxt}
            </text>
          )}
        </g>
      );
    }

    const dialAngle = ((Math.min(120, Math.max(1, freq)) / 120) * 260 - 130) * (Math.PI / 180);
    const dialX = bx + bw * 0.72;
    const dialY = by + bh * 0.64;
    return (
      <g>
        <line x1={0} y1={h * 0.25} x2={bx} y2={h * 0.25} stroke="#DC2626" strokeWidth={sw} />
        <line x1={0} y1={h * 0.55} x2={bx} y2={h * 0.55} stroke="#2563EB" strokeWidth={sw} />
        <line x1={0} y1={h * 0.85} x2={bx} y2={h * 0.85} stroke="#10B981" strokeWidth={sw} />
        <line x1={bx + bw} y1={h * 0.3} x2={w} y2={h * 0.3} stroke={on ? '#D97706' : stroke} strokeWidth={sw} />
        <line x1={bx + bw} y1={h * 0.7} x2={w} y2={h * 0.7} stroke={stroke} strokeWidth={sw} />
        {/* Industrial VFD Housing + Top Cooling Louvers */}
        <rect x={bx} y={by} width={bw} height={bh} rx={4} fill="#1E293B" stroke={on ? '#0EA5E9' : stroke} strokeWidth={sw} />
        <line x1={bx + 8} y1={by + 4} x2={bx + bw - 8} y2={by + 4} stroke="#475569" strokeWidth={1.2} strokeDasharray="4 2" />
        {/* Recessed Digital 7-Seg Display */}
        <rect x={bx + 8} y={by + 8} width={bw - 16} height={22} rx={2.5} fill="#090D16" stroke="#334155" strokeWidth={1} />
        <text x={cx} y={by + 23} textAnchor="middle" fontSize={10} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill={on ? '#F97316' : '#64748B'}>
          {freq.toFixed(1)} Hz
        </text>
        {/* Operator Keypad (RUN / STOP) */}
        <rect x={bx + 9} y={dialY - 7} width={15} height={11} rx={1.5} fill="#059669" stroke="#047857" strokeWidth={0.8} />
        <rect x={bx + 27} y={dialY - 7} width={15} height={11} rx={1.5} fill="#DC2626" stroke="#B91C1C" strokeWidth={0.8} />
        {/* Rotary Frequency Potentiometer */}
        <circle cx={dialX} cy={dialY} r={7} fill="#0F172A" stroke="#64748B" strokeWidth={1} />
        <line
          x1={dialX}
          y1={dialY}
          x2={dialX + Math.sin(dialAngle) * 5}
          y2={dialY - Math.cos(dialAngle) * 5}
          stroke="#F59E0B"
          strokeWidth={1.6}
          strokeLinecap="round"
        />
        {!thumbnail && (
          <text x={cx} y={by + bh - 4} textAnchor="middle" fontSize={6.8} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill="#94A3B8">
            VFD DRIVE
          </text>
        )}
      </g>
    );
  }

  if (type === 'buck_converter') {
    const on = Boolean(simState?.energized);
    const vOut = Number(properties?.v_out ?? 12);
    const bx = 12;
    const bw = w - 24;
    const by = 8;
    const bh = h - 16;
    return (
      <g>
        <line x1={0} y1={cy} x2={bx} y2={cy} stroke="#DC2626" strokeWidth={sw} />
        <line x1={bx + bw} y1={cy} x2={w} y2={cy} stroke={on ? '#059669' : stroke} strokeWidth={sw} />
        <line x1={cx} y1={by + bh} x2={cx} y2={h} stroke="#2563EB" strokeWidth={sw} />
        <rect x={bx} y={by} width={bw} height={bh} rx={4} fill={on ? '#ECFDF5' : '#FFFFFF'} stroke={on ? '#059669' : stroke} strokeWidth={sw} />
        <text x={cx} y={cy - 1} textAnchor="middle" fontSize={9} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill="#0F172A">
          DC/DC
        </text>
        {!thumbnail && (
          <text x={cx} y={cy + 11} textAnchor="middle" fontSize={8} fontWeight={600} fontFamily="IBM Plex Mono, monospace" fill="#059669">
            {on ? `${(simState?.voltage ?? vOut).toFixed(1)}V` : `->${vOut}V`}
          </text>
        )}
      </g>
    );
  }

  if (type === 'ssr_module') {
    const on = Boolean(simState?.energized);
    const forced = Boolean(properties?.actuated);
    const active = on || forced;
    const bx = 12;
    const bw = w - 24;
    const by = 6;
    const bh = h - 12;
    const yTop = h * 0.3;
    const yBot = h * 0.7;
    const ledX = bx + bw * 0.25;
    const triacX = bx + bw * 0.73;
    return (
      <g>
        {/* DC Control Input Leads */}
        <line x1={0} y1={yTop} x2={bx + 4} y2={yTop} stroke="#DC2626" strokeWidth={sw} />
        <line x1={0} y1={yBot} x2={bx + 4} y2={yBot} stroke="#2563EB" strokeWidth={sw} />
        {/* AC Power Output Leads */}
        <line x1={bx + bw - 4} y1={yTop} x2={w} y2={yTop} stroke={active ? '#D97706' : stroke} strokeWidth={sw} />
        <line x1={bx + bw - 4} y1={yBot} x2={w} y2={yBot} stroke={active ? '#D97706' : stroke} strokeWidth={sw} />
        {/* Housing */}
        <rect
          x={bx}
          y={by}
          width={bw}
          height={bh}
          rx={4}
          fill={active ? '#FFFBEB' : '#F8FAFC'}
          stroke={active ? '#D97706' : stroke}
          strokeWidth={sw}
        />
        {/* Galvanic Isolation Barrier */}
        <line
          x1={cx}
          y1={by + 5}
          x2={cx}
          y2={by + bh - 5}
          stroke="#94A3B8"
          strokeWidth={1.1}
          strokeDasharray="2.5 2"
        />
        {/* Optocoupler LED (DC Control Stage) */}
        <line x1={bx + 4} y1={yTop} x2={ledX} y2={yTop} stroke="#DC2626" strokeWidth={1.3} />
        <line x1={ledX} y1={yTop} x2={ledX} y2={cy - 6} stroke="#DC2626" strokeWidth={1.3} />
        <polygon
          points={`${ledX - 5},${cy - 6} ${ledX + 5},${cy - 6} ${ledX},${cy + 4}`}
          fill={active ? '#EF4444' : '#E2E8F0'}
          stroke={active ? '#B91C1C' : '#475569'}
          strokeWidth={1.2}
        />
        <line x1={ledX - 5} y1={cy + 4} x2={ledX + 5} y2={cy + 4} stroke={active ? '#B91C1C' : '#475569'} strokeWidth={1.4} />
        <line x1={ledX} y1={cy + 4} x2={ledX} y2={yBot} stroke="#2563EB" strokeWidth={1.3} />
        <line x1={bx + 4} y1={yBot} x2={ledX} y2={yBot} stroke="#2563EB" strokeWidth={1.3} />
        {/* Optical Coupling Arrows */}
        <line x1={cx - 7} y1={cy - 4} x2={cx + 6} y2={cy - 4} stroke={active ? '#F59E0B' : '#94A3B8'} strokeWidth={1.2} />
        <polygon points={`${cx + 6},${cy - 4} ${cx + 2},${cy - 6.5} ${cx + 2},${cy - 1.5}`} fill={active ? '#F59E0B' : '#94A3B8'} />
        <line x1={cx - 7} y1={cy + 3} x2={cx + 6} y2={cy + 3} stroke={active ? '#F59E0B' : '#94A3B8'} strokeWidth={1.2} />
        <polygon points={`${cx + 6},${cy + 3} ${cx + 2},${cy + 0.5} ${cx + 2},${cy + 5.5}`} fill={active ? '#F59E0B' : '#94A3B8'} />
        {/* TRIAC / AC Solid-State Output Switch */}
        <line x1={triacX} y1={yTop} x2={bx + bw - 4} y2={yTop} stroke={active ? '#D97706' : stroke} strokeWidth={1.5} />
        <line x1={triacX} y1={yBot} x2={bx + bw - 4} y2={yBot} stroke={active ? '#D97706' : stroke} strokeWidth={1.5} />
        <line x1={triacX} y1={yTop} x2={triacX} y2={cy - 7} stroke={active ? '#D97706' : stroke} strokeWidth={1.4} />
        <line x1={triacX} y1={cy + 7} x2={triacX} y2={yBot} stroke={active ? '#D97706' : stroke} strokeWidth={1.4} />
        {/* Anti-parallel SCR / TRIAC symbol */}
        <polygon
          points={`${triacX - 6},${cy - 7} ${triacX},${cy - 7} ${triacX - 3},${cy + 7}`}
          fill={active ? '#F59E0B' : '#FFFFFF'}
          stroke={active ? '#B45309' : '#475569'}
          strokeWidth={1.1}
        />
        <polygon
          points={`${triacX},${cy + 7} ${triacX + 6},${cy + 7} ${triacX + 3},${cy - 7}`}
          fill={active ? '#F59E0B' : '#FFFFFF'}
          stroke={active ? '#B45309' : '#475569'}
          strokeWidth={1.1}
        />
        {/* Gate status LED */}
        <circle cx={bx + 9} cy={by + 8} r={2.7} fill={active ? '#10B981' : '#94A3B8'} />
        {!thumbnail && (
          <>
            <text x={cx} y={by + 11} textAnchor="middle" fontSize={7.2} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill="#0F172A">
              SSR
            </text>
            <text x={bx + 15} y={by + bh - 4} textAnchor="middle" fontSize={6.5} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill="#2563EB">
              DC
            </text>
            <text x={bx + bw - 13} y={by + bh - 4} textAnchor="middle" fontSize={6.5} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill={active ? '#B45309' : '#475569'}>
              AC
            </text>
          </>
        )}
      </g>
    );
  }

  // ---------- PROTEUS LOGIC, SEMICONDUCTORS, MOTORS & DISPLAYS ----------
  if (type === 'logic_state') {
    const high = Boolean(properties?.actuated);
    const highV = Number(properties?.high_v ?? 5);
    const bx = 6;
    const bw = w - 20;
    const by = 6;
    const bh = h - 12;
    return (
      <g>
        <line x1={bx + bw} y1={cy} x2={w} y2={cy} stroke={high ? '#EF4444' : stroke} strokeWidth={sw} />
        <rect
          x={bx}
          y={by}
          width={bw}
          height={bh}
          rx={5}
          fill={high ? '#FEE2E2' : '#F1F5F9'}
          stroke={high ? '#DC2626' : stroke}
          strokeWidth={sw}
        />
        <rect
          x={bx + 4}
          y={by + 4}
          width={bw - 8}
          height={bh - 8}
          rx={3}
          fill={high ? '#DC2626' : '#334155'}
        />
        <text
          x={bx + bw / 2}
          y={cy + 6}
          textAnchor="middle"
          fontSize={16}
          fontWeight={800}
          fontFamily="IBM Plex Mono, monospace"
          fill="#FFFFFF"
        >
          {high ? '1' : '0'}
        </text>
        {!thumbnail && (
          <text
            x={bx + bw + 6}
            y={cy - 5}
            textAnchor="middle"
            fontSize={7}
            fontWeight={700}
            fontFamily="IBM Plex Mono, monospace"
            fill={high ? '#DC2626' : '#64748B'}
          >
            {high ? `${highV}V` : '0V'}
          </text>
        )}
      </g>
    );
  }

  if (type === 'logic_probe') {
    const isHi = Boolean(simState?.logicOut);
    const isFloating = simState ? Boolean(simState.open) : true;
    const labelChar = isFloating ? '?' : isHi ? '1' : '0';
    const boxFill = isFloating ? '#334155' : isHi ? '#DC2626' : '#0284C7';
    const boxStroke = isFloating ? '#64748B' : isHi ? '#EF4444' : '#38BDF8';
    const bx = 14;
    const bw = w - 20;
    const by = 6;
    const bh = h - 12;
    return (
      <g>
        <line x1={0} y1={cy} x2={bx} y2={cy} stroke={boxStroke} strokeWidth={sw} />
        <rect x={bx} y={by} width={bw} height={bh} rx={5} fill={boxFill} stroke={boxStroke} strokeWidth={sw} />
        <text
          x={bx + bw / 2}
          y={cy + 6}
          textAnchor="middle"
          fontSize={17}
          fontWeight={800}
          fontFamily="IBM Plex Mono, monospace"
          fill="#FFFFFF"
        >
          {labelChar}
        </text>
      </g>
    );
  }

  if (type === 'clock_generator') {
    const running = properties?.running !== false;
    const high = Boolean(simState?.logicOut);
    const freqHz = Number(properties?.freq_hz ?? 2);
    const bx = 6;
    const bw = w - 20;
    const by = 6;
    const bh = h - 12;
    return (
      <g>
        <line x1={bx + bw} y1={cy} x2={w} y2={cy} stroke={high ? '#10B981' : stroke} strokeWidth={sw} />
        <rect
          x={bx}
          y={by}
          width={bw}
          height={bh}
          rx={4}
          fill="#0F172A"
          stroke={high ? '#10B981' : stroke}
          strokeWidth={sw}
        />
        <polyline
          points={`${bx + 8},${cy + 5} ${bx + 15},${cy + 5} ${bx + 15},${cy - 7} ${bx + 26},${cy - 7} ${bx + 26},${cy + 5} ${bx + 36},${cy + 5} ${bx + 36},${cy - 7} ${bx + 47},${cy - 7} ${bx + 47},${cy + 5} ${bx + 54},${cy + 5}`}
          fill="none"
          stroke={high ? '#34D399' : running ? '#38BDF8' : '#64748B'}
          strokeWidth={1.8}
          strokeLinejoin="round"
        />
        <circle cx={bx + bw - 8} cy={by + 8} r={2.8} fill={high ? '#10B981' : running ? '#475569' : '#DC2626'} />
        {!thumbnail && (
          <text
            x={bx + bw / 2}
            y={by + bh - 4}
            textAnchor="middle"
            fontSize={7.5}
            fontWeight={700}
            fontFamily="IBM Plex Mono, monospace"
            fill="#CBD5E1"
          >
            CLK {freqHz}Hz
          </text>
        )}
      </g>
    );
  }

  if (type === 'npn_transistor') {
    const on = Boolean(simState?.actuated);
    const jx = cx - 4;
    const activeStroke = on ? '#059669' : stroke;
    return (
      <g>
        <circle
          cx={cx + 2}
          cy={cy}
          r={Math.min(w, h) * 0.34}
          fill={on ? '#ECFDF5' : '#FFFFFF'}
          stroke={activeStroke}
          strokeWidth={sw}
        />
        {/* Base lead & vertical bar */}
        <line x1={0} y1={cy} x2={jx} y2={cy} stroke={activeStroke} strokeWidth={sw} />
        <line x1={jx} y1={cy - 14} x2={jx} y2={cy + 14} stroke={activeStroke} strokeWidth={2.6} />
        {/* Collector lead */}
        <line x1={cx} y1={0} x2={cx} y2={cy - 18} stroke={activeStroke} strokeWidth={sw} />
        <line x1={cx} y1={cy - 18} x2={jx} y2={cy - 6} stroke={activeStroke} strokeWidth={1.8} />
        {/* Emitter lead + outward NPN arrow */}
        <line x1={jx} y1={cy + 6} x2={cx} y2={cy + 18} stroke={activeStroke} strokeWidth={1.8} />
        <line x1={cx} y1={cy + 18} x2={cx} y2={h} stroke={activeStroke} strokeWidth={sw} />
        <polygon
          points={`${cx - 1},${cy + 17} ${cx - 8},${cy + 16} ${cx - 5},${cy + 10}`}
          fill={activeStroke}
        />
        {!thumbnail && (
          <text
            x={cx + 15}
            y={cy + 3}
            textAnchor="middle"
            fontSize={7.5}
            fontWeight={700}
            fontFamily="IBM Plex Mono, monospace"
            fill={on ? '#059669' : '#64748B'}
          >
            NPN
          </text>
        )}
      </g>
    );
  }

  if (type === 'nmos_fet') {
    const on = Boolean(simState?.actuated);
    const gx = cx - 8;
    const chX = cx;
    const activeStroke = on ? '#0284C7' : stroke;
    return (
      <g>
        <circle
          cx={cx + 2}
          cy={cy}
          r={Math.min(w, h) * 0.34}
          fill={on ? '#F0F9FF' : '#FFFFFF'}
          stroke={activeStroke}
          strokeWidth={sw}
        />
        {/* Insulated Gate */}
        <line x1={0} y1={cy} x2={gx} y2={cy} stroke={activeStroke} strokeWidth={sw} />
        <line x1={gx} y1={cy - 13} x2={gx} y2={cy + 13} stroke={activeStroke} strokeWidth={2} />
        {/* Enhancement 3-segment vertical channel */}
        <line x1={chX} y1={cy - 14} x2={chX} y2={cy - 6} stroke={activeStroke} strokeWidth={2.2} />
        <line x1={chX} y1={cy - 3} x2={chX} y2={cy + 3} stroke={activeStroke} strokeWidth={2.2} />
        <line x1={chX} y1={cy + 6} x2={chX} y2={cy + 14} stroke={activeStroke} strokeWidth={2.2} />
        {/* Drain */}
        <line x1={cx} y1={0} x2={cx} y2={cy - 14} stroke={activeStroke} strokeWidth={sw} />
        <line x1={chX} y1={cy - 10} x2={cx + 14} y2={cy - 10} stroke={activeStroke} strokeWidth={1.6} />
        <line x1={cx + 14} y1={cy - 10} x2={cx + 14} y2={cy + 10} stroke={activeStroke} strokeWidth={1.2} strokeDasharray="2 2" />
        {/* Source + substrate arrow */}
        <line x1={chX} y1={cy + 10} x2={cx + 14} y2={cy + 10} stroke={activeStroke} strokeWidth={1.6} />
        <line x1={cx} y1={cy + 14} x2={cx} y2={h} stroke={activeStroke} strokeWidth={sw} />
        <line x1={chX + 1} y1={cy} x2={cx + 14} y2={cy} stroke={activeStroke} strokeWidth={1.5} />
        <polygon points={`${chX + 1},${cy} ${chX + 7},${cy - 3} ${chX + 7},${cy + 3}`} fill={activeStroke} />
        {!thumbnail && (
          <text
            x={cx + 18}
            y={cy + 3}
            textAnchor="middle"
            fontSize={7}
            fontWeight={700}
            fontFamily="IBM Plex Mono, monospace"
            fill={on ? '#0284C7' : '#64748B'}
          >
            FET
          </text>
        )}
      </g>
    );
  }

  if (type === 'optocoupler') {
    const on = Boolean(simState?.actuated);
    const bx = 12;
    const bw = w - 24;
    const by = 6;
    const bh = h - 12;
    const yTop = h * 0.28;
    const yBot = h * 0.72;
    const ledX = bx + bw * 0.28;
    const trX = bx + bw * 0.72;
    return (
      <g>
        <line x1={0} y1={yTop} x2={bx} y2={yTop} stroke="#DC2626" strokeWidth={sw} />
        <line x1={0} y1={yBot} x2={bx} y2={yBot} stroke="#2563EB" strokeWidth={sw} />
        <line x1={bx + bw} y1={yTop} x2={w} y2={yTop} stroke={on ? '#059669' : stroke} strokeWidth={sw} />
        <line x1={bx + bw} y1={yBot} x2={w} y2={yBot} stroke={on ? '#059669' : stroke} strokeWidth={sw} />
        <rect x={bx} y={by} width={bw} height={bh} rx={4} fill={on ? '#ECFDF5' : '#FFFFFF'} stroke={on ? '#059669' : stroke} strokeWidth={sw} />
        {/* Internal LED */}
        <line x1={bx} y1={yTop} x2={ledX} y2={yTop} stroke="#475569" strokeWidth={1.3} />
        <line x1={bx} y1={yBot} x2={ledX} y2={yBot} stroke="#475569" strokeWidth={1.3} />
        <line x1={ledX} y1={yTop} x2={ledX} y2={cy - 6} stroke="#475569" strokeWidth={1.3} />
        <line x1={ledX} y1={cy + 6} x2={ledX} y2={yBot} stroke="#475569" strokeWidth={1.3} />
        <polygon points={`${ledX - 5},${cy - 6} ${ledX + 5},${cy - 6} ${ledX},${cy + 5}`} fill={on ? '#EF4444' : '#CBD5E1'} stroke="#475569" strokeWidth={1.1} />
        <line x1={ledX - 5} y1={cy + 5} x2={ledX + 5} y2={cy + 5} stroke="#475569" strokeWidth={1.4} />
        {/* Optical rays */}
        <line x1={cx - 6} y1={cy - 3} x2={cx + 6} y2={cy - 3} stroke={on ? '#F59E0B' : '#94A3B8'} strokeWidth={1.2} />
        <polygon points={`${cx + 6},${cy - 3} ${cx + 2},${cy - 5.5} ${cx + 2},${cy - 0.5}`} fill={on ? '#F59E0B' : '#94A3B8'} />
        <line x1={cx - 6} y1={cy + 4} x2={cx + 6} y2={cy + 4} stroke={on ? '#F59E0B' : '#94A3B8'} strokeWidth={1.2} />
        <polygon points={`${cx + 6},${cy + 4} ${cx + 2},${cy + 1.5} ${cx + 2},${cy + 6.5}`} fill={on ? '#F59E0B' : '#94A3B8'} />
        {/* Phototransistor */}
        <line x1={trX} y1={cy - 10} x2={trX} y2={cy + 10} stroke={on ? '#059669' : '#475569'} strokeWidth={2} />
        <line x1={trX} y1={cy - 5} x2={trX + 8} y2={yTop} stroke={on ? '#059669' : '#475569'} strokeWidth={1.4} />
        <line x1={trX + 8} y1={yTop} x2={bx + bw} y2={yTop} stroke={on ? '#059669' : '#475569'} strokeWidth={1.4} />
        <line x1={trX} y1={cy + 5} x2={trX + 8} y2={yBot} stroke={on ? '#059669' : '#475569'} strokeWidth={1.4} />
        <line x1={trX + 8} y1={yBot} x2={bx + bw} y2={yBot} stroke={on ? '#059669' : '#475569'} strokeWidth={1.4} />
        {!thumbnail && (
          <text x={cx} y={by + 10} textAnchor="middle" fontSize={6.8} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill="#334155">
            PC817
          </text>
        )}
      </g>
    );
  }

  if (type === 'dc_motor') {
    const on = Boolean(simState?.energized);
    const rpm = simState?.speed ?? 0;
    const angle = simState?.angle ?? 0;
    const r = Math.min(w, h) * 0.34;
    const rad = (angle * Math.PI) / 180;
    return (
      <g>
        <line x1={0} y1={cy} x2={cx - r - 6} y2={cy} stroke={on ? '#D97706' : stroke} strokeWidth={sw} />
        <line x1={cx + r + 6} y1={cy} x2={w} y2={cy} stroke={stroke} strokeWidth={sw} />
        {/* Motor Brushes */}
        <rect x={cx - r - 6} y={cy - 5} width={6} height={10} fill="#475569" />
        <rect x={cx + r} y={cy - 5} width={6} height={10} fill="#475569" />
        <circle
          cx={cx}
          cy={cy}
          r={r}
          fill={on ? '#FEF3C7' : '#F8FAFC'}
          stroke={on ? '#D97706' : stroke}
          strokeWidth={sw}
        />
        {/* Rotating rotor bar */}
        <line
          x1={cx - Math.cos(rad) * (r - 5)}
          y1={cy - Math.sin(rad) * (r - 5)}
          x2={cx + Math.cos(rad) * (r - 5)}
          y2={cy + Math.sin(rad) * (r - 5)}
          stroke={on ? '#D97706' : '#94A3B8'}
          strokeWidth={2}
          strokeDasharray="3 3"
        />
        <circle cx={cx} cy={cy} r={10} fill="#FFFFFF" stroke={on ? '#B45309' : '#64748B'} strokeWidth={1.2} />
        <text x={cx} y={cy + 4} textAnchor="middle" fontSize={11} fontWeight={800} fontFamily="IBM Plex Mono, monospace" fill="#0F172A">
          M
        </text>
        {!thumbnail && on && (
          <text
            x={cx}
            y={h - 3}
            textAnchor="middle"
            fontSize={7.2}
            fontWeight={700}
            fontFamily="IBM Plex Mono, monospace"
            fill="#B45309"
          >
            {rpm >= 0 ? 'CW' : 'CCW'} {Math.abs(Math.round(rpm))}RPM
          </text>
        )}
      </g>
    );
  }

  if (SERVO_TYPES.has(type)) {
    const angle = simState?.angle ?? 90;
    const powered = Boolean(simState?.energized);
    const bx = 18;
    const bw = w - 24;
    const by = 10;
    const bh = h - 20;
    const hubX = bx + bw * 0.68;
    const hubY = cy;
    const hornAngleDeg = angle - 90;
    return (
      <g>
        {/* 3-wire ribbon (VCC red, GND black/blue, PWM orange/yellow) */}
        <line x1={0} y1={h * 0.22} x2={bx} y2={h * 0.22} stroke="#DC2626" strokeWidth={sw} />
        <line x1={0} y1={h * 0.5} x2={bx} y2={h * 0.5} stroke="#2563EB" strokeWidth={sw} />
        <line x1={0} y1={h * 0.78} x2={bx} y2={h * 0.78} stroke="#F59E0B" strokeWidth={sw} />
        {/* Mounting tabs */}
        <rect x={bx - 3} y={by + 8} width={bw + 6} height={bh - 16} rx={2} fill="#1D4ED8" stroke="#1E3A8A" strokeWidth={1} />
        {/* SG90 Blue Translucent Body */}
        <rect x={bx} y={by} width={bw} height={bh} rx={4} fill="#2563EB" stroke={powered ? '#38BDF8' : stroke} strokeWidth={sw} />
        <text x={bx + 20} y={by + 14} textAnchor="middle" fontSize={7.2} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill="#DBEAFE">
          SG90
        </text>
        {/* Gearbox collar */}
        <circle cx={hubX} cy={hubY} r={16} fill="#1E40AF" stroke="#60A5FA" strokeWidth={1} />
        {/* Rotating white servo horn */}
        <g transform={`translate(${hubX}, ${hubY}) rotate(${hornAngleDeg})`}>
          <rect x={-4} y={-22} width={8} height={28} rx={4} fill="#F8FAFC" stroke="#334155" strokeWidth={1.2} />
          <circle cx={0} cy={0} r={4.5} fill="#CBD5E1" stroke="#334155" strokeWidth={1} />
          <circle cx={0} cy={-16} r={1.6} fill="#0F172A" />
        </g>
        {!thumbnail && (
          <text x={bx + 22} y={by + bh - 6} textAnchor="middle" fontSize={8.5} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill="#FFFFFF">
            {Math.round(angle)}°
          </text>
        )}
      </g>
    );
  }

  if (type === 'seven_seg') {
    const val = Math.max(0, Math.min(15, Math.floor(simState?.count ?? 0)));
    const active = Boolean(simState?.energized);
    const segPatterns: Record<number, number> = {
      0: 0b0111111,
      1: 0b0000110,
      2: 0b1011011,
      3: 0b1001111,
      4: 0b1100110,
      5: 0b1101101,
      6: 0b1111101,
      7: 0b0000111,
      8: 0b1111111,
      9: 0b1101111,
      10: 0b1110111,
      11: 0b1111100,
      12: 0b0111001,
      13: 0b1011110,
      14: 0b1111001,
      15: 0b1110001,
    };
    const mask = active ? segPatterns[val] ?? 0 : 0;
    const rawColor = String(properties?.color ?? 'red').toLowerCase();
    const segOnColor =
      rawColor === 'emerald' || rawColor === 'green'
        ? '#22C55E'
        : rawColor === 'amber'
          ? '#F59E0B'
          : rawColor === 'sky' || rawColor === 'blue'
            ? '#38BDF8'
            : '#EF4444';
    const segOffColor = '#1E293B';
    const bx = 14;
    const bw = w - 22;
    const by = 6;
    const bh = h - 18;
    const sx = bx + 12;
    const swSeg = bw - 24;
    const syTop = by + 11;
    const syMid = by + bh * 0.5;
    const syBot = by + bh - 11;
    const seg = (bit: number) => ((mask >> bit) & 1 ? segOnColor : segOffColor);
    return (
      <g>
        {[0.2, 0.4, 0.6, 0.8].map((frac, idx) => (
          <line key={idx} x1={0} y1={h * frac} x2={bx} y2={h * frac} stroke={stroke} strokeWidth={sw} />
        ))}
        <line x1={cx} y1={by + bh} x2={cx} y2={h} stroke="#2563EB" strokeWidth={sw} />
        <rect x={bx} y={by} width={bw} height={bh} rx={5} fill="#090D16" stroke={active ? segOnColor : stroke} strokeWidth={sw} />
        {/* a (bit 0) */}
        <line x1={sx + 3} y1={syTop} x2={sx + swSeg - 3} y2={syTop} stroke={seg(0)} strokeWidth={4.5} strokeLinecap="round" />
        {/* b (bit 1) */}
        <line x1={sx + swSeg} y1={syTop + 3} x2={sx + swSeg} y2={syMid - 3} stroke={seg(1)} strokeWidth={4.5} strokeLinecap="round" />
        {/* c (bit 2) */}
        <line x1={sx + swSeg} y1={syMid + 3} x2={sx + swSeg} y2={syBot - 3} stroke={seg(2)} strokeWidth={4.5} strokeLinecap="round" />
        {/* d (bit 3) */}
        <line x1={sx + 3} y1={syBot} x2={sx + swSeg - 3} y2={syBot} stroke={seg(3)} strokeWidth={4.5} strokeLinecap="round" />
        {/* e (bit 4) */}
        <line x1={sx} y1={syMid + 3} x2={sx} y2={syBot - 3} stroke={seg(4)} strokeWidth={4.5} strokeLinecap="round" />
        {/* f (bit 5) */}
        <line x1={sx} y1={syTop + 3} x2={sx} y2={syMid - 3} stroke={seg(5)} strokeWidth={4.5} strokeLinecap="round" />
        {/* g (bit 6) */}
        <line x1={sx + 3} y1={syMid} x2={sx + swSeg - 3} y2={syMid} stroke={seg(6)} strokeWidth={4.5} strokeLinecap="round" />
        {/* dp */}
        <circle cx={bx + bw - 7} cy={syBot + 2} r={2.2} fill={active ? segOnColor : segOffColor} />
      </g>
    );
  }

  if (type === 'lcd_16x2') {
    const on = Boolean(simState?.energized);
    const blueBacklight = String(properties?.backlight_color ?? 'green') === 'blue';
    const line1 = String(simState?.displayLines?.[0] ?? properties?.line1 ?? 'RoboSim').slice(0, 16);
    const line2 = String(simState?.displayLines?.[1] ?? properties?.line2 ?? 'Ready 5.0V').slice(0, 16);
    const bx = 4;
    const bw = w - 8;
    const by = 4;
    const bh = h - 18;
    const screenBg = on ? (blueBacklight ? '#1D4ED8' : '#84CC16') : '#334155';
    const screenFg = on ? (blueBacklight ? '#EFF6FF' : '#0F172A') : '#64748B';
    return (
      <g>
        {[0.12, 0.24, 0.4, 0.52, 0.66, 0.76, 0.86, 0.94].map((frac, idx) => (
          <line key={idx} x1={w * frac} y1={by + bh} x2={w * frac} y2={h} stroke="#D97706" strokeWidth={1.6} />
        ))}
        {/* Dark green PCB bezel */}
        <rect x={bx} y={by} width={bw} height={bh} rx={4} fill="#14532D" stroke={on ? '#22C55E' : stroke} strokeWidth={sw} />
        {/* Mounting holes */}
        <circle cx={bx + 6} cy={by + 6} r={2.2} fill="#FCD34D" />
        <circle cx={bx + bw - 6} cy={by + 6} r={2.2} fill="#FCD34D" />
        {/* Metallic LCD bezel */}
        <rect x={bx + 10} y={by + 8} width={bw - 20} height={bh - 18} rx={2} fill="#1E293B" stroke="#475569" strokeWidth={1} />
        {/* Backlit active matrix */}
        <rect x={bx + 15} y={by + 13} width={bw - 30} height={bh - 28} rx={1.5} fill={screenBg} />
        <text
          x={bx + 20}
          y={by + 28}
          fontSize={10.5}
          fontWeight={700}
          fontFamily="IBM Plex Mono, monospace"
          fill={screenFg}
        >
          {on ? line1 : '                '}
        </text>
        <text
          x={bx + 20}
          y={by + 44}
          fontSize={10.5}
          fontWeight={700}
          fontFamily="IBM Plex Mono, monospace"
          fill={screenFg}
        >
          {on ? line2 : '     LCD OFF    '}
        </text>
        {!thumbnail && (
          <text x={cx} y={by + bh - 2.5} textAnchor="middle" fontSize={6} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill="#BBF7D0">
            VCC GND · RS EN · D4 D5 D6 D7
          </text>
        )}
      </g>
    );
  }

  // ---------- MICROCONTROLLER BOARDS & CHIPS (ESP / STM32 / ARDUINO / ATMEGA / PICO) ----------
  if (isMcuBoardType(type)) {
    const spec = MCU_BOARD_SPECS[type];
    const powered = Boolean(simState?.energized);
    const inReset = Boolean(
      simState?.mcuMemory?.phase === 'RESET' || (simState?.mcuMemory as any)?.resetActive
    );
    const padX = Math.max(9, Math.min(13, w * 0.04));
    const padY = Math.max(8, Math.min(13, h * 0.085));
    const bw = w - padX * 2;
    const bh = h - padY * 2;
    const ledActive = powered && !inReset && Boolean(simState?.plcOutputs?.[spec.ledPin]);
    const isFirmware = String(properties?.mode ?? '') === 'firmware';
    const isBareDip = type === 'atmega8' || type === 'atmega32';
    const isNucleoBoard =
      type === 'stm32_nucleo' || type === 'stm32_nucleo_g431' || type === 'stm32_nucleo_h7';
    const isEspCam = type === 'esp32_cam';
    const isEspWifiBoard =
      type === 'esp32_devkit' ||
      type === 'esp32_s3' ||
      type === 'esp32_c3' ||
      type === 'esp32_c6' ||
      type === 'esp32_s2' ||
      type === 'esp8266_nodemcu' ||
      type === 'esp8266_d1_mini' ||
      type === 'arduino_nano_esp32';
    const isArduinoFullBoard =
      type === 'mcu_arduino' ||
      type === 'arduino_mega' ||
      type === 'arduino_uno_r4' ||
      type === 'arduino_leonardo' ||
      type === 'arduino_due';
    const isCompactAvrBoard =
      type === 'arduino_nano' || type === 'arduino_pro_mini' || type === 'arduino_micro';
    const isStm32PillBoard =
      type === 'stm32_bluepill' || type === 'stm32_blackpill' || type === 'stm32_discovery';

    const labelColor = isNucleoBoard ? '#0F172A' : '#E2E8F0';
    const outLabelColor = isNucleoBoard ? '#B45309' : '#FDE68A';
    const resetLabelColor = isNucleoBoard ? '#BE123C' : '#FDA4AF';
    const powerLabelColor = isNucleoBoard ? '#B91C1C' : '#FCA5A5';
    const gndLabelColor = isNucleoBoard ? '#1D4ED8' : '#93C5FD';

    // Real-life stepped Uno/Mega PCB silhouette
    const unoPath = `M ${padX} ${padY + 3} Q ${padX} ${padY} ${padX + 3} ${padY} L ${padX + bw - 10} ${padY} L ${padX + bw - 6} ${padY + 4} L ${padX + bw} ${padY + 4} L ${padX + bw} ${padY + bh - 8} L ${padX + bw - 6} ${padY + bh - 8} L ${padX + bw - 10} ${padY + bh} L ${padX + 3} ${padY + bh} Q ${padX} ${padY + bh} ${padX} ${padY + bh - 3} Z`;

    const pcbFill =
      type === 'arduino_nano' || type === 'arduino_pro_mini' || type === 'arduino_micro'
        ? '#1D4ED8'
        : type === 'stm32_bluepill' || type === 'esp8266_d1_mini'
          ? '#0F4C81'
          : type === 'stm32_discovery'
            ? '#047857'
            : type === 'rpi_pico'
              ? '#007A3D'
              : isBareDip
                ? '#18181B'
                : type === 'esp32_s3' || type === 'stm32_blackpill' || isEspCam
                  ? '#111827'
                  : '#111827';

    const pcbStroke = inReset
      ? '#F43F5E'
      : powered
        ? type === 'rpi_pico'
          ? '#34D399'
          : isEspCam
            ? '#14B8A6'
            : isBareDip
              ? '#F59E0B'
              : '#38BDF8'
        : stroke;

    const MCU_CHIP_TITLES: Record<McuBoardType, string> = {
      esp32_devkit: 'ESP32',
      esp32_s3: 'ESP32-S3',
      esp32_c3: 'ESP32-C3',
      esp32_c6: 'ESP32-C6',
      esp32_s2: 'ESP32-S2',
      esp32_cam: 'ESP32-CAM',
      esp8266_nodemcu: 'ESP-12E',
      esp8266_d1_mini: 'ESP8266',
      stm32_nucleo: 'STM32F4',
      stm32_bluepill: 'STM32F1',
      stm32_blackpill: 'STM32F411',
      stm32_nucleo_g431: 'STM32G431',
      stm32_discovery: 'STM32F407',
      stm32_nucleo_h7: 'STM32H743',
      mcu_arduino: 'ATmega328P',
      arduino_nano: 'NANO V3',
      arduino_mega: 'MEGA2560',
      arduino_pro_mini: 'PRO MINI',
      arduino_leonardo: 'ATmega32U4',
      arduino_micro: 'ATmega32U4',
      arduino_uno_r4: 'RA4M1',
      arduino_due: 'SAM3X8E',
      arduino_nano_esp32: 'ESP32-S3',
      atmega8: 'ATmega8A',
      atmega32: 'ATmega32A',
      rpi_pico: 'RP2040',
    };
    const chipTitle = MCU_CHIP_TITLES[type];

    const centerTextX = isNucleoBoard
      ? cx + 14
      : isEspWifiBoard
        ? cx + 6
        : isBareDip
          ? cx
          : cx + 6;

    const centerTextFill = isEspWifiBoard ? '#0F172A' : '#E2E8F0';

    const ledColor =
      type === 'esp32_devkit' || type === 'stm32_bluepill' || type === 'stm32_blackpill'
        ? '#38BDF8'
        : type === 'esp32_s3' || type === 'esp32_c6'
          ? '#A855F7'
          : isEspCam
            ? '#FDE047'
            : type === 'esp8266_nodemcu' || type === 'esp8266_d1_mini'
              ? '#60A5FA'
              : isNucleoBoard || type === 'rpi_pico'
                ? '#22C55E'
                : '#F59E0B';

    const topPins = spec.pins.filter((p) => p.side === 'top');
    const bottomPins = spec.pins.filter((p) => p.side === 'bottom');
    const topPitchPx = topPins.length > 1 ? (w * 0.8) / topPins.length : 18;
    const botPitchPx = bottomPins.length > 1 ? (w * 0.8) / bottomPins.length : 18;
    const minPitchPx = Math.min(topPitchPx, botPitchPx);
    const pinFontSize = Math.max(3.6, Math.min(5.2, minPitchPx * 0.36));
    const numFontSize = Math.max(3.2, Math.min(4.2, minPitchPx * 0.28));

    const getPinStemColor = (pin: (typeof spec.pins)[number]) => {
      if (pin.role === 'gnd') return '#2563EB';
      if (pin.role === 'power_in' || pin.role === 'power_rail') {
        return pin.railVoltage === 3.3 ? '#F59E0B' : '#DC2626';
      }
      if (pin.role === 'reset') {
        const rv = simState?.portVoltages?.[pin.label];
        return rv !== undefined && rv < 0.8 ? '#F43F5E' : '#FB7185';
      }
      const analogV = simState?.mcuAnalogOutputs?.[pin.label];
      if (simState?.plcOutputs?.[pin.label] || (analogV !== undefined && analogV > 0.05)) {
        return '#D97706';
      }
      if (simState?.plcInputs?.[pin.label]) return '#10B981';
      return stroke;
    };

    const getPinPadFill = (pin: (typeof spec.pins)[number]) => {
      if (pin.role === 'gnd') return '#2563EB';
      if (pin.role === 'power_in' || pin.role === 'power_rail') {
        return pin.railVoltage === 3.3 ? '#F59E0B' : '#EF4444';
      }
      if (pin.role === 'reset') {
        const rv = simState?.portVoltages?.[pin.label];
        return rv !== undefined && rv < 0.8 ? '#F43F5E' : '#FDA4AF';
      }
      const analogV = simState?.mcuAnalogOutputs?.[pin.label];
      if (simState?.plcOutputs?.[pin.label] || (analogV !== undefined && analogV > 0.05)) {
        return '#F59E0B';
      }
      if (simState?.plcInputs?.[pin.label]) return '#22C55E';
      return isBareDip ? '#CBD5E1' : '#FBBF24';
    };

    const getPinSilkColor = (pin: (typeof spec.pins)[number]) => {
      if (pin.role === 'gnd') return gndLabelColor;
      if (pin.role === 'power_in' || pin.role === 'power_rail') return powerLabelColor;
      if (pin.role === 'reset') return resetLabelColor;
      if (pin.role === 'pwm' || pin.role === 'led') return outLabelColor;
      return labelColor;
    };

    return (
      <g>
        {/* 1-to-1 Physical Port Stems matching Catalog Edges */}
        {spec.pins.map((pin) => {
          const px =
            pin.side === 'left'
              ? 0
              : pin.side === 'right'
                ? w
                : w * pin.offset;
          const py =
            pin.side === 'top'
              ? 0
              : pin.side === 'bottom'
                ? h
                : h * pin.offset;
          const ix =
            pin.side === 'left'
              ? padX
              : pin.side === 'right'
                ? padX + bw
                : px;
          const iy =
            pin.side === 'top'
              ? padY
              : pin.side === 'bottom'
                ? padY + bh
                : py;
          return (
            <line
              key={`st-${pin.side}-${pin.label}`}
              x1={px}
              y1={py}
              x2={ix}
              y2={iy}
              stroke={getPinStemColor(pin)}
              strokeWidth={1.35}
            />
          );
        })}

        {/* Board PCB / IC Package Substrate */}
        {isArduinoFullBoard ? (
          <path
            d={unoPath}
            fill={type === 'arduino_mega' || type === 'arduino_due' ? '#007B83' : '#008184'}
            stroke={inReset ? '#F43F5E' : powered ? '#0EA5E9' : stroke}
            strokeWidth={sw}
          />
        ) : isNucleoBoard ? (
          <g>
            {/* White Nucleo-64 PCB with left ST-LINK/V2-1 break-away groove cutouts */}
            <rect
              x={padX}
              y={padY}
              width={bw}
              height={bh}
              rx={3.5}
              fill="#F8FAFC"
              stroke={inReset ? '#F43F5E' : powered ? '#0284C7' : stroke}
              strokeWidth={sw}
            />
            {/* ST-LINK Break-away Slots & Perforation Holes */}
            <rect x={padX + 36} y={padY + 14} width={3.2} height={20} rx={1.5} fill="#0F172A" opacity={0.8} />
            <rect x={padX + 36} y={padY + bh - 34} width={3.2} height={20} rx={1.5} fill="#0F172A" opacity={0.8} />
            {[-6, 0, 6].map((dy) => (
              <circle key={`perf-${dy}`} cx={padX + 37.6} cy={cy + dy} r={1.1} fill="#334155" />
            ))}
          </g>
        ) : (
          <rect
            x={padX}
            y={padY}
            width={bw}
            height={bh}
            rx={isBareDip ? 2 : 3.5}
            fill={pcbFill}
            stroke={pcbStroke}
            strokeWidth={sw}
          />
        )}

        {/* Copper / Gold Mounting Holes (Boards only — DIP ICs have Pin-1 notch instead) */}
        {!isBareDip &&
          (isArduinoFullBoard
            ? [
                [padX + 20, padY + 6],
                [padX + bw - 14, padY + 9],
                [padX + 21, padY + bh - 6],
                [padX + bw - 14, padY + bh - 10],
              ]
            : [
                [padX + 5.5, padY + 5.5],
                [padX + bw - 5.5, padY + 5.5],
                [padX + 5.5, padY + bh - 5.5],
                [padX + bw - 5.5, padY + bh - 5.5],
              ]
          ).map(([mx, my], idx) => (
            <circle key={`mh-${idx}`} cx={mx} cy={my} r={2.1} fill="#0F172A" stroke="#FBBF24" strokeWidth={0.9} />
          ))}

        {/* ========== ARDUINO UNO R3 / R4 / LEONARDO / DUE & MEGA 2560 HARDWARE DETAILS ========== */}
        {isArduinoFullBoard && (
          <g>
            {/* Top & Bottom Black Female Pin Header Strips */}
            <rect x={w * 0.14} y={padY + 1} width={w * 0.83} height={7} rx={1} fill="#0F172A" stroke="#334155" strokeWidth={0.6} />
            <rect x={w * (type === 'arduino_mega' || type === 'arduino_due' ? 0.13 : 0.18)} y={padY + bh - 8} width={w * (type === 'arduino_mega' || type === 'arduino_due' ? 0.26 : 0.34)} height={7} rx={1} fill="#0F172A" stroke="#334155" strokeWidth={0.6} />
            <rect x={w * (type === 'arduino_mega' || type === 'arduino_due' ? 0.41 : 0.56)} y={padY + bh - 8} width={w * (type === 'arduino_mega' || type === 'arduino_due' ? 0.51 : 0.41)} height={7} rx={1} fill="#0F172A" stroke="#334155" strokeWidth={0.6} />

            {/* Iconic Silver Type-B Square USB Jack (Overhanging Top-Left) */}
            <rect x={padX - 4} y={padY + 16} width={22} height={22} rx={1.5} fill="#CBD5E1" stroke="#475569" strokeWidth={1} />
            <rect x={padX - 3} y={padY + 19} width={6} height={16} rx={1} fill="#334155" />
            <rect x={padX + 5} y={padY + 18.5} width={11} height={17} rx={1} fill="#E2E8F0" stroke="#94A3B8" strokeWidth={0.6} />

            {/* White-Cap RESET Button beside USB */}
            <rect x={padX + 20} y={padY + 26} width={8} height={8} rx={1.2} fill="#E2E8F0" stroke="#64748B" strokeWidth={0.8} />
            <circle cx={padX + 24} cy={padY + 30} r={2.3} fill="#F8FAFC" stroke="#B45309" strokeWidth={0.7} />

            {/* ATmega16U2 USB-Serial QFP IC */}
            <rect x={padX + 22} y={cy - 10} width={9.5} height={9.5} rx={1} fill="#0F172A" stroke="#94A3B8" strokeWidth={0.7} />

            {/* Black Cylindrical 2.1mm DC Barrel Power Jack (Bottom-Left) */}
            <rect x={padX - 2.5} y={padY + bh - 34} width={19} height={16} rx={1.5} fill="#0F172A" stroke="#334155" strokeWidth={1} />
            <circle cx={padX + 3} cy={padY + bh - 26} r={3.4} fill="#334155" stroke="#64748B" strokeWidth={0.7} />
            <circle cx={padX + 3} cy={padY + bh - 26} r={1.2} fill="#FBBF24" />

            {/* Twin Silver Electrolytic Capacitors + AMS1117 5V Regulator */}
            <circle cx={padX + 24} cy={padY + bh - 32} r={4} fill="#E2E8F0" stroke="#475569" strokeWidth={0.8} />
            <circle cx={padX + 24} cy={padY + bh - 22} r={3.8} fill="#CBD5E1" stroke="#475569" strokeWidth={0.8} />

            {/* 16.000MHz HC-49S Oval Metal Crystal */}
            <rect x={padX + 36} y={cy - 10} width={14} height={6} rx={3} fill="#E2E8F0" stroke="#64748B" strokeWidth={0.8} />

            {type === 'mcu_arduino' ? (
              /* 28-Pin DIP ATmega328P-PU inside Socket with Silver Pins & U-Notch */
              <g>
                <rect x={cx - 24} y={cy - 11} width={66} height={22} rx={1.5} fill="#1E293B" stroke="#0F172A" strokeWidth={0.7} />
                {Array.from({ length: 14 }).map((_, pinIdx) => {
                  const lx = cx - 21 + pinIdx * 4.5;
                  return (
                    <g key={`dip-${pinIdx}`}>
                      <rect x={lx} y={cy - 13} width={2.1} height={3} fill="#E2E8F0" />
                      <rect x={lx} y={cy + 10.5} width={2.1} height={3} fill="#E2E8F0" />
                    </g>
                  );
                })}
                <rect x={cx - 22.5} y={cy - 8.5} width={63} height={17} rx={1.2} fill="#0F172A" stroke="#475569" strokeWidth={0.8} />
                <path d={`M ${cx - 22.5} ${cy - 3} A 3 3 0 0 1 ${cx - 22.5} ${cy + 3}`} fill="#334155" />
              </g>
            ) : (
              /* Arduino Mega 2560: TQFP-100 ATmega2560 IC + Dual-Row Right Expansion Header */
              <g>
                <g transform={`translate(${cx + 6}, ${cy})`}>
                  {Array.from({ length: 11 }).map((_, idx) => {
                    const off = -15 + idx * 3;
                    return (
                      <g key={`mega-qfp-${idx}`}>
                        <rect x={off - 0.6} y={-19} width={1.2} height={38} fill="#CBD5E1" />
                        <rect x={-19} y={off - 0.6} width={38} height={1.2} fill="#CBD5E1" />
                      </g>
                    );
                  })}
                  <rect x={-15} y={-15} width={30} height={30} rx={1.5} fill="#0F172A" stroke="#475569" strokeWidth={0.8} />
                  <circle cx={-10} cy={-10} r={1.6} fill="#CBD5E1" />
                </g>
                <rect x={padX + bw - 9} y={padY + 8} width={7} height={bh - 16} rx={1} fill="#0F172A" stroke="#334155" strokeWidth={0.6} />
              </g>
            )}

            {/* Arduino UNO / MEGA / R4 / LEO / DUE Silkscreen + LEDs */}
            {!thumbnail && (
              <>
                <rect x={padX + 42} y={cy - 18} width={34} height={9} rx={2} fill="#FFFFFF" />
                <text x={padX + 59} y={cy - 11.5} textAnchor="middle" fontSize={5.4} fontWeight={800} fontFamily="IBM Plex Mono, monospace" fill="#008184">
                  {type === 'arduino_mega'
                    ? 'MEGA'
                    : type === 'arduino_uno_r4'
                      ? 'UNO R4'
                      : type === 'arduino_leonardo'
                        ? 'LEO'
                        : type === 'arduino_due'
                          ? 'DUE'
                          : 'UNO'}
                </text>
              </>
            )}
          </g>
        )}

        {/* ========== ARDUINO NANO / PRO MINI / MICRO HARDWARE DETAILS ========== */}
        {isCompactAvrBoard && (
          <g>
            <rect x={padX + 8} y={padY + 1} width={bw - 16} height={6} rx={1} fill="#0F172A" stroke="#334155" strokeWidth={0.6} />
            <rect x={padX + 8} y={padY + bh - 7} width={bw - 16} height={6} rx={1} fill="#0F172A" stroke="#334155" strokeWidth={0.6} />
            {/* Mini-USB Connector on Left */}
            <rect x={padX - 3} y={cy - 8} width={14} height={16} rx={1.5} fill="#CBD5E1" stroke="#475569" strokeWidth={1} />
            <rect x={padX - 1.5} y={cy - 5} width={4.5} height={10} rx={0.8} fill="#334155" />
            {/* 45-deg Rotated TQFP-32 ATmega328P */}
            <g transform={`translate(${cx + 8}, ${cy}) rotate(45)`}>
              {Array.from({ length: 7 }).map((_, idx) => {
                const off = -7.5 + idx * 2.5;
                return (
                  <g key={`nano-tqfp-${idx}`}>
                    <rect x={off - 0.5} y={-11} width={1.0} height={22} fill="#CBD5E1" />
                    <rect x={-11} y={off - 0.5} width={22} height={1.0} fill="#CBD5E1" />
                  </g>
                );
              })}
              <rect x={-8.5} y={-8.5} width={17} height={17} rx={1.2} fill="#0F172A" stroke="#475569" strokeWidth={0.7} />
            </g>
            {/* Central White RESET Button + 2x3 ICSP Pins on Right */}
            <rect x={cx - 24} y={cy - 4.5} width={8} height={9} rx={1.2} fill="#E2E8F0" stroke="#475569" strokeWidth={0.7} />
            <circle cx={cx - 20} cy={cy} r={2.2} fill="#FFFFFF" stroke="#64748B" strokeWidth={0.6} />
            {[0, 1].map((col) =>
              [0, 1, 2].map((row) => (
                <circle
                  key={`nano-icsp-${col}-${row}`}
                  cx={padX + bw - 14 + col * 4}
                  cy={cy - 4 + row * 4}
                  r={1.1}
                  fill="#FBBF24"
                  stroke="#78350F"
                  strokeWidth={0.4}
                />
              ))
            )}
          </g>
        )}

        {/* ========== BARE DIP AVR MICROCONTROLLERS (ATMEGA8 / ATMEGA32) ========== */}
        {isBareDip && (
          <g>
            {/* Inner Molded Epoxy Bevel + Pin-1 Semicircular Notch & Pin-1 Dot */}
            <rect x={padX + 6} y={padY + 6} width={bw - 12} height={bh - 12} rx={1.5} fill="#090D16" stroke="#3F3F46" strokeWidth={0.9} />
            <path d={`M ${padX} ${cy - 7} A 7 7 0 0 1 ${padX} ${cy + 7}`} fill="#27272A" stroke="#52525B" strokeWidth={0.8} />
            <circle cx={padX + 14} cy={cy + 8} r={2.6} fill="#27272A" stroke="#71717A" strokeWidth={0.7} />
            {!thumbnail && (
              <>
                <text x={cx} y={cy - 8} textAnchor="middle" fontSize={4.8} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill="#94A3B8">
                  MICROCHIP · AVR
                </text>
                <text x={cx} y={cy + 12} textAnchor="middle" fontSize={4.5} fontWeight={600} fontFamily="IBM Plex Mono, monospace" fill="#F59E0B">
                  {type === 'atmega32' ? 'DIP-40 · 32KB · 16MHz' : 'DIP-28 · 8KB · 16MHz'}
                </text>
              </>
            )}
          </g>
        )}

        {/* ========== ESP32-CAM AI-THINKER (OV2640 + FLASH LED + MICROSD + ESP32-S) ========== */}
        {isEspCam && (
          <g>
            {/* Top & Bottom 8-Pin Header Strips */}
            <rect x={padX + 10} y={padY + 1} width={bw - 20} height={6} rx={1} fill="#0F172A" stroke="#334155" strokeWidth={0.6} />
            <rect x={padX + 10} y={padY + bh - 7} width={bw - 20} height={6} rx={1} fill="#0F172A" stroke="#334155" strokeWidth={0.6} />

            {/* Left Brushed Metal MicroSD Card Cage */}
            <rect x={padX + 5} y={cy - 18} width={30} height={36} rx={2} fill="#CBD5E1" stroke="#64748B" strokeWidth={1} />
            <rect x={padX + 8} y={cy - 14} width={22} height={28} rx={1.2} fill="#94A3B8" stroke="#475569" strokeWidth={0.7} />
            {!thumbnail && (
              <text x={padX + 19} y={cy + 2} textAnchor="middle" fontSize={5} fontWeight={800} fontFamily="IBM Plex Mono, monospace" fill="#0F172A">
                SD
              </text>
            )}

            {/* High-Intensity GPIO4 Flash LED Package (Top-Left of Camera Lens) */}
            <rect
              x={cx - 34}
              y={cy - 19}
              width={11}
              height={11}
              rx={1.8}
              fill="#F8FAFC"
              stroke={ledActive ? '#F59E0B' : '#94A3B8'}
              strokeWidth={0.9}
            />
            <circle
              cx={cx - 28.5}
              cy={cy - 13.5}
              r={3.8}
              fill={ledActive ? '#FEF08A' : '#FACC15'}
              stroke="#B45309"
              strokeWidth={0.6}
            />
            {ledActive && (
              <circle cx={cx - 28.5} cy={cy - 13.5} r={6.5} fill="#FDE047" opacity={0.32} />
            )}

            {/* OV2640 Camera Module: Ribbon Flex + Square Sensor Housing + Concentric Optical Glass Lens */}
            <rect x={cx - 19} y={cy - 18} width={36} height={36} rx={3} fill="#090D16" stroke="#14B8A6" strokeWidth={1.1} />
            <rect x={cx - 24} y={cy - 6} width={6} height={12} rx={0.8} fill="#B45309" opacity={0.85} />
            <circle cx={cx - 1} cy={cy} r={13.5} fill="#1E293B" stroke="#475569" strokeWidth={1.1} />
            <circle cx={cx - 1} cy={cy} r={9.5} fill="#0F172A" stroke="#334155" strokeWidth={0.9} />
            <circle cx={cx - 1} cy={cy} r={6.2} fill="#082F49" stroke="#0EA5E9" strokeWidth={0.8} />
            <circle cx={cx - 1} cy={cy} r={2.8} fill="#020617" />
            <circle cx={cx - 3.6} cy={cy - 2.6} r={1.6} fill="#38BDF8" opacity={0.85} />
            <circle cx={cx + 2.2} cy={cy + 2.4} r={0.9} fill="#34D399" opacity={0.8} />
            {/* Live Camera Active Recording Indicator */}
            <circle cx={cx + 12} cy={cy - 12} r={2.2} fill={powered ? '#10B981' : '#64748B'} />

            {/* Right ESP32-S Wi-Fi RF Shield + Gold Meander Trace Antenna */}
            <rect x={cx + 22} y={cy - 17} width={36} height={34} rx={2} fill="#CBD5E1" stroke="#64748B" strokeWidth={1} />
            <rect x={cx + 25} y={cy - 13.5} width={30} height={27} rx={1.2} fill="#E2E8F0" stroke="#94A3B8" strokeWidth={0.6} />
            {!thumbnail && (
              <>
                <text x={cx + 40} y={cy - 2} textAnchor="middle" fontSize={4.8} fontWeight={800} fontFamily="IBM Plex Mono, monospace" fill="#0F172A">
                  ESP32-S
                </text>
                <text x={cx + 40} y={cy + 6.5} textAnchor="middle" fontSize={4} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill="#0F766E">
                  OV2640
                </text>
              </>
            )}
            <path
              d={`M ${cx + 61} ${cy - 10} h 9 v 4 h -6 v 4 h 6 v 4 h -6 v 4 h 9`}
              fill="none"
              stroke="#F59E0B"
              strokeWidth={1.4}
              strokeLinecap="square"
            />
          </g>
        )}

        {/* ========== ESP32 / ESP32-S3 / C3 / C6 / S2 / ESP8266 HARDWARE DETAILS ========== */}
        {isEspWifiBoard && (
          <g>
            <rect x={padX + 8} y={padY + 1} width={bw - 16} height={6} rx={1} fill="#0F172A" stroke="#334155" strokeWidth={0.6} />
            <rect x={padX + 8} y={padY + bh - 7} width={bw - 16} height={6} rx={1} fill="#0F172A" stroke="#334155" strokeWidth={0.6} />

            {type === 'esp32_s3' || type === 'esp32_c6' ? (
              <>
                <rect x={padX - 3} y={cy - 15} width={12} height={11} rx={3} fill="#CBD5E1" stroke="#475569" strokeWidth={0.9} />
                <rect x={padX - 1} y={cy - 12} width={4} height={5} rx={1} fill="#334155" />
                <rect x={padX - 3} y={cy + 4} width={12} height={11} rx={3} fill="#CBD5E1" stroke="#475569" strokeWidth={0.9} />
                <rect x={padX - 1} y={cy + 7} width={4} height={5} rx={1} fill="#334155" />
              </>
            ) : (
              <>
                <rect x={padX - 3} y={cy - 8} width={12} height={16} rx={1.5} fill="#CBD5E1" stroke="#475569" strokeWidth={1} />
                <rect x={padX - 1} y={cy - 5} width={4} height={10} rx={0.8} fill="#334155" />
              </>
            )}

            {/* Twin EN/RST & BOOT/FLASH Tactile Switches */}
            <rect x={padX + 13} y={cy - 12} width={8} height={6} rx={1} fill="#CBD5E1" stroke="#475569" strokeWidth={0.7} />
            <circle cx={padX + 17} cy={cy - 9} r={1.8} fill="#0F172A" />
            <rect x={padX + 13} y={cy + 6} width={8} height={6} rx={1} fill="#CBD5E1" stroke="#475569" strokeWidth={0.7} />
            <circle cx={padX + 17} cy={cy + 9} r={1.8} fill="#0F172A" />

            {/* CP2102 USB-UART IC */}
            <rect x={padX + 25} y={cy - 5} width={10} height={10} rx={1} fill="#090D16" stroke="#94A3B8" strokeWidth={0.7} />

            {/* ESP-WROOM / ESP-12E Sub-PCB + Brushed Tin RF Shield Can */}
            <rect x={cx - 24} y={cy - 18} width={78} height={36} rx={1.5} fill="#1E293B" stroke="#475569" strokeWidth={0.8} />
            <rect x={cx - 21} y={cy - 15.5} width={52} height={31} rx={2.5} fill="#CBD5E1" stroke="#64748B" strokeWidth={1.1} />
            <rect x={cx - 17} y={cy - 12} width={44} height={24} rx={1.5} fill="#E2E8F0" stroke="#94A3B8" strokeWidth={0.7} />
            {!thumbnail && (
              <>
                <text x={cx + 5} y={cy - 5} textAnchor="middle" fontSize={4.8} fontWeight={800} fontFamily="IBM Plex Mono, monospace" fill="#0F172A">
                  {type === 'esp32_s3' || type === 'arduino_nano_esp32'
                    ? 'ESP32-S3-WROOM'
                    : type === 'esp32_c3'
                      ? 'ESP32-C3-MINI'
                      : type === 'esp32_c6'
                        ? 'ESP32-C6-WROOM'
                        : type === 'esp32_s2'
                          ? 'ESP32-S2-SOLO'
                          : type === 'esp8266_nodemcu' || type === 'esp8266_d1_mini'
                            ? 'ESP-12E MOD'
                            : 'ESP-WROOM-32'}
                </text>
                <text x={cx + 5} y={cy + 9} textAnchor="middle" fontSize={4.2} fontWeight={600} fontFamily="IBM Plex Mono, monospace" fill="#475569">
                  {type === 'esp8266_nodemcu' || type === 'esp8266_d1_mini' ? 'Wi-Fi 802.11n' : 'Wi-Fi · BLE'}
                </text>
              </>
            )}

            {/* Exposed Copper Inverted-F Meander PCB Antenna */}
            <path
              d={`M ${cx + 34} ${cy - 10} h 14 v 4 h -9 v 4 h 9 v 4 h -9 v 4 h 14`}
              fill="none"
              stroke="#F59E0B"
              strokeWidth={1.6}
              strokeLinecap="square"
            />
          </g>
        )}

        {/* ========== STM32 NUCLEO-64 / G431 / H7 HARDWARE DETAILS ========== */}
        {isNucleoBoard && (
          <g>
            {/* ST-LINK/V2-1 Left Section */}
            <rect x={padX - 3} y={cy - 10} width={14} height={20} rx={1.5} fill="#CBD5E1" stroke="#475569" strokeWidth={1} />
            <rect x={padX - 1.5} y={cy - 7} width={5} height={14} rx={0.8} fill="#334155" />
            <rect x={padX + 15} y={cy - 6} width={12} height={12} rx={1} fill="#0F172A" stroke="#64748B" strokeWidth={0.7} />
            <circle cx={padX + 11} cy={cy - 16} r={2.2} fill={powered ? '#EF4444' : '#94A3B8'} />

            {/* Outer ST Morpho Dual-Row Headers */}
            <rect x={w * 0.16} y={padY + 1} width={w * 0.80} height={6.5} rx={0.8} fill="#1E293B" />
            <rect x={w * 0.16} y={padY + bh - 7.5} width={w * 0.80} height={6.5} rx={0.8} fill="#1E293B" />

            {/* Signature Cobalt-Blue B1 USER Button & Black B2 RESET Button */}
            <rect x={padX + 46} y={cy - 14} width={9} height={9} rx={1.5} fill="#E2E8F0" stroke="#475569" strokeWidth={0.7} />
            <circle cx={padX + 50.5} cy={cy - 9.5} r={3} fill="#2563EB" stroke="#1E40AF" strokeWidth={0.7} />
            <rect x={padX + 46} y={cy + 5} width={9} height={9} rx={1.5} fill="#E2E8F0" stroke="#475569" strokeWidth={0.7} />
            <circle cx={padX + 50.5} cy={cy + 9.5} r={3} fill="#0F172A" stroke="#334155" strokeWidth={0.7} />

            {/* 45°-Rotated STM32 LQFP-64 IC */}
            <g transform={`translate(${cx + 14}, ${cy}) rotate(45)`}>
              {Array.from({ length: 9 }).map((_, idx) => {
                const offset = -11 + idx * 2.75;
                return (
                  <g key={`lqfp-pins-${idx}`}>
                    <rect x={offset - 0.6} y={-16} width={1.2} height={32} fill="#94A3B8" />
                    <rect x={-16} y={offset - 0.6} width={32} height={1.2} fill="#94A3B8" />
                  </g>
                );
              })}
              <rect x={-13} y={-13} width={26} height={26} rx={1.5} fill="#0F172A" stroke="#334155" strokeWidth={0.8} />
              <circle cx={-8.5} cy={-8.5} r={1.6} fill="#CBD5E1" />
            </g>

            {!thumbnail && (
              <text x={padX + 20} y={cy + 20} textAnchor="middle" fontSize={4.8} fontWeight={800} fontFamily="IBM Plex Mono, monospace" fill="#0284C7">
                ST-LINK
              </text>
            )}
          </g>
        )}

        {/* ========== STM32 BLUE PILL / BLACK PILL / DISCOVERY HARDWARE DETAILS ========== */}
        {isStm32PillBoard && (
          <g>
            <rect x={padX + 6} y={padY + 1} width={bw - 12} height={6} rx={1} fill="#0F172A" stroke="#334155" strokeWidth={0.6} />
            <rect x={padX + 6} y={padY + bh - 7} width={bw - 12} height={6} rx={1} fill="#0F172A" stroke="#334155" strokeWidth={0.6} />
            {/* Micro-USB on Left */}
            <rect x={padX - 3} y={cy - 8} width={12} height={16} rx={1.5} fill="#CBD5E1" stroke="#475569" strokeWidth={1} />
            <rect x={padX - 1} y={cy - 5} width={4} height={10} rx={0.8} fill="#334155" />
            {/* Yellow BOOT0 & BOOT1 Jumper Headers */}
            <rect x={cx - 42} y={cy - 11} width={13} height={6} rx={1} fill="#FACC15" stroke="#854D0E" strokeWidth={0.6} />
            <rect x={cx - 42} y={cy + 5} width={13} height={6} rx={1} fill="#FACC15" stroke="#854D0E" strokeWidth={0.6} />
            {/* 45-deg Rotated LQFP-48 STM32F103 IC */}
            <g transform={`translate(${cx + 8}, ${cy}) rotate(45)`}>
              {Array.from({ length: 8 }).map((_, idx) => {
                const off = -8.75 + idx * 2.5;
                return (
                  <g key={`bp-qfp-${idx}`}>
                    <rect x={off - 0.5} y={-13} width={1} height={26} fill="#CBD5E1" />
                    <rect x={-13} y={off - 0.5} width={26} height={1} fill="#CBD5E1" />
                  </g>
                );
              })}
              <rect x={-10} y={-10} width={20} height={20} rx={1.2} fill="#0F172A" stroke="#334155" strokeWidth={0.8} />
            </g>
            {[0, 1, 2, 3].map((row) => (
              <circle key={`swd-${row}`} cx={padX + bw - 10} cy={cy - 9 + row * 6} r={1.3} fill="#FBBF24" stroke="#78350F" strokeWidth={0.4} />
            ))}
          </g>
        )}

        {/* ========== RASPBERRY PI PICO (RP2040) HARDWARE DETAILS ========== */}
        {type === 'rpi_pico' && (
          <g>
            {/* Micro-USB Port on Left */}
            <rect x={padX - 3} y={cy - 8} width={12} height={16} rx={1.5} fill="#CBD5E1" stroke="#475569" strokeWidth={1} />
            <rect x={padX - 1} y={cy - 5} width={4} height={10} rx={0.8} fill="#334155" />
            {/* Iconic White Oval BOOTSEL Tactile Button */}
            <rect x={padX + 22} y={cy - 6} width={13} height={9} rx={2.5} fill="#F8FAFC" stroke="#475569" strokeWidth={0.8} />
            <circle cx={padX + 28.5} cy={cy - 1.5} r={2.2} fill="#E2E8F0" stroke="#94A3B8" strokeWidth={0.6} />
            {/* Winbond 2MB QSPI Flash IC */}
            <rect x={padX + 42} y={cy - 4.5} width={9} height={9} rx={1} fill="#0F172A" stroke="#64748B" strokeWidth={0.6} />
            {/* Square RP2040 QFN-56 Silicon IC in Center */}
            <rect x={cx - 10} y={cy - 11} width={24} height={22} rx={1.5} fill="#090D16" stroke="#94A3B8" strokeWidth={0.8} />
            {/* 3-Pin Gold SWD Debug Header */}
            {[0, 1, 2].map((row) => (
              <circle key={`pico-swd-${row}`} cx={padX + bw - 20} cy={cy - 6 + row * 6} r={1.4} fill="#FBBF24" stroke="#78350F" strokeWidth={0.4} />
            ))}
          </g>
        )}

        {/* ========== 1-TO-1 SOLDER PADS / DIP LEADS & ROTATED SILKSCREEN PIN NAMES ========== */}
        {spec.pins.map((pin) => {
          const padColor = getPinPadFill(pin);
          const silkColor = getPinSilkColor(pin);
          const px = w * pin.offset;
          const py = h * pin.offset;

          if (pin.side === 'top') {
            const padYPos = isBareDip ? padY - 1 : padY + 4;
            return (
              <g key={`pin-${pin.side}-${pin.label}`}>
                {/* Metallic header pin lead bridging outer perimeter to PCB pad */}
                <line
                  x1={px}
                  y1={0}
                  x2={px}
                  y2={padYPos}
                  stroke={padColor}
                  strokeWidth={thumbnail ? 1.1 : 1.4}
                  strokeLinecap="round"
                />
                {isBareDip ? (
                  <rect
                    x={px - 1.6}
                    y={padY - 2.6}
                    width={3.2}
                    height={4.2}
                    rx={0.4}
                    fill={padColor}
                    stroke="#334155"
                    strokeWidth={0.45}
                  />
                ) : (
                  <circle
                    cx={px}
                    cy={padYPos}
                    r={thumbnail ? 1.15 : 1.35}
                    fill={padColor}
                    stroke="#0F172A"
                    strokeWidth={0.45}
                  />
                )}
                {!thumbnail && (
                  <>
                    <text
                      x={px}
                      y={padY + 9}
                      textAnchor="end"
                      dominantBaseline="central"
                      transform={`rotate(-90 ${px} ${padY + 9})`}
                      fontSize={pinFontSize}
                      fontWeight={700}
                      fontFamily="IBM Plex Mono, monospace"
                      fill={silkColor}
                    >
                      {pin.label}
                    </text>
                    {pin.physicalPin > 0 && (
                      <text
                        x={px + 2.4}
                        y={padY - 1.4}
                        textAnchor="start"
                        fontSize={numFontSize}
                        fontWeight={600}
                        fontFamily="IBM Plex Mono, monospace"
                        fill={type === 'stm32_nucleo' ? '#64748B' : '#94A3B8'}
                      >
                        {pin.physicalPin}
                      </text>
                    )}
                  </>
                )}
              </g>
            );
          }

          if (pin.side === 'bottom') {
            const padYPos = isBareDip ? padY + bh + 1 : padY + bh - 4;
            return (
              <g key={`pin-${pin.side}-${pin.label}`}>
                {/* Metallic header pin lead bridging PCB pad to outer perimeter */}
                <line
                  x1={px}
                  y1={padYPos}
                  x2={px}
                  y2={h}
                  stroke={padColor}
                  strokeWidth={thumbnail ? 1.1 : 1.4}
                  strokeLinecap="round"
                />
                {isBareDip ? (
                  <rect
                    x={px - 1.6}
                    y={padY + bh - 1.6}
                    width={3.2}
                    height={4.2}
                    rx={0.4}
                    fill={padColor}
                    stroke="#334155"
                    strokeWidth={0.45}
                  />
                ) : (
                  <circle
                    cx={px}
                    cy={padYPos}
                    r={thumbnail ? 1.15 : 1.35}
                    fill={padColor}
                    stroke="#0F172A"
                    strokeWidth={0.45}
                  />
                )}
                {!thumbnail && (
                  <>
                    <text
                      x={px}
                      y={padY + bh - 9}
                      textAnchor="start"
                      dominantBaseline="central"
                      transform={`rotate(-90 ${px} ${padY + bh - 9})`}
                      fontSize={pinFontSize}
                      fontWeight={700}
                      fontFamily="IBM Plex Mono, monospace"
                      fill={silkColor}
                    >
                      {pin.label}
                    </text>
                    {pin.physicalPin > 0 && (
                      <text
                        x={px + 2.4}
                        y={padY + bh + 4.8}
                        textAnchor="start"
                        fontSize={numFontSize}
                        fontWeight={600}
                        fontFamily="IBM Plex Mono, monospace"
                        fill={type === 'stm32_nucleo' ? '#64748B' : '#94A3B8'}
                      >
                        {pin.physicalPin}
                      </text>
                    )}
                  </>
                )}
              </g>
            );
          }

          if (pin.side === 'right') {
            return (
              <g key={`pin-${pin.side}-${pin.label}`}>
                <line
                  x1={padX + bw - 4.5}
                  y1={py}
                  x2={w}
                  y2={py}
                  stroke={padColor}
                  strokeWidth={thumbnail ? 1.1 : 1.4}
                  strokeLinecap="round"
                />
                <circle
                  cx={padX + bw - 4.5}
                  cy={py}
                  r={thumbnail ? 1.15 : 1.35}
                  fill={padColor}
                  stroke="#0F172A"
                  strokeWidth={0.45}
                />
                {!thumbnail && (
                  <text
                    x={padX + bw - 9}
                    y={py + 1.5}
                    textAnchor="end"
                    fontSize={pinFontSize}
                    fontWeight={700}
                    fontFamily="IBM Plex Mono, monospace"
                    fill={silkColor}
                  >
                    {pin.label}
                  </text>
                )}
              </g>
            );
          }

          return (
            <g key={`pin-${pin.side}-${pin.label}`}>
              <line
                x1={0}
                y1={py}
                x2={padX + 4.5}
                y2={py}
                stroke={padColor}
                strokeWidth={thumbnail ? 1.1 : 1.4}
                strokeLinecap="round"
              />
              <circle
                cx={padX + 4.5}
                cy={py}
                r={thumbnail ? 1.15 : 1.35}
                fill={padColor}
                stroke="#0F172A"
                strokeWidth={0.45}
              />
              {!thumbnail && (
                <text
                  x={padX + 9}
                  y={py + 1.5}
                  textAnchor="start"
                  fontSize={pinFontSize}
                  fontWeight={700}
                  fontFamily="IBM Plex Mono, monospace"
                  fill={silkColor}
                >
                  {pin.label}
                </text>
              )}
            </g>
          );
        })}

        {/* PWR & Onboard User LED Indicators */}
        <circle
          cx={padX + bw - 14}
          cy={cy - 6}
          r={thumbnail ? 1.8 : 2.3}
          fill={inReset ? '#F43F5E' : powered ? '#10B981' : '#64748B'}
          stroke="#0F172A"
          strokeWidth={0.5}
        />
        <circle
          cx={padX + bw - 14}
          cy={cy + 3}
          r={thumbnail ? 2.1 : 2.7}
          fill={ledActive ? ledColor : '#334155'}
          stroke="#0F172A"
          strokeWidth={0.5}
        />

        {!thumbnail && (
          <>
            {!isEspCam ? (
              <text
                x={centerTextX}
                y={cy + 2.5}
                textAnchor="middle"
                fontSize={6.5}
                fontWeight={700}
                fontFamily="IBM Plex Mono, monospace"
                fill={centerTextFill}
              >
                {chipTitle}
              </text>
            ) : (
              <text
                x={cx - 1}
                y={cy + 24}
                textAnchor="middle"
                fontSize={5.4}
                fontWeight={800}
                fontFamily="IBM Plex Mono, monospace"
                fill="#5EEAD4"
              >
                ESP32-CAM · OV2640
              </text>
            )}
            {inReset && (
              <>
                <rect x={padX + bw - 34} y={cy - 16} width={18} height={7.5} rx={1.5} fill="#E11D48" />
                <text x={padX + bw - 25} y={cy - 10.5} textAnchor="middle" fontSize={5} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill="#FFFFFF">
                  RST
                </text>
              </>
            )}
            {isFirmware && !inReset && (
              <>
                <rect x={padX + bw - 32} y={cy + 8} width={16} height={7} rx={1.5} fill="#059669" />
                <text x={padX + bw - 24} y={cy + 13.2} textAnchor="middle" fontSize={4.8} fontWeight={700} fontFamily="IBM Plex Mono, monospace" fill="#FFFFFF">
                  C++
                </text>
              </>
            )}
          </>
        )}
      </g>
    );
  }

  // ---------- COMPACT INDUSTRIAL PLC (8 DI / 8 DO & 16 DI / 16 DO) ----------
  if (type === 'plc_8i8o' || type === 'plc_16i16o') {
    const is16 = type === 'plc_16i16o';
    const inPorts = is16 ? PLC_16_INPUT_PORTS : PLC_INPUT_PORTS;
    const outPorts = is16 ? PLC_16_OUTPUT_PORTS : PLC_OUTPUT_PORTS;
    const powered = Boolean(simState?.energized);
    const padX = Math.max(8, w * (is16 ? 0.025 : 0.036));
    const padY = Math.max(8, h * 0.12);
    const bw = w - padX * 2;
    const bh = h - padY * 2;
    const headerH = bh * 0.32;
    const startOff = is16 ? 0.06 : 0.1;
    const spanOff = is16 ? 0.88 : 0.8;
    const denom = Math.max(1, inPorts.length - 1);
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
        <rect x={padX + 1} y={padY + 1} width={bw - 2} height={headerH} rx={3} fill="#1E293B" />

        {/* Input stems + live LEDs */}
        {inPorts.map((lbl, idx) => {
          const px = w * (startOff + idx * (spanOff / denom));
          const active = Boolean(simState?.plcInputs?.[lbl]);
          return (
            <g key={lbl}>
              <line x1={px} y1={0} x2={px} y2={padY} stroke={active ? '#059669' : stroke} strokeWidth={1.4} />
              <circle
                cx={px}
                cy={padY + headerH * 0.52}
                r={thumbnail ? 1.8 : is16 ? 2.2 : 2.5}
                fill={active ? '#10B981' : '#64748B'}
                stroke="#0F172A"
                strokeWidth={0.7}
              />
            </g>
          );
        })}

        {/* Output stems + live LEDs */}
        {outPorts.map((lbl, idx) => {
          const px = w * (startOff + idx * (spanOff / denom));
          const active = Boolean(simState?.plcOutputs?.[lbl]);
          return (
            <g key={lbl}>
              <line x1={px} y1={padY + bh} x2={px} y2={h} stroke={active ? '#D97706' : stroke} strokeWidth={1.4} />
              <circle
                cx={px}
                cy={padY + bh - headerH * 0.48}
                r={thumbnail ? 1.8 : is16 ? 2.2 : 2.5}
                fill={active ? '#F59E0B' : '#CBD5E1'}
                stroke="#475569"
                strokeWidth={0.7}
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
              {is16 ? 'PLC 16I/16O · RUN' : 'PLC 8I/8O · RUN'}
            </text>
          </>
        )}
      </g>
    );
  }

  // ---------- EXPANDED 70 HYDRAULIC & 70 PNEUMATIC ISO 1219 SYMBOLS ----------
  const expandedFluid = getExpandedFluidGlyphInfo(type);
  if (expandedFluid) {
    const def = SYMBOL_MAP[type];
    const isPneu = expandedFluid.domain === 'pneumatic';
    const glyph = expandedFluid.glyph;
    const accent = isPneu ? '#0284c7' : '#d97706';
    const bodyFill = isPneu ? '#f0f9ff' : '#fffbeb';
    const triFill = isPneu ? '#ffffff' : '#0f172a';
    const shortLbl = def?.shortName ?? type;
    const isFluidActive = Boolean(simState?.energized || (simState?.pressureA ?? 0) > 0.5);
    const activeStroke = isFluidActive ? STROKE_ACTIVE : stroke;

    return (
      <g>
        {/* Outer ISO body frame tailored to fluid family */}
        {glyph === 'hyd_pump' || glyph === 'hyd_motor' || glyph === 'pneu_source_prep' ? (
          <>
            <rect
              x={6}
              y={6}
              width={w - 12}
              height={h - 12}
              rx={glyph === 'pneu_source_prep' ? 4 : 8}
              fill={bodyFill}
              stroke={activeStroke}
              strokeWidth={sw}
            />
            <circle
              cx={cx}
              cy={cy - (thumbnail ? 2 : 5)}
              r={Math.min(w, h) * 0.27}
              fill="#ffffff"
              stroke={activeStroke}
              strokeWidth={sw}
            />
            {/* ISO 1219 directional flow triangle (solid for hydraulic, hollow for pneumatic) */}
            <polygon
              points={`${cx},${cy - (thumbnail ? 13 : 16)} ${cx - 6},${cy - (thumbnail ? 3 : 6)} ${cx + 6},${cy - (thumbnail ? 3 : 6)}`}
              fill={triFill}
              stroke={activeStroke}
              strokeWidth={1.3}
            />
            {glyph === 'hyd_motor' && (
              <line x1={cx + 10} y1={cy - 5} x2={w - 8} y2={cy - 5} stroke={accent} strokeWidth={2.2} />
            )}
          </>
        ) : glyph === 'hyd_cylinder' || glyph === 'pneu_cylinder' || glyph === 'pneu_gripper_rotary' ? (
          <>
            <rect
              x={8}
              y={h * 0.2}
              width={w * 0.62}
              height={h * 0.56}
              rx={2}
              fill={bodyFill}
              stroke={activeStroke}
              strokeWidth={sw}
            />
            {/* Piston & chrome rod */}
            <rect
              x={w * 0.28}
              y={h * 0.22}
              width={6}
              height={h * 0.52}
              fill={accent}
            />
            <line
              x1={w * 0.28 + 6}
              y1={h * 0.48}
              x2={w - 8}
              y2={h * 0.48}
              stroke={activeStroke}
              strokeWidth={3.2}
            />
            {glyph === 'pneu_gripper_rotary' && (
              <>
                <line x1={w - 14} y1={h * 0.28} x2={w - 6} y2={h * 0.28} stroke={accent} strokeWidth={2.2} />
                <line x1={w - 14} y1={h * 0.68} x2={w - 6} y2={h * 0.68} stroke={accent} strokeWidth={2.2} />
              </>
            )}
          </>
        ) : glyph === 'hyd_valve_dir' || glyph === 'pneu_valve_dir' ? (
          <>
            <rect
              x={10}
              y={10}
              width={w - 20}
              height={h - 20}
              rx={2}
              fill={bodyFill}
              stroke={activeStroke}
              strokeWidth={sw}
            />
            <line x1={cx} y1={10} x2={cx} y2={h - 10} stroke={activeStroke} strokeWidth={1.4} />
            {/* ISO spool flow arrows */}
            <line x1={w * 0.26} y1={h - 16} x2={w * 0.26} y2={16} stroke={accent} strokeWidth={1.6} />
            <polygon points={`${w * 0.26},14 ${w * 0.26 - 3.5},20 ${w * 0.26 + 3.5},20`} fill={accent} />
            <line x1={w * 0.64} y1={h - 16} x2={w * 0.78} y2={16} stroke={activeStroke} strokeWidth={1.5} />
            <line x1={w * 0.78} y1={h - 16} x2={w * 0.64} y2={16} stroke={activeStroke} strokeWidth={1.5} />
          </>
        ) : glyph === 'hyd_accumulator' ? (
          <>
            <rect
              x={cx - 16}
              y={8}
              width={32}
              height={h - 16}
              rx={16}
              fill={bodyFill}
              stroke={activeStroke}
              strokeWidth={sw}
            />
            <line x1={cx - 15} y1={cy} x2={cx + 15} y2={cy} stroke={accent} strokeWidth={2} />
            <text x={cx} y={cy - 5} textAnchor="middle" fontSize={8} fontWeight={700} fill={accent}>
              N₂
            </text>
          </>
        ) : glyph === 'hyd_filter_cooler' || glyph === 'pneu_vacuum' ? (
          <>
            <polygon
              points={`${cx},8 ${w - 14},${cy} ${cx},${h - 8} 14,${cy}`}
              fill={bodyFill}
              stroke={activeStroke}
              strokeWidth={sw}
            />
            <line
              x1={cx - 12}
              y1={cy}
              x2={cx + 12}
              y2={cy}
              stroke={accent}
              strokeWidth={1.8}
              strokeDasharray="3 2"
            />
          </>
        ) : (
          <>
            <rect
              x={8}
              y={8}
              width={w - 16}
              height={h - 16}
              rx={4}
              fill={bodyFill}
              stroke={activeStroke}
              strokeWidth={sw}
            />
            <path
              d={`M ${w * 0.24} ${cy - 6} Q ${cx} ${cy + 2} ${w * 0.76} ${cy - 6}`}
              fill="none"
              stroke={accent}
              strokeWidth={1.8}
            />
            <line x1={w * 0.34} y1={cy + 6} x2={w * 0.66} y2={cy - 10} stroke={activeStroke} strokeWidth={1.4} />
          </>
        )}

        {/* Crisp ISO short label */}
        <text
          x={cx}
          y={h - (thumbnail ? 4 : 6)}
          textAnchor="middle"
          fontSize={thumbnail ? 7.5 : 8.5}
          fontWeight={700}
          fontFamily="IBM Plex Mono, monospace"
          fill="#0f172a"
        >
          {shortLbl}
        </text>
      </g>
    );
  }

  // ---------- MODERN 8-16 PIN SMD ICs (SOIC-8 / MSOP-10 / QFN-12 / SOIC-14 / QFN-16) ----------
  if (type.startsWith('modern_smd_ic_')) {
    const icNum = type.replace('modern_smd_ic_', '');
    const pkg = getExpandedSmdPackageInfo(type);
    const def = SYMBOL_MAP[type];
    const ports = def?.ports ?? [];
    const leftPorts = ports.filter((p) => p.side === 'left');
    const rightPorts = ports.filter((p) => p.side === 'right');
    const padInset = thumbnail ? 10 : 14;
    const bodyW = Math.max(24, w - padInset * 2);
    const bodyH = Math.max(24, h - 8);
    const accent = pkg?.accentColor ?? '#f43f5e';
    const pkgLabel = pkg?.packageCode ?? 'SOIC-8';
    const pinCount = pkg?.pinCount ?? ports.length;

    return (
      <g>
        {/* Left Gull-Wing Silver SMD Leads (4 to 8 pins per side) */}
        {leftPorts.map((p, idx) => {
          const py = h * (p.offset ?? (idx + 0.5) / Math.max(1, leftPorts.length));
          return (
            <g key={`l_${p.label}_${idx}`}>
              <rect
                x={1}
                y={py - 2.4}
                width={padInset}
                height={4.8}
                rx={0.8}
                fill="#cbd5e1"
                stroke="#475569"
                strokeWidth={0.8}
              />
              {!thumbnail && (
                <text
                  x={padInset + 4}
                  y={py + 2.5}
                  textAnchor="start"
                  fontSize={7}
                  fontWeight={600}
                  fontFamily="IBM Plex Mono, monospace"
                  fill="#e2e8f0"
                >
                  {p.label}
                </text>
              )}
            </g>
          );
        })}

        {/* Right Gull-Wing Silver SMD Leads */}
        {rightPorts.map((p, idx) => {
          const py = h * (p.offset ?? (idx + 0.5) / Math.max(1, rightPorts.length));
          return (
            <g key={`r_${p.label}_${idx}`}>
              <rect
                x={w - padInset - 1}
                y={py - 2.4}
                width={padInset}
                height={4.8}
                rx={0.8}
                fill="#cbd5e1"
                stroke="#475569"
                strokeWidth={0.8}
              />
              {!thumbnail && (
                <text
                  x={w - padInset - 4}
                  y={py + 2.5}
                  textAnchor="end"
                  fontSize={7}
                  fontWeight={600}
                  fontFamily="IBM Plex Mono, monospace"
                  fill="#e2e8f0"
                >
                  {p.label}
                </text>
              )}
            </g>
          );
        })}

        {/* Dark Epoxy SMD IC Package Body */}
        <rect
          x={padInset}
          y={4}
          width={bodyW}
          height={bodyH}
          rx={3}
          fill="#18181b"
          stroke={selected ? '#38bdf8' : '#52525b'}
          strokeWidth={1.8}
        />

        {/* Pin-1 Orientation Dot & Laser Marking */}
        <circle cx={padInset + 7} cy={12} r={2.4} fill={accent} />
        <text
          x={cx}
          y={cy - 4}
          textAnchor="middle"
          fontSize={thumbnail ? 9 : 10}
          fontWeight={800}
          fontFamily="IBM Plex Mono, monospace"
          fill={accent}
        >
          {pkgLabel}
        </text>
        <text
          x={cx}
          y={cy + 8}
          textAnchor="middle"
          fontSize={thumbnail ? 7.5 : 8}
          fontWeight={600}
          fontFamily="IBM Plex Mono, monospace"
          fill="#a1a1aa"
        >
          {pinCount}P · #{icNum}
        </text>
      </g>
    );
  }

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

  const isoFluidGraphic = renderIsoFluidSymbol({
    type,
    w,
    h,
    cx,
    cy,
    sw,
    stroke,
    simState,
    properties,
    thumbnail,
  });
  if (isoFluidGraphic) return isoFluidGraphic;

  const digitalIcGraphic = renderDigitalIcSymbol({
    type,
    w,
    h,
    cx,
    cy,
    sw,
    stroke,
    simState,
    properties,
    thumbnail,
  });
  if (digitalIcGraphic) return digitalIcGraphic;

  const multisimGraphic = renderMultisimSymbol({
    type,
    w,
    h,
    cx,
    cy,
    sw,
    stroke,
    simState,
    properties,
    thumbnail,
  });
  if (multisimGraphic) return multisimGraphic;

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

/**
 * Crisp ISO 1219 & IEC vector symbol renderer for both the main CAD canvas
 * and Symbol Library thumbnails. Renders universal port-lead bridges beneath
 * every symbol body so attached wires connect cleanly with zero perimeter gap.
 */
export const SymbolGraphic: React.FC<SymbolRendererProps> = (props) => {
  const { type, width: w, height: h, selected, thumbnail = false } = props;
  const sw = thumbnail ? 2 : 1.7;
  const stroke = selected ? STROKE_ACTIVE : STROKE;
  const body = <SymbolGraphicBody {...props} />;
  const def = SYMBOL_MAP[type];
  if (!def || !def.ports || def.ports.length === 0) {
    return body;
  }
  const spanX = Math.min(20, Math.max(6, w * 0.24));
  const spanY = Math.min(18, Math.max(6, h * 0.24));

  return (
    <g>
      <g data-testid={`symbol-port-lead-bridges-${type}`} pointerEvents="none">
        {def.ports.map((p) => {
          const off = p.offset ?? 0.5;
          const px = p.side === 'left' ? 0 : p.side === 'right' ? w : w * off;
          const py = p.side === 'top' ? 0 : p.side === 'bottom' ? h : h * off;
          const x2 = p.side === 'left' ? spanX : p.side === 'right' ? w - spanX : px;
          const y2 = p.side === 'top' ? spanY : p.side === 'bottom' ? h - spanY : py;
          return (
            <line
              key={`bridge-${p.side}-${p.label}`}
              x1={px}
              y1={py}
              x2={x2}
              y2={y2}
              stroke={stroke}
              strokeWidth={sw}
              strokeLinecap="round"
            />
          );
        })}
      </g>
      {body}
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

function renderValveOperatorSymbol(
  op: ValveOperatorType | ValveRightOperatorType,
  side: 'left' | 'right',
  xStart: number,
  xEnd: number,
  cy: number,
  active: boolean,
  stroke: string
) {
  if (op === 'none') return null;

  const span = Math.max(8, xEnd - xStart);
  const actStroke = active ? STROKE_ACTUATED : stroke;
  const actFill = active ? FILL_ACTUATED : '#F1F5F9';

  if (op === 'spring' || op === 'spring_center') {
    return (
      <g>
        <path
          d={buildSpringPath(xStart, xEnd, cy, 6, 3)}
          fill="none"
          stroke={stroke}
          strokeWidth={1.2}
        />
        {op === 'spring_center' && (
          <line
            x1={side === 'right' ? xStart + 2 : xEnd - 2}
            y1={cy - 8}
            x2={side === 'right' ? xStart + 2 : xEnd - 2}
            y2={cy + 8}
            stroke={stroke}
            strokeWidth={1.2}
          />
        )}
      </g>
    );
  }

  if (op === 'solenoid' || op === 'solenoid_pilot') {
    const rw = Math.max(7, span - 1);
    const rx = side === 'left' ? xEnd - rw : xStart;
    return (
      <g>
        <rect
          x={rx}
          y={cy - 7}
          width={rw}
          height={14}
          fill={actFill}
          stroke={actStroke}
          strokeWidth={1.3}
        />
        <line
          x1={rx + 2}
          y1={cy + 5}
          x2={rx + rw - 2}
          y2={cy - 5}
          stroke={actStroke}
          strokeWidth={1.2}
        />
        {op === 'solenoid_pilot' && (
          <polygon
            points={
              side === 'left'
                ? `${rx + 1},${cy + 4} ${rx + 5},${cy + 6} ${rx + 1},${cy + 8}`
                : `${rx + rw - 1},${cy + 4} ${rx + rw - 5},${cy + 6} ${rx + rw - 1},${cy + 8}`
            }
            fill="none"
            stroke={actStroke}
            strokeWidth={1}
          />
        )}
      </g>
    );
  }

  if (op === 'pilot_fluid') {
    const rw = Math.max(7, span - 1);
    const rx = side === 'left' ? xEnd - rw : xStart;
    return (
      <g>
        <rect
          x={rx}
          y={cy - 6}
          width={rw}
          height={12}
          fill={actFill}
          stroke={actStroke}
          strokeWidth={1.2}
        />
        <polygon
          points={
            side === 'left'
              ? `${rx + 2},${cy - 3} ${rx + rw - 2},${cy} ${rx + 2},${cy + 3}`
              : `${rx + rw - 2},${cy - 3} ${rx + 2},${cy} ${rx + rw - 2},${cy + 3}`
          }
          fill="#FFFFFF"
          stroke={actStroke}
          strokeWidth={1}
        />
      </g>
    );
  }

  if (op === 'detent') {
    const rw = Math.max(7, span - 1);
    const rx = side === 'left' ? xEnd - rw : xStart;
    const xm = rx + rw * 0.5;
    return (
      <g>
        <rect
          x={rx}
          y={cy - 6}
          width={rw}
          height={12}
          fill={active ? FILL_ACTUATED : '#E0F2FE'}
          stroke={actStroke}
          strokeWidth={1.2}
        />
        {/* Indexing detent notch */}
        <polyline
          points={`${rx + 1},${cy + 6} ${xm - 2},${cy + 6} ${xm},${cy + 2} ${xm + 2},${cy + 6} ${rx + rw - 1},${cy + 6}`}
          fill="none"
          stroke={actStroke}
          strokeWidth={1.2}
        />
      </g>
    );
  }

  if (op === 'pushbutton') {
    const capX = side === 'left' ? xStart + 3 : xEnd - 3;
    const stemEnd = side === 'left' ? xEnd : xStart;
    return (
      <g stroke={actStroke} strokeWidth={1.3} fill="none">
        <line x1={capX} y1={cy - 3} x2={stemEnd} y2={cy - 3} />
        <line x1={capX} y1={cy + 3} x2={stemEnd} y2={cy + 3} />
        <path
          d={
            side === 'left'
              ? `M ${capX} ${cy - 7} Q ${capX - 4} ${cy} ${capX} ${cy + 7}`
              : `M ${capX} ${cy - 7} Q ${capX + 4} ${cy} ${capX} ${cy + 7}`
          }
          fill={actFill}
        />
      </g>
    );
  }

  if (op === 'lever') {
    const pivX = side === 'left' ? xEnd - 4 : xStart + 4;
    const knobX = side === 'left' ? xStart + 2 : xEnd - 2;
    const stemEnd = side === 'left' ? xEnd : xStart;
    return (
      <g stroke={actStroke} strokeWidth={1.3} fill="none">
        <rect x={side === 'left' ? pivX - 3 : pivX - 1} y={cy - 4} width={4} height={8} fill={actFill} />
        <line x1={pivX} y1={cy} x2={stemEnd} y2={cy} />
        <line x1={pivX} y1={cy} x2={knobX} y2={cy - 10} />
        <circle cx={knobX} cy={cy - 10} r={2.3} fill={active ? STROKE_ACTUATED : stroke} />
      </g>
    );
  }

  if (op === 'pedal') {
    const pivX = side === 'left' ? xEnd - 4 : xStart + 4;
    const toeX = side === 'left' ? xStart + 1 : xEnd - 1;
    const stemEnd = side === 'left' ? xEnd : xStart;
    return (
      <g stroke={actStroke} strokeWidth={1.3} fill="none">
        <line x1={pivX} y1={cy} x2={stemEnd} y2={cy} />
        <line x1={pivX} y1={cy + 4} x2={toeX} y2={cy - 7} />
        <line x1={pivX - 2} y1={cy + 4} x2={pivX + 2} y2={cy + 4} />
      </g>
    );
  }

  // roller or idle_roller
  const wheelX = side === 'left' ? xStart + 4 : xEnd - 4;
  const stemEnd = side === 'left' ? xEnd : xStart;
  return (
    <g stroke={actStroke} strokeWidth={1.2} fill="none">
      <line x1={wheelX} y1={cy - 2} x2={stemEnd} y2={cy - 2} />
      <line x1={wheelX} y1={cy + 2} x2={stemEnd} y2={cy + 2} />
      {op === 'idle_roller' && (
        <polyline points={`${wheelX},${cy} ${wheelX + (side === 'left' ? 3 : -3)},${cy - 7}`} />
      )}
      <circle
        cx={wheelX}
        cy={op === 'idle_roller' ? cy - 7 : cy}
        r={3.5}
        fill={actFill}
      />
    </g>
  );
}

function renderValveCellArrows(
  type: string,
  cellIdx: number,
  bx: number,
  by: number,
  cw: number,
  ch: number,
  stroke: string,
  centerType = 'closed'
) {
  const xL = bx + cw * 0.28;
  const xR = bx + cw * 0.72;
  const xM = bx + cw * 0.5;
  const yT = by + 4;
  const yB = by + ch - 4;
  const yMid = by + ch * 0.5;

  // Center cell for 4/3 or 5/3 — authentic ISO 1219 center configurations
  if ((type === 'valve_4_3' || type === 'valve_5_3') && cellIdx === 1) {
    if (centerType === 'open') {
      return (
        <g stroke={stroke} strokeWidth={1.4} fill="none">
          <line x1={xL} y1={yT} x2={xL} y2={yB} />
          <line x1={xR} y1={yT} x2={xR} y2={yB} />
          <line x1={xL} y1={yMid} x2={xR} y2={yMid} />
        </g>
      );
    }
    if (centerType === 'tandem') {
      return (
        <g stroke={stroke} strokeWidth={1.4} fill="none">
          {/* A and B blocked at top */}
          <line x1={xL} y1={yT} x2={xL} y2={yT + 6} />
          <line x1={xL - 3} y1={yT + 6} x2={xL + 3} y2={yT + 6} />
          <line x1={xR} y1={yT} x2={xR} y2={yT + 6} />
          <line x1={xR - 3} y1={yT + 6} x2={xR + 3} y2={yT + 6} />
          {/* P connected directly to T at bottom */}
          <path d={`M ${xL} ${yB} L ${xL} ${yMid + 3} L ${xR} ${yMid + 3} L ${xR} ${yB}`} />
        </g>
      );
    }
    if (centerType === 'float') {
      return (
        <g stroke={stroke} strokeWidth={1.4} fill="none">
          {/* P blocked at bottom-left */}
          <line x1={xL} y1={yB} x2={xL} y2={yB - 6} />
          <line x1={xL - 3} y1={yB - 6} x2={xL + 3} y2={yB - 6} />
          {/* A and B both drained to T */}
          <path d={`M ${xL} ${yT} L ${xL} ${yMid} L ${xR} ${yMid}`} />
          <line x1={xR} y1={yT} x2={xR} y2={yB} />
        </g>
      );
    }
    // Default: Closed center (all ports blocked)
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
    if (type === 'valve_2_2') {
      return (
        <g stroke={stroke} strokeWidth={1.4}>
          <line x1={xM} y1={yB} x2={xM} y2={yT} />
          <polygon points={`${xM},${yT} ${xM - 3},${yT + 6} ${xM + 3},${yT + 6}`} fill={stroke} />
        </g>
      );
    }
    if (type === 'valve_3_2' || type === 'valve_3_2_unloaded') {
      return (
        <g stroke={stroke} strokeWidth={1.4}>
          {/* P -> A flow */}
          <line x1={xL} y1={yB} x2={xM} y2={yT} />
          <polygon points={`${xM},${yT} ${xM - 4.5},${yT + 4.5} ${xM + 0.5},${yT + 6}`} fill={stroke} />
          {/* T blocked */}
          <line x1={xR} y1={yB} x2={xR} y2={yB - 6} />
          <line x1={xR - 3} y1={yB - 6} x2={xR + 3} y2={yB - 6} />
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
