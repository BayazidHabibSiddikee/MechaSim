/**
 * Shared Real PC Webcam Stream Bus for ESP32-CAM OV2640 & SSD1306 OLED Live View.
 *
 * Streams the user's real PC camera (via navigator.mediaDevices.getUserMedia) once and
 * fans out:
 *  1. The live HTMLVideoElement for full-color 30 FPS ESP32-CAM Vision panels
 *  2. Real-time pixel brightness & motion metrics (computed from actual webcam frames)
 *  3. A 1-bit Bayer-dithered monochrome cyan 96x48 dataURL for live SSD1306 OLED display rendering
 *  4. Real JPEG snapshots captured directly from the live webcam stream
 *
 * Safe in headless / SSR / Vitest environments where window/navigator are absent.
 */

export type CameraPermissionStatus =
  | 'idle'
  | 'requesting'
  | 'live'
  | 'denied'
  | 'unavailable';

export interface CameraDeviceOption {
  deviceId: string;
  label: string;
}

export interface CameraBusState {
  status: CameraPermissionStatus;
  error: string | null;
  deviceId: string;
  deviceLabel: string;
  devices: CameraDeviceOption[];
  frameSeq: number;
  fps: number;
  width: number;
  height: number;
  brightnessPct: number;
  motionPct: number;
  /** Monochrome cyan 1-bit dithered OLED frame data URL sampled from the real PC webcam */
  oledFrameDataUrl: string | null;
}

type Listener = (state: CameraBusState) => void;

// 4x4 Bayer ordered dithering matrix normalized to 0..255
const BAYER_4X4 = [
  [0, 128, 32, 160],
  [192, 64, 224, 96],
  [48, 176, 16, 144],
  [240, 112, 208, 80],
];

