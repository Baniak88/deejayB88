import { h, toast } from './dom';
import { t, type I18nKey } from '../i18n';
import { Knob, Fader, LevelMeter } from './controls';
import { onFrame } from './raf';
import { cueOutputSupported, type AudioEngine } from '../audio/engine';
import { getSettings, updateSettings } from './settingsStore';
import type { XfCurve } from '../audio/mixerMath';

const pctFmt = (v: number) => `${Math.round((v - 0.5) * 200)}`;

/** Elementy sterujące miksera dostępne dla MIDI. */
export interface MixerControls {
  trim: Knob[];
  eq: Knob[][]; // [deck][0 low,1 mid,2 high]
  filter: Knob[];
  faders: Fader[];
  crossfader: Fader;
  master: Knob;
  killBtns: HTMLButtonElement[][];
  cueBtns: HTMLButtonElement[];
}

export class MixerView {
  readonly el: HTMLElement;
  readonly controls: MixerControls;
  private meters: LevelMeter[] = [];
  private masterMeters: LevelMeter[] = [];
  private cueOn = [false, false];

  constructor(private engine: AudioEngine) {
    const controls: MixerControls = {
      trim: [],
      eq: [],
      filter: [],
      faders: [],
      crossfader: null as unknown as Fader,
      master: null as unknown as Knob,
      killBtns: [],
      cueBtns: [],
    };
    this.controls = controls;
    const strips: HTMLElement[] = [];
    for (let i = 0; i < 2; i++) strips.push(this.strip(i));

    const master = new Knob({ label: t('mixer.master'), value: 0.85, def: 0.85, onChange: (v) => engine.setMasterVolume(v), className: 'master-knob' });
    controls.master = master;
    this.masterMeters = [new LevelMeter('master'), new LevelMeter('master')];

    let cueSection: HTMLElement | null = null;
    if (cueOutputSupported) {
      cueSection = h(
        'div',
        { class: 'cue-section' },
        new Knob({ label: '🎧 MIX', bipolar: false, value: 0, def: 0, onChange: (v) => engine.setCueMix(v) }).el,
        new Knob({ label: '🎧 VOL', value: 0.8, def: 0.8, onChange: (v) => engine.setCueVolume(v) }).el,
      );
    }

    const xf = new Fader({
      orientation: 'horizontal',
      min: 0,
      max: 1,
      def: 0.5,
      value: 0.5,
      centreDetent: true,
      label: t('mixer.crossfader'),
      className: 'crossfader',
      onChange: (v) => engine.setCrossfader(v),
    });
    controls.crossfader = xf;
    // Krzywa crossfadera – jeden przycisk przełączający (oszczędza miejsce na telefonie)
    const CURVES: XfCurve[] = ['smooth', 'linear', 'sharp'];
    const glyph: Record<XfCurve, string> = { smooth: '◠', linear: '╱', sharp: '⊓' };
    const names: Record<XfCurve, I18nKey> = { smooth: 'mixer.curveSmooth', linear: 'mixer.curveLinear', sharp: 'mixer.curveSharp' };
    const curveSel = h('button', { class: 'btn curve-btn' });
    const showCurve = (c: XfCurve) => {
      curveSel.textContent = glyph[c];
      curveSel.title = `${t('mixer.curve')}: ${t(names[c])}`;
      curveSel.setAttribute('aria-label', curveSel.title);
    };
    curveSel.addEventListener('click', () => {
      const c = CURVES[(CURVES.indexOf(engine.crossfaderCurve) + 1) % CURVES.length];
      engine.setCrossfaderCurve(c);
      updateSettings({ crossfaderCurve: c });
      showCurve(c);
      toast(`${t('mixer.curve')}: ${t(names[c])}`);
    });
    const curve = getSettings().crossfaderCurve;
    engine.setCrossfaderCurve(curve);
    showCurve(curve);

    this.el = h(
      'section',
      { class: 'mixer', 'aria-label': t('mixer.title') },
      h(
        'div',
        { class: 'mixer-top' },
        strips[0],
        h(
          'div',
          { class: 'mixer-centre' },
          master.el,
          h('div', { class: 'master-meters' }, this.masterMeters[0].el, this.masterMeters[1].el),
          cueSection,
        ),
        strips[1],
      ),
      h('div', { class: 'xf-row' }, h('span', { class: 'xf-label a' }, 'A'), xf.el, h('span', { class: 'xf-label b' }, 'B'), curveSel),
    );

    onFrame(() => {
      for (let i = 0; i < 2; i++) this.meters[i].draw(engine.channels[i].level());
      const [l, r] = engine.masterLevels();
      this.masterMeters[0].draw(l);
      this.masterMeters[1].draw(r);
    });
  }

  private strip(i: number): HTMLElement {
    const ch = this.engine.channels[i];
    const c = this.controls;
    const trim = new Knob({ label: t('mixer.trim'), bipolar: true, value: 0.5, def: 0.5, onChange: (v) => ch.setTrim(v), format: pctFmt });
    c.trim[i] = trim;
    const bands: Knob[] = [];
    const kills: HTMLButtonElement[] = [];
    const rows: HTMLElement[] = [];
    const names = [t('mixer.low'), t('mixer.mid'), t('mixer.high')];
    for (const band of [2, 1, 0]) {
      // Etykieta pod pokrętłem jest jednocześnie przyciskiem KILL (dotknięcie wycina pasmo)
      const k = new Knob({ bipolar: true, value: 0.5, def: 0.5, label: '', onChange: (v) => ch.setEq(band, v), className: 'eq' });
      bands[band] = k;
      const kill = h(
        'button',
        {
          class: 'btn kill',
          title: `${t('mixer.kill')} ${names[band]}`,
          'aria-pressed': 'false',
          onclick: () => {
            const on = !ch.isKilled(band);
            ch.setKill(band, on);
            kill.classList.toggle('on', on);
            kill.setAttribute('aria-pressed', String(on));
          },
        },
        names[band],
      );
      kills[band] = kill;
      rows.push(h('div', { class: 'eq-row' }, k.el, kill));
    }
    c.eq[i] = bands;
    c.killBtns[i] = kills;
    const filter = new Knob({ label: t('mixer.filter'), bipolar: true, min: -1, max: 1, value: 0, def: 0, onChange: (v) => ch.setFilter(v), className: 'filter' });
    c.filter[i] = filter;
    const fader = new Fader({ orientation: 'vertical', min: 0, max: 1, value: 0.8, def: 0.8, label: t('mixer.volume'), className: 'ch-fader', onChange: (v) => ch.setFader(v) });
    c.faders[i] = fader;
    const meter = new LevelMeter();
    this.meters[i] = meter;
    let cueBtn: HTMLButtonElement | null = null;
    if (cueOutputSupported) {
      cueBtn = h(
        'button',
        {
          class: 'btn small cue-btn',
          i18nTitle: 'mixer.cueHint',
          onclick: () => {
            this.cueOn[i] = !this.cueOn[i];
            ch.setCue(this.cueOn[i]);
            cueBtn!.classList.toggle('on', this.cueOn[i]);
          },
        },
        '🎧',
      );
      c.cueBtns[i] = cueBtn;
    }
    const letter = i === 0 ? 'a' : 'b';
    return h(
      'div',
      { class: `strip strip-${letter}` },
      h('div', { class: 'strip-knobs' }, h('div', { class: 'trim-row' }, trim.el), ...rows),
      h('div', { class: 'strip-fader' }, filter.el, h('div', { class: 'fader-meter' }, fader.el, meter.el), cueBtn),
    );
  }
}
