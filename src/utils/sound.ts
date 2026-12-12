import { CircuitComponent, DomainMode, SimulationSnapshot } from '../types/circuit';
import {
  CYLINDER_TYPES,
  DIRECTIONAL_VALVE_TYPES,
  MCU_TYPES,
  PRESSURE_SOURCE_TYPES,
} from '../symbols/catalog';
import {
  mediaInterface,
  MediaTriggerBusEvent,
  simulationEventBus,
  SimulationEventBus,
} from '../engine/mediaInterface';
import { audioStreamBus } from '../engine/audioStreamBus';

// Pentatonic C-major / A-minor industrial ambient scale (Hz)
const WORKING_SCALE_HZ = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25];

export type SounderPattern = 'steady' | 'pulse' | 'chirp' | 'siren';

export interface ActiveSounderDescriptor {
  id: string;
  type: 'buzzer' | 'speaker_8ohm' | 'speaker_output';
  freqHz: number;
  waveform: OscillatorType;
  pattern: SounderPattern;
  gain: number;
  audioMode?: 'tone' | 'mp3' | 'mic';
  audioSourceCompId?: string;
  audioTrackName?: string;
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

export interface ComponentAudioTrackMeta {
  compId: string;
  trackName: string;
  durationSec: number;
  buffer: AudioBuffer | null;
}

interface SounderAudioNode {
  osc: OscillatorNode;
  oscGain: GainNode;
  filter: BiquadFilterNode;
  gain: GainNode;
  bufferSource?: AudioBufferSourceNode | null;
  bufferCompId?: string;
  micConnected?: boolean;
  pcmFrameSeq?: number;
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
    if (c.type !== 'buzzer' && c.type !== 'speaker_8ohm' && c.type !== 'speaker_output') continue;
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
    const volScale = Math.max(0, Math.min(1.5, Number(c.properties.volume_pct ?? 100) / 100));
    const audioMode: 'tone' | 'mp3' | 'mic' =
      st.audioMode === 'mp3' || st.audioMode === 'mic'
        ? st.audioMode
        : Boolean(c.properties.mic_passthrough)
          ? 'mic'
          : Boolean(c.properties.audio_track_name) && c.properties.audio_playing !== false
            ? 'mp3'
            : 'tone';
    const maxGain =
      audioMode === 'mp3' || audioMode === 'mic'
        ? 0.28
        : isBuzzer
          ? 0.042
          : 0.052;
    const gain =
      gate > 0 && volScale > 0
        ? Number((maxGain * normLevel * volScale * gate).toFixed(4))
        : 0.0001;

