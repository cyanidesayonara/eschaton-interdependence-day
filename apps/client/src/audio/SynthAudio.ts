// apps/client/src/audio/SynthAudio.ts

import type { SeatRoleId } from "@shared/types/state";

const VOICE_BASE_FREQ: Record<SeatRoleId | "PEMULIS" | "TROELTSCH", number> = {
  faction_01: 310, // AMNAT — earnest tenor
  faction_02: 240, // SOVWAR — punchy alto
  faction_03: 420, // REDCHI — deadpan 13-year-olds
  faction_04: 375, // INDPAK — fast-talking pedant
  faction_05: 215, // IRLIBSYR — dry smirk
  faction_06: 265, // SOUTHAF — brooding baritone
  GAMESTAT: 350,   // Otis P. Lord — nasally frantic
  PEMULIS: 290,    // Pemulis — Boston cadence
  TROELTSCH: 195,  // Pavilion radio voice
};

/**
 * Pure Web Audio API procedural sound synthesizer (0 KB external audio assets).
 * Unlocks cleanly on the first user gesture.
 */
export class SynthAudio {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private muted = false;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.windGain && this.ctx) {
      this.windGain.gain.setTargetAtTime(
        mute ? 0 : 0.03,
        this.ctx.currentTime,
        0.1,
      );
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public unlock(): void {
    if (typeof window === "undefined") return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.noiseBuffer = this.buildWhiteNoiseBuffer(this.ctx);
      this.startAmbientWind(this.ctx);
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
  }

  private buildWhiteNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private startAmbientWind(ctx: AudioContext): void {
    if (!this.noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 320;
    filter.Q.value = 2.6;

    const gain = ctx.createGain();
    gain.gain.value = this.muted ? 0 : 0.025;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start();

    this.windFilter = filter;
    this.windGain = gain;
  }

  /** Modulates November wind pitch & volume to match live wind speed (m/s). */
  public setWindIntensity(speedMetersPerSec: number): void {
    if (!this.ctx || !this.windFilter || !this.windGain) return;
    const norm = Math.max(0, Math.min(1, speedMetersPerSec / 13));
    const now = this.ctx.currentTime;
    this.windFilter.frequency.setTargetAtTime(240 + norm * 520, now, 0.35);
    this.windGain.gain.setTargetAtTime(
      this.muted ? 0 : 0.015 + norm * 0.055,
      now,
      0.35,
    );
  }

  public playTennisThwack(power = 0.7): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx || !this.noiseBuffer) return;

    const now = this.ctx.currentTime;
    // Hollow string pop
    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(210 + power * 90, now);
    osc.frequency.exponentialRampToValueAtTime(68, now + 0.09);
    oscGain.gain.setValueAtTime(0.28, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(oscGain);
    oscGain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);

    // Filtered fuzz burst
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 1200 + power * 600;
    filter.Q.value = 1.4;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.22, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.ctx.destination);
    noise.start(now);
    noise.stop(now + 0.08);
  }

  public playBounce(onSnow: boolean): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(onSnow ? 95 : 185, now);
    osc.frequency.exponentialRampToValueAtTime(onSnow ? 38 : 72, now + 0.08);
    gain.gain.setValueAtTime(onSnow ? 0.14 : 0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  public playBlast(isAirburst = false): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const oGain = this.ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(isAirburst ? 160 : 120, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.36);
    oGain.gain.setValueAtTime(0.26, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
    osc.connect(oGain);
    oGain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.42);

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(900, now);
    lp.frequency.exponentialRampToValueAtTime(140, now + 0.38);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.24, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
    noise.connect(lp);
    lp.connect(nGain);
    nGain.connect(this.ctx.destination);
    noise.start(now);
    noise.stop(now + 0.42);
  }

  public playBodyShot(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "square";
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(120, now + 0.12);
    osc.frequency.exponentialRampToValueAtTime(480, now + 0.24);
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  public playCrtBeep(freq = 880, duration = 0.06): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "square";
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.01);
  }

  public playVoiceBlip(
    speaker: SeatRoleId | "PEMULIS" | "TROELTSCH",
    syllables = 3,
  ): void {
    if (this.muted || !this.ctx) return;
    const base = VOICE_BASE_FREQ[speaker] ?? 280;
    const now = this.ctx.currentTime;
    for (let i = 0; i < syllables; i += 1) {
      const start = now + i * 0.065;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(base * (0.9 + Math.random() * 0.25), start);
      gain.gain.setValueAtTime(0.08, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.05);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(start);
      osc.stop(start + 0.055);
    }
  }

  public playGlassCrack(): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 4; i += 1) {
      const start = now + i * 0.045;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 2600 + i * 700;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.24, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.14);
      src.connect(hp);
      hp.connect(gain);
      gain.connect(this.ctx.destination);
      src.start(start);
      src.stop(start + 0.16);
    }
  }

  public playCoachWhistle(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const gain = this.ctx.createGain();

    osc.type = "sine";
    osc.frequency.value = 2850;
    lfo.frequency.value = 34; // Pea-whistle trill
    lfoGain.gain.value = 180;

    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.04);
    gain.gain.setValueAtTime(0.18, now + 0.65);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.85);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    lfo.start(now);
    osc.stop(now + 0.88);
    lfo.stop(now + 0.88);
  }
}
