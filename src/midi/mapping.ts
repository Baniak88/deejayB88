/** Mapowanie MIDI: klucz komunikatu → akcja. Czyste funkcje (testowalne). */

export type MidiKind = 'note' | 'cc';

export interface MidiEvent {
  kind: MidiKind;
  channel: number; // 0–15
  number: number; // nuta / numer CC
  value: number; // velocity / wartość 0–127
  on: boolean; // dla nut: note-on z velocity > 0
}

/** Akcje dostępne do przypisania (d = deck a/b). */
export const DECK_ACTIONS = [
  'play',
  'cue',
  'sync',
  'master',
  'keylock',
  'hc1',
  'hc2',
  'hc3',
  'hc4',
  'loop4',
  'loopExit',
  'nudgeBack',
  'nudgeFwd',
  'tempo',
  'jog',
  'trim',
  'eqHigh',
  'eqMid',
  'eqLow',
  'filter',
  'volume',
  'fxOn',
  'fxLevel',
] as const;
export type DeckAction = (typeof DECK_ACTIONS)[number];
export const GLOBAL_ACTIONS = ['crossfader', 'master'] as const;

export const CONTINUOUS: ReadonlySet<string> = new Set(['tempo', 'jog', 'trim', 'eqHigh', 'eqMid', 'eqLow', 'filter', 'volume', 'fxLevel', 'crossfader', 'master']);

export function allActions(): string[] {
  const out: string[] = [];
  for (const d of ['a', 'b']) for (const a of DECK_ACTIONS) out.push(`${d}.${a}`);
  for (const g of GLOBAL_ACTIONS) out.push(`g.${g}`);
  return out;
}

export function parseMidi(data: Uint8Array | number[]): MidiEvent | null {
  if (data.length < 2) return null;
  const status = data[0] & 0xf0;
  const channel = data[0] & 0x0f;
  const number = data[1];
  const value = data[2] ?? 0;
  if (status === 0x90) return { kind: 'note', channel, number, value, on: value > 0 };
  if (status === 0x80) return { kind: 'note', channel, number, value: 0, on: false };
  if (status === 0xb0) return { kind: 'cc', channel, number, value, on: value > 0 };
  return null;
}

export function eventKey(e: Pick<MidiEvent, 'kind' | 'channel' | 'number'>): string {
  return `${e.kind}:${e.channel}:${e.number}`;
}

export function keyLabel(key: string): string {
  const [kind, ch, num] = key.split(':');
  return `${kind === 'note' ? 'Note' : 'CC'} ${num} · ch ${Number(ch) + 1}`;
}

/** Względna wartość enkodera (jog): 1..63 = w przód, 65..127 = w tył (uzupełnienie do dwóch). */
export function relativeValue(v: number): number {
  return v < 64 ? v : v - 128;
}

/**
 * Domyślne mapowanie (ogólny kontroler 2-kanałowy): kanał MIDI 1 = deck A, kanał 2 = deck B.
 * Nuty: 11 play, 12 cue, 13 sync, 14 master, 15 keylock, 20–23 hot cue, 24 loop 4, 25 wyjście z pętli,
 * 26/27 nudge. CC: 0 tempo, 1 trim, 2 hi, 3 mid, 4 low, 5 filtr, 6 głośność, 7 jog (względny),
 * 8 poziom FX, nuta 30 FX on. Kanał 1, CC 10 = crossfader, CC 11 = master.
 */
export function defaultMapping(): Record<string, string> {
  const m: Record<string, string> = {};
  const notes: [number, DeckAction][] = [
    [11, 'play'],
    [12, 'cue'],
    [13, 'sync'],
    [14, 'master'],
    [15, 'keylock'],
    [20, 'hc1'],
    [21, 'hc2'],
    [22, 'hc3'],
    [23, 'hc4'],
    [24, 'loop4'],
    [25, 'loopExit'],
    [26, 'nudgeBack'],
    [27, 'nudgeFwd'],
    [30, 'fxOn'],
  ];
  const ccs: [number, DeckAction][] = [
    [0, 'tempo'],
    [1, 'trim'],
    [2, 'eqHigh'],
    [3, 'eqMid'],
    [4, 'eqLow'],
    [5, 'filter'],
    [6, 'volume'],
    [7, 'jog'],
    [8, 'fxLevel'],
  ];
  for (const [ch, d] of [
    [0, 'a'],
    [1, 'b'],
  ] as const) {
    for (const [n, a] of notes) m[`note:${ch}:${n}`] = `${d}.${a}`;
    for (const [n, a] of ccs) m[`cc:${ch}:${n}`] = `${d}.${a}`;
  }
  m['cc:0:10'] = 'g.crossfader';
  m['cc:0:11'] = 'g.master';
  return m;
}

/** Przypisuje akcję do klucza (usuwa poprzednie przypisania tej akcji i tego klucza). */
export function learn(mapping: Record<string, string>, key: string, action: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, a] of Object.entries(mapping)) if (k !== key && a !== action) out[k] = a;
  out[key] = action;
  return out;
}

export function keyForAction(mapping: Record<string, string>, action: string): string | undefined {
  return Object.entries(mapping).find(([, a]) => a === action)?.[0];
}