    active.push({
      id: c.id,
      type: c.type,
      freqHz: Number(effectiveHz.toFixed(1)),
      waveform,
      pattern,
      gain,
      audioMode,
      audioSourceCompId: st.audioSourceCompId ?? (audioMode !== 'tone' ? c.id : undefined),
      audioTrackName:
        st.audioTrackName ??
        (c.properties.audio_track_name ? String(c.properties.audio_track_name) : undefined),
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
 * Procedural Web Audio synthesizer for RoboSim:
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
  // Disabled by default so ambient chimes never play over microphone capture or speaker circuits
  private _musicEnabled = false;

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

  // Uploaded MP3 / WAV audio buffers keyed by component ID (Arduino / MCU / Speaker)
  private componentAudioTracks = new Map<string, ComponentAudioTrackMeta>();
  private previewBufferSource: AudioBufferSourceNode | null = null;
  private eventBusBufferSources = new Map<string, { source: AudioBufferSourceNode; gain: GainNode }>();
  private lastMediaTriggerEvent: MediaTriggerBusEvent | null = null;
  private busUnsubscribers: Array<() => void> = [];

  constructor() {
    this.bindMediaEventBus(simulationEventBus);
  }

  /**
   * Connects the Web Audio API synthesizer and buffer engine to a `SimulationEventBus`
   * so `media:trigger`, `media:unload`, and `sim:lifecycle` events immediately control
   * Web Audio `AudioBufferSourceNode` playback.
   */
  bindMediaEventBus(bus: SimulationEventBus): void {
    for (const unsub of this.busUnsubscribers) {
      unsub();
    }
    this.busUnsubscribers = [
      bus.on('media:trigger', (evt) => {
        this.handleMediaTriggerEvent(evt);
      }),
      bus.on('media:unload', (evt) => {
        this.stopEventBusBuffer(evt.compId);
      }),
      bus.on('sim:lifecycle', (evt) => {
        if (evt.state === 'paused' || evt.state === 'reset') {
          this.stopAllEventBusBuffers();
        }
      }),
    ];
  }

  getLastMediaTriggerEvent(): MediaTriggerBusEvent | null {
    return this.lastMediaTriggerEvent;
  }

  private handleMediaTriggerEvent(evt: MediaTriggerBusEvent): void {
    this.lastMediaTriggerEvent = evt;
    if (evt.action === 'stop' || evt.action === 'pause') {
      this.stopEventBusBuffer(evt.compId);
      this.stopEventBusBuffer(evt.targetCompId);
      // Also silence any active transducer buffer source matching this component
      for (const [id, node] of this.sounderNodes.entries()) {
        if (id === evt.targetCompId || node.bufferCompId === evt.compId) {
          if (node.bufferSource) {
            try {
              node.bufferSource.stop();
              node.bufferSource.disconnect();
            } catch {
              // ignore
            }
            node.bufferSource = null;
            node.bufferCompId = undefined;
          }
        }
      }
      return;
    }

    // For 'play' or 'resume': check for rule-specific or component-level AudioBuffer first
    const ruleKey = evt.ruleId ? `${evt.compId}::${evt.ruleId}` : null;
    const meta =
      (ruleKey ? this.componentAudioTracks.get(ruleKey) : undefined) ??
      this.componentAudioTracks.get(evt.compId) ??
      this.componentAudioTracks.get(evt.targetCompId);

    if (
      this.sounderNodes.has(evt.targetCompId) &&
      evt.reason !== 'register_match' &&
      evt.reason !== 'sim_event' &&
      evt.reason !== 'manual'
    ) {
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx) return;
    if (meta?.buffer) {
      this.stopEventBusBuffer(ruleKey ?? evt.compId);
      try {
        const src = ctx.createBufferSource();
        src.buffer = meta.buffer;
        src.loop = evt.loop;
        const g = ctx.createGain();
        g.gain.setValueAtTime(Math.max(0.02, Math.min(0.45, evt.gain * 0.32)), ctx.currentTime);
        src.connect(g);
        g.connect(ctx.destination);
        src.start();
        this.eventBusBufferSources.set(ruleKey ?? evt.compId, { source: src, gain: g });
      } catch {
        // ignore Web Audio state error
      }
    } else if (
      evt.reason === 'manual' ||
      evt.reason === 'rising_edge' ||
      evt.reason === 'serial_cmd' ||
      evt.reason === 'register_match' ||
      evt.reason === 'sim_event'
    ) {
      this.playMusicalTrackCue(evt.trackName, evt.gain);
    }
  }

  /** Synthesizes a multi-note musical motif via Web Audio API based on the track name when no binary MP3 file buffer is present */
  playMusicalTrackCue(trackName: string, volume = 0.85): void {
    const lower = trackName.toLowerCase();
    const baseGain = Math.max(0.02, Math.min(0.09, volume * 0.075));
    if (lower.includes('fanfare') || lower.includes('victory')) {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((f, i) => this.playTone(f, 0.14, 'square', baseGain, undefined, i * 0.11));
    } else if (lower.includes('bass') || lower.includes('groove') || lower.includes('drum')) {
      const notes = [110.0, 146.83, 164.81, 130.81];
      notes.forEach((f, i) => this.playTone(f, 0.16, 'sawtooth', baseGain * 1.1, f * 0.5, i * 0.12));
    } else if (lower.includes('alarm') || lower.includes('siren')) {
      this.playTone(880, 0.14, 'sawtooth', baseGain, 1320, 0);
      this.playTone(1320, 0.14, 'sawtooth', baseGain, 880, 0.15);
    } else {
      // Cyberpunk / Chiptune Synth Arpeggio (A minor -> C major)
      const notes = [440.0, 523.25, 659.25, 880.0, 783.99, 659.25];
      notes.forEach((f, i) => this.playTone(f, 0.12, 'triangle', baseGain, undefined, i * 0.09));
    }
  }

  private stopEventBusBuffer(compId: string): void {
    const entry = this.eventBusBufferSources.get(compId);
    if (!entry) return;
    try {
      entry.source.stop();
      entry.source.disconnect();
      entry.gain.disconnect();
    } catch {
      // ignore
    }
    this.eventBusBufferSources.delete(compId);
  }

  private stopAllEventBusBuffers(): void {
    for (const compId of Array.from(this.eventBusBufferSources.keys())) {
      this.stopEventBusBuffer(compId);
    }
  }

  // Live Microphone Web Audio capture state (microphone_input / sound_mic_sensor / MCU / Speaker passthrough)
  private micStream: MediaStream | null = null;
  private micSourceNode: MediaStreamAudioSourceNode | null = null;
  private micAnalyser: AnalyserNode | null = null;
  private micMonitorTimer: number | null = null;
  private micActiveComponents = new Set<string>();
  private micCallbacks = new Map<string, (db: number) => void>();
  private micCaptureConfigs = new Map<
    string,
    { sampleRateHz?: number; biasV?: number; gainDb?: number; busChannel?: string }
  >();
  private liveMicLevelDb = 45;
  private micSyntheticFallback = false;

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

  /**
   * Decodes an uploaded MP3 / WAV / OGG File into a Web Audio AudioBuffer and attaches it to
   * an Arduino/MCU or Speaker component ID so it plays through any wired speaker when energized.
   */
  async loadComponentAudioFile(
    compId: string,
    file: File
  ): Promise<{ trackName: string; durationSec: number }> {
    const trackName = file.name || 'uploaded_audio.mp3';
    const ctx = this.ensureContext();
    let decoded: AudioBuffer | null = null;
    let durationSec = 0;
    let sampleRateHz = 44100;
    let channels = 2;
    if (ctx && typeof file.arrayBuffer === 'function') {
      try {
        const ab = await file.arrayBuffer();
        decoded = await ctx.decodeAudioData(ab.slice(0));
        durationSec = Number(decoded.duration.toFixed(1));
        sampleRateHz = decoded.sampleRate || 44100;
        channels = decoded.numberOfChannels || 2;
      } catch {
        decoded = null;
      }
    }
    this.componentAudioTracks.set(compId, {
      compId,
      trackName,
      durationSec,
      buffer: decoded,
    });
    mediaInterface.registerAudioTrack({
      compId,
      trackName,
      durationSec,
      mimeType: file.type || 'audio/mpeg',
      sampleRateHz,
      channels,
    });
    // Force any running sounder node using this component's buffer to refresh
    for (const [, node] of this.sounderNodes.entries()) {
      if (node.bufferCompId === compId && node.bufferSource) {
        try {
          node.bufferSource.stop();
          node.bufferSource.disconnect();
        } catch {
          // ignore
        }
        node.bufferSource = null;
        node.bufferCompId = undefined;
      }
    }
    return { trackName, durationSec };
  }

  /** Directly registers a pre-decoded or synthesized AudioBuffer for a component (useful for demos & unit tests) */
  setComponentAudioBuffer(
    compId: string,
    trackName: string,
    buffer: AudioBuffer | null,
    durationSec = buffer?.duration ?? 4.0
  ) {
    this.componentAudioTracks.set(compId, {
      compId,
      trackName,
      durationSec,
      buffer,
    });
    mediaInterface.registerAudioTrack({
      compId,
      trackName,
      durationSec,
      sampleRateHz: buffer?.sampleRate ?? 44100,
      channels: buffer?.numberOfChannels ?? 2,
    });
  }

  clearComponentAudioFile(compId: string) {
    this.componentAudioTracks.delete(compId);
    this.stopEventBusBuffer(compId);
    mediaInterface.unregisterAudioTrack(compId);
    for (const [, node] of this.sounderNodes.entries()) {
      if (node.bufferCompId === compId && node.bufferSource) {
        try {
          node.bufferSource.stop();
          node.bufferSource.disconnect();
        } catch {
          // ignore
        }
        node.bufferSource = null;
        node.bufferCompId = undefined;
      }
    }
  }

  getComponentAudioMeta(compId: string): ComponentAudioTrackMeta | null {
    return this.componentAudioTracks.get(compId) ?? null;
  }

  /** Plays a short 3-second preview of an uploaded MP3 track (or Arduino PCM melody fallback) */
  playComponentAudioPreview(compId: string) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (this.previewBufferSource) {
      try {
        this.previewBufferSource.stop();
        this.previewBufferSource.disconnect();
      } catch {
        // ignore
      }
      this.previewBufferSource = null;
    }
    const meta = this.componentAudioTracks.get(compId);
    if (meta?.buffer) {
      try {
        const src = ctx.createBufferSource();
        src.buffer = meta.buffer;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.24, ctx.currentTime);
        src.connect(g);
        g.connect(ctx.destination);
        src.start();
        src.stop(ctx.currentTime + Math.min(4.0, meta.buffer.duration));
        this.previewBufferSource = src;
        return;
      } catch {
        // fallback below
      }
    }
    // Synthesized Arduino PCM / Chiptune preview melody when no raw MP3 buffer is decoded
    const notes = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5];
    notes.forEach((n, idx) => {
      this.playTone(n, 0.13, 'triangle', 0.065, undefined, idx * 0.14);
    });
  }

