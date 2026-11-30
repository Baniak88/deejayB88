import { describe, it, expect } from 'vitest';
import { parseM3u, matchEntry, entryInfo, baseName } from '../src/library/m3u';
import { exportM3u } from '../src/library/sets';
import type { DjSet } from '../src/library/db';
import { mkTrack } from './helpers/tracks';

// Format zapisywany przez MusicFlow (M3u.write)
const musicflow = `\ufeff#EXTM3U
#PLAYLIST:Na imprezę
#EXTINF:320,Daft Punk - One More Time
https://music.youtube.com/watch?v=FGBhQbmPwH8
#EXTINF:269,Bicep - Glue
content://media/external/audio/media/42
#EXTINF:-1,Nieznany - Utwór
https://music.youtube.com/watch?v=xyz
#EXTINF:200,Bez wykonawcy
/storage/emulated/0/Music/03 - Bicep - Apricots.mp3
`;

describe('import M3U (MusicFlow)', () => {
  it('parsuje nazwę, kolejność, czasy i „Wykonawca - Tytuł”', () => {
    const p = parseM3u(musicflow);
    expect(p.name).toBe('Na imprezę');
    expect(p.entries).toHaveLength(4);
    expect(p.entries[0]).toEqual({ location: 'https://music.youtube.com/watch?v=FGBhQbmPwH8', title: 'One More Time', artist: 'Daft Punk', duration: 320 });
    expect(p.entries[2].duration).toBeUndefined();
    expect(p.entries[3]).toMatchObject({ title: 'Bez wykonawcy', artist: undefined });
  });

  it('obsługuje zwykłą listę ścieżek bez #EXTINF (CRLF)', () => {
    const p = parseM3u('C:\\Music\\Artist - Song.mp3\r\n# komentarz\r\nother.flac\r\n');
    expect(p.entries.map((e) => e.location)).toEqual(['C:\\Music\\Artist - Song.mp3', 'other.flac']);
    expect(entryInfo(p.entries[0])).toEqual({ artist: 'Artist', title: 'Song' });
    expect(baseName('file:///home/u/My%20Song.mp3')).toBe('My Song.mp3');
  });

  it('dopasowuje do plików lokalnych po nazwie pliku i fuzzy po tytule', () => {
    const lib = [
      mkTrack({ id: 'omt', title: 'One More Time', artist: 'Daft Punk', duration: 320 }),
      mkTrack({ id: 'apr', title: 'Apricots', artist: 'Bicep', fileName: '03 - Bicep - Apricots.mp3' }),
    ];
    const p = parseM3u(musicflow);
    expect(matchEntry(p.entries[0], lib)?.id).toBe('omt');
    expect(matchEntry(p.entries[1], lib)).toBeNull();
    expect(matchEntry(p.entries[3], lib)?.id).toBe('apr');
  });

  it('eksport M3U z deejayB88 da się wczytać z powrotem', () => {
    const t = mkTrack({ id: 'a', title: 'Alpha', artist: 'Zed', duration: 300 });
    const set: DjSet = { id: 's', name: 'Set', createdAt: 0, updatedAt: 0, items: [{ uid: '1', trackId: 'a', title: 'Alpha', artist: 'Zed', note: '' }] };
    const p = parseM3u(exportM3u(set, new Map([['a', t]])));
    expect(p.name).toBe('Set');
    expect(p.entries[0]).toMatchObject({ title: 'Alpha', artist: 'Zed', duration: 300, location: t.fileName });
  });
});
