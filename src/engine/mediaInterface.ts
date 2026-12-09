import { CircuitComponent, ComponentSimState, SimulationSnapshot } from '../types/circuit';
import { MCU_TYPES } from '../symbols/catalog';
import { getMcuBoardSpec } from './mcuEngine';

export type MediaTriggerMode =
  | 'auto_when_energized'
  | 'pin_high'
  | 'rising_edge'
  | 'serial_cmd';

export type MediaPlaybackAction = 'play' | 'pause' | 'stop' | 'resume';

export type MediaPlaybackState = 'idle' | 'playing' | 'paused' | 'stopped';

export type McuAudioTriggerSourceType =
  | 'register'
  | 'sram_var'
  | 'eeprom'
  | 'gpio_pin'
  | 'sim_event';

export type McuAudioComparator =
  | 'eq'
  | 'neq'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'change'
  | 'rising';

export interface McuAudioMappingRule {
  id: string;
  compId: string;
  trackName: string;
  durationSec: number;
  sourceType: McuAudioTriggerSourceType;
  /** e.g. 'R16', 'R0', 'beatStep', '0x00', 'D8', 'sim:started', 'mcu:serial_cmd', 'sensor:threshold' */
  targetKey: string;
  comparator: McuAudioComparator;
  thresholdValue: number | string;
  outputPin: string;
  loop: boolean;
  volume: number;
  enabled: boolean;
  triggerCount: number;
  lastTriggeredSimSec?: number;
}

export interface MediaTrackDescriptor {
  compId: string;
  trackName: string;
  durationSec: number;
  mimeType?: string;
  sampleRateHz?: number;
  channels?: number;
  triggerMode: MediaTriggerMode;
  triggerPin: string;
  loop: boolean;
  volume: number;
  playbackState: MediaPlaybackState;
  lastTriggeredAtSimSec?: number;
}

export interface MediaLoadBusEvent {
  type: 'media:load';
  compId: string;
  trackName: string;
  durationSec: number;
  sampleRateHz?: number;
  triggerPin: string;
  triggerMode: MediaTriggerMode;
}

export interface MediaUnloadBusEvent {
  type: 'media:unload';
  compId: string;
}

export interface MediaTriggerBusEvent {
  type: 'media:trigger';
  compId: string;
  targetCompId: string;
  pin: string;
  action: MediaPlaybackAction;
  trackName: string;
  gain: number;
  loop: boolean;
  simTimeSec: number;
  reason:
    | 'pin_high'
    | 'rising_edge'
    | 'serial_cmd'
    | 'auto_energized'
    | 'manual'
    | 'pin_low'
    | 'register_match'
    | 'sim_event';
  ruleId?: string;
  sourceType?: McuAudioTriggerSourceType;
  targetKey?: string;
}

export interface MediaMicStreamBusEvent {
  type: 'media:mic-stream';
  compId: string;
  targetCompId?: string;
  active: boolean;
  levelDb: number;
  simTimeSec: number;
}

export interface McuPinEdgeBusEvent {
  type: 'mcu:pin-edge';
  mcuId: string;
  pin: string;
  edge: 'rising' | 'falling';
  voltage: number;
  simTimeSec: number;
}

export interface SimLifecycleBusEvent {
  type: 'sim:lifecycle';
  state: 'started' | 'paused' | 'reset' | 'stepped';
  timeSec: number;
}

export type SimulationBusEvent =
  | MediaLoadBusEvent
  | MediaUnloadBusEvent
  | MediaTriggerBusEvent
  | MediaMicStreamBusEvent
  | McuPinEdgeBusEvent
  | SimLifecycleBusEvent;

export type SimulationBusEventType = SimulationBusEvent['type'];

export type SimulationBusHandler<T extends SimulationBusEventType> = (
  event: Extract<SimulationBusEvent, { type: T }>
) => void;

/**
 * Pure TypeScript Simulation Event Bus that decouples deterministic MCU & circuit solver
 * state transitions from Web Audio API buffer playback and UI telemetry subscribers.
 */
