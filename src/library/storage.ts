import { db } from './db';
import type { Track } from '../types';

/**
 * Przechowywanie plików audio:
 * - 'handle' – uchwyt File System Access API (desktop Chrome/Edge), plik zostaje na dysku,
 * - 'opfs'   – kopia w Origin Private File System (Android Chrome, WebView),
 * - 'idb'    – kopia jako Blob w IndexedDB (gdy brak OPFS),
 * - 'session'– tylko w pamięci do końca sesji (ostateczność).
 */
const sessionFiles = new Map<string, Blob>();

type WinFS = Window & {
  showOpenFilePicker?: (o?: unknown) => Promise<FileSystemFileHandle[]>;
  showDirectoryPicker?: (o?: unknown) => Promise<FileSystemDirectoryHandle>;
  showSaveFilePicker?: (o?: unknown) => Promise<FileSystemFileHandle>;
};
const w = (typeof window !== 'undefined' ? window : {}) as WinFS;

export const canPickFiles = typeof w.showOpenFilePicker === 'function';
export const canPickDirectory = typeof w.showDirectoryPicker === 'function';

let opfsOk: boolean | null = null;
async function opfsDir(): Promise<FileSystemDirectoryHandle | null> {
  if (opfsOk === false) return null;
  try {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('audio', { create: true });
    if (opfsOk === null) {
      // createWritable bywa niedostępne (np. Safari w wątku głównym)
      const probe = await dir.getFileHandle('.probe', { create: true });
      opfsOk = typeof (probe as FileSystemFileHandle & { createWritable?: unknown }).createWritable === 'function';
    }
    return opfsOk ? dir : null;
  } catch {
    opfsOk = false;
    return null;
  }
}

/** Zapisuje plik zaimportowany przez <input type=file>. */
export async function storeFile(id: string, file: File): Promise<Track['storage']> {
  const dir = await opfsDir();
  if (dir) {
    try {
      const fh = await dir.getFileHandle(id, { create: true });
      const wr = await fh.createWritable();
      await wr.write(file);
      await wr.close();
      return 'opfs';
    } catch (e) {
      console.warn('OPFS write failed, falling back to IndexedDB', e);
    }
  }
  try {
    await db.files.put({ id, blob: file });
    return 'idb';
  } catch (e) {
    console.warn('IndexedDB blob write failed, keeping in memory', e);
    sessionFiles.set(id, file);
    return 'session';
  }
}

export async function storeHandle(id: string, handle: FileSystemFileHandle): Promise<Track['storage']> {
  await db.files.put({ id, handle });
  return 'handle';
}

export class MissingFileError extends Error {}

type PermHandle = FileSystemFileHandle & {
  queryPermission?: (o: { mode: 'read' }) => Promise<PermissionState>;
  requestPermission?: (o: { mode: 'read' }) => Promise<PermissionState>;
};

/** Zwraca plik audio utworu (rzuca MissingFileError, gdy niedostępny). */
export async function getFile(track: Track): Promise<Blob> {
  const mem = sessionFiles.get(track.id);
  if (mem) return mem;
  if (track.storage === 'opfs') {
    const dir = await opfsDir();
    if (dir) {
      try {
        return await (await dir.getFileHandle(track.id)).getFile();
      } catch {
        /* brak */
      }
    }
  }
  const rec = await db.files.get(track.id);
  if (rec?.blob) return rec.blob;
  if (rec?.handle) {
    const hnd = rec.handle as PermHandle;
    if (hnd.queryPermission && (await hnd.queryPermission({ mode: 'read' })) !== 'granted') {
      if (!hnd.requestPermission || (await hnd.requestPermission({ mode: 'read' })) !== 'granted') {
        throw new MissingFileError(track.id);
      }
    }
    return await hnd.getFile();
  }
  throw new MissingFileError(track.id);
}

export async function hasFile(track: Track): Promise<boolean> {
  if (sessionFiles.has(track.id)) return true;
  if (track.storage === 'session') return false;
  if (track.storage === 'opfs') {
    const dir = await opfsDir();
    try {
      await dir?.getFileHandle(track.id);
      return !!dir;
    } catch {
      return false;
    }
  }
  return !!(await db.files.get(track.id));
}

export async function deleteFile(track: Track): Promise<void> {
  sessionFiles.delete(track.id);
  if (track.storage === 'opfs') {
    const dir = await opfsDir();
    await dir?.removeEntry(track.id).catch(() => undefined);
  }
  await db.files.delete(track.id);
}

export async function pickFileHandles(): Promise<FileSystemFileHandle[]> {
  if (!w.showOpenFilePicker) return [];
  return w.showOpenFilePicker({
    multiple: true,
    types: [{ description: 'Audio', accept: { 'audio/*': ['.mp3', '.m4a', '.aac', '.wav', '.flac', '.ogg', '.opus'] } }],
  });
}

export async function pickDirectoryHandles(isAudio: (name: string) => boolean): Promise<FileSystemFileHandle[]> {
  if (!w.showDirectoryPicker) return [];
  const dir = await w.showDirectoryPicker({ mode: 'read' });
  const out: FileSystemFileHandle[] = [];
  const walk = async (d: FileSystemDirectoryHandle, depth: number) => {
    for await (const entry of (d as unknown as { values(): AsyncIterable<FileSystemHandle> }).values()) {
      if (entry.kind === 'file' && isAudio(entry.name)) out.push(entry as FileSystemFileHandle);
      else if (entry.kind === 'directory' && depth < 6) await walk(entry as FileSystemDirectoryHandle, depth + 1);
    }
  };
  await walk(dir, 0);
  return out;
}

/** Zapis pliku wynikowego (eksport, nagranie) – działa w przeglądarce i w aplikacji Android. */
export async function saveBlob(blob: Blob, fileName: string): Promise<void> {
  const { Capacitor } = await import('@capacitor/core');
  if (Capacitor.isNativePlatform()) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem');
    const { Share } = await import('@capacitor/share');
    const data = await blobToBase64(blob);
    const res = await Filesystem.writeFile({ path: fileName, data, directory: Directory.Cache });
    await Share.share({ title: fileName, url: res.uri, dialogTitle: fileName });
    return;
  }
  if (w.showSaveFilePicker) {
    try {
      const h = await w.showSaveFilePicker({ suggestedName: fileName });
      const wr = await (h as FileSystemFileHandle & { createWritable(): Promise<FileSystemWritableFileStream> }).createWritable();
      await wr.write(blob);
      await wr.close();
      return;
    } catch (e) {
      if ((e as DOMException).name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

export async function requestPersistence(): Promise<boolean> {
  try {
    if (await navigator.storage?.persisted?.()) return true;
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}
