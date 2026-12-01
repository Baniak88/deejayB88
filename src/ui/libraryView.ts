import { h, clear, formatTime, toast, applyI18n } from './dom';
import { t, onLangChange } from '../i18n';
import { library } from '../library/library';
import { queryTracks, allTags, parseTags, type SortKey } from '../library/query';
import { canPickDirectory, canPickFiles, pickDirectoryHandles, pickFileHandles } from '../library/storage';
import { isAudioFile } from '../library/metadata';
import { chooseFrom, promptText, confirmDialog } from './modal';
import { keyBadge, stars } from './trackBits';
import type { Track } from '../types';
import { camelotCompatible } from '../analysis/camelot';
import { bpmDistance } from '../library/sets';

export interface LibraryHooks {
  loadTrack(deck: number, track: Track): void;
  /** Utwór aktualnie grający na decku mastera (do podświetlania pasujących). */
  reference(): { bpm?: number; camelot?: string } | null;
  /** Playlisty (.m3u/.m3u8) i sety (.json) wybrane razem z plikami audio. */
  importPlaylist(file: File): void;
}

const PLAYLIST_EXT = /\.(m3u8?|json)$/i;
const AUDIO_ACCEPT = 'audio/*,.mp3,.m4a,.aac,.wav,.flac,.ogg,.opus,.m3u,.m3u8';

const PAGE = 120;

export class LibraryView {
  readonly el: HTMLElement;
  private list: HTMLElement;
  private search: HTMLInputElement;
  private sortSel: HTMLSelectElement;
  private tagSel: HTMLSelectElement;
  private dirBtn: HTMLButtonElement;
  private progress: HTMLElement;
  private desc = false;
  private shown = PAGE;
  private fileInput: HTMLInputElement;
  private dirInput: HTMLInputElement;
  private relinkInput: HTMLInputElement;
  private relinkId = '';

  constructor(private hooks: LibraryHooks) {
    this.fileInput = h('input', { type: 'file', multiple: true, accept: AUDIO_ACCEPT, hidden: true });
    // Każde pole pliku musi mieć accept – bez niego wybierak w aplikacji Android (Capacitor) się wywraca.
    this.dirInput = h('input', { type: 'file', multiple: true, hidden: true, webkitdirectory: true, accept: 'audio/*,.mp3,.m4a,.aac,.wav,.flac,.ogg,.opus' });
    this.relinkInput = h('input', { type: 'file', accept: 'audio/*', hidden: true });
    this.fileInput.addEventListener('change', () => this.importFromInput(this.fileInput));
    this.dirInput.addEventListener('change', () => this.importFromInput(this.dirInput));
    this.relinkInput.addEventListener('change', async () => {
      const f = this.relinkInput.files?.[0];
      this.relinkInput.value = '';
      if (f && this.relinkId) await library.relink(this.relinkId, f);
    });

    this.search = h('input', {
      class: 'input search',
      type: 'search',
      dataset: { i18nPlaceholder: 'library.searchPlaceholder' },
      placeholder: t('library.searchPlaceholder'),
      oninput: () => {
        this.shown = PAGE;
        this.render();
      },
    });
    this.sortSel = h(
      'select',
      { class: 'input sort', i18nTitle: 'library.sortBy', onchange: () => this.render() },
      ...(
        [
          ['addedAt', 'library.added'],
          ['title', 'library.title'],
          ['artist', 'library.artist'],
          ['bpm', 'library.bpm'],
          ['key', 'library.key'],
          ['rating', 'library.rating'],
          ['duration', 'library.duration'],
        ] as const
      ).map(([v, k]) => h('option', { value: v, i18n: k })),
    );
    const dirBtn = h('button', { class: 'btn small icon sort-dir', onclick: () => ((this.desc = !this.desc), this.render()) }, '↑');
    this.dirBtn = dirBtn;
    this.tagSel = h('select', { class: 'input tag-filter', onchange: () => this.render() });
    this.progress = h('div', { class: 'progress', hidden: true });
    this.list = h('div', { class: 'track-list', role: 'list' });

    this.el = h(
      'div',
      { class: 'library' },
      h(
        'div',
        { class: 'toolbar' },
        h('button', { class: 'btn primary', i18n: 'library.importFiles', onclick: () => this.importFiles() }),
        h('button', { class: 'btn', i18n: 'library.importFolder', onclick: () => this.importFolder() }),
        h('button', { class: 'btn', i18n: 'library.analyseAll', onclick: () => void library.analyseMany() }),
      ),
      h('div', { class: 'toolbar' }, this.search, this.sortSel, dirBtn, this.tagSel),
      this.progress,
      this.list,
      this.fileInput,
      this.dirInput,
      this.relinkInput,
    );

    library.on('tracks', () => this.render());
    library.on('progress', (p) => {
      this.progress.hidden = !p;
      if (p) this.progress.textContent = `${t('common.loading')} ${p.done}/${p.total}`;
    });
    onLangChange(() => {
      applyI18n(this.el);
      this.render();
    });
    this.render();
  }