export class SimulationEventBus {
  private listeners = new Map<SimulationBusEventType, Set<(event: SimulationBusEvent) => void>>();
  private wildcardListeners = new Set<(event: SimulationBusEvent) => void>();
  private history: SimulationBusEvent[] = [];
  private maxHistory: number;

  constructor(maxHistory = 120) {
    this.maxHistory = maxHistory;
  }

  on<T extends SimulationBusEventType>(type: T, handler: SimulationBusHandler<T>): () => void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    const wrapped = handler as (event: SimulationBusEvent) => void;
    set.add(wrapped);
    return () => {
      set?.delete(wrapped);
    };
  }

  onAll(handler: (event: SimulationBusEvent) => void): () => void {
    this.wildcardListeners.add(handler);
    return () => {
      this.wildcardListeners.delete(handler);
    };
  }

  emit(event: SimulationBusEvent): void {
    this.history.push(event);
    if (this.history.length > this.maxHistory) {
      this.history.splice(0, this.history.length - this.maxHistory);
    }
    const set = this.listeners.get(event.type);
    if (set) {
      for (const fn of set) {
        fn(event);
      }
    }
    for (const fn of this.wildcardListeners) {
      fn(event);
    }
  }

  getEventHistory(filterType?: SimulationBusEventType): SimulationBusEvent[] {
    if (!filterType) return [...this.history];
    return this.history.filter((e) => e.type === filterType);
  }

  clearHistory(): void {
    this.history = [];
  }
}

export const simulationEventBus = new SimulationEventBus();

export interface MediaTriggerConfigPatch {
  triggerMode?: MediaTriggerMode;
  triggerPin?: string;
  loop?: boolean;
  volume?: number;
}

export function parseAudioMappingRulesJson(
  raw: unknown,
  fallbackCompId = ''
): McuAudioMappingRule[] {
  if (!raw || typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item, idx) => ({
        id: String(item.id ?? `rule_${idx + 1}`),
        compId: String(item.compId ?? fallbackCompId),
        trackName: String(item.trackName ?? 'synth_chime.mp3'),
        durationSec: Number(item.durationSec ?? 4.0),
        sourceType: (['register', 'sram_var', 'eeprom', 'gpio_pin', 'sim_event'].includes(
          String(item.sourceType)
        )
          ? String(item.sourceType)
          : 'register') as McuAudioTriggerSourceType,
        targetKey: String(item.targetKey ?? 'R16'),
        comparator: (['eq', 'neq', 'gt', 'gte', 'lt', 'change', 'rising'].includes(
          String(item.comparator)
        )
          ? String(item.comparator)
          : 'eq') as McuAudioComparator,
        thresholdValue:
          typeof item.thresholdValue === 'number' || typeof item.thresholdValue === 'string'
            ? item.thresholdValue
            : 1,
        outputPin: String(item.outputPin ?? 'D8'),
        loop: Boolean(item.loop),
        volume: Math.max(0, Math.min(1, Number(item.volume ?? 0.85))),
        enabled: item.enabled !== false,
        triggerCount: Number(item.triggerCount ?? 0),
        lastTriggeredSimSec:
          item.lastTriggeredSimSec !== undefined ? Number(item.lastTriggeredSimSec) : undefined,
      }));
  } catch {
    return [];
  }
}

/**
 * Programmatic `MediaInterface` API Controller:
 * - Manages external audio track descriptors loaded into MCU-controlled or transducer components
 * - Manages MCU Memory Register (R0..R31, SRAM vars, EEPROM) & Simulation Event MP3 mapping rules
 * - Inspects each `SimulationSnapshot` for MCU GPIO pin edges (`rising_edge` / `pin_high`),
 *   register/variable value matches, UART serial commands (`PLAY`, `PAUSE`, `STOP`), or direct transducer energization
 * - Emits structured playback events (`media:load`, `media:trigger`, `mcu:pin-edge`, `media:mic-stream`)
 *   onto the `SimulationEventBus` to drive Web Audio API playback.
 */
