/** Radix-2 FFT (w miejscu) z prekomputowanymi tablicami. */
export class FFT {
  readonly size: number;
  private cos: Float32Array;
  private sin: Float32Array;
  private rev: Uint32Array;

  constructor(size: number) {
    if (size & (size - 1)) throw new Error('FFT size must be a power of two');
    this.size = size;
    this.cos = new Float32Array(size / 2);
    this.sin = new Float32Array(size / 2);
    for (let i = 0; i < size / 2; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / size);
      this.sin[i] = -Math.sin((2 * Math.PI * i) / size);
    }
    this.rev = new Uint32Array(size);
    const bits = Math.log2(size);
    for (let i = 0; i < size; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      this.rev[i] = r;
    }
  }

  /** Transformata w miejscu: re/im długości size. */
  transform(re: Float32Array, im: Float32Array): void {
    const n = this.size;
    for (let i = 0; i < n; i++) {
      const j = this.rev[i];
      if (j > i) {
        let t = re[i];
        re[i] = re[j];
        re[j] = t;
        t = im[i];
        im[i] = im[j];
        im[j] = t;
      }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const half = len >> 1;
      const step = n / len;
      for (let i = 0; i < n; i += len) {
        for (let j = 0; j < half; j++) {
          const k = j * step;
          const wr = this.cos[k];
          const wi = this.sin[k];
          const a = i + j;
          const b = a + half;
          const tr = re[b] * wr - im[b] * wi;
          const ti = re[b] * wi + im[b] * wr;
          re[b] = re[a] - tr;
          im[b] = im[a] - ti;
          re[a] += tr;
          im[a] += ti;
        }
      }
    }
  }

  /** Widmo amplitudowe (size/2 + 1 binów) okienkowanego fragmentu. */
  magnitudes(input: Float32Array, offset: number, window: Float32Array, re: Float32Array, im: Float32Array, out: Float32Array): void {
    const n = this.size;
    for (let i = 0; i < n; i++) {
      const idx = offset + i;
      re[i] = idx >= 0 && idx < input.length ? input[idx] * window[i] : 0;
      im[i] = 0;
    }
    this.transform(re, im);
    for (let i = 0; i <= n / 2; i++) out[i] = Math.hypot(re[i], im[i]);
  }
}

export function hann(n: number): Float32Array {
  const w = new Float32Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
  return w;
}

/** Proste zmniejszenie częstotliwości próbkowania (uśrednianie + decymacja). */
export function downsample(x: Float32Array, sr: number, target: number): { data: Float32Array; sampleRate: number } {
  const factor = Math.max(1, Math.floor(sr / target));
  if (factor === 1) return { data: x, sampleRate: sr };
  const n = Math.floor(x.length / factor);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    const base = i * factor;
    for (let k = 0; k < factor; k++) s += x[base + k];
    out[i] = s / factor;
  }
  return { data: out, sampleRate: sr / factor };
}
