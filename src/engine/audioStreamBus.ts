import { simulationEventBus } from './mediaInterface';

export type MicPermissionStatus =
  | 'idle'
  | 'requesting'
  | 'granted'
  | 'denied'
  | 'unavailable';

export interface MicAudioStreamState {
  compId: string;
  busChannel: string;
  active: boolean;
  hardwareActive: boolean;
  sampleRateHz: number;
  rms: number;
  peak: number;
  levelDb: number;
  /** Instantaneous normalized PCM sample (-1..+1) */
  latestSample: number;
  /** Equivalent biased analog voltage (0..5V, centered at biasV) for MCU ADC / op-amp input */
  adcVoltageV: number;
  frameSeq: number;
  samples: Float32Array;
  updatedAtMs: number;
}

export interface SpeakerAudioStreamState {
  compId: string;
  busChannel: string;
  active: boolean;
  sampleRateHz: number;
  rms: number;
  peak: number;
  gain: number;
  sourceCompId?: string;
  passthroughMicCompId?: string;
  frameSeq: number;
  samples: Float32Array;
  /** Ring buffer of individual scalar samples pushed by C++ firmware audioWrite/dacWrite */
  sampleRing: number[];
  updatedAtMs: number;
}

export interface McuAudioBusRoute {
  mcuId: string;
  inPin: string;
  outPin: string;
  gain: number;
  active: boolean;
  sourceMicId?: string;
  targetSpeakerId?: string;
  updatedAtMs: number;
}

const DEFAULT_FRAME_LEN = 128;
const MAX_RING_SAMPLES = 512;

/**
 * Pure TypeScript C++ Simulation Audio Stream Bus.
 *
 * Bridges live PCM audio frames between:
 *  - `MicrophoneInput` (Web Audio hardware microphone capture -> C++ simulation bus -> MCU `audioRead()` / `analogRead()`)
 *  - `SpeakerOutput` (MCU `audioWrite()` / `dacWrite()` / `audioPassthrough()` -> C++ simulation bus -> Web Audio speaker playback)
 *
 * Zero React or DOM imports — strictly deterministic and testable in headless Vitest runs.
 */
export class AudioStreamBus {
  private micStreams = new Map<string, MicAudioStreamState>();
  private speakerStreams = new Map<string, SpeakerAudioStreamState>();
  private mcuRoutes = new Map<string, McuAudioBusRoute>();
  private micPermissionStatus: MicPermissionStatus = 'idle';
  private micPermissionError: string | null = null;
  private permissionListeners = new Set<
    (status: MicPermissionStatus, error: string | null) => void
  >();

  getMicPermissionStatus(): { status: MicPermissionStatus; error: string | null } {
    return { status: this.micPermissionStatus, error: this.micPermissionError };
  }

  setMicPermissionStatus(status: MicPermissionStatus, error: string | null = null): void {
    this.micPermissionStatus = status;
    this.micPermissionError = error;
    for (const fn of this.permissionListeners) {
      fn(status, error);
    }
  }

  onPermissionChange(
    listener: (status: MicPermissionStatus, error: string | null) => void
  ): () => void {
    this.permissionListeners.add(listener);
    return () => {
      this.permissionListeners.delete(listener);
    };
  }