export class MediaInterfaceController {
  private bus: SimulationEventBus;
  private tracks = new Map<string, MediaTrackDescriptor>();
  private mappingRules = new Map<string, McuAudioMappingRule[]>();
  private prevRuleConditionState = new Map<string, { matched: boolean; rawValue: string | number }>();
  private prevPinHigh = new Map<string, boolean>();
  private activeTransducerSenders = new Map<string, { sourceCompId: string; trackName: string }>();
  private prevSerialCursor = new Map<string, number>();

  constructor(bus: SimulationEventBus = simulationEventBus) {
    this.bus = bus;
  }

  getEventBus(): SimulationEventBus {
    return this.bus;
  }

  registerAudioTrack(
    input: Omit<
      MediaTrackDescriptor,
      'triggerMode' | 'triggerPin' | 'loop' | 'volume' | 'playbackState'
    > &
      Partial<
        Pick<
          MediaTrackDescriptor,
          'triggerMode' | 'triggerPin' | 'loop' | 'volume' | 'playbackState'
        >
      >
  ): MediaTrackDescriptor {
    const existing = this.tracks.get(input.compId);
    const descriptor: MediaTrackDescriptor = {
      compId: input.compId,
      trackName: input.trackName,
      durationSec: input.durationSec,
      mimeType: input.mimeType ?? existing?.mimeType ?? 'audio/mpeg',
      sampleRateHz: input.sampleRateHz ?? existing?.sampleRateHz ?? 44100,
      channels: input.channels ?? existing?.channels ?? 2,
      triggerMode: input.triggerMode ?? existing?.triggerMode ?? 'auto_when_energized',
      triggerPin: input.triggerPin ?? existing?.triggerPin ?? 'ALL',
      loop: input.loop ?? existing?.loop ?? true,
      volume: Math.max(0, Math.min(1, input.volume ?? existing?.volume ?? 0.85)),
      playbackState: input.playbackState ?? 'idle',
      lastTriggeredAtSimSec: existing?.lastTriggeredAtSimSec,
    };

    this.tracks.set(input.compId, descriptor);
    this.bus.emit({
      type: 'media:load',
      compId: descriptor.compId,
      trackName: descriptor.trackName,
      durationSec: descriptor.durationSec,
      sampleRateHz: descriptor.sampleRateHz,
      triggerPin: descriptor.triggerPin,
      triggerMode: descriptor.triggerMode,
    });
    return descriptor;
  }

  unregisterAudioTrack(compId: string): void {
    const existed = this.tracks.has(compId);
    this.tracks.delete(compId);
    for (const [spkId, active] of this.activeTransducerSenders.entries()) {
      if (active.sourceCompId === compId || spkId === compId) {
        this.activeTransducerSenders.delete(spkId);
      }
    }
    if (existed) {
      this.bus.emit({
        type: 'media:unload',
        compId,
      });
    }
  }

  configurePinTrigger(compId: string, patch: MediaTriggerConfigPatch): MediaTrackDescriptor | null {
    const existing = this.tracks.get(compId);
    if (!existing) return null;
    const updated: MediaTrackDescriptor = {
      ...existing,
      ...(patch.triggerMode !== undefined ? { triggerMode: patch.triggerMode } : {}),
      ...(patch.triggerPin !== undefined ? { triggerPin: patch.triggerPin } : {}),
      ...(patch.loop !== undefined ? { loop: patch.loop } : {}),
      ...(patch.volume !== undefined
        ? { volume: Math.max(0, Math.min(1, patch.volume)) }
        : {}),
    };
    this.tracks.set(compId, updated);
    return updated;
  }

  getTrack(compId: string): MediaTrackDescriptor | null {
    return this.tracks.get(compId) ?? null;
  }

  getAllTracks(): MediaTrackDescriptor[] {
    return Array.from(this.tracks.values());
  }

  /**
   * Registers or updates an MP3 -> Memory Register / Simulation Event mapping rule on an MCU.
   */
  upsertMappingRule(
    input: Omit<McuAudioMappingRule, 'triggerCount'> & { triggerCount?: number }
  ): McuAudioMappingRule {
    const list = [...(this.mappingRules.get(input.compId) ?? [])];
    const idx = list.findIndex((r) => r.id === input.id);
    const rule: McuAudioMappingRule = {
      ...input,
      volume: Math.max(0, Math.min(1, input.volume)),
      triggerCount: input.triggerCount ?? (idx >= 0 ? list[idx].triggerCount : 0),
    };
    if (idx >= 0) {
      list[idx] = rule;
    } else {
      list.push(rule);
    }
    this.mappingRules.set(input.compId, list);
    return rule;
  }

