import React from 'react';
import { ComponentSimState } from '../types/circuit';
import { cameraStreamBus } from '../engine/cameraStreamBus';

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

const subscribeToCameraBus = (onStoreChange: () => void) =>
  cameraStreamBus.subscribe(() => onStoreChange());
const getCameraBusSnapshot = () => cameraStreamBus.getState();
const CAMERA_BUS_SERVER_SNAPSHOT = {
  status: 'idle' as const,
  error: null,
  deviceId: '',
  deviceLabel: 'PC Camera',
  devices: [],
  frameSeq: 0,
  fps: 0,
  width: 0,
  height: 0,
  brightnessPct: 0,
  motionPct: 0,
  oledFrameDataUrl: null,
};
const getCameraBusServerSnapshot = () => CAMERA_BUS_SERVER_SNAPSHOT;

function LiveOledCameraOverlay({
  x,
  y,
  width,
  height,
  statusLine,
  telemetryLine,
  flashOn,
}: {
  x: number;
  y: number;
  width: number;
  height: number;
  statusLine: string;
  telemetryLine: string;
  flashOn: boolean;
}) {
  const camera = React.useSyncExternalStore(
    subscribeToCameraBus,
    getCameraBusSnapshot,
    getCameraBusServerSnapshot
  );
  const frameUrl = camera.status === 'live' ? camera.oledFrameDataUrl : null;
  const inactiveLine = camera.status === 'requesting'
    ? 'REQUESTING CAMERA'
    : camera.status === 'denied'
      ? 'CAMERA PERMISSION DENIED'
      : camera.status === 'unavailable'
        ? 'PC CAMERA UNAVAILABLE'
        : camera.status === 'idle'
          ? 'RUN TO START CAMERA'
          : statusLine;
  const topLine = (frameUrl ? `CAM:PC LIVE F${camera.frameSeq}` : inactiveLine).slice(0, 19);
  const bottomLine = (frameUrl
    ? `LUMA:${camera.brightnessPct}% MOT:${camera.motionPct}%`
    : telemetryLine).slice(0, 20);

  return (
    <g>
      <rect x={x + 1} y={y + 1} width={width - 2} height={11} fill="#0F172A" />
      <text x={x + 4} y={y + 9} fontSize={6.2} fontWeight={700} fontFamily={MONO} fill="#FACC15">
        {topLine}
      </text>
      {frameUrl ? (
        <image
          data-testid="oled-live-camera-frame"
          href={frameUrl}
          x={x + 2}
          y={y + 13}
          width={width - 4}
          height={Math.max(10, height - 24)}
          preserveAspectRatio="xMidYMid slice"
        />
      ) : (
        <g data-testid="oled-camera-standby">
          <path
            d={`M ${x + 6} ${y + 20} L ${x + 6} ${y + 15} L ${x + 11} ${y + 15} M ${x + width - 11} ${y + 15} L ${x + width - 6} ${y + 15} L ${x + width - 6} ${y + 20} M ${x + 6} ${y + height - 16} L ${x + 6} ${y + height - 11} L ${x + 11} ${y + height - 11} M ${x + width - 11} ${y + height - 11} L ${x + width - 6} ${y + height - 11} L ${x + width - 6} ${y + height - 16}`}
            fill="none" stroke="#38BDF8" strokeWidth={1}
          />
          <rect x={x + width * 0.22} y={y + height * 0.28} width={width * 0.56} height={height * 0.42} fill="none" stroke="#22D3EE" strokeDasharray="2 1.5" strokeWidth={0.9} />
          <circle cx={x + width * 0.5} cy={y + height * 0.49} r={6.5} fill="none" stroke="#38BDF8" strokeWidth={1} />
          <circle cx={x + width * 0.5} cy={y + height * 0.49} r={2.4} fill="#38BDF8" />
        </g>
      )}
      <text x={x + 4} y={y + height - 3} fontSize={5.8} fontWeight={600} fontFamily={MONO} fill={flashOn ? '#FEF08A' : '#BAE6FD'}>
        {bottomLine}
      </text>
    </g>
  );
}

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
        <line x1={w * 0.35} y1={h} x2={w * 0.35} y2={cy} stroke={stroke} strokeWidth={sw} />
        <line x1={w * 0.65} y1={h} x2={w * 0.65} y2={cy} stroke={stroke} strokeWidth={sw} />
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
        <line x1={w * 0.33} y1={h} x2={w * 0.33} y2={cy} stroke={stroke} strokeWidth={sw} />
        <line x1={w * 0.67} y1={h} x2={w * 0.67} y2={cy} stroke={stroke} strokeWidth={sw} />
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
          <line key={f} x1={0} y1={h * f} x2={bx + 12} y2={h * f} stroke={stroke} strokeWidth={sw} />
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
        <line x1={w * 0.3} y1={h} x2={w * 0.3} y2={cy} stroke={stroke} strokeWidth={sw} />
        <line x1={w * 0.7} y1={h} x2={w * 0.7} y2={cy} stroke={stroke} strokeWidth={sw} />
        <line x1={bx + bw - 10} y1={cy} x2={w} y2={cy} stroke={vOut > 0.1 ? HIGH_COL : stroke} strokeWidth={sw} />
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
    const audioTrack = String(simState?.audioTrackName ?? properties?.audio_track_name ?? '');
    const micLive = active && (simState?.audioMode === 'mic' || Boolean(properties?.mic_passthrough));
    const isMp3 = simState?.audioMode === 'mp3' || Boolean(audioTrack);
    const freqTxt = simState?.freqHz ? `${Math.round(simState.freqHz)}Hz` : `${Number(properties?.tone_hz ?? 440)}Hz`;
    const badgeTxt = micLive
      ? 'LIVE MIC'
      : isMp3
        ? `MP3${audioTrack ? `: ${audioTrack.slice(0, 8)}` : ''}`
        : freqTxt;
    return (
      <g>
        {/* Terminal leads from left boundary (x=0) into speaker magnet frame */}
        <line x1={0} y1={h * 0.3} x2={20} y2={h * 0.3} stroke="#DC2626" strokeWidth={sw} />
        <line x1={0} y1={h * 0.7} x2={20} y2={h * 0.7} stroke="#2563EB" strokeWidth={sw} />
        <rect x={16} y={h * 0.3 - 2.2} width={4} height={4.4} rx={0.8} fill="#DC2626" />
        <rect x={16} y={h * 0.7 - 2.2} width={4} height={4.4} rx={0.8} fill="#2563EB" />
        {/* Ferrite Magnet & Voice-Coil Yoke */}
        <rect x={20} y={cy - 14} width={15} height={28} rx={2} fill="#334155" stroke={stroke} strokeWidth={sw} />
        <rect x={23} y={cy - 10} width={9} height={20} rx={1} fill="#64748B" />
        {/* Dynamic Diaphragm Cone & Dust Cap */}
        <polygon
          points={`35,${cy - 13} 57,${cy - 25} 57,${cy + 25} 35,${cy + 13}`}
          fill={active ? '#DBEAFE' : '#F8FAFC'}
          stroke={active ? ACT_COL : stroke}
          strokeWidth={sw}
        />
        <path
          d={`M 36 ${cy - 7} A 7 7 0 0 1 36 ${cy + 7}`}
          fill={active ? '#0284C7' : '#475569'}
        />
        <line x1={46} y1={cy - 18} x2={46} y2={cy + 18} stroke={active ? '#38BDF8' : '#CBD5E1'} strokeWidth={1} strokeDasharray="2 2" />
        {/* Acoustic wave arcs */}
        <path
          d={`M 62 ${cy - 10} A 12 12 0 0 1 62 ${cy + 10}`}
          fill="none"
          stroke={active ? '#0284C7' : '#94A3B8'}
          strokeWidth={active ? 1.8 : 1.3}
        />
        <path
          d={`M 68 ${cy - 16} A 18 18 0 0 1 68 ${cy + 16}`}
          fill="none"
          stroke={active ? '#0EA5E9' : '#CBD5E1'}
          strokeWidth={active ? 1.5 : 1.1}
        />
        {!thumbnail && (
          <text
            x={39}
            y={h - 2}
            textAnchor="middle"
            fontSize={6.5}
            fontWeight={700}
            fontFamily={MONO}
            fill={active ? '#0284C7' : '#475569'}
          >
            8Ω · {badgeTxt}
          </text>
        )}
      </g>
    );
  }

  if (type === 'microphone_input') {
    const active = Boolean(simState?.energized);
    const micLive = active && Boolean(properties?.mic_live);
    const dbVal = Math.round(Number(simState?.analogValue ?? properties?.sound_db ?? 40));
    const levelFrac = Math.max(0.08, Math.min(1, (dbVal - 32) / 72));
    const srKhz = Math.round(Number(properties?.sample_rate_hz ?? 16000) / 1000);
    return (
      <g>
        {/* Left power leads (VCC / GND) */}
        <line x1={0} y1={h * 0.25} x2={14} y2={h * 0.25} stroke="#DC2626" strokeWidth={sw} />
        <line x1={0} y1={h * 0.75} x2={14} y2={h * 0.75} stroke="#2563EB" strokeWidth={sw} />
        {/* Right output leads (OUT analog + BUS PCM) */}
        <line x1={w - 14} y1={h * 0.32} x2={w} y2={h * 0.32} stroke="#10B981" strokeWidth={sw} />
        <line x1={w - 14} y1={h * 0.68} x2={w} y2={h * 0.68} stroke="#8B5CF6" strokeWidth={sw} />
        {/* Shielded Audio Interface PCB Module */}
        <rect
          x={14}
          y={5}
          width={w - 28}
          height={h - 14}
          rx={5}
          fill="#0F172A"
          stroke={micLive ? '#10B981' : active ? '#38BDF8' : stroke}
          strokeWidth={sw}
        />
        {/* Condenser Mic Capsule */}
        <rect
          x={22}
          y={cy - 16}
          width={18}
          height={26}
          rx={9}
          fill={micLive ? '#064E3B' : '#1E293B'}
          stroke={micLive ? '#34D399' : '#94A3B8'}
          strokeWidth={1.3}
        />
        <line x1={26} y1={cy - 9} x2={36} y2={cy - 9} stroke={micLive ? '#6EE7B7' : '#64748B'} strokeWidth={1} />
        <line x1={25} y1={cy - 4} x2={37} y2={cy - 4} stroke={micLive ? '#6EE7B7' : '#64748B'} strokeWidth={1} />
        <line x1={26} y1={cy + 1} x2={36} y2={cy + 1} stroke={micLive ? '#6EE7B7' : '#64748B'} strokeWidth={1} />
        {/* Mic U-yoke stand */}
        <path
          d={`M 20 ${cy + 2} A 11 11 0 0 0 42 ${cy + 2}`}
          fill="none"
          stroke={micLive ? '#34D399' : '#94A3B8'}
          strokeWidth={1.3}
        />
        <line x1={31} y1={cy + 13} x2={31} y2={cy + 18} stroke="#94A3B8" strokeWidth={1.3} />
        {/* Live PCM Waveform & Level Meter Bars */}
        {[0, 1, 2, 3, 4].map((i) => {
          const barH = micLive
            ? Math.max(4, Math.min(24, (6 + ((i * 7 + dbVal) % 16)) * levelFrac))
            : 4;
          const bx = 48 + i * 7;
          return (
            <rect
              key={i}
              x={bx}
              y={cy - barH / 2 - 2}
              width={4.5}
              height={barH}
              rx={1.2}
              fill={micLive ? (i >= 4 ? '#F59E0B' : '#34D399') : '#334155'}
            />
          );
        })}
        {/* Live recording LED */}
        <circle cx={w - 22} cy={13} r={2.8} fill={micLive ? '#EF4444' : '#334155'} />
        {!thumbnail && (
          <text
            x={w / 2}
            y={h - 1.5}
            textAnchor="middle"
            fontSize={6.2}
            fontWeight={700}
            fontFamily={MONO}
            fill={micLive ? '#10B981' : '#64748B'}
          >
            {micLive ? `LIVE MIC · ${dbVal}dB` : `MIC IN · ${srKhz}kHz`}
          </text>
        )}
      </g>
    );
  }

  if (type === 'speaker_output') {
    const active = Boolean(simState?.energized);
    const audioTrack = String(simState?.audioTrackName ?? properties?.audio_track_name ?? '');
    const micLive = active && (simState?.audioMode === 'mic' || Boolean(properties?.mic_passthrough));
    const isMp3 = simState?.audioMode === 'mp3' || Boolean(audioTrack);
    const srKhz = Math.round(Number(properties?.sample_rate_hz ?? 16000) / 1000);
    const badgeTxt = micLive
      ? 'LIVE MIC'
      : isMp3
        ? `MP3:${audioTrack.slice(0, 7)}`
        : active
          ? `PCM ${srKhz}k`
          : 'SPK OUT';
    return (
      <g>
        {/* Left leads: IN+, IN-, BUS */}
        <line x1={0} y1={h * 0.24} x2={16} y2={h * 0.24} stroke="#DC2626" strokeWidth={sw} />
        <line x1={0} y1={h * 0.54} x2={16} y2={h * 0.54} stroke="#2563EB" strokeWidth={sw} />
        <line x1={0} y1={h * 0.84} x2={16} y2={h * 0.84} stroke="#8B5CF6" strokeWidth={sw} />
        {/* DAC / Amp Driver Stage Module */}
        <rect
          x={16}
          y={8}
          width={24}
          height={h - 20}
          rx={3}
          fill="#0F172A"
          stroke={active ? '#38BDF8' : stroke}
          strokeWidth={sw}
        />
        <text x={28} y={cy - 4} textAnchor="middle" fontSize={6} fontWeight={700} fontFamily={MONO} fill="#94A3B8">
          DAC
        </text>
        <text x={28} y={cy + 6} textAnchor="middle" fontSize={5.5} fontWeight={700} fontFamily={MONO} fill="#A78BFA">
          BUS
        </text>
        {/* Dynamic Speaker Cone */}
        <polygon
          points={`40,${cy - 14} 68,${cy - 28} 68,${cy + 24} 40,${cy + 10}`}
          fill={active ? '#DBEAFE' : '#F8FAFC'}
          stroke={active ? ACT_COL : stroke}
          strokeWidth={sw}
        />
        <path
          d={`M 41 ${cy - 8} A 8 8 0 0 1 41 ${cy + 4}`}
          fill={active ? '#0284C7' : '#475569'}
        />
        {/* Acoustic Wave Arcs */}
        <path
          d={`M 74 ${cy - 11} A 13 13 0 0 1 74 ${cy + 9}`}
          fill="none"
          stroke={active ? '#0284C7' : '#94A3B8'}
          strokeWidth={active ? 2 : 1.3}
        />
        <path
          d={`M 81 ${cy - 18} A 20 20 0 0 1 81 ${cy + 16}`}
          fill="none"
          stroke={active ? '#0EA5E9' : '#CBD5E1'}
          strokeWidth={active ? 1.6 : 1.1}
        />
        <path
          d={`M 88 ${cy - 23} A 26 26 0 0 1 88 ${cy + 21}`}
          fill="none"
          stroke={active ? '#38BDF8' : '#E2E8F0'}
          strokeWidth={active ? 1.2 : 0.9}
        />
        {!thumbnail && (
          <text
            x={w / 2}
            y={h - 1.5}
            textAnchor="middle"
            fontSize={6.2}
            fontWeight={700}
            fontFamily={MONO}
            fill={micLive ? '#10B981' : active ? '#0284C7' : '#475569'}
          >
            {badgeTxt}
          </text>
        )}
      </g>
    );
  }

  if (type === 'lighting_controller') {
    const isRunningSnap = simState !== undefined;
    const on = isRunningSnap && Boolean(simState?.energized || simState?.actuated);
    const armed = Boolean(properties?.actuated);
    const brightness = Math.max(
      0,
      Math.min(100, Math.round(Number(simState?.ledBrightnessPct ?? properties?.brightness_pct ?? 100)))
    );
    const dimFrac = on ? brightness / 100 : 0;
    const bodyLeft = 16;
    const bodyRight = w - 16;
    const bulbCx = cx + 8;
    const bulbCy = cy - 6;

    return (
      <g>
        {/* Left leads: VCC (0.22), GND (0.50), CTRL (0.78) */}
        <line x1={0} y1={h * 0.22} x2={bodyLeft} y2={h * 0.22} stroke="#DC2626" strokeWidth={sw} />
        <line x1={0} y1={h * 0.50} x2={bodyLeft} y2={h * 0.50} stroke="#2563EB" strokeWidth={sw} />
        <line x1={0} y1={h * 0.78} x2={bodyLeft} y2={h * 0.78} stroke={simState?.logicOut ? '#10B981' : '#0284C7'} strokeWidth={sw} />
        {/* Right leads: COM (0.30), OUT (0.70) */}
        <line x1={bodyRight} y1={h * 0.30} x2={w} y2={h * 0.30} stroke="#D97706" strokeWidth={sw} />
        <line x1={bodyRight} y1={h * 0.70} x2={w} y2={h * 0.70} stroke={on ? '#F59E0B' : stroke} strokeWidth={sw} />

        {/* Controller Enclosure */}
        <rect
          x={bodyLeft}
          y={5}
          width={bodyRight - bodyLeft}
          height={h - 14}
          rx={5}
          fill="#0F172A"
          stroke={on ? '#F59E0B' : armed ? '#38BDF8' : stroke}
          strokeWidth={sw}
        />

        {/* Switched relay / dimmer contact symbol on right side */}
        <circle cx={cx - 10} cy={cy - 10} r={2.2} fill={on ? '#FBBF24' : '#94A3B8'} />
        <circle cx={cx - 10} cy={cy + 8} r={2.2} fill={on ? '#FBBF24' : '#94A3B8'} />
        <line
          x1={cx - 10}
          y1={cy + 8}
          x2={on ? cx - 10 : cx - 18}
          y2={on ? cy - 10 : cy - 8}
          stroke={on ? '#FBBF24' : '#94A3B8'}
          strokeWidth={1.8}
          strokeLinecap="round"
        />

        {/* Lighting Lamp Emblem */}
        {on && (
          <circle
            cx={bulbCx}
            cy={bulbCy}
            r={14}
            fill={`rgba(251, 191, 36, ${(0.12 + 0.24 * dimFrac).toFixed(2)})`}
          />
        )}
        <circle
          cx={bulbCx}
          cy={bulbCy}
          r={10}
          fill={on ? '#FEF3C7' : '#1E293B'}
          stroke={on ? '#F59E0B' : '#64748B'}
          strokeWidth={1.4}
        />
        <path
          d={`M ${bulbCx - 4.5} ${bulbCy - 4.5} L ${bulbCx + 4.5} ${bulbCy + 4.5} M ${bulbCx + 4.5} ${bulbCy - 4.5} L ${bulbCx - 4.5} ${bulbCy + 4.5}`}
          stroke={on ? '#D97706' : '#64748B'}
          strokeWidth={1.2}
          strokeLinecap="round"
        />
        {on && (
          <>
            <line x1={bulbCx} y1={bulbCy - 14} x2={bulbCx} y2={bulbCy - 12} stroke="#FBBF24" strokeWidth={1.3} strokeLinecap="round" />
            <line x1={bulbCx + 10} y1={bulbCy - 10} x2={bulbCx + 8.5} y2={bulbCy - 8.5} stroke="#FBBF24" strokeWidth={1.3} strokeLinecap="round" />
            <line x1={bulbCx + 14} y1={bulbCy} x2={bulbCx + 12} y2={bulbCy} stroke="#FBBF24" strokeWidth={1.3} strokeLinecap="round" />
          </>
        )}

        {/* Dimmer bar */}
        <rect x={bodyLeft + 7} y={h - 19} width={bodyRight - bodyLeft - 14} height={4} rx={2} fill="#1E293B" />
        <rect
          x={bodyLeft + 7}
          y={h - 19}
          width={Math.max(0, ((bodyRight - bodyLeft - 14) * (on ? brightness : 0)) / 100)}
          height={4}
          rx={2}
          fill={on ? '#FBBF24' : '#334155'}
        />

        {/* Status Indicator LED */}
        <circle cx={bodyRight - 8} cy={12} r={2.8} fill={on ? '#FBBF24' : '#334155'} />

        {!thumbnail && (
          <text
            x={w / 2}
            y={h - 1.5}
            textAnchor="middle"
            fontSize={6.2}
            fontWeight={700}
            fontFamily={MONO}
            fill={on ? '#D97706' : '#64748B'}
          >
            {on ? `LIGHT ON · ${brightness}%` : 'LIGHT OFF'}
          </text>
        )}
      </g>
    );
  }

  if (type === 'rgb_led') {
    const pv = simState?.portVoltages ?? {};
    const rOn = (pv.R ?? 0) >= 1.6;
    const gOn = (pv.G ?? 0) >= 1.6;
    const bOn = (pv.B ?? 0) >= 1.6;
    const ledFill = rOn || gOn || bOn ? `rgb(${rOn ? 239 : 40}, ${gOn ? 210 : 40}, ${bOn ? 245 : 40})` : '#F8FAFC';
    return (
      <g>
        {[0.22, 0.5, 0.78].map((f, idx) => (
          <line key={f} x1={0} y1={h * f} x2={cx + 6} y2={h * f} stroke={['#EF4444', '#10B981', '#3B82F6'][idx]} strokeWidth={sw} />
        ))}
        <line x1={cx} y1={h} x2={cx} y2={cy - 2} stroke={stroke} strokeWidth={sw} />
        <circle cx={cx + 4} cy={cy} r={21} fill={ledFill} stroke={stroke} strokeWidth={sw} />
        <circle cx={cx + 4} cy={cy} r={12.5} fill="none" stroke={stroke} strokeWidth={1.1} strokeDasharray="3 2" />
        {/* R/G/B chips inside dome */}
        <circle cx={cx - 1} cy={cy - 6} r={3} fill={rOn ? '#EF4444' : '#FCA5A5'} />
        <circle cx={cx + 9} cy={cy} r={3} fill={gOn ? '#10B981' : '#86EFAC'} />
        <circle cx={cx - 1} cy={cy + 6} r={3} fill={bOn ? '#3B82F6' : '#93C5FD'} />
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
    const isCameraView =
      Boolean(properties?.camera_view) ||
      (lines[0] ?? '').toUpperCase().startsWith('CAM:');
    const hasMultiLine = lines.length > 2 && lines.slice(2).some((l) => l.trim().length > 0);
    const scrX = 14;
    const scrY = 24;
    const scrW = w - 28;
    const scrH = h - 36;

    const joined = lines.join(' ');
    const flashOn = /FLASH:ON|FL:ON/i.test(joined);

    return (
      <g>
        {[0.2, 0.4, 0.6, 0.8].map((f) => (
          <line key={f} x1={w * f} y1={0} x2={w * f} y2={12} stroke={stroke} strokeWidth={sw} />
        ))}
        <rect x={8} y={12} width={w - 16} height={h - 18} rx={4} fill="#1D4ED8" stroke={stroke} strokeWidth={sw} />
        <rect
          x={scrX}
          y={scrY}
          width={scrW}
          height={scrH}
          rx={2}
          fill={on && isCameraView && flashOn ? '#0C2538' : '#060D18'}
          stroke="#334155"
          strokeWidth={1.2}
        />
        {on ? (
          isCameraView ? (
            <>
              <LiveOledCameraOverlay
                x={scrX}
                y={scrY}
                width={scrW}
                height={scrH}
                statusLine={lines[0] ?? 'CAM:PC CAMERA OFF'}
                telemetryLine={lines[2] || lines[1] || 'START PC CAMERA'}
                flashOn={flashOn}
              />
            </>
          ) : hasMultiLine ? (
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
          <line key={f} x1={0} y1={h * f} x2={cx + 10} y2={h * f} stroke={['#DC2626', '#2563EB', WARN_COL][idx]} strokeWidth={sw} />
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
        <line x1={0} y1={cy} x2={cx - 18} y2={cy} stroke="#DC2626" strokeWidth={sw} />
        <line x1={cx + 18} y1={cy} x2={w} y2={cy} stroke="#2563EB" strokeWidth={sw} />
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
