import { DECK_PROCESSOR, type FromProcessor, type ToProcessor } from './protocol';
import { beatFloor, beatPhase, nearestBeat } from './mixerMath';
import { Emitter } from '../util/emitter';
import type { DeckTrack } from '../types';

export interface LoopState {
  start: number; // sekundy
  end: number;
  beats: number | null;
  active: boolean;
}

export interface DeckEvents extends Record<string, unknown> {
  state: void;
  track: DeckTrack | null;
  cues: DeckTrack;
  ended: void;
  /** Utwór grał dostatecznie długo, by trafić do historii. */
  played: DeckTrack;
}

export const HOT_CUES = 4;
const DEFAULT_BPM = 120;

/** Kontroler decku w wątku głównym: transport, cue, hot cue, pętle, tempo. */
export class Deck extends Emitter<DeckEvents> {
  readonly node: AudioWorkletNode;
  track: DeckTrack | null = null;
  duration = 0;
  sampleRate: number;
  playing = false;
  loading = false;
  tempoPct = 0;
  range: 8 | 16 | 50 = 8;
  keylock = true;
  quantize = true;
  sync = false;
  loop: LoopState | null = null;
  /** Dodatkowa korekta prędkości (nudge, korekta fazy SYNC). */
  private nudge = 0;
  private syncCorrection = 0;
  private lastPos = 0; // próbki
  private lastTime = 0;
  private lastRate = 1;
  private previewing = false;
  private playedLogged = false;
  private playStartedAt = 0;

  constructor(
    readonly index: number,
    private ctx: AudioContext,
  ) {
    super();
    this.sampleRate = ctx.sampleRate;
    this.node = new AudioWorkletNode(ctx, DECK_PROCESSOR, {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    });
    this.node.port.onmessage = (e: MessageEvent<FromProcessor>) => this.onMessage(e.data);
    this.send({ type: 'keylock', on: this.keylock });
  }

  private send(m: ToProcessor, transfer: Transferable[] = []): void {
    this.node.port.postMessage(m, transfer);
  }

  private onMessage(m: FromProcessor): void {
    if (m.type === 'pos') {
      this.lastPos = m.pos;
      this.lastTime = m.time;
      this.lastRate = m.rate;
      if (m.playing !== this.playing) {
        this.playing = m.playing;
        this.emit('state', undefined);
      }
      this.checkPlayed();
    } else if (m.type === 'ended') {
      this.playing = false;
      this.emit('ended', undefined);
      this.emit('state', undefined);
    }
  }

  private checkPlayed(): void {
    if (this.playedLogged || !this.track || !this.playing) return;
    if (performance.now() - this.playStartedAt > 15000) {
      this.playedLogged = true;
      this.emit('played', this.track);
    }
  }

  /** Dekoduje plik i ładuje go do decku. Zwraca mono (do analizy). */
  async load(data: ArrayBuffer, track: DeckTrack): Promise<{ mono: Float32Array; sampleRate: number }> {
    this.loading = true;
    this.pauseNow();
    this.track = track;
    this.emit('track', track);
    this.emit('state', undefined);
    try {
      const buf = await this.ctx.decodeAudioData(data);
      const channels: Float32Array[] = [];
      for (let c = 0; c < Math.min(2, buf.numberOfChannels); c++) channels.push(buf.getChannelData(c).slice());
      const mono = new Float32Array(buf.length);
      for (const ch of channels) for (let i = 0; i < ch.length; i++) mono[i] += ch[i] / channels.length;
      this.duration = buf.duration;
      this.sampleRate = buf.sampleRate;
      this.loop = null;
      this.lastPos = 0;
      this.playedLogged = false;
      this.send({ type: 'loopOff' });
      this.send({ type: 'load', channels }, channels.map((c) => c.buffer));
      const cue = track.cuePoint ?? track.firstBeat ?? 0;
      track.cuePoint = cue;
      if (cue > 0) this.seek(cue);
      this.loading = false;
      this.emit('state', undefined);
      return { mono, sampleRate: buf.sampleRate };
    } catch (e) {
      this.loading = false;
      this.track = null;
      this.duration = 0;
      this.emit('track', null);
      this.emit('state', undefined);
      throw e;
    }
  }

  eject(): void {
    this.pauseNow();
    this.send({ type: 'unload' });
    this.track = null;
    this.duration = 0;
    this.loop = null;
    this.sync = false;
    this.lastPos = 0;
    this.emit('track', null);
    this.emit('state', undefined);
  }

