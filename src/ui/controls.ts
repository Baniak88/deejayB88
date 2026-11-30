import { h } from './dom';

interface ControlOpts {
  min?: number;
  max?: number;
  value?: number;
  def?: number;
  label?: string;
  bipolar?: boolean;
  className?: string;
  onChange: (v: number) => void;
  format?: (v: number) => string;
}

/** Rozpoznaje podwójne dotknięcie (reset do wartości domyślnej). */
function doubleTap(el: HTMLElement, fn: () => void): void {
  let last = 0;
  el.addEventListener('pointerdown', () => {
    const now = performance.now();
    if (now - last < 300) fn();
    last = now;
  });
}

/** Obrotowe pokrętło: przeciąganie w pionie (lub poziomie), podwójne dotknięcie = reset. */
export class Knob {
  readonly el: HTMLElement;
  private arc: SVGPathElement;
  private dot: SVGLineElement;
  private valueEl: HTMLElement;
  private v: number;
  private min: number;
  private max: number;
  private def: number;

  constructor(private o: ControlOpts) {
    this.min = o.min ?? 0;
    this.max = o.max ?? 1;
    this.def = o.def ?? (o.bipolar ? (this.min + this.max) / 2 : this.min);
    this.v = o.value ?? this.def;
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 40 40');
    const track = document.createElementNS(ns, 'path');
    track.setAttribute('d', this.arcPath(0, 1));
    track.setAttribute('class', 'knob-track');
    this.arc = document.createElementNS(ns, 'path');
    this.arc.setAttribute('class', 'knob-arc');
    const cap = document.createElementNS(ns, 'circle');
    cap.setAttribute('cx', '20');
    cap.setAttribute('cy', '20');
    cap.setAttribute('r', '12');
    cap.setAttribute('class', 'knob-cap');
    this.dot = document.createElementNS(ns, 'line');
    this.dot.setAttribute('class', 'knob-dot');
    svg.append(track, this.arc, cap, this.dot);
    this.valueEl = h('span', { class: 'knob-value' });
    this.el = h(
      'div',
      { class: `knob ${o.className ?? ''}`, role: 'slider', tabindex: 0, 'aria-label': o.label ?? '' },
      svg,
      o.label ? h('span', { class: 'knob-label' }, o.label) : null,
      this.valueEl,
    );
    this.bind();
    this.render();
  }

  private arcPath(a: number, b: number): string {
    const start = -135 + a * 270;
    const end = -135 + b * 270;
    const p = (deg: number) => {
      const r = ((deg - 90) * Math.PI) / 180;
      return `${20 + 16 * Math.cos(r)} ${20 + 16 * Math.sin(r)}`;
    };
    const large = end - start > 180 ? 1 : 0;
    return `M ${p(start)} A 16 16 0 ${large} 1 ${p(end)}`;
  }

  private norm(v = this.v): number {
    return (v - this.min) / (this.max - this.min);
  }

  private bind(): void {
    let startY = 0;
    let startX = 0;
    let startV = 0;
    let id: number | null = null;
    this.el.addEventListener('pointerdown', (e) => {
      id = e.pointerId;
      this.el.setPointerCapture(e.pointerId);
      startY = e.clientY;
      startX = e.clientX;
      startV = this.norm();
      this.el.classList.add('active');
      e.preventDefault();
    });
    this.el.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      const d = (startY - e.clientY + (e.clientX - startX)) / 160;
      this.setNorm(startV + d, true);
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = null;
      this.el.classList.remove('active');
    };
    this.el.addEventListener('pointerup', end);
    this.el.addEventListener('pointercancel', end);
    this.el.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.setNorm(this.norm() - Math.sign(e.deltaY) * 0.03, true);
      },
      { passive: false },
    );
    this.el.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowUp' || e.key === 'ArrowRight') this.setNorm(this.norm() + 0.02, true);
      if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') this.setNorm(this.norm() - 0.02, true);
    });
    doubleTap(this.el, () => this.set(this.def, true));
  }

  private setNorm(n: number, notify: boolean): void {
    n = Math.min(1, Math.max(0, n));
    // „Zatrzask” na środku dla pokręteł bipolarnych
    if (this.o.bipolar && Math.abs(n - 0.5) < 0.025) n = 0.5;
    this.set(this.min + n * (this.max - this.min), notify);
  }

  set(v: number, notify = false): void {
    this.v = Math.min(this.max, Math.max(this.min, v));
    this.render();
    if (notify) this.o.onChange(this.v);
  }

  /** Ustawienie z wartości znormalizowanej 0..1 (MIDI). */
  setNormalized(n: number): void {
    this.setNorm(n, true);
  }

  get value(): number {
    return this.v;
  }

  private render(): void {
    const n = this.norm();
    const from = this.o.bipolar ? Math.min(0.5, n) : 0;
    const to = this.o.bipolar ? Math.max(0.5, n) : n;
    this.arc.setAttribute('d', to - from < 0.004 ? '' : this.arcPath(from, to));
    const deg = -135 + n * 270;
    const r = ((deg - 90) * Math.PI) / 180;
    this.dot.setAttribute('x1', String(20 + 4 * Math.cos(r)));
    this.dot.setAttribute('y1', String(20 + 4 * Math.sin(r)));
    this.dot.setAttribute('x2', String(20 + 11 * Math.cos(r)));
    this.dot.setAttribute('y2', String(20 + 11 * Math.sin(r)));
    this.el.setAttribute('aria-valuenow', this.v.toFixed(2));
    this.valueEl.textContent = this.o.format ? this.o.format(this.v) : '';
  }
}

