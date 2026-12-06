import './styles.css';
import { initI18n, t } from './i18n';
import { AppShell } from './ui/app';
import { h, toast, formatTime } from './ui/dom';
import { openSettings, addSettingsSection } from './ui/settingsView';
import { AudioEngine } from './audio/engine';
import { DecksScreen } from './ui/decksScreen';
import { Player } from './player';
import { library } from './library/library';
import { LibraryView } from './ui/libraryView';
import { SetsView } from './ui/setsView';
import { MissingFileError, requestPersistence } from './library/storage';
import { confirmDialog } from './ui/modal';
import type { DeckTrack, Track } from './types';
import { spotify } from './spotify/service';
import { SpotifyView } from './ui/spotifyView';
import { webRedirectUri, NATIVE_REDIRECT, clientId } from './spotify/auth';
import { getSettings, updateSettings } from './ui/settingsStore';
import { FxPanel } from './ui/fxView';
import { MidiController } from './midi/midi';
import { createActionDispatcher } from './ui/actions';
import { midiSection } from './ui/midiSettings';
import { recordButton, fullscreenButton, keepScreenOn } from './ui/topbarExtras';
import { cueOutputSupported } from './audio/engine';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { installErrorLogging, logError, logText, clearLog, copyText } from './util/diagnostics';
import { openModal } from './ui/modal';

initI18n();
installErrorLogging();

const shell = new AppShell(document.getElementById('app')!);

const fileInput = h('input', { type: 'file', accept: 'audio/*,.mp3,.m4a,.aac,.wav,.flac,.ogg,.opus', hidden: true });
document.body.append(fileInput);

function toDeckTrack(tr: Track): DeckTrack {
  return {
    id: tr.id,
    title: tr.title,
    artist: tr.artist,
    bpm: tr.bpm,
    firstBeat: tr.firstBeat,
    key: tr.key,
    camelot: tr.camelot,
    hotCues: [...(tr.hotCues ?? [null, null, null, null])],
    cuePoint: tr.cuePoint,
  };
}

function showReport(title: string, report: string): void {
  openModal(
    title,
    h(
      'div',
      { class: 'stack' },
      h('p', null, t('diag.crashInfo')),
      h('pre', { class: 'code diag-log' }, report),
      h('button', { class: 'btn primary', onclick: async () => (await copyText(report)) && toast(t('diag.copied'), 'ok') }, t('diag.copy')),
    ),
  );
}

