import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Cpu,
  Download,
  Maximize2,
  Minimize2,
  Play,
  Square,
  Video,
  VideoOff,
  X,
  Zap,
} from 'lucide-react';
import {
  CameraBusState,
  CameraPermissionStatus,
  cameraStreamBus,
} from '../engine/cameraStreamBus';

export interface CapturedCamFrame {
  id: string;
  frameSeq: number;
  timestamp: string;
  resolution: 'UXGA (1600x1200)' | 'SVGA (800x600)' | 'VGA (640x480)' | 'CIF (400x296)';
  detectedObject: string;
  confidencePct: number;
  flashEnabled: boolean;
  jpegSizeKb: number;
  /** Real JPEG data URL captured from PC webcam (or color-bar test pattern) */
  dataUrl?: string;
}

export interface Esp32CamStreamController {
  cameraStatus: CameraPermissionStatus;
  cameraError: string | null;
  deviceLabel: string;
  deviceId: string;
  devices: CameraBusState['devices'];
  streaming: boolean;
  setStreaming: React.Dispatch<React.SetStateAction<boolean>>;
  resolution: CapturedCamFrame['resolution'];
  setResolution: React.Dispatch<React.SetStateAction<CapturedCamFrame['resolution']>>;
  flashLed: boolean;
  setFlashLed: React.Dispatch<React.SetStateAction<boolean>>;
  oledMonoMode: boolean;
  setOledMonoMode: React.Dispatch<React.SetStateAction<boolean>>;
  testPattern: boolean;
  setTestPattern: React.Dispatch<React.SetStateAction<boolean>>;
  fps: number;
  frameSeq: number;
  brightnessPct: number;
  motionPct: number;
  capturedFrames: CapturedCamFrame[];
  startPcCamera: (deviceId?: string) => Promise<boolean>;
  stopPcCamera: () => void;
  captureImage: () => CapturedCamFrame | null;
}

function getResolutionDims(res: CapturedCamFrame['resolution']): [number, number] {
  switch (res) {
    case 'UXGA (1600x1200)':
      return [1280, 960];
    case 'SVGA (800x600)':
      return [800, 600];
    case 'VGA (640x480)':
      return [640, 480];
    case 'CIF (400x296)':
      return [400, 296];
  }
}

export function useEsp32CamStream(
  active: boolean,
  _simRunning: boolean,
  onCaptureFrame?: (frame: CapturedCamFrame) => void
): Esp32CamStreamController {
  const [busState, setBusState] = useState<CameraBusState>(() => cameraStreamBus.getState());
  const [streaming, setStreaming] = useState(true);
  const [resolution, setResolution] = useState<CapturedCamFrame['resolution']>('VGA (640x480)');
  const [flashLed, setFlashLed] = useState(false);
  const [oledMonoMode, setOledMonoMode] = useState(false);
  const [testPattern, setTestPattern] = useState(false);
  const [capturedFrames, setCapturedFrames] = useState<CapturedCamFrame[]>([]);

  useEffect(() => {
    if (!active) return;
    setBusState(cameraStreamBus.getState());
    return cameraStreamBus.subscribe(setBusState);
  }, [active]);

  const startPcCamera = useCallback(async (deviceId?: string) => {
    setTestPattern(false);
    setStreaming(true);
    return cameraStreamBus.startCamera(deviceId);
  }, []);

  const stopPcCamera = useCallback(() => {
    cameraStreamBus.stopCamera();
  }, []);

  const captureImage = useCallback((): CapturedCamFrame | null => {
    const [rw, rh] = getResolutionDims(resolution);
    const snap = cameraStreamBus.captureSnapshot(rw, rh, flashLed);
    const seq = Math.max(1, busState.frameSeq || capturedFrames.length + 1);
    const label =
      busState.status === 'live'
        ? `PC Camera · Motion ${busState.motionPct}%`
        : testPattern
          ? 'OV2640 Color Bar Calibration'
          : 'Camera Standby Frame';

    const frame: CapturedCamFrame = {
      id: `cap_${Date.now()}_${seq}`,
      frameSeq: seq,
      timestamp: new Date().toLocaleTimeString(),
      resolution,
      detectedObject: label,
      confidencePct: busState.status === 'live' ? Math.max(50, 100 - Math.round(busState.motionPct * 0.2)) : 100,
      flashEnabled: flashLed,
      jpegSizeKb: snap?.jpegSizeKb ?? 48,
      dataUrl: snap?.dataUrl,
    };
    setCapturedFrames((prev) => [frame, ...prev.slice(0, 7)]);
    onCaptureFrame?.(frame);
    return frame;
  }, [resolution, flashLed, busState, testPattern, capturedFrames.length, onCaptureFrame]);

  return {
    cameraStatus: busState.status,
    cameraError: busState.error,
    deviceLabel: busState.deviceLabel,
    deviceId: busState.deviceId,
    devices: busState.devices,
    streaming,
    setStreaming,
    resolution,
    setResolution,
    flashLed,
    setFlashLed,
    oledMonoMode,
    setOledMonoMode,
    testPattern,
    setTestPattern,
    fps: busState.status === 'live' ? busState.fps || 30 : 0,
    frameSeq: busState.frameSeq,
    brightnessPct: busState.brightnessPct,
    motionPct: busState.motionPct,
    capturedFrames,
    startPcCamera,
    stopPcCamera,
    captureImage,
  };
}

