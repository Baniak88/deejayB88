import { db, uid, type DjSet, type SetItem, type HistoryEntry, type Session } from './db';
import type { AnalysisResult, Track } from '../types';
import { Emitter } from '../util/emitter';
import { isAudioFile, parseFileName, probeDuration, readTags } from './metadata';
import { storeFile, storeHandle, getFile, deleteFile } from './storage';
import { toCamelot } from '../analysis/camelot';
import { matchLoose } from '../spotify/match';
import { analysisService, decodeForAnalysis } from '../analysis/service';

export interface LibraryEvents extends Record<string, unknown> {
  tracks: void;
  sets: void;
  history: void;
  progress: { done: number; total: number } | null;
  relinked: number;
}

/** Biblioteka utworów, sety i historia – warstwa nad IndexedDB. */
export class Library extends Emitter<LibraryEvents> {
  private cache: Track[] = [];
  private byId = new Map<string, Track>();
  private sessionId: string | null = null;

  async init(): Promise<void> {
    this.cache = await db.tracks.toArray();
    this.byId = new Map(this.cache.map((t) => [t.id, t]));
    this.emit('tracks', undefined);
  }

  get tracks(): Track[] {
    return this.cache;
  }

  get map(): Map<string, Track> {
    return this.byId;
  }

  get(id: string): Track | undefined {
    return this.byId.get(id);
  }

  private async put(t: Track): Promise<void> {
    await db.tracks.put(t);
    if (!this.byId.has(t.id)) this.cache.push(t);
    else this.cache[this.cache.findIndex((x) => x.id === t.id)] = t;
    this.byId.set(t.id, t);
  }

  async update(id: string, patch: Partial<Track>): Promise<void> {
    const t = this.byId.get(id);
    if (!t) return;
    Object.assign(t, patch);
    await db.tracks.put(t);
    this.emit('tracks', undefined);
  }

  /** Import plików wybranych przez <input type=file> lub z uchwytów File System Access. */
  async importFiles(items: (File | FileSystemFileHandle)[]): Promise<Track[]> {
    const added: Track[] = [];
    const existing = new Set(this.cache.map((t) => `${t.fileName}|${t.fileSize}`));
    let done = 0;
    this.emit('progress', { done, total: items.length });
    for (const it of items) {
      try {
        const file = it instanceof File ? it : await it.getFile();
        if (!isAudioFile(file.name, file.type)) continue;
        if (existing.has(`${file.name}|${file.size}`)) continue;
        const id = uid('t');
        const [tags, duration] = await Promise.all([readTags(file), probeDuration(file)]);
        const fromName = parseFileName(file.name);
        const storage = it instanceof File ? await storeFile(id, file) : await storeHandle(id, it);
        const track: Track = {
          id,
          title: tags.title || fromName.title,
          artist: tags.artist || fromName.artist,
          album: tags.album,
          duration,
          bpm: tags.bpm,
          key: tags.key,
          camelot: toCamelot(tags.key),
          rating: 0,
          tags: [],
          hotCues: [null, null, null, null],
          fileName: file.name,
          fileSize: file.size,
          fileType: file.type,
          storage,
          addedAt: Date.now(),
          playCount: 0,
        };
        await this.put(track);
        existing.add(`${file.name}|${file.size}`);
        added.push(track);
      } catch (e) {
        console.warn('import failed', e);
      } finally {
        done++;
        this.emit('progress', { done, total: items.length });
      }
    }
    this.emit('progress', null);
    this.emit('tracks', undefined);
    if (added.length) {
      const n = await this.relinkSets();
      if (n) this.emit('relinked', n);
    }
    return added;
  }

  /** Podpina pliki lokalne do pozycji setów, które ich nie mają (np. po imporcie playlisty z MusicFlow). */
  async relinkSets(): Promise<number> {
    let linked = 0;
    for (const s of await db.sets.toArray()) {
      let changed = false;
      for (const it of s.items) {
        if (it.trackId && this.byId.has(it.trackId)) continue;
        const m = matchLoose(it.spotify?.title ?? it.title, it.spotify?.artist ?? it.artist, it.duration ?? it.spotify?.duration, this.cache);
        if (m) {
          it.trackId = m.track.id;
          changed = true;
          linked++;
        }
      }
      if (changed) await db.sets.put(s);
    }
    if (linked) this.emit('sets', undefined);
    return linked;
  }

  /** Podmienia plik audio (np. gdy plik z sesji przepadł). */
  async relink(id: string, file: File): Promise<void> {
    const t = this.byId.get(id);
    if (!t) return;
    t.storage = await storeFile(id, file);
    t.fileName = file.name;
    t.fileSize = file.size;
    await db.tracks.put(t);
    this.emit('tracks', undefined);
  }

  async remove(id: string): Promise<void> {
    const t = this.byId.get(id);
    if (!t) return;
    await deleteFile(t);
    await db.tracks.delete(id);
    await analysisService.invalidate(id);
    this.cache = this.cache.filter((x) => x.id !== id);
    this.byId.delete(id);
    this.emit('tracks', undefined);
  }

  getFile(t: Track): Promise<Blob> {
    return getFile(t);
  }

