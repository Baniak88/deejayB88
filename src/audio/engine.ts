import processorUrl from './deck-processor.ts?worker&url';
import { Deck } from './deck';
import { MixerChannel } from './channel';
import { crossfaderGains, faderToGain, phaseDiff, type XfCurve } from './mixerMath';
import { Emitter } from '../util/emitter';

export interface EngineEvents extends Record<string, unknown> {
  master: number | null;
  sync: void;
}

/** Czy przeglądarka umie wysłać dźwięk na inne wyjście (słuchawki cue). */
export const cueOutputSupported =
  typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype;

/**
 * Silnik audio: dwa decki, mikser, crossfader, master, szyna CUE i logika SYNC.
 */
export class AudioEngine extends Emitter<EngineEvents> {
  readonly ctx: AudioContext;
  readonly decks: Deck[] = [];
  readonly channels: MixerChannel[] = [];
  readonly masterBus: GainNode;
  readonly masterGain: GainNode;
  readonly limiter: DynamicsCompressorNode;
  /** Wyjście master do nagrywania. */
  readonly masterTap: GainNode;
  private masterAnalysers: AnalyserNode[];
  private meterBuf: Float32Array<ArrayBuffer>;
  private xfPos = 0.5;
  private xfCurve: XfCurve = 'smooth';
  master: number | null = null;
  // CUE / słuchawki
  private cueBus: GainNode;
  private cueMaster: GainNode;
  private cueCh: GainNode;
  private cueOut: GainNode;
  private cueDest: MediaStreamAudioDestinationNode | null = null;
  private cueAudio: HTMLAudioElement | null = null;
  cueMix = 0; // 0 = tylko cue, 1 = tylko master
  private syncTimer = 0;

  private constructor(ctx: AudioContext) {
    super();
    this.ctx = ctx;
    this.masterBus = ctx.createGain();
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -1.5;
    this.limiter.knee.value = 0;
    this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.002;
    this.limiter.release.value = 0.12;
    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = faderToGain(0.85);
    this.masterTap = ctx.createGain();
    this.masterBus.connect(this.limiter).connect(this.masterGain).connect(this.masterTap);
    this.masterTap.connect(ctx.destination);

    const split = ctx.createChannelSplitter(2);
    this.masterTap.connect(split);
    this.masterAnalysers = [0, 1].map((i) => {
      const a = ctx.createAnalyser();
      a.fftSize = 1024;
      split.connect(a, i);
      return a;
    });
    this.meterBuf = new Float32Array(1024);

    this.cueBus = ctx.createGain();
    this.cueCh = ctx.createGain();
    this.cueMaster = ctx.createGain();
    this.cueOut = ctx.createGain();
    this.cueBus.connect(this.cueCh).connect(this.cueOut);
    this.masterTap.connect(this.cueMaster).connect(this.cueOut);
    this.setCueMix(0);

    for (let i = 0; i < 2; i++) {
      const deck = new Deck(i, ctx);
      const ch = new MixerChannel(ctx);
      deck.node.connect(ch.input);
      ch.xfade.connect(this.masterBus);
      ch.cueSend.connect(this.cueBus);
      this.decks.push(deck);
      this.channels.push(ch);
      deck.on('track', (t) => {
        if (!t && this.master === i) this.setMaster(null);
      });
    }
    this.applyCrossfader();
    this.syncTimer = window.setInterval(() => this.syncTick(), 50);
  }

  static async create(): Promise<AudioEngine> {
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    await ctx.audioWorklet.addModule(processorUrl);
    return new AudioEngine(ctx);
  }

  async resume(): Promise<void> {
    if (this.ctx.state !== 'running') await this.ctx.resume();
  }

  dispose(): void {
    clearInterval(this.syncTimer);
    void this.ctx.close();
  }

  // ---------- Crossfader / master ----------
  setCrossfader(x: number): void {
    this.xfPos = x;
    this.applyCrossfader();
  }

  get crossfader(): number {
    return this.xfPos;
  }

  setCrossfaderCurve(c: XfCurve): void {
    this.xfCurve = c;
    this.applyCrossfader();
  }

  get crossfaderCurve(): XfCurve {
    return this.xfCurve;
  }

  private applyCrossfader(): void {
    const [a, b] = crossfaderGains(this.xfPos, this.xfCurve);
    this.channels[0].setXfadeGain(a);
    this.channels[1].setXfadeGain(b);
  }

  setMasterVolume(v: number): void {
    this.masterGain.gain.setTargetAtTime(faderToGain(v), this.ctx.currentTime, 0.01);
  }

  masterLevels(): [number, number] {
    return this.masterAnalysers.map((a) => {
      a.getFloatTimeDomainData(this.meterBuf);
      let p = 0;
      for (let i = 0; i < this.meterBuf.length; i++) p = Math.max(p, Math.abs(this.meterBuf[i]));
      return p;
    }) as [number, number];
  }