async function boot(): Promise<void> {
  const [engine] = await Promise.all([AudioEngine.create(), library.init()]);
  const unlock = () => void engine.resume();
  document.addEventListener('pointerdown', unlock, { capture: true });
  document.addEventListener('keydown', unlock, { capture: true });

  let targetDeck = 0;
  const decks = new DecksScreen(engine, {
    openFile: (i) => {
      targetDeck = i;
      fileInput.click();
    },
    openLibrary: () => shell.setTab('library'),
  });
  shell.views.decks.append(decks.el);
  const player = new Player(engine, decks);

  // Efekty: panel przełączany przyciskiem FX (zastępuje obszar waveformów)
  const fx = new FxPanel(engine);
  decks.fxHost.append(fx.el);
  const fxBtn = h(
    'button',
    {
      class: 'btn small fx-toggle',
      i18nTitle: 'app.fxToggle',
      onclick: () => {
        const on = !decks.el.classList.contains('show-fx');
        decks.el.classList.toggle('show-fx', on);
        fxBtn.classList.toggle('on', on);
        if (on && !shell.isWide) shell.setTab('decks');
      },
    },
    'FX',
  );
  shell.actions.append(
    fxBtn,
    recordButton(engine),
    ...[fullscreenButton()].filter((x): x is HTMLElement => !!x),
    h('button', { class: 'btn icon ghost', i18nTitle: 'settings.title', onclick: () => openSettings() }, '⚙'),
  );
  keepScreenOn(engine);

  // MIDI
  const midi = new MidiController(createActionDispatcher(engine, decks, fx));
  void midi.autoConnect();
  addSettingsSection({ render: () => midiSection(midi) });

  // Wyjście słuchawkowe (CUE) – tylko gdy przeglądarka obsługuje setSinkId
  addSettingsSection({
    render: () => {
      const box = h('div', { class: 'stack' }, h('h3', null, t('settings.audio')));
      if (!cueOutputSupported) {
        box.append(h('p', { class: 'muted small' }, t('settings.cueUnsupported')));
        return box;
      }
      const sel = h('select', {
        class: 'input',
        onchange: async (e: Event) => {
          const id = (e.target as HTMLSelectElement).value;
          updateSettings({ cueSinkId: id });
          try {
            await engine.setCueSink(id);
          } catch (err) {
            toast(String(err), 'error');
          }
        },
      });
      const fill = async () => {
        const devs = (await navigator.mediaDevices?.enumerateDevices?.()) ?? [];
        sel.replaceChildren(
          h('option', { value: '' }, `— ${t('common.off')} —`),
          ...devs.filter((d) => d.kind === 'audiooutput' && d.deviceId !== 'default').map((d, i) => h('option', { value: d.deviceId }, d.label || `Output ${i + 1}`)),
        );
        sel.value = getSettings().cueSinkId;
      };
      void fill();
      // Bez zgody na urządzenia audio przeglądarka nie podaje listy wyjść – prośba o dostęp ją odblokowuje.
      const detect = h(
        'button',
        {
          class: 'btn small',
          onclick: async () => {
            try {
              const s = await navigator.mediaDevices.getUserMedia({ audio: true });
              s.getTracks().forEach((tr) => tr.stop());
            } catch {
              /* odmowa */
            }
            await fill();
          },
        },
        '⟳',
      );
      box.append(h('div', { class: 'field' }, h('label', null, t('settings.headphoneOutput')), h('div', { class: 'row' }, h('div', { class: 'grow' }, sel), detect)));
      return box;
    },
  });
  if (cueOutputSupported && getSettings().cueSinkId) {
    const sink = getSettings().cueSinkId;
    document.addEventListener('pointerdown', () => void engine.setCueSink(sink).catch(() => undefined), { once: true });
  }

  // Szybkie ładowanie pliku bezpośrednio na deck (plik trafia też do biblioteki)
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files?.[0];
    fileInput.value = '';
    if (!f) return;
    const [tr] = await library.importFiles([f]);
    const track = tr ?? library.tracks.find((x) => x.fileName === f.name && x.fileSize === f.size);
    if (track) await loadTrack(targetDeck, track);
  });

  async function loadTrack(deck: number, tr: Track): Promise<void> {
    const d = engine.decks[deck];
    if (d.playing && !(await confirmDialog(`${deck ? t('deck.b') : t('deck.a')}: ${d.track?.title ?? ''} ▶ → ${tr.title}?`))) return;
    try {
      const blob = await library.getFile(tr);
      if (!shell.isWide) shell.setTab('decks');
      await player.loadToDeck(deck, await blob.arrayBuffer(), toDeckTrack(tr));
    } catch (e) {
      console.error(e);
      toast(e instanceof MissingFileError ? t('deck.fileMissing') : t('deck.decodeError'), 'error');
    }
  }

  // Zapisy: cue, analiza, historia
  engine.decks.forEach((d, i) => {
    d.on('cues', (tr) => void library.update(tr.id, { hotCues: [...tr.hotCues], cuePoint: tr.cuePoint }));
    d.on('played', (tr) => void library.logPlay(tr.id, i, tr));
  });
  player.on('analysed', ({ trackId, result }) => void library.applyAnalysis(trackId, result));

  const reference = () => {
    const m = engine.master !== null ? engine.decks[engine.master] : engine.decks.find((d) => d.playing);
    return m?.track ? { bpm: m.effectiveBpm, camelot: m.track.camelot } : null;
  };
  let importPlaylist: (f: File) => void = () => undefined;
  const libView = new LibraryView({ loadTrack: (d, tr) => void loadTrack(d, tr), reference, importPlaylist: (f) => importPlaylist(f) });
  shell.views.library.append(libView.el);
  engine.on('master', () => libView.refresh());

  const setsView = new SetsView({
    loadTrack: (d, tr) => void loadTrack(d, tr),
    spotifyAvailable: () => spotify.loggedIn,
    exportToSpotify: async (set) => {
      try {
        const r = await spotify.exportSet(set);
        if (!r.count) toast(t('spotify.nothingToExport'), 'error');
        else toast(t('spotify.exported', { name: r.name, n: r.count }), 'ok');
      } catch (e) {
        toast(t('spotify.error', { msg: String(e instanceof Error ? e.message : e) }), 'error');
      }
    },
    openSpotify: (it) => it.spotify && spotify.openInSpotify(it.spotify.id),
    openLibrary: () => shell.setTab('library'),
  });
  shell.views.sets.append(setsView.el);
  importPlaylist = (f) => {
    shell.setTab('sets');
    void setsView.importFile(f, f.name);
  };

  // Android: playlista otwarta z menedżera plików („Otwórz za pomocą” / „Udostępnij” → deejayB88)
  if (Capacitor.isNativePlatform()) {
    type PlaylistFile = { name?: string; base64?: string; error?: string };
    const PlaylistIntent = registerPlugin<{
      addListener(ev: 'file', fn: (d: PlaylistFile) => void): Promise<{ remove(): void }>;
      addListener(ev: 'crash', fn: (d: { report: string }) => void): Promise<{ remove(): void }>;
    }>('PlaylistIntent');
    // Raport z poprzedniej awarii natywnej – do skopiowania i przesłania
    void PlaylistIntent.addListener('crash', ({ report }) => {
      logError(`NATIVE CRASH\n${report}`);
      showReport(t('diag.crashTitle'), report);
    });
    void PlaylistIntent.addListener('file', (d) => {
      if (d.error || !d.base64) {
        toast(`${t('sets.importError')}: ${d.error ?? ''}`, 'error', 6000);
        return;
      }
      const bytes = Uint8Array.from(atob(d.base64), (c) => c.charCodeAt(0));
      shell.setTab('sets');
      void setsView.importFile(new Blob([bytes]), d.name ?? 'playlist.m3u');
    });
  }

  const spView = new SpotifyView({
    loadTrack: (d, tr) => void loadTrack(d, tr),
    openSet: (id) => {
      setsView.open(id);
      shell.setTab('sets');
    },
  });
  shell.views.spotify.append(spView.el);
  void spotify.init((e) => toast(`${t('spotify.loginError')}: ${e instanceof Error ? e.message : String(e)}`, 'error', 6000));

  addSettingsSection({
    render: () => {
      const text = logText();
      return h(
        'div',
        { class: 'stack' },
        h('h3', null, t('diag.title')),
        h('div', { class: 'muted small' }, `${navigator.userAgent}`),
        text ? h('pre', { class: 'code diag-log' }, text) : h('p', { class: 'muted small' }, t('diag.empty')),
        h(
          'div',
          { class: 'row' },
          h('button', { class: 'btn small', onclick: async () => (await copyText(`${navigator.userAgent}\n\n${logText()}`)) && toast(t('diag.copied'), 'ok') }, t('diag.copy')),
          h('button', { class: 'btn small', onclick: () => clearLog() }, t('diag.clear')),
        ),
      );
    },
  });

  addSettingsSection({
    render: () => {
      const input = h('input', {
        class: 'input',
        type: 'text',
        value: getSettings().spotifyClientId,
        placeholder: import.meta.env.VITE_SPOTIFY_CLIENT_ID || 'Client ID',
        autocomplete: 'off',
        spellcheck: false,
        onchange: (e: Event) => {
          updateSettings({ spotifyClientId: (e.target as HTMLInputElement).value.trim() });
          void spView.render();
        },
      });
      return h(
        'div',
        { class: 'stack' },
        h('h3', null, 'Spotify'),
        h('div', { class: 'field' }, h('label', null, t('settings.spotifyClientId')), input),
        h('div', { class: 'muted small' }, t('settings.spotifyRedirect')),
        h('div', { class: 'code' }, webRedirectUri()),
        h('div', { class: 'code' }, NATIVE_REDIRECT),
        clientId() ? null : h('div', { class: 'muted small' }, t('spotify.notConfigured')),
      );
    },
  });

  addSettingsSection({
    render: () => {
      const info = h('p', { class: 'muted small' }, '…');
      void navigator.storage?.estimate?.().then((e) => {
        const mb = (n = 0) => `${(n / 1048576).toFixed(0)} MB`;
        info.textContent = t('settings.storageUsed', { used: mb(e.usage), quota: mb(e.quota) });
      });
      const persistBtn = h(
        'button',
        {
          class: 'btn small',
          onclick: async () => {
            const ok = await requestPersistence();
            persistBtn.textContent = ok ? `✓ ${t('settings.persisted')}` : t('settings.persist');
          },
        },
        t('settings.persist'),
      );
      void navigator.storage?.persisted?.().then((p) => p && (persistBtn.textContent = `✓ ${t('settings.persisted')}`));
      return h(
        'div',
        { class: 'stack' },
        h('h3', null, t('settings.storage')),
        info,
        h(
          'div',
          { class: 'row' },
          persistBtn,
          h(
            'button',
            {
              class: 'btn small danger',
              onclick: async () => {
                if (await confirmDialog(t('settings.resetConfirm'))) await library.resetAll();
              },
            },
            t('settings.resetAll'),
          ),
        ),
      );
    },
  });

  void requestPersistence();
  (window as unknown as { djb88: unknown }).djb88 = { engine, shell, player, library, fx, midi, formatTime };
}

boot().catch((e) => {
  console.error(e);
  logError(`boot: ${e instanceof Error ? `${e.message}\n${e.stack}` : String(e)}`);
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
