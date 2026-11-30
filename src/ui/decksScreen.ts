import { h } from './dom';
import { DeckView, type DeckViewHooks } from './deckView';
import { MixerView } from './mixerView';
import type { AudioEngine } from '../audio/engine';

/** Ekran decków: waveformy na górze, decki po bokach, mikser na środku. */
export class DecksScreen {
  readonly el: HTMLElement;
  readonly waveHost: HTMLElement;
  readonly deckViews: DeckView[];
  readonly mixer: MixerView;

  constructor(engine: AudioEngine, hooks: DeckViewHooks) {
    this.deckViews = engine.decks.map((d) => new DeckView(d, engine, hooks));
    this.mixer = new MixerView(engine);
    this.waveHost = h('div', { class: 'waves' });
    this.el = h(
      'div',
      { class: 'decks-screen' },
      this.waveHost,
      h('div', { class: 'decks-row' }, this.deckViews[0].el, this.mixer.el, this.deckViews[1].el),
    );
  }
}
