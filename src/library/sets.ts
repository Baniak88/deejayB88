import type { Track } from '../types';
import type { DjSet, SetItem } from './db';
import { camelotScore } from '../analysis/camelot';

/** Logika setów: czas, kolejność, sugestie i formaty eksportu. Czyste funkcje (testowalne). */

export function itemDuration(item: SetItem, tracks: Map<string, Track>): number {
  const t = item.trackId ? tracks.get(item.trackId) : undefined;
  return t?.duration || item.spotify?.duration || item.duration || 0;
}

export function totalDuration(set: DjSet, tracks: Map<string, Track>): number {
  return set.items.reduce((s, it) => s + itemDuration(it, tracks), 0);
}

export function moveItem<T>(arr: T[], from: number, to: number): T[] {
  const out = [...arr];
  if (from < 0 || from >= out.length) return out;
  const [x] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(out.length, to)), 0, x);
  return out;
}

/** Odległość tempa z uwzględnieniem połowy/podwojenia (np. 87 ↔ 174). Zwraca różnicę względną. */
export function bpmDistance(a: number, b: number): number {
  let best = Infinity;
  for (const f of [1, 2, 0.5]) best = Math.min(best, Math.abs(b * f - a) / a);
  return best;
}

export interface Suggestion {
  track: Track;
  score: number;
  keyScore: number;
  bpmDiff: number;
}

/**
 * Sugestie następnego utworu: zgodna tonacja (Camelot) i BPM w granicach ±tolerancji (domyślnie 6%).
 */
export function suggestNext(current: Pick<Track, 'bpm' | 'camelot' | 'id'>, library: Track[], exclude: Set<string> = new Set(), tolerance = 0.06, limit = 12): Suggestion[] {
  if (!current.bpm || !current.camelot) return [];
  const out: Suggestion[] = [];
  for (const t of library) {
    if (t.id === current.id || exclude.has(t.id) || !t.bpm || !t.camelot) continue;
    const keyScore = camelotScore(current.camelot, t.camelot);
    if (keyScore <= 0) continue;
    const bpmDiff = bpmDistance(current.bpm, t.bpm);
    if (bpmDiff > tolerance) continue;
    const score = keyScore * 0.6 + (1 - bpmDiff / tolerance) * 0.3 + (t.rating / 5) * 0.1;
    out.push({ track: t, score, keyScore, bpmDiff });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

function fmtTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

interface Row {
  n: number;
  artist: string;
  title: string;
  bpm?: number;
  camelot?: string;
  duration: number;
  start: number;
  note: string;
  file?: string;
  url?: string;
}

function rows(set: DjSet, tracks: Map<string, Track>): Row[] {
  let start = 0;
  return set.items.map((it, i) => {
    const t = it.trackId ? tracks.get(it.trackId) : undefined;
    const d = itemDuration(it, tracks);
    const r: Row = {
      n: i + 1,
      artist: t?.artist ?? it.artist,
      title: t?.title ?? it.title,
      bpm: t?.bpm,
      camelot: t?.camelot,
      duration: d,
      start,
      note: it.note,
      file: t?.fileName,
      url: it.url,
    };
    start += d;
    return r;
  });
}

export function exportTxt(set: DjSet, tracks: Map<string, Track>): string {
  const lines = [`${set.name}`, ''];
  for (const r of rows(set, tracks)) {
    const meta = [r.bpm ? `${r.bpm.toFixed(1)} BPM` : '', r.camelot ?? ''].filter(Boolean).join(', ');
    lines.push(`${String(r.n).padStart(2, '0')}. [${fmtTime(r.start)}] ${r.artist ? `${r.artist} - ` : ''}${r.title}${meta ? ` (${meta})` : ''}`);
    if (r.note) lines.push(`    → ${r.note}`);
  }
  lines.push('', `Total: ${fmtTime(totalDuration(set, tracks))}`);
  return lines.join('\n');
}

function csvCell(v: string | number | undefined): string {
  const s = v === undefined ? '' : String(v);
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function exportCsv(set: DjSet, tracks: Map<string, Track>): string {
  const header = ['#', 'Start', 'Artist', 'Title', 'BPM', 'Key', 'Duration', 'Note'];
  const body = rows(set, tracks).map((r) =>
    [r.n, fmtTime(r.start), r.artist, r.title, r.bpm?.toFixed(2), r.camelot, fmtTime(r.duration), r.note].map(csvCell).join(','),
  );
  return [header.join(','), ...body].join('\r\n');
}

export function exportM3u(set: DjSet, tracks: Map<string, Track>): string {
  const out = ['#EXTM3U', `#PLAYLIST:${set.name}`];
  for (const r of rows(set, tracks)) {
    out.push(`#EXTINF:${Math.round(r.duration) || -1},${r.artist ? `${r.artist} - ` : ''}${r.title}`);
    out.push(r.file ?? r.url ?? `${r.artist ? `${r.artist} - ` : ''}${r.title}`);
  }
  return out.join('\n') + '\n';
}

export interface SetFile {
  format: 'deejayB88-set';
  version: 1;
  set: DjSet;
  /** Dane utworów potrzebne do odtworzenia setu na innym urządzeniu. */
  tracks: Pick<Track, 'id' | 'title' | 'artist' | 'bpm' | 'camelot' | 'duration' | 'fileName'>[];
}

export function exportJson(set: DjSet, tracks: Map<string, Track>): string {
  const used = set.items
    .map((i) => (i.trackId ? tracks.get(i.trackId) : undefined))
    .filter((t): t is Track => !!t)
    .map(({ id, title, artist, bpm, camelot, duration, fileName }) => ({ id, title, artist, bpm, camelot, duration, fileName }));
  const file: SetFile = { format: 'deejayB88-set', version: 1, set, tracks: used };
  return JSON.stringify(file, null, 2);
}

/** Waliduje i parsuje plik setu. Rzuca błąd przy nieprawidłowym formacie. */
export function parseSetJson(text: string): SetFile {
  const data = JSON.parse(text) as Partial<SetFile>;
  if (data.format !== 'deejayB88-set' || !data.set || !Array.isArray(data.set.items) || typeof data.set.name !== 'string') {
    throw new Error('invalid set file');
  }
  for (const it of data.set.items) {
    if (typeof it.title !== 'string' || typeof it.uid !== 'string') throw new Error('invalid set item');
    it.note = typeof it.note === 'string' ? it.note : '';
    it.artist = typeof it.artist === 'string' ? it.artist : '';
  }
  return { format: 'deejayB88-set', version: 1, set: data.set, tracks: Array.isArray(data.tracks) ? data.tracks : [] };
}

export function safeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'set';
}
