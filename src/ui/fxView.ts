import { h, clear } from './dom';
import { t } from '../i18n';
import { Knob } from './controls';
import { FxUnit, FX_TYPES, FX_BEATS, beatsLabel, type FxType } from '../audio/fx';
import type { AudioEngine } from '../audio/engine';
import type { I18nKey } from '../i18n';

/** Panel Beat FX dla jednego decku. */
export class FxDeckView {
  readonly el: HTMLElement;
  readonly level: Knob;
  private onBtn: HTMLButtonElement;
  private beatsEl: HTMLElement;
  private typeBtns = new Map<FxType, HTMLButtonElement>();

  constructor(
    readonly unit: FxUnit,
    deckIndex: number,
  ) {
    this.onBtn = h('button', { class: 'btn small fx-on', onclick: () => this.toggle() }, 'FX');
    this.beatsEl = h('span', { class: 'fx-beats' });
    this.level = new Knob({ label: t('fx.wet').split(' ')[0].toUpperCase(), value: unit.level, def: 0.5, onChange: (v) => unit.setLevel(v) });
    const types = h('div', { class: 'seg fx-types' });
    for (const ty of FX_TYPES) {
      const b = h('button', { 'aria-pressed': 'false', i18n: `fx.${ty}` as I18nKey, onclick: () => this.setType(ty) });
      this.typeBtns.set(ty, b);
      types.append(b);
    }
    const step = (dir: number) => {
      const i = FX_BEATS.indexOf(unit.beats);
      unit.setBeats(FX_BEATS[Math.max(0, Math.min(FX_BEATS.length - 1, i + dir))]);
      this.render();
    };
    this.el = h(
      'div',
      { class: `fx-deck fx-${deckIndex ? 'b' : 'a'}` },
      h('span', { class: 'fx-letter' }, deckIndex ? 'B' : 'A'),
      this.onBtn,
      types,
      h('div', { class: 'fx-beat-sel', title: t('fx.beats') }, h('button', { class: 'btn small', onclick: () => step(-1) }, '‹'), this.beatsEl, h('button', { class: 'btn small', onclick: () => step(1) }, '›')),
      this.level.el,
    );
    this.render();
  }

  toggle(): void {
    this.unit.setOn(!this.unit.on);
    this.render();
  }

  setType(ty: FxType): void {
    this.unit.setType(ty);
    this.render();
  }

  render(): void {
    this.onBtn.classList.toggle('on', this.unit.on);
    this.beatsEl.textContent = beatsLabel(this.unit.beats);
    this.typeBtns.forEach((b, ty) => b.setAttribute('aria-pressed', String(ty === this.unit.type)));
  }
}

export class FxPanel {
  readonly el: HTMLElement;
  readonly decks: FxDeckView[];
  readonly units: FxUnit[];

  constructor(engine: AudioEngine) {
    this.units = engine.channels.map((ch) => new FxUnit(engine.ctx, ch));
    this.decks = this.units.map((u, i) => new FxDeckView(u, i));
    this.el = h('div', { class: 'fx-panel', 'aria-label': t('fx.title') });
    clear(this.el);
    this.el.append(...this.decks.map((d) => d.el));
    // BPM efektów podąża za tempem decku
    engine.decks.forEach((d, i) => d.on('state', () => this.units[i].setBpm(d.bpm ? d.bpm * (1 + d.tempoPct / 100) : undefined)));
  }
}