  /**
   * Requests real browser microphone permission (`navigator.mediaDevices.getUserMedia`),
   * opens the hardware audio stream, and pushes live PCM frames onto `audioStreamBus`
   * for `MicrophoneInput`, `sound_mic_sensor`, MCU C++ firmware, and `SpeakerOutput`/`speaker_8ohm`.
   *
   * Never pretends hardware mic is active if browser permission is denied or unavailable.
   */
  async startLiveMicrophone(
    compId: string,
    onLevelDb?: (db: number) => void,
    options?: {
      sampleRateHz?: number;
      biasV?: number;
      gainDb?: number;
      busChannel?: string;
      allowSyntheticFallback?: boolean;
    }
  ): Promise<{
    active: boolean;
    mode: 'hardware_mic' | 'synth_mic' | 'denied' | 'unavailable';
    error?: string;
  }> {
    if (onLevelDb) {
      this.micCallbacks.set(compId, onLevelDb);
    }
    this.micCaptureConfigs.set(compId, {
      sampleRateHz: options?.sampleRateHz,
      biasV: options?.biasV,
      gainDb: options?.gainDb,
      busChannel: options?.busChannel,
    });

    // Stop any ambient music loop immediately when starting live microphone capture
    this.stopMusicLoop();

    const hasBrowserMedia =
      typeof window !== 'undefined' &&
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices) &&
      typeof navigator.mediaDevices.getUserMedia === 'function';

