import { describe, it, expect } from 'vitest';
import { parseFileName, parseId3, parseFlac, isAudioFile } from '../src/library/metadata';

function id3Frame(id: string, text: string): number[] {
  const body = [3, ...new TextEncoder().encode(text)];
  const n = body.length;
  return [...id].map((c) => c.charCodeAt(0)).concat([(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f, 0, 0], body);
}

describe('metadane', () => {
  it('parsuje nazwę pliku', () => {
    expect(parseFileName('Daft Punk - One More Time.mp3')).toEqual({ artist: 'Daft Punk', title: 'One More Time' });
    expect(parseFileName('03. Bicep – Glue.flac')).toEqual({ artist: 'Bicep', title: 'Glue' });
    expect(parseFileName('just_a_title.wav')).toEqual({ artist: '', title: 'just a title' });
  });

  it('rozpoznaje pliki audio', () => {
    expect(isAudioFile('a.MP3')).toBe(true);
    expect(isAudioFile('a.txt')).toBe(false);
    expect(isAudioFile('noext', 'audio/mpeg')).toBe(true);
  });

  it('czyta ramki ID3v2.4 (UTF-8)', () => {
    const frames = [...id3Frame('TIT2', 'Zażółć'), ...id3Frame('TPE1', 'Artysta'), ...id3Frame('TBPM', '128'), ...id3Frame('TKEY', 'Am')];
    const n = frames.length;
    const buf = new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, (n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f, ...frames]);
    expect(parseId3(buf)).toEqual({ title: 'Zażółć', artist: 'Artysta', bpm: 128, key: 'Am' });
  });

  it('czyta komentarze Vorbis z FLAC', () => {
    const enc = new TextEncoder();
    const le = (v: number) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >> 24) & 255];
    const vendor = enc.encode('test');
    const comments = ['TITLE=Song', 'ARTIST=Band', 'BPM=125'].map((c) => enc.encode(c));
    const block = [...le(vendor.length), ...vendor, ...le(comments.length), ...comments.flatMap((c) => [...le(c.length), ...c])];
    const buf = new Uint8Array([...enc.encode('fLaC'), 0x84, (block.length >> 16) & 255, (block.length >> 8) & 255, block.length & 255, ...block]);
    expect(parseFlac(buf)).toEqual({ title: 'Song', artist: 'Band', bpm: 125 });
  });
});
