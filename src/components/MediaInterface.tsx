import React, { useEffect, useState } from 'react';
import { Mic, Play, Pause, Radio, Trash2, Upload, Volume2 } from 'lucide-react';
import { CircuitComponent, ComponentSimState } from '../types/circuit';
import {
  mediaInterface,
  MediaTriggerBusEvent,
  MediaTriggerMode,
  simulationEventBus,
} from '../engine/mediaInterface';
import { audioStreamBus, MicPermissionStatus } from '../engine/audioStreamBus';
import { soundFX } from '../utils/sound';

export interface MediaInterfaceProps {
  component: CircuitComponent;
  simState?: ComponentSimState;
  /** Optional MCU GPIO pin list when attached to an Arduino / ESP32 / STM32 / RP2040 board */
  gpioPins?: readonly string[];
  mode?: 'mcu' | 'transducer';
  onUpdateProperty: (id: string, key: string, value: number | string | boolean) => void;
  onUpdateProperties: (
    id: string,
    patch: Record<string, number | string | boolean>
  ) => void;
}

/**
 * Reusable `MediaInterface` component that enables loading external audio files
 * (.mp3, .wav, .ogg) into MCU-controlled or transducer components and integrates
 * directly with the `SimulationEventBus` to trigger playback via the Web Audio API.
 */
