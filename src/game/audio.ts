import type { WeaponId } from '../shared/types.ts';

/**
 * Procedural Web Audio synthesizer: zero external .mp3 dependencies, crisp
 * weapon-specific gunfire, reloads, footsteps, hitmarkers, music, and fanfares.
 */
class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private sfxVolume = 0.7;
  private musicVolume = 0.25;
  private musicTimer: number | null = null;
  private musicStep = 0;
  private unlocked = false;

  public unlock(): void {
    if (this.unlocked && this.ctx?.state === 'running') return;
    try {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      if (!this.ctx) {
        this.ctx = new AC();
        this.buildNoiseBuffer();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      this.unlocked = true;
    } catch {
      // Ignore audio errors
    }
  }

  public setVolumes(sfx: number, music: number): void {
    this.sfxVolume = Math.max(0, Math.min(1, sfx));
    this.musicVolume = Math.max(0, Math.min(1, music));
    if (this.musicVolume <= 0.01) {
      this.stopMusic();
    }
  }

  private buildNoiseBuffer(): void {
    if (!this.ctx) return;
    const len = this.ctx.sampleRate * 0.6;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
  }

  private playNoiseBurst(duration: number, filterFreq: number, q: number, gain: number): void {
    if (!this.ctx || !this.noiseBuffer || this.sfxVolume <= 0.01) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(filterFreq, now);
    filter.Q.setValueAtTime(q, now);

    const g = this.ctx.createGain();
    const vol = gain * this.sfxVolume;
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.ctx.destination);
    src.start(now);
    src.stop(now + duration);
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
    gain: number,
    delay = 0,
  ): void {
    if (!this.ctx || this.sfxVolume <= 0.01) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);

    const g = this.ctx.createGain();
    const vol = gain * this.sfxVolume;
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public playGunshot(weaponId: WeaponId, distanceAtten = 1): void {
    if (!this.ctx || this.sfxVolume <= 0.01) return;
    const a = Math.max(0.12, Math.min(1, distanceAtten));

    switch (weaponId) {
      case 'pistol':
        this.playNoiseBurst(0.11, 1800, 0.9, 0.42 * a);
        this.playTone(320, 90, 0.09, 'triangle', 0.28 * a);
        break;
      case 'assault_rifle':
        this.playNoiseBurst(0.13, 1450, 0.8, 0.5 * a);
        this.playTone(230, 65, 0.11, 'sawtooth', 0.24 * a);
        break;
      case 'smg':
        this.playNoiseBurst(0.075, 2200, 1.1, 0.36 * a);
        this.playTone(420, 130, 0.06, 'square', 0.16 * a);
        break;
      case 'shotgun':
        this.playNoiseBurst(0.32, 720, 0.55, 0.72 * a);
        this.playTone(150, 38, 0.25, 'sawtooth', 0.42 * a);
        break;
      case 'sniper':
        this.playNoiseBurst(0.42, 1100, 0.65, 0.78 * a);
        this.playTone(280, 42, 0.32, 'sawtooth', 0.45 * a);
        this.playTone(920, 260, 0.16, 'triangle', 0.22 * a);
        break;
      case 'hmg':
        this.playNoiseBurst(0.17, 980, 0.7, 0.56 * a);
        this.playTone(175, 52, 0.14, 'sawtooth', 0.3 * a);
        break;
      case 'laser_rifle':
        this.playTone(1380, 240, 0.16, 'sawtooth', 0.28 * a);
        this.playTone(2200, 480, 0.11, 'sine', 0.2 * a);
        break;
      case 'golden_rifle':
        this.playNoiseBurst(0.15, 1600, 0.8, 0.52 * a);
        this.playTone(390, 95, 0.13, 'triangle', 0.32 * a);
        this.playTone(880, 440, 0.12, 'sine', 0.18 * a);
        break;
    }
  }

  public playReload(): void {
    this.playTone(280, 180, 0.08, 'triangle', 0.2, 0);
    this.playTone(460, 320, 0.07, 'square', 0.16, 0.32);
    this.playTone(620, 740, 0.09, 'triangle', 0.22, 0.72);
  }

  public playFootstep(sprinting: boolean): void {
    this.playNoiseBurst(0.055, sprinting ? 520 : 380, 1.4, sprinting ? 0.15 : 0.09);
  }

  public playHitmarker(headshot: boolean): void {
    if (headshot) {
      this.playTone(1420, 1880, 0.09, 'triangle', 0.3);
      this.playTone(1960, 2400, 0.12, 'sine', 0.25, 0.04);
    } else {
      this.playTone(980, 620, 0.055, 'triangle', 0.24);
    }
  }

  public playDamageTaken(): void {
    this.playTone(160, 58, 0.18, 'sawtooth', 0.32);
    this.playNoiseBurst(0.12, 420, 1.0, 0.25);
  }

  public playElimination(): void {
    this.playTone(523, 659, 0.14, 'triangle', 0.3, 0);
    this.playTone(659, 1046, 0.24, 'triangle', 0.3, 0.11);
  }

  public playCountdownBeep(finalGo: boolean): void {
    if (finalGo) {
      this.playTone(880, 1175, 0.28, 'triangle', 0.32);
    } else {
      this.playTone(520, 520, 0.12, 'sine', 0.22);
    }
  }

  public playUiClick(): void {
    this.playTone(760, 520, 0.045, 'triangle', 0.12);
  }

  public playVictory(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      this.playTone(n, n * 1.01, 0.34, 'triangle', 0.24, i * 0.13);
    });
  }

  public playDefeat(): void {
    const notes = [392, 349.23, 311.13, 261.63];
    notes.forEach((n, i) => {
      this.playTone(n, n * 0.98, 0.36, 'sawtooth', 0.16, i * 0.16);
    });
  }

  public startMusic(): void {
    if (this.musicTimer !== null || this.musicVolume <= 0.01) return;
    const bassNotes = [110, 110, 130.81, 98, 110, 110, 146.83, 130.81];
    this.musicTimer = window.setInterval(() => {
      if (!this.ctx || this.ctx.state !== 'running' || this.musicVolume <= 0.01) return;
      const now = this.ctx.currentTime;
      const freq = bassNotes[this.musicStep % bassNotes.length];
      this.musicStep += 1;

      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(340, now);

      const g = this.ctx.createGain();
      const v = this.musicVolume * 0.18;
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(v, now + 0.06);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);

      osc.connect(filter);
      filter.connect(g);
      g.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.45);
    }, 480);
  }

  public stopMusic(): void {
    if (this.musicTimer !== null) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }
}

export const soundEngine = new SoundEngine();
