import { describe, it, expect } from 'vitest';
import { parseMidi, eventKey, relativeValue, defaultMapping, learn, keyForAction, allActions } from '../src/midi/mapping';

describe('MIDI', () => {
  it('parsuje note on/off i CC', () => {
    expect(parseMidi([0x90, 11, 100])).toEqual({ kind: 'note', channel: 0, number: 11, value: 100, on: true });
    expect(parseMidi([0x91, 11, 0])?.on).toBe(false);
    expect(parseMidi([0x81, 12, 64])).toEqual({ kind: 'note', channel: 1, number: 12, value: 0, on: false });
    expect(parseMidi([0xb0, 7, 65])).toMatchObject({ kind: 'cc', number: 7, value: 65 });
    expect(parseMidi([0xf8])).toBeNull();
    expect(parseMidi([0xe0, 0, 64])).toBeNull();
  });
  it('klucze i wartości względne', () => {
    expect(eventKey({ kind: 'cc', channel: 1, number: 7 })).toBe('cc:1:7');
    expect(relativeValue(1)).toBe(1);
    expect(relativeValue(127)).toBe(-1);
    expect(relativeValue(120)).toBe(-8);
  });
  it('domyślne mapowanie obejmuje oba decki i crossfader', () => {
    const m = defaultMapping();
    expect(m['note:0:11']).toBe('a.play');
    expect(m['note:1:11']).toBe('b.play');
    expect(m['cc:0:10']).toBe('g.crossfader');
    const actions = new Set(Object.values(m));
    for (const a of actions) expect(allActions()).toContain(a);
  });
  it('tryb learn zastępuje poprzednie przypisania', () => {
    let m = defaultMapping();
    m = learn(m, 'note:5:60', 'a.play');
    expect(m['note:5:60']).toBe('a.play');
    expect(m['note:0:11']).toBeUndefined();
    expect(keyForAction(m, 'a.play')).toBe('note:5:60');
    m = learn(m, 'note:5:60', 'b.cue');
    expect(keyForAction(m, 'a.play')).toBeUndefined();
  });
});
