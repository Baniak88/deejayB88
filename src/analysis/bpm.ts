import { FFT, hann, downsample } from './fft';

export interface BpmResult {
  bpm: number;
  firstBeat: number;
  confidence: number;
}

export interface OnsetEnvelope {
  env: Float32Array;
  /** Obwiednia pasma basu (stopa) – do ustalenia fazy siatki. */
  low: Float32Array;
  fps: number;
  /** Przesunięcie czasowe ramki względem początku (s). */
  offset: number;
}

const ANALYSIS_SR = 11025;
const FFT_SIZE = 512;
const HOP = 64;

/** Obwiednia „onsetów” – spectral flux z kompresją logarytmiczną, pasma ważone ku basowi. */
export function onsetEnvelope(mono: Float32Array, sampleRate: number): OnsetEnvelope {
  const { data, sampleRate: sr } = downsample(mono, sampleRate, ANALYSIS_SR);
  const fft = new FFT(FFT_SIZE);
  const win = hann(FFT_SIZE);
  const re = new Float32Array(FFT_SIZE);
  const im = new Float32Array(FFT_SIZE);
  const bins = FFT_SIZE / 2 + 1;
  let prev = new Float32Array(bins);
  let cur = new Float32Array(bins);
  const frames = Math.max(0, Math.floor((data.length - FFT_SIZE) / HOP) + 1);
  const env = new Float32Array(frames);
  const lowEnv = new Float32Array(frames);
  const lowBin = Math.max(2, Math.floor((180 / sr) * FFT_SIZE));
  const maxBin = Math.floor((5000 / sr) * FFT_SIZE);
  const weights = new Float32Array(bins);
  for (let b = 0; b < bins; b++) {
    const f = (b * sr) / FFT_SIZE;
    weights[b] = f < 200 ? 1.6 : f < 2000 ? 1 : 0.7;
  }
  for (let t = 0; t < frames; t++) {
    fft.magnitudes(data, t * HOP, win, re, im, cur);
    let flux = 0;
    let lowFlux = 0;
    for (let b = 1; b < maxBin; b++) {
      const v = Math.log1p(100 * cur[b]);
      const d = v - prev[b];
      if (d > 0) {
        flux += d * weights[b];
        if (b <= lowBin) lowFlux += d;
      }
      cur[b] = v;
    }
    env[t] = flux;
    lowEnv[t] = lowFlux;
    const tmp = prev;
    prev = cur;
    cur = tmp;
  }
  const fps = sr / HOP;
  return { env: normalise(detrend(env, Math.round(fps * 0.2))), low: normalise(detrend(lowEnv, Math.round(fps * 0.2))), fps, offset: ONSET_OFFSET };
}

/** Przesunięcie piku strumienia widmowego względem rzeczywistego uderzenia (skalibrowane testami). */
const ONSET_OFFSET = 0.0401;

/** Odjęcie lokalnej średniej (okno ±w) i prostowanie jednopołówkowe. */
function detrend(env: Float32Array, w: number): Float32Array {
  const frames = env.length;
  const out = new Float32Array(frames);
  let sum = 0;
  for (let i = 0; i < Math.min(frames, w); i++) sum += env[i];
  for (let i = 0; i < frames; i++) {
    const add = i + w;
    const rem = i - w - 1;
    if (add < frames) sum += env[add];
    if (rem >= 0) sum -= env[rem];
    const cnt = Math.min(frames - 1, i + w) - Math.max(0, i - w) + 1;
    const v = env[i] - sum / cnt;
    out[i] = v > 0 ? v : 0;
  }
  return out;
}

function normalise(a: Float32Array): Float32Array {
  let m = 0;
  for (let i = 0; i < a.length; i++) m += a[i];
  m = m / (a.length || 1) || 1;
  for (let i = 0; i < a.length; i++) a[i] /= m;
  return a;
}

/** Wartość obwiedni z interpolacją liniową. */
function at(env: Float32Array, x: number): number {
  const i = Math.floor(x);
  if (i < 0 || i + 1 >= env.length) return 0;
  const f = x - i;
  return env[i] * (1 - f) + env[i + 1] * f;
}

/** Ocena siatki o okresie P (ramki): najlepsza faza i suma obwiedni w punktach beatów. */
function combScore(env: Float32Array, period: number, phaseStep = 0.5): { score: number; phase: number } {
  let best = -1;
  let bestPhase = 0;
  const n = env.length;
  for (let ph = 0; ph < period; ph += phaseStep) {
    let s = 0;
    let cnt = 0;
    for (let x = ph; x < n - 1; x += period) {
      // beat + lekkie wsparcie dla ósemek
      s += at(env, x) + 0.25 * at(env, x + period / 2);
      cnt++;
    }
    if (cnt && s / cnt > best) {
      best = s / cnt;
      bestPhase = ph;
    }
  }
  return { score: best, phase: bestPhase };
}

