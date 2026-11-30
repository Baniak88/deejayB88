import Dexie, { type Table } from 'dexie';
import type { AnalysisResult, Track } from '../types';

export interface AnalysisRecord {
  id: string; // = Track.id
  version: number;
  result: AnalysisResult;
}

export interface FileRecord {
  id: string; // = Track.id
  blob?: Blob;
  handle?: FileSystemFileHandle;
}

export interface SetItem {
  /** Unikalny identyfikator pozycji (pozwala dodać ten sam utwór dwa razy). */
  uid: string;
  trackId?: string;
  /** Dane utworu ze Spotify (gdy brak lub zanim dopasowano plik lokalny). */
  spotify?: { id: string; uri: string; title: string; artist: string; duration: number };
  /** Link do utworu online (np. YouTube Music z playlisty MusicFlow). */
  url?: string;
  /** Czas z playlisty (s), gdy brak pliku lokalnego. */
  duration?: number;
  title: string;
  artist: string;
  note: string;
}

export interface DjSet {
  id: string;
  name: string;
  items: SetItem[];
  createdAt: number;
  updatedAt: number;
  source?: 'local' | 'spotify';
}

export interface Session {
  id: string;
  startedAt: number;
  endedAt?: number;
}

export interface HistoryEntry {
  id?: number;
  sessionId: string;
  trackId: string;
  title: string;
  artist: string;
  bpm?: number;
  camelot?: string;
  deck: number;
  playedAt: number;
}

/** Baza IndexedDB aplikacji. */
export class DjDb extends Dexie {
  tracks!: Table<Track, string>;
  analysis!: Table<AnalysisRecord, string>;
  files!: Table<FileRecord, string>;
  sets!: Table<DjSet, string>;
  sessions!: Table<Session, string>;
  history!: Table<HistoryEntry, number>;

  constructor(name = 'deejayB88') {
    super(name);
    this.version(1).stores({
      tracks: 'id, title, artist, bpm, camelot, rating, addedAt, *tags, spotifyId',
      analysis: 'id',
      files: 'id',
      sets: 'id, name, updatedAt',
      sessions: 'id, startedAt',
      history: '++id, sessionId, playedAt, trackId',
    });
  }
}

export const db = new DjDb();

export function uid(prefix = ''): string {
  const r = crypto.getRandomValues(new Uint32Array(2));
  return `${prefix}${Date.now().toString(36)}${r[0].toString(36)}${r[1].toString(36)}`;
}
