import { describe, it, expect } from 'vitest';
import { totalDuration, moveItem, suggestNext, bpmDistance, exportTxt, exportCsv, exportM3u, exportJson, parseSetJson } from '../src/library/sets';
import { queryTracks, parseTags, camelotSortKey } from '../src/library/query';
import type { DjSet } from '../src/library/db';
import { mkTrack } from './helpers/tracks';

const a = mkTrack({ id: 'a', title: 'Alpha', artist: 'Zed', bpm: 124, camelot: '8A', duration: 360 });
const b = mkTrack({ id: 'b', title: 'Beta', artist: 'Ann', bpm: 126, camelot: '9A', duration: 300, rating: 5 });
const c = mkTrack({ id: 'c', title: 'Gamma', artist: 'Bob', bpm: 140, camelot: '8A', duration: 240 });
const d = mkTrack({ id: 'd', title: 'Delta', artist: 'Cid', bpm: 62, camelot: '8B', duration: 200 });
const e = mkTrack({ id: 'e', title: 'Eps', artist: 'Dee', bpm: 125, camelot: '3B', duration: 200 });
const lib = [a, b, c, d, e];
const map = new Map(lib.map((t) => [t.id, t]));

const set: DjSet = {
  id: 's1',
  name: 'Sobota',
  createdAt: 0,
  updatedAt: 0,
  items: [
    { uid: '1', trackId: 'a', title: 'Alpha', artist: 'Zed', note: 'bass swap na 32' },
    { uid: '2', trackId: 'b', title: 'Beta', artist: 'Ann', note: '' },
    { uid: '3', spotify: { id: 'sp1', uri: 'spotify:track:sp1', title: 'Remote', artist: 'X, Y', duration: 180 }, title: 'Remote', artist: 'X, Y', note: '' },
  ],
};

describe('logika setów', () => {
  it('liczy łączny czas (także utworów ze Spotify)', () => {
    expect(totalDuration(set, map)).toBe(360 + 300 + 180);
  });

  it('zmienia kolejność', () => {
    expect(moveItem([1, 2, 3, 4], 0, 2)).toEqual([2, 3, 1, 4]);
    expect(moveItem([1, 2, 3, 4], 3, 0)).toEqual([4, 1, 2, 3]);
    expect(moveItem([1, 2, 3], 5, 0)).toEqual([1, 2, 3]);
  });

  it('odległość BPM uwzględnia połowę/podwojenie tempa', () => {
    expect(bpmDistance(124, 62)).toBeCloseTo(0);
    expect(bpmDistance(87, 174)).toBeCloseTo(0);
    expect(bpmDistance(120, 126)).toBeCloseTo(0.05);
  });

  it('sugeruje utwory zgodne tonacją i tempem ±6%', () => {
    const s = suggestNext(a, lib);
    const ids = s.map((x) => x.track.id);
    expect(ids).toContain('b'); // 9A, +1.6%
    expect(ids).toContain('d'); // 8B, połowa tempa
    expect(ids).not.toContain('c'); // 140 BPM – za szybko
    expect(ids).not.toContain('e'); // 3B – niezgodna tonacja
    expect(ids).not.toContain('a'); // sam siebie
    expect(suggestNext(a, lib, new Set(['b'])).map((x) => x.track.id)).not.toContain('b');
    expect(suggestNext({ id: 'x', bpm: undefined, camelot: '8A' }, lib)).toEqual([]);
  });

  it('eksportuje TXT, CSV i M3U', () => {
    const txt = exportTxt(set, map);
    expect(txt).toContain('01. [0:00] Zed - Alpha (124.0 BPM, 8A)');
    expect(txt).toContain('→ bass swap na 32');
    expect(txt).toContain('03. [11:00] X, Y - Remote');
    const csv = exportCsv(set, map).split('\r\n');
    expect(csv[0]).toBe('#,Start,Artist,Title,BPM,Key,Duration,Note');
    expect(csv[3]).toContain('"X, Y"');
    const m3u = exportM3u(set, map);
    expect(m3u.startsWith('#EXTM3U')).toBe(true);
    expect(m3u).toContain('#EXTINF:360,Zed - Alpha');
    expect(m3u).toContain(a.fileName);
  });

  it('eksport i import JSON zachowuje set', () => {
    const parsed = parseSetJson(exportJson(set, map));
    expect(parsed.set).toEqual(set);
    expect(parsed.tracks.map((t) => t.id)).toEqual(['a', 'b']);
    expect(() => parseSetJson('{"foo":1}')).toThrow();
    expect(() => parseSetJson('not json')).toThrow();
  });
});

describe('zapytania biblioteki', () => {
  it('wyszukuje bez względu na wielkość liter i polskie znaki', () => {
    const t = mkTrack({ title: 'Żółta łódź', artist: 'Kapela' });
    expect(queryTracks([t, a], { text: 'zolta lodz' })).toEqual([t]);
    expect(queryTracks([t, a], { text: '8a' })).toEqual([a]);
  });
  it('sortuje po BPM, tonacji, tytule i ocenie', () => {
    expect(queryTracks(lib, { sort: 'bpm' }).map((t) => t.id)).toEqual(['d', 'a', 'e', 'b', 'c']);
    expect(queryTracks(lib, { sort: 'title' }).map((t) => t.id)).toEqual(['a', 'b', 'd', 'e', 'c']);
    expect(queryTracks(lib, { sort: 'rating', desc: true })[0].id).toBe('b');
    expect(queryTracks(lib, { sort: 'key' }).map((t) => t.camelot)).toEqual(['3B', '8A', '8A', '8B', '9A']);
    expect(camelotSortKey(undefined)).toBe(999);
  });
  it('filtruje po tagu i parsuje tagi', () => {
    const t = mkTrack({ tags: ['warmup', 'vocal'] });
    expect(queryTracks([t, a], { tag: 'warmup' })).toEqual([t]);
    expect(parseTags(' peak, vocal ,peak,, ')).toEqual(['peak', 'vocal']);
  });
});
