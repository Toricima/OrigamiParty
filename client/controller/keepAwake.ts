/**
 * Multi-layered Keep-Awake helper for mobile phone controllers.
 *
 * 1. Uses the native Screen Wake Lock API (`navigator.wakeLock.request('screen')`)
 *    when available (HTTPS / localhost on iOS Safari 16.4+ and Android Chrome 84+).
 * 2. Falls back to a tiny, muted, playsinline canvas-stream `<video>` element for
 *    non-HTTPS local Wi-Fi URLs (e.g. `http://192.168.x.x:3000/controller`) where
 *    the Screen Wake Lock API is unavailable due to non-secure context restrictions.
 * 3. Automatically re-acquires when the user returns to the tab or taps the screen.
 */

export class PhoneKeepAwake {
  private wanted = true;
  private sentinel: WakeLockSentinel | null = null;
  private fallbackVideo: HTMLVideoElement | null = null;
  private fallbackCanvas: HTMLCanvasElement | null = null;
  private fallbackTimer: number | null = null;
  private fallbackPlaying = false;
  private fallbackTick = false;

  constructor(private readonly onStateChange?: (active: boolean) => void) {
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && this.wanted) {
        void this.acquire();
      }
    });
  }

  public isWanted(): boolean {
    return this.wanted;
  }

  public isActive(): boolean {
    const nativeActive = this.sentinel !== null && !this.sentinel.released;
    return nativeActive || this.fallbackPlaying;
  }

  public async enable(): Promise<void> {
    this.wanted = true;
    await this.acquire();
  }

  public async disable(): Promise<void> {
    this.wanted = false;
    await this.releaseNative();
    this.stopFallbackVideo();
    this.emit();
  }

  public async toggle(): Promise<boolean> {
    if (this.wanted) {
      await this.disable();
    } else {
      await this.enable();
    }
    return this.wanted;
  }

  /**
   * Call inside a user gesture (`pointerdown` / `click`) so mobile browsers
   * allow acquiring Wake Lock or starting the muted fallback video.
   */
  public rearmFromGesture(): void {
    if (!this.wanted) return;
    if (!this.isActive()) {
      void this.acquire();
    }
  }

  private emit(): void {
    this.onStateChange?.(this.isActive());
  }

  private async acquire(): Promise<void> {
    if (!this.wanted) return;

    // 1. Try native Screen Wake Lock API first
    if ('wakeLock' in navigator && typeof navigator.wakeLock?.request === 'function') {
      try {
        if (!this.sentinel || this.sentinel.released) {
          const sentinel = await navigator.wakeLock.request('screen');
          this.sentinel = sentinel;
          sentinel.addEventListener('release', () => {
            if (this.sentinel === sentinel) {
              this.sentinel = null;
            }
            this.emit();
          });
        }
        this.stopFallbackVideo();
        this.emit();
        return;
      } catch {
        // Fall through to muted video fallback (e.g. non-HTTPS local Wi-Fi or battery saver)
      }
    }

    // 2. Fallback: tiny muted playsinline canvas-stream video (works on local HTTP Wi-Fi!)
    await this.startFallbackVideo();
    this.emit();
  }

  private async releaseNative(): Promise<void> {
    if (this.sentinel && !this.sentinel.released) {
      try {
        await this.sentinel.release();
      } catch {
        // Ignore release errors
      }
    }
    this.sentinel = null;
  }

  private async startFallbackVideo(): Promise<void> {
    if (this.fallbackPlaying && this.fallbackVideo && !this.fallbackVideo.paused) {
      return;
    }

    try {
      if (!this.fallbackCanvas) {
        const canvas = document.createElement('canvas');
        canvas.width = 16;
        canvas.height = 16;
        this.fallbackCanvas = canvas;
        this.drawFallbackFrame();
      }

      const captureFn = (
        this.fallbackCanvas as HTMLCanvasElement & { captureStream?: (fps?: number) => MediaStream }
      ).captureStream;
      if (typeof captureFn !== 'function') return;

      if (!this.fallbackVideo) {
        const video = document.createElement('video');
        video.setAttribute('playsinline', '');
        video.setAttribute('webkit-playsinline', '');
        video.setAttribute('aria-hidden', 'true');
        video.muted = true;
        video.loop = true;
        video.autoplay = true;
        video.style.position = 'fixed';
        video.style.top = '0';
        video.style.left = '0';
        video.style.width = '1px';
        video.style.height = '1px';
        video.style.opacity = '0.001';
        video.style.pointerEvents = 'none';
        video.style.zIndex = '-1';
        document.body.appendChild(video);
        this.fallbackVideo = video;
      }

      if (!this.fallbackVideo.srcObject) {
        this.fallbackVideo.srcObject = captureFn.call(this.fallbackCanvas, 1);
      }

      if (this.fallbackTimer === null) {
        this.fallbackTimer = window.setInterval(() => this.drawFallbackFrame(), 5000);
      }

      await this.fallbackVideo.play();
      this.fallbackPlaying = true;
    } catch {
      this.fallbackPlaying = false;
    }
  }

  private drawFallbackFrame(): void {
    const ctx = this.fallbackCanvas?.getContext('2d');
    if (!ctx) return;
    this.fallbackTick = !this.fallbackTick;
    ctx.fillStyle = this.fallbackTick ? '#111111' : '#121212';
    ctx.fillRect(0, 0, 16, 16);
  }

  private stopFallbackVideo(): void {
    if (this.fallbackTimer !== null) {
      clearInterval(this.fallbackTimer);
      this.fallbackTimer = null;
    }
    if (this.fallbackVideo) {
      try {
        this.fallbackVideo.pause();
        const stream = this.fallbackVideo.srcObject as MediaStream | null;
        if (stream) {
          for (const track of stream.getTracks()) track.stop();
        }
        this.fallbackVideo.srcObject = null;
      } catch {
        // Ignore cleanup errors
      }
    }
    this.fallbackPlaying = false;
  }
}
