import { describe, it, expect } from 'vitest';
import { crossfaderGains, eqKnobToGain, filterKnob, phaseDiff, beatPhase, nearestBeat, beatFloor, trimToGain } from '../src/audio/mixerMath';

describe('crossfader', () => {
  it('skrajne pozycje dają tylko jeden deck', () => {
    for (const c of ['smooth', 'linear', 'sharp'] as const) {
      expect(crossfaderGains(0, c)).toEqual([1, 0]);
      const [a, b] = crossfaderGains(1, c);
      expect(a).toBeCloseTo(0);
      expect(b).toBeCloseTo(1);
    }
  });
  it('krzywa smooth ma stałą moc w środku', () => {
    const [a, b] = crossfaderGains(0.5, 'smooth');
    expect(a * a + b * b).toBeCloseTo(1);
  });
  it('krzywa sharp trzyma oba decki na pełnej głośności w środku', () => {
    expect(crossfaderGains(0.5, 'sharp')).toEqual([1, 1]);
    expect(crossfaderGains(0.97, 'sharp')[0]).toBeLessThan(1);
  });
});

describe('EQ / trim / filtr', () => {
  it('środek pokrętła EQ to 0 dB, dół to kill', () => {
    expect(eqKnobToGain(0.5)).toBeCloseTo(1);
    expect(eqKnobToGain(0)).toBe(0);
    expect(eqKnobToGain(1)).toBeCloseTo(2, 1);
  });
  it('trim ±12 dB', () => {
    expect(trimToGain(0.5)).toBeCloseTo(1);
    expect(trimToGain(1)).toBeCloseTo(3.98, 1);
  });
  it('filtr: środek nieaktywny, lewo LPF, prawo HPF', () => {
    expect(filterKnob(0).active).toBe(false);
    expect(filterKnob(-1).lpf).toBeLessThan(200);
    expect(filterKnob(1).hpf).toBeGreaterThan(5000);
    expect(filterKnob(-0.5).hpf).toBe(10);
  });
});

describe('faza i siatka beatów', () => {
  it('phaseDiff zawija do (-0.5, 0.5]', () => {
    expect(phaseDiff(0.9, 0.1)).toBeCloseTo(-0.2);
    expect(phaseDiff(0.1, 0.9)).toBeCloseTo(0.2);
    expect(phaseDiff(0.5, 0)).toBeCloseTo(0.5);
  });
  it('beatPhase / nearestBeat / beatFloor', () => {
    // 120 BPM → beat co 0.5 s, pierwszy beat 0.1 s
    expect(beatPhase(0.35, 0.1, 120)).toBeCloseTo(0.5);
    expect(nearestBeat(0.38, 0.1, 120)).toBeCloseTo(0.6);
    expect(beatFloor(0.59, 0.1, 120)).toBeCloseTo(0.1);
    expect(beatFloor(0.6, 0.1, 120)).toBeCloseTo(0.6);
  });
});