  /** Uzupełnia dane po analizie (BPM, siatka, tonacja). */
  updateTrack(patch: Partial<DeckTrack>): void {
    if (!this.track) return;
    Object.assign(this.track, patch);
    if (patch.firstBeat !== undefined && !this.track.cuePoint) this.track.cuePoint = patch.firstBeat;
    this.emit('track', this.track);
    this.emit('state', undefined);
  }

  get bpm(): number | undefined {
    return this.track?.bpm;
  }

  get rate(): number {
    return Math.max(0.05, 1 + this.tempoPct / 100 + this.nudge + this.syncCorrection);
  }

  /** BPM po uwzględnieniu tempa (bez chwilowych korekt). */
  get effectiveBpm(): number | undefined {
    const b = this.bpm;
    return b ? b * (1 + this.tempoPct / 100) : undefined;
  }

  private beatGrid(): { bpm: number; firstBeat: number } {
    return { bpm: this.track?.bpm || DEFAULT_BPM, firstBeat: this.track?.firstBeat ?? 0 };
  }

  /** Aktualnie słyszalna pozycja w sekundach (ekstrapolowana między raportami workletu). */
  get position(): number {
    let frames = this.lastPos;
    if (this.playing) {
      let now: number;
      const ts = this.ctx.getOutputTimestamp?.();
      if (ts && ts.contextTime && ts.performanceTime) {
        now = ts.contextTime + (performance.now() - ts.performanceTime) / 1000;
      } else {
        now = this.ctx.currentTime - (this.ctx.outputLatency || this.ctx.baseLatency || 0);
      }
      frames += Math.max(-0.2, now - this.lastTime) * this.lastRate * this.sampleRate;
      if (this.loop?.active) {
        const s = this.loop.start * this.sampleRate;
        const e = this.loop.end * this.sampleRate;
        if (frames >= e && e > s) frames = s + ((frames - s) % (e - s));
      }
    }
    return Math.max(0, Math.min(this.duration, frames / this.sampleRate));
  }

  get beatPhase(): number {
    const g = this.beatGrid();
    return beatPhase(this.position, g.firstBeat, g.bpm);
  }

  private pushRate(): void {
    this.send({ type: 'rate', rate: this.rate });
  }

  play(): void {
    if (!this.track || this.loading) return;
    if (this.previewing) {
      this.previewing = false; // PLAY podczas przytrzymania CUE → gramy dalej
    }
    if (!this.playing) this.playStartedAt = performance.now();
    this.playing = true;
    this.send({ type: 'play' });
    this.emit('state', undefined);
  }

  pause(): void {
    this.pauseNow();
    this.emit('state', undefined);
  }

  private pauseNow(): void {
    this.playing = false;
    this.previewing = false;
    this.send({ type: 'pause' });
  }

  togglePlay(): void {
    if (this.playing) this.pause();
    else this.play();
  }

  seek(sec: number): void {
    if (!this.track) return;
    sec = Math.max(0, Math.min(this.duration, sec));
    this.lastPos = sec * this.sampleRate;
    this.lastTime = this.ctx.currentTime;
    this.send({ type: 'seek', pos: Math.round(sec * this.sampleRate) });
    this.emit('state', undefined);
  }

  private snap(sec: number): number {
    if (!this.quantize || !this.track?.bpm) return sec;
    const g = this.beatGrid();
    return Math.max(0, nearestBeat(sec, g.firstBeat, g.bpm));
  }

  /** Skok z zachowaniem fazy (kwantyzacja podczas grania). */
  private jumpTo(target: number): void {
    if (this.playing && this.quantize && this.track?.bpm) {
      const g = this.beatGrid();
      const len = 60 / g.bpm;
      const phase = beatPhase(this.position, g.firstBeat, g.bpm);
      const tPhase = beatPhase(target, g.firstBeat, g.bpm);
      let d = phase - tPhase;
      if (d > 0.5) d -= 1;
      if (d < -0.5) d += 1;
      target += d * len;
    }
    this.seek(target);
  }

