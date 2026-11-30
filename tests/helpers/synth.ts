/** Syntetyczne sygnały testowe. */
export const SR = 44100;

/** Stopa 4/4 + hi-hat na offbeatach + opcjonalny akord. */
export function beatTrack(bpm: number, seconds: number, firstBeat = 0.3, chord: number[] = [], seed = 1): Float32Array {
  const n = Math.floor(SR * seconds);
  const x = new Float32Array(n);
  const beat = 60 / bpm;
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    let v = 0;
    for (const f of chord) v += 0.05 * Math.sin(2 * Math.PI * f * t);
    const bt = t - firstBeat;
    if (bt >= 0) {
      const ph = bt % beat;
      v += 0.8 * Math.exp(-ph * 25) * Math.sin(2 * Math.PI * (45 + 110 * Math.exp(-ph * 35)) * ph);
      const off = (bt + beat / 2) % beat;
      v += 0.15 * Math.exp(-off * 70) * rnd();
    }
    x[i] = v;
  }
  return x;
}

/** Akord z harmonicznymi (bardziej realistyczna barwa). */
export function chordTone(freqs: number[], seconds: number): Float32Array {
  const n = Math.floor(SR * seconds);
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    let v = 0;
    for (const f of freqs) for (let h = 1; h <= 4; h++) v += (0.2 / h) * Math.sin(2 * Math.PI * f * h * t);
    x[i] = v * (0.6 + 0.4 * Math.sin(2 * Math.PI * 0.5 * t));
  }
  return x;
}

export const midiHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
