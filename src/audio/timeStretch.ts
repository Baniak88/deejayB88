/**
 * WSOLA (Waveform Similarity Overlap-Add) – rozciąganie czasu bez zmiany wysokości dźwięku (keylock).
 * Czyta bezpośrednio z bufora źródłowego przez funkcję fetch, więc przewijanie i pętle są trywialne:
 * wystarczy reset(pos). Implementacja nie alokuje pamięci w trakcie pracy (bezpieczna dla AudioWorklet).
 */
export type FetchFn = (ch: number, start: number, len: number, out: Float32Array) => void;

export class Wsola {
  readonly frame: number;
  readonly hop: number;
  readonly tolerance: number;
  private window: Float32Array;
  private acc: Float32Array[];
  private seg: Float32Array[];
  private ref: Float32Array;
  private cand: Float32Array;
  private analysisPos = 0;
  private prevActual = 0;
  private first = true;
  /** Kolejka gotowych próbek (FIFO) na kanał. */
  private out: Float32Array[];
  private outRead = 0;
  private outWrite = 0;

  constructor(
    private channels: number,
    private fetch: FetchFn,
    frame = 2048,
    tolerance = 512,
  ) {
    this.frame = frame;
    this.hop = frame >> 1;
    this.tolerance = tolerance;
    this.window = new Float32Array(frame);
    for (let i = 0; i < frame; i++) this.window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / frame);
    this.acc = Array.from({ length: channels }, () => new Float32Array(frame));
    this.seg = Array.from({ length: channels }, () => new Float32Array(frame));
    this.out = Array.from({ length: channels }, () => new Float32Array(frame * 2));
    this.ref = new Float32Array(this.hop);
    this.cand = new Float32Array(this.hop + 2 * tolerance);
  }

  /** Zaczyna od nowa od pozycji pos (w próbkach źródła). */
  reset(pos: number): void {
    this.analysisPos = pos;
    this.prevActual = pos;
    this.first = true;
    this.outRead = this.outWrite = 0;
    for (const a of this.acc) a.fill(0);
  }

  /** Przesuwa pozycję analizy (np. przy zawinięciu pętli) bez przerywania strumienia. */
  shift(delta: number): void {
    this.analysisPos += delta;
    this.prevActual += delta;
  }

  get position(): number {
    return this.analysisPos;
  }

  /** Wypełnia outs[ch][offset..offset+n) próbkami rozciągniętymi o współczynnik rate (tempo). */
  process(outs: Float32Array[], offset: number, n: number, rate: number): void {
    let written = 0;
    while (written < n) {
      if (this.outRead >= this.outWrite) this.generate(rate);
      const take = Math.min(n - written, this.outWrite - this.outRead);
      for (let c = 0; c < this.channels; c++) {
        outs[c].set(this.out[c].subarray(this.outRead, this.outRead + take), offset + written);
      }
      this.outRead += take;
      written += take;
    }
  }

  private generate(rate: number): void {
    const { frame, hop } = this;
    const nominal = Math.round(this.analysisPos);
    let delta = 0;
    if (!this.first) {
      delta = this.bestOffset(nominal, this.prevActual + hop);
    }
    const actual = nominal + delta;
    for (let c = 0; c < this.channels; c++) {
      const seg = this.seg[c];
      this.fetch(c, actual, frame, seg);
      const acc = this.acc[c];
      const w = this.window;
      for (let i = 0; i < frame; i++) acc[i] += w[i] * seg[i];
      // Pierwsza połowa jest kompletna (suma okien Hanna = 1) → do kolejki wyjściowej.
      const out = this.out[c];
      out.set(acc.subarray(0, hop), 0);
      acc.copyWithin(0, hop);
      acc.fill(0, frame - hop);
    }
    this.outRead = 0;
    this.outWrite = hop;
    this.prevActual = actual;
    this.analysisPos += hop * rate;
    this.first = false;
  }

  /** Szuka przesunięcia z zakresu ±tolerance najlepiej pasującego do naturalnej kontynuacji poprzedniej ramki. */
  private bestOffset(nominal: number, natural: number): number {
    const { hop, tolerance } = this;
    const ref = this.ref;
    const cand = this.cand;
    // Mono (suma kanałów) – referencja i obszar poszukiwań.
    this.fetchMono(natural, hop, ref);
    this.fetchMono(nominal - tolerance, hop + 2 * tolerance, cand);

    const coarse = 4;
    let best = 0;
    let bestScore = -Infinity;
    for (let d = -tolerance; d <= tolerance; d += coarse) {
      const s = this.score(ref, cand, d + tolerance, coarse);
      if (s > bestScore) {
        bestScore = s;
        best = d;
      }
    }
    // Doprecyzowanie z krokiem 1.
    const lo = Math.max(-tolerance, best - coarse + 1);
    const hi = Math.min(tolerance, best + coarse - 1);
    bestScore = -Infinity;
    let refined = best;
    for (let d = lo; d <= hi; d++) {
      const s = this.score(ref, cand, d + tolerance, 2);
      if (s > bestScore) {
        bestScore = s;
        refined = d;
      }
    }
    return refined;
  }

  private score(ref: Float32Array, cand: Float32Array, off: number, step: number): number {
    let dot = 0;
    let energy = 1e-9;
    for (let i = 0; i < ref.length; i += step) {
      const v = cand[off + i];
      dot += ref[i] * v;
      energy += v * v;
    }
    return dot / Math.sqrt(energy);
  }

  private tmp = new Float32Array(0);
  private fetchMono(start: number, len: number, out: Float32Array): void {
    if (this.tmp.length < len) this.tmp = new Float32Array(len);
    const tmp = this.tmp.subarray(0, len);
    this.fetch(0, start, len, out);
    for (let c = 1; c < this.channels; c++) {
      this.fetch(c, start, len, tmp);
      for (let i = 0; i < len; i++) out[i] += tmp[i];
    }
  }
}

/** Interpolacja Hermite'a (4 punkty) do odtwarzania bez keylocka. */
export function hermite(xm1: number, x0: number, x1: number, x2: number, t: number): number {
  const c = (x1 - xm1) * 0.5;
  const v = x0 - x1;
  const w = c + v;
  const a = w + v + (x2 - x0) * 0.5;
  const b = w + a;
  return ((a * t - b) * t + c) * t + x0;
}