export const MediaInterface: React.FC<MediaInterfaceProps> = ({
  component,
  simState,
  gpioPins,
  mode = 'mcu',
  onUpdateProperty,
  onUpdateProperties,
}) => {
  const props = component.properties;
  const trackName = String(props.audio_track_name ?? '').trim();
  const isPlaying = props.audio_playing !== false;
  const micPassthrough = Boolean(props.mic_passthrough);
  const triggerPin = String(props.audio_pin ?? 'ALL');
  const triggerMode = (String(props.audio_trigger_mode ?? 'auto_when_energized') ||
    'auto_when_energized') as MediaTriggerMode;
  const loopEnabled = props.audio_loop !== false;
  const volume = Number(props.audio_volume ?? 0.85);

  const [lastBusTrigger, setLastBusTrigger] = useState<MediaTriggerBusEvent | null>(() => {
    const recent = simulationEventBus
      .getEventHistory('media:trigger')
      .filter(
        (e): e is MediaTriggerBusEvent =>
          e.type === 'media:trigger' &&
          (e.compId === component.id || e.targetCompId === component.id)
      );
    return recent.length > 0 ? recent[recent.length - 1] : null;
  });

  const [micPermission, setMicPermission] = useState<{
    status: MicPermissionStatus;
    error: string | null;
  }>(() => audioStreamBus.getMicPermissionStatus());

  useEffect(() => {
    const unsub = simulationEventBus.on('media:trigger', (evt) => {
      if (evt.compId === component.id || evt.targetCompId === component.id) {
        setLastBusTrigger(evt);
      }
    });
    const unsubPerm = audioStreamBus.onPermissionChange((status, error) => {
      setMicPermission({ status, error });
    });
    return () => {
      unsub();
      unsubPerm();
    };
  }, [component.id]);

  const trackMeta = mediaInterface.getTrack(component.id);
  const statusBadge = micPassthrough
    ? 'LIVE MIC STREAM'
    : trackName
      ? isPlaying
        ? 'MP3 ARMED'
        : 'MP3 PAUSED'
      : simState?.audioMode === 'mp3'
        ? 'STREAMING MP3'
        : simState?.audioMode === 'mic'
          ? 'LIVE MIC ON'
          : 'IDLE';

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const meta = await soundFX.loadComponentAudioFile(component.id, file);
    mediaInterface.configurePinTrigger(component.id, {
      triggerMode,
      triggerPin,
      loop: loopEnabled,
      volume,
    });
    onUpdateProperties(component.id, {
      audio_track_name: meta.trackName,
      audio_duration_s: meta.durationSec,
      audio_playing: true,
    });
  };

  const handleManualBusTrigger = () => {
    const nextAction = isPlaying ? 'play' : 'resume';
    mediaInterface.triggerPlayback(component.id, nextAction, 0, component.id);
    if (!isPlaying) {
      onUpdateProperty(component.id, 'audio_playing', true);
    }
  };

  return (
    <div
      data-testid="media-interface-panel"
      className="rounded border border-indigo-500/35 bg-indigo-950/25 p-2.5 space-y-2"
    >
      <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-indigo-300">
        <span className="flex items-center gap-1">
          <Volume2 className="w-3.5 h-3.5 text-indigo-400" />
          <span>
            {mode === 'mcu'
              ? 'MediaInterface · MCU Audio & Event Bus'
              : 'MediaInterface · Speaker Audio & Mic'}
          </span>
        </span>
        <span
          data-testid="media-interface-status-badge"
          className="font-mono text-[9px] px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-200 border border-indigo-500/30"
        >
          {statusBadge}
        </span>
      </div>

      {mode === 'mcu' && gpioPins && gpioPins.length > 0 && (
        <div className="grid grid-cols-2 gap-1.5">
          <div className="space-y-0.5">
            <label className="block text-[10px] text-[var(--fs-text-3)]">
              Audio Output Pin
            </label>
            <select
              data-testid="mcu-audio-pin-select"
              value={triggerPin}
              onChange={(e) => {
                const pin = e.target.value;
                mediaInterface.configurePinTrigger(component.id, { triggerPin: pin });
                onUpdateProperty(component.id, 'audio_pin', pin);
              }}
              className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-1 text-[11px] font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
            >
              <option value="ALL">Auto (Any Wired GPIO)</option>
              {gpioPins.map((p) => (
                <option key={p} value={p}>
                  Pin {p}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-0.5">
            <label className="block text-[10px] text-[var(--fs-text-3)]">
              Event Bus Trigger
            </label>
            <select
              data-testid="media-trigger-mode-select"
              value={triggerMode}
              onChange={(e) => {
                const nextMode = e.target.value as MediaTriggerMode;
                mediaInterface.configurePinTrigger(component.id, { triggerMode: nextMode });
                onUpdateProperty(component.id, 'audio_trigger_mode', nextMode);
              }}
              className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-1 text-[11px] font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
            >
              <option value="auto_when_energized">Auto When Energized</option>
              <option value="pin_high">GPIO Pin HIGH Gate</option>
              <option value="rising_edge">GPIO Rising Edge</option>
              <option value="serial_cmd">UART Serial (AUDIO:PLAY)</option>
            </select>
          </div>
        </div>
      )}

      <label
        data-testid="upload-mp3-btn"
        className="w-full py-1.5 px-2.5 rounded border border-indigo-500/45 bg-indigo-500/20 hover:bg-indigo-500/30 text-xs font-medium text-indigo-200 flex items-center justify-center gap-1.5 cursor-pointer"
      >
        <Upload className="w-3.5 h-3.5" />
        <span className="truncate">
          {trackName
            ? `MP3: ${trackName}`
            : mode === 'mcu'
              ? 'Upload MP3 / WAV to Arduino'
              : 'Upload MP3 / WAV Audio'}
        </span>
        <input
          type="file"
          data-testid="upload-mp3-input"
          accept="audio/*,.mp3,.wav,.ogg"
          className="hidden"
          onChange={handleFileUpload}
        />
      </label>

      {!trackName && (
        <div className="text-[10px] text-[var(--fs-text-3)] leading-snug px-0.5">
          Load a local <span className="font-mono text-indigo-300">.mp3 / .wav / .ogg</span> song here, or use the Live Mic button below.
        </div>
      )}

      {Boolean(trackName) && (
        <div className="space-y-1.5">
          {trackMeta && (
            <div className="flex items-center justify-between text-[10px] font-mono text-[var(--fs-text-3)] px-1">
              <span>
                {trackMeta.durationSec > 0 ? `${trackMeta.durationSec.toFixed(1)}s` : 'PCM'} ·{' '}
                {trackMeta.sampleRateHz ?? 44100}Hz
              </span>
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="media-loop-checkbox"
                  checked={loopEnabled}
                  onChange={(e) => {
                    mediaInterface.configurePinTrigger(component.id, { loop: e.target.checked });
                    onUpdateProperty(component.id, 'audio_loop', e.target.checked);
                  }}
                />
                <span>Loop</span>
              </label>
            </div>
          )}

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="preview-mp3-btn"
              onClick={() => soundFX.playComponentAudioPreview(component.id)}
              className="flex-1 py-1 px-2 rounded border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-[11px] font-medium text-emerald-300 flex items-center justify-center gap-1 cursor-pointer"
            >
              <Play className="w-3 h-3" />
              <span>Preview</span>
            </button>

            <button
              type="button"
              data-testid="media-bus-trigger-btn"
              onClick={handleManualBusTrigger}
              className="py-1 px-2 rounded border border-indigo-500/40 bg-indigo-500/15 hover:bg-indigo-500/25 text-[11px] font-medium text-indigo-200 flex items-center gap-1 cursor-pointer"
              title="Dispatch media:trigger play event on the Simulation Event Bus"
            >
              <Radio className="w-3 h-3" />
              <span>Bus Trigger</span>
            </button>

            <button
              type="button"
              data-testid="toggle-mp3-play-btn"
              onClick={() => {
                const nextPlaying = props.audio_playing === false;
                mediaInterface.triggerPlayback(
                  component.id,
                  nextPlaying ? 'resume' : 'pause',
                  0,
                  component.id
                );
                onUpdateProperty(component.id, 'audio_playing', nextPlaying);
              }}
              className="py-1 px-2 rounded border border-sky-500/40 bg-sky-500/15 hover:bg-sky-500/25 text-[11px] font-medium text-sky-300 flex items-center gap-1 cursor-pointer"
            >
              <Pause className="w-3 h-3" />
              <span>{props.audio_playing === false ? 'Resume' : 'Pause'}</span>
            </button>

            <button
              type="button"
              data-testid="clear-mp3-btn"
              onClick={() => {
                soundFX.clearComponentAudioFile(component.id);
                onUpdateProperties(component.id, {
                  audio_track_name: '',
                  audio_playing: false,
                });
              }}
              className="py-1 px-2 rounded border border-rose-500/40 bg-rose-500/15 hover:bg-rose-500/25 text-[11px] font-medium text-rose-300 flex items-center gap-1 cursor-pointer"
              title="Unload audio file"
            >
              <Trash2 className="w-3 h-3" />
              <span>Clear</span>
            </button>
          </div>
        </div>
      )}

      <button
        type="button"
        data-testid={mode === 'mcu' ? 'mcu-live-mic-toggle-btn' : 'speaker-live-mic-toggle-btn'}
        onClick={async () => {
          const next = !micPassthrough;
          if (next) {
            const res = await soundFX.startLiveMicrophone(component.id);
            if (!res.active) {
              onUpdateProperty(component.id, 'mic_passthrough', false);
              return;
            }
          } else {
            soundFX.stopLiveMicrophone(component.id);
          }
          simulationEventBus.emit({
            type: 'media:mic-stream',
            compId: component.id,
            active: next,
            levelDb: soundFX.getLiveMicrophoneLevelDb(),
            simTimeSec: 0,
          });
          onUpdateProperty(component.id, 'mic_passthrough', next);
        }}
        className={`w-full py-1.5 px-2.5 rounded border text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
          micPassthrough
            ? 'border-rose-500/60 bg-rose-500/25 text-rose-200'
            : 'border-sky-500/40 bg-sky-500/15 hover:bg-sky-500/25 text-sky-200'
        }`}
      >
        <Mic className="w-3.5 h-3.5" />
        <span>
          {micPassthrough
            ? mode === 'mcu'
              ? 'Stop Mic → Speaker Passthrough'
              : 'Stop Live Mic → Speaker'
            : mode === 'mcu'
              ? 'Talk to Mic → Output via Arduino Pin'
              : 'Talk to Mic → Stream to Speaker'}
        </span>
      </button>

      {(micPermission.status === 'denied' || micPermission.status === 'unavailable') && (
        <div
          data-testid="media-mic-permission-error"
          className="text-[10px] rounded border border-rose-500/40 bg-rose-500/15 px-2 py-1 text-rose-200 leading-snug"
        >
          {micPermission.error ?? 'Microphone access was blocked by the browser.'}
        </div>
      )}

      {lastBusTrigger && (
        <div
          data-testid="media-bus-event-badge"
          className="text-[9.5px] font-mono text-indigo-300/90 bg-indigo-950/50 border border-indigo-500/25 rounded px-2 py-1 flex items-center justify-between"
        >
          <span className="truncate">
            BUS [{lastBusTrigger.action.toUpperCase()}] {lastBusTrigger.trackName} (
            {lastBusTrigger.reason})
          </span>
          <span className="text-indigo-400 shrink-0 ml-1">
            Pin {lastBusTrigger.pin}
          </span>
        </div>
      )}
    </div>
  );
};
