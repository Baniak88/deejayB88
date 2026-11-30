import './styles.css';
import { initI18n, t } from './i18n';
import { AppShell } from './ui/app';
import { h, toast } from './ui/dom';
import { openSettings } from './ui/settingsView';

initI18n();

const shell = new AppShell(document.getElementById('app')!);
shell.actions.append(
  h('button', { class: 'btn icon ghost', i18nTitle: 'settings.title', onclick: () => openSettings() }, '⚙'),
);

for (const id of ['decks', 'library', 'sets', 'spotify'] as const) {
  shell.views[id].append(h('div', { class: 'empty-state', i18n: `tab.${id}` }));
}

// Service worker (PWA offline) – tylko w buildzie produkcyjnym.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  import('virtual:pwa-register').then(({ registerSW }) => {
    registerSW({
      immediate: true,
      onOfflineReady: () => toast(t('app.offlineReady'), 'ok'),
      onNeedRefresh: () => toast(t('app.updated'), 'info'),
    });
  });
}
