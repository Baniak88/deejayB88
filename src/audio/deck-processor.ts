/// <reference path="./worklet.d.ts" />
import { Wsola, hermite } from './timeStretch';
import { DECK_PROCESSOR, type ToProcessor, type FromProcessor } from './protocol';

const FADE = 256; // próbki płynnego wejścia/wyjścia (odklikanie)

/**
 * Procesor decku: odtwarza bufor z dowolną prędkością, z pętlą i opcjonalnym keylockiem (WSOLA).
 * Pozycja jest raportowana do wątku głównego co ~10 ms.
 */
class DeckProcessor extends AudioWorkletProcessor {
  private ch: Float32Array[] = [];
  private length = 0;
  private pos = 0; // pozycja odtwarzania (próbki źródła)
  private rate = 1;
  private playing = false;
  private keylock = false;
  private loopStart = -1;
  private loopEnd = -1;
  private gain = 0; // aktualne wzmocnienie rampy
  private target = 0;
  private pendingSeek: number | null = null;
  private pendingPause = false;
  private wsola: Wsola;
  private bufL = new Float32Array(128);
  private bufR = new Float32Array(128);
  private counter = 0;

  constructor() {
    super();
    this.wsola = new Wsola(2, (c, start, len, out) => this.fetch(c, start, len, out));
    this.port.onmessage = (e: MessageEvent<ToProcessor>) => this.onMessage(e.data);
  }

  private post(msg: FromProcessor): void {
    this.port.postMessage(msg);
  }

  private onMessage(m: ToProcessor): void {
    switch (m.type) {
      case 'load':
        this.ch = m.channels.length === 1 ? [m.channels[0], m.channels[0]] : m.channels.slice(0, 2);
        this.length = this.ch[0].length;
        this.pos = 0;
        this.playing = false;
        this.gain = this.target = 0;
        this.loopStart = this.loopEnd = -1;
        this.wsola.reset(0);
        this.post({ type: 'loaded', length: this.length });
        break;
      case 'unload':
        this.ch = [];
        this.length = 0;
        this.playing = false;
        break;
      case 'play':
        if (!this.length) return;
        if (this.pos >= this.length) this.pos = 0;
        if (!this.playing) {
          this.playing = true;
          this.gain = 0;
          this.wsola.reset(this.pos);
        }
        this.pendingPause = false;
        this.target = 1;
        break;
      case 'pause':
        if (this.playing) {
          this.pendingPause = true;
          this.target = 0;
        }
        break;
      case 'seek': {
        const p = Math.max(0, Math.min(m.pos, this.length));
        if (this.playing && this.gain > 0) {
          this.pendingSeek = p;
          this.target = 0;
        } else {
          this.pos = p;
          this.wsola.reset(p);
        }
        this.report(true);
        break;
      }
      case 'rate':
        this.rate = m.rate;
        break;
      case 'keylock':
        if (m.on !== this.keylock) {
          this.keylock = m.on;
          this.wsola.reset(this.pos);
        }
        break;
      case 'loop':
        this.loopStart = Math.max(0, m.start);
        this.loopEnd = Math.min(this.length, m.end);
        if (this.loopEnd - this.loopStart < 64) this.loopStart = this.loopEnd = -1;
        break;
      case 'loopOff':
        this.loopStart = this.loopEnd = -1;
        break;
    }
  }

  /** Pobiera fragment kanału z uwzględnieniem pętli i granic bufora. */
  private fetch(c: number, start: number, len: number, out: Float32Array): void {
    const data = this.ch[c] ?? this.ch[0];
    const ls = this.loopStart;
    const le = this.loopEnd;
    const loopLen = le - ls;
    const n = this.length;
    for (let i = 0; i < len; i++) {
      let idx = start + i;
      if (loopLen > 0 && idx >= le) idx = ls + ((idx - ls) % loopLen);
      out[i] = idx >= 0 && idx < n ? data[idx] : 0;
    }
  }

  private sampleAt(c: number, p: number): number {
    const data = this.ch[c];
    const i = Math.floor(p);
    const t = p - i;
    const n = this.length;
    const g = (k: number) => {
      let idx = k;
      if (this.loopEnd > 0 && idx >= this.loopEnd) idx -= this.loopEnd - this.loopStart;
      return idx >= 0 && idx < n ? data[idx] : 0;
    };
    return hermite(g(i - 1), g(i), g(i + 1), g(i + 2), t);
  }

  process(_in: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0];
    const L = out[0];
    const R = out[1] ?? out[0];
    const frames = L.length;
    if (!this.playing || !this.length) {
      L.fill(0);
      R.fill(0);
      this.report(false);
      return true;
    }
    if (this.bufL.length < frames) {
      this.bufL = new Float32Array(frames);
      this.bufR = new Float32Array(frames);
    }
    const rate = this.rate;
    const loopOn = this.loopEnd > 0;
    const loopLen = this.loopEnd - this.loopStart;

    if (this.keylock && Math.abs(rate - 1) > 1e-4 && rate > 0) {
      this.wsola.process([this.bufL, this.bufR], 0, frames, rate);
      this.pos += frames * rate;
      if (loopOn && this.pos >= this.loopEnd) {
        this.pos -= loopLen;
        this.wsola.shift(-loopLen);
      }
    } else {
      let p = this.pos;
      const r = rate;
      for (let i = 0; i < frames; i++) {
        this.bufL[i] = this.sampleAt(0, p);
        this.bufR[i] = this.sampleAt(1, p);
        p += r;
        if (loopOn && p >= this.loopEnd) p -= loopLen;
      }
      this.pos = p;
      // WSOLA nadąża za pozycją, aby włączenie keylocka było płynne.
      if (this.keylock) this.wsola.reset(this.pos);
    }

    // Rampy wzmocnienia (start/stop/przewijanie bez trzasków).
    const step = 1 / FADE;
    for (let i = 0; i < frames; i++) {
      if (this.gain < this.target) this.gain = Math.min(this.target, this.gain + step);
      else if (this.gain > this.target) this.gain = Math.max(this.target, this.gain - step);
      L[i] = this.bufL[i] * this.gain;
      R[i] = this.bufR[i] * this.gain;
    }
    if (this.gain === 0 && this.target === 0) {
      if (this.pendingSeek !== null) {
        this.pos = this.pendingSeek;
        this.pendingSeek = null;
        this.wsola.reset(this.pos);
        if (!this.pendingPause) this.target = 1;
      }
      if (this.pendingPause) {
        this.pendingPause = false;
        this.playing = false;
      }
    }
    if (this.pos >= this.length) {
      this.pos = this.length;
      this.playing = false;
      this.gain = this.target = 0;
      this.post({ type: 'ended' });
    }
    this.report(false);
    return true;
  }

  private report(force: boolean): void {
    if (force || ++this.counter >= 4) {
      this.counter = 0;
      // Pozycja „słyszalna” w keylocku jest opóźniona o ~pół ramki WSOLA – kompensujemy.
      const lag = this.keylock && this.playing ? this.wsola.hop * this.rate : 0;
      this.post({ type: 'pos', pos: Math.max(0, this.pos - lag), playing: this.playing, time: currentTime, rate: this.rate });
    }
  }
}

registerProcessor(DECK_PROCESSOR, DeckProcessor);
