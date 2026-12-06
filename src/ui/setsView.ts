import { h, clear, formatTime, formatDuration, toast, applyI18n } from './dom';
import { t, onLangChange, getLang } from '../i18n';
import { library } from '../library/library';
import type { DjSet, SetItem } from '../library/db';
import { uid } from '../library/db';
import { totalDuration, moveItem, suggestNext, exportTxt, exportCsv, exportM3u, exportJson, parseSetJson, safeFileName, itemDuration } from '../library/sets';
import { saveBlob } from '../library/storage';
import { chooseFrom, promptText, confirmDialog } from './modal';
import { keyBadge } from './trackBits';
import { logError } from '../util/diagnostics';
import { titleSimilarity } from '../spotify/match';
import { parseM3u, matchEntry, entryInfo, isUrl } from '../library/m3u';
import type { Track } from '../types';

export interface SetsHooks {
  loadTrack(deck: number, track: Track): void;
  /** Eksport setu jako playlisty Spotify (dostępny po zalogowaniu). */
  exportToSpotify?(set: DjSet): Promise<void>;
  spotifyAvailable?(): boolean;
  openSpotify?(item: SetItem): void;
  /** Przejście do biblioteki (dodawanie plików). */
  openLibrary?(): void;
}

const ANY_FILE = '*/*';

/** Tekst playlisty: UTF-8, a gdy plik jest w starym kodowaniu (Windows-1250/1252) – ponowne dekodowanie. */
async function readPlaylistText(f: Blob): Promise<string> {
  const buf = await f.arrayBuffer();
  const utf8 = new TextDecoder('utf-8').decode(buf);
  if (!utf8.includes('\ufffd')) return utf8;
  try {
    return new TextDecoder('windows-1250').decode(buf);
  } catch {
    return utf8;
  }
}

export class SetsView {
  readonly el: HTMLElement;
  private body: HTMLElement;
  private mode: 'sets' | 'history' = 'sets';
  private currentId: string | null = null;
  private segSets: HTMLButtonElement;
  private segHist: HTMLButtonElement;
  private importInput: HTMLInputElement;
  private m3uInput: HTMLInputElement;
  private attachInput: HTMLInputElement;
  private attachTarget: { set: DjSet; uid: string } | null = null;
  private selectedUid: string | null = null;

  constructor(private hooks: SetsHooks) {
    this.segSets = h('button', { 'aria-pressed': 'true', i18n: 'tab.sets', onclick: () => this.setMode('sets') });
    this.segHist = h('button', { 'aria-pressed': 'false', i18n: 'tab.history', onclick: () => this.setMode('history') });
    // accept="*/*": rozszerzenia (.m3u/.json) Android tłumaczy na typy MIME niekonsekwentnie
    // i wyszarza pliki, a pole BEZ accept wywraca wybierak Capacitora (NPE). Zawartość sprawdzamy po wczytaniu.
    this.importInput = h('input', { type: 'file', accept: ANY_FILE, hidden: true });
    this.importInput.addEventListener('change', () => void this.importJson());
    this.m3uInput = h('input', { type: 'file', accept: ANY_FILE, hidden: true });
    this.m3uInput.addEventListener('change', () => void this.importM3u());
    this.attachInput = h('input', { type: 'file', accept: 'audio/*,.mp3,.m4a,.aac,.wav,.flac,.ogg,.opus', hidden: true });
    this.attachInput.addEventListener('change', () => void this.attachFromInput());
    this.body = h('div', { class: 'sets-body' });
    this.el = h('div', { class: 'sets' }, h('div', { class: 'toolbar' }, h('div', { class: 'seg' }, this.segSets, this.segHist)), this.body, this.importInput, this.m3uInput, this.attachInput);
    library.on('sets', () => this.mode === 'sets' && void this.render());
    library.on('history', () => this.mode === 'history' && void this.render());
    library.on('tracks', () => void this.render());
    library.on('relinked', (n) => toast(t('sets.relinked', { n }), 'ok'));
    onLangChange(() => {
      applyI18n(this.el);
      void this.render();
    });
    void this.render();
  }