    if (!hasBrowserMedia) {
      const msg =
        'Microphone API (navigator.mediaDevices.getUserMedia) is unavailable in this environment.';
      audioStreamBus.setMicPermissionStatus('unavailable', msg);
      if (options?.allowSyntheticFallback) {
        this.micActiveComponents.add(compId);
        this.micSyntheticFallback = true;
        return { active: true, mode: 'synth_mic', error: msg };
      }
      this.micActiveComponents.delete(compId);
      audioStreamBus.stopMicStream(compId);
      this.micSyntheticFallback = false;
      return { active: false, mode: 'unavailable', error: msg };
    }

    const hasLiveTrack = Boolean(
      this.micStream &&
        this.micStream.getAudioTracks().some((t) => t.readyState === 'live')
    );

    if (!hasLiveTrack) {
      audioStreamBus.setMicPermissionStatus('requesting', null);
      try {
        // Call getUserMedia immediately inside user click gesture so browser prompts reliably
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        this.micStream = stream;
        const ctx = this.ensureContext();
        if (ctx) {
          if (this.micSourceNode) {
            try {
              this.micSourceNode.disconnect();
            } catch {
              // ignore
            }
          }
          this.micSourceNode = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          this.micSourceNode.connect(analyser);
          this.micAnalyser = analyser;
        }
        this.micSyntheticFallback = false;
        audioStreamBus.setMicPermissionStatus('granted', null);
      } catch (err) {
        const rawMsg =
          err instanceof Error && err.message
            ? err.message
            : 'Microphone permission was denied or blocked by browser settings.';
        audioStreamBus.setMicPermissionStatus('denied', rawMsg);
        this.micCallbacks.delete(compId);
        this.micCaptureConfigs.delete(compId);
        this.micActiveComponents.delete(compId);
        audioStreamBus.stopMicStream(compId);
        if (options?.allowSyntheticFallback) {
          this.micActiveComponents.add(compId);
          this.micSyntheticFallback = true;
          return { active: true, mode: 'synth_mic', error: rawMsg };
        }
        this.micSyntheticFallback = false;
        return { active: false, mode: 'denied', error: rawMsg };
      }
    } else {
      audioStreamBus.setMicPermissionStatus('granted', null);
      const ctx = this.ensureContext();
      if (ctx && this.micStream && !this.micSourceNode) {
        this.micSourceNode = ctx.createMediaStreamSource(this.micStream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        this.micSourceNode.connect(analyser);
        this.micAnalyser = analyser;
      }
      this.micSyntheticFallback = false;
    }

    this.micActiveComponents.add(compId);

    // Seed an active stream frame immediately so the solver sees hardwareActive = true
    audioStreamBus.pushMicFrame(compId, new Float32Array(128), {
      sampleRateHz: options?.sampleRateHz ?? this.ctx?.sampleRate ?? 16000,
      biasV: options?.biasV ?? 2.5,
      gainDb: options?.gainDb ?? 0,
      busChannel: options?.busChannel ?? 'MIC_IN_0',
      hardwareActive: true,
    });

    if (this.micMonitorTimer === null && typeof window !== 'undefined') {
      const floatBuf = new Float32Array(256);
      const byteBuf = new Uint8Array(256);
      this.micMonitorTimer = window.setInterval(() => {
        if (this.micActiveComponents.size === 0) return;
        if (this.micAnalyser && !this.micSyntheticFallback) {
          if (typeof this.micAnalyser.getFloatTimeDomainData === 'function') {
            this.micAnalyser.getFloatTimeDomainData(floatBuf);
          } else {
            this.micAnalyser.getByteTimeDomainData(byteBuf);
            for (let i = 0; i < byteBuf.length; i++) {
              floatBuf[i] = (byteBuf[i] - 128) / 128;
            }
          }

          let lastDb = 42;
          for (const activeId of this.micActiveComponents) {
            const cfg = this.micCaptureConfigs.get(activeId);
            const streamState = audioStreamBus.pushMicFrame(activeId, floatBuf, {
              sampleRateHz: cfg?.sampleRateHz ?? this.ctx?.sampleRate ?? 16000,
              biasV: cfg?.biasV ?? 2.5,
              gainDb: cfg?.gainDb ?? 0,
              busChannel: cfg?.busChannel ?? 'MIC_IN_0',
              hardwareActive: true,
            });
            lastDb = streamState.levelDb;
            this.micCallbacks.get(activeId)?.(streamState.levelDb);
          }
          this.liveMicLevelDb = lastDb;
        }
      }, 33);
    }

    return {
      active: true,
      mode: 'hardware_mic',
    };
  }