  removeMappingRule(compId: string, ruleId: string): McuAudioMappingRule[] {
    const list = (this.mappingRules.get(compId) ?? []).filter((r) => r.id !== ruleId);
    this.mappingRules.set(compId, list);
    this.prevRuleConditionState.delete(`${compId}::${ruleId}`);
    return list;
  }

  getMappingRules(compId: string): McuAudioMappingRule[] {
    return [...(this.mappingRules.get(compId) ?? [])];
  }

  setMappingRules(compId: string, rules: McuAudioMappingRule[]): void {
    this.mappingRules.set(compId, [...rules]);
  }

  /**
   * Manually triggers a playback action (`play`, `pause`, `stop`, `resume`) on a component
   * or specific mapping rule and broadcasts `media:trigger` over the simulation event bus.
   */
  triggerPlayback(
    compId: string,
    action: MediaPlaybackAction,
    simTimeSec = 0,
    targetCompId = compId,
    ruleOverride?: Partial<Pick<McuAudioMappingRule, 'id' | 'trackName' | 'outputPin' | 'loop' | 'volume' | 'sourceType' | 'targetKey'>>
  ): MediaTriggerBusEvent | null {
    const track = this.tracks.get(compId);
    const trackName = ruleOverride?.trackName ?? track?.trackName ?? 'track.mp3';
    if (track) {
      track.playbackState =
        action === 'play' || action === 'resume'
          ? 'playing'
          : action === 'pause'
            ? 'paused'
            : 'stopped';
      if (action === 'play' || action === 'resume') {
        track.lastTriggeredAtSimSec = simTimeSec;
      }
    }
    const event: MediaTriggerBusEvent = {
      type: 'media:trigger',
      compId,
      targetCompId,
      pin: ruleOverride?.outputPin ?? track?.triggerPin ?? 'ALL',
      action,
      trackName,
      gain: ruleOverride?.volume ?? track?.volume ?? 0.85,
      loop: ruleOverride?.loop ?? track?.loop ?? true,
      simTimeSec,
      reason: 'manual',
      ...(ruleOverride?.id ? { ruleId: ruleOverride.id } : {}),
      ...(ruleOverride?.sourceType ? { sourceType: ruleOverride.sourceType } : {}),
      ...(ruleOverride?.targetKey ? { targetKey: ruleOverride.targetKey } : {}),
    };
    this.bus.emit(event);
    return event;
  }

