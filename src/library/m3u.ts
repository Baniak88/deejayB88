import type { Track } from '../types';
import { parseFileName } from './metadata';
import { bestMatch } from '../spotify/match';

/** Pozycja playlisty M3U / rozszerzonej M3U (format zgodny z MusicFlow). */
export interface M3uEntry {
  location: string;
  title?: string;
  artist?: string;
  duration?: number;
}

export interface M3uPlaylist {
  name?: string;
  entries: M3uEntry[];
}

const EXTINF = /^#EXTINF:\s*(-?\d+(?:\.\d+)?)(?:\s+[^,]*)?,(.*)$/;

/** Czyta M3U/M3U8 z zachowaniem kolejności; „Wykonawca - Tytuł” z #EXTINF. */
export function parseM3u(text: string): M3uPlaylist {
  let name: string | undefined;
  let pending: Omit<M3uEntry, 'location'> | null = null;
  const entries: M3uEntry[] = [];
  for (const raw of text.replace(/^\ufeff/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#PLAYLIST:')) {
      name = line.slice(10).trim() || undefined;
    } else if (line.startsWith('#EXTINF')) {
      const m = EXTINF.exec(line);
      if (m) {
        const sec = Number(m[1]);
        const display = m[2].trim();
        const sep = display.indexOf(' - ');
        pending = {
          duration: sec >= 0 ? sec : undefined,
          title: (sep > 0 ? display.slice(sep + 3) : display).trim() || undefined,
          artist: sep > 0 ? display.slice(0, sep).trim() : undefined,
        };
      }
    } else if (!line.startsWith('#')) {
      entries.push({ location: line, ...(pending ?? {}) });
      pending = null;
    }
  }
  return { name, entries };
}

export function isUrl(s: string): boolean {
  return /^https?:\/\//i.test(s);
}

/** Nazwa pliku z lokalizacji (ścieżka Windows/Unix, file:// lub URL). */
export function baseName(location: string): string {
  let s = location;
  try {
    if (/^(file|https?):\/\//i.test(s)) s = decodeURIComponent(new URL(s).pathname);
  } catch {
    /* zostaw */
  }
  return s.split(/[\\/]/).pop() ?? s;
}

/** Tytuł i wykonawca pozycji – z #EXTINF albo z nazwy pliku. */
export function entryInfo(e: M3uEntry): { title: string; artist: string } {
  if (e.title) return { title: e.title, artist: e.artist ?? '' };
  if (isUrl(e.location)) return { title: e.location, artist: '' };
  return parseFileName(baseName(e.location));
}

/** Szuka pliku lokalnego: najpierw po nazwie pliku, potem fuzzy po tytule i wykonawcy. */
export function matchEntry(e: M3uEntry, library: Track[]): Track | null {
  if (!isUrl(e.location)) {
    const file = baseName(e.location).toLowerCase();
    const byName = library.find((t) => t.fileName.toLowerCase() === file);
    if (byName) return byName;
  }
  const info = entryInfo(e);
  if (isUrl(info.title)) return null;
  return bestMatch({ title: info.title, artists: info.artist, duration: e.duration }, library)?.track ?? null;
}
