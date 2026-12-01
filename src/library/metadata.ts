/** Odczyt podstawowych tagów: ID3v2 (MP3), Vorbis comments (FLAC/OGG), iTunes (M4A). */
export interface TagInfo {
  title?: string;
  artist?: string;
  album?: string;
  bpm?: number;
  key?: string;
}

const AUDIO_EXT = /\.(mp3|m4a|aac|mp4|wav|wave|flac|ogg|oga|opus|webm|aif|aiff)$/i;
export function isAudioFile(name: string, type = ''): boolean {
  if (/\.(m3u8?|pls|cue|json|txt)$/i.test(name)) return false; // playlisty mają typ audio/x-mpegurl
  return type.startsWith('audio/') || AUDIO_EXT.test(name);
}

/** „Wykonawca - Tytuł.mp3” → { artist, title }; usuwa numer ścieżki z początku. */
export function parseFileName(name: string): { title: string; artist: string } {
  let base = name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
  base = base.replace(/^\d{1,3}\s*[-.)]\s*/, '');
  const m = /^(.+?)\s+[-–—]\s+(.+)$/.exec(base);
  if (m) return { artist: m[1].trim(), title: m[2].trim() };
  return { artist: '', title: base };
}

function decodeText(bytes: Uint8Array, enc: number): string {
  let label = 'latin1';
  if (enc === 1) label = 'utf-16';
  else if (enc === 2) label = 'utf-16be';
  else if (enc === 3) label = 'utf-8';
  try {
    return new TextDecoder(label).decode(bytes).replace(/\0+$/g, '').split('\0')[0].trim();
  } catch {
    return '';
  }
}

function synchsafe(b: Uint8Array, o: number): number {
  return ((b[o] & 0x7f) << 21) | ((b[o + 1] & 0x7f) << 14) | ((b[o + 2] & 0x7f) << 7) | (b[o + 3] & 0x7f);
}

export function parseId3(buf: Uint8Array): TagInfo | null {
  if (buf.length < 10 || buf[0] !== 0x49 || buf[1] !== 0x44 || buf[2] !== 0x33) return null;
  const ver = buf[3];
  const size = synchsafe(buf, 6);
  const end = Math.min(buf.length, 10 + size);
  let o = 10;
  if (buf[5] & 0x40) o += ver === 4 ? synchsafe(buf, 10) : (buf[10] << 24) | (buf[11] << 16) | (buf[12] << 8) | buf[13];
  const tags: TagInfo = {};
  while (o + 10 <= end) {
    const idLen = ver === 2 ? 3 : 4;
    const id = String.fromCharCode(...buf.subarray(o, o + idLen));
    if (!/^[A-Z0-9]+$/.test(id)) break;
    let fsize: number;
    let hdr: number;
    if (ver === 2) {
      fsize = (buf[o + 3] << 16) | (buf[o + 4] << 8) | buf[o + 5];
      hdr = 6;
    } else {
      fsize = ver === 4 ? synchsafe(buf, o + 4) : (buf[o + 4] << 24) | (buf[o + 5] << 16) | (buf[o + 6] << 8) | buf[o + 7];
      hdr = 10;
    }
    if (fsize <= 0 || o + hdr + fsize > end) break;
    const data = buf.subarray(o + hdr, o + hdr + fsize);
    if (id[0] === 'T') {
      const text = decodeText(data.subarray(1), data[0]);
      switch (id) {
        case 'TIT2':
        case 'TT2':
          tags.title = text;
          break;
        case 'TPE1':
        case 'TP1':
          tags.artist = text;
          break;
        case 'TALB':
        case 'TAL':
          tags.album = text;
          break;
        case 'TBPM':
        case 'TBP': {
          const b = parseFloat(text);
          if (b > 0) tags.bpm = b;
          break;
        }
        case 'TKEY':
        case 'TKE':
          tags.key = text;
          break;
      }
    }
    o += hdr + fsize;
  }
  return tags;
}

