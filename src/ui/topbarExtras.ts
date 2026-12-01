import { h, formatTime, toast } from './dom';
import { t } from '../i18n';
import { MixRecorder } from '../audio/recorder';
import { saveBlob } from '../library/storage';
import { openModal } from './modal';
import { onFrame, setText } from './raf';
import type { AudioEngine } from '../audio/engine';
import { Capacitor } from '@capacitor/core';

/** Przycisk nagrywania miksu z licznikiem czasu i zapisem (WebM/Opus lub WAV). */
export function recordButton(engine: AudioEngine): HTMLElement {
  if (!MixRecorder.supported) return h('span');
  const rec = new MixRecorder(engine.ctx, engine.masterTap);
  const time = h('span', { class: 'rec-time' });
  const btn = h('button', { class: 'btn small rec-btn', i18nTitle: 'rec.start' }, h('span', { class: 'rec-dot' }), time);
  btn.addEventListener('click', async () => {
    if (!rec.recording) {
      await engine.resume();
      rec.start();
      btn.classList.add('on');
      btn.title = t('rec.stop');
      return;
    }
    const blob = await rec.stop();
    btn.classList.remove('on');
    btn.title = t('rec.start');
    setText(time, '');
    if (!blob.size) return;
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    const base = `deejayB88-mix-${stamp}`;
    const ext = MixRecorder.extension(blob.type);
    const close = openModal(
      t('rec.title'),
      h(
        'div',
        { class: 'stack' },
        h('audio', { controls: true, src: URL.createObjectURL(blob), class: 'rec-preview' }),
        h(
          'div',
          { class: 'row' },
          h(
            'button',
            {
              class: 'btn primary',
              onclick: async () => {
                await saveBlob(blob, `${base}.${ext}`);
                toast(t('rec.saved'), 'ok');
                close();
              },
            },
            ext === 'webm' ? t('rec.saveWebm') : `${t('common.save')} .${ext}`,
          ),
          h(
            'button',
            {
              class: 'btn',
              onclick: async () => {
                toast(t('rec.converting'));
                try {
                  await saveBlob(await rec.toWav(blob), `${base}.wav`);
                  toast(t('rec.saved'), 'ok');
                  close();
                } catch (e) {
                  toast(String(e), 'error');
                }
              },
            },
            t('rec.saveWav'),
          ),
        ),
      ),
    );
  });
  onFrame(() => rec.recording && setText(time, formatTime(rec.elapsed)));
  return btn;
}

/** Pełny ekran (przydatny na telefonie w poziomie). */
export function fullscreenButton(): HTMLElement | null {
  // W aplikacji Android pełny ekran (tryb immersyjny) jest włączony natywnie.
  if (!document.documentElement.requestFullscreen || Capacitor.isNativePlatform()) return null;
  return h(
    'button',
    {
      class: 'btn small icon ghost',
      i18nTitle: 'app.fullscreen',
      onclick: async () => {
        try {
          if (document.fullscreenElement) await document.exitFullscreen();
          else await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
        } catch {
          /* niedostępne */
        }
      },
    },
    '⛶',
  );
}

/** Blokada wygaszania ekranu, gdy którykolwiek deck gra. */
export function keepScreenOn(engine: AudioEngine): void {
  type WL = { release(): Promise<void>; released: boolean };
  const nav = navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<WL> } };
  if (!nav.wakeLock) return;
  let lock: WL | null = null;
  const update = async () => {
    const playing = engine.decks.some((d) => d.playing);
    try {
      if (playing && (!lock || lock.released) && document.visibilityState === 'visible') lock = await nav.wakeLock!.request('screen');
      else if (!playing && lock) {
        await lock.release();
        lock = null;
      }
    } catch {
      /* odmowa – ignoruj */
    }
  };
  engine.decks.forEach((d) => d.on('state', () => void update()));
  document.addEventListener('visibilitychange', () => void update());
}
