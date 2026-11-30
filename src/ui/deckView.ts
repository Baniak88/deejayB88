import { h } from './dom';
import { t } from '../i18n';
import { holdButton, longPressButton, Fader } from './controls';
import { onFrame, setText } from './raf';
import type { Deck } from '../audio/deck';
import type { AudioEngine } from '../audio/engine';
import { HOT_CUES } from '../audio/deck';
import { formatTime } from './dom';
import { getSettings, updateSettings } from './settingsStore';

const LOOP_SIZES = [1, 2, 4, 8, 16];
const HC_LABELS = ['A', 'B', 'C', 'D'];

export interface DeckViewHooks {
  /** Otwiera wybór pliku i ładuje go do decku. */
  openFile(deck: number): void;
}

/** Widok pojedynczego decku (transport, hot cue, pętle, tempo). */
export class DeckView {
  readonly el: HTMLElement;
  /** Kontener na waveform przeglądowy (etap analizy). */
  readonly overviewHost: HTMLElement;
  private title: HTMLElement;
  private artist: HTMLElement;
  private bpmEl: HTMLElement;
  private tempoEl: HTMLElement;
  private keyEl: HTMLElement;
  private timeEl: HTMLElement;
  private elapsedEl: HTMLElement;
  private playBtn: HTMLButtonElement;
  private cueBtn: HTMLButtonElement;
  private syncBtn: HTMLButtonElement;
  private masterBtn: HTMLButtonElement;
  private keylockBtn: HTMLButtonElement;
  private quantBtn: HTMLButtonElement;
  private rangeBtn: HTMLButtonElement;
  private hcBtns: HTMLButtonElement[] = [];
  private loopBtns: HTMLButtonElement[] = [];
  private loopExitBtn: HTMLButtonElement;
  readonly tempo: Fader;
  private statusEl: HTMLElement;
  readonly letter: string;

  constructor(
    private deck: Deck,
    private engine: AudioEngine,
    hooks: DeckViewHooks,
  ) {
    const i = deck.index;
    this.letter = i === 0 ? 'A' : 'B';
    deck.range = getSettings().tempoRange;
    deck.quantize = getSettings().quantize;

    this.title = h('div', { class: 'deck-title' });
    this.artist = h('div', { class: 'deck-artist' });
    this.statusEl = h('div', { class: 'deck-status' });
    this.bpmEl = h('div', { class: 'deck-bpm-val' }, '—');
    this.tempoEl = h('div', { class: 'deck-tempo-val' }, '0.00%');
    this.keyEl = h('div', { class: 'deck-key' }, '');
    this.timeEl = h('div', { class: 'deck-remain' }, '-0:00.0');
    this.elapsedEl = h('div', { class: 'deck-elapsed' }, '0:00.0');
    this.overviewHost = h('div', { class: 'deck-overview' });

    // Transport
    this.cueBtn = holdButton({ class: 'btn transport cue', 'aria-label': t('deck.cue') }, 'CUE', () => deck.cueDown(), () => deck.cueUp());
    this.playBtn = h('button', { class: 'btn transport play', i18nTitle: 'deck.play', onclick: () => deck.togglePlay() }, '▶︎❚❚');
    this.syncBtn = h('button', { class: 'btn small sync', onclick: () => engine.setSync(i, !deck.sync) }, 'SYNC');
    this.masterBtn = h(
      'button',
      { class: 'btn small master', onclick: () => engine.setMaster(engine.master === i ? null : i) },
      'MASTER',
    );
    this.keylockBtn = h('button', { class: 'btn small keylock', i18nTitle: 'deck.keylock', onclick: () => deck.setKeylock(!deck.keylock) }, '♪ KEY');
    this.quantBtn = h(
      'button',
      {
        class: 'btn small quant',
        i18nTitle: 'deck.quantize',
        onclick: () => {
          deck.setQuantize(!deck.quantize);
          updateSettings({ quantize: deck.quantize });
        },
      },
      'Q',
    );

    // Hot cue
    const hc = h('div', { class: 'hotcues', i18nTitle: 'deck.hotcueHint' });
    for (let k = 0; k < HOT_CUES; k++) {
      const b = longPressButton(
        { class: `btn hc hc-${k + 1}` },
        HC_LABELS[k],
        () => deck.hotCue(k),
        () => deck.clearHotCue(k),
      );
      this.hcBtns.push(b);
      hc.append(b);
    }

    // Pętle
    const loops = h('div', { class: 'loops' });
    for (const n of LOOP_SIZES) {
      const b = h('button', { class: 'btn small loop', onclick: () => deck.loopBeats(n) }, String(n));
      this.loopBtns.push(b);
      loops.append(b);
    }
    this.loopExitBtn = h(
      'button',
      {
        class: 'btn small loop-exit',
        i18nTitle: 'deck.loopExit',
        onclick: () => (deck.loop?.active ? deck.loopExit() : deck.reloop()),
      },
      '⟲',
    );
    loops.append(
      h('button', { class: 'btn small', i18nTitle: 'deck.loopHalve', onclick: () => deck.loopResize(0.5) }, '½'),
      h('button', { class: 'btn small', i18nTitle: 'deck.loopDouble', onclick: () => deck.loopResize(2) }, '×2'),
      this.loopExitBtn,
    );

    // Tempo
    this.tempo = new Fader({
      orientation: 'vertical',
      invert: true,
      centreDetent: true,
      min: -1,
      max: 1,
      def: 0,
      value: 0,
      label: t('deck.tempoRange'),
      className: 'tempo-fader',
      onChange: (v) => {
        if (deck.sync) engine.setSync(i, false);
        deck.setTempo(v * deck.range);
      },
    });
    this.rangeBtn = h(
      'button',
      {
        class: 'btn small range',
        i18nTitle: 'deck.tempoRange',
        onclick: () => {
          const next = deck.range === 8 ? 16 : deck.range === 16 ? 50 : 8;
          deck.setRange(next);
          updateSettings({ tempoRange: next });
        },
      },
      '±8',
    );
    const nudgeAmt = 0.04;
    const tempoCol = h(
      'div',
      { class: 'deck-tempo' },
      this.rangeBtn,
      this.tempo.el,
      h(
        'div',
        { class: 'nudge' },
        holdButton({ class: 'btn small', i18nTitle: 'deck.nudgeBack' }, '−', () => deck.setNudge(-nudgeAmt), () => deck.setNudge(0)),
        holdButton({ class: 'btn small', i18nTitle: 'deck.nudgeFwd' }, '+', () => deck.setNudge(nudgeAmt), () => deck.setNudge(0)),
      ),
      h(
        'button',
        {
          class: 'btn small',
          i18nTitle: 'deck.tempoReset',
          onclick: () => {
            if (deck.sync) engine.setSync(i, false);
            deck.setTempo(0);
          },
        },
        '0',
      ),
    );

    this.el = h(
      'section',
      { class: `deck deck-${this.letter.toLowerCase()}`, dataset: { deck: String(i) } },
      h(
        'div',
        { class: 'deck-head' },
        h('div', { class: 'deck-letter' }, this.letter),
        h('div', { class: 'deck-info' }, this.title, this.artist, this.statusEl),
        h('div', { class: 'deck-bpm' }, this.bpmEl, this.tempoEl),
        h('div', { class: 'deck-meta' }, this.keyEl, this.elapsedEl, this.timeEl),
        h(
          'div',
          { class: 'deck-head-actions' },
          h('button', { class: 'btn small icon', i18nTitle: 'library.importFiles', onclick: () => hooks.openFile(i) }, '＋'),
          h('button', { class: 'btn small icon', i18nTitle: 'deck.eject', onclick: () => deck.eject() }, '⏏'),
        ),
      ),
      this.overviewHost,
      h(
        'div',
        { class: 'deck-body' },
        h(
          'div',
          { class: 'deck-main' },
          hc,
          loops,
          h(
            'div',
            { class: 'transport-row' },
            this.cueBtn,
            this.playBtn,
            h('div', { class: 'deck-toggles' }, this.syncBtn, this.masterBtn, this.keylockBtn, this.quantBtn),
          ),
        ),
        tempoCol,
      ),
    );

    deck.on('state', () => this.renderState());
    deck.on('track', () => this.renderTrack());
    engine.on('master', () => this.renderState());
    this.renderTrack();
    this.renderState();
    onFrame(() => this.frame());
  }