  /** Zapisuje wynik analizy w metadanych utworu. */
  async applyAnalysis(id: string, r: AnalysisResult): Promise<void> {
    await this.update(id, {
      bpm: r.bpm || undefined,
      firstBeat: r.firstBeat,
      key: r.key,
      camelot: r.camelot,
      duration: r.duration || this.byId.get(id)?.duration || 0,
      analysedAt: Date.now(),
    });
  }

  private analysing = false;
  /** Analizuje w tle wszystkie (lub wskazane) nieprzeanalizowane utwory. */
  async analyseMany(ids?: string[], force = false): Promise<void> {
    if (this.analysing) return;
    this.analysing = true;
    const todo = (ids ? ids.map((i) => this.byId.get(i)).filter((t): t is Track => !!t) : this.cache).filter((t) => force || !t.analysedAt);
    let done = 0;
    try {
      for (const t of todo) {
        this.emit('progress', { done, total: todo.length });
        try {
          if (force) await analysisService.invalidate(t.id);
          let r = await analysisService.getCached(t.id);
          if (!r) {
            const blob = await this.getFile(t);
            const { mono, sampleRate } = await decodeForAnalysis(await blob.arrayBuffer());
            r = await analysisService.analyse(t.id, mono, sampleRate);
          }
          await this.applyAnalysis(t.id, r);
        } catch (e) {
          console.warn('analysis failed', t.fileName, e);
        }
        done++;
      }
    } finally {
      this.analysing = false;
      this.emit('progress', null);
    }
  }

  // ---------- Sety ----------
  async listSets(): Promise<DjSet[]> {
    return (await db.sets.toArray()).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  getSet(id: string): Promise<DjSet | undefined> {
    return db.sets.get(id);
  }

  async createSet(name: string, items: SetItem[] = [], source: DjSet['source'] = 'local'): Promise<DjSet> {
    const s: DjSet = { id: uid('s'), name, items, createdAt: Date.now(), updatedAt: Date.now(), source };
    await db.sets.put(s);
    this.emit('sets', undefined);
    return s;
  }

  async saveSet(s: DjSet): Promise<void> {
    s.updatedAt = Date.now();
    await db.sets.put(s);
    this.emit('sets', undefined);
  }

  async deleteSet(id: string): Promise<void> {
    await db.sets.delete(id);
    this.emit('sets', undefined);
  }

  itemFromTrack(t: Track): SetItem {
    return { uid: uid('i'), trackId: t.id, title: t.title, artist: t.artist, note: '' };
  }

  async addToSet(setId: string, trackIds: string[]): Promise<DjSet | undefined> {
    const s = await db.sets.get(setId);
    if (!s) return;
    for (const id of trackIds) {
      const t = this.byId.get(id);
      if (t) s.items.push(this.itemFromTrack(t));
    }
    await this.saveSet(s);
    return s;
  }

  // ---------- Historia ----------
  private async ensureSession(): Promise<string> {
    if (this.sessionId) return this.sessionId;
    const s: Session = { id: uid('h'), startedAt: Date.now() };
    await db.sessions.put(s);
    this.sessionId = s.id;
    return s.id;
  }

  async logPlay(trackId: string, deck: number, fallback: { title: string; artist: string; bpm?: number; camelot?: string }): Promise<void> {
    const sessionId = await this.ensureSession();
    const t = this.byId.get(trackId);
    const entry: HistoryEntry = {
      sessionId,
      trackId,
      title: t?.title ?? fallback.title,
      artist: t?.artist ?? fallback.artist,
      bpm: t?.bpm ?? fallback.bpm,
      camelot: t?.camelot ?? fallback.camelot,
      deck,
      playedAt: Date.now(),
    };
    await db.history.add(entry);
    await db.sessions.update(sessionId, { endedAt: entry.playedAt });
    if (t) await this.update(trackId, { playCount: t.playCount + 1, lastPlayedAt: entry.playedAt });
    this.emit('history', undefined);
  }

  async listHistory(): Promise<{ session: Session; entries: HistoryEntry[] }[]> {
    const sessions = (await db.sessions.toArray()).sort((a, b) => b.startedAt - a.startedAt);
    const all = await db.history.toArray();
    const by = new Map<string, HistoryEntry[]>();
    for (const e of all) {
      const arr = by.get(e.sessionId) ?? [];
      arr.push(e);
      by.set(e.sessionId, arr);
    }
    return sessions
      .map((session) => ({ session, entries: (by.get(session.id) ?? []).sort((a, b) => a.playedAt - b.playedAt) }))
      .filter((x) => x.entries.length > 0);
  }

  async clearHistory(): Promise<void> {
    await db.history.clear();
    await db.sessions.clear();
    this.sessionId = null;
    this.emit('history', undefined);
  }

  async resetAll(): Promise<void> {
    for (const t of this.cache) await deleteFile(t).catch(() => undefined);
    await Promise.all([db.tracks.clear(), db.analysis.clear(), db.files.clear(), db.sets.clear(), db.history.clear(), db.sessions.clear()]);
    this.cache = [];
    this.byId.clear();
    this.sessionId = null;
    this.emit('tracks', undefined);
    this.emit('sets', undefined);
    this.emit('history', undefined);
  }
}

export const library = new Library();