  /**
   * Pushes a live PCM audio buffer frame captured from the user's PC microphone
   * (or deterministic test harness) into a `MicrophoneInput` / `sound_mic_sensor` bus channel.
   */
  pushMicFrame(
    compId: string,
    samples: Float32Array | number[],
    options?: {
      sampleRateHz?: number;
      biasV?: number;
      vRefV?: number;
      gainDb?: number;
      busChannel?: string;
      hardwareActive?: boolean;
      simTimeSec?: number;
    }
  ): MicAudioStreamState {
    const sampleRateHz = Math.max(4000, Math.min(96000, options?.sampleRateHz ?? 16000));
    const biasV = options?.biasV ?? 2.5;
    const vRefV = options?.vRefV ?? 5.0;
    const gainLinear = Math.pow(10, (options?.gainDb ?? 0) / 20);
    const frame =
      samples instanceof Float32Array ? new Float32Array(samples) : Float32Array.from(samples);

    let sumSq = 0;
    let peak = 0;
    for (let i = 0; i < frame.length; i++) {
      const scaled = Math.max(-1, Math.min(1, frame[i] * gainLinear));
      frame[i] = scaled;
      const abs = Math.abs(scaled);
      if (abs > peak) peak = abs;
      sumSq += scaled * scaled;
    }
    const rms = frame.length > 0 ? Math.sqrt(sumSq / frame.length) : 0;
    const levelDb =
      rms > 1e-5
        ? Math.round(Math.max(32, Math.min(110, 94 + 20 * Math.log10(rms))))
        : 32;
    const latestSample = frame.length > 0 ? frame[frame.length - 1] : 0;
    // Map normalized sample (-1..+1) onto biased analog rail [0..vRefV]
    const swing = (vRefV * 0.45) * (Math.abs(latestSample) > rms * 0.5 ? latestSample : rms);
    const adcVoltageV = Number(Math.max(0, Math.min(vRefV, biasV + swing)).toFixed(3));

    const prev = this.micStreams.get(compId);
    const next: MicAudioStreamState = {
      compId,
      busChannel: options?.busChannel ?? prev?.busChannel ?? 'MIC_IN_0',
      active: true,
      hardwareActive: options?.hardwareActive ?? prev?.hardwareActive ?? false,
      sampleRateHz,
      rms: Number(rms.toFixed(4)),
      peak: Number(peak.toFixed(4)),
      levelDb,
      latestSample: Number(latestSample.toFixed(4)),
      adcVoltageV,
      frameSeq: (prev?.frameSeq ?? 0) + 1,
      samples: frame,
      updatedAtMs: Date.now(),
    };
    this.micStreams.set(compId, next);

    // Emit lightweight telemetry pulse on the shared SimulationEventBus
    simulationEventBus.emit({
      type: 'media:mic-stream',
      compId,
      active: true,
      levelDb,
      simTimeSec: options?.simTimeSec ?? 0,
    });

    return next;
  }

  /** Stops a MicrophoneInput stream and zeroes its active PCM buffer */
  stopMicStream(compId: string): void {
    const prev = this.micStreams.get(compId);
    if (!prev) return;
    this.micStreams.set(compId, {
      ...prev,
      active: false,
      hardwareActive: false,
      rms: 0,
      peak: 0,
      levelDb: 32,
      latestSample: 0,
      adcVoltageV: 0,
      samples: new Float32Array(DEFAULT_FRAME_LEN),
      updatedAtMs: Date.now(),
    });
  }

  getMicStream(compId: string): MicAudioStreamState | undefined {
    return this.micStreams.get(compId);
  }

  getAllActiveMicStreams(): MicAudioStreamState[] {
    return Array.from(this.micStreams.values()).filter((s) => s.active);
  }

  /**
   * Reads a normalized PCM sample (-1..+1) or quantized ADC integer (0..adcMax)
   * from a MicrophoneInput stream for MCU C++ firmware (`audioRead()` / `micRead()`).
   */
  readMicSampleForMcu(compId: string, adcMax = 1023): {
    sample: number;
    adcValue: number;
    rms: number;
    levelDb: number;
    active: boolean;
  } {
    const st = this.micStreams.get(compId);
    if (!st || !st.active) {
      return { sample: 0, adcValue: Math.round(adcMax / 2), rms: 0, levelDb: 32, active: false };
    }
    const clamped = Math.max(-1, Math.min(1, st.latestSample));
    const adcValue = Math.round(((clamped + 1) * 0.5) * adcMax);
    return {
      sample: clamped,
      adcValue: Math.max(0, Math.min(adcMax, adcValue)),
      rms: st.rms,
      levelDb: st.levelDb,
      active: true,
    };
  }

