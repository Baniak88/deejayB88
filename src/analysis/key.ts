import { FFT, hann, downsample } from './fft';
import { camelotFor, keyName } from './camelot';

export interface KeyResult {
  key: string;
  camelot: string;
  pc: number;
  minor: boolean;
  confidence: number;
  chroma: Float32Array;
}

// Profile tonalne Krumhansla-Kesslera (od toniki)
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

const SR = 11025;
const N = 8192;
const HOP = 4096;

/** Chromagram uśredniony po całym utworze. */
export function chromagram(mono: Float32Array, sampleRate: number): Float32Array {
  const { data, sampleRate: sr } = downsample(mono, sampleRate, SR);
  const fft = new FFT(N);
  const win = hann(N);
  const re = new Float32Array(N);
  const im = new Float32Array(N);
  const mag = new Float32Array(N / 2 + 1);
  const chroma = new Float32Array(12);
  const frame = new Float32Array(12);
  // Mapowanie binów → klasa wysokości z wagą zależną od odległości od półtonu
  const lo = Math.ceil((55 / sr) * N);
  const hi = Math.floor((2000 / sr) * N);
  const binPc = new Int8Array(hi + 1).fill(-1);
  const binW = new Float32Array(hi + 1);
  for (let b = lo; b <= hi; b++) {
    const f = (b * sr) / N;
    const midi = 69 + 12 * Math.log2(f / 440);
    const nearest = Math.round(midi);
    const dev = Math.abs(midi - nearest); // 0..0.5
    if (dev > 0.35) continue;
    binPc[b] = ((nearest % 12) + 12) % 12;
    binW[b] = Math.cos((dev / 0.35) * (Math.PI / 2)) ** 2;
  }
  for (let off = 0; off + N <= data.length; off += HOP) {
    fft.magnitudes(data, off, win, re, im, mag);
    frame.fill(0);
    let energy = 0;
    for (let b = lo; b <= hi; b++) {
      const pc = binPc[b];
      if (pc < 0) continue;
      const v = Math.sqrt(mag[b]) * binW[b];
      frame[pc] += v;
      energy += v;
    }
    if (energy < 1e-3) continue;
    for (let i = 0; i < 12; i++) chroma[i] += frame[i] / energy;
  }
  return chroma;
}

function pearson(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < 12; i++) {
    ma += a[i];
    mb += b[i];
  }
  ma /= 12;
  mb /= 12;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < 12; i++) {
    const x = a[i] - ma;
    const y = b[i] - mb;
    num += x * y;
    da += x * x;
    db += y * y;
  }
  return num / Math.sqrt(da * db + 1e-12);
}

export function keyFromChroma(chroma: Float32Array): Omit<KeyResult, 'chroma'> {
  let best = { pc: 0, minor: false, r: -2 };
  let second = -2;
  const rot = new Float32Array(12);
  for (let pc = 0; pc < 12; pc++) {
    for (let i = 0; i < 12; i++) rot[i] = chroma[(pc + i) % 12];
    for (const minor of [false, true]) {
      const r = pearson(rot, minor ? MINOR : MAJOR);
      if (r > best.r) {
        second = best.r;
        best = { pc, minor, r };
      } else if (r > second) second = r;
    }
  }
  return {
    pc: best.pc,
    minor: best.minor,
    key: keyName(best.pc, best.minor),
    camelot: camelotFor(best.pc, best.minor),
    confidence: Math.max(0, Math.min(1, (best.r - second) * 5 + best.r * 0.5)),
  };
}

export function detectKey(mono: Float32Array, sampleRate: number): KeyResult {
  const chroma = chromagram(mono, sampleRate);
  return { ...keyFromChroma(chroma), chroma };
}
