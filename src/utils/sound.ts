import { CircuitComponent, DomainMode, SimulationSnapshot } from '../types/circuit';
import {
  CYLINDER_TYPES,
  DIRECTIONAL_VALVE_TYPES,
  MCU_TYPES,
  PRESSURE_SOURCE_TYPES,
} from '../symbols/catalog';

// Pentatonic C-major / A-minor industrial ambient scale (Hz)
const WORKING_SCALE_HZ = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25];

export type SounderPattern = 'steady' | 'pulse' | 'chirp' | 'siren';

export interface ActiveSounderDescriptor {
  id: string;
  type: 'buzzer' | 'speaker_8ohm';
  freqHz: number;
  waveform: OscillatorType;
  pattern: SounderPattern;
  gain: number;
}

export type ElectricalFailureKind =
  | 'short_circuit'
  | 'protection_trip'
  | 'overcurrent'
  | 'brownout_fault'
  | 'wiring_fault';

export interface ElectricalFailureEvent {
  key: string;
  kind: ElectricalFailureKind;
  compId?: string;
  connId?: string;
  message: string;
}

interface SounderAudioNode {
  osc: OscillatorNode;
  filter: BiquadFilterNode;
  gain: GainNode;
}

/**
 * Pure extractor that inspects a simulation snapshot and returns all currently energized
 * acoustic transducers (`buzzer` and `speaker_8ohm`) with their resolved driving frequency,
 * waveform, modulation pattern, and normalized acoustic gain.
 */
export function extractActiveSounders(
  snapshot: SimulationSnapshot | null,
  components: CircuitComponent[],
  simTimeSec = snapshot?.time ?? 0
): ActiveSounderDescriptor[] {
  if (!snapshot) return [];
  const active: ActiveSounderDescriptor[] = [];

  for (const c of components) {
    if (c.type !== 'buzzer' && c.type !== 'speaker_8ohm') continue;
    const st = snapshot.componentStates[c.id];
    if (!st?.energized || st.shortCircuit || st.faultMode === 'open_circuit') continue;

    const isBuzzer = c.type === 'buzzer';
    const defaultHz = isBuzzer
      ? Math.max(100, Number(c.properties.freq_hz ?? 2400))
      : Math.max(40, Number(c.properties.tone_hz ?? c.properties.freq_hz ?? 440));
    const baseHz = Math.max(40, Math.min(12000, Number(st.freqHz ?? defaultHz)));

    const rawWave = String(c.properties.waveform ?? (isBuzzer ? 'square' : 'triangle')).toLowerCase();
    const waveform: OscillatorType =
      rawWave === 'sine' || rawWave === 'square' || rawWave === 'sawtooth' || rawWave === 'triangle'
        ? rawWave
        : isBuzzer
          ? 'square'
          : 'triangle';

    const rawPattern = String(c.properties.sound_pattern ?? 'steady').toLowerCase();
    const pattern: SounderPattern =
      rawPattern === 'pulse' || rawPattern === 'chirp' || rawPattern === 'siren'
        ? rawPattern
        : 'steady';

    let effectiveHz = baseHz;
    let gate = 1;
    if (pattern === 'pulse') {
      // 4 Hz intermittent industrial alarm beep (55% duty cycle)
      const phase = ((simTimeSec * 4) % 1 + 1) % 1;
      gate = phase < 0.55 ? 1 : 0;
    } else if (pattern === 'chirp') {
      // 6 Hz double-chirp annunciator
      const phase = ((simTimeSec * 2) % 1 + 1) % 1;
      gate = (phase >= 0 && phase < 0.14) || (phase >= 0.22 && phase < 0.36) ? 1 : 0;
      effectiveHz = baseHz * (1 + (phase < 0.2 ? 0.15 : 0));
    } else if (pattern === 'siren') {
      // Dual-sweep emergency siren (+/- 28% around base frequency)
      const sweep = Math.sin(2 * Math.PI * 1.5 * simTimeSec);
      effectiveHz = baseHz * (1 + 0.28 * sweep);
    }

    const vMag = Math.abs(st.voltage ?? (isBuzzer ? 12 : 5));
    const normLevel = Math.max(0.25, Math.min(1, vMag / (isBuzzer ? 24 : 8)));
    const maxGain = isBuzzer ? 0.042 : 0.052;
    const gain = gate > 0 ? Number((maxGain * normLevel * gate).toFixed(4)) : 0.0001;

    active.push({
      id: c.id,
      type: c.type,
      freqHz: Number(effectiveHz.toFixed(1)),
      waveform,
      pattern,
      gain,
    });
  }

  return active;
}

