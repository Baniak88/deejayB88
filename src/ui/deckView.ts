import { h, formatTime } from './dom';
import { t } from '../i18n';
import { holdButton, longPressButton, Fader } from './controls';
import { onFrame, setText } from './raf';
import type { Deck } from '../audio/deck';
import type { AudioEngine } from '../audio/engine';
import { HOT_CUES } from '../audio/deck';
import { getSettings, updateSettings } from './settingsStore';
import { chooseFrom } from './modal';
import { camelotColour } from './trackBits';

const HC_LABELS = ['A', 'B', 'C', 'D'];
const LOOP_MIN = 0.25;
const LOOP_MAX = 32;

export interface DeckViewHooks {
  /** Otwiera wybór pliku z urządzenia i ładuje go do decku. */
  openFile(deck: number): void;
  /** Przechodzi do biblioteki, aby wybrać utwór dla decku. */
  openLibrary(deck: number): void;
  /** Pokazuje pokrętło TRIM (ukryte w mikserze na małych ekranach). */
  openTrim(deck: number): void;
}

function loopLabel(beats: number): string {
  if (beats === 0.25) return '1/4';
  if (beats === 0.5) return '1/2';
  return String(beats);
}

/** Widok pojedynczego decku (nagłówek, hot cue, pętla, transport, tempo). */
export class DeckView {
  readonly el: HTMLElement;
  /** Kontener na waveform przeglądowy. */
  readonly overviewHost: HTMLElement;
  readonly tempo: Fader;
  readonly letter: string;
  private title: HTMLElement;
  private artist: HTMLElement;
  private loadCta: HTMLButtonElement;
  private bpmEl: HTMLElement;
  private tempoEl: HTMLButtonElement;
  private keyEl: HTMLElement;
  private timeEl: HTMLElement;
  private playBtn: HTMLButtonElement;
  private cueBtn: HTMLButtonElement;
  private syncBtn: HTMLButtonElement;
  private masterBtn: HTMLButtonElement;
  private keylockBtn: HTMLButtonElement;
  private quantBtn: HTMLButtonElement;
  private rangeBtn: HTMLButtonElement;
  private hcBtns: HTMLButtonElement[] = [];
  private loopBtn: HTMLButtonElement;
  private reloopBtn: HTMLButtonElement;
  private statusEl: HTMLElement;
  private loopSize = 4;
  private analysing = false;

  constructor(
    private deck: Deck,
    private engine: AudioEngine,
    hooks: DeckViewHooks,
  ) {
    const i = deck.index;
    this.letter = i === 0 ? 'A' : 'B';
    deck.range = getSettings().tempoRange;
    deck.quantize = getSettings().quantize;

    // ---------- Nagłówek ----------
    this.title = h('div', { class: 'deck-title' });
    this.artist = h('div', { class: 'deck-artist' });
    this.statusEl = h('span', { class: 'deck-status' });
    this.loadCta = h('button', { class: 'btn deck-load', onclick: () => hooks.openLibrary(i) }, `＋ ${t('deck.empty')}`);
    this.bpmEl = h('div', { class: 'deck-bpm-val' }, '—');
    this.tempoEl = h(
      'button',
      {
        class: 'deck-tempo-val',
        i18nTitle: 'deck.tempoReset',
        onclick: () => {
          if (deck.sync) engine.setSync(i, false);
          deck.setTempo(0);
        },
      },
      '0.00%',
    );
    this.keyEl = h('span', { class: 'deck-key' });
    this.timeEl = h('div', { class: 'deck-remain' }, '-0:00.0');
    this.overviewHost = h('div', { class: 'deck-overview' });

    const menu = async () => {
      type A = 'lib' | 'file' | 'trim' | 'eject';
      const a = await chooseFrom<A>(`${t(i ? 'deck.b' : 'deck.a')}`, [
        { label: `♫ ${t('tab.library')}`, value: 'lib' },
        { label: `＋ ${t('library.importFiles')}`, value: 'file' },
        { label: `◐ ${t('mixer.trim')}`, value: 'trim' },
        { label: `⏏ ${t('deck.eject')}`, value: 'eject' },
      ]);
      if (a === 'lib') hooks.openLibrary(i);
      else if (a === 'file') hooks.openFile(i);
      else if (a === 'trim') hooks.openTrim(i);
      else if (a === 'eject') deck.eject();
    };

    // ---------- Transport ----------
    this.cueBtn = holdButton({ class: 'btn transport cue', 'aria-label': t('deck.cue') }, 'CUE', () => deck.cueDown(), () => deck.cueUp());
    this.playBtn = h(
      'button',
      { class: 'btn transport play', i18nTitle: 'deck.play', onclick: () => deck.togglePlay() },
      h('span', { class: 'play-icon', 'aria-hidden': 'true' }),
    );
    this.syncBtn = h('button', { class: 'btn tgl sync', onclick: () => engine.setSync(i, !deck.sync) }, 'SYNC');
    this.masterBtn = h('button', { class: 'btn tgl master', onclick: () => engine.setMaster(engine.master === i ? null : i) }, 'MASTER');
    this.keylockBtn = h('button', { class: 'btn tgl keylock', i18nTitle: 'deck.keylock', onclick: () => deck.setKeylock(!deck.keylock) }, 'KEY');
    this.quantBtn = h(
      'button',
      {
        class: 'btn tgl quant',
        i18nTitle: 'deck.quantize',
        onclick: () => {
          deck.setQuantize(!deck.quantize);
          updateSettings({ quantize: deck.quantize });
        },
      },
      'Q',
    );

    // ---------- Hot cue ----------
    const hc = h('div', { class: 'hotcues', i18nTitle: 'deck.hotcueHint' });
    for (let k = 0; k < HOT_CUES; k++) {
      const b = longPressButton({ class: `btn hc hc-${k + 1}` }, HC_LABELS[k], () => deck.hotCue(k), () => deck.clearHotCue(k));
      this.hcBtns.push(b);
      hc.append(b);
    }

    // ---------- Pętla: ½ | LOOP n | ×2 | reloop ----------
    const resize = (f: number) => {
      if (deck.loop?.active) deck.loopResize(f);
      else this.loopSize = Math.min(LOOP_MAX, Math.max(LOOP_MIN, this.loopSize * f));
      this.renderState();
    };
    this.loopBtn = h(
      'button',
      {
        class: 'btn loop-main',
        i18nTitle: 'deck.autoLoop',
        onclick: () => {
          if (deck.loop?.active) deck.loopExit();
          else deck.loopBeats(this.loopSize);
        },
      },
    );
    this.reloopBtn = h('button', { class: 'btn loop-side', i18nTitle: 'deck.reloop', onclick: () => deck.reloop() }, '⟲');
    const loops = h(
      'div',
      { class: 'loopbar' },
      h('button', { class: 'btn loop-side', i18nTitle: 'deck.loopHalve', onclick: () => resize(0.5) }, '½'),
      this.loopBtn,
      h('button', { class: 'btn loop-side', i18nTitle: 'deck.loopDouble', onclick: () => resize(2) }, '×2'),
      this.reloopBtn,
    );

    // ---------- Tempo ----------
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
        class: 'btn tempo-btn range',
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
      this.tempoEl,
      h(
        'div',
        { class: 'nudge' },
        holdButton({ class: 'btn tempo-btn', i18nTitle: 'deck.nudgeBack' }, '−', () => deck.setNudge(-nudgeAmt), () => deck.setNudge(0)),
        holdButton({ class: 'btn tempo-btn', i18nTitle: 'deck.nudgeFwd' }, '+', () => deck.setNudge(nudgeAmt), () => deck.setNudge(0)),
      ),
    );