interface FaderOpts extends ControlOpts {
  orientation?: 'vertical' | 'horizontal';
  /** Dla pionowego: true = wartość maksymalna na dole (jak suwak tempa w CDJ). */
  invert?: boolean;
  centreDetent?: boolean;
}

/** Suwak (fader): przeciąganie względne – dotknięcie nie powoduje skoku wartości. */
export class Fader {
  readonly el: HTMLElement;
  private cap: HTMLElement;
  private v: number;
  private min: number;
  private max: number;
  private def: number;
  private vertical: boolean;

  constructor(private o: FaderOpts) {
    this.min = o.min ?? 0;
    this.max = o.max ?? 1;
    this.def = o.def ?? this.min;
    this.v = o.value ?? this.def;
    this.vertical = (o.orientation ?? 'vertical') === 'vertical';
    this.cap = h('div', { class: 'fader-cap' });
    this.el = h(
      'div',
      {
        class: `fader ${this.vertical ? 'vertical' : 'horizontal'} ${o.className ?? ''}`,
        role: 'slider',
        tabindex: 0,
        'aria-label': o.label ?? '',
        'aria-orientation': this.vertical ? 'vertical' : 'horizontal',
      },
      h('div', { class: 'fader-track' }, o.centreDetent ? h('div', { class: 'fader-centre' }) : null),
      this.cap,
    );
    this.bind();
    this.render();
  }

  private norm(): number {
    return (this.v - this.min) / (this.max - this.min);
  }

  private bind(): void {
    let id: number | null = null;
    let start = 0;
    let startN = 0;
    this.el.addEventListener('pointerdown', (e) => {
      id = e.pointerId;
      this.el.setPointerCapture(e.pointerId);
      const rect = this.el.getBoundingClientRect();
      start = this.vertical ? e.clientY : e.clientX;
      startN = this.norm();
      // Dotknięcie poza gałką: przeskok do miejsca dotknięcia
      if (e.target !== this.cap) {
        const len = this.vertical ? rect.height : rect.width;
        let n = this.vertical ? (e.clientY - rect.top) / len : (e.clientX - rect.left) / len;
        if (this.vertical && !this.o.invert) n = 1 - n;
        this.setNorm(n, true);
        startN = this.norm();
      }
      this.el.classList.add('active');
      e.preventDefault();
    });
    this.el.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      const rect = this.el.getBoundingClientRect();
      const len = (this.vertical ? rect.height : rect.width) - 30;
      let d = ((this.vertical ? e.clientY : e.clientX) - start) / Math.max(40, len);
      if (this.vertical && !this.o.invert) d = -d;
      this.setNorm(startN + d, true);
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = null;
      this.el.classList.remove('active');
    };
    this.el.addEventListener('pointerup', end);
    this.el.addEventListener('pointercancel', end);
    this.el.addEventListener('keydown', (e) => {
      const inc = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? -1 : 0;
      if (inc) this.setNorm(this.norm() + inc * 0.02, true);
    });
    doubleTap(this.el, () => this.set(this.def, true));
  }

  private setNorm(n: number, notify: boolean): void {
    n = Math.min(1, Math.max(0, n));
    if (this.o.centreDetent && Math.abs(n - 0.5) < 0.02) n = 0.5;
    this.set(this.min + n * (this.max - this.min), notify);
  }

  set(v: number, notify = false): void {
    this.v = Math.min(this.max, Math.max(this.min, v));
    this.render();
    if (notify) this.o.onChange(this.v);
  }

  setNormalized(n: number): void {
    this.setNorm(n, true);
  }

  get value(): number {
    return this.v;
  }

  private render(): void {
    const n = this.norm();
    const pos = this.vertical ? (this.o.invert ? n : 1 - n) : n;
    this.cap.style.setProperty('--pos', String(pos));
    this.el.setAttribute('aria-valuenow', this.v.toFixed(2));
  }
}

