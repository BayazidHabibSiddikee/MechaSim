/**
 * Lightweight Web Audio synthesizer for FluidSim tactile UI sounds.
 * Never fails if audio context is unavailable and respects mute state.
 */
class SoundFX {
  private ctx: AudioContext | null = null;
  public enabled = true;

  private ensureContext(): AudioContext | null {
    if (!this.enabled || typeof window === 'undefined') return null;
    try {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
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

  private beep(freq: number, duration: number, type: OscillatorType = 'sine', gainVal = 0.08, endFreq?: number) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      if (endFreq) {
        osc.frequency.exponentialRampToValueAtTime(endFreq, ctx.currentTime + duration);
      }
      gain.gain.setValueAtTime(gainVal, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + duration);
    } catch {
      // Ignore audio errors
    }
  }

  place() {
    this.beep(480, 0.06, 'triangle', 0.07, 620);
  }

  wire() {
    this.beep(660, 0.05, 'sine', 0.06, 880);
  }

  toggle() {
    this.beep(360, 0.06, 'square', 0.04, 520);
  }

  delete() {
    this.beep(280, 0.08, 'sawtooth', 0.04, 160);
  }

  simStart() {
    this.beep(520, 0.09, 'sine', 0.06, 780);
  }

  simStop() {
    this.beep(440, 0.08, 'sine', 0.05, 310);
  }

  error() {
    this.beep(190, 0.14, 'sawtooth', 0.05, 140);
  }
}

export const soundFX = new SoundFX();
