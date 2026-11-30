import { h, clear, formatTime, toast, applyI18n } from './dom';
import { t, onLangChange } from '../i18n';
import { spotify, artistsOf } from '../spotify/service';
import * as api from '../spotify/api';
import { openSettings } from './settingsView';
import { library } from '../library/library';
import type { Track } from '../types';
import { keyBadge } from './trackBits';

export interface SpotifyHooks {
  loadTrack(deck: number, track: Track): void;
  openSet(id: string): void;
}

type Source = { kind: 'liked' } | { kind: 'playlist'; id: string; name: string };

export class SpotifyView {
  readonly el: HTMLElement;
  private body: HTMLElement;
  private source: Source | null = null;
  private tracks: api.SpTrack[] = [];
  private playlists: api.SpPlaylist[] = [];
  private plNext = 0;
  private plTotal = 0;

  constructor(private hooks: SpotifyHooks) {
    this.body = h('div', { class: 'spotify-body' });
    this.el = h('div', { class: 'spotify' }, this.body);
    spotify.on('auth', () => {
      this.playlists = [];
      this.source = null;
      void this.render();
    });
    spotify.on('preview', () => this.source && this.renderTracks());
    library.on('tracks', () => this.source && this.renderTracks());
    onLangChange(() => {
      applyI18n(this.el);
      void this.render();
    });
    void this.render();
  }

  private info(): HTMLElement {
    return h('p', { class: 'muted small sp-info' }, t('spotify.limitations'));
  }

  private err(e: unknown): void {
    toast(t('spotify.error', { msg: e instanceof Error ? e.message : String(e) }), 'error', 6000);
  }

  async render(): Promise<void> {
    clear(this.body);
    if (!spotify.configured) {
      this.body.append(
        h('div', { class: 'empty-state stack' }, h('p', null, t('spotify.notConfigured')), h('button', { class: 'btn', onclick: () => openSettings() }, `⚙ ${t('settings.title')}`)),
        this.info(),
      );
      return;
    }
    if (!spotify.loggedIn) {
      this.body.append(
        h(
          'div',
          { class: 'empty-state stack' },
          h(
            'button',
            {
              class: 'btn sp-login',
              onclick: () => spotify.login().catch((e) => this.err(e)),
            },
            t('spotify.login'),
          ),
        ),
        this.info(),
      );
      return;
    }
    const head = h(
      'div',
      { class: 'toolbar row between' },
      h('div', { class: 'muted' }, spotify.user ? t('spotify.loggedInAs', { name: spotify.user.display_name ?? spotify.user.id }) : t('common.loading')),
      h('button', { class: 'btn small', onclick: () => spotify.logout() }, t('spotify.logout')),
    );
    this.body.append(head);
    if (this.source) {
      this.renderTracks();
      return;
    }
    const list = h('div', { class: 'pl-list' });
    this.body.append(h('h3', null, t('spotify.playlists')), list, this.info());
    list.append(this.plRow(t('spotify.liked'), '♥', () => this.openSource({ kind: 'liked' })));
    if (!this.playlists.length) await this.loadPlaylists();
    for (const p of this.playlists) {
      const total = p.items?.total ?? p.tracks?.total;
      list.append(this.plRow(p.name, p.images?.[0]?.url ?? '♪', () => this.openSource({ kind: 'playlist', id: p.id, name: p.name }), total));
    }
    if (this.plNext < this.plTotal) {
      list.append(
        h(
          'button',
          {
            class: 'btn more',
            onclick: async () => {
              await this.loadPlaylists();
              void this.render();
            },
          },
          t('spotify.loadMore'),
        ),
      );
    }
  }

  private async loadPlaylists(): Promise<void> {
    try {
      const page = await api.myPlaylists(this.plNext);
      this.playlists.push(...page.items.filter(Boolean));
      this.plNext += page.items.length;
      this.plTotal = page.total;
    } catch (e) {
      this.err(e);
    }
  }