  private setMode(m: 'sets' | 'history'): void {
    this.mode = m;
    this.segSets.setAttribute('aria-pressed', String(m === 'sets'));
    this.segHist.setAttribute('aria-pressed', String(m === 'history'));
    void this.render();
  }

  open(setId: string): void {
    this.currentId = setId;
    this.setMode('sets');
  }

  private renderSeq = 0;
  private async render(): Promise<void> {
    const seq = ++this.renderSeq;
    if (this.mode === 'history') {
      const data = await library.listHistory();
      if (seq !== this.renderSeq) return;
      return this.renderHistory(data);
    }
    const sets = await library.listSets();
    if (seq !== this.renderSeq) return;
    clear(this.body);
    const head = h(
      'div',
      { class: 'toolbar' },
      h('button', { class: 'btn primary', i18n: 'sets.new', onclick: () => void this.newSet() }),
      h('button', { class: 'btn', i18n: 'sets.importJson', onclick: () => this.importInput.click() }),
      h('button', { class: 'btn', i18n: 'sets.importM3u', onclick: () => this.m3uInput.click() }),
    );
    this.body.append(head);
    if (!sets.length) {
      this.body.append(h('div', { class: 'empty-state' }, t('sets.empty')));
      return;
    }
    if (!this.currentId || !sets.some((s) => s.id === this.currentId)) this.currentId = sets[0].id;
    const sel = h(
      'select',
      {
        class: 'input set-select',
        onchange: (e: Event) => {
          this.currentId = (e.target as HTMLSelectElement).value;
          void this.render();
        },
      },
      ...sets.map((s) => h('option', { value: s.id }, `${s.name} (${s.items.length})`)),
    );
    sel.value = this.currentId;
    head.prepend(sel);
    const set = sets.find((s) => s.id === this.currentId)!;
    this.body.append(this.renderSet(set));
  }

  private async newSet(): Promise<void> {
    const name = await promptText(t('sets.new'), t('sets.defaultName'));
    if (!name) return;
    const s = await library.createSet(name);
    this.currentId = s.id;
    await this.render();
  }

  private renderSet(set: DjSet): HTMLElement {
    const map = library.map;
    const total = totalDuration(set, map);
    const exportMenu = async () => {
      type F = 'json' | 'txt' | 'csv' | 'm3u' | 'spotify';
      const opts: { label: string; value: F }[] = [
        { label: t('sets.exportJson'), value: 'json' },
        { label: t('sets.exportTxt'), value: 'txt' },
        { label: t('sets.exportCsv'), value: 'csv' },
        { label: t('sets.exportM3u'), value: 'm3u' },
      ];
      if (this.hooks.exportToSpotify && this.hooks.spotifyAvailable?.()) opts.push({ label: t('sets.exportSpotify'), value: 'spotify' });
      const f = await chooseFrom<F>(t('common.export'), opts);
      if (!f) return;
      const base = safeFileName(set.name);
      if (f === 'json') await saveBlob(new Blob([exportJson(set, map)], { type: 'application/json' }), `${base}.json`);
      if (f === 'txt') await saveBlob(new Blob([exportTxt(set, map)], { type: 'text/plain' }), `${base}.txt`);
      if (f === 'csv') await saveBlob(new Blob(['﻿' + exportCsv(set, map)], { type: 'text/csv' }), `${base}.csv`);
      if (f === 'm3u') await saveBlob(new Blob([exportM3u(set, map)], { type: 'audio/x-mpegurl' }), `${base}.m3u`);
      if (f === 'spotify') await this.hooks.exportToSpotify!(set);
    };

    const list = h('div', { class: 'set-items', role: 'list' });
    set.items.forEach((it, i) => list.append(this.itemRow(set, it, i)));
    if (!set.items.length) list.append(h('div', { class: 'empty-state' }, t('sets.emptySet')));

    return h(
      'div',
      { class: 'set-detail' },
      h(
        'div',
        { class: 'set-head row between' },
        h('div', null, h('h2', null, set.name), h('div', { class: 'muted small' }, `${set.items.length} ${t('common.tracks')} · ${t('sets.totalTime')}: ${formatDuration(total)}`)),
        h(
          'div',
          { class: 'row' },
          h('button', { class: 'btn small', onclick: () => void exportMenu() }, `⇪ ${t('common.export')}`),
          h(
            'button',
            {
              class: 'btn small',
              onclick: async () => {
                const n = await promptText(t('common.rename'), set.name);
                if (n) await library.saveSet({ ...set, name: n });
              },
            },
            '✎',
          ),
          h(
            'button',
            {
              class: 'btn small danger',
              onclick: async () => {
                if (await confirmDialog(`${t('common.delete')}: ${set.name}?`)) {
                  await library.deleteSet(set.id);
                  this.currentId = null;
                }
              },
            },
            '🗑',
          ),
        ),
      ),
      this.missingPanel(set),
      set.items.length > 1 ? h('div', { class: 'muted small' }, t('sets.dragHint')) : null,
      list,
      this.suggestions(set),
    );
  }