  /**
   * Resolves the live numeric or string value for a given MCU register, SRAM variable,
   * EEPROM address, GPIO pin, or simulation event from a ComponentSimState.
   */
  resolveMcuSourceValue(
    comp: CircuitComponent,
    st: ComponentSimState | undefined,
    sourceType: McuAudioTriggerSourceType,
    targetKey: string,
    simTimeSec: number
  ): number | string {
    if (!st) return 0;
    const keyTrim = targetKey.trim();
    if (sourceType === 'register') {
      const m = keyTrim.match(/^R(\d+)$/i);
      const regIdx = m ? Number(m[1]) : Number(keyTrim);
      if (Number.isFinite(regIdx) && regIdx >= 0) {
        return st.mcuMemory?.registers?.[regIdx] ?? 0;
      }
      return 0;
    }
    if (sourceType === 'sram_var') {
      const val = st.mcuMemory?.vars?.[keyTrim];
      if (typeof val === 'boolean') return val ? 1 : 0;
      if (typeof val === 'number' || typeof val === 'string') return val;
      return 0;
    }
    if (sourceType === 'eeprom') {
      const addr = keyTrim.toLowerCase().startsWith('0x')
        ? parseInt(keyTrim, 16)
        : parseInt(keyTrim, 10);
      if (Number.isFinite(addr) && addr >= 0) {
        return st.mcuMemory?.eepromWrites?.[addr] ?? 0;
      }
      return 0;
    }
    if (sourceType === 'gpio_pin') {
      const spec = getMcuBoardSpec(comp.type);
      const thresh = (spec?.logicVoltage ?? 5) * 0.45;
      const pinV =
        st.portVoltages?.[keyTrim] ??
        st.mcuAnalogOutputs?.[keyTrim] ??
        (st.plcOutputs?.[keyTrim] ? spec?.logicVoltage ?? 5 : 0);
      return Boolean(st.plcOutputs?.[keyTrim]) || pinV >= thresh ? 1 : 0;
    }
    // sourceType === 'sim_event'
    if (keyTrim === 'sim:started') {
      return simTimeSec > 0 && Boolean(st.energized) ? 1 : 0;
    }
    if (keyTrim === 'mcu:serial_cmd') {
      const lines = st.mcuConsole ?? st.mcuMemory?.consoleLines ?? [];
      return lines.length > 0 ? String(lines[lines.length - 1] ?? '') : '';
    }
    if (keyTrim === 'sensor:threshold') {
      const inputs = st.plcInputs ?? {};
      return Object.values(inputs).some(Boolean) ? 1 : 0;
    }
    if (keyTrim === 'fault:trip') {
      return st.brownout || st.shortCircuit || st.mcuMemory?.phase === 'FAULT' ? 1 : 0;
    }
    return 0;
  }

  private evaluateComparator(
    comparator: McuAudioComparator,
    currentVal: number | string,
    thresholdVal: number | string,
    prevVal: number | string | undefined
  ): boolean {
    if (comparator === 'change') {
      return prevVal !== undefined && currentVal !== prevVal;
    }
    if (comparator === 'rising') {
      const curNum = Number(currentVal);
      const prevNum = Number(prevVal ?? 0);
      const threshNum = Number(thresholdVal || 1);
      return prevNum < threshNum && curNum >= threshNum;
    }
    if (typeof currentVal === 'string' && isNaN(Number(currentVal))) {
      const targetStr = String(thresholdVal).trim().toUpperCase();
      const curStr = currentVal.trim().toUpperCase();
      if (!targetStr) return curStr.length > 0;
      return comparator === 'neq' ? !curStr.includes(targetStr) : curStr.includes(targetStr);
    }
    const curNum = Number(currentVal);
    const threshNum = Number(thresholdVal);
    if (!Number.isFinite(curNum) || !Number.isFinite(threshNum)) {
      return String(currentVal) === String(thresholdVal);
    }
    switch (comparator) {
      case 'eq':
        return Math.abs(curNum - threshNum) < 1e-6;
      case 'neq':
        return Math.abs(curNum - threshNum) >= 1e-6;
      case 'gt':
        return curNum > threshNum;
      case 'gte':
        return curNum >= threshNum;
      case 'lt':
        return curNum < threshNum;
      default:
        return false;
    }
  }

