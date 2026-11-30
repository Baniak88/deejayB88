import type { Track } from '../types';
import { normalise } from '../util/text';
import { parseCamelot } from '../analysis/camelot';

export type SortKey = 'title' | 'artist' | 'bpm' | 'key' | 'rating' | 'addedAt' | 'duration';

export interface LibraryQuery {
  text?: string;
  tag?: string;
  sort?: SortKey;
  desc?: boolean;
}

/** Klucz sortowania tonacji: kolejność koła Camelot (1A, 1B, 2A, …). */
export function camelotSortKey(code?: string): number {
  const p = code ? parseCamelot(code) : null;
  return p ? p.num * 2 + (p.letter === 'B' ? 1 : 0) : 999;
}

export function matchesText(t: Track, text: string): boolean {
  const words = normalise(text).split(' ').filter(Boolean);
  if (!words.length) return true;
  const hay = normalise([t.title, t.artist, t.album ?? '', t.tags.join(' '), t.camelot ?? '', t.key ?? '', t.bpm ? String(Math.round(t.bpm)) : ''].join(' '));
  return words.every((w) => hay.includes(w));
}

export function queryTracks(tracks: Track[], q: LibraryQuery): Track[] {
  let out = tracks;
  if (q.text) out = out.filter((t) => matchesText(t, q.text!));
  if (q.tag) out = out.filter((t) => t.tags.includes(q.tag!));
  const key = q.sort ?? 'addedAt';
  const dir = q.desc ? -1 : 1;
  const coll = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
  const cmp = (a: Track, b: Track): number => {
    switch (key) {
      case 'title':
        return coll.compare(a.title, b.title);
      case 'artist':
        return coll.compare(a.artist, b.artist) || coll.compare(a.title, b.title);
      case 'bpm':
        return (a.bpm ?? Infinity) - (b.bpm ?? Infinity);
      case 'key':
        return camelotSortKey(a.camelot) - camelotSortKey(b.camelot) || (a.bpm ?? 0) - (b.bpm ?? 0);
      case 'rating':
        return a.rating - b.rating;
      case 'duration':
        return a.duration - b.duration;
      case 'addedAt':
      default:
        return a.addedAt - b.addedAt;
    }
  };
  return [...out].sort((a, b) => cmp(a, b) * dir);
}

export function allTags(tracks: Track[]): string[] {
  const s = new Set<string>();
  tracks.forEach((t) => t.tags.forEach((x) => s.add(x)));
  return [...s].sort((a, b) => a.localeCompare(b));
}

export function parseTags(input: string): string[] {
  return [...new Set(input.split(',').map((s) => s.trim()).filter(Boolean))];
}
