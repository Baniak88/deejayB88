import { describe, it, expect } from 'vitest';
import { fxSeconds, beatsLabel, FX_BEATS } from '../src/audio/fx';

describe('Beat FX', () => {
  it('liczy czas efektu z BPM', () => {
    expect(fxSeconds(1, 120)).toBeCloseTo(0.5);
    expect(fxSeconds(0.5, 128)).toBeCloseTo(0.234375);
    expect(fxSeconds(4, 174)).toBeCloseTo(1.3793, 3);
    expect(fxSeconds(1, undefined)).toBeCloseTo(0.5);
  });
  it('etykiety beatów', () => {
    expect(FX_BEATS.map(beatsLabel)).toEqual(['1/4', '1/2', '3/4', '1', '2', '4', '8', '16']);
  });
});