    this.el = h(
      'section',
      { class: `deck deck-${this.letter.toLowerCase()}`, dataset: { deck: String(i) } },
      h(
        'div',
        { class: 'deck-head' },
        h('div', { class: 'deck-letter' }, this.letter),
        h('div', { class: 'deck-info' }, this.title, h('div', { class: 'deck-sub' }, this.artist, this.statusEl), this.loadCta),
        h('button', { class: 'btn deck-menu', 'aria-label': '⋯', onclick: () => void menu() }, '⋯'),
        h('div', { class: 'deck-readout' }, this.bpmEl, h('span', { class: 'deck-bpm-unit' }, 'BPM'), this.keyEl),
        h('div', { class: 'deck-timebox' }, this.timeEl),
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
            h('div', { class: 'deck-toggles' }, this.syncBtn, this.masterBtn, h('div', { class: 'tgl-pair' }, this.keylockBtn, this.quantBtn)),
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

  setAnalysing(on: boolean): void {
    this.analysing = on;
    this.renderState();
  }

  private renderTrack(): void {
    const tr = this.deck.track;
    setText(this.title, tr ? tr.title : '');
    setText(this.artist, tr ? tr.artist : '');
    setText(this.keyEl, tr?.camelot ?? '');
    this.keyEl.style.color = camelotColour(tr?.camelot);
    this.keyEl.hidden = !tr?.camelot;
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
    const active = !!lp?.active;
    if (active && lp?.beats) this.loopSize = lp.beats;
    this.loopBtn.classList.toggle('on', active);
    setText(this.loopBtn, `${t('deck.loop').toUpperCase()} ${loopLabel(active && lp?.beats ? lp.beats : this.loopSize)}`);
    this.reloopBtn.disabled = !lp || active;
    setText(this.statusEl, d.loading ? t('deck.loading') : this.analysing ? t('deck.analysing') : '');
    const pct = d.tempoPct;
    setText(this.tempoEl, `${pct >= 0 ? '+' : ''}${pct.toFixed(Math.abs(pct) >= 10 ? 0 : 1)}%`);
    this.tempoEl.classList.toggle('changed', Math.abs(pct) > 0.001);
    this.renderTrack();
  }

  private frame(): void {
    const d = this.deck;
    const pos = d.position;
    setText(this.timeEl, d.track ? `-${formatTime(d.duration - pos, true)}` : '');
    const bpm = d.bpm ? d.bpm * d.rate : undefined;
    setText(this.bpmEl, bpm ? bpm.toFixed(1) : '—');
    const now = performance.now();
    const cue = d.track?.cuePoint ?? 0;
    this.cueBtn.classList.toggle('blink', !!d.track && !d.playing && Math.abs(pos - cue) > 0.02 && Math.floor(now / 400) % 2 === 0);
    this.playBtn.classList.toggle('blink', !!d.track && !d.playing && Math.floor(now / 500) % 2 === 0);
    this.el.classList.toggle('ending', d.playing && d.duration - pos < 30 && d.duration > 0);
  }
}
