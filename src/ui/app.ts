import { h, applyI18n } from './dom';
import { onLangChange, type I18nKey } from '../i18n';

export type TabId = 'decks' | 'library' | 'sets' | 'spotify';
const TABS: { id: TabId; key: I18nKey }[] = [
  { id: 'decks', key: 'tab.decks' },
  { id: 'library', key: 'tab.library' },
  { id: 'sets', key: 'tab.sets' },
  { id: 'spotify', key: 'tab.spotify' },
];

/**
 * Powłoka aplikacji: pasek górny z zakładkami i obszar widoków.
 * Na dużych ekranach w poziomie (tablet/desktop) decki są zawsze widoczne,
 * a zakładki przełączają tylko dolny panel (jak przeglądarka w rekordbox).
 */
export class AppShell {
  readonly root: HTMLElement;
  readonly actions: HTMLElement;
  readonly views = {} as Record<TabId, HTMLElement>;
  private tabButtons = {} as Record<TabId, HTMLButtonElement>;
  private current: TabId = 'decks';
  private lastBrowserTab: TabId = 'library';
  private wideQuery = window.matchMedia('(orientation: landscape) and (min-height: 700px) and (min-width: 1000px)');
  private tabListeners = new Set<(t: TabId) => void>();

  constructor(mount: HTMLElement) {
    const nav = h('nav', { class: 'tabs', role: 'tablist' });
    for (const tab of TABS) {
      const b = h('button', {
        class: 'tab',
        role: 'tab',
        dataset: { tab: tab.id },
        i18n: tab.key,
        onclick: () => this.setTab(tab.id),
      });
      this.tabButtons[tab.id] = b;
      nav.append(b);
    }
    this.actions = h('div', { class: 'topbar-actions' });
    const main = h('main', { class: 'views' });
    for (const tab of TABS) {
      const v = h('section', { class: `view view-${tab.id}`, role: 'tabpanel' });
      this.views[tab.id] = v;
      main.append(v);
    }
    this.root = h(
      'div',
      { class: 'app' },
      h(
        'header',
        { class: 'topbar' },
        h('div', { class: 'logo' }, h('img', { src: `${import.meta.env.BASE_URL}icons/icon.svg`, alt: '' }), 'deejay', h('b', null, 'B88')),
        nav,
        this.actions,
      ),
      main,
    );
    mount.append(this.root);
    this.wideQuery.addEventListener('change', () => this.updateLayout());
    onLangChange(() => applyI18n(this.root));
    let initial: TabId = 'decks';
    try {
      const saved = sessionStorage.getItem('djb88.tab') as TabId | null;
      if (saved && saved in this.views) initial = saved;
    } catch {
      /* ignoruj */
    }
    this.setTab(initial);
    this.updateLayout();
  }

  get isWide(): boolean {
    return this.wideQuery.matches;
  }

  get tab(): TabId {
    return this.current;
  }

  onTabChange(fn: (t: TabId) => void): void {
    this.tabListeners.add(fn);
  }

  setTab(id: TabId): void {
    if (id !== 'decks') this.lastBrowserTab = id;
    if (this.isWide && id === 'decks') id = this.lastBrowserTab;
    this.current = id;
    for (const tab of TABS) {
      const active = tab.id === id;
      this.tabButtons[tab.id].setAttribute('aria-selected', String(active));
      this.views[tab.id].classList.toggle('active', active);
    }
    try {
      sessionStorage.setItem('djb88.tab', id);
    } catch {
      /* ignoruj */
    }
    this.tabListeners.forEach((fn) => fn(id));
  }

  private updateLayout(): void {
    this.root.classList.toggle('wide', this.isWide);
    if (this.isWide && this.current === 'decks') this.setTab(this.lastBrowserTab);
    window.dispatchEvent(new Event('resize'));
  }
}
