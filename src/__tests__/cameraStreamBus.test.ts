import { afterEach, describe, expect, it, vi } from 'vitest';
import { cameraStreamBus } from '../engine/cameraStreamBus';

describe('camera stream request lifecycle', () => {
  afterEach(() => {
    cameraStreamBus.stopCamera();
    vi.unstubAllGlobals();
  });

  it('stops a late camera grant when the simulation stopped during the permission request', async () => {
    let resolveCameraRequest: ((stream: MediaStream) => void) | undefined;
    const getUserMedia = vi.fn(
      () => new Promise<MediaStream>((resolve) => { resolveCameraRequest = resolve; })
    );
    vi.stubGlobal('window', {});
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });

    const startRequest = cameraStreamBus.startCamera();
    expect(cameraStreamBus.getState().status).toBe('requesting');

    cameraStreamBus.stopCamera();

    const track = { stop: vi.fn() };
    const stream = {
      getTracks: () => [track],
    } as unknown as MediaStream;
    resolveCameraRequest?.(stream);

    await expect(startRequest).resolves.toBe(false);
    expect(track.stop).toHaveBeenCalledOnce();
    expect(cameraStreamBus.getState().status).toBe('idle');
  });
});
