import { normalise } from '../util/text';

/** Dopasowywanie utworów ze Spotify do plików lokalnych (tytuł + wykonawca, fuzzy). */

export interface MatchCandidate {
  id: string;
  title: string;
  artist: string;
  duration?: number;
}

export interface RemoteTrack {
  title: string;
  /** Lista wykonawców (Spotify) lub jeden napis. */
  artists: string[] | string;
  duration?: number;
}

const NOISE = [
  'original mix',
  'extended mix',
  'extended version',
  'extended',
  'radio edit',
  'radio mix',
  'club mix',
  'album version',
  'single version',
  'edit',
  'mixed',
  'explicit',
  'clean',
  'mono',
  'stereo',
  'remastered',
  'remaster',
  'bonus track',
];

/** Rdzeń tytułu: bez „feat.”, dopisków wersji i nawiasów z szumem (remixy zostają). */
export function titleCore(title: string): string {
  let s = title.toLowerCase();
  s = s.replace(/[([]\s*(feat|ft|featuring|with)\.?\s[^)\]]*[)\]]/g, ' ');
  s = s.replace(/\s(feat|ft|featuring)\.?\s.*$/g, ' ');
  // „- 2011 Remaster”, „(Remastered 2009)”
  s = s.replace(/\b(19|20)\d{2}\b\s*(remaster(ed)?|version)?/g, ' ');
  for (const n of NOISE) {
    const re = new RegExp(`[-–—(\\[]\\s*${n}\\s*[)\\]]?`, 'g');
    s = s.replace(re, ' ');
  }
  return normalise(s);
}

export function splitArtists(a: string[] | string): string[] {
  const list = Array.isArray(a) ? a : [a];
  const out: string[] = [];
  for (const item of list) {
    for (const part of item.split(/\s*(?:,|&|\/|;|\+|\bx\b|\band\b|\bvs\.?|\bfeat\.?|\bft\.?|\bfeaturing\b|\bwith\b)\s*/i)) {
      const n = normalise(part);
      if (n) out.push(n.replace(/^the /, ''));
    }
  }
  return out;
}

function bigrams(s: string): Map<string, number> {
  const m = new Map<string, number>();
  const t = ` ${s} `;
  for (let i = 0; i < t.length - 1; i++) {
    const g = t.slice(i, i + 2);
    m.set(g, (m.get(g) ?? 0) + 1);
  }
  return m;
}

/** Współczynnik Sørensena–Dice’a na bigramach znaków (0–1). */
export function dice(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const A = bigrams(a);
  const B = bigrams(b);
  let inter = 0;
  let total = 0;
  for (const [g, n] of A) {
    inter += Math.min(n, B.get(g) ?? 0);
    total += n;
  }
  for (const n of B.values()) total += n;
  return (2 * inter) / total;
}

/** Podobieństwo tytułów: Dice + premia, gdy jeden zawiera drugi. */
export function titleSimilarity(a: string, b: string): number {
  const x = titleCore(a);
  const y = titleCore(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  let s = dice(x, y);
  if ((x.includes(y) || y.includes(x)) && Math.min(x.length, y.length) >= 4) s = Math.max(s, 0.85);
  return s;
}

export function artistSimilarity(a: string[] | string, b: string[] | string): number {
  const A = splitArtists(a);
  const B = splitArtists(b);
  if (!A.length || !B.length) return 0;
  let best = 0;
  for (const x of A) for (const y of B) best = Math.max(best, x === y ? 1 : dice(x, y));
  return best;
}

/** Wynik dopasowania 0–1. */
export function matchScore(remote: RemoteTrack, local: MatchCandidate): number {
  const ts = titleSimilarity(remote.title, local.title);
  if (ts < 0.5) return 0;
  let score: number;
  if (local.artist) {
    const as = artistSimilarity(remote.artists, local.artist);
    score = 0.62 * ts + 0.38 * as;
    if (as < 0.4) score *= 0.75;
  } else {
    // Brak wykonawcy w pliku – może być w tytule („Artist - Title”)
    const joined = `${splitArtists(remote.artists).join(' ')} ${titleCore(remote.title)}`;
    score = Math.max(ts * 0.85, dice(joined, normalise(local.title)));
  }
  if (remote.duration && local.duration && Math.abs(remote.duration - local.duration) > 20) score *= 0.92;
  return score;
}

export const MATCH_THRESHOLD = 0.74;

export function bestMatch<T extends MatchCandidate>(remote: RemoteTrack, locals: T[], threshold = MATCH_THRESHOLD): { track: T; score: number } | null {
  let best: { track: T; score: number } | null = null;
  for (const l of locals) {
    const s = matchScore(remote, l);
    if (s >= threshold && (!best || s > best.score)) best = { track: l, score: s };
  }
  return best;
}
