import { h } from './dom';
import { onFrame } from './raf';
import type { Deck } from '../audio/deck';
import type { WaveformData } from '../types';
import { getSettings, onSettingsChange } from './settingsStore';

const HC_COLOURS = ['#ff3b5c', '#27d27a', '#2f8bff', '#ffcc00'];
const TILE = 512;

type Palette = { low: string; mid: string; high: string };
const PALETTES: Record<'rgb' | 'blue', Palette> = {
  rgb: { low: '#1e63ff', mid: '#ff9f2e', high: '#f4f4f4' },
  blue: { low: '#1556b8', mid: '#2f8fff', high: '#c8e6ff' },
};

/** Maksimum z zakresu tablicy (bezpieczne indeksy). */
function rangeMax(a: Uint8Array, from: number, to: number): number {
  let m = 0;
  const end = Math.min(a.length, Math.max(from + 1, to));
  for (let i = Math.max(0, from); i < end; i++) if (a[i] > m) m = a[i];
  return m;
}

/** Rysuje kolumny waveformu (lustrzanie wokół osi) w zadanym obszarze. */
function drawColumns(
  g: CanvasRenderingContext2D,
  wf: WaveformData,
  width: number,
  height: number,
  timeAt: (x: number) => number,
  secPerPx: number,
  pal: Palette,
): void {
  const mid = height / 2;
  const layers: [Uint8Array, string, number][] = [
    [wf.low, pal.low, 1],
    [wf.mid, pal.mid, 0.85],
    [wf.high, pal.high, 0.6],
  ];
  for (const [arr, col, scale] of layers) {
    g.fillStyle = col;
    g.beginPath();
    for (let x = 0; x < width; x++) {
      const t = timeAt(x);
      if (t < 0) continue;
      const i0 = Math.floor(t * wf.rate);
      const i1 = Math.ceil((t + secPerPx) * wf.rate);
      const v = rangeMax(arr, i0, i1) / 255;
      if (v <= 0.01) continue;
      const hh = Math.max(1, v * mid * scale);
      g.rect(x, mid - hh, 1, hh * 2);
    }
    g.fill();
  }
}

/**
 * Powiększony, przewijany waveform z siatką beatów, znacznikami cue i pętlą.
 * Treść jest renderowana kafelkami (offscreen canvas) i tylko przesuwana co klatkę.
 */
export class ZoomedWaveform {
  readonly el: HTMLElement;
  private canvas: HTMLCanvasElement;
  private wf: WaveformData | null = null;
  private tiles = new Map<number, HTMLCanvasElement>();
  private tileKey = '';
  private dpr = 1;
  /** Sekundy widoczne na całej szerokości. */
  static visibleSeconds = 10;
  private static instances: ZoomedWaveform[] = [];

  constructor(private deck: Deck) {
    this.canvas = h('canvas', { class: 'zwave-canvas' });
    this.el = h(
      'div',
      { class: `zwave zwave-${deck.index === 0 ? 'a' : 'b'}` },
      this.canvas,
      h('span', { class: 'zwave-label' }, deck.index === 0 ? 'A' : 'B'),
    );
    ZoomedWaveform.instances.push(this);
    this.bindJog();
    onSettingsChange(() => this.invalidate());
    deck.on('track', () => this.invalidate());
    onFrame(() => this.draw());
  }

  static zoom(factor: number): void {
    ZoomedWaveform.visibleSeconds = Math.min(40, Math.max(2.5, ZoomedWaveform.visibleSeconds * factor));
    ZoomedWaveform.instances.forEach((z) => z.invalidate());
  }

  setWaveform(wf: WaveformData | null): void {
    this.wf = wf;
    this.invalidate();
  }

  private invalidate(): void {
    this.tiles.clear();
    this.tileKey = '';
  }

  private get pxPerSec(): number {
    return (this.canvas.width || 1) / ZoomedWaveform.visibleSeconds;
  }