  private analysing = false;
  setAnalysing(on: boolean): void {
    this.analysing = on;
    this.renderState();
  }

  private renderTrack(): void {
    const tr = this.deck.track;
    setText(this.title, tr ? tr.title : t('deck.empty'));
    setText(this.artist, tr ? tr.artist : '');
    setText(this.keyEl, tr?.camelot ? `${tr.camelot} · ${tr.key ?? ''}` : '');
    this.el.classList.toggle('empty', !tr);
  }

  private renderState(): void {
    const d = this.deck;
    this.playBtn.classList.toggle('on', d.playing);
    this.syncBtn.classList.toggle('on', d.sync);
    this.masterBtn.classList.toggle('on', this.engine.master === d.index);
    this.keylockBtn.classList.toggle('on', d.keylock);
    this.quantBtn.classList.toggle('on', d.quantize);
    setText(this.rangeBtn, `±${d.range}`);
    this.tempo.set(Math.max(-1, Math.min(1, d.tempoPct / d.range)));
    const tr = d.track;
    this.hcBtns.forEach((b, k) => b.classList.toggle('set', tr?.hotCues[k] != null));
    const lp = d.loop;
    this.loopBtns.forEach((b, k) => b.classList.toggle('on', !!lp?.active && lp.beats === LOOP_SIZES[k]));
    this.loopExitBtn.classList.toggle('on', !!lp?.active);
    this.loopExitBtn.disabled = !lp;
    setText(this.statusEl, d.loading ? t('deck.loading') : this.analysing ? t('deck.analysing') : '');
    const pct = d.tempoPct;
    setText(this.tempoEl, `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`);
    this.renderTrack();
  }

  private frame(): void {
    const d = this.deck;
    const pos = d.position;
    setText(this.timeEl, `-${formatTime(d.duration - pos, true)}`);
    setText(this.elapsedEl, formatTime(pos, true));
    const bpm = d.bpm ? d.bpm * d.rate : undefined;
    setText(this.bpmEl, bpm ? bpm.toFixed(2) : '—');
    // Miganie CUE gdy pauza poza punktem cue (jak w CDJ)
    const cue = d.track?.cuePoint ?? 0;
    const blink = !!d.track && !d.playing && Math.abs(pos - cue) > 0.02 && Math.floor(performance.now() / 400) % 2 === 0;
    this.cueBtn.classList.toggle('blink', blink);
    // Pulsowanie PLAY przy pauzie
    this.playBtn.classList.toggle('blink', !!d.track && !d.playing && Math.floor(performance.now() / 500) % 2 === 0);
    // Ostrzeżenie o końcu utworu
    this.el.classList.toggle('ending', d.playing && d.duration - pos < 30 && d.duration > 0);
  }
}
