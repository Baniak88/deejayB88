/** Komunikaty między wątkiem głównym a procesorem decku (AudioWorklet). */
export type ToProcessor =
  | { type: 'load'; channels: Float32Array[] }
  | { type: 'unload' }
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'seek'; pos: number }
  | { type: 'rate'; rate: number }
  | { type: 'keylock'; on: boolean }
  | { type: 'loop'; start: number; end: number }
  | { type: 'loopOff' };

export type FromProcessor =
  | { type: 'pos'; pos: number; playing: boolean; time: number; rate: number }
  | { type: 'ended' }
  | { type: 'loaded'; length: number };

export const DECK_PROCESSOR = 'djb88-deck';