  private bindJog(): void {
    let id: number | null = null;
    let lastX = 0;
    let lastT = 0;
    let wasPlaying = false;
    this.el.addEventListener('pointerdown', (e) => {
      if (!this.deck.track) return;
      id = e.pointerId;
      this.el.setPointerCapture(e.pointerId);
      lastX = e.clientX;
      lastT = performance.now();
      wasPlaying = this.deck.playing;
      e.preventDefault();
    });
    this.el.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      const dx = (e.clientX - lastX) * this.dpr;
      const now = performance.now();
      const dt = Math.max(1, now - lastT) / 1000;
      lastX = e.clientX;
      lastT = now;
      const dSec = -dx / this.pxPerSec;
      if (wasPlaying) {
        // „Jog” – chwilowa zmiana prędkości proporcjonalna do ruchu palca
        this.deck.setNudge(Math.max(-0.6, Math.min(0.6, dSec / dt / 4)));
      } else {
        this.deck.scrub(dSec);
      }
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = null;
      this.deck.setNudge(0);
    };
    this.el.addEventListener('pointerup', end);
    this.el.addEventListener('pointercancel', end);
  }

  private ensureSize(): boolean {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(this.canvas.clientWidth * dpr);
    const hh = Math.round(this.canvas.clientHeight * dpr);
    if (!w || !hh) return false;
    if (this.canvas.width !== w || this.canvas.height !== hh || this.dpr !== dpr) {
      this.canvas.width = w;
      this.canvas.height = hh;
      this.dpr = dpr;
      this.invalidate();
    }
    return true;
  }

  private tile(k: number): HTMLCanvasElement {
    const key = `${this.canvas.width}x${this.canvas.height}:${ZoomedWaveform.visibleSeconds}:${getSettings().waveformColours}`;
    if (key !== this.tileKey) {
      this.tiles.clear();
      this.tileKey = key;
    }
    let c = this.tiles.get(k);
    if (c) return c;
    c = document.createElement('canvas');
    c.width = TILE;
    c.height = this.canvas.height;
    const g = c.getContext('2d')!;
    const pps = this.pxPerSec;
    if (this.wf) {
      drawColumns(g, this.wf, TILE, c.height, (x) => (k * TILE + x) / pps, 1 / pps, PALETTES[getSettings().waveformColours]);
    }
    this.tiles.set(k, c);
    if (this.tiles.size > 24) this.tiles.delete(this.tiles.keys().next().value!);
    return c;
  }

  private draw(): void {
    if (!this.el.isConnected || !this.ensureSize()) return;
    const g = this.canvas.getContext('2d')!;
    const W = this.canvas.width;
    const H = this.canvas.height;
    g.clearRect(0, 0, W, H);
    const deck = this.deck;
    if (!deck.track) return;
    const pps = this.pxPerSec;
    const pos = deck.position;
    const x0 = pos * pps - W / 2; // piksel (w skali utworu) na lewej krawędzi
    const dpr = this.dpr;

    // Pętla (tło)
    if (deck.loop) {
      const lx = deck.loop.start * pps - x0;
      const lw = (deck.loop.end - deck.loop.start) * pps;
      g.fillStyle = deck.loop.active ? 'rgba(90, 255, 140, 0.18)' : 'rgba(150,150,150,0.10)';
      g.fillRect(lx, 0, lw, H);
    }

    // Kafelki waveformu
    if (this.wf) {
      const first = Math.floor(x0 / TILE);
      const last = Math.floor((x0 + W) / TILE);
      let rendered = 0;
      for (let k = Math.max(0, first); k <= last; k++) {
        if (!this.tiles.has(k) && rendered++ > 3) continue; // nie renderuj zbyt wielu kafelków na klatkę
        g.drawImage(this.tile(k), Math.round(k * TILE - x0), 0);
      }
    }

    // Siatka beatów
    const tr = deck.track;
    if (tr.bpm) {
      const beat = 60 / tr.bpm;
      const fb = tr.firstBeat ?? 0;
      const tStart = x0 / pps;
      const tEnd = (x0 + W) / pps;
      let n = Math.ceil((tStart - fb) / beat);
      for (let t = fb + n * beat; t <= tEnd; t += beat, n++) {
        if (t < 0) continue;
        const x = Math.round(t * pps - x0) + 0.5;
        const bar = ((n % 4) + 4) % 4 === 0;
        g.fillStyle = bar ? 'rgba(255,60,60,0.85)' : 'rgba(255,255,255,0.35)';
        g.fillRect(x, 0, bar ? 2 * dpr : dpr, bar ? H : 6 * dpr);
        if (!bar) g.fillRect(x, H - 6 * dpr, dpr, 6 * dpr);
      }
    }

    // Cue i hot cue
    const marker = (t: number, col: string, label: string) => {
      const x = Math.round(t * pps - x0);
      if (x < -20 || x > W + 20) return;
      g.fillStyle = col;
      g.fillRect(x, 0, 2 * dpr, H);
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x + 8 * dpr, 0);
      g.lineTo(x, 8 * dpr);
      g.fill();
      if (label) {
        g.font = `bold ${10 * dpr}px system-ui`;
        g.fillText(label, x + 3 * dpr, H - 3 * dpr);
      }
    };
    if (tr.cuePoint !== undefined) marker(tr.cuePoint, '#ffa100', '');
    tr.hotCues.forEach((c, i) => c != null && marker(c, HC_COLOURS[i], 'ABCD'[i]));

    // Głowica odtwarzania
    g.fillStyle = '#ffffff';
    g.fillRect(Math.round(W / 2) - dpr, 0, 2 * dpr, H);
  }
}