  private async importFiles(): Promise<void> {
    if (canPickFiles) {
      try {
        const handles = await pickFileHandles();
        if (handles.length) this.report(await library.importFiles(handles));
        return;
      } catch (e) {
        if ((e as DOMException).name === 'AbortError') return;
      }
    }
    this.fileInput.click();
  }

  private async importFolder(): Promise<void> {
    if (canPickDirectory) {
      try {
        const handles = await pickDirectoryHandles((n) => isAudioFile(n));
        if (handles.length) this.report(await library.importFiles(handles));
        return;
      } catch (e) {
        if ((e as DOMException).name === 'AbortError') return;
      }
    }
    this.dirInput.click();
  }

  private async importFromInput(input: HTMLInputElement): Promise<void> {
    const all = [...(input.files ?? [])];
    input.value = '';
    for (const f of all.filter((x) => PLAYLIST_EXT.test(x.name))) this.hooks.importPlaylist(f);
    const files = all.filter((f) => !PLAYLIST_EXT.test(f.name) && isAudioFile(f.name, f.type));
    if (!files.length) return;
    toast(t('library.importing', { n: files.length }));
    this.report(await library.importFiles(files));
  }

  private report(added: Track[]): void {
    toast(t('library.imported', { n: added.length }), 'ok');
    if (added.length) void library.analyseMany(added.map((x) => x.id));
  }

  private render(): void {
    // Lista tagów
    const tags = allTags(library.tracks);
    const curTag = this.tagSel.value;
    clear(this.tagSel);
    this.tagSel.append(h('option', { value: '' }, t('library.allTags')), ...tags.map((x) => h('option', { value: x }, `#${x}`)));
    this.tagSel.value = tags.includes(curTag) ? curTag : '';
    this.tagSel.hidden = tags.length === 0;
    this.dirBtn.textContent = this.desc ? '↓' : '↑';

    const tracks = queryTracks(library.tracks, {
      text: this.search.value,
      tag: this.tagSel.value || undefined,
      sort: this.sortSel.value as SortKey,
      desc: this.desc,
    });
    clear(this.list);
    if (!library.tracks.length) {
      this.list.append(h('div', { class: 'empty-state' }, t('library.empty'), h('p', { class: 'small' }, t('library.storageNote'))));
      return;
    }
    const ref = this.hooks.reference();
    for (const tr of tracks.slice(0, this.shown)) this.list.append(this.row(tr, ref));
    if (tracks.length > this.shown) {
      this.list.append(
        h('button', { class: 'btn more', onclick: () => ((this.shown += PAGE), this.render()) }, `${t('spotify.loadMore')} (${tracks.length - this.shown})`),
      );
    }
  }