/**
 * Renders the live PC webcam stream (or standard SMPTE OV2640 color bars / clean standby screen)
 * to a canvas element. Never draws fake hydraulic cylinders.
 */
export function renderEsp32CamFrameToCanvas(
  canvas: HTMLCanvasElement,
  opts: {
    video: HTMLVideoElement | null;
    cameraLive: boolean;
    flashLed: boolean;
    streaming: boolean;
    oledMonoMode?: boolean;
    testPattern?: boolean;
  }
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;

  if (opts.cameraLive && opts.video && opts.video.readyState >= 2 && opts.video.videoWidth > 0) {
    ctx.save();
    if (opts.oledMonoMode) {
      ctx.filter = opts.flashLed
        ? 'grayscale(1) contrast(2.2) brightness(1.25)'
        : 'grayscale(1) contrast(2.0) brightness(1.05)';
    } else if (opts.flashLed) {
      ctx.filter = 'brightness(1.28) contrast(1.06)';
    }
    // Cover-fit crop so webcam fills cleanly without stretching
    const vw = opts.video.videoWidth;
    const vh = opts.video.videoHeight;
    const scale = Math.max(w / vw, h / vh);
    const dw = vw * scale;
    const dh = vh * scale;
    ctx.drawImage(opts.video, (w - dw) / 2, (h - dh) / 2, dw, dh);
    ctx.restore();

    if (opts.oledMonoMode) {
      // Subtle SSD1306 cyan tint
      ctx.fillStyle = 'rgba(14, 165, 233, 0.22)';
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'source-over';
    }

    if (!opts.streaming) {
      ctx.fillStyle = 'rgba(2, 6, 23, 0.55)';
      ctx.fillRect(0, 0, w, h);
    }
    return;
  }

  if (opts.testPattern) {
    // Authentic OV2640 SMPTE Color Bar Calibration Pattern (hardware register 0x70 test bar)
    const bars = ['#e2e8f0', '#facc15', '#22d3ee', '#4ade80', '#e879f9', '#f87171', '#3b82f6'];
    const bw = w / bars.length;
    bars.forEach((col, i) => {
      ctx.fillStyle = col;
      ctx.fillRect(i * bw, 0, bw + 1, h * 0.78);
    });
    const bottom = ['#1e3a8a', '#0f172a', '#701a75', '#0f172a', '#0e7490', '#0f172a', '#f8fafc'];
    bottom.forEach((col, i) => {
      ctx.fillStyle = col;
      ctx.fillRect(i * bw, h * 0.78, bw + 1, h * 0.22);
    });
    return;
  }

  // Clean dark OV2640 optical sensor standby background (no fake objects)
  const bg = ctx.createRadialGradient(w * 0.5, h * 0.5, 4, w * 0.5, h * 0.5, Math.max(w, h) * 0.65);
  bg.addColorStop(0, '#0f172a');
  bg.addColorStop(1, '#050911');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Clean subtle corner viewfinder brackets
  ctx.strokeStyle = 'rgba(45, 212, 191, 0.35)';
  ctx.lineWidth = 1.4;
  const m = 12;
  const l = 12;
  ctx.beginPath();
  ctx.moveTo(m, m + l); ctx.lineTo(m, m); ctx.lineTo(m + l, m);
  ctx.moveTo(w - m - l, m); ctx.lineTo(w - m, m); ctx.lineTo(w - m, m + l);
  ctx.moveTo(m, h - m - l); ctx.lineTo(m, h - m); ctx.lineTo(m + l, h - m);
  ctx.moveTo(w - m - l, h - m); ctx.lineTo(w - m, h - m); ctx.lineTo(w - m, h - m - l);
  ctx.stroke();
}