/** Waveform przeglądowy całego utworu – dotknięcie/przeciągnięcie przewija. */
export class OverviewWaveform {
  readonly el: HTMLElement;
  private canvas: HTMLCanvasElement;
  private base: HTMLCanvasElement | null = null;
  private baseKey = '';
  private wf: WaveformData | null = null;

  constructor(
    private deck: Deck,
    host: HTMLElement,
  ) {
    this.canvas = h('canvas', { class: 'overview-canvas' });
    this.el = host;
    host.append(this.canvas);
    deck.on('track', () => (this.baseKey = ''));
    onSettingsChange(() => (this.baseKey = ''));
    let id: number | null = null;
    const seek = (e: PointerEvent) => {
      const r = this.canvas.getBoundingClientRect();
      const f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      deck.seek(f * deck.duration);
    };
    host.addEventListener('pointerdown', (e) => {
      if (!deck.track || !deck.duration) return;
      id = e.pointerId;
      host.setPointerCapture(e.pointerId);
      seek(e);
    });
    host.addEventListener('pointermove', (e) => e.pointerId === id && seek(e));
    host.addEventListener('pointerup', () => (id = null));
    host.addEventListener('pointercancel', () => (id = null));
    onFrame(() => this.draw());
  }

  setWaveform(wf: WaveformData | null): void {
    this.wf = wf;
    this.baseKey = '';
  }

  private draw(): void {
    const c = this.canvas;
    if (!c.isConnected) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.round(c.clientWidth * dpr);
    const H = Math.round(c.clientHeight * dpr);
    if (!W || !H) return;
    if (c.width !== W || c.height !== H) {
      c.width = W;
      c.height = H;
    }
    const deck = this.deck;
    const dur = deck.duration;
    const key = `${W}x${H}:${dur}:${getSettings().waveformColours}:${this.wf ? this.wf.peak.length : 0}`;
    if (key !== this.baseKey) {
      this.baseKey = key;
      this.base = document.createElement('canvas');
      this.base.width = W;
      this.base.height = H;
      if (this.wf && dur) {
        drawColumns(this.base.getContext('2d')!, this.wf, W, H, (x) => (x / W) * dur, dur / W, PALETTES[getSettings().waveformColours]);
      }
    }
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, W, H);
    if (!deck.track || !dur) return;
    if (this.base) g.drawImage(this.base, 0, 0);
    const px = (deck.position / dur) * W;
    // Zagrana część – przyciemniona
    g.fillStyle = 'rgba(11,12,15,0.55)';
    g.fillRect(0, 0, px, H);
    const tr = deck.track;
    if (deck.loop) {
      g.fillStyle = deck.loop.active ? 'rgba(90,255,140,0.35)' : 'rgba(160,160,160,0.25)';
      g.fillRect((deck.loop.start / dur) * W, 0, Math.max(2, ((deck.loop.end - deck.loop.start) / dur) * W), H);
    }
    if (tr.cuePoint !== undefined) {
      g.fillStyle = '#ffa100';
      g.fillRect((tr.cuePoint / dur) * W, 0, 2 * dpr, H);
    }
    tr.hotCues.forEach((t, i) => {
      if (t == null) return;
      g.fillStyle = HC_COLOURS[i];
      g.fillRect((t / dur) * W, 0, 2 * dpr, H * 0.45);
    });
    g.fillStyle = '#ff2d2d';
    g.fillRect(px - dpr, 0, 2 * dpr, H);
  }
}