  /**
   * Evaluates a live SimulationSnapshot and component list to detect MCU pin transitions,
   * memory register & simulation event mapping rule matches, serial monitor commands,
   * and transducer energization states, emitting corresponding events on the SimulationEventBus.
   */
  evaluateSimulationStep(
    snapshot: SimulationSnapshot | null,
    components: CircuitComponent[]
  ): SimulationBusEvent[] {
    if (!snapshot) return [];
    const emitted: SimulationBusEvent[] = [];
    const simTimeSec = snapshot.time;

    // 1. Sync component properties & register/event audio mapping rules
    for (const comp of components) {
      const propTrack = String(comp.properties.audio_track_name ?? '').trim();
      if (propTrack && !this.tracks.has(comp.id)) {
        this.registerAudioTrack({
          compId: comp.id,
          trackName: propTrack,
          durationSec: Number(comp.properties.audio_duration_s ?? 12),
          triggerMode: this.normalizeTriggerMode(comp.properties.audio_trigger_mode),
          triggerPin: String(comp.properties.audio_pin ?? 'ALL'),
          loop: comp.properties.audio_loop !== false,
          volume: Number(comp.properties.audio_volume ?? 0.85),
        });
      } else if (propTrack && this.tracks.has(comp.id)) {
        const cur = this.tracks.get(comp.id)!;
        cur.trackName = propTrack;
        cur.triggerMode = this.normalizeTriggerMode(
          comp.properties.audio_trigger_mode ?? cur.triggerMode
        );
        cur.triggerPin = String(comp.properties.audio_pin ?? cur.triggerPin);
        cur.loop = comp.properties.audio_loop !== false;
        cur.volume = Math.max(
          0,
          Math.min(1, Number(comp.properties.audio_volume ?? cur.volume))
        );
      }

      // Hydrate serialized audio_register_mappings from component properties if present
      if (
        comp.properties.audio_register_mappings &&
        !this.mappingRules.has(comp.id)
      ) {
        const parsedRules = parseAudioMappingRulesJson(
          comp.properties.audio_register_mappings,
          comp.id
        );
        if (parsedRules.length > 0) {
          this.mappingRules.set(comp.id, parsedRules);
        }
      }

      // 2. Detect MCU GPIO pin rising/falling edges, Register/Event mapping rules & UART serial triggers
      if (MCU_TYPES.has(comp.type)) {
        const st = snapshot.componentStates[comp.id];
        const spec = getMcuBoardSpec(comp.type);
        if (st && spec) {
          const logicThreshold = spec.logicVoltage * 0.45;
          for (const pin of spec.gpioPins) {
            const key = `${comp.id}::${pin}`;
            const pinV =
              st.portVoltages?.[pin] ??
              st.mcuAnalogOutputs?.[pin] ??
              (st.plcOutputs?.[pin] ? spec.logicVoltage : 0);
            const isHigh = Boolean(st.plcOutputs?.[pin]) || pinV >= logicThreshold;
            const wasHigh = this.prevPinHigh.get(key) ?? false;
            if (isHigh !== wasHigh) {
              this.prevPinHigh.set(key, isHigh);
              const edgeEvt: McuPinEdgeBusEvent = {
                type: 'mcu:pin-edge',
                mcuId: comp.id,
                pin,
                edge: isHigh ? 'rising' : 'falling',
                voltage: Number(pinV.toFixed(2)),
                simTimeSec,
              };
              this.bus.emit(edgeEvt);
              emitted.push(edgeEvt);

              // If this MCU has a track configured for rising_edge or pin_high on this pin, emit media:trigger
              const mcuTrack = this.tracks.get(comp.id);
              if (
                mcuTrack &&
                (mcuTrack.triggerPin === 'ALL' || mcuTrack.triggerPin === pin)
              ) {
                if (mcuTrack.triggerMode === 'rising_edge' && isHigh) {
                  mcuTrack.playbackState = 'playing';
                  mcuTrack.lastTriggeredAtSimSec = simTimeSec;
                  const trigEvt: MediaTriggerBusEvent = {
                    type: 'media:trigger',
                    compId: comp.id,
                    targetCompId: this.findConnectedTransducerId(comp.id, components, snapshot) ?? comp.id,
                    pin,
                    action: 'play',
                    trackName: mcuTrack.trackName,
                    gain: mcuTrack.volume,
                    loop: mcuTrack.loop,
                    simTimeSec,
                    reason: 'rising_edge',
                  };
                  this.bus.emit(trigEvt);
                  emitted.push(trigEvt);
                } else if (mcuTrack.triggerMode === 'pin_high') {
                  mcuTrack.playbackState = isHigh ? 'playing' : 'stopped';
                  const trigEvt: MediaTriggerBusEvent = {
                    type: 'media:trigger',
                    compId: comp.id,
                    targetCompId: this.findConnectedTransducerId(comp.id, components, snapshot) ?? comp.id,
                    pin,
                    action: isHigh ? 'play' : 'stop',
                    trackName: mcuTrack.trackName,
                    gain: mcuTrack.volume,
                    loop: mcuTrack.loop,
                    simTimeSec,
                    reason: isHigh ? 'pin_high' : 'pin_low',
                  };
                  this.bus.emit(trigEvt);
                  emitted.push(trigEvt);
                }
              }
            }
          }

          // Evaluate Memory Register / SRAM Variable / EEPROM / Simulation Event mapping rules
          const rules = this.mappingRules.get(comp.id) ?? [];
          for (const rule of rules) {
            if (!rule.enabled) continue;
            const stateKey = `${comp.id}::${rule.id}`;
            const prevEntry = this.prevRuleConditionState.get(stateKey);
            const currentVal = this.resolveMcuSourceValue(
              comp,
              st,
              rule.sourceType,
              rule.targetKey,
              simTimeSec
            );
            const isMatch = this.evaluateComparator(
              rule.comparator,
              currentVal,
              rule.thresholdValue,
              prevEntry?.rawValue
            );

            const shouldFire =
              rule.comparator === 'change'
                ? isMatch
                : isMatch && (!prevEntry || !prevEntry.matched);

            this.prevRuleConditionState.set(stateKey, {
              matched: isMatch,
              rawValue: currentVal,
            });

            if (shouldFire) {
              rule.triggerCount += 1;
              rule.lastTriggeredSimSec = simTimeSec;
              const targetSpkId =
                this.findConnectedTransducerId(comp.id, components, snapshot) ?? comp.id;
              const trigEvt: MediaTriggerBusEvent = {
                type: 'media:trigger',
                compId: comp.id,
                targetCompId: targetSpkId,
                pin: rule.outputPin || 'D8',
                action: 'play',
                trackName: rule.trackName,
                gain: rule.volume,
                loop: rule.loop,
                simTimeSec,
                reason: rule.sourceType === 'sim_event' ? 'sim_event' : 'register_match',
                ruleId: rule.id,
                sourceType: rule.sourceType,
                targetKey: rule.targetKey,
              };
              this.bus.emit(trigEvt);
              emitted.push(trigEvt);
            }
          }

          // Check UART serial log for serial_cmd audio triggers (e.g. Serial.println("AUDIO:PLAY"))
          const serialLog = st.mcuConsole ?? st.mcuMemory?.consoleLines ?? [];
          const prevLen = this.prevSerialCursor.get(comp.id) ?? 0;
          if (serialLog.length > prevLen) {
            this.prevSerialCursor.set(comp.id, serialLog.length);
            const mcuTrack = this.tracks.get(comp.id);
            if (mcuTrack) {
              for (let i = prevLen; i < serialLog.length; i++) {
                const line = String(serialLog[i] ?? '').toUpperCase();
                if (line.includes('AUDIO:PLAY') || line.includes('MP3:PLAY')) {
                  mcuTrack.playbackState = 'playing';
                  const trigEvt: MediaTriggerBusEvent = {
                    type: 'media:trigger',
                    compId: comp.id,
                    targetCompId: this.findConnectedTransducerId(comp.id, components, snapshot) ?? comp.id,
                    pin: mcuTrack.triggerPin,
                    action: 'play',
                    trackName: mcuTrack.trackName,
                    gain: mcuTrack.volume,
                    loop: mcuTrack.loop,
                    simTimeSec,
                    reason: 'serial_cmd',
                  };
                  this.bus.emit(trigEvt);
                  emitted.push(trigEvt);
                } else if (line.includes('AUDIO:STOP') || line.includes('MP3:STOP')) {
                  mcuTrack.playbackState = 'stopped';
                  const trigEvt: MediaTriggerBusEvent = {
                    type: 'media:trigger',
                    compId: comp.id,
                    targetCompId: this.findConnectedTransducerId(comp.id, components, snapshot) ?? comp.id,
                    pin: mcuTrack.triggerPin,
                    action: 'stop',
                    trackName: mcuTrack.trackName,
                    gain: mcuTrack.volume,
                    loop: mcuTrack.loop,
                    simTimeSec,
                    reason: 'serial_cmd',
                  };
                  this.bus.emit(trigEvt);
                  emitted.push(trigEvt);
                }
              }
            }
          }
        }
      }
    }

    // 3. Evaluate energized speakers/buzzers driven by an MCU MP3 source or direct track
    const currentlyActiveTransducers = new Set<string>();
    for (const comp of components) {
      if (comp.type !== 'speaker_8ohm' && comp.type !== 'speaker_output' && comp.type !== 'buzzer') continue;
      const st: ComponentSimState | undefined = snapshot.componentStates[comp.id];
      const isMp3Energized =
        Boolean(st?.energized) &&
        !st?.shortCircuit &&
        (st?.audioMode === 'mp3' ||
          (Boolean(comp.properties.audio_track_name) && comp.properties.audio_playing !== false));

      if (isMp3Energized) {
        currentlyActiveTransducers.add(comp.id);
        const sourceCompId = st?.audioSourceCompId ?? comp.id;
        const sourceTrack = this.tracks.get(sourceCompId) ?? this.tracks.get(comp.id);
        const trackName =
          st?.audioTrackName ??
          sourceTrack?.trackName ??
          String(comp.properties.audio_track_name ?? 'track.mp3');
        const prevActive = this.activeTransducerSenders.get(comp.id);

        if (
          !prevActive ||
          prevActive.sourceCompId !== sourceCompId ||
          prevActive.trackName !== trackName
        ) {
          this.activeTransducerSenders.set(comp.id, { sourceCompId, trackName });
          if (sourceTrack) {
            sourceTrack.playbackState = 'playing';
            sourceTrack.lastTriggeredAtSimSec = simTimeSec;
          }
          const trigEvt: MediaTriggerBusEvent = {
            type: 'media:trigger',
            compId: sourceCompId,
            targetCompId: comp.id,
            pin: sourceTrack?.triggerPin ?? 'ALL',
            action: 'play',
            trackName,
            gain: sourceTrack?.volume ?? 0.85,
            loop: sourceTrack?.loop ?? true,
            simTimeSec,
            reason: 'auto_energized',
          };
          this.bus.emit(trigEvt);
          emitted.push(trigEvt);
        }
      }
    }

    // Emit stop events for any transducer that just de-energized
    for (const [spkId, prev] of this.activeTransducerSenders.entries()) {
      if (!currentlyActiveTransducers.has(spkId)) {
        this.activeTransducerSenders.delete(spkId);
        const sourceTrack = this.tracks.get(prev.sourceCompId);
        if (sourceTrack) {
          sourceTrack.playbackState = 'stopped';
        }
        const stopEvt: MediaTriggerBusEvent = {
          type: 'media:trigger',
          compId: prev.sourceCompId,
          targetCompId: spkId,
          pin: sourceTrack?.triggerPin ?? 'ALL',
          action: 'stop',
          trackName: prev.trackName,
          gain: 0,
          loop: sourceTrack?.loop ?? true,
          simTimeSec,
          reason: 'pin_low',
        };
        this.bus.emit(stopEvt);
        emitted.push(stopEvt);
      }
    }

    return emitted;
  }

