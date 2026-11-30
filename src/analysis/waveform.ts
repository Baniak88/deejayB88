import type { WaveformData } from '../types';

/** Filtr dwubiegunowy (biquad RBJ) do podziału na pasma. */
class Biquad {
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;
  private b0: number;
  private b1: number;
  private b2: number;
  private a1: number;
  private a2: number;
  constructor(type: 'lp' | 'hp', f: number, sr: number, q = Math.SQRT1_2) {
    const w = (2 * Math.PI * f) / sr;
    const cs = Math.cos(w);
    const alpha = Math.sin(w) / (2 * q);
    const a0 = 1 + alpha;
    if (type === 'lp') {
      this.b0 = (1 - cs) / 2 / a0;
      this.b1 = (1 - cs) / a0;
      this.b2 = this.b0;
    } else {
      this.b0 = (1 + cs) / 2 / a0;
      this.b1 = -(1 + cs) / a0;
      this.b2 = this.b0;
    }
    this.a1 = (-2 * cs) / a0;
    this.a2 = (1 - alpha) / a0;
  }
  run(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

export const WAVEFORM_RATE = 150; // punktów na sekundę

/** Liczy dane waveformu: szczyt + energia pasm niskich (<200 Hz), średnich i wysokich (>2.5 kHz). */
export function computeWaveform(mono: Float32Array, sampleRate: number, rate = WAVEFORM_RATE): WaveformData {
  const per = sampleRate / rate;
  const n = Math.ceil(mono.length / per);
  const lowF = [new Biquad('lp', 200, sampleRate), new Biquad('lp', 200, sampleRate)];
  const midF = [new Biquad('hp', 200, sampleRate), new Biquad('lp', 2500, sampleRate)];
  const highF = [new Biquad('hp', 2500, sampleRate), new Biquad('hp', 2500, sampleRate)];
  const low = new Float32Array(n);
  const mid = new Float32Array(n);
  const high = new Float32Array(n);
  const peak = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const start = Math.floor(i * per);
    const end = Math.min(mono.length, Math.floor((i + 1) * per));
    let sl = 0;
    let sm = 0;
    let sh = 0;
    let pk = 0;
    for (let k = start; k < end; k++) {
      const x = mono[k];
      const l = lowF[1].run(lowF[0].run(x));
      const m = midF[1].run(midF[0].run(x));
      const hh = highF[1].run(highF[0].run(x));
      sl += l * l;
      sm += m * m;
      sh += hh * hh;
      const ax = x < 0 ? -x : x;
      if (ax > pk) pk = ax;
    }
    const cnt = Math.max(1, end - start);
    low[i] = Math.sqrt(sl / cnt);
    mid[i] = Math.sqrt(sm / cnt);
    high[i] = Math.sqrt(sh / cnt);
    peak[i] = pk;
  }
  // Normalizacja: wspólna skala dla pasm (zachowuje proporcje), wysokie lekko podbite
  const q = (a: Float32Array) => {
    const s = Array.from(a).sort((x, y) => x - y);
    return s[Math.floor(s.length * 0.995)] || 1;
  };
  const scale = Math.max(q(low), q(mid), q(high) * 2, 1e-6);
  const pscale = q(peak) || 1;
  const toU8 = (a: Float32Array, s: number, boost = 1) => {
    const o = new Uint8Array(a.length);
    for (let i = 0; i < a.length; i++) o[i] = Math.min(255, Math.round((a[i] / s) * boost * 255));
    return o;
  };
  return {
    rate,
    low: toU8(low, scale),
    mid: toU8(mid, scale, 1.3),
    high: toU8(high, scale, 2),
    peak: toU8(peak, pscale),
  };
}