/** Rozkład a priori tempa (log-normalny wokół 122 BPM) – rozstrzyga błędy oktawowe. */
function prior(bpm: number): number {
  const d = Math.log2(bpm / 122);
  return Math.exp(-0.5 * (d / 0.9) ** 2);
}

export function detectBpm(mono: Float32Array, sampleRate: number, minBpm = 70, maxBpm = 180): BpmResult {
  const { env, low, fps, offset } = onsetEnvelope(mono, sampleRate);
  if (env.length < fps * 4) return { bpm: 0, firstBeat: 0, confidence: 0 };

  // 1) Autokorelacja obwiedni (z sumą harmonicznych)
  const minLag = Math.floor((60 * fps) / (maxBpm * 1.02));
  const maxLag = Math.ceil((60 * fps) / (minBpm * 0.98));
  const acf = new Float32Array(maxLag * 4 + 2);
  const n = env.length;
  for (let lag = minLag; lag < acf.length; lag++) {
    let s = 0;
    for (let i = 0; i + lag < n; i++) s += env[i] * env[i + lag];
    acf[lag] = s / (n - lag);
  }
  let bestLag = minLag;
  let bestVal = -Infinity;
  for (let lag = minLag; lag <= maxLag; lag++) {
    const v = (acf[lag] + 0.5 * (acf[lag * 2] ?? 0) + 0.25 * (acf[lag * 4] ?? 0)) * prior((60 * fps) / lag);
    if (v > bestVal) {
      bestVal = v;
      bestLag = lag;
    }
  }
  // interpolacja paraboliczna
  let lagF = bestLag;
  if (bestLag > minLag && bestLag < maxLag) {
    const a = acf[bestLag - 1];
    const b = acf[bestLag];
    const c = acf[bestLag + 1];
    const den = a - 2 * b + c;
    if (den !== 0) lagF = bestLag + (0.5 * (a - c)) / den;
  }
  let bpm = (60 * fps) / lagF;

  // 2) Sprawdzenie kandydatów oktawowych siatką grzebieniową
  const cands = [bpm, bpm * 2, bpm / 2, (bpm * 3) / 2, (bpm * 2) / 3].filter((b) => b >= minBpm && b <= maxBpm);
  let bestScore = -1;
  for (const c of cands) {
    const s = combScore(env, (60 * fps) / c, 1).score * prior(c);
    if (s > bestScore) {
      bestScore = s;
      bpm = c;
    }
  }

  // 3) Doprecyzowanie: zgrubnie co 0.05, potem co 0.005 BPM
  const refine = (center: number, span: number, step: number) => {
    let best = { bpm: center, score: -1, phase: 0 };
    for (let b = center - span; b <= center + span + 1e-9; b += step) {
      const r = combScore(env, (60 * fps) / b);
      if (r.score > best.score) best = { bpm: b, score: r.score, phase: r.phase };
    }
    return best;
  };
  let r = refine(bpm, 2, 0.05);
  r = refine(r.bpm, 0.06, 0.005);

  // 4) Muzyka klubowa ma zwykle całkowite BPM – przyciągamy, jeśli to niewiele kosztuje
  const rounded = Math.round(r.bpm);
  if (Math.abs(rounded - r.bpm) < 0.08) {
    const rr = combScore(env, (60 * fps) / rounded);
    if (rr.score >= r.score * 0.985) r = { bpm: rounded, score: rr.score, phase: rr.phase };
  }

  // 5) Faza siatki: stopa (pasmo basu) ma pierwszeństwo przed hi-hatami na offbeatach
  const period0 = (60 * fps) / r.bpm;
  const phaseEnv = new Float32Array(env.length);
  for (let i = 0; i < env.length; i++) phaseEnv[i] = 2 * low[i] + env[i];
  let bestPh = r.phase;
  let bestPs = -1;
  for (let ph = 0; ph < period0; ph += 0.25) {
    let s = 0;
    for (let x = ph; x < n - 1; x += period0) s += at(phaseEnv, x);
    if (s > bestPs) {
      bestPs = s;
      bestPh = ph;
    }
  }
  r = { ...r, phase: bestPh };

  // Pewność: kontrast wyniku najlepszej siatki względem przesuniętej o pół beatu
  const period = (60 * fps) / r.bpm;
  let off = 0;
  let cnt = 0;
  for (let x = r.phase + period / 2; x < n - 1; x += period) {
    off += at(env, x);
    cnt++;
  }
  const offAvg = cnt ? off / cnt : 0;
  const confidence = Math.max(0, Math.min(1, 1 - offAvg / (r.score + 1e-9)));

  const beatLen = 60 / r.bpm;
  let firstBeat = r.phase / fps + offset;
  firstBeat = ((firstBeat % beatLen) + beatLen) % beatLen;
  return { bpm: Math.round(r.bpm * 100) / 100, firstBeat, confidence };
}
