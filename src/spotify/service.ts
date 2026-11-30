import * as api from './api';
import * as auth from './auth';
import { PreviewPlayer } from './sdk';
import { bestMatch, matchScore, MATCH_THRESHOLD } from './match';
import { library } from '../library/library';
import { uid, type DjSet, type SetItem } from '../library/db';
import type { Track } from '../types';
import { Emitter } from '../util/emitter';

export interface SpotifyEvents extends Record<string, unknown> {
  auth: api.SpUser | null;
  preview: string | null;
}

export function artistsOf(t: api.SpTrack): string {
  return t.artists.map((a) => a.name).join(', ');
}

/** Integracja ze Spotify: konto, playlisty, import/eksport setów, odsłuch (bez dostępu do audio). */
export class SpotifyService extends Emitter<SpotifyEvents> {
  user: api.SpUser | null = null;
  readonly preview = new PreviewPlayer();
  previewUri: string | null = null;

  get configured(): boolean {
    return !!auth.clientId();
  }

  get loggedIn(): boolean {
    return auth.isLoggedIn();
  }

  /** Obsługa powrotu z logowania (web: parametry URL, Android: deep link). */
  async init(onError: (e: unknown) => void): Promise<void> {
    if (await auth.isNative()) {
      const { App } = await import('@capacitor/app');
      void App.addListener('appUrlOpen', async ({ url }) => {
        if (!url.startsWith(auth.NATIVE_REDIRECT)) return;
        try {
          if (await auth.handleRedirect(url)) await this.loadUser();
        } catch (e) {
          onError(e);
        }
      });
    } else if (/[?&](code|error)=/.test(location.search)) {
      try {
        await auth.handleRedirect(location.href);
      } catch (e) {
        onError(e);
      } finally {
        history.replaceState(null, '', location.pathname + location.hash);
      }
    }
    if (this.loggedIn) await this.loadUser().catch(onError);
  }

  async loadUser(): Promise<void> {
    try {
      this.user = await api.me();
    } catch (e) {
      if (e instanceof api.SpotifyError && e.status === 401) auth.logout();
      this.user = null;
      throw e;
    } finally {
      this.emit('auth', this.user);
    }
  }

  login(): Promise<void> {
    return auth.startLogin();
  }

  logout(): void {
    auth.logout();
    this.user = null;
    this.emit('auth', null);
  }

  /** Dopasowanie do biblioteki lokalnej. */
  matchLocal(t: api.SpTrack): Track | null {
    const known = library.tracks.find((x) => x.spotifyId === t.id);
    if (known) return known;
    return bestMatch({ title: t.name, artists: t.artists.map((a) => a.name), duration: t.duration_ms / 1000 }, library.tracks)?.track ?? null;
  }

  /** Tworzy set z listy utworów Spotify; zwraca set i liczbę dopasowań. */
  async importAsSet(name: string, tracks: api.SpTrack[]): Promise<{ set: DjSet; matched: number }> {
    let matched = 0;
    const items: SetItem[] = [];
    for (const t of tracks) {
      const local = this.matchLocal(t);
      if (local) {
        matched++;
        if (local.spotifyId !== t.id) await library.update(local.id, { spotifyId: t.id });
      }
      items.push({
        uid: uid('i'),
        trackId: local?.id,
        spotify: { id: t.id, uri: t.uri, title: t.name, artist: artistsOf(t), duration: t.duration_ms / 1000 },
        title: t.name,
        artist: artistsOf(t),
        note: '',
      });
    }
    const set = await library.createSet(name, items, 'spotify');
    return { set, matched };
  }

  /** Szuka odpowiednika lokalnego utworu w katalogu Spotify. */
  async findOnSpotify(tr: { title: string; artist: string; duration?: number }): Promise<api.SpTrack | null> {
    const q = tr.artist ? `track:${tr.title} artist:${tr.artist}` : tr.title;
    let results = await api.searchTrack(q, 5);
    if (!results.length && tr.artist) results = await api.searchTrack(`${tr.artist} ${tr.title}`, 5);
    let best: { t: api.SpTrack; s: number } | null = null;
    for (const r of results) {
      const s = matchScore({ title: r.name, artists: r.artists.map((a) => a.name), duration: r.duration_ms / 1000 }, { id: r.id, ...tr });
      if (s >= MATCH_THRESHOLD && (!best || s > best.s)) best = { t: r, s };
    }
    return best?.t ?? null;
  }

  /** Eksport setu jako prywatnej playlisty – tylko utwory z odpowiednikiem w Spotify. */
  async exportSet(set: DjSet): Promise<{ name: string; count: number }> {
    if (!this.user) await this.loadUser();
    const uris: string[] = [];
    for (const it of set.items) {
      if (it.spotify) {
        uris.push(it.spotify.uri);
        continue;
      }
      const tr = it.trackId ? library.get(it.trackId) : undefined;
      if (tr?.spotifyId) {
        uris.push(`spotify:track:${tr.spotifyId}`);
        continue;
      }
      const found = await this.findOnSpotify({ title: tr?.title ?? it.title, artist: tr?.artist ?? it.artist, duration: tr?.duration });
      if (found) {
        uris.push(found.uri);
        if (tr) await library.update(tr.id, { spotifyId: found.id });
      }
    }
    if (!uris.length) return { name: set.name, count: 0 };
    const pl = await api.createPlaylist(this.user!.id, set.name, 'deejayB88 set');
    await api.addToPlaylist(pl.id, uris);
    return { name: pl.name, count: uris.length };
  }

  /**
   * Odsłuch utworu: Web Playback SDK (Premium, przeglądarka desktopowa) albo aktywne urządzenie
   * Spotify Connect. Gdy to niemożliwe – otwiera utwór w aplikacji Spotify.
   */
  async previewTrack(uri: string, id: string): Promise<'sdk' | 'connect' | 'app'> {
    if (PreviewPlayer.supported) {
      try {
        const dev = await this.preview.init();
        await api.playOn(dev, uri, 30000);
        this.setPreview(uri);
        return 'sdk';
      } catch (e) {
        console.warn('SDK preview failed', e);
      }
    }
    try {
      await api.playOn(null, uri, 30000);
      this.setPreview(uri);
      return 'connect';
    } catch {
      this.openInSpotify(id);
      return 'app';
    }
  }

  async stopPreview(): Promise<void> {
    try {
      if (this.preview.deviceId) await this.preview.pause();
      else await api.pausePlayback(null);
    } catch {
      /* nic */
    }
    this.setPreview(null);
  }

  private setPreview(uri: string | null): void {
    this.previewUri = uri;
    this.emit('preview', uri);
  }

  openInSpotify(id: string): void {
    const url = api.trackUrl(id);
    void auth.isNative().then((n) => {
      if (n) location.href = url; // Android: otwiera aplikację Spotify (App Link) lub przeglądarkę
      else window.open(url, '_blank', 'noopener');
    });
  }
}

export const spotify = new SpotifyService();
