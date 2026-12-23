// Putty's sounds, synthesised with Web Audio (no files to load): a club's
// strike, a kick, a bowstring, a knock off a tree, the cup's rattle, a
// splash (or a hiss of lava), a celebration chime and a little birdsong (or rain) behind it all.

export type Sfx =
  | "tap"
  | "strike"
  | "kick"
  | "twang"
  | "post"
  | "cup"
  | "clink"
  | "splash"
  | "sizzle"
  | "land"
  | "sand"
  | "cheer"
  | "ace"
  | "thunk"
  | "whoosh"
  | "leaves";

export class PuttyAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private ambientTimer: number | undefined;
  private rain: AudioBufferSourceNode | null = null;
  muted = false;

  /** Call from a user gesture (browsers only allow audio after one). */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return;
    }
    const AC =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    this.master.connect(this.ctx.destination);
    const len = this.ctx.sampleRate;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.master && this.ctx)
      this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05);
  }

  /** Birds on a fine day; rain on a wet one. */
  startAmbient(rainy: boolean): void {
    this.stopAmbient();
    if (!this.ctx || !this.master || !this.noise) return;
    if (rainy) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const f = this.ctx.createBiquadFilter();
      f.type = "bandpass";
      f.frequency.value = 2400;
      f.Q.value = 0.4;
      const g = this.ctx.createGain();
      g.gain.value = 0.05;
      src.connect(f).connect(g).connect(this.master);
      src.start();
      this.rain = src;
      return;
    }
    const chirp = () => {
      if (!this.ctx || !this.master) return;
      const t = this.ctx.currentTime;
      const notes = 2 + Math.floor(Math.random() * 3);
      const base = 2600 + Math.random() * 1400;
      for (let k = 0; k < notes; k++) {
        const o = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        const t0 = t + k * 0.11;
        o.frequency.setValueAtTime(base, t0);
        o.frequency.exponentialRampToValueAtTime(base * (1.3 + Math.random() * 0.3), t0 + 0.06);
        g.gain.setValueAtTime(0, t0);
        g.gain.linearRampToValueAtTime(0.025, t0 + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.08);
        o.connect(g).connect(this.master);
        o.start(t0);
        o.stop(t0 + 0.1);
      }
      this.ambientTimer = window.setTimeout(chirp, 2500 + Math.random() * 5000);
    };
    this.ambientTimer = window.setTimeout(chirp, 1200);
  }

  stopAmbient(): void {
    if (this.ambientTimer) window.clearTimeout(this.ambientTimer);
    this.ambientTimer = undefined;
    this.rain?.stop();
    this.rain = null;
  }

  private click(freq: number, dur: number, gain: number, type: OscillatorType = "sine", at = 0) {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime + at;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(40, freq * 0.6), t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private burst(freq: number, q: number, dur: number, gain: number, at = 0, sweepTo?: number) {
    if (!this.ctx || !this.master || !this.noise) return;
    const t = this.ctx.currentTime + at;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.setValueAtTime(freq, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    f.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  /** `strength` is 0–1 (impact speed or putt power). */
  play(s: Sfx, strength = 0.5): void {
    if (!this.ctx || this.muted) return;
    const k = Math.max(0.05, Math.min(1, strength));
    switch (s) {
      case "tap":
        this.click(1400, 0.05, 0.35 * (0.4 + k), "triangle");
        this.burst(3000, 2, 0.04, 0.2 * (0.4 + k));
        break;
      case "strike":
        // A club through the ball: a crisp click and a rush of air.
        this.click(1900, 0.04, 0.4 * (0.4 + k), "square");
        this.burst(1400, 0.8, 0.22, 0.3 * (0.4 + k), 0.01, 3200);
        break;
      case "kick":
        this.click(120, 0.1, 0.55 * (0.4 + k), "sine");
        this.burst(700, 1.2, 0.06, 0.3 * (0.4 + k));
        break;
      case "twang":
        this.click(220, 0.22, 0.35, "sawtooth");
        this.click(330, 0.16, 0.2, "triangle", 0.01);
        break;
      case "post":
        this.click(620, 0.12, 0.4 * k, "triangle");
        break;
      case "clink":
        // Off the flagstick.
        this.click(1750, 0.12, 0.3 * (0.5 + k / 2), "triangle");
        this.click(2600, 0.2, 0.12, "sine", 0.01);
        break;
      case "cup":
        // Rattle, then the drop.
        for (let i = 0; i < 4; i++)
          this.click(1100 - i * 120, 0.05, 0.28 - i * 0.05, "triangle", i * 0.06);
        this.click(240, 0.2, 0.35, "sine", 0.26);
        break;
      case "splash":
        this.burst(1200, 0.8, 0.5, 0.6, 0, 300);
        this.burst(2500, 1.2, 0.25, 0.3, 0.05);
        break;
      case "sizzle":
        // Lava: a low gulp, then a long hiss of steam.
        this.click(90, 0.25, 0.4, "sine");
        this.burst(5000, 0.6, 1.1, 0.35, 0.04, 2500);
        break;
      case "land":
        this.click(260, 0.08, 0.35 * k, "triangle");
        break;
      case "sand":
        this.burst(1800, 0.7, 0.3, 0.25);
        break;
      case "cheer": {
        const notes = [523.25, 659.25, 783.99];
        notes.forEach((f, i) => this.click(f, 0.35, 0.22, "triangle", i * 0.09));
        break;
      }
      case "thunk":
        this.click(150, 0.12, 0.5 * (0.4 + k), "sine");
        this.burst(400, 1.5, 0.08, 0.3 * (0.4 + k));
        break;
      case "whoosh":
        this.burst(700, 0.8, 0.3, 0.3 * (0.4 + k), 0, 2400);
        break;
      case "leaves":
        this.burst(3500, 0.5, 0.35, 0.25);
        break;
      case "ace": {
        const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
        notes.forEach((f, i) => this.click(f, 0.5, 0.25, "triangle", i * 0.08));
        this.burst(4000, 0.5, 0.9, 0.08, 0.3);
        break;
      }
    }
  }

  dispose(): void {
    this.stopAmbient();
    void this.ctx?.close();
    this.ctx = null;
  }
}

/** A short buzz where the device supports it (Android browsers; iPhones don't). */
export function buzz(pattern: number | number[]): void {
  try {
    if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate(pattern);
  } catch {
    // Not allowed here; fine.
  }
}