export const Esp32CamStreamCanvas: React.FC<{
  cameraLive: boolean;
  flashLed: boolean;
  streaming: boolean;
  oledMonoMode?: boolean;
  testPattern?: boolean;
  width?: number;
  height?: number;
  className?: string;
}> = ({
  cameraLive,
  flashLed,
  streaming,
  oledMonoMode = false,
  testPattern = false,
  width = 320,
  height = 180,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let rafId = 0;
    let mounted = true;

    const drawLoop = () => {
      if (!mounted) return;
      if (canvasRef.current) {
        renderEsp32CamFrameToCanvas(canvasRef.current, {
          video: cameraStreamBus.getVideoElement(),
          cameraLive,
          flashLed,
          streaming,
          oledMonoMode,
          testPattern,
        });
      }
      if (cameraLive && streaming) {
        rafId = window.requestAnimationFrame(drawLoop);
      }
    };

    drawLoop();
    return () => {
      mounted = false;
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [cameraLive, flashLed, streaming, oledMonoMode, testPattern]);

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      className={className}
    />
  );
};

interface Esp32CamPreviewThumbnailProps {
  stream: Esp32CamStreamController;
  simRunning: boolean;
  expanded: boolean;
  onToggleExpand: () => void;
  title?: string;
  onOpenHardwareLab?: () => void;
  onMinimize?: () => void;
}

/**
 * Compact live 'ESP32-CAM Vision' preview window docked on the 2D/3D canvas
 * or Hardware Lab, streaming directly from the user's real PC webcam.
 */
