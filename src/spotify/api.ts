import { accessToken } from './auth';

/** Cienki klient Spotify Web API z obsługą odświeżania tokenu, 429 i stronicowania. */
const BASE = 'https://api.spotify.com/v1';

export class SpotifyError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface SpImage {
  url: string;
  width?: number;
}
export interface SpUser {
  id: string;
  display_name?: string;
  product?: string;
}
export interface SpPlaylist {
  id: string;
  name: string;
  images?: SpImage[];
  tracks?: { total: number };
  items?: { total: number };
  owner?: { display_name?: string };
}
export interface SpTrack {
  id: string;
  uri: string;
  name: string;
  duration_ms: number;
  artists: { name: string }[];
  album?: { name: string; images?: SpImage[] };
  external_urls?: { spotify?: string };
  is_local?: boolean;
  type?: string;
}
interface Paging<T> {
  items: T[];
  next: string | null;
  total: number;
}

async function request<T>(path: string, init: RequestInit = {}, retry = 2): Promise<T> {
  const token = await accessToken();
  if (!token) throw new SpotifyError(401, 'not logged in');
  const res = await fetch(path.startsWith('http') ? path : `${BASE}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });
  if (res.status === 429 && retry > 0) {
    const wait = Number(res.headers.get('Retry-After') ?? '1');
    await new Promise((r) => setTimeout(r, Math.min(10, wait) * 1000));
    return request<T>(path, init, retry - 1);
  }
  if (!res.ok) {
    let msg = `${res.status}`;
    try {
      const j = (await res.json()) as { error?: { message?: string } | string };
      msg = typeof j.error === 'string' ? j.error : (j.error?.message ?? msg);
    } catch {
      /* brak treści */
    }
    throw new SpotifyError(res.status, msg);
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/** Próbuje kolejnych ścieżek (zmiany nazw endpointów w API) – zwraca pierwszą udaną. */
async function firstOk<T>(paths: string[], init?: RequestInit): Promise<T> {
  let last: unknown;
  for (const p of paths) {
    try {
      return await request<T>(p, init);
    } catch (e) {
      last = e;
      if (!(e instanceof SpotifyError) || ![403, 404, 405, 410].includes(e.status)) throw e;
    }
  }
  throw last;
}

export const me = () => request<SpUser>('/me');

export async function myPlaylists(offset = 0, limit = 50): Promise<Paging<SpPlaylist>> {
  return request<Paging<SpPlaylist>>(`/me/playlists?limit=${limit}&offset=${offset}`);
}

type ItemWrap = { track?: SpTrack | null; item?: SpTrack | null };

function unwrap(items: ItemWrap[]): SpTrack[] {
  return items.map((i) => i.item ?? i.track).filter((t): t is SpTrack => !!t && !!t.id && (t.type ?? 'track') === 'track' && !t.is_local);
}

/** Wszystkie utwory playlisty (z kolejnymi stronami). */
export async function playlistTracks(id: string, onPage?: (n: number) => void): Promise<SpTrack[]> {
  const out: SpTrack[] = [];
  let page = await firstOk<Paging<ItemWrap>>([`/playlists/${id}/items?limit=50`, `/playlists/${id}/tracks?limit=50`]);
  for (;;) {
    out.push(...unwrap(page.items));
    onPage?.(out.length);
    if (!page.next) break;
    page = await request<Paging<ItemWrap>>(page.next);
  }
  return out;
}

export async function likedTracks(onPage?: (n: number) => void, max = 2000): Promise<SpTrack[]> {
  const out: SpTrack[] = [];
  let page = await request<Paging<ItemWrap>>('/me/tracks?limit=50');
  for (;;) {
    out.push(...unwrap(page.items));
    onPage?.(out.length);
    if (!page.next || out.length >= max) break;
    page = await request<Paging<ItemWrap>>(page.next);
  }
  return out;
}

export async function searchTrack(q: string, limit = 5): Promise<SpTrack[]> {
  const r = await request<{ tracks: Paging<SpTrack> }>(`/search?type=track&limit=${limit}&q=${encodeURIComponent(q)}`);
  return r.tracks.items;
}

export async function createPlaylist(userId: string, name: string, description: string): Promise<SpPlaylist> {
  const body = JSON.stringify({ name, description, public: false });
  return firstOk<SpPlaylist>(['/me/playlists', `/users/${encodeURIComponent(userId)}/playlists`], { method: 'POST', body });
}

export async function addToPlaylist(id: string, uris: string[]): Promise<void> {
  for (let i = 0; i < uris.length; i += 100) {
    const body = JSON.stringify({ uris: uris.slice(i, i + 100) });
    await firstOk<unknown>([`/playlists/${id}/items`, `/playlists/${id}/tracks`], { method: 'POST', body });
  }
}

/** Odtwarzanie na urządzeniu (Web Playback SDK lub aktywne urządzenie Spotify Connect). */
export async function playOn(deviceId: string | null, uri: string, positionMs = 0): Promise<void> {
  const q = deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : '';
  await request<void>(`/me/player/play${q}`, { method: 'PUT', body: JSON.stringify({ uris: [uri], position_ms: positionMs }) });
}

export async function pausePlayback(deviceId: string | null): Promise<void> {
  const q = deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : '';
  await request<void>(`/me/player/pause${q}`, { method: 'PUT' });
}

export function trackUrl(id: string): string {
  return `https://open.spotify.com/track/${id}`;
}