  private plRow(name: string, img: string, onclick: () => void, total?: number): HTMLElement {
    const art = img.startsWith('http') ? h('img', { class: 'pl-art', src: img, alt: '', loading: 'lazy' }) : h('div', { class: 'pl-art' }, img);
    return h('button', { class: 'pl-row', onclick }, art, h('div', { class: 'tr-main' }, h('div', { class: 'tr-title' }, name), total !== undefined ? h('div', { class: 'tr-sub' }, `${total} ${t('common.tracks')}`) : null), '›');
  }

  private async openSource(s: Source): Promise<void> {
    this.source = s;
    this.tracks = [];
    void this.render();
    try {
      const onPage = (n: number) => {
        const p = this.body.querySelector('.sp-progress');
        if (p) p.textContent = `${t('common.loading')} ${n}`;
      };
      this.tracks = s.kind === 'liked' ? await api.likedTracks(onPage) : await api.playlistTracks(s.id, onPage);
    } catch (e) {
      this.err(e);
    }
    if (this.source === s) this.renderTracks();
  }

  private renderTracks(): void {
    const s = this.source!;
    const name = s.kind === 'liked' ? t('spotify.liked') : s.name;
    clear(this.body);
    const matches = this.tracks.map((tr) => spotify.matchLocal(tr));
    const matched = matches.filter(Boolean).length;
    this.body.append(
      h(
        'div',
        { class: 'toolbar' },
        h(
          'button',
          {
            class: 'btn small',
            onclick: () => {
              this.source = null;
              void this.render();
            },
          },
          '‹',
        ),
        h('h2', { class: 'grow' }, name),
        h(
          'button',
          {
            class: 'btn primary',
            disabled: !this.tracks.length,
            onclick: async () => {
              const r = await spotify.importAsSet(name, this.tracks);
              toast(t('spotify.imported', { n: this.tracks.length, m: r.matched }), 'ok');
              this.hooks.openSet(r.set.id);
            },
          },
          t('spotify.importAsSet'),
        ),
      ),
      h('div', { class: 'muted small sp-progress' }, this.tracks.length ? `${this.tracks.length} ${t('common.tracks')} · ${t('spotify.matchedCount', { m: matched })}` : t('common.loading')),
    );
    const list = h('div', { class: 'track-list' });
    this.tracks.forEach((tr, i) => {
      const local = matches[i];
      const playing = spotify.previewUri === tr.uri;
      list.append(
        h(
          'div',
          { class: 'track-row' },
          h(
            'div',
            { class: 'tr-main' },
            h('div', { class: 'tr-title' }, tr.name),
            h(
              'div',
              { class: 'tr-sub' },
              artistsOf(tr),
              local ? h('span', { class: 'badge ok' }, `✓ ${t('spotify.matched')}`) : h('span', { class: 'badge warn' }, t('spotify.noLocal')),
            ),
          ),
          local ? h('div', { class: 'tr-bpm' }, local.bpm ? local.bpm.toFixed(1) : '') : null,
          local ? keyBadge(local.camelot) : null,
          h('div', { class: 'tr-time' }, formatTime(tr.duration_ms / 1000)),
          h(
            'button',
            {
              class: `btn small ${playing ? 'on' : ''}`,
              title: playing ? t('spotify.stopPreview') : t('spotify.preview'),
              onclick: async () => {
                if (playing) return void spotify.stopPreview();
                try {
                  const how = await spotify.previewTrack(tr.uri, tr.id);
                  if (how === 'app') toast(t('spotify.premiumRequired'));
                } catch (e) {
                  this.err(e);
                }
              },
            },
            playing ? '■' : '▶',
          ),
          h('button', { class: 'btn small', title: t('spotify.open'), onclick: () => spotify.openInSpotify(tr.id) }, '↗'),
          local ? h('button', { class: 'btn small load-a', title: t('library.loadA'), onclick: () => this.hooks.loadTrack(0, local) }, 'A') : null,
          local ? h('button', { class: 'btn small load-b', title: t('library.loadB'), onclick: () => this.hooks.loadTrack(1, local) }, 'B') : null,
        ),
      );
    });
    this.body.append(list);
  }
}