  stopLiveMicrophone(compId?: string) {
    if (compId) {
      this.micActiveComponents.delete(compId);
      this.micCallbacks.delete(compId);
      this.micCaptureConfigs.delete(compId);
      audioStreamBus.stopMicStream(compId);
    } else {
      for (const id of Array.from(this.micActiveComponents)) {
        audioStreamBus.stopMicStream(id);
      }
      this.micActiveComponents.clear();
      this.micCallbacks.clear();
      this.micCaptureConfigs.clear();
    }
    if (this.micActiveComponents.size > 0) return;

    if (this.micMonitorTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.micMonitorTimer);
      this.micMonitorTimer = null;
    }
    for (const [, node] of this.sounderNodes.entries()) {
      if (node.micConnected && this.micSourceNode) {
        try {
          this.micSourceNode.disconnect(node.filter);
        } catch {
          // ignore
        }
        node.micConnected = false;
      }
    }
    if (this.micSourceNode) {
      try {
        this.micSourceNode.disconnect();
      } catch {
        // ignore
      }
      this.micSourceNode = null;
    }
    if (this.micStream) {
      for (const track of this.micStream.getTracks()) {
        track.stop();
      }
      this.micStream = null;
    }
    this.micAnalyser = null;
    this.micSyntheticFallback = false;
    this.liveMicLevelDb = 45;
  }

  isLiveMicrophoneActive(compId?: string): boolean {
    if (compId) return this.micActiveComponents.has(compId);
    return this.micActiveComponents.size > 0;
  }

  getLiveMicrophoneLevelDb(): number {
    return this.liveMicLevelDb;
  }

  /** Synchronizes continuous Web Audio oscillator, MP3 buffer, and live microphone nodes for all active buzzers and speakers */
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

          const oscGain = ctx.createGain();
          oscGain.gain.setValueAtTime(1.0, now);

          const filter = ctx.createBiquadFilter();
          if (s.type === 'buzzer') {
            filter.type = 'bandpass';
            filter.frequency.setValueAtTime(Math.min(6000, Math.max(400, s.freqHz)), now);
            filter.Q.setValueAtTime(2.2, now);
          } else {
            filter.type = 'lowpass';
            filter.frequency.setValueAtTime(3800, now);
            filter.Q.setValueAtTime(0.85, now);
          }

          const gain = ctx.createGain();
          gain.gain.setValueAtTime(0.0001, now);

          osc.connect(oscGain);
          oscGain.connect(filter);
          filter.connect(gain);
          gain.connect(this.masterGain);
          osc.start(now);

          node = { osc, oscGain, filter, gain, bufferSource: null, micConnected: false };
          this.sounderNodes.set(s.id, node);
        } catch {
          continue;
        }
      }

      try {
        const srcCompId = s.audioSourceCompId ?? s.id;
        const trackMeta =
          this.componentAudioTracks.get(srcCompId) ?? this.componentAudioTracks.get(s.id);

        if (s.audioMode === 'mp3' && trackMeta?.buffer) {
          // Route decoded MP3 AudioBuffer through the speaker cone filter & voltage-controlled gain
          if (!node.bufferSource || node.bufferCompId !== trackMeta.compId) {
            if (node.bufferSource) {
              try {
                node.bufferSource.stop();
                node.bufferSource.disconnect();
              } catch {
                // ignore
              }
            }
            const bufSrc = ctx.createBufferSource();
            bufSrc.buffer = trackMeta.buffer;
            bufSrc.loop = true;
            bufSrc.connect(node.filter);
            bufSrc.start(now);
            node.bufferSource = bufSrc;
            node.bufferCompId = trackMeta.compId;
          }
          // Mute raw carrier oscillator while real MP3 buffer streams
          node.oscGain.gain.setTargetAtTime(0.0001, now, 0.015);
          node.gain.gain.setTargetAtTime(Math.min(0.45, s.gain * 1.4), now, 0.02);
        } else if (s.audioMode === 'mic' && this.micSourceNode && !this.micSyntheticFallback) {
          // Route live hardware Microphone stream directly into the speaker cone filter!
          if (node.bufferSource) {
            try {
              node.bufferSource.stop();
              node.bufferSource.disconnect();
            } catch {
              // ignore
            }
            node.bufferSource = null;
            node.bufferCompId = undefined;
          }
          if (!node.micConnected) {
            this.micSourceNode.connect(node.filter);
            node.micConnected = true;
          }
          node.oscGain.gain.setTargetAtTime(0.0001, now, 0.015);
          node.gain.gain.setTargetAtTime(Math.min(0.55, s.gain * 1.6), now, 0.02);
        } else {
          // Tear down MP3 buffer or hardware mic tap if switched back to tone or bus PCM
          if (node.bufferSource) {
            try {
              node.bufferSource.stop();
              node.bufferSource.disconnect();
            } catch {
              // ignore
            }
            node.bufferSource = null;
            node.bufferCompId = undefined;
          }
          if (node.micConnected && this.micSourceNode) {
            try {
              this.micSourceNode.disconnect(node.filter);
            } catch {
              // ignore
            }
            node.micConnected = false;
          }

          const spkBusStream = audioStreamBus.getSpeakerStream(s.id);
          if (s.audioMode === 'mic') {
            // Never play a fake 190Hz carrier hum when hardware mic is off!
            // Only play if C++ simulation bus itself pushed real PCM audio samples (> 0.002 RMS).
            if (
              spkBusStream &&
              spkBusStream.active &&
              spkBusStream.rms > 0.002 &&
              spkBusStream.sampleRing.length >= 8 &&
              spkBusStream.frameSeq !== node.pcmFrameSeq
            ) {
              node.pcmFrameSeq = spkBusStream.frameSeq;
              const ringLen = spkBusStream.sampleRing.length;
              const pcmAudioBuf = ctx.createBuffer(
                1,
                ringLen,
                Math.max(8000, Math.min(48000, spkBusStream.sampleRateHz || ctx.sampleRate))
              );
              const chData = pcmAudioBuf.getChannelData(0);
              for (let i = 0; i < ringLen; i++) {
                chData[i] = spkBusStream.sampleRing[i];
              }
              const pcmSrc = ctx.createBufferSource();
              pcmSrc.buffer = pcmAudioBuf;
              pcmSrc.connect(node.filter);
              pcmSrc.start(now);
              node.bufferSource = pcmSrc;
              node.oscGain.gain.setTargetAtTime(0.0001, now, 0.015);
              node.gain.gain.setTargetAtTime(Math.min(0.45, s.gain * 1.4), now, 0.02);
            } else {
              node.oscGain.gain.setTargetAtTime(0.0001, now, 0.015);
              node.gain.gain.setTargetAtTime(0.0001, now, 0.02);
            }
          } else {
            node.oscGain.gain.setTargetAtTime(1.0, now, 0.015);
            let targetFreq = s.freqHz;
            if (s.audioMode === 'mp3') {
              // Melodic Arduino PCM synth fallback when an MP3 track name is set without a raw binary buffer
              const melody = [523.25, 659.25, 783.99, 1046.5, 880.0, 783.99, 659.25, 587.33];
              const step = Math.floor((snapshot.time * 4.5) % melody.length);
              targetFreq = melody[step] ?? s.freqHz;
            }

            if (node.osc.type !== s.waveform) {
              node.osc.type = s.waveform;
            }
            node.osc.frequency.setTargetAtTime(targetFreq, now, 0.025);
            if (s.type === 'buzzer') {
              node.filter.frequency.setTargetAtTime(
                Math.min(6000, Math.max(400, targetFreq)),
                now,
                0.025
              );
            }
            node.gain.gain.setTargetAtTime(s.gain, now, 0.02);
          }
        }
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
          if (node.bufferSource) {
            node.bufferSource.stop(now + 0.05);
          }
          if (node.micConnected && this.micSourceNode) {
            this.micSourceNode.disconnect(node.filter);
          }
          setTimeout(() => {
            try {
              node.osc.disconnect();
              node.oscGain.disconnect();
              if (node.bufferSource) node.bufferSource.disconnect();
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
        node.oscGain.disconnect();
        if (node.bufferSource) {
          node.bufferSource.stop();
          node.bufferSource.disconnect();
        }
        if (node.micConnected && this.micSourceNode) {
          this.micSourceNode.disconnect(node.filter);
        }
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

    const hasActiveAudioCircuit =
      this.micActiveComponents.size > 0 ||
      components.some(
        (c) =>
          (c.type === 'microphone_input' ||
            c.type === 'sound_mic_sensor' ||
            c.type === 'speaker_output' ||
            c.type === 'speaker_8ohm' ||
            c.type === 'buzzer') &&
          Boolean(snapshot.componentStates[c.id]?.energized)
      );

    if (this._musicEnabled && !hasActiveAudioCircuit) {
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

    // Evaluate MediaInterface pin/serial/energization triggers on the SimulationEventBus
    mediaInterface.evaluateSimulationStep(snapshot, components);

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
    this.stopAllEventBusBuffers();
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