  private itemRow(set: DjSet, it: SetItem, index: number): HTMLElement {
    const tr = it.trackId ? library.get(it.trackId) : undefined;
    const dur = itemDuration(it, library.map);
    const handle = h('span', { class: 'drag-handle', 'aria-label': 'drag' }, '≡');
    const note = h('textarea', {
      class: 'input note',
      rows: 1,
      placeholder: t('sets.transitionNote'),
      value: it.note,
      onchange: async (e: Event) => {
        it.note = (e.target as HTMLTextAreaElement).value;
        await library.saveSet(set);
      },
    });
    const row = h(
      'div',
      { class: `set-item ${this.selectedUid === it.uid ? 'selected' : ''}`, role: 'listitem', dataset: { uid: it.uid } },
      h(
        'div',
        { class: 'set-item-main' },
        handle,
        h('span', { class: 'set-num' }, String(index + 1)),
        h(
          'div',
          {
            class: 'tr-main',
            onclick: () => {
              this.selectedUid = this.selectedUid === it.uid ? null : it.uid;
              void this.render();
            },
          },
          h('div', { class: 'tr-title' }, tr?.title ?? it.title),
          h(
            'div',
            { class: 'tr-sub' },
            tr?.artist ?? it.artist,
            !tr ? h('span', { class: 'badge warn' }, t('sets.noLocalFile')) : null,
            it.spotify ? h('span', { class: 'badge sp' }, 'Spotify') : null,
          ),
        ),
        tr ? h('div', { class: 'tr-bpm' }, tr.bpm ? tr.bpm.toFixed(1) : '') : null,
        tr ? keyBadge(tr.camelot) : null,
        h('div', { class: 'tr-time' }, dur ? formatTime(dur) : ''),
        !tr ? h('button', { class: 'btn small attach', title: t('sets.attach'), 'aria-label': t('sets.attach'), onclick: () => void this.attachMenu(set, it) }, '＋') : null,
        tr ? h('button', { class: 'btn small load-a', onclick: () => this.hooks.loadTrack(0, tr) }, 'A') : null,
        tr ? h('button', { class: 'btn small load-b', onclick: () => this.hooks.loadTrack(1, tr) }, 'B') : null,
        h(
          'button',
          {
            class: 'btn small icon',
            'aria-label': t('common.remove'),
            onclick: async () => {
              set.items = set.items.filter((x) => x.uid !== it.uid);
              await library.saveSet(set);
            },
          },
          '✕',
        ),
      ),
      index < set.items.length - 1 || it.note ? note : null,
    );
    this.bindDrag(handle, row, set);
    return row;
  }

