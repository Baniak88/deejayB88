import type { AudioEngine } from '../audio/engine';
import type { DecksScreen } from './decksScreen';
import type { FxPanel } from './fxView';
import { relativeValue, type MidiEvent } from '../midi/mapping';

/** Wykonuje akcje przypisane do kontrolera MIDI, utrzymując UI w synchronizacji. */
export function createActionDispatcher(engine: AudioEngine, screen: DecksScreen, fx: FxPanel) {
  const mix = screen.mixer.controls;
  let jogTimer = [0, 0];
  return (action: string, e: MidiEvent) => {
    const [scope, name] = action.split('.');
    const n = e.value / 127;
    if (scope === 'g') {
      if (name === 'crossfader') mix.crossfader.setNormalized(n);
      if (name === 'master') mix.master.setNormalized(n);
      return;
    }
    const i = scope === 'a' ? 0 : 1;
    const deck = engine.decks[i];
    const press = e.kind === 'note' ? e.on : e.value > 63;
    switch (name) {
      case 'play':
        if (press) deck.togglePlay();
        break;
      case 'cue':
        if (press) deck.cueDown();
        else deck.cueUp();
        break;
      case 'sync':
        if (press) engine.setSync(i, !deck.sync);
        break;
      case 'master':
        if (press) engine.setMaster(engine.master === i ? null : i);
        break;
      case 'keylock':
        if (press) deck.setKeylock(!deck.keylock);
        break;
      case 'hc1':
      case 'hc2':
      case 'hc3':
      case 'hc4':
        if (press) deck.hotCue(Number(name[2]) - 1);
        break;
      case 'loop4':
        if (press) deck.loopBeats(4);
        break;
      case 'loopExit':
        if (press) (deck.loop?.active ? deck.loopExit() : deck.reloop());
        break;
      case 'nudgeBack':
        deck.setNudge(press ? -0.04 : 0);
        break;
      case 'nudgeFwd':
        deck.setNudge(press ? 0.04 : 0);
        break;
      case 'tempo':
        screen.deckViews[i].tempo.setNormalized(n);
        break;
      case 'jog': {
        const d = relativeValue(e.value);
        if (deck.playing) {
          deck.setNudge(Math.max(-0.5, Math.min(0.5, d * 0.02)));
          clearTimeout(jogTimer[i]);
          jogTimer[i] = window.setTimeout(() => deck.setNudge(0), 80);
        } else deck.scrub(d * 0.01);
        break;
      }
      case 'trim':
        mix.trim[i].setNormalized(n);
        break;
      case 'eqHigh':
        mix.eq[i][2].setNormalized(n);
        break;
      case 'eqMid':
        mix.eq[i][1].setNormalized(n);
        break;
      case 'eqLow':
        mix.eq[i][0].setNormalized(n);
        break;
      case 'filter':
        mix.filter[i].setNormalized(n);
        break;
      case 'volume':
        mix.faders[i].setNormalized(n);
        break;
      case 'fxOn':
        if (press) fx.decks[i].toggle();
        break;
      case 'fxLevel':
        fx.decks[i].level.setNormalized(n);
        break;
    }
  };
}
