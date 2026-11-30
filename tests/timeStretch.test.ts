import { describe, it, expect } from 'vitest';
import { Wsola, hermite } from '../src/audio/timeStretch';

const SR = 44100;
function sine(freq: number, seconds: number): Float32Array {
  const n = Math.floor(SR * seconds);
  const a = new Float32Array(n);
  for (let i = 0; i < n; i++) a[i] = Math.sin((2 * Math.PI * freq * i) / SR);
  return a;
}

function zeroCrossFreq(x: Float32Array): number {
  let c = 0;
  for (let i = 1; i < x.length; i++) if (x[i - 1] < 0 && x[i] >= 0) c++;
  return (c * SR) / x.length;
}

function run(src: Float32Array, rate: number, outLen: number) {
  const w = new Wsola(1, (_c, start, len, out) => {
    for (let i = 0; i < len; i++) {
      const k = start + i;
      out[i] = k >= 0 && k < src.length ? src[k] : 0;
    }
  });
  w.reset(0);
  const out = new Float32Array(outLen);
  for (let off = 0; off < outLen; off += 128) w.process([out], off, Math.min(128, outLen - off), rate);
  return { out, w };
}

describe('WSOLA time-stretch (keylock)', () => {
  for (const rate of [0.92, 1.08, 1.16]) {
    it(`zachowuje wysokość dźwięku przy tempie ×${rate}`, () => {
      const src = sine(440, 4);
      const { out } = run(src, rate, SR * 2);
      // pomijamy początek (narastanie okna)
      const f = zeroCrossFreq(out.subarray(4096));
      expect(Math.abs(f - 440)).toBeLessThan(6);
    });

    it(`przesuwa pozycję zgodnie z tempem ×${rate}`, () => {
      const src = sine(220, 6);
      const outLen = SR * 2;
      const { w } = run(src, rate, outLen);
      // pozycja analizy wyprzedza wyjście najwyżej o jedną ramkę
      expect(Math.abs(w.position - outLen * rate)).toBeLessThan(w.frame * rate + 1);
    });
  }

  it('utrzymuje stałą głośność (suma okien Hanna = 1)', () => {
    const src = sine(300, 4);
    const { out } = run(src, 1.05, SR * 2);
    let peak = 0;
    for (let i = 8192; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]));
    expect(peak).toBeGreaterThan(0.85);
    expect(peak).toBeLessThan(1.15);
  });
});

describe('hermite', () => {
  it('przechodzi przez punkty węzłowe', () => {
    expect(hermite(0, 1, 2, 3, 0)).toBeCloseTo(1);
    expect(hermite(0, 1, 2, 3, 1)).toBeCloseTo(2);
    expect(hermite(0, 1, 2, 3, 0.5)).toBeCloseTo(1.5);
  });
});
