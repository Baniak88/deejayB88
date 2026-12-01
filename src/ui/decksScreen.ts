import { h } from './dom';
import { t } from '../i18n';
import { openModal } from './modal';
import { Knob } from './controls';
import { DeckView, type DeckViewHooks } from './deckView';
import { MixerView } from './mixerView';
import { ZoomedWaveform, OverviewWaveform } from './waveformView';
import type { AudioEngine } from '../audio/engine';
import type { WaveformData } from '../types';

/** Ekran decków: waveformy na górze, decki po bokach, mikser na środku. */
export class DecksScreen {
  readonly el: HTMLElement;
  readonly waveHost: HTMLElement;
  readonly deckViews: DeckView[];
  readonly mixer: MixerView;
  readonly zoomed: ZoomedWaveform[];
  readonly overviews: OverviewWaveform[];
  /** Kontener na panel efektów (etap FX). */
  readonly fxHost: HTMLElement;

  constructor(engine: AudioEngine, hooks: Omit<DeckViewHooks, 'openTrim'>) {
    const openTrim = (i: number) => {
      const main = this.mixer.controls.trim[i];
      const k = new Knob({
        label: t('mixer.trim'),
        bipolar: true,
        value: main.value,
        def: 0.5,
        className: 'big-knob',
        format: (v) => `${((v - 0.5) * 24).toFixed(1)} dB`,
        onChange: (v) => main.set(v, true),
      });
      openModal(`${t(i ? 'deck.b' : 'deck.a')} · ${t('mixer.trim')}`, h('div', { class: 'trim-modal' }, k.el));
    };
    this.deckViews = engine.decks.map((d) => new DeckView(d, engine, { ...hooks, openTrim }));
    this.mixer = new MixerView(engine);
    this.zoomed = engine.decks.map((d) => new ZoomedWaveform(d));
    this.overviews = engine.decks.map((d, i) => new OverviewWaveform(d, this.deckViews[i].overviewHost));
    this.waveHost = h(
      'div',
      { class: 'waves' },
      h('div', { class: 'waves-stack' }, this.zoomed[0].el, this.zoomed[1].el),
      h(
        'div',
        { class: 'zoom-btns' },
        h('button', { class: 'btn small icon', i18nTitle: 'deck.zoomIn', onclick: () => ZoomedWaveform.zoom(0.7) }, '+'),
        h('button', { class: 'btn small icon', i18nTitle: 'deck.zoomOut', onclick: () => ZoomedWaveform.zoom(1.4) }, '−'),
      ),
    );
    this.fxHost = h('div', { class: 'fx-host' });
    this.el = h(
      'div',
      { class: 'decks-screen' },
      this.waveHost,
      h('div', { class: 'decks-row' }, this.deckViews[0].el, this.mixer.el, this.deckViews[1].el),
      this.fxHost,
    );
  }

  setWaveform(deck: number, wf: WaveformData | null): void {
    this.zoomed[deck].setWaveform(wf);
    this.overviews[deck].setWaveform(wf);
  }

  setAnalysing(deck: number, on: boolean): void {
    this.deckViews[deck].setAnalysing(on);
  }
}
