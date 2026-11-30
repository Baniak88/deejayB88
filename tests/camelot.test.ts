import { describe, it, expect } from 'vitest';
import { camelotFor, toCamelot, camelotCompatible, camelotScore, parseCamelot } from '../src/analysis/camelot';

describe('Camelot', () => {
  it('mapuje tonacje durowe i molowe', () => {
    expect(camelotFor(0, false)).toBe('8B'); // C
    expect(camelotFor(9, true)).toBe('8A'); // Am
    expect(camelotFor(7, false)).toBe('9B'); // G
    expect(camelotFor(11, false)).toBe('1B'); // B
    expect(camelotFor(8, true)).toBe('1A'); // G#m / Abm
    expect(camelotFor(1, true)).toBe('12A'); // C#m
    expect(camelotFor(4, false)).toBe('12B'); // E
  });

  it('rozpoznaje różne zapisy tonacji', () => {
    expect(toCamelot('Am')).toBe('8A');
    expect(toCamelot('A minor')).toBe('8A');
    expect(toCamelot('Abm')).toBe('1A');
    expect(toCamelot('C#')).toBe('3B');
    expect(toCamelot('F# major')).toBe('2B');
    expect(toCamelot('11a')).toBe('11A');
    expect(toCamelot('xyz')).toBeUndefined();
    expect(toCamelot('')).toBeUndefined();
  });

  it('reguły zgodności harmonicznej', () => {
    expect(camelotCompatible('8A', '8A')).toBe(true);
    expect(camelotCompatible('8A', '9A')).toBe(true);
    expect(camelotCompatible('8A', '7A')).toBe(true);
    expect(camelotCompatible('8A', '8B')).toBe(true);
    expect(camelotCompatible('12A', '1A')).toBe(true);
    expect(camelotCompatible('8A', '9B')).toBe(false);
    expect(camelotCompatible('8A', '10A')).toBe(false);
    expect(camelotCompatible(undefined, '8A')).toBe(false);
    expect(camelotScore('8A', '8A')).toBe(1);
    expect(camelotScore('8A', '9A')).toBe(0.8);
    expect(camelotScore('8A', '3B')).toBe(0);
    expect(parseCamelot('13A')).toBeNull();
  });
});