export const Esp32CamPreviewThumbnail: React.FC<Esp32CamPreviewThumbnailProps> = ({
  stream,
  simRunning,
  expanded,
  onToggleExpand,
  title = 'ESP32-CAM Vision',
  onOpenHardwareLab,
  onMinimize,
}) => {
  const isLive = stream.cameraStatus === 'live';

  return (
    <div
      data-testid="esp32-cam-preview-thumbnail"
      className="rounded-md border border-teal-500/50 bg-[#08101a]/95 shadow-xl overflow-hidden w-[256px] text-[10px] font-mono text-slate-100 backdrop-blur-sm"
    >
      <div className="px-2 py-1 bg-[#0e1a28] border-b border-slate-800 flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              isLive ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'
            }`}
          />
          <span className="font-bold text-teal-200 truncate">{title}</span>
          {isLive && (
            <span className="text-[9px] text-emerald-300 shrink-0">{stream.fps} FPS</span>
          )}
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          {isLive && (
            <>
              <button
                type="button"
                onClick={() => stream.setFlashLed((v) => !v)}
                title="Toggle GPIO4 Flash LED"
                className={`p-0.5 rounded cursor-pointer ${
                  stream.flashLed
                    ? 'bg-amber-500/30 text-amber-300'
                    : 'hover:bg-slate-700/70 text-slate-300'
                }`}
              >
                <Zap className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => stream.captureImage()}
                title="Capture Snapshot"
                className="p-0.5 rounded hover:bg-teal-500/20 text-teal-300 cursor-pointer"
              >
                <Camera className="w-3 h-3" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onToggleExpand}
            title={expanded ? 'Compact view' : 'Expand ESP32-CAM Vision'}
            className="p-0.5 rounded hover:bg-slate-700/70 text-slate-300 cursor-pointer"
          >
            {expanded ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
          </button>
          {onMinimize && (
            <button
              type="button"
              onClick={onMinimize}
              title="Minimize"
              className="p-0.5 rounded hover:bg-slate-700/70 text-slate-400 hover:text-slate-200 cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      <div className="relative h-[136px] bg-black">
        <Esp32CamStreamCanvas
          cameraLive={isLive}
          flashLed={stream.flashLed}
          streaming={stream.streaming}
          oledMonoMode={stream.oledMonoMode}
          testPattern={stream.testPattern}
          width={256}
          height={136}
          className="w-full h-full block"
        />

        {!isLive && !stream.testPattern && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-3 text-center">
            <Video className="w-5 h-5 text-teal-400 opacity-85" />
            <div className="text-[10px] text-slate-300 leading-tight">
              {stream.cameraStatus === 'requesting'
                ? 'Requesting PC webcam...'
                : stream.cameraError || 'Uses your PC webcam as a simulated camera source; OV2640 sensor hardware is not emulated.'}
            </div>
            <button
              type="button"
              onClick={() => void stream.startPcCamera()}
              disabled={stream.cameraStatus === 'requesting'}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-[10px] font-semibold cursor-pointer shadow"
            >
              <Camera className="w-3 h-3" />
              <span>Enable PC Camera</span>
            </button>
          </div>
        )}

        {isLive && (
          <>
            <div className="absolute top-1 left-1.5 px-1.5 py-0.5 rounded bg-black/70 text-[8.5px] text-teal-200">
              OV2640 · PC CAM {simRunning ? '· OLED SYNC' : ''}
            </div>
            {stream.flashLed && (
              <div className="absolute top-1 right-1.5 px-1 py-0.5 rounded bg-amber-500/85 text-[8.5px] font-bold text-slate-950">
                FLASH
              </div>
            )}
            <div className="absolute bottom-1 left-1.5 right-1.5 flex items-center justify-between px-1.5 py-0.5 rounded bg-black/75 text-[8.5px]">
              <span className="text-emerald-300 truncate">
                Luma {stream.brightnessPct}% · Motion {stream.motionPct}%
              </span>
              <button
                type="button"
                onClick={stream.stopPcCamera}
                className="text-rose-300 hover:underline shrink-0 ml-1 cursor-pointer"
              >
                Stop
              </button>
            </div>
          </>
        )}
      </div>

      {onOpenHardwareLab && (
        <div className="px-2 py-1 bg-[#0b1522] border-t border-slate-800/90 flex items-center justify-between gap-1">
          <button
            type="button"
            onClick={onToggleExpand}
            className="text-[9.5px] text-teal-300 hover:text-teal-200 hover:underline cursor-pointer"
          >
            {expanded ? 'Compact' : 'Full Camera Panel'}
          </button>
          <button
            type="button"
            onClick={onOpenHardwareLab}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-teal-600/20 hover:bg-teal-600/35 border border-teal-500/40 text-[9.5px] text-teal-200 cursor-pointer"
          >
            <Cpu className="w-2.5 h-2.5" />
            <span>Hardware Lab</span>
          </button>
        </div>
      )}
    </div>
  );
};

interface Esp32CamSimulatorProps {
  mcuName: string;
  simRunning: boolean;
  stream?: Esp32CamStreamController;
  onCaptureFrame?: (frame: CapturedCamFrame) => void;
  onCollapse?: () => void;
  onOpenHardwareLab?: () => void;
  embedded?: boolean;
}

export const Esp32CamSimulator: React.FC<Esp32CamSimulatorProps> = ({
  mcuName,
  simRunning,
  stream: externalStream,
  onCaptureFrame,
  onCollapse,
  onOpenHardwareLab,
  embedded = false,
}) => {
  const internalStream = useEsp32CamStream(!externalStream, simRunning, onCaptureFrame);
  const stream = externalStream ?? internalStream;
  const isLive = stream.cameraStatus === 'live';

  return (
    <div
      className={`${
        embedded
          ? 'flex-1 min-h-0 flex flex-col p-4 gap-3 overflow-y-auto bg-[var(--fs-bg)]'
          : 'mx-3 mt-2.5 rounded-lg border border-teal-500/45 bg-[#0b131e] p-3 shadow-2xl space-y-2.5 shrink-0'
      } text-xs text-slate-100`}
    >
      {/* Clean Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5 shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="p-1.5 rounded bg-teal-500/15 border border-teal-500/35 text-teal-300">
            <Camera className="w-4 h-4" />
          </div>
          <div>
            <div className="font-semibold text-white flex items-center gap-2">
              <span>ESP32-CAM Real PC Camera (OV2640)</span>
              <span
                className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                  isLive
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                    : 'bg-slate-800 text-slate-400 border-slate-700'
                }`}
              >
                {isLive ? `LIVE · ${stream.fps} FPS` : 'STANDBY'}
              </span>
            </div>
            <div className="text-[10.5px] font-mono text-slate-400">
              {mcuName} · {isLive ? stream.deviceLabel : 'Connect your PC webcam to stream live video & feed SSD1306 OLED'}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {stream.devices.length > 1 && (
            <select
              aria-label="Select PC Camera Device"
              value={stream.deviceId}
              onChange={(e) => void stream.startPcCamera(e.target.value)}
              className="max-w-[160px] bg-[#141c29] border border-slate-700 rounded px-2 py-1 text-[11px] text-slate-200 truncate"
            >
              {stream.devices.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label}
                </option>
              ))}
            </select>
          )}

          {isLive ? (
            <button
              type="button"
              onClick={stream.stopPcCamera}
              className="flex items-center gap-1 px-2.5 py-1 rounded border border-rose-500/50 bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 text-[11px] font-medium cursor-pointer"
            >
              <VideoOff className="w-3.5 h-3.5" />
              <span>Stop Camera</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void stream.startPcCamera()}
              disabled={stream.cameraStatus === 'requesting'}
              className="flex items-center gap-1.5 px-3 py-1 rounded bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-[11px] font-semibold cursor-pointer"
            >
              <Video className="w-3.5 h-3.5" />
              <span>{stream.cameraStatus === 'requesting' ? 'Connecting...' : 'Start PC Camera'}</span>
            </button>
          )}

          <select
            aria-label="OV2640 Capture Resolution"
            value={stream.resolution}
            onChange={(e) =>
              stream.setResolution(e.target.value as CapturedCamFrame['resolution'])
            }
            className="bg-[#141c29] border border-slate-700 rounded px-2 py-1 text-[11px] font-mono text-slate-200"
          >
            <option value="UXGA (1600x1200)">UXGA (1600x1200)</option>
            <option value="SVGA (800x600)">SVGA (800x600)</option>
            <option value="VGA (640x480)">VGA (640x480)</option>
            <option value="CIF (400x296)">CIF (400x296)</option>
          </select>

          <button
            type="button"
            onClick={() => stream.setOledMonoMode((v) => !v)}
            className={`px-2 py-1 rounded border text-[11px] font-mono transition-colors cursor-pointer ${
              stream.oledMonoMode
                ? 'bg-sky-500/25 border-sky-400 text-sky-200'
                : 'bg-[#141c29] border-slate-700 text-slate-300 hover:text-white'
            }`}
            title="Preview 1-bit monochrome view sent to SSD1306 OLED"
          >
            {stream.oledMonoMode ? 'OLED 1-Bit' : 'Color'}
          </button>

          <button
            type="button"
            onClick={() => stream.setFlashLed((v) => !v)}
            className={`flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium transition-colors cursor-pointer ${
              stream.flashLed
                ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                : 'bg-[#141c29] border-slate-700 text-slate-300 hover:text-white'
            }`}
            title="Toggle GPIO4 Flash LED Exposure Boost"
          >
            <Zap className="w-3 h-3" />
            <span>Flash {stream.flashLed ? 'ON' : 'OFF'}</span>
          </button>

          {isLive && (
            <button
              type="button"
              onClick={() => stream.setStreaming((s) => !s)}
              className="flex items-center gap-1 px-2 py-1 rounded border border-slate-700 bg-[#141c29] hover:bg-slate-800 text-[11px] text-slate-200 cursor-pointer"
            >
              {stream.streaming ? <Square className="w-3 h-3 text-rose-400" /> : <Play className="w-3 h-3 text-emerald-400" />}
              <span>{stream.streaming ? 'Pause' : 'Resume'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => stream.captureImage()}
            disabled={!isLive && !stream.testPattern}
            className="flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-[11px] font-semibold cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" />
            <span>Snapshot</span>
          </button>

          {onOpenHardwareLab && (
            <button
              type="button"
              onClick={onOpenHardwareLab}
              className="flex items-center gap-1 px-2 py-1 rounded border border-teal-500/45 bg-teal-500/15 hover:bg-teal-500/25 text-teal-200 text-[11px] font-medium cursor-pointer"
            >
              <Cpu className="w-3 h-3" />
              <span>Hardware Lab</span>
            </button>
          )}

          {onCollapse && (
            <button
              type="button"
              onClick={onCollapse}
              title="Compact ESP32-CAM preview"
              className="p-1 rounded border border-slate-700 bg-[#141c29] hover:bg-slate-800 text-slate-300 cursor-pointer"
            >
              <Minimize2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Main Viewport & Captured Snapshots */}
      <div className={`grid grid-cols-1 md:grid-cols-12 gap-3 items-stretch ${embedded ? 'flex-1 min-h-0' : ''}`}>
        {/* Live Camera Feed */}
        <div
          className={`md:col-span-8 relative rounded-lg border overflow-hidden ${
            embedded ? 'min-h-[280px]' : 'min-h-[200px]'
          } flex flex-col justify-between bg-black font-mono ${
            stream.flashLed ? 'border-amber-400/70' : 'border-slate-700/80'
          }`}
        >
          <Esp32CamStreamCanvas
            cameraLive={isLive}
            flashLed={stream.flashLed}
            streaming={stream.streaming}
            oledMonoMode={stream.oledMonoMode}
            testPattern={stream.testPattern}
            width={640}
            height={360}
            className="absolute inset-0 w-full h-full object-cover"
          />

          {!isLive && !stream.testPattern && (
            <div className="relative z-10 flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center">
              <div className="w-12 h-12 rounded-full bg-slate-900/90 border border-teal-500/40 flex items-center justify-center text-teal-300">
                {stream.cameraStatus === 'denied' || stream.cameraStatus === 'unavailable' ? (
                  <CameraOff className="w-6 h-6 text-amber-400" />
                ) : (
                  <Camera className="w-6 h-6" />
                )}
              </div>
              <div className="space-y-1 max-w-sm">
                <div className="text-sm font-semibold text-white font-sans">
                  Connect Your PC Webcam to ESP32-CAM
                </div>
                <p className="text-[11px] text-slate-400 font-sans leading-relaxed">
                  {stream.cameraError ||
                    'The PC webcam acts as a simulated camera source. When the circuit is running, its low-resolution monochrome preview appears on connected SSD1306 OLED displays. This does not emulate OV2640 sensor hardware.'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void stream.startPcCamera()}
                  disabled={stream.cameraStatus === 'requesting'}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-md bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-sans font-semibold cursor-pointer shadow"
                >
                  <Video className="w-3.5 h-3.5" />
                  <span>{stream.cameraStatus === 'requesting' ? 'Requesting Permission...' : 'Start PC Camera'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => stream.setTestPattern(true)}
                  className="px-3 py-1.5 rounded-md border border-slate-700 bg-slate-900/90 hover:bg-slate-800 text-slate-300 text-xs font-sans cursor-pointer"
                >
                  OV2640 Color Bars
                </button>
              </div>
            </div>
          )}

          {(isLive || stream.testPattern) && (
            <>
              <div className="relative z-10 m-2 flex items-center justify-between text-[10px] text-teal-200 bg-black/60 backdrop-blur-xs rounded px-2 py-1">
                <span>
                  {isLive ? `PC WEBCAM · ${stream.deviceLabel}` : 'OV2640 REGISTER 0x70 COLOR BARS'}
                </span>
                <span>
                  Frame #{stream.frameSeq} · {stream.resolution}
                </span>
              </div>
              <div className="relative z-10 m-2 flex items-center justify-between text-[10px] text-slate-200 bg-black/60 backdrop-blur-xs rounded px-2 py-1">
                <span>
                  Brightness: {stream.brightnessPct}% · Motion: {stream.motionPct}%
                </span>
                <span className="text-emerald-300">
                  {simRunning ? 'Streaming to SSD1306 OLED' : 'OV2640 Active'}
                </span>
              </div>
            </>
          )}
        </div>

        {/* Real Captured Snapshots Gallery */}
        <div className="md:col-span-4 rounded-lg border border-slate-800 bg-[#070c14] p-3 flex flex-col">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-300 mb-2">
            <span>Snapshots ({stream.capturedFrames.length})</span>
            <span className="text-[10px] font-mono text-teal-400">/sdcard/DCIM</span>
          </div>

          {stream.capturedFrames.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-center text-[11px] text-slate-500 py-6 px-3">
              Start your PC Camera and click Snapshot to capture real JPEG images from the ESP32-CAM.
            </div>
          ) : (
            <div className="space-y-2 overflow-y-auto pr-1 max-h-[260px]">
              {stream.capturedFrames.map((f) => (
                <div
                  key={f.id}
                  className="flex items-center gap-2 p-1.5 rounded bg-[#101824] border border-slate-800 text-[10px] font-mono"
                >
                  {f.dataUrl && (
                    <img
                      src={f.dataUrl}
                      alt={`Snapshot ${f.frameSeq}`}
                      className="w-12 h-9 rounded object-cover border border-slate-700 shrink-0"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-teal-300 font-semibold truncate">
                      IMG_{String(f.frameSeq).padStart(4, '0')}.JPG ({f.jpegSizeKb} KB)
                    </div>
                    <div className="text-slate-400 truncate">
                      {f.timestamp} · {f.resolution.split(' ')[0]}
                    </div>
                  </div>
                  {f.dataUrl && (
                    <a
                      href={f.dataUrl}
                      download={`ESP32CAM_${String(f.frameSeq).padStart(4, '0')}.jpg`}
                      title="Download JPEG"
                      className="p-1 rounded hover:bg-slate-700 text-slate-300 shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/**
 * Self-contained floating ESP32-CAM Vision live monitor docked directly on the
 * main 2D/3D circuit workspace whenever an esp32_cam board is in the circuit.
 */
export const Esp32CamCanvasOverlay: React.FC<{
  mcuName: string;
  simRunning: boolean;
  flashActiveFromCircuit?: boolean;
  onOpenHardwareLab?: () => void;
}> = React.memo(({ mcuName, simRunning, flashActiveFromCircuit, onOpenHardwareLab }) => {
  const [mode, setMode] = useState<'compact' | 'expanded' | 'collapsed'>('compact');
  const stream = useEsp32CamStream(mode !== 'collapsed', simRunning);
  const effectiveStream: Esp32CamStreamController =
    flashActiveFromCircuit && !stream.flashLed
      ? { ...stream, flashLed: true }
      : stream;

  if (mode === 'collapsed') {
    return (
      <div className="absolute bottom-3 right-3 z-20">
        <button
          type="button"
          data-testid="esp32-cam-vision-reopen-btn"
          onClick={() => setMode('compact')}
          className="flex items-center gap-2 px-3 py-1.5 rounded-md border border-teal-500/60 bg-[#08101a]/95 hover:bg-[#0e1a28] text-teal-200 text-xs font-mono font-semibold shadow-lg cursor-pointer"
        >
          <span
            className={`w-2 h-2 rounded-full ${
              stream.cameraStatus === 'live' ? 'bg-emerald-400 animate-pulse' : 'bg-slate-400'
            }`}
          />
          <Camera className="w-3.5 h-3.5 text-teal-300" />
          <span>ESP32-CAM Vision</span>
        </button>
      </div>
    );
  }

  if (mode === 'expanded') {
    return (
      <div
        data-testid="esp32-cam-vision-expanded"
        className="absolute bottom-3 right-3 left-3 max-w-[820px] ml-auto z-20"
      >
        <Esp32CamSimulator
          mcuName={mcuName}
          simRunning={simRunning}
          stream={effectiveStream}
          onCollapse={() => setMode('compact')}
          onOpenHardwareLab={onOpenHardwareLab}
        />
      </div>
    );
  }

  return (
    <div className="absolute bottom-3 right-3 z-20">
      <Esp32CamPreviewThumbnail
        stream={effectiveStream}
        simRunning={simRunning}
        expanded={false}
        onToggleExpand={() => setMode('expanded')}
        onOpenHardwareLab={onOpenHardwareLab}
        onMinimize={() => setMode('collapsed')}
      />
    </div>
  );
});

/**
 * Live OV2640 PC Webcam feed embedded inside PropertiesPanel when an ESP32-CAM is selected.
 */
export const Esp32CamInspectorFeed: React.FC<{
  simRunning: boolean;
  frameSeqOffset?: number;
  onOpenHardwareLab?: () => void;
}> = ({ simRunning, onOpenHardwareLab }) => {
  const stream = useEsp32CamStream(true, simRunning);
  const isLive = stream.cameraStatus === 'live';

  return (
    <div
      data-testid="esp32-cam-inspector-feed"
      className="rounded border border-teal-500/45 bg-[#070d16] overflow-hidden"
    >
      <div className="px-2 py-1 bg-[#0e1a28] border-b border-slate-800 flex items-center justify-between text-[10px] font-mono text-teal-300">
        <span className="flex items-center gap-1.5">
          <span className={`w-1.5 h-1.5 rounded-full ${isLive ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'}`} />
          <span>OV2640 Live Vision</span>
        </span>
        <span>{isLive ? `${stream.fps} FPS` : 'PC CAM'}</span>
      </div>
      <div className="relative h-[112px] bg-black">
        <Esp32CamStreamCanvas
          cameraLive={isLive}
          flashLed={stream.flashLed}
          streaming={stream.streaming}
          oledMonoMode={stream.oledMonoMode}
          testPattern={stream.testPattern}
          width={240}
          height={112}
          className="w-full h-full block"
        />
        {!isLive && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 p-2 text-center">
            <button
              type="button"
              onClick={() => void stream.startPcCamera()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-teal-600 hover:bg-teal-500 text-white text-[10px] font-semibold cursor-pointer"
            >
              <Video className="w-3 h-3" />
              <span>Start PC Camera</span>
            </button>
          </div>
        )}
      </div>
      <div className="px-2 py-1 flex items-center justify-between gap-1.5 bg-[#0b131e] border-t border-slate-800 text-[10px]">
        <div className="flex items-center gap-1">
          {isLive ? (
            <>
              <button
                type="button"
                onClick={stream.stopPcCamera}
                className="px-1.5 py-0.5 rounded border border-rose-500/40 bg-rose-500/15 text-rose-200 font-mono cursor-pointer"
              >
                Stop Cam
              </button>
              <button
                type="button"
                onClick={() => stream.setOledMonoMode((v) => !v)}
                className="px-1.5 py-0.5 rounded border border-slate-700 bg-[#141c29] text-slate-300 hover:text-white font-mono cursor-pointer"
              >
                {stream.oledMonoMode ? '1-Bit' : 'Color'}
              </button>
            </>
          ) : (
            <span className="text-slate-400 font-mono">Standby</span>
          )}
        </div>
        {onOpenHardwareLab && (
          <button
            type="button"
            onClick={onOpenHardwareLab}
            className="px-2 py-0.5 rounded bg-teal-600/25 hover:bg-teal-600/40 border border-teal-500/45 text-teal-200 font-medium cursor-pointer"
          >
            Code &amp; Upload
          </button>
        )}
      </div>
    </div>
  );
};
