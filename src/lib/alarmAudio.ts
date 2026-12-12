/**
 * Acadet CBT Web Audio Alarm & Chime Engine
 * Synthesizes clear academic alert tones via the Web Audio API with zero external audio asset failure risk.
 * Handles browser autoplay policies cleanly and lets callers fall back to a "Enable Sound" interaction button.
 */

class AlarmAudioController {
  private audioCtx: AudioContext | null = null;
  private loopTimer: number | null = null;
  private active = false;

  private getOrCreateContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.audioCtx || this.audioCtx.state === 'closed') {
      this.audioCtx = new AudioCtx();
    }
    return this.audioCtx;
  }

  private playChimePattern(ctx: AudioContext, urgent: boolean): void {
    const now = ctx.currentTime;
    const notes = urgent
      ? [
          { freq: 880, offset: 0, dur: 0.16 },
          { freq: 1046.5, offset: 0.2, dur: 0.16 },
          { freq: 1318.5, offset: 0.42, dur: 0.24 },
          { freq: 880, offset: 0.74, dur: 0.16 },
          { freq: 1318.5, offset: 0.94, dur: 0.28 },
        ]
      : [
          { freq: 659.25, offset: 0, dur: 0.18 },
          { freq: 880, offset: 0.22, dur: 0.22 },
          { freq: 1046.5, offset: 0.48, dur: 0.3 },
        ];

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = urgent ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(note.freq, now + note.offset);

      gain.gain.setValueAtTime(0.0001, now + note.offset);
      gain.gain.exponentialRampToValueAtTime(urgent ? 0.22 : 0.16, now + note.offset + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + note.offset + note.dur);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + note.offset);
      osc.stop(now + note.offset + note.dur + 0.02);
    }
  }

  public async playSingleChime(urgent = false): Promise<boolean> {
    const ctx = this.getOrCreateContext();
    if (!ctx) return false;
    try {
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      if (ctx.state !== 'running') {
        return false;
      }
      this.playChimePattern(ctx, urgent);
      return true;
    } catch {
      return false;
    }
  }

  public async startAlarmLoop(options?: {
    urgent?: boolean;
    onAutoplayBlocked?: () => void;
  }): Promise<boolean> {
    this.stop();
    const ctx = this.getOrCreateContext();
    if (!ctx) {
      options?.onAutoplayBlocked?.();
      return false;
    }

    try {
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
    } catch {
      options?.onAutoplayBlocked?.();
      return false;
    }

    if (ctx.state !== 'running') {
      options?.onAutoplayBlocked?.();
      return false;
    }

    const urgent = options?.urgent ?? true;
    this.active = true;
    this.playChimePattern(ctx, urgent);

    if (typeof window !== 'undefined') {
      this.loopTimer = window.setInterval(() => {
        if (!this.active || !this.audioCtx || this.audioCtx.state !== 'running') {
          return;
        }
        this.playChimePattern(this.audioCtx, urgent);
      }, 2400);
    }

    return true;
  }

  public stop(): void {
    this.active = false;
    if (this.loopTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.loopTimer);
      this.loopTimer = null;
    }
  }

  public isActive(): boolean {
    return this.active;
  }
}

export const alarmAudio = new AlarmAudioController();
