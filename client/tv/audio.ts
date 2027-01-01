export class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private musicTimer: number | null = null;
  private activeMusicMode: 'board' | 'minigame' | 'podium' | null = null;
  private musicStep = 0;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      if (this.musicTimer !== null) {
        clearInterval(this.musicTimer);
        this.musicTimer = null;
      }
    } else if (this.activeMusicMode) {
      this.startMusic(this.activeMusicMode);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType = 'triangle',
    volume = 0.12,
    delay = 0,
    slideTo?: number
  ): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public playButtonClick(): void {
    this.unlock();
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(720, now);
    osc.frequency.exponentialRampToValueAtTime(280, now + 0.03);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.04);
  }

  public startMusic(mode: 'board' | 'minigame' | 'podium'): void {
    this.stopMusic();
    this.activeMusicMode = mode;
    if (this.muted) return;
    this.unlock();

    const tempoMs = mode === 'minigame' ? 190 : mode === 'podium' ? 230 : 320;
    const melodies: Record<typeof mode, number[]> = {
      board: [523.25, 659.25, 783.99, 659.25, 587.33, 698.46, 880.0, 698.46],
      minigame: [587.33, 739.99, 880.0, 987.77, 880.0, 739.99, 659.25, 783.99],
      podium: [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5, 1174.66, 1318.5],
    };
    const bass: Record<typeof mode, number[]> = {
      board: [261.63, 196.0, 220.0, 174.61],
      minigame: [293.66, 220.0, 246.94, 196.0],
      podium: [261.63, 261.63, 329.63, 392.0],
    };

    this.musicStep = 0;
    this.musicTimer = window.setInterval(() => {
      if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
      const notes = melodies[mode];
      const bNotes = bass[mode];
      const note = notes[this.musicStep % notes.length];
      this.playTone(note, 0.16, 'triangle', 0.045);
      if (this.musicStep % 2 === 0) {
        const b = bNotes[Math.floor(this.musicStep / 2) % bNotes.length];
        this.playTone(b, 0.28, 'sine', 0.05);
      }
      this.musicStep += 1;
    }, tempoMs);
  }

  public stopMusic(): void {
    this.activeMusicMode = null;
    if (this.musicTimer !== null) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  public playBabble(pitch = 380, count = 5): void {
    for (let i = 0; i < count; i++) {
      const jitter = (Math.random() - 0.5) * 140;
      this.playTone(pitch + jitter, 0.055, 'triangle', 0.08, i * 0.068, pitch + jitter * 0.6);
    }
  }

  public playDiceTick(): void {
    this.playTone(620, 0.04, 'square', 0.05, 0, 480);
  }

  public playDiceLand(): void {
    this.playTone(440, 0.09, 'triangle', 0.12, 0, 660);
    this.playTone(660, 0.14, 'triangle', 0.12, 0.07, 880);
  }

  public playHop(): void {
    this.playTone(300, 0.11, 'sine', 0.1, 0, 580);
  }

  public playCoin(): void {
    this.playTone(987.77, 0.08, 'sine', 0.12, 0);
    this.playTone(1318.51, 0.18, 'sine', 0.13, 0.065);
  }

  public playNegative(): void {
    this.playTone(320, 0.14, 'sawtooth', 0.08, 0, 210);
    this.playTone(220, 0.22, 'sawtooth', 0.08, 0.12, 130);
  }

  public playStamp(): void {
    this.playTone(160, 0.11, 'square', 0.18, 0, 55);
    this.playTone(95, 0.15, 'triangle', 0.2, 0.02, 42);
  }

  public playClawJingle(): void {
    const seq = [523.25, 659.25, 783.99, 659.25, 783.99, 1046.5];
    seq.forEach((f, i) => this.playTone(f, 0.11, 'triangle', 0.1, i * 0.11));
  }

  public playFanfare(rarity: 'common' | 'rare' | 'legendary'): void {
    const notes =
      rarity === 'legendary'
        ? [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98]
        : rarity === 'rare'
          ? [523.25, 659.25, 783.99, 1046.5]
          : [523.25, 659.25, 783.99];
    notes.forEach((f, i) => this.playTone(f, 0.22, 'triangle', 0.13, i * 0.095));
  }

  public playSplash(): void {
    this.playTone(460, 0.18, 'sine', 0.1, 0, 140);
    this.playTone(280, 0.24, 'triangle', 0.09, 0.05, 90);
  }

  public playBonk(): void {
    this.playTone(240, 0.12, 'square', 0.12, 0, 95);
    this.playTone(140, 0.14, 'triangle', 0.14, 0.03, 65);
  }

  public playCannon(heavy = false): void {
    this.playTone(heavy ? 180 : 220, heavy ? 0.24 : 0.16, 'triangle', heavy ? 0.22 : 0.16, 0, 52);
    this.playTone(heavy ? 115 : 140, heavy ? 0.26 : 0.18, 'square', heavy ? 0.11 : 0.08, 0.015, 42);
  }

  public playCountdown(final = false): void {
    this.playTone(final ? 880 : 440, final ? 0.26 : 0.11, 'triangle', 0.14);
  }
}