  /**
   * Pushes a live PCM frame or scalar sample from the C++ MCU firmware engine
   * onto a `SpeakerOutput` bus channel.
   */
  pushSpeakerFrame(
    compId: string,
    samples: Float32Array | number[],
    options?: {
      sampleRateHz?: number;
      gain?: number;
      sourceCompId?: string;
      passthroughMicCompId?: string;
      busChannel?: string;
    }
  ): SpeakerAudioStreamState {
    const prev = this.speakerStreams.get(compId);
    const sampleRateHz = Math.max(4000, Math.min(96000, options?.sampleRateHz ?? prev?.sampleRateHz ?? 16000));
    const gain = Math.max(0, Math.min(2, options?.gain ?? prev?.gain ?? 1.0));
    const frame =
      samples instanceof Float32Array ? new Float32Array(samples) : Float32Array.from(samples);

    let sumSq = 0;
    let peak = 0;
    const ring = prev ? [...prev.sampleRing] : [];
    for (let i = 0; i < frame.length; i++) {
      const s = Math.max(-1, Math.min(1, frame[i] * gain));
      frame[i] = s;
      const abs = Math.abs(s);
      if (abs > peak) peak = abs;
      sumSq += s * s;
      ring.push(s);
    }
    if (ring.length > MAX_RING_SAMPLES) {
      ring.splice(0, ring.length - MAX_RING_SAMPLES);
    }
    const rms = frame.length > 0 ? Math.sqrt(sumSq / frame.length) : 0;

    const next: SpeakerAudioStreamState = {
      compId,
      busChannel: options?.busChannel ?? prev?.busChannel ?? 'SPK_OUT_0',
      active: true,
      sampleRateHz,
      rms: Number(rms.toFixed(4)),
      peak: Number(peak.toFixed(4)),
      gain,
      sourceCompId: options?.sourceCompId ?? prev?.sourceCompId,
      passthroughMicCompId: options?.passthroughMicCompId,
      frameSeq: (prev?.frameSeq ?? 0) + 1,
      samples: frame,
      sampleRing: ring,
      updatedAtMs: Date.now(),
    };
    this.speakerStreams.set(compId, next);
    return next;
  }

  /** Pushes a single normalized (-1..+1) PCM sample produced by C++ firmware `audioWrite(pin, val)` */
  pushSpeakerSample(
    compId: string,
    normalizedSample: number,
    options?: {
      sampleRateHz?: number;
      gain?: number;
      sourceCompId?: string;
      passthroughMicCompId?: string;
      busChannel?: string;
    }
  ): SpeakerAudioStreamState {
    return this.pushSpeakerFrame(compId, [normalizedSample], options);
  }

  stopSpeakerStream(compId: string): void {
    const prev = this.speakerStreams.get(compId);
    if (!prev) return;
    this.speakerStreams.set(compId, {
      ...prev,
      active: false,
      rms: 0,
      peak: 0,
      passthroughMicCompId: undefined,
      samples: new Float32Array(DEFAULT_FRAME_LEN),
      sampleRing: [],
      updatedAtMs: Date.now(),
    });
  }

  getSpeakerStream(compId: string): SpeakerAudioStreamState | undefined {
    return this.speakerStreams.get(compId);
  }

  /** Registers an active MCU C++ DSP audio route (`audioPassthrough(inPin, outPin, gain)`) */
  setMcuAudioRoute(route: Omit<McuAudioBusRoute, 'updatedAtMs'>): void {
    const key = `${route.mcuId}::${route.outPin}`;
    this.mcuRoutes.set(key, { ...route, updatedAtMs: Date.now() });
  }

  getMcuAudioRoutes(mcuId?: string): McuAudioBusRoute[] {
    const all = Array.from(this.mcuRoutes.values());
    return mcuId ? all.filter((r) => r.mcuId === mcuId) : all;
  }

  clearMcuAudioRoutes(mcuId?: string): void {
    if (!mcuId) {
      this.mcuRoutes.clear();
      return;
    }
    for (const key of Array.from(this.mcuRoutes.keys())) {
      if (key.startsWith(`${mcuId}::`)) {
        this.mcuRoutes.delete(key);
      }
    }
  }

  reset(): void {
    this.micStreams.clear();
    this.speakerStreams.clear();
    this.mcuRoutes.clear();
  }
}

export const audioStreamBus = new AudioStreamBus();