  private missingPanel(set: DjSet): HTMLElement | null {
    const missing = set.items.filter((i) => !i.trackId || !library.get(i.trackId)).length;
    if (!missing) return null;
    return h(
      'div',
      { class: 'panel missing-panel stack' },
      h('p', null, t('sets.missingHint', { n: missing })),
      h('p', { class: 'muted small' }, t('sets.streamNote')),
      h(
        'div',
        { class: 'row' },
        h('button', { class: 'btn small primary', onclick: () => this.hooks.openLibrary?.() }, `♫ ${t('library.importFiles')}`),
        h(
          'button',
          {
            class: 'btn small',
            onclick: async () => {
              const n = await library.relinkSets();
              toast(n ? t('sets.relinked', { n }) : t('sets.nothingRelinked'), n ? 'ok' : 'info');
            },
          },
          `⟳ ${t('sets.rematch')}`,
        ),
      ),
    );
  }

  /** Menu ＋ przy utworze bez pliku: plik z telefonu, wybór z biblioteki, otwarcie linku. */
  private async attachMenu(set: DjSet, it: SetItem): Promise<void> {
    type A = 'file' | 'lib' | 'link';
    const opts: { label: string; value: A }[] = [
      { label: `📁 ${t('sets.attachFile')}`, value: 'file' },
      { label: `♫ ${t('sets.pickFromLibrary')}`, value: 'lib' },
    ];
    const link = it.spotify ? `https://open.spotify.com/track/${it.spotify.id}` : it.url;
    if (link) opts.push({ label: `↗ ${it.spotify ? t('spotify.open') : t('sets.openLink')}`, value: 'link' });
    const a = await chooseFrom<A>(`${it.artist ? `${it.artist} – ` : ''}${it.title}`, opts);
    if (a === 'file') {
      this.attachTarget = { set, uid: it.uid };
      this.attachInput.click();
    } else if (a === 'lib') {
      if (!library.tracks.length) {
        toast(t('sets.libraryEmpty'), 'error');
        return;
      }
      // Najbardziej podobne utwory na górze listy
      const ranked = [...library.tracks]
        .map((tr) => ({ tr, s: Math.max(titleSimilarity(it.title, tr.title), titleSimilarity(it.title, `${tr.artist} - ${tr.title}`)) }))
        .sort((x, y) => y.s - x.s)
        .slice(0, 40);
      const id = await chooseFrom(
        t('sets.pickFromLibrary'),
        ranked.map(({ tr }) => ({ label: `${tr.artist ? `${tr.artist} – ` : ''}${tr.title}`, value: tr.id })),
      );
      if (id) await this.link(set, it.uid, id);
    } else if (a === 'link' && link) {
      if (it.spotify && this.hooks.openSpotify) this.hooks.openSpotify(it);
      else window.open(link, '_blank', 'noopener');
    }
  }

  private async attachFromInput(): Promise<void> {
    const f = this.attachInput.files?.[0];
    this.attachInput.value = '';
    const target = this.attachTarget;
    this.attachTarget = null;
    if (!f || !target) return;
    const [added] = await library.importFiles([f]);
    const tr = added ?? library.tracks.find((x) => x.fileName === f.name && x.fileSize === f.size);
    if (tr) await this.link(target.set, target.uid, tr.id);
  }

  private async link(set: DjSet, uid: string, trackId: string): Promise<void> {
    const fresh = (await library.getSet(set.id)) ?? set;
    const item = fresh.items.find((x) => x.uid === uid);
    if (!item) return;
    item.trackId = trackId;
    await library.saveSet(fresh);
  }