/**
 * Pure electrical system failure detector:
 * Inspects a live SimulationSnapshot and circuit components for:
 *  - Power supply or load short-circuits (`st.shortCircuit` or `faultMode === 'short_circuit'`)
 *  - Fuse blowouts (`st.blown`) and Circuit Breaker overcurrent trips (`st.tripped`)
 *  - Component overcurrent (e.g. `led_indicator` current exceeding `max_current_ma * 1.1`)
 *  - MCU brownout (`st.brownout`) or CPU fault phase (`st.mcuMemory?.phase === 'FAULT'`)
 *  - Cross-domain / medium-mismatch connection wiring faults (`connState.fault`)
 */
export function detectElectricalFailureEvents(
  snapshot: SimulationSnapshot | null,
  components: CircuitComponent[]
): ElectricalFailureEvent[] {
  if (!snapshot) return [];
  const events: ElectricalFailureEvent[] = [];

  for (const c of components) {
    const st = snapshot.componentStates[c.id];
    if (!st) continue;

    if (st.shortCircuit || st.faultMode === 'short_circuit') {
      events.push({
        key: `short:${c.id}`,
        kind: 'short_circuit',
        compId: c.id,
        message: `Short-circuit fault on ${c.name} (${c.type})`,
      });
    }

    if (c.type === 'fuse' && st.blown) {
      events.push({
        key: `blown:${c.id}`,
        kind: 'protection_trip',
        compId: c.id,
        message: `Fuse ${c.name} blown due to overcurrent`,
      });
    }

    if (c.type === 'circuit_breaker' && st.tripped) {
      events.push({
        key: `tripped:${c.id}`,
        kind: 'protection_trip',
        compId: c.id,
        message: `Circuit breaker ${c.name} tripped on overcurrent`,
      });
    }

    if (c.type === 'led_indicator') {
      const currentMa = Math.abs(st.currentA ?? 0) * 1000;
      const maxMa = Math.max(2, Number(c.properties.max_current_ma ?? 20));
      if (currentMa > maxMa * 1.1) {
        events.push({
          key: `overcurrent:${c.id}`,
          kind: 'overcurrent',
          compId: c.id,
          message: `LED ${c.name} overcurrent (${currentMa.toFixed(1)} mA > ${maxMa} mA limit)`,
        });
      }
    }

    if (st.brownout || (MCU_TYPES.has(c.type) && st.mcuMemory?.phase === 'FAULT')) {
      events.push({
        key: `brownout:${c.id}`,
        kind: 'brownout_fault',
        compId: c.id,
        message: `Undervoltage brownout / fault on ${c.name}`,
      });
    }
  }

  for (const [connId, cs] of Object.entries(snapshot.connectionStates)) {
    if (cs.fault) {
      events.push({
        key: `conn_fault:${connId}`,
        kind: 'wiring_fault',
        connId,
        message: typeof cs.fault === 'string' ? cs.fault : `Wiring fault on connection ${connId}`,
      });
    }
  }

  return events;
}

