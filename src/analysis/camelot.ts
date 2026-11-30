/** Tonacje, notacja Camelot i reguły zgodności harmonicznej. */

export const MAJOR_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
export const MINOR_NAMES = ['Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Am', 'Bbm', 'Bm'];

/** Kod Camelot dla tonacji (pc: 0 = C … 11 = B). */
export function camelotFor(pc: number, minor: boolean): string {
  const majorPc = minor ? (pc + 3) % 12 : pc; // tonacja równoległa durowa ma ten sam numer
  const num = (((majorPc * 7) % 12) + 7) % 12 + 1;
  return `${num}${minor ? 'A' : 'B'}`;
}

export function keyName(pc: number, minor: boolean): string {
  return minor ? MINOR_NAMES[pc] : MAJOR_NAMES[pc];
}

const ALIASES: Record<string, string> = {
  'C#': 'Db', 'D#': 'Eb', 'Gb': 'F#', 'G#': 'Ab', 'A#': 'Bb',
  'Dbm': 'C#m', 'D#m': 'Ebm', 'Gbm': 'F#m', 'Abm': 'G#m', 'A#m': 'Bbm',
};

/** Zamienia nazwę tonacji (np. „Am”, „F#”, „Abm”, „8A”) na kod Camelot. */
export function toCamelot(key: string | undefined | null): string | undefined {
  if (!key) return undefined;
  const k = key.trim();
  if (/^(1[0-2]|[1-9])[ABab]$/.test(k)) return k.toUpperCase();
  const norm = k.replace(/\s*(min|minor|moll)$/i, 'm').replace(/\s*(maj|major|dur)$/i, '');
  const name = ALIASES[norm] ?? norm;
  let pc = MINOR_NAMES.indexOf(name);
  if (pc >= 0) return camelotFor(pc, true);
  pc = MAJOR_NAMES.indexOf(name);
  if (pc >= 0) return camelotFor(pc, false);
  return undefined;
}

export function parseCamelot(code: string): { num: number; letter: 'A' | 'B' } | null {
  const m = /^(1[0-2]|[1-9])([AB])$/.exec(code.toUpperCase());
  return m ? { num: Number(m[1]), letter: m[2] as 'A' | 'B' } : null;
}

/**
 * Zgodność harmoniczna: ta sama tonacja, ±1 na kole (ta sama litera)
 * lub ten sam numer z drugą literą (równoległa dur/moll).
 */
export function camelotCompatible(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  const x = parseCamelot(a);
  const y = parseCamelot(b);
  if (!x || !y) return false;
  if (x.num === y.num) return true;
  if (x.letter !== y.letter) return false;
  const d = Math.abs(x.num - y.num);
  return d === 1 || d === 11;
}

/** Ocena dopasowania (0–1): 1 = ta sama tonacja, 0.8 = sąsiednia, 0 = niepasująca. */
export function camelotScore(a: string | undefined, b: string | undefined): number {
  if (!a || !b) return 0;
  if (a.toUpperCase() === b.toUpperCase()) return 1;
  return camelotCompatible(a, b) ? 0.8 : 0;
}
