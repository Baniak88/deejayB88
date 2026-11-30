import './styles.css';
import { initI18n, t } from './i18n';
import { AppShell } from './ui/app';
import { h, toast } from './ui/dom';
import { openSettings } from './ui/settingsView';
import { AudioEngine } from './audio/engine';
import { DecksScreen } from './ui/decksScreen';
import { Player } from './player';

initI18n();

const shell = new AppShell(document.getElementById('app')!);
shell.actions.append(h('button', { class: 'btn icon ghost', i18nTitle: 'settings.title', onclick: () => openSettings() }, '⚙'));

for (const id of ['library', 'sets', 'spotify'] as const) {
  shell.views[id].append(h('div', { class: 'empty-state', i18n: `tab.${id}` }));
}

const fileInput = h('input', { type: 'file', accept: 'audio/*,.mp3,.m4a,.aac,.wav,.flac,.ogg,.opus', hidden: true });
document.body.append(fileInput);

async function boot(): Promise<void> {
  const engine = await AudioEngine.create();
  const unlock = () => void engine.resume();
  document.addEventListener('pointerdown', unlock, { capture: true });
  document.addEventListener('keydown', unlock, { capture: true });

  let targetDeck = 0;
  // eslint-disable-next-line prefer-const
  let player: Player;
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files?.[0];
    fileInput.value = '';
    if (!f) return;
    try {
      await player.loadToDeck(targetDeck, await f.arrayBuffer(), {
        id: `file:${f.name}:${f.size}`,
        title: f.name.replace(/\.[^.]+$/, ''),
        artist: '',
        hotCues: [null, null, null, null],
      });
    } catch {
      toast(t('deck.decodeError'), 'error');
    }
  });

  const decks = new DecksScreen(engine, {
    openFile: (i) => {
      targetDeck = i;
      fileInput.click();
    },
  });
  shell.views.decks.append(decks.el);
  player = new Player(engine, decks);
  (window as unknown as { djb88: unknown }).djb88 = { engine, shell, player };
}

boot().catch((e) => {
  console.error(e);
  toast(String(e), 'error', 8000);
});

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