function vorbisComments(buf: Uint8Array, o: number, end: number, tags: TagInfo): void {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const td = new TextDecoder('utf-8');
  const vlen = dv.getUint32(o, true);
  o += 4 + vlen;
  const count = dv.getUint32(o, true);
  o += 4;
  for (let i = 0; i < count && o + 4 <= end; i++) {
    const len = dv.getUint32(o, true);
    o += 4;
    const s = td.decode(buf.subarray(o, o + len));
    o += len;
    const eq = s.indexOf('=');
    if (eq < 0) continue;
    const k = s.slice(0, eq).toUpperCase();
    const v = s.slice(eq + 1).trim();
    if (k === 'TITLE') tags.title = v;
    else if (k === 'ARTIST') tags.artist = v;
    else if (k === 'ALBUM') tags.album = v;
    else if (k === 'BPM' || k === 'TEMPO') tags.bpm = parseFloat(v) || undefined;
    else if (k === 'INITIALKEY' || k === 'KEY') tags.key = v;
  }
}

export function parseFlac(buf: Uint8Array): TagInfo | null {
  if (String.fromCharCode(...buf.subarray(0, 4)) !== 'fLaC') return null;
  const tags: TagInfo = {};
  let o = 4;
  while (o + 4 <= buf.length) {
    const hdr = buf[o];
    const type = hdr & 0x7f;
    const len = (buf[o + 1] << 16) | (buf[o + 2] << 8) | buf[o + 3];
    o += 4;
    if (type === 4 && o + len <= buf.length) vorbisComments(buf, o, o + len, tags);
    o += len;
    if (hdr & 0x80) break;
  }
  return tags;
}

export function parseMp4(buf: Uint8Array): TagInfo | null {
  if (buf.length < 12 || String.fromCharCode(...buf.subarray(4, 8)) !== 'ftyp') return null;
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const tags: TagInfo = {};
  const td = new TextDecoder('utf-8');
  const walk = (start: number, end: number, depth: number) => {
    let o = start;
    while (o + 8 <= end && depth < 8) {
      let size = dv.getUint32(o);
      const type = String.fromCharCode(...buf.subarray(o + 4, o + 8));
      if (size < 8) size = end - o;
      const body = o + 8;
      const next = Math.min(end, o + size);
      if (type === 'moov' || type === 'udta' || type === 'ilst') walk(body, next, depth + 1);
      else if (type === 'meta') walk(body + 4, next, depth + 1);
      else if (['©nam', '©ART', '©alb', 'tmpo'].includes(type)) {
        // atom 'data': [size][data][type 4][locale 4][value]
        const d = body;
        if (d + 16 <= next && String.fromCharCode(...buf.subarray(d + 4, d + 8)) === 'data') {
          const val = buf.subarray(d + 16, Math.min(next, d + dv.getUint32(d)));
          if (type === 'tmpo') tags.bpm = val.length >= 2 ? (val[0] << 8) | val[1] : undefined;
          else {
            const s = td.decode(val).trim();
            if (type === '©nam') tags.title = s;
            else if (type === '©ART') tags.artist = s;
            else tags.album = s;
          }
        }
      }
      o = next;
    }
  };
  walk(0, buf.length, 0);
  return tags;
}

/** Czyta tagi z początku pliku (pierwsze ~1 MB, a dla M4A – całe, jeśli moov jest na końcu). */
export async function readTags(file: Blob): Promise<TagInfo> {
  try {
    const head = new Uint8Array(await file.slice(0, 1024 * 1024).arrayBuffer());
    const id3 = parseId3(head);
    if (id3) {
      // Duży tag (np. okładka) – doczytaj całość
      const size = synchsafe(head, 6) + 10;
      if (size > head.length) return parseId3(new Uint8Array(await file.slice(0, size).arrayBuffer())) ?? {};
      return id3;
    }
    const flac = parseFlac(head);
    if (flac) return flac;
    if (String.fromCharCode(...head.subarray(4, 8)) === 'ftyp') {
      const all = file.size <= 64 * 1024 * 1024 ? new Uint8Array(await file.arrayBuffer()) : head;
      return parseMp4(all) ?? {};
    }
  } catch (e) {
    console.warn('tag read failed', e);
  }
  return {};
}

/** Długość pliku z metadanych (bez dekodowania całości). */
export function probeDuration(file: Blob): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const a = new Audio();
    const done = (v: number) => {
      URL.revokeObjectURL(url);
      a.removeAttribute('src');
      resolve(isFinite(v) ? v : 0);
    };
    const timer = setTimeout(() => done(0), 8000);
    a.preload = 'metadata';
    a.onloadedmetadata = () => {
      clearTimeout(timer);
      done(a.duration);
    };
    a.onerror = () => {
      clearTimeout(timer);
      done(0);
    };
    a.src = url;
  });
}
