import { describe, it, expect } from 'vitest';
import { en } from '../src/i18n/en';
import { pl } from '../src/i18n/pl';

describe('i18n', () => {
  it('pl i en mają ten sam zestaw kluczy', () => {
    expect(Object.keys(pl).sort()).toEqual(Object.keys(en).sort());
  });

  it('parametry {x} są takie same w obu językach', () => {
    const params = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
    for (const k of Object.keys(en) as (keyof typeof en)[]) {
      expect(params(pl[k]), k).toBe(params(en[k]));
    }
  });

  it('angielski używa pisowni brytyjskiej', () => {
    const american = /\b(color|analyze|analyzing|favorite|organize|synchronize|center|behavior|catalog)\b/i;
    for (const [k, v] of Object.entries(en)) expect(american.test(v), `${k}: ${v}`).toBe(false);
  });
});
