import { CircuitComponent, DomainMode, SimulationSnapshot } from '../types/circuit';
import {
  CYLINDER_TYPES,
  DIRECTIONAL_VALVE_TYPES,
  PRESSURE_SOURCE_TYPES,
} from '../symbols/catalog';

// Pentatonic C-major / A-minor industrial ambient scale (Hz)
const WORKING_SCALE_HZ = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25];

/**
 * Procedural Web Audio synthesizer for FluidSim Studio:
 * - Zero external audio files (100% synthesized, zero 404s)
 * - Domain-aware musical cues for component placement, hose/wire connection, actuation, and 3D collisions
 * - Live continuous working soundscape (pump hum, fluid flow/cylinder stroke, relief hiss, relay clicks)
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

  // Generative working music sequencer state
  private musicTimer: number | null = null;
  private musicStep = 0;
  private activeEnergy = 0; // 0..1 derived from flowing connections & active components
  private prevComponentActive = new Map<string, boolean>();
  private lastCollisionCueMs = 0;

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
   * Modulates continuous working machinery audio and generative working music
   * directly from live simulation snapshot telemetry.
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
    this.prevComponentActive.clear();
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