  resetState(simTimeSec = 0): void {
    this.prevPinHigh.clear();
    this.prevRuleConditionState.clear();
    this.activeTransducerSenders.clear();
    this.prevSerialCursor.clear();
    for (const track of this.tracks.values()) {
      track.playbackState = 'idle';
    }
    this.bus.emit({
      type: 'sim:lifecycle',
      state: 'reset',
      timeSec: simTimeSec,
    });
  }

  private findConnectedTransducerId(
    mcuId: string,
    components: CircuitComponent[],
    snapshot: SimulationSnapshot
  ): string | null {
    for (const comp of components) {
      if (comp.type !== 'speaker_8ohm' && comp.type !== 'speaker_output' && comp.type !== 'buzzer') continue;
      const st = snapshot.componentStates[comp.id];
      if (st?.audioSourceCompId === mcuId) {
        return comp.id;
      }
    }
    return null;
  }

  private normalizeTriggerMode(raw: unknown): MediaTriggerMode {
    const val = String(raw ?? 'auto_when_energized').toLowerCase();
    if (
      val === 'pin_high' ||
      val === 'rising_edge' ||
      val === 'serial_cmd' ||
      val === 'auto_when_energized'
    ) {
      return val;
    }
    return 'auto_when_energized';
  }
}

export const mediaInterface = new MediaInterfaceController(simulationEventBus);