/**
 * Procedural Web Audio synthesizer for MechaSim:
 * - Zero external audio files (100% synthesized, zero 404s)
 * - Domain-aware musical cues for component placement, hose/wire connection, actuation, and 3D collisions
 * - Live continuous working soundscape (pump hum, fluid flow/cylinder stroke, relief hiss, relay clicks)
 * - Dedicated polyphonic acoustic transducer bus for `buzzer` (piezo alarm) and `speaker_8ohm` (dynamic audio cone)
 * - Edge-triggered + periodic electrical system failure sound synthesis (short-circuit arc crackle, fuse/MCB trip pop, overcurrent sizzle, brownout alarm)
 * - Optional generative ambient working music modulated by active flowing connections & components
 * Never fails if Web Audio API is unavailable (e.g. headless tests) and respects mute toggles.
 */
class SoundFX {
  private ctx: AudioContext | null = null;
  private _enabled = true;
  private _musicEnabled = true;

  // Continuous working audio bus (created lazily on first active simulation frame)
  private masterGain: GainNode | null = null;
  private pumpOsc: OscillatorNode | null = null;
  private pumpFilter: BiquadFilterNode | null = null;
  private pumpGain: GainNode | null = null;
  private flowNoise: AudioBufferSourceNode | null = null;
  private flowFilter: BiquadFilterNode | null = null;
  private flowGain: GainNode | null = null;
  private reliefFilter: BiquadFilterNode | null = null;
  private reliefGain: GainNode | null = null;
  private workingRunning = false;

  // Dedicated polyphonic buzzer / speaker transducer nodes keyed by component ID
  private sounderNodes = new Map<string, SounderAudioNode>();

  // Generative working music sequencer state
  private musicTimer: number | null = null;
  private musicStep = 0;
  private activeEnergy = 0; // 0..1 derived from flowing connections & active components
  private prevComponentActive = new Map<string, boolean>();
  private activeFailureKeys = new Set<string>();
  private lastCollisionCueMs = 0;
  private lastFailureCueMs = 0;
  private lastFailureRepeatMs = 0;

  get enabled(): boolean {
    return this._enabled;
  }

  set enabled(val: boolean) {
    this._enabled = val;
    if (!val) {
      this.stopWorkingAudio();
    }
  }

  get musicEnabled(): boolean {
    return this._musicEnabled;
  }

  set musicEnabled(val: boolean) {
    this._musicEnabled = val;
    if (!val) {
      this.stopMusicLoop();
    } else if (this._enabled && this.workingRunning) {
      this.startMusicLoop();
    }
  }

