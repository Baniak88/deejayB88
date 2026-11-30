/** Czysta matematyka miksera – testowalna bez Web Audio. */
export type XfCurve = 'smooth' | 'linear' | 'sharp';

/** Wzmocnienia decków A/B dla pozycji crossfadera x ∈ [0,1] (0 = tylko A). */
export function crossfaderGains(x: number, curve: XfCurve): [number, number] {
  x = Math.min(1, Math.max(0, x));
  switch (curve) {
    case 'linear':
      return [1 - x, x];
    case 'sharp': {
      const k = 1 / 0.06; // pełne wycięcie na ostatnich 6% drogi
      return [Math.min(1, (1 - x) * k), Math.min(1, x * k)];
    }
    case 'smooth':
    default:
      return [Math.cos((x * Math.PI) / 2), Math.sin((x * Math.PI) / 2)];
  }
}

export const dbToGain = (db: number) => Math.pow(10, db / 20);
export const gainToDb = (g: number) => (g <= 0 ? -Infinity : 20 * Math.log10(g));

/** Pokrętło EQ v ∈ [0,1], środek 0.5 = 0 dB, góra +6 dB, dół = pełne wycięcie. */
export function eqKnobToGain(v: number): number {
  v = Math.min(1, Math.max(0, v));
  if (v <= 0.001) return 0;
  if (v <= 0.5) return dbToGain(-40 * (1 - v / 0.5) ** 1.5);
  return dbToGain(6 * ((v - 0.5) / 0.5));
}

/** Trim v ∈ [0,1], środek = 0 dB, zakres ±12 dB. */
export function trimToGain(v: number): number {
  return dbToGain((Math.min(1, Math.max(0, v)) - 0.5) * 24);
}

/** Suwak kanału / master: krzywa zbliżona do logarytmicznej. */
export function faderToGain(v: number): number {
  v = Math.min(1, Math.max(0, v));
  return v * v;
}

/**
 * Filtr na jednym pokrętle: f ∈ [-1, 1]. Ujemne = LPF (w lewo ciemniej), dodatnie = HPF.
 * Zwraca częstotliwości odcięcia obu filtrów (gdy nieaktywne – skrajne wartości).
 */
export function filterKnob(f: number): { lpf: number; hpf: number; active: boolean } {
  f = Math.min(1, Math.max(-1, f));
  const dead = 0.03;
  if (Math.abs(f) < dead) return { lpf: 22000, hpf: 10, active: false };
  const amt = (Math.abs(f) - dead) / (1 - dead);
  if (f < 0) return { lpf: 20000 * Math.pow(120 / 20000, amt), hpf: 10, active: true };
  return { lpf: 22000, hpf: 20 * Math.pow(9000 / 20, amt), active: true };
}

/** Odległość fazy w beatach w zakresie (-0.5, 0.5]. */
export function phaseDiff(a: number, b: number): number {
  let d = (a - b) % 1;
  if (d > 0.5) d -= 1;
  if (d <= -0.5) d += 1;
  return d;
}

/** Faza beatu (0..1) dla pozycji w sekundach. */
export function beatPhase(pos: number, firstBeat: number, bpm: number): number {
  const beat = (pos - firstBeat) / (60 / bpm);
  return beat - Math.floor(beat);
}

/** Najbliższy beat (sekundy) – kwantyzacja. */
export function nearestBeat(pos: number, firstBeat: number, bpm: number): number {
  const len = 60 / bpm;
  return firstBeat + Math.round((pos - firstBeat) / len) * len;
}

/** Beat nie późniejszy niż pos (początek pętli). */
export function beatFloor(pos: number, firstBeat: number, bpm: number): number {
  const len = 60 / bpm;
  return firstBeat + Math.floor((pos - firstBeat) / len + 1e-6) * len;
}