/** Przycisk z obsługą przytrzymania (pointerdown / pointerup) – np. CUE, nudge. */
export function holdButton(
  attrs: Record<string, unknown>,
  label: Node | string,
  onDown: () => void,
  onUp?: () => void,
): HTMLButtonElement {
  const b = h('button', attrs, label);
  let active: number | null = null;
  b.addEventListener('pointerdown', (e) => {
    active = e.pointerId;
    b.setPointerCapture(e.pointerId);
    b.classList.add('pressed');
    onDown();
    e.preventDefault();
  });
  const up = (e: PointerEvent) => {
    if (active !== e.pointerId) return;
    active = null;
    b.classList.remove('pressed');
    onUp?.();
  };
  b.addEventListener('pointerup', up);
  b.addEventListener('pointercancel', up);
  b.addEventListener('contextmenu', (e) => e.preventDefault());
  return b;
}

/** Przycisk z długim przytrzymaniem (np. usuwanie hot cue). */
export function longPressButton(
  attrs: Record<string, unknown>,
  label: Node | string,
  onTap: () => void,
  onLong: () => void,
  ms = 600,
): HTMLButtonElement {
  const b = h('button', attrs, label);
  let timer = 0;
  let fired = false;
  b.addEventListener('pointerdown', (e) => {
    fired = false;
    b.setPointerCapture(e.pointerId);
    timer = window.setTimeout(() => {
      fired = true;
      onLong();
      navigator.vibrate?.(30);
    }, ms);
  });
  const up = () => {
    clearTimeout(timer);
  };
  b.addEventListener('pointerup', () => {
    up();
    if (!fired) onTap();
  });
  b.addEventListener('pointercancel', up);
  b.addEventListener('contextmenu', (e) => e.preventDefault());
  return b;
}

/** Pionowy wskaźnik poziomu rysowany na canvas. */
export class LevelMeter {
  readonly el: HTMLCanvasElement;
  private hold = 0;
  private holdT = 0;
  private smooth = 0;

  constructor(className = '') {
    this.el = h('canvas', { class: `meter ${className}`, width: 8, height: 120 });
  }

  draw(peak: number): void {
    const c = this.el;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(c.clientWidth * dpr) || 8;
    const hh = Math.round(c.clientHeight * dpr) || 120;
    if (c.width !== w || c.height !== hh) {
      c.width = w;
      c.height = hh;
    }
    const ctx = c.getContext('2d')!;
    // skala dB: -48..+3
    const db = peak > 0 ? 20 * Math.log10(peak) : -100;
    const n = Math.min(1, Math.max(0, (db + 48) / 51));
    this.smooth = n > this.smooth ? n : this.smooth * 0.9 + n * 0.1;
    const now = performance.now();
    if (this.smooth >= this.hold || now - this.holdT > 1200) {
      this.hold = this.smooth;
      this.holdT = now;
    }
    ctx.clearRect(0, 0, w, hh);
    const segs = 20;
    const gap = 2 * dpr;
    const sh = (hh - gap * (segs - 1)) / segs;
    for (let i = 0; i < segs; i++) {
      const fr = (i + 1) / segs;
      const lit = fr <= this.smooth + 0.001;
      const isHold = Math.abs(fr - Math.ceil(this.hold * segs) / segs) < 1e-6;
      const col = fr > 0.94 ? '#ff3b3b' : fr > 0.8 ? '#ffb400' : '#2fd47a';
      ctx.fillStyle = lit || isHold ? col : '#23262d';
      ctx.fillRect(0, hh - (i + 1) * (sh + gap) + gap, w, sh);
    }
  }
}