  private ensureContext(): AudioContext | null {
    if (!this._enabled || typeof window === 'undefined') return null;
    try {
      if (!this.ctx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType = 'sine',
    gainVal = 0.06,
    endFreq?: number,
    delaySec = 0
  ) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    try {
      const t0 = ctx.currentTime + delaySec;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (endFreq !== undefined) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + duration);
      }
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(gainVal, t0 + Math.min(0.012, duration * 0.25));
      gain.gain.exponentialRampToValueAtTime(0.0008, t0 + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + duration + 0.01);
    } catch {
      // Ignore audio errors in restricted environments
    }
  }

  /** Synthesize a filtered white-noise burst for electrical arc sparks or thermal sizzle */
  private playNoiseBurst(
    durationSec: number,
    filterType: BiquadFilterType,
    centerFreqHz: number,
    gainVal = 0.055,
    delaySec = 0
  ) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    try {
      const t0 = ctx.currentTime + delaySec;
      const len = Math.max(128, Math.floor(ctx.sampleRate * durationSec));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        // Crackling arc envelope with random spike impulses
        const spike = Math.random() < 0.18 ? 1.8 : 0.7;
        data[i] = (Math.random() * 2 - 1) * spike;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const filter = ctx.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.setValueAtTime(centerFreqHz, t0);
      filter.Q.setValueAtTime(1.8, t0);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(gainVal, t0 + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0008, t0 + durationSec);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(t0);
      src.stop(t0 + durationSec + 0.01);
    } catch {
      // Ignore audio errors in restricted environments
    }
  }

  /** Warm harmonic pluck pitched by engineering domain when placing a component */
  place(domain?: DomainMode) {
    const root =
      domain === 'pneumatic'
        ? 329.63
        : domain === 'electrical'
          ? 392.0
          : domain === 'digital'
            ? 440.0
            : 261.63;
    this.playTone(root, 0.09, 'triangle', 0.065, root * 1.12, 0);
    this.playTone(root * 1.5, 0.08, 'sine', 0.04, undefined, 0.035);
  }

  /** Musical ascending lock-in chime when wiring a hose or electrical connection */
  wire(domain: 'fluid' | 'electrical' | 'digital' = 'fluid') {
    if (domain === 'electrical') {
      this.playTone(523.25, 0.06, 'triangle', 0.055, undefined, 0);
      this.playTone(659.25, 0.07, 'sine', 0.05, undefined, 0.045);
      this.playTone(783.99, 0.1, 'sine', 0.045, undefined, 0.09);
    } else if (domain === 'digital') {
      this.playTone(587.33, 0.05, 'sine', 0.05, undefined, 0);
      this.playTone(880.0, 0.09, 'sine', 0.045, undefined, 0.045);
    } else {
      // Hydraulic/pneumatic quick-coupler lock + harmonic confirm
      this.playTone(392.0, 0.055, 'triangle', 0.06, 440, 0);
      this.playTone(523.25, 0.075, 'sine', 0.055, undefined, 0.04);
      this.playTone(659.25, 0.11, 'sine', 0.045, undefined, 0.085);
    }
  }

  /** Crisp mechanical actuation clack + tonal confirmation for valves & switches */
  toggle() {
    this.playTone(310, 0.045, 'square', 0.032, 480, 0);
    this.playTone(587.33, 0.06, 'triangle', 0.038, undefined, 0.025);
  }

  delete() {
    this.playTone(310, 0.07, 'sawtooth', 0.038, 175, 0);
    this.playTone(220, 0.08, 'triangle', 0.03, 145, 0.04);
  }

  simStart() {
    this.playTone(392.0, 0.09, 'triangle', 0.05, undefined, 0);
    this.playTone(523.25, 0.11, 'sine', 0.05, undefined, 0.06);
    this.playTone(659.25, 0.14, 'sine', 0.045, undefined, 0.12);
  }

  simStop() {
    this.stopWorkingAudio();
    this.playTone(523.25, 0.08, 'sine', 0.045, undefined, 0);
    this.playTone(392.0, 0.11, 'triangle', 0.045, 329.63, 0.06);
  }

  error() {
    this.playTone(196, 0.12, 'sawtooth', 0.045, 146, 0);
    this.playTone(155, 0.14, 'sawtooth', 0.04, 130, 0.08);
  }

  /**
   * Synthesizes distinct industrial electrical system failure audio:
   * - `short_circuit`: high-voltage arc spark crackle + descending dual-sawtooth fault alarm
   * - `protection_trip`: fuse blow / breaker trip mechanical snap + dual descending trip alert
   * - `overcurrent`: component thermal sizzle + fast warning beeps
   * - `brownout_fault` / `wiring_fault`: voltage sag descending warble
   */
  electricalFailure(kind: ElectricalFailureKind = 'short_circuit') {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - this.lastFailureCueMs < 320) return;
    this.lastFailureCueMs = now;

    if (kind === 'short_circuit') {
      // Electrical arc crackle burst + unmistakable short-circuit fault klaxon
      this.playNoiseBurst(0.16, 'bandpass', 2400, 0.065, 0);
      this.playTone(480, 0.13, 'sawtooth', 0.058, 165, 0);
      this.playTone(340, 0.18, 'square', 0.048, 120, 0.11);
      this.playTone(260, 0.22, 'sawtooth', 0.05, 110, 0.24);
    } else if (kind === 'protection_trip') {
      // Crisp fuse-pop / MCB trip latch snap + descending protection chime
      this.playNoiseBurst(0.06, 'highpass', 1800, 0.05, 0);
      this.playTone(920, 0.045, 'square', 0.055, 220, 0);
      this.playTone(587.33, 0.11, 'triangle', 0.05, 440, 0.05);
      this.playTone(349.23, 0.16, 'sawtooth', 0.045, 220, 0.15);
    } else if (kind === 'overcurrent') {
      // Thermal overload sizzle + rapid double warning beep
      this.playNoiseBurst(0.11, 'highpass', 3200, 0.045, 0);
      this.playTone(1560, 0.07, 'square', 0.042, 1180, 0);
      this.playTone(1560, 0.09, 'square', 0.042, 980, 0.09);
    } else {
      // Brownout / cross-domain wiring fault low-voltage warble
      this.playTone(290, 0.12, 'sawtooth', 0.048, 185, 0);
      this.playTone(205, 0.16, 'triangle', 0.045, 138, 0.1);
    }
  }

  /** Interactive preview button for testing a buzzer's frequency & pattern in the Properties Panel */
  playBuzzerTest(freqHz = 2400, pattern: SounderPattern = 'steady') {
    const f = Math.max(100, Math.min(8000, freqHz));
    if (pattern === 'pulse') {
      this.playTone(f, 0.09, 'square', 0.045, undefined, 0);
      this.playTone(f, 0.09, 'square', 0.045, undefined, 0.14);
    } else if (pattern === 'chirp') {
      this.playTone(f, 0.055, 'square', 0.045, f * 1.18, 0);
      this.playTone(f * 1.15, 0.065, 'square', 0.045, f * 1.32, 0.08);
    } else if (pattern === 'siren') {
      this.playTone(f * 0.78, 0.16, 'square', 0.045, f * 1.25, 0);
      this.playTone(f * 1.25, 0.16, 'square', 0.045, f * 0.78, 0.16);
    } else {
      this.playTone(f, 0.22, 'square', 0.045, undefined, 0);
    }
  }

  /** Interactive preview button for testing an 8Ω dynamic speaker's frequency & waveform */
  playSpeakerTest(freqHz = 440, waveform: OscillatorType = 'triangle') {
    const f = Math.max(40, Math.min(8000, freqHz));
    this.playTone(f, 0.2, waveform, 0.055, undefined, 0);
    this.playTone(f * 1.25, 0.22, waveform, 0.048, undefined, 0.18);
  }

  /**
   * Evaluates electrical system failures on any simulation step or frame and triggers
   * edge-detected failure sound effects (plus a throttled reminder alarm for persistent shorts).
   */
  checkElectricalFailures(
    snapshot: SimulationSnapshot | null,
    components: CircuitComponent[]
  ): ElectricalFailureEvent[] {
    const events = detectElectricalFailureEvents(snapshot, components);
    if (!this._enabled || !snapshot) {
      this.activeFailureKeys.clear();
      return events;
    }

    const nextKeys = new Set<string>();
    let newPrimaryKind: ElectricalFailureKind | null = null;
    const priority: Record<ElectricalFailureKind, number> = {
      short_circuit: 5,
      protection_trip: 4,
      overcurrent: 3,
      brownout_fault: 2,
      wiring_fault: 1,
    };

    for (const ev of events) {
      nextKeys.add(ev.key);
      if (!this.activeFailureKeys.has(ev.key)) {
        if (!newPrimaryKind || priority[ev.kind] > priority[newPrimaryKind]) {
          newPrimaryKind = ev.kind;
        }
      }
    }

    this.activeFailureKeys = nextKeys;

    if (newPrimaryKind) {
      this.electricalFailure(newPrimaryKind);
      this.lastFailureRepeatMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    } else if (events.some((e) => e.kind === 'short_circuit')) {
      // Periodic reminder pulse while an unisolated short-circuit persists during active simulation
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (now - this.lastFailureRepeatMs > 2400) {
        this.lastFailureRepeatMs = now;
        this.electricalFailure('short_circuit');
      }
    }

    return events;
  }

  /** Subtle throttled alert pulse when 3D assembly collisions are newly detected */
  collisionWarning() {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - this.lastCollisionCueMs < 900) return;
    this.lastCollisionCueMs = now;
    this.playTone(293.66, 0.08, 'triangle', 0.045, undefined, 0);
    this.playTone(207.65, 0.13, 'triangle', 0.045, 196, 0.065);
  }

  private ensureWorkingBus(ctx: AudioContext) {
    if (this.masterGain) return;

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, ctx.currentTime);
    master.connect(ctx.destination);
    this.masterGain = master;

    // 1. Pump / compressor warm low-frequency hum
    const pumpOsc = ctx.createOscillator();
    pumpOsc.type = 'sawtooth';
    pumpOsc.frequency.setValueAtTime(64, ctx.currentTime);
    const pumpFilter = ctx.createBiquadFilter();
    pumpFilter.type = 'lowpass';
    pumpFilter.frequency.setValueAtTime(160, ctx.currentTime);
    const pumpGain = ctx.createGain();
    pumpGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    pumpOsc.connect(pumpFilter);
    pumpFilter.connect(pumpGain);
    pumpGain.connect(master);
    pumpOsc.start();
    this.pumpOsc = pumpOsc;
    this.pumpFilter = pumpFilter;
    this.pumpGain = pumpGain;

    // 2. Shared procedural white-noise buffer for fluid flow swoosh + relief bypass hiss
    const bufLen = ctx.sampleRate * 2;
    const noiseBuf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const ch = noiseBuf.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufLen; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.08 * white) / 1.08;
      ch[i] = lastOut * 2.4;
    }

    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    noiseSrc.loop = true;

    const flowFilter = ctx.createBiquadFilter();
    flowFilter.type = 'bandpass';
    flowFilter.frequency.setValueAtTime(420, ctx.currentTime);
    flowFilter.Q.setValueAtTime(1.4, ctx.currentTime);
    const flowGain = ctx.createGain();
    flowGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    noiseSrc.connect(flowFilter);
    flowFilter.connect(flowGain);
    flowGain.connect(master);

    const reliefFilter = ctx.createBiquadFilter();
    reliefFilter.type = 'highpass';
    reliefFilter.frequency.setValueAtTime(1850, ctx.currentTime);
    const reliefGain = ctx.createGain();
    reliefGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    noiseSrc.connect(reliefFilter);
    reliefFilter.connect(reliefGain);
    reliefGain.connect(master);

    noiseSrc.start();
    this.flowNoise = noiseSrc;
    this.flowFilter = flowFilter;
    this.flowGain = flowGain;
    this.reliefFilter = reliefFilter;
    this.reliefGain = reliefGain;
  }

  /** Synchronizes continuous Web Audio oscillator nodes for all active buzzers and speakers */
  private syncTransducerSounders(
    ctx: AudioContext,
    snapshot: SimulationSnapshot,
    components: CircuitComponent[]
  ) {
    if (!this.masterGain) return;
    const activeSounders = extractActiveSounders(snapshot, components, snapshot.time);
    const activeIds = new Set<string>();
    const now = ctx.currentTime;

    for (const s of activeSounders) {
      activeIds.add(s.id);
      let node = this.sounderNodes.get(s.id);
      if (!node) {
        try {
          const osc = ctx.createOscillator();
          osc.type = s.waveform;
          osc.frequency.setValueAtTime(s.freqHz, now);

          const filter = ctx.createBiquadFilter();
          if (s.type === 'buzzer') {
            // Resonant piezo cavity bandpass
            filter.type = 'bandpass';
            filter.frequency.setValueAtTime(Math.min(6000, Math.max(400, s.freqHz)), now);
            filter.Q.setValueAtTime(2.2, now);
          } else {
            // Dynamic 8-ohm speaker warm cone response
            filter.type = 'lowpass';
            filter.frequency.setValueAtTime(3400, now);
            filter.Q.setValueAtTime(0.9, now);
          }

          const gain = ctx.createGain();
          gain.gain.setValueAtTime(0.0001, now);

          osc.connect(filter);
          filter.connect(gain);
          gain.connect(this.masterGain);
          osc.start(now);

          node = { osc, filter, gain };
          this.sounderNodes.set(s.id, node);
        } catch {
          continue;
        }
      }

      try {
        if (node.osc.type !== s.waveform) {
          node.osc.type = s.waveform;
        }
        node.osc.frequency.setTargetAtTime(s.freqHz, now, 0.025);
        if (s.type === 'buzzer') {
          node.filter.frequency.setTargetAtTime(Math.min(6000, Math.max(400, s.freqHz)), now, 0.025);
        }
        node.gain.gain.setTargetAtTime(s.gain, now, 0.02);
      } catch {
        // Ignore audio scheduling errors
      }
    }

    // Tear down or mute sounders that are no longer energized
    for (const [id, node] of this.sounderNodes.entries()) {
      if (!activeIds.has(id)) {
        try {
          node.gain.gain.setTargetAtTime(0.0001, now, 0.02);
          node.osc.stop(now + 0.06);
          setTimeout(() => {
            try {
              node.osc.disconnect();
              node.filter.disconnect();
              node.gain.disconnect();
            } catch {
              // ignore
            }
          }, 80);
        } catch {
          // ignore
        }
        this.sounderNodes.delete(id);
      }
    }
  }

  private clearTransducerSounders() {
    for (const [, node] of this.sounderNodes.entries()) {
      try {
        node.osc.stop();
        node.osc.disconnect();
        node.filter.disconnect();
        node.gain.disconnect();
      } catch {
        // ignore
      }
    }
    this.sounderNodes.clear();
  }

  private startMusicLoop() {
    if (this.musicTimer !== null || typeof window === 'undefined') return;
    this.musicTimer = window.setInterval(() => {
      if (!this._enabled || !this._musicEnabled || !this.workingRunning) return;
      const ctx = this.ensureContext();
      if (!ctx) return;

      // Subtle, clean ambient arpeggio responding to live component/connection energy
      const energy = this.activeEnergy;
      const pattern = [0, 2, 4, 3, 5, 4, 2, 1];
      const idx = pattern[this.musicStep % pattern.length];
      const freq = WORKING_SCALE_HZ[idx];
      const vol = 0.014 + energy * 0.022;

      // Soft melodic chime synced to flowing hoses & energized circuits
      this.playTone(freq, 0.28, 'sine', vol, undefined, 0);
      if (this.musicStep % 4 === 0) {
        // Warm bass root note every bar
        this.playTone(freq * 0.5, 0.45, 'triangle', vol * 0.7, undefined, 0);
      }
      if (energy > 0.35 && this.musicStep % 2 === 1) {
        // Gentle harmonic fifth shimmer when circuit is actively flowing/actuating
        this.playTone(freq * 1.5, 0.16, 'sine', vol * 0.42, undefined, 0.04);
      }
      this.musicStep += 1;
    }, 380);
  }

  private stopMusicLoop() {
    if (this.musicTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  /**
   * Modulates continuous working machinery audio, speaker/buzzer transducers,
   * electrical system failure alarms, and generative working music from live telemetry.
   */
  updateWorkingAudio(
    snapshot: SimulationSnapshot | null,
    components: CircuitComponent[],
    simRunning: boolean
  ) {
    if (!this._enabled || !simRunning || !snapshot) {
      this.stopWorkingAudio();
      return;
    }

    // Check and synthesize electrical failure alarms (short-circuits, fuse/MCB trips, overcurrent, brownouts)
    this.checkElectricalFailures(snapshot, components);

    const ctx = this.ensureContext();
    if (!ctx) return;
    this.ensureWorkingBus(ctx);
    this.workingRunning = true;

    if (this._musicEnabled) {
      this.startMusicLoop();
    } else {
      this.stopMusicLoop();
    }

    let maxPumpFlow = 0;
    let maxPressure = 0;
    let totalCylinderVel = 0;
    let totalReliefFlow = 0;
    let activeComponentCount = 0;

    for (const c of components) {
      const st = snapshot.componentStates[c.id];
      if (!st) continue;

      if (PRESSURE_SOURCE_TYPES.has(c.type) && c.properties.running !== false) {
        maxPumpFlow = Math.max(maxPumpFlow, st.flowRate ?? 0);
        maxPressure = Math.max(maxPressure, st.pressureA ?? 0);
      }
      if (CYLINDER_TYPES.has(c.type)) {
        totalCylinderVel += Math.abs(st.velocity ?? 0);
      }
      if (c.type === 'relief_valve') {
        totalReliefFlow += st.reliefFlowLpm ?? 0;
      }

      const isActive = Boolean(
        st.energized ||
          st.open ||
          st.logicOut ||
          (DIRECTIONAL_VALVE_TYPES.has(c.type) && (st.valvePos ?? 0) !== 0)
      );
      if (isActive) activeComponentCount += 1;

      // Play subtle pitched relay/solenoid click on live state edge transitions
      const prev = this.prevComponentActive.get(c.id);
      if (prev !== undefined && prev !== isActive) {
        if (c.type === 'relay' || c.type === 'solenoid' || DIRECTIONAL_VALVE_TYPES.has(c.type)) {
          this.playTone(isActive ? 680 : 420, 0.035, 'triangle', 0.025, undefined, 0);
        }
      }
      this.prevComponentActive.set(c.id, isActive);
    }

    // Update live polyphonic buzzer & speaker transducers
    this.syncTransducerSounders(ctx, snapshot, components);

    let flowingConns = 0;
    let energizedConns = 0;
    for (const cs of Object.values(snapshot.connectionStates)) {
      if (cs.flowing) flowingConns += 1;
      if (cs.energized) energizedConns += 1;
    }

    const totalConns = Math.max(1, Object.keys(snapshot.connectionStates).length);
    this.activeEnergy = Math.min(
      1,
      (flowingConns * 1.4 + energizedConns * 0.5 + activeComponentCount * 0.35) / (totalConns + 2)
    );

    const now = ctx.currentTime;
    if (this.masterGain) {
      this.masterGain.gain.setTargetAtTime(0.85, now, 0.08);
    }
    if (this.pumpOsc && this.pumpGain && this.pumpFilter) {
      const pumpActive = maxPumpFlow > 0.2 || maxPressure > 1;
      const targetFreq = 56 + Math.min(54, maxPressure * 0.28 + maxPumpFlow * 0.45);
      const targetGain = pumpActive ? Math.min(0.032, 0.012 + (maxPressure / 200) * 0.02) : 0.0001;
      this.pumpOsc.frequency.setTargetAtTime(targetFreq, now, 0.08);
      this.pumpFilter.frequency.setTargetAtTime(140 + maxPressure * 1.2, now, 0.08);
      this.pumpGain.gain.setTargetAtTime(targetGain, now, 0.08);
    }
    if (this.flowFilter && this.flowGain) {
      const flowSignal = Math.min(1, flowingConns * 0.14 + totalCylinderVel * 1.6);
      this.flowFilter.frequency.setTargetAtTime(320 + flowSignal * 700, now, 0.07);
      this.flowGain.gain.setTargetAtTime(
        flowSignal > 0.02 ? 0.006 + flowSignal * 0.024 : 0.0001,
        now,
        0.07
      );
    }
    if (this.reliefGain && this.reliefFilter) {
      const reliefSignal = Math.min(1, totalReliefFlow / 40);
      this.reliefFilter.frequency.setTargetAtTime(1750 + reliefSignal * 900, now, 0.07);
      this.reliefGain.gain.setTargetAtTime(
        reliefSignal > 0.02 ? 0.005 + reliefSignal * 0.022 : 0.0001,
        now,
        0.07
      );
    }
  }

  stopWorkingAudio() {
    this.workingRunning = false;
    this.activeEnergy = 0;
    this.stopMusicLoop();
    this.clearTransducerSounders();
    this.prevComponentActive.clear();
    this.activeFailureKeys.clear();
    if (this.ctx && this.masterGain) {
      try {
        this.masterGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.05);
      } catch {
        // Ignore teardown errors
      }
    }
  }
}

export const soundFX = new SoundFX();
