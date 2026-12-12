import React, { useEffect, useMemo, useState } from 'react';
import {
  Cpu,
  Database,
  Music,
  Play,
  Plus,
  Radio,
  Trash2,
  Upload,
  Volume2,
  Zap,
} from 'lucide-react';
import { CircuitComponent, ComponentSimState } from '../types/circuit';
import {
  McuAudioComparator,
  McuAudioMappingRule,
  McuAudioTriggerSourceType,
  MediaTriggerBusEvent,
  mediaInterface,
  parseAudioMappingRulesJson,
  simulationEventBus,
} from '../engine/mediaInterface';
import { soundFX } from '../utils/sound';

export interface McuAudioMapperPanelProps {
  component: CircuitComponent;
  simState?: ComponentSimState;
  gpioPins: readonly string[];
  registerCount?: number;
  onPersistMappings: (patch: Record<string, number | string | boolean>) => void;
}

const BUILTIN_SYNTH_TRACKS = [
  { trackName: 'cyberpunk_synth_arp.mp3', label: 'Cyberpunk Synth Arpeggio (Am → C)', durationSec: 4.8 },
  { trackName: 'victory_fanfare_8bit.mp3', label: '8-Bit Chiptune Victory Fanfare', durationSec: 3.2 },
  { trackName: 'bassline_groove_loop.mp3', label: 'Electro Bassline & Percussion Groove', durationSec: 6.0 },
  { trackName: 'industrial_alarm_siren.mp3', label: 'Industrial Dual-Sweep Siren', durationSec: 2.5 },
] as const;

const SIM_EVENT_OPTIONS = [
  { key: 'sim:started', label: 'Simulation Started & MCU Energized' },
  { key: 'mcu:serial_cmd', label: 'UART Serial Output Match (Serial.println)' },
  { key: 'sensor:threshold', label: 'Any Digital Sensor Input Pin HIGH' },
  { key: 'fault:trip', label: 'Brownout / Overcurrent Fault Trip' },
] as const;

const COMPARATOR_LABELS: Record<McuAudioComparator, string> = {
  eq: '== (Equals)',
  gte: '>= (At or Above)',
  gt: '> (Greater Than)',
  lt: '< (Less Than)',
  neq: '!= (Not Equal)',
  change: 'Changed (On Write)',
  rising: 'Rising Edge (0 → Threshold)',
};

/**
 * MCU IDE Drawer component that allows users to select local MP3 / WAV files
 * (or built-in synth tracks) and map them to specific CPU memory registers (R0..R31),
 * SRAM firmware variables, EEPROM addresses, GPIO pins, or simulation events
 * to trigger playback through the browser's Web Audio API.
 */
