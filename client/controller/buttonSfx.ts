/**
 * Ultra-low-latency synthesized tactile button click sounds for the Phone Controller.
 * Uses Web Audio API transients (no audio files to load) unlocked on first pointerdown.
 */

export type ControllerClickKind = 'a' | 'b' | 'x' | 'y' | 'dpad' | 'ui' | 'release';

export class ControllerButtonSfx {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  public unlock(): void {
    try {
      if (!this.ctx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      if (!this.noiseBuffer && this.ctx) {
        const len = Math.floor(this.ctx.sampleRate * 0.014);
        const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) {
          data[i] = (Math.random() * 2 - 1) * (1 - i / len);
        }
        this.noiseBuffer = buf;
      }
    } catch {
      // Ignore AudioContext restrictions
    }
  }

  public playClick(kind: ControllerClickKind = 'ui'): void {
    this.unlock();
    if (!this.ctx || this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    const profiles: Record<
      ControllerClickKind,
      { startHz: number; endHz: number; dur: number; vol: number; noiseVol: number }
    > = {
      a: { startHz: 780, endHz: 310, dur: 0.032, vol: 0.14, noiseVol: 0.055 },
      b: { startHz: 610, endHz: 235, dur: 0.032, vol: 0.13, noiseVol: 0.05 },
      x: { startHz: 700, endHz: 280, dur: 0.03, vol: 0.13, noiseVol: 0.05 },
      y: { startHz: 650, endHz: 260, dur: 0.03, vol: 0.13, noiseVol: 0.05 },
      dpad: { startHz: 520, endHz: 205, dur: 0.022, vol: 0.085, noiseVol: 0.04 },
      ui: { startHz: 680, endHz: 270, dur: 0.028, vol: 0.11, noiseVol: 0.045 },
      release: { startHz: 340, endHz: 185, dur: 0.018, vol: 0.035, noiseVol: 0.018 },
    };

    const p = profiles[kind];

    // 1. Crisp pitch-drop body thump (tactile dome-switch feel)
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(p.startHz, now);
    osc.frequency.exponentialRampToValueAtTime(p.endHz, now + p.dur);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(p.vol, now + 0.0025);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + p.dur);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + p.dur + 0.008);

    // 2. Micro-click transient snap (bandpass-filtered impulse)
    if (this.noiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(kind === 'release' ? 1600 : 2400, now);
      filter.Q.setValueAtTime(1.4, now);

      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(p.noiseVol, now);
      nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.013);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.ctx.destination);
      noise.start(now);
      noise.stop(now + 0.015);
    }
  }
}
