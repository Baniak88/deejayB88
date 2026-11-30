import { eqKnobToGain, filterKnob, trimToGain, faderToGain } from './mixerMath';

/** Kanał miksera: trim → 3-pasmowy izolator EQ → filtr → [FX] → fader → crossfader. */
export class MixerChannel {
  readonly input: GainNode; // trim
  readonly preFader: GainNode; // punkt odczepu dla CUE i miernika
  readonly fxIn: GainNode;
  readonly fxOut: GainNode;
  readonly fader: GainNode;
  readonly xfade: GainNode;
  readonly cueSend: GainNode;
  readonly analyser: AnalyserNode;
  private bands: GainNode[];
  private lpf: BiquadFilterNode;
  private hpf: BiquadFilterNode;
  private meterBuf: Float32Array<ArrayBuffer>;
  private eqValues = [0.5, 0.5, 0.5];
  private kills = [false, false, false];

  constructor(private ctx: AudioContext) {
    const c = ctx;
    this.input = c.createGain();
    // Izolator: zwrotnice Linkwitz-Riley 4. rzędu (2× Butterworth) przy 250 Hz i 2.5 kHz.
    const f1 = 250;
    const f2 = 2500;
    const bq = (type: BiquadFilterType, f: number) => {
      const b = c.createBiquadFilter();
      b.type = type;
      b.frequency.value = f;
      b.Q.value = Math.SQRT1_2;
      return b;
    };
    const chain = (...nodes: AudioNode[]) => {
      for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]);
      return nodes;
    };
    const low = c.createGain();
    const mid = c.createGain();
    const high = c.createGain();
    this.bands = [low, mid, high];
    const sum = c.createGain();
    const lowChain = chain(bq('lowpass', f1), bq('lowpass', f1), low, sum);
    const midChain = chain(bq('highpass', f1), bq('highpass', f1), bq('lowpass', f2), bq('lowpass', f2), mid, sum);
    const highChain = chain(bq('highpass', f2), bq('highpass', f2), high, sum);
    this.input.connect(lowChain[0]);
    this.input.connect(midChain[0]);
    this.input.connect(highChain[0]);

    this.hpf = c.createBiquadFilter();
    this.hpf.type = 'highpass';
    this.hpf.frequency.value = 10;
    this.hpf.Q.value = 1.2;
    this.lpf = c.createBiquadFilter();
    this.lpf.type = 'lowpass';
    this.lpf.frequency.value = 22000;
    this.lpf.Q.value = 1.2;

    this.fxIn = c.createGain();
    this.fxOut = c.createGain();
    this.preFader = c.createGain();
    this.fader = c.createGain();
    this.xfade = c.createGain();
    this.cueSend = c.createGain();
    this.cueSend.gain.value = 0;
    this.analyser = c.createAnalyser();
    this.analyser.fftSize = 1024;
    this.meterBuf = new Float32Array(this.analyser.fftSize);

    chain(sum, this.hpf, this.lpf, this.fxIn);
    this.fxIn.connect(this.fxOut); // ścieżka bez efektu (efekty wpinają się w etapie FX)
    chain(this.fxOut, this.preFader, this.fader, this.xfade);
    this.preFader.connect(this.analyser);
    this.preFader.connect(this.cueSend);
    this.fader.gain.value = faderToGain(0.8);
  }

  private set(param: AudioParam, v: number, tc = 0.015): void {
    param.setTargetAtTime(v, this.ctx.currentTime, tc);
  }

  setTrim(v: number): void {
    this.set(this.input.gain, trimToGain(v));
  }

  /** band: 0 = low, 1 = mid, 2 = high */
  setEq(band: number, v: number): void {
    this.eqValues[band] = v;
    this.applyBand(band);
  }

  setKill(band: number, on: boolean): void {
    this.kills[band] = on;
    this.applyBand(band);
  }

  isKilled(band: number): boolean {
    return this.kills[band];
  }

  private applyBand(band: number): void {
    const g = this.kills[band] ? 0 : eqKnobToGain(this.eqValues[band]);
    this.set(this.bands[band].gain, g, 0.008);
  }

  setFilter(f: number): void {
    const { lpf, hpf } = filterKnob(f);
    this.set(this.lpf.frequency, lpf, 0.02);
    this.set(this.hpf.frequency, hpf, 0.02);
  }

  setFader(v: number): void {
    this.set(this.fader.gain, faderToGain(v), 0.01);
  }

  setXfadeGain(g: number): void {
    this.set(this.xfade.gain, g, 0.005);
  }

  setCue(on: boolean): void {
    this.set(this.cueSend.gain, on ? 1 : 0, 0.01);
  }

  /** Poziom szczytowy (0..1+) z ostatnich ~20 ms. */
  level(): number {
    this.analyser.getFloatTimeDomainData(this.meterBuf);
    let peak = 0;
    const b = this.meterBuf;
    for (let i = 0; i < b.length; i++) {
      const v = Math.abs(b[i]);
      if (v > peak) peak = v;
    }
    return peak;
  }
}