class CameraStreamBus {
  private state: CameraBusState = {
    status: 'idle',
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

  private listeners = new Set<Listener>();
  private mediaStream: MediaStream | null = null;
  private videoEl: HTMLVideoElement | null = null;
  private sampleCanvas: HTMLCanvasElement | null = null;
  private sampleTimer: number | null = null;
  private prevLuma: Uint8Array | null = null;
  private lastSampleTimeMs = 0;
  private cameraRequestGeneration = 0;

  getState(): CameraBusState {
    return this.state;
  }

  getVideoElement(): HTMLVideoElement | null {
    return this.videoEl;
  }

  /** Latest downsampled, 1-bit OLED frame sampled from the active webcam. */
  getOledFrameCanvas(): HTMLCanvasElement | null {
    return this.sampleCanvas;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(patch: Partial<CameraBusState>) {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) {
      fn(this.state);
    }
  }

  async refreshDevices(): Promise<CameraDeviceOption[]> {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.enumerateDevices !== 'function'
    ) {
      return [];
    }
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      const cams = all
        .filter((d) => d.kind === 'videoinput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `Camera ${idx + 1}`,
        }));
      this.emit({ devices: cams });
      return cams;
    } catch {
      return [];
    }
  }

  async startCamera(preferredDeviceId?: string): Promise<boolean> {
    if (
      typeof window === 'undefined' ||
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      this.emit({
        status: 'unavailable',
        error: 'Camera API (getUserMedia) is unavailable in this browser.',
      });
      return false;
    }

    // If already live on the same device, no need to restart
    if (
      this.state.status === 'live' &&
      this.mediaStream &&
      (!preferredDeviceId || preferredDeviceId === this.state.deviceId)
    ) {
      return true;
    }

    this.stopCamera(false);
    const requestGeneration = ++this.cameraRequestGeneration;
    this.emit({ status: 'requesting', error: null });

    try {
      const videoConstraints: MediaTrackConstraints = preferredDeviceId
        ? {
            deviceId: { exact: preferredDeviceId },
            width: { ideal: 640 },
            height: { ideal: 480 },
          }
        : {
            width: { ideal: 640 },
            height: { ideal: 480 },
            facingMode: 'user',
          };

      const stream = await navigator.mediaDevices.getUserMedia({
        video: videoConstraints,
        audio: false,
      });

      if (requestGeneration !== this.cameraRequestGeneration) {
        for (const staleTrack of stream.getTracks()) staleTrack.stop();
        return false;
      }

      this.mediaStream = stream;
      const track = stream.getVideoTracks()[0];
      const settings = track?.getSettings?.();
      const activeDeviceId = settings?.deviceId ?? preferredDeviceId ?? '';
      const activeLabel = track?.label || 'PC Webcam';

      const video = document.createElement('video');
      video.srcObject = stream;
      video.muted = true;
      video.playsInline = true;
      video.autoplay = true;
      await video.play().catch(() => {});

      this.videoEl = video;
      this.prevLuma = null;
      this.lastSampleTimeMs = performance.now();

      track?.addEventListener('ended', () => {
        this.stopCamera();
      });

      this.emit({
        status: 'live',
        error: null,
        deviceId: activeDeviceId,
        deviceLabel: activeLabel,
        width: video.videoWidth || settings?.width || 640,
        height: video.videoHeight || settings?.height || 480,
        fps: Math.round(settings?.frameRate ?? 30),
      });

      void this.refreshDevices();
      this.startSamplingLoop();
      return true;
    } catch (err) {
      if (requestGeneration !== this.cameraRequestGeneration) return false;
      const name = (err as { name?: string })?.name ?? '';
      const msg = (err as { message?: string })?.message ?? 'Unable to access PC camera';
      const denied = name === 'NotAllowedError' || name === 'PermissionDeniedError';
      this.emit({
        status: denied ? 'denied' : 'unavailable',
        error: denied
          ? 'Camera permission denied. Allow camera access in your browser to stream your PC webcam.'
          : msg,
      });
      return false;
    }
  }

  stopCamera(emitIdle = true): void {
    this.cameraRequestGeneration += 1;
    if (this.sampleTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.sampleTimer);
      this.sampleTimer = null;
    }
    if (this.mediaStream) {
      for (const track of this.mediaStream.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      this.mediaStream = null;
    }
    if (this.videoEl) {
      try {
        this.videoEl.pause();
        this.videoEl.srcObject = null;
      } catch {
        // ignore
      }
      this.videoEl = null;
    }
    this.prevLuma = null;
    if (emitIdle) {
      this.emit({
        status: 'idle',
        error: null,
        fps: 0,
        motionPct: 0,
        oledFrameDataUrl: null,
      });
    }
  }

  private startSamplingLoop(): void {
    if (typeof window === 'undefined') return;
    if (this.sampleTimer !== null) {
      window.clearInterval(this.sampleTimer);
    }
    // Sample 96x48 OLED bitmap + brightness/motion at ~8 Hz (lightweight, smooth on OLED)
    this.sampleTimer = window.setInterval(() => {
      this.sampleCurrentVideoFrame();
    }, 130);
  }

  private sampleCurrentVideoFrame(): void {
    const video = this.videoEl;
    if (!video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
      return;
    }
    if (typeof document === 'undefined') return;

    const sw = 96;
    const sh = 48;
    if (!this.sampleCanvas) {
      this.sampleCanvas = document.createElement('canvas');
      this.sampleCanvas.width = sw;
      this.sampleCanvas.height = sh;
    }
    const ctx = this.sampleCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, sw, sh);
    const img = ctx.getImageData(0, 0, sw, sh);
    const data = img.data;
    const pixelCount = sw * sh;
    const luma = new Uint8Array(pixelCount);

    let sumLuma = 0;
    let sumDiff = 0;
    const prev = this.prevLuma;

    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        const p = y * sw + x;
        const i = p * 4;
        const gray = Math.round(data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114);
        luma[p] = gray;
        sumLuma += gray;
        if (prev) {
          sumDiff += Math.abs(gray - prev[p]);
        }

        // Convert to authentic 1-bit Bayer-dithered SSD1306 Cyan OLED pixels
        const threshold = BAYER_4X4[y & 3][x & 3];
        if (gray > threshold * 0.92 + 12) {
          data[i] = 56;     // #38
          data[i + 1] = 189; // #BD
          data[i + 2] = 248; // #F8 (Cyan OLED)
          data[i + 3] = 255;
        } else {
          data[i] = 6;       // #06
          data[i + 1] = 13;  // #0D
          data[i + 2] = 24;  // #18 (Deep OLED black)
          data[i + 3] = 255;
        }
      }
    }

    this.prevLuma = luma;
    ctx.putImageData(img, 0, 0);

    const brightnessPct = Math.round((sumLuma / (pixelCount * 255)) * 100);
    const motionPct = prev
      ? Math.min(100, Math.round((sumDiff / (pixelCount * 42)) * 100))
      : 0;

    let oledFrameDataUrl: string | null = null;
    try {
      oledFrameDataUrl = this.sampleCanvas.toDataURL('image/png');
    } catch {
      oledFrameDataUrl = null;
    }

    const now = performance.now();
    const dt = Math.max(16, now - this.lastSampleTimeMs);
    this.lastSampleTimeMs = now;
    const estFps = Math.min(30, Math.max(15, Math.round(1000 / Math.max(33, dt / 3))));

    this.emit({
      frameSeq: this.state.frameSeq + 1,
      width: video.videoWidth,
      height: video.videoHeight,
      fps: estFps,
      brightnessPct,
      motionPct,
      oledFrameDataUrl,
    });
  }

  /**
   * Captures a real JPEG image directly from the live PC webcam stream.
   */
  captureSnapshot(
    targetW: number,
    targetH: number,
    flashBoost: boolean
  ): { dataUrl: string; jpegSizeKb: number } | null {
    const video = this.videoEl;
    if (
      typeof document === 'undefined' ||
      !video ||
      video.readyState < 2 ||
      video.videoWidth === 0
    ) {
      return null;
    }
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    if (flashBoost) {
      ctx.filter = 'brightness(1.32) contrast(1.06)';
    }
    ctx.drawImage(video, 0, 0, targetW, targetH);
    ctx.filter = 'none';

    try {
      const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
      // Approximate binary JPEG size from base64 length
      const base64Len = dataUrl.length - (dataUrl.indexOf(',') + 1);
      const jpegSizeKb = Math.max(1, Math.round((base64Len * 0.75) / 1024));
      return { dataUrl, jpegSizeKb };
    } catch {
      return null;
    }
  }
}

export const cameraStreamBus = new CameraStreamBus();
