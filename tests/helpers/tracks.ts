import type { Track } from '../../src/types';

let n = 0;
export function mkTrack(p: Partial<Track> = {}): Track {
  n++;
  return {
    id: p.id ?? `t${n}`,
    title: `Track ${n}`,
    artist: 'Artist',
    duration: 300,
    rating: 0,
    tags: [],
    hotCues: [null, null, null, null],
    fileName: `track${n}.mp3`,
    fileSize: 1000,
    fileType: 'audio/mpeg',
    storage: 'idb',
    addedAt: n,
    playCount: 0,
    ...p,
  };
}