  // ---------- CUE (zachowanie jak w odtwarzaczach CDJ) ----------
  cueDown(): void {
    if (!this.track) return;
    const cue = this.track.cuePoint ?? 0;
    if (this.playing && !this.previewing) {
      this.pauseNow();
      this.seek(cue);
      return;
    }
    if (Math.abs(this.position - cue) > 0.02) {
      this.track.cuePoint = this.snap(this.position);
      this.seek(this.track.cuePoint);
      this.emit('cues', this.track);
      return;
    }
    this.previewing = true;
    this.playing = true;
    this.send({ type: 'play' });
    this.emit('state', undefined);
  }

  cueUp(): void {
    if (!this.previewing || !this.track) return;
    this.previewing = false;
    this.pauseNow();
    this.seek(this.track.cuePoint ?? 0);
  }

  // ---------- Hot cue ----------
  hotCue(i: number): void {
    if (!this.track) return;
    const hc = this.track.hotCues;
    const v = hc[i];
    if (v === null || v === undefined) {
      hc[i] = this.snap(this.position);
      this.emit('cues', this.track);
      this.emit('state', undefined);
    } else {
      this.jumpTo(v);
      if (this.loop?.active && (v < this.loop.start || v >= this.loop.end)) this.loopExit();
    }
  }

  clearHotCue(i: number): void {
    if (!this.track) return;
    this.track.hotCues[i] = null;
    this.emit('cues', this.track);
    this.emit('state', undefined);
  }

  // ---------- Pętle ----------
  private sendLoop(): void {
    if (this.loop?.active) {
      this.send({
        type: 'loop',
        start: Math.round(this.loop.start * this.sampleRate),
        end: Math.round(this.loop.end * this.sampleRate),
      });
    } else this.send({ type: 'loopOff' });
  }

  loopBeats(beats: number): void {
    if (!this.track) return;
    const g = this.beatGrid();
    const len = (60 / g.bpm) * beats;
    if (this.loop?.active && this.loop.beats === beats) {
      this.loopExit();
      return;
    }
    const pos = this.position;
    let start: number;
    if (this.loop?.active) start = this.loop.start;
    else start = this.quantize && this.track.bpm ? beatFloor(pos, g.firstBeat, g.bpm) : pos;
    start = Math.max(0, start);
    this.loop = { start, end: Math.min(this.duration, start + len), beats, active: true };
    this.sendLoop();
    if (pos >= this.loop.end) this.seek(this.loop.start + ((pos - this.loop.start) % len));
    this.emit('state', undefined);
  }

  loopExit(): void {
    if (!this.loop) return;
    this.loop.active = false;
    this.sendLoop();
    this.emit('state', undefined);
  }

  reloop(): void {
    if (!this.loop) return;
    this.loop.active = true;
    this.sendLoop();
    const pos = this.position;
    if (pos >= this.loop.end || pos < this.loop.start) this.seek(this.loop.start);
    this.emit('state', undefined);
  }

  loopResize(factor: number): void {
    if (!this.loop) return;
    const len = (this.loop.end - this.loop.start) * factor;
    if (len < 0.01 || this.loop.start + len > this.duration) return;
    this.loop.end = this.loop.start + len;
    if (this.loop.beats) this.loop.beats *= factor;
    this.sendLoop();
    const pos = this.position;
    if (this.loop.active && pos >= this.loop.end) this.seek(this.loop.start + ((pos - this.loop.start) % len));
    this.emit('state', undefined);
  }

  // ---------- Tempo ----------
  setTempo(pct: number): void {
    this.tempoPct = pct;
    this.pushRate();
    this.emit('state', undefined);
  }

  setRange(r: 8 | 16 | 50): void {
    this.range = r;
    if (Math.abs(this.tempoPct) > r) this.setTempo(Math.sign(this.tempoPct) * r);
    this.emit('state', undefined);
  }

  setKeylock(on: boolean): void {
    this.keylock = on;
    this.send({ type: 'keylock', on });
    this.emit('state', undefined);
  }

  setNudge(amount: number): void {
    this.nudge = amount;
    this.pushRate();
  }

  setSyncCorrection(c: number): void {
    if (Math.abs(c - this.syncCorrection) < 1e-5) return;
    this.syncCorrection = c;
    this.pushRate();
  }

  setQuantize(on: boolean): void {
    this.quantize = on;
    this.emit('state', undefined);
  }

  /** Podgląd/przewijanie palcem: przesuwa pozycję o delta sekund. */
  scrub(deltaSec: number): void {
    this.seek(this.position + deltaSec);
  }
}
