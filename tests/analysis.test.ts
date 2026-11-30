import { describe, it, expect } from 'vitest';
import { detectBpm } from '../src/analysis/bpm';
import { detectKey } from '../src/analysis/key';
import { computeWaveform } from '../src/analysis/waveform';
import { beatTrack, chordTone, midiHz, SR } from './helpers/synth';

describe('detekcja BPM', () => {
  for (const bpm of [96, 122, 124, 128, 140, 150, 174]) {
    it(`rozpoznaje ${bpm} BPM i pierwszy beat`, () => {
      const first = 0.31;
      const r = detectBpm(beatTrack(bpm, 30, first), SR);
      expect(Math.abs(r.bpm - bpm)).toBeLessThan(0.1);
      const beat = 60 / bpm;
      let d = Math.abs(r.firstBeat - first) % beat;
      d = Math.min(d, beat - d);
      expect(d).toBeLessThan(0.02);
    });
  }

  for (const first of [0.05, 1.17]) {
    it(`ustawia siatkę dla pierwszego beatu w ${first} s`, () => {
      const r = detectBpm(beatTrack(128, 30, first), SR);
      const beat = 60 / 128;
      let d = Math.abs(r.firstBeat - first) % beat;
      d = Math.min(d, beat - d);
      expect(d).toBeLessThan(0.02);
    });
  }

  it('rozpoznaje tempo niecałkowite (126.5 BPM)', () => {
    const r = detectBpm(beatTrack(126.5, 40), SR);
    expect(Math.abs(r.bpm - 126.5)).toBeLessThan(0.1);
  });

  it('zwraca 0 dla zbyt krótkiego sygnału', () => {
    expect(detectBpm(new Float32Array(SR), SR).bpm).toBe(0);
  });
});

describe('detekcja tonacji', () => {
  const cases: [string, string, number[]][] = [
    ['Am', '8A', [57, 60, 64, 45]],
    ['C', '8B', [60, 64, 67, 48]],
    ['G', '9B', [55, 59, 62, 43]],
    ['F#m', '11A', [54, 57, 61, 42]],
    ['Eb', '5B', [51, 55, 58, 39]],
    ['Fm', '4A', [53, 56, 60, 41]],
  ];
  for (const [name, cam, notes] of cases) {
    it(`rozpoznaje ${name} (${cam})`, () => {
      // progresja: tonika (2x dłużej) → subdominanta → dominanta, aby była jednoznaczna
      const tonic = notes.map(midiHz);
      const minor = name.endsWith('m');
      const iv = [notes[0] + 5, notes[0] + 5 + (minor ? 3 : 4), notes[0] + 12, notes[3] + 5].map(midiHz);
      const v = [notes[0] + 7, notes[0] + 11, notes[0] + 14, notes[3] + 7].map(midiHz);
      const parts = [chordTone(tonic, 6), chordTone(iv, 3), chordTone(v, 3), chordTone(tonic, 6)];
      const all = new Float32Array(parts.reduce((s, p) => s + p.length, 0));
      let o = 0;
      for (const p of parts) {
        all.set(p, o);
        o += p.length;
      }
      const r = detectKey(all, SR);
      expect(r.key).toBe(name);
      expect(r.camelot).toBe(cam);
    });
  }
});

describe('waveform', () => {
  it('liczy dane z zadaną gęstością i oddziela pasma', () => {
    const lowTone = chordTone([60], 2);
    const w = computeWaveform(lowTone, SR, 100);
    expect(w.low.length).toBe(200);
    const avg = (a: Uint8Array) => a.reduce((s, v) => s + v, 0) / a.length;
    expect(avg(w.low)).toBeGreaterThan(avg(w.high));
    expect(Math.max(...w.peak)).toBeGreaterThan(200);
  });
});