  private row(tr: Track, ref: { bpm?: number; camelot?: string } | null): HTMLElement {
    const compatible = !!ref?.bpm && !!tr.bpm && camelotCompatible(ref.camelot, tr.camelot) && bpmDistance(ref.bpm, tr.bpm) <= 0.06;
    return h(
      'div',
      { class: `track-row ${compatible ? 'compatible' : ''}`, role: 'listitem' },
      h(
        'div',
        { class: 'tr-main' },
        h('div', { class: 'tr-title' }, tr.title),
        h(
          'div',
          { class: 'tr-sub' },
          tr.artist,
          tr.tags.length ? h('span', { class: 'tr-tags' }, tr.tags.map((x) => `#${x}`).join(' ')) : null,
          tr.storage === 'session' ? h('span', { class: 'badge warn' }, t('library.missing')) : null,
        ),
      ),
      h('div', { class: 'tr-bpm' }, tr.bpm ? tr.bpm.toFixed(1) : tr.analysedAt ? '—' : '…'),
      keyBadge(tr.camelot),
      h('div', { class: 'tr-time' }, formatTime(tr.duration)),
      h('div', { class: 'tr-stars' }, stars(tr.rating, (v) => void library.update(tr.id, { rating: v }))),
      h('button', { class: 'btn small load-a', title: t('library.loadA'), onclick: () => this.hooks.loadTrack(0, tr) }, 'A'),
      h('button', { class: 'btn small load-b', title: t('library.loadB'), onclick: () => this.hooks.loadTrack(1, tr) }, 'B'),
      h('button', { class: 'btn small icon', 'aria-label': '…', onclick: () => void this.menu(tr) }, '⋯'),
    );
  }

  private async menu(tr: Track): Promise<void> {
    type Act = 'set' | 'tags' | 'rate' | 'analyse' | 'relink' | 'delete';
    const act = await chooseFrom<Act>(tr.title, [
      { label: `＋ ${t('library.addToSet')}`, value: 'set' },
      { label: `# ${t('library.editTags')}`, value: 'tags' },
      { label: `★ ${t('library.rating')}`, value: 'rate' },
      { label: `⟳ ${t('library.analyse')}`, value: 'analyse' },
      { label: `🔗 ${t('library.relink')}`, value: 'relink' },
      { label: `🗑 ${t('library.deleteTrack')}`, value: 'delete' },
    ]);
    if (act === 'set') await addTracksToSet([tr.id]);
    else if (act === 'tags') {
      const v = await promptText(t('library.editTags'), tr.tags.join(', '));
      if (v !== null) await library.update(tr.id, { tags: parseTags(v) });
    } else if (act === 'rate') {
      const v = await chooseFrom(t('library.rating'), [0, 1, 2, 3, 4, 5].map((n) => ({ label: n ? '★'.repeat(n) : '—', value: n })));
      if (v !== null) await library.update(tr.id, { rating: v });
    } else if (act === 'analyse') {
      await library.analyseMany([tr.id], true);
      toast(t('library.analysed'), 'ok');
    } else if (act === 'relink') {
      this.relinkId = tr.id;
      this.relinkInput.click();
    } else if (act === 'delete') {
      if (await confirmDialog(`${t('library.deleteTrack')}: ${tr.title}?`)) await library.remove(tr.id);
    }
  }

  refresh(): void {
    this.render();
  }
}

/** Dodaje utwory do wybranego (lub nowego) setu. */
export async function addTracksToSet(ids: string[]): Promise<void> {
  const sets = await library.listSets();
  const NEW = '__new__';
  const choice = await chooseFrom<string>(t('sets.choose'), [
    { label: `＋ ${t('sets.new')}`, value: NEW },
    ...sets.map((s) => ({ label: `${s.name} (${s.items.length})`, value: s.id })),
  ]);
  if (!choice) return;
  let setId = choice;
  let name = sets.find((s) => s.id === choice)?.name ?? '';
  if (choice === NEW) {
    const n = await promptText(t('sets.new'), t('sets.defaultName'));
    if (!n) return;
    const s = await library.createSet(n);
    setId = s.id;
    name = s.name;
  }
  await library.addToSet(setId, ids);
  toast(t('sets.added', { name }), 'ok');
}
