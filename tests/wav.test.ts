import { describe, it, expect } from 'vitest';
import { encodeWav } from '../src/audio/wav';

describe('encodeWav', () => {
  it('tworzy poprawny nagłówek i dane PCM 16-bit stereo', () => {
    const L = new Float32Array([0, 1, -1, 0.5]);
    const R = new Float32Array([0, -1, 1, -0.5]);
    const buf = encodeWav([L, R], 44100);
    const v = new DataView(buf);
    const s = (o: number, n: number) => String.fromCharCode(...new Uint8Array(buf, o, n));
    expect(s(0, 4)).toBe('RIFF');
    expect(s(8, 4)).toBe('WAVE');
    expect(v.getUint16(22, true)).toBe(2);
    expect(v.getUint32(24, true)).toBe(44100);
    expect(v.getUint32(40, true)).toBe(16);
    expect(buf.byteLength).toBe(44 + 16);
    expect(v.getInt16(44 + 4, true)).toBe(32767); // L[1]
    expect(v.getInt16(44 + 6, true)).toBe(-32768); // R[1]
    expect(v.getInt16(44 + 12, true)).toBe(16383); // L[3]
  });
});