  /** Przeciąganie wierszy za uchwyt ≡ (dotyk i mysz, pointer events). */
  private bindDrag(handle: HTMLElement, row: HTMLElement, set: DjSet): void {
    handle.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      const list = row.parentElement!;
      const rows = [...list.querySelectorAll<HTMLElement>('.set-item')];
      const from = rows.indexOf(row);
      const startY = e.clientY;
      const rects = rows.map((r) => r.getBoundingClientRect());
      let to = from;
      row.classList.add('dragging');
      const move = (ev: PointerEvent) => {
        const dy = ev.clientY - startY;
        row.style.transform = `translateY(${dy}px)`;
        const y = rects[from].top + rects[from].height / 2 + dy;
        to = rects.findIndex((r) => y < r.top + r.height / 2);
        if (to < 0) to = rows.length - 1;
        else if (to > from) to -= 1;
        rows.forEach((r, i) => {
          if (r === row) return;
          let shift = 0;
          if (from < to && i > from && i <= to) shift = -rects[from].height;
          if (from > to && i >= to && i < from) shift = rects[from].height;
          r.style.transform = shift ? `translateY(${shift}px)` : '';
        });
      };
      const up = async () => {
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', up);
        handle.removeEventListener('pointercancel', up);
        rows.forEach((r) => (r.style.transform = ''));
        row.classList.remove('dragging');
        if (to !== from) {
          set.items = moveItem(set.items, from, to);
          await library.saveSet(set);
        }
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up);
      handle.addEventListener('pointercancel', up);
    });
  }

  private suggestions(set: DjSet): HTMLElement {
    const sel = set.items.find((i) => i.uid === this.selectedUid) ?? [...set.items].reverse().find((i) => i.trackId && library.get(i.trackId)?.bpm);
    const ref = sel?.trackId ? library.get(sel.trackId) : undefined;
    const box = h('div', { class: 'suggestions panel' }, h('h3', null, `${t('sets.suggestions')}${ref ? ` – ${ref.title}` : ''}`));
    if (!ref) {
      box.append(h('p', { class: 'muted small' }, t('sets.noSuggestions')));
      return box;
    }
    const exclude = new Set(set.items.map((i) => i.trackId).filter((x): x is string => !!x));
    const sug = suggestNext(ref, library.tracks, exclude);
    if (!sug.length) box.append(h('p', { class: 'muted small' }, t('sets.noSuggestions')));
    for (const s of sug) {
      box.append(
        h(
          'div',
          { class: 'track-row' },
          h('div', { class: 'tr-main' }, h('div', { class: 'tr-title' }, s.track.title), h('div', { class: 'tr-sub' }, s.track.artist)),
          h('div', { class: 'tr-bpm' }, s.track.bpm!.toFixed(1)),
          keyBadge(s.track.camelot),
          h(
            'button',
            {
              class: 'btn small',
              onclick: async () => {
                const idx = set.items.findIndex((i) => i.uid === sel!.uid);
                set.items.splice(idx + 1, 0, library.itemFromTrack(s.track));
                await library.saveSet(set);
              },
            },
            '＋',
          ),
        ),
      );
    }
    return box;
  }

  /** Import pliku wybranego w aplikacji lub otwartego z menedżera plików: rozpoznaje JSON setu albo M3U. */
  async importFile(f: Blob, name: string): Promise<void> {
    try {
      const text = await readPlaylistText(f);
      if (/^\s*\{/.test(text)) await this.importJsonText(text);
      else await this.importM3uText(text, name);
    } catch (e) {
      console.error(e);
      logError(`import ${name}: ${e instanceof Error ? `${e.message}\n${e.stack}` : String(e)}`);
      toast(`${t('sets.importError')}: ${e instanceof Error ? e.message : String(e)}`, 'error', 6000);
    }
  }

  /** Import playlisty M3U/M3U8 (np. wyeksportowanej z MusicFlow) jako setu. */
  private async importM3u(): Promise<void> {
    const f = this.m3uInput.files?.[0];
    this.m3uInput.value = '';
    if (!f) return;
    await this.importFile(f, f.name);
  }

  private async importM3uText(text: string, fileName: string): Promise<void> {
    const pl = parseM3u(text);
    if (!pl.entries.length) {
      toast(t('sets.m3uError'), 'error');
      return;
    }
    let matched = 0;
    const items: SetItem[] = pl.entries.map((e) => {
      const local = matchEntry(e, library.tracks);
      if (local) matched++;
      const info = entryInfo(e);
      return {
        uid: uid('i'),
        trackId: local?.id,
        title: local?.title ?? info.title,
        artist: local?.artist ?? info.artist,
        url: isUrl(e.location) ? e.location : undefined,
        duration: e.duration,
        note: '',
      };
    });
    const s = await library.createSet(pl.name ?? fileName.replace(/\.m3u8?$/i, ''), items);
    this.open(s.id);
    toast(t('spotify.imported', { n: items.length, m: matched }), 'ok');
  }

  private async importJson(): Promise<void> {
    const f = this.importInput.files?.[0];
    this.importInput.value = '';
    if (!f) return;
    await this.importFile(f, f.name);
  }

  private async importJsonText(text: string): Promise<void> {
    try {
      const data = parseSetJson(text);
      // Dopasuj utwory po id lub (nazwa pliku + tytuł)
      const items: SetItem[] = data.set.items.map((it) => {
        let trackId = it.trackId && library.get(it.trackId) ? it.trackId : undefined;
        if (!trackId && it.trackId) {
          const meta = data.tracks.find((x) => x.id === it.trackId);
          const found = meta && library.tracks.find((x) => x.fileName === meta.fileName || (x.title === meta.title && x.artist === meta.artist));
          trackId = found?.id;
        }
        return { ...it, uid: uid('i'), trackId };
      });
      const s = await library.createSet(data.set.name, items, data.set.source);
      this.open(s.id);
      toast(t('sets.imported'), 'ok');
    } catch {
      toast(t('sets.importError'), 'error');
    }
  }

  private renderHistory(data: Awaited<ReturnType<typeof library.listHistory>>): void {
    clear(this.body);
    const locale = getLang() === 'pl' ? 'pl-PL' : 'en-GB';
    const df = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
    const tf = new Intl.DateTimeFormat(locale, { timeStyle: 'short' });
    this.body.append(
      h(
        'div',
        { class: 'toolbar' },
        h(
          'button',
          {
            class: 'btn danger small',
            i18n: 'history.clear',
            onclick: async () => {
              if (await confirmDialog(t('history.clear') + '?')) await library.clearHistory();
            },
          },
        ),
      ),
    );
    if (!data.length) {
      this.body.append(h('div', { class: 'empty-state' }, t('history.empty')));
      return;
    }
    for (const { session, entries } of data) {
      const txt = entries.map((e) => `${tf.format(e.playedAt)}  ${e.artist ? `${e.artist} - ` : ''}${e.title}`).join('\n');
      this.body.append(
        h(
          'div',
          { class: 'panel history-session' },
          h(
            'div',
            { class: 'row between' },
            h('h3', null, `${t('history.session')} · ${df.format(session.startedAt)}`),
            h(
              'button',
              {
                class: 'btn small',
                onclick: () => void saveBlob(new Blob([txt], { type: 'text/plain' }), `history-${new Date(session.startedAt).toISOString().slice(0, 16).replace(/[:T]/g, '-')}.txt`),
              },
              `⇪ ${t('history.exportTxt')}`,
            ),
          ),
          ...entries.map((e) =>
            h(
              'div',
              { class: 'history-row' },
              h('span', { class: 'h-time' }, tf.format(e.playedAt)),
              h('span', { class: `h-deck deck-${e.deck ? 'b' : 'a'}` }, e.deck ? 'B' : 'A'),
              h('div', { class: 'tr-main' }, h('div', { class: 'tr-title' }, e.title), h('div', { class: 'tr-sub' }, e.artist)),
              h('span', { class: 'tr-bpm' }, e.bpm ? e.bpm.toFixed(1) : ''),
              keyBadge(e.camelot),
            ),
          ),
        ),
      );
    }
  }
}
