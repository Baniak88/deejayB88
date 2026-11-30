import { h, clear } from './dom';
import { t, type I18nKey } from '../i18n';
import { MidiController } from '../midi/midi';
import { allActions, keyForAction, keyLabel } from '../midi/mapping';

const ACTION_KEYS: Record<string, I18nKey> = {
  play: 'deck.play',
  cue: 'deck.cue',
  sync: 'deck.sync',
  master: 'deck.master',
  keylock: 'deck.keylock',
  loop4: 'deck.loop',
  loopExit: 'deck.loopExit',
  nudgeBack: 'deck.nudgeBack',
  nudgeFwd: 'deck.nudgeFwd',
  tempo: 'midi.tempo',
  jog: 'midi.jog',
  trim: 'mixer.trim',
  eqHigh: 'mixer.high',
  eqMid: 'mixer.mid',
  eqLow: 'mixer.low',
  filter: 'mixer.filter',
  volume: 'mixer.volume',
  fxOn: 'fx.on',
  fxLevel: 'fx.wet',
  crossfader: 'mixer.crossfader',
};

export function actionLabel(action: string): string {
  const [scope, name] = action.split('.');
  let label: string;
  if (/^hc\d$/.test(name)) label = `${t('deck.hotcue')} ${'ABCD'[Number(name[2]) - 1]}`;
  else if (scope === 'g' && name === 'master') label = t('mixer.master');
  else label = t(ACTION_KEYS[name] ?? 'common.none') + (name === 'loop4' ? ' 4' : '');
  return scope === 'g' ? label : `${scope.toUpperCase()} · ${label}`;
}

/** Sekcja ustawień MIDI: połączenie, lista urządzeń, mapowanie z trybem learn. */
export function midiSection(midi: MidiController): Node {
  const box = h('div', { class: 'stack' });
  const render = () => {
    clear(box);
    box.append(h('h3', null, t('midi.title')));
    if (!MidiController.supported) {
      box.append(h('p', { class: 'muted small' }, t('midi.notSupported')));
      return;
    }
    if (!midi.connected) {
      box.append(
        h(
          'button',
          {
            class: 'btn',
            onclick: async () => {
              try {
                await midi.connect();
              } catch (e) {
                box.append(h('p', { class: 'muted small' }, String(e)));
              }
              render();
            },
          },
          t('midi.enable'),
        ),
      );
      return;
    }
    box.append(h('div', { class: 'muted small' }, `${t('midi.devices')}: ${midi.devices.length ? midi.devices.join(', ') : t('midi.noDevices')}`));
    const table = h('div', { class: 'midi-map' });
    for (const action of allActions()) {
      const key = keyForAction(midi.mapping, action);
      const learning = midi.learningAction === action;
      table.append(
        h(
          'div',
          { class: 'midi-row' },
          h('span', { class: 'grow' }, actionLabel(action)),
          h('span', { class: 'muted small midi-key' }, learning ? t('midi.learning') : key ? keyLabel(key) : '—'),
          h(
            'button',
            {
              class: `btn small ${learning ? 'on' : ''}`,
              onclick: () => {
                if (learning) midi.cancelLearn();
                else midi.startLearn(action);
                render();
              },
            },
            t('midi.learn'),
          ),
          key ? h('button', { class: 'btn small icon', 'aria-label': t('midi.clear'), onclick: () => (midi.clearAction(action), render()) }, '✕') : null,
        ),
      );
    }
    box.append(table, h('button', { class: 'btn small', onclick: () => (midi.resetDefault(), render()) }, t('midi.resetDefault')));
  };
  let shown = false;
  const offs: (() => void)[] = [];
  const onEvent = () => {
    if (shown && !box.isConnected) return offs.forEach((f) => f());
    render();
  };
  offs.push(midi.on('devices', onEvent), midi.on('learned', onEvent));
  render();
  shown = true;
  return box;
}