export const McuAudioMapperPanel: React.FC<McuAudioMapperPanelProps> = ({
  component,
  simState,
  gpioPins,
  registerCount = 32,
  onPersistMappings,
}) => {
  const initialRules = useMemo(() => {
    const engineRules = mediaInterface.getMappingRules(component.id);
    if (engineRules.length > 0) return engineRules;
    const parsed = parseAudioMappingRulesJson(
      component.properties.audio_register_mappings,
      component.id
    );
    if (parsed.length > 0) {
      mediaInterface.setMappingRules(component.id, parsed);
      return parsed;
    }
    return [];
  }, [component.id, component.properties.audio_register_mappings]);

  const [rules, setRules] = useState<McuAudioMappingRule[]>(initialRules);
  const [selectedTrackName, setSelectedTrackName] = useState<string>(
    String(component.properties.audio_track_name || BUILTIN_SYNTH_TRACKS[0].trackName)
  );
  const [selectedDurationSec, setSelectedDurationSec] = useState<number>(
    Number(component.properties.audio_duration_s || BUILTIN_SYNTH_TRACKS[0].durationSec)
  );
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [sourceType, setSourceType] = useState<McuAudioTriggerSourceType>('register');
  const [targetKey, setTargetKey] = useState<string>('R16');
  const [comparator, setComparator] = useState<McuAudioComparator>('eq');
  const [thresholdValue, setThresholdValue] = useState<string>('1');
  const [outputPin, setOutputPin] = useState<string>(
    gpioPins.includes('D8') ? 'D8' : gpioPins[0] ?? 'ALL'
  );
  const [loop, setLoop] = useState<boolean>(false);
  const [lastBusEvent, setLastBusEvent] = useState<MediaTriggerBusEvent | null>(null);

  useEffect(() => {
    setRules(initialRules);
  }, [initialRules]);

  useEffect(() => {
    const unsub = simulationEventBus.on('media:trigger', (evt) => {
      if (evt.compId === component.id || evt.targetCompId === component.id) {
        setLastBusEvent(evt);
        setRules(mediaInterface.getMappingRules(component.id));
      }
    });
    return unsub;
  }, [component.id]);

  // Adjust default targetKey when switching sourceType
  const handleSourceTypeChange = (nextType: McuAudioTriggerSourceType) => {
    setSourceType(nextType);
    if (nextType === 'register') {
      setTargetKey('R16');
      setComparator('eq');
      setThresholdValue('1');
    } else if (nextType === 'sram_var') {
      const varNames = Object.keys(simState?.mcuMemory?.vars ?? {});
      setTargetKey(varNames[0] ?? 'beatStep');
      setComparator('eq');
      setThresholdValue('1');
    } else if (nextType === 'eeprom') {
      setTargetKey('0x00');
      setComparator('change');
      setThresholdValue('1');
    } else if (nextType === 'gpio_pin') {
      setTargetKey(gpioPins.includes('D8') ? 'D8' : gpioPins[0] ?? 'D13');
      setComparator('rising');
      setThresholdValue('1');
    } else {
      setTargetKey('sim:started');
      setComparator('eq');
      setThresholdValue('1');
    }
  };

  const handleFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPendingFile(file);
    const meta = await soundFX.loadComponentAudioFile(component.id, file);
    setSelectedTrackName(meta.trackName);
    setSelectedDurationSec(meta.durationSec || 4.0);
  };

  const syncRulesToParent = (nextRules: McuAudioMappingRule[], primaryTrack?: string) => {
    setRules(nextRules);
    mediaInterface.setMappingRules(component.id, nextRules);
    const patch: Record<string, number | string | boolean> = {
      audio_register_mappings: JSON.stringify(nextRules),
    };
    if (primaryTrack) {
      patch.audio_track_name = primaryTrack;
      patch.audio_playing = true;
      patch.audio_pin = outputPin;
    }
    onPersistMappings(patch);
  };

  const handleAddRule = async () => {
    const ruleId = `map_${Date.now().toString(36)}_${rules.length + 1}`;
    const trackName = selectedTrackName.trim() || 'cyberpunk_synth_arp.mp3';
    if (pendingFile) {
      await soundFX.loadComponentAudioFile(`${component.id}::${ruleId}`, pendingFile);
    }
    const parsedThreshold: number | string =
      sourceType === 'sim_event' && targetKey === 'mcu:serial_cmd'
        ? thresholdValue.trim() || 'PLAY'
        : Number.isFinite(Number(thresholdValue))
          ? Number(thresholdValue)
          : thresholdValue;

    const added = mediaInterface.upsertMappingRule({
      id: ruleId,
      compId: component.id,
      trackName,
      durationSec: selectedDurationSec,
      sourceType,
      targetKey: targetKey.trim() || 'R16',
      comparator,
      thresholdValue: parsedThreshold,
      outputPin,
      loop,
      volume: 0.88,
      enabled: true,
    });

    const nextRules = [...rules.filter((r) => r.id !== added.id), added];
    syncRulesToParent(nextRules, trackName);
  };

  const handleDeleteRule = (ruleId: string) => {
    soundFX.clearComponentAudioFile(`${component.id}::${ruleId}`);
    const nextRules = mediaInterface.removeMappingRule(component.id, ruleId);
    syncRulesToParent(nextRules);
  };

  const handleTestRule = (rule: McuAudioMappingRule) => {
    mediaInterface.triggerPlayback(component.id, 'play', 0, component.id, {
      id: rule.id,
      trackName: rule.trackName,
      outputPin: rule.outputPin,
      loop: rule.loop,
      volume: rule.volume,
      sourceType: rule.sourceType,
      targetKey: rule.targetKey,
    });
  };

  const sramVars = Object.entries(simState?.mcuMemory?.vars ?? {});
  const registers = simState?.mcuMemory?.registers ?? [];

  return (
    <div
      data-testid="mcu-audio-mapper-panel"
      className="rounded border border-[#222B38] bg-[#080d15] p-3 space-y-3 text-xs text-slate-200"
    >
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
        <div className="flex items-center gap-2">
          <Music className="w-4 h-4 text-[#4FD1C5]" />
          <span className="font-semibold text-slate-100">
            MP3 &amp; Web Audio Memory Register / Event Mapper
          </span>
          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#00979D]/20 text-[#4FD1C5] border border-[#00979D]/40">
            {rules.length} Active {rules.length === 1 ? 'Rule' : 'Rules'}
          </span>
        </div>

        {lastBusEvent && (
          <div
            data-testid="ide-audio-last-bus-event"
            className="flex items-center gap-1.5 text-[10px] font-mono px-2 py-0.5 rounded bg-indigo-500/15 border border-indigo-500/35 text-indigo-200"
          >
            <Radio className="w-3 h-3 text-indigo-400" />
            <span>
              Triggered: {lastBusEvent.trackName} ({lastBusEvent.reason}
              {lastBusEvent.targetKey ? ` · ${lastBusEvent.targetKey}` : ''})
            </span>
          </div>
        )}
      </div>

      {/* Rule Builder Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-end bg-[#0D131F] border border-[#1E2736] rounded-md p-2.5">
        {/* 1. Local MP3 File / Synth Track Selector */}
        <div className="lg:col-span-4 space-y-1">
          <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            1. Select Local MP3 or Synth Track
          </label>
          <div className="flex items-center gap-1.5">
            <label
              data-testid="ide-audio-upload-btn"
              className="px-2.5 py-1.5 rounded border border-indigo-500/45 bg-indigo-500/20 hover:bg-indigo-500/30 text-[11px] font-medium text-indigo-200 flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Local MP3</span>
              <input
                type="file"
                data-testid="ide-audio-file-input"
                accept="audio/*,.mp3,.wav,.ogg"
                className="hidden"
                onChange={handleFilePicked}
              />
            </label>

            <select
              data-testid="ide-audio-preset-track-select"
              value={selectedTrackName}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedTrackName(val);
                const found = BUILTIN_SYNTH_TRACKS.find((t) => t.trackName === val);
                if (found) setSelectedDurationSec(found.durationSec);
              }}
              className="flex-1 min-w-0 bg-[#141B26] border border-[#2B3647] rounded px-2 py-1.5 text-[11px] font-mono text-slate-100 focus:outline-none focus:border-[#00979D]"
            >
              {!BUILTIN_SYNTH_TRACKS.some((t) => t.trackName === selectedTrackName) && (
                <option value={selectedTrackName}>Local: {selectedTrackName}</option>
              )}
              {BUILTIN_SYNTH_TRACKS.map((t) => (
                <option key={t.trackName} value={t.trackName}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* 2. Trigger Source Type */}
        <div className="lg:col-span-2 space-y-1">
          <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            2. Trigger Source
          </label>
          <select
            data-testid="ide-audio-source-type"
            value={sourceType}
            onChange={(e) => handleSourceTypeChange(e.target.value as McuAudioTriggerSourceType)}
            className="w-full bg-[#141B26] border border-[#2B3647] rounded px-2 py-1.5 text-[11px] font-mono text-cyan-200 focus:outline-none focus:border-[#00979D]"
          >
            <option value="register">CPU Register (R0–R{registerCount - 1})</option>
            <option value="sram_var">SRAM Variable (vars)</option>
            <option value="eeprom">EEPROM Address (0x00..)</option>
            <option value="gpio_pin">GPIO Pin Output</option>
            <option value="sim_event">Simulation Event</option>
          </select>
        </div>

        {/* 3. Register / Variable / Event Key */}
        <div className="lg:col-span-2 space-y-1">
          <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            3. Register / Event
          </label>
          {sourceType === 'register' ? (
            <select
              data-testid="ide-audio-target-key"
              value={targetKey}
              onChange={(e) => setTargetKey(e.target.value)}
              className="w-full bg-[#141B26] border border-[#2B3647] rounded px-2 py-1.5 text-[11px] font-mono text-amber-200 focus:outline-none focus:border-[#00979D]"
            >
              {Array.from({ length: registerCount }).map((_, idx) => {
                const rName = `R${idx}`;
                const liveVal = registers[idx] ?? 0;
                return (
                  <option key={rName} value={rName}>
                    {rName} (val={liveVal})
                  </option>
                );
              })}
            </select>
          ) : sourceType === 'sim_event' ? (
            <select
              data-testid="ide-audio-target-key"
              value={targetKey}
              onChange={(e) => setTargetKey(e.target.value)}
              className="w-full bg-[#141B26] border border-[#2B3647] rounded px-2 py-1.5 text-[11px] font-mono text-emerald-200 focus:outline-none focus:border-[#00979D]"
            >
              {SIM_EVENT_OPTIONS.map((ev) => (
                <option key={ev.key} value={ev.key}>
                  {ev.label}
                </option>
              ))}
            </select>
          ) : sourceType === 'gpio_pin' ? (
            <select
              data-testid="ide-audio-target-key"
              value={targetKey}
              onChange={(e) => setTargetKey(e.target.value)}
              className="w-full bg-[#141B26] border border-[#2B3647] rounded px-2 py-1.5 text-[11px] font-mono text-sky-200 focus:outline-none focus:border-[#00979D]"
            >
              {gpioPins.map((pin) => (
                <option key={pin} value={pin}>
                  Pin {pin}
                </option>
              ))}
            </select>
          ) : (
            <input
              type="text"
              data-testid="ide-audio-target-key"
              value={targetKey}
              onChange={(e) => setTargetKey(e.target.value)}
              placeholder={sourceType === 'eeprom' ? '0x00' : 'beatStep'}
              list="ide-sram-var-suggestions"
              className="w-full bg-[#141B26] border border-[#2B3647] rounded px-2 py-1.5 text-[11px] font-mono text-amber-200 focus:outline-none focus:border-[#00979D]"
            />
          )}
          {sourceType === 'sram_var' && sramVars.length > 0 && (
            <datalist id="ide-sram-var-suggestions">
              {sramVars.map(([k]) => (
                <option key={k} value={k} />
              ))}
            </datalist>
          )}
        </div>

        {/* 4. Condition & Threshold Value */}
        <div className="lg:col-span-2 space-y-1">
          <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            4. Condition &amp; Value
          </label>
          <div className="flex items-center gap-1">
            <select
              data-testid="ide-audio-comparator"
              value={comparator}
              onChange={(e) => setComparator(e.target.value as McuAudioComparator)}
              className="w-1/2 bg-[#141B26] border border-[#2B3647] rounded px-1.5 py-1.5 text-[11px] font-mono text-slate-200 focus:outline-none focus:border-[#00979D]"
            >
              {(Object.keys(COMPARATOR_LABELS) as McuAudioComparator[]).map((c) => (
                <option key={c} value={c}>
                  {COMPARATOR_LABELS[c]}
                </option>
              ))}
            </select>
            <input
              type="text"
              data-testid="ide-audio-threshold-input"
              value={thresholdValue}
              onChange={(e) => setThresholdValue(e.target.value)}
              disabled={comparator === 'change'}
              placeholder="1"
              className="w-1/2 bg-[#141B26] border border-[#2B3647] rounded px-2 py-1.5 text-[11px] font-mono text-slate-100 disabled:opacity-45 focus:outline-none focus:border-[#00979D]"
            />
          </div>
        </div>

        {/* 5. Output Pin & Add Button */}
        <div className="lg:col-span-2 flex items-center gap-1.5">
          <select
            data-testid="ide-audio-output-pin"
            value={outputPin}
            onChange={(e) => setOutputPin(e.target.value)}
            title="MCU Audio Output GPIO Pin"
            className="w-20 bg-[#141B26] border border-[#2B3647] rounded px-1.5 py-1.5 text-[11px] font-mono text-slate-200 focus:outline-none focus:border-[#00979D]"
          >
            <option value="ALL">ALL</option>
            {gpioPins.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <button
            type="button"
            data-testid="ide-audio-add-rule-btn"
            onClick={() => void handleAddRule()}
            className="flex-1 py-1.5 px-2.5 rounded bg-[#00979D] hover:bg-[#00B2B9] text-white text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Map MP3</span>
          </button>
        </div>
      </div>

      {/* Active Mappings List */}
      <div className="space-y-1.5 max-h-36 overflow-y-auto">
        {rules.length === 0 ? (
          <div className="rounded border border-dashed border-[#243044] bg-[#0B101B] px-3 py-3 text-center text-[11px] text-slate-400 font-mono">
            No MP3 register/event mappings configured yet. Select a local MP3 or synth track above and map it to a CPU Register (e.g. R16 == 1), SRAM variable (e.g. beatStep == 4), or Simulation Event.
          </div>
        ) : (
          rules.map((rule) => {
            const liveVal = mediaInterface.resolveMcuSourceValue(
              component,
              simState,
              rule.sourceType,
              rule.targetKey,
              0
            );
            return (
              <div
                key={rule.id}
                data-testid={`ide-audio-rule-row-${rule.id}`}
                className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded border border-[#1F293A] bg-[#0E1522] hover:border-[#2E3C54] font-mono text-[11px]"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Volume2 className="w-3.5 h-3.5 text-[#4FD1C5] shrink-0" />
                  <span className="font-semibold text-slate-100 truncate max-w-[180px]">
                    {rule.trackName}
                  </span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                    {rule.sourceType === 'register' && <Cpu className="w-2.5 h-2.5 inline mr-1" />}
                    {rule.sourceType === 'sram_var' && <Database className="w-2.5 h-2.5 inline mr-1" />}
                    {rule.sourceType === 'sim_event' && <Zap className="w-2.5 h-2.5 inline mr-1" />}
                    {rule.sourceType.toUpperCase()}: {rule.targetKey}{' '}
                    {rule.comparator === 'change'
                      ? 'CHANGED'
                      : `${rule.comparator.toUpperCase()} ${String(rule.thresholdValue)}`}
                  </span>
                  <span className="text-[10px] text-amber-300">
                    Live: {String(liveVal)}
                  </span>
                  <span className="text-[10px] text-slate-400">
                    → Pin {rule.outputPin}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                    Fired {rule.triggerCount}x
                  </span>
                  <button
                    type="button"
                    data-testid={`ide-audio-test-rule-btn-${rule.id}`}
                    onClick={() => handleTestRule(rule)}
                    className="px-2 py-0.5 rounded border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-[10px] font-sans font-medium flex items-center gap-1 cursor-pointer"
                    title="Trigger Web Audio API playback now via Simulation Event Bus"
                  >
                    <Play className="w-2.5 h-2.5" />
                    <span>Trigger Audio</span>
                  </button>
                  <button
                    type="button"
                    data-testid={`ide-audio-delete-rule-btn-${rule.id}`}
                    onClick={() => handleDeleteRule(rule.id)}
                    className="p-1 rounded border border-rose-500/40 bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 cursor-pointer"
                    title="Remove mapping rule"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