  // ---------- CUE na słuchawkach ----------
  setCueMix(m: number): void {
    this.cueMix = m;
    const t = this.ctx.currentTime;
    this.cueCh.gain.setTargetAtTime(Math.cos((m * Math.PI) / 2), t, 0.01);
    this.cueMaster.gain.setTargetAtTime(Math.sin((m * Math.PI) / 2), t, 0.01);
  }

  setCueVolume(v: number): void {
    this.cueOut.gain.setTargetAtTime(faderToGain(v), this.ctx.currentTime, 0.01);
  }

  /** Kieruje szynę CUE na wybrane urządzenie wyjściowe ('' = wyłączone). */
  async setCueSink(deviceId: string): Promise<void> {
    if (!cueOutputSupported) return;
    if (!deviceId) {
      this.cueAudio?.pause();
      return;
    }
    if (!this.cueDest) {
      this.cueDest = this.ctx.createMediaStreamDestination();
      this.cueOut.connect(this.cueDest);
      this.cueAudio = new Audio();
      this.cueAudio.srcObject = this.cueDest.stream;
    }
    const el = this.cueAudio! as HTMLAudioElement & { setSinkId(id: string): Promise<void> };
    await el.setSinkId(deviceId);
    await el.play();
  }

  // ---------- MASTER / SYNC ----------
  setMaster(i: number | null): void {
    if (this.master === i) return;
    this.master = i;
    if (i !== null) this.decks[i].sync = false;
    this.emit('master', i);
    this.decks.forEach((d) => d.emit('state', undefined));
  }

  /** Włącza/wyłącza SYNC dla decku. */
  setSync(i: number, on: boolean): void {
    const deck = this.decks[i];
    if (!deck.track) return;
    if (!on) {
      deck.sync = false;
      deck.setSyncCorrection(0);
      deck.emit('state', undefined);
      return;
    }
    if (this.master === null || this.master === i) {
      const other = 1 - i;
      if (!this.decks[other].track?.bpm) return;
      this.setMaster(other);
    }
    deck.sync = true;
    this.matchTempo(i);
    this.alignPhase(i);
    deck.emit('state', undefined);
  }

  /** Mnożnik dopasowania 1, 2 lub ½ (np. 87 BPM ↔ 174 BPM). */
  private tempoFactor(myBpm: number, targetBpm: number): number {
    const candidates = [1, 2, 0.5];
    let best = 1;
    let bestD = Infinity;
    for (const f of candidates) {
      const d = Math.abs(Math.log((targetBpm * f) / myBpm));
      if (d < bestD) {
        bestD = d;
        best = f;
      }
    }
    return best;
  }

  private matchTempo(i: number): void {
    const deck = this.decks[i];
    const m = this.master !== null ? this.decks[this.master] : null;
    if (!m || !deck.bpm || !m.effectiveBpm) return;
    const target = m.effectiveBpm * this.tempoFactor(deck.bpm, m.effectiveBpm);
    deck.setTempo((target / deck.bpm - 1) * 100);
  }

  /** Różnica fazy (w beatach decku i) względem mastera. */
  private phaseError(i: number): number | null {
    const deck = this.decks[i];
    const m = this.master !== null ? this.decks[this.master] : null;
    if (!m?.track?.bpm || !deck.track?.bpm || !m.effectiveBpm || !deck.effectiveBpm) return null;
    const factor = deck.effectiveBpm / m.effectiveBpm;
    const mBeats = (m.position - (m.track.firstBeat ?? 0)) / (60 / m.track.bpm);
    const target = (((mBeats * factor) % 1) + 1) % 1;
    return phaseDiff(target, deck.beatPhase);
  }

  private alignPhase(i: number): void {
    const err = this.phaseError(i);
    const deck = this.decks[i];
    if (err === null || !deck.bpm) return;
    deck.seek(deck.position + err * (60 / deck.bpm));
  }

  private syncTick(): void {
    for (const deck of this.decks) {
      if (!deck.sync || this.master === null || this.master === deck.index) {
        deck.setSyncCorrection(0);
        continue;
      }
      const m = this.decks[this.master];
      // Podążanie za tempem mastera
      if (m.effectiveBpm && deck.bpm) {
        const target = m.effectiveBpm * this.tempoFactor(deck.bpm, m.effectiveBpm);
        const pct = (target / deck.bpm - 1) * 100;
        if (Math.abs(pct - deck.tempoPct) > 0.001) deck.setTempo(pct);
      }
      if (!deck.playing || !m.playing) {
        deck.setSyncCorrection(0);
        continue;
      }
      const err = this.phaseError(deck.index);
      if (err === null) continue;
      if (Math.abs(err) > 0.25) {
        this.alignPhase(deck.index);
        deck.setSyncCorrection(0);
      } else if (Math.abs(err) > 0.004) {
        // korekta proporcjonalna: wyrównanie w ~0.5 s, maks. ±4%
        const errSec = err * (60 / (deck.effectiveBpm ?? 120));
        deck.setSyncCorrection(Math.max(-0.04, Math.min(0.04, errSec / 0.5)));
      } else deck.setSyncCorrection(0);
    }
  }
}
