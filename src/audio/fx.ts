import type { MixerChannel } from './channel';

export type FxType = 'echo' | 'reverb' | 'flanger' | 'filter';
export const FX_TYPES: FxType[] = ['echo', 'reverb', 'flanger', 'filter'];
export const FX_BEATS = [0.25, 0.5, 0.75, 1, 2, 4, 8, 16];

export function beatsLabel(b: number): string {
  if (b === 0.25) return '1/4';
  if (b === 0.5) return '1/2';
  if (b === 0.75) return '3/4';
  return String(b);
}

/** Długość efektu w sekundach dla zadanego tempa. */
export function fxSeconds(beats: number, bpm: number | undefined): number {
  return (60 / (bpm && bpm > 0 ? bpm : 120)) * beats;
}

/** Impuls pogłosu: stereo szum o wykładniczym zaniku. */
export function makeImpulse(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const len = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  }
  return buf;
}

/**
 * Jednostka Beat FX wpięta w kanał miksera (między filtrem a fejderem).
 * Czas efektu jest liczony z BPM decku, więc efekty pozostają zsynchronizowane z tempem.
 */
export class FxUnit {
  type: FxType = 'echo';
  beats = 0.5;
  level = 0.5;
  on = false;
  private bpm = 120;
  private dry: GainNode;
  private send: GainNode;
  private wet: GainNode;
  // echo
  private delay: DelayNode;
  private fb: GainNode;
  private fbFilter: BiquadFilterNode;
  // reverb
  private conv: ConvolverNode;
  private irSeconds = 0;
  // flanger
  private flDelay: DelayNode;
  private flFb: GainNode;
  private lfo: OscillatorNode;
  private lfoGain: GainNode;
  // filter
  private sweep: BiquadFilterNode;
  private sweepLfo: OscillatorNode;
  private sweepGain: GainNode;
  private outputs: Record<FxType, AudioNode>;
  private inputs: Record<FxType, AudioNode>;

  constructor(
    private ctx: AudioContext,
    ch: MixerChannel,
  ) {
    const c = ctx;
    ch.fxIn.disconnect(ch.fxOut);
    this.dry = c.createGain();
    this.send = c.createGain();
    this.send.gain.value = 0;
    this.wet = c.createGain();
    this.wet.gain.value = 0;
    ch.fxIn.connect(this.dry).connect(ch.fxOut);
    ch.fxIn.connect(this.send);
    this.wet.connect(ch.fxOut);

    // Echo z filtrowanym sprzężeniem
    this.delay = c.createDelay(8);
    this.fb = c.createGain();
    this.fbFilter = c.createBiquadFilter();
    this.fbFilter.type = 'highpass';
    this.fbFilter.frequency.value = 180;
    this.delay.connect(this.fbFilter).connect(this.fb).connect(this.delay);

    // Pogłos
    this.conv = c.createConvolver();

    // Flanger
    this.flDelay = c.createDelay(0.05);
    this.flDelay.delayTime.value = 0.004;
    this.flFb = c.createGain();
    this.flFb.gain.value = 0.6;
    this.flDelay.connect(this.flFb).connect(this.flDelay);
    this.lfo = c.createOscillator();
    this.lfoGain = c.createGain();
    this.lfoGain.gain.value = 0.0028;
    this.lfo.connect(this.lfoGain).connect(this.flDelay.delayTime);
    this.lfo.start();

    // Filtr z przemiataniem (LFO w rytmie)
    this.sweep = c.createBiquadFilter();
    this.sweep.type = 'bandpass';
    this.sweep.frequency.value = 1000;
    this.sweep.Q.value = 2.5;
    this.sweepLfo = c.createOscillator();
    this.sweepGain = c.createGain();
    this.sweepGain.gain.value = 2400; // ±2 oktawy w centach
    this.sweepLfo.connect(this.sweepGain).connect(this.sweep.detune);
    this.sweepLfo.start();

    this.inputs = { echo: this.delay, reverb: this.conv, flanger: this.flDelay, filter: this.sweep };
    this.outputs = { echo: this.delay, reverb: this.conv, flanger: this.flDelay, filter: this.sweep };
    this.route();
    this.update();
  }

  private route(): void {
    this.send.disconnect();
    for (const t of FX_TYPES) {
      try {
        this.outputs[t].disconnect(this.wet);
      } catch {
        /* nie było połączone */
      }
    }
    this.send.connect(this.inputs[this.type]);
    this.outputs[this.type].connect(this.wet);
  }

  setType(t: FxType): void {
    if (t === this.type) return;
    this.type = t;
    this.route();
    this.update();
  }

  setBeats(b: number): void {
    this.beats = b;
    this.update();
  }

  setLevel(v: number): void {
    this.level = v;
    this.update();
  }

  setOn(on: boolean): void {
    this.on = on;
    this.update();
  }

  setBpm(bpm: number | undefined): void {
    const b = bpm && bpm > 0 ? bpm : 120;
    if (Math.abs(b - this.bpm) < 0.01) return;
    this.bpm = b;
    this.update();
  }

  private update(): void {
    const now = this.ctx.currentTime;
    const sec = fxSeconds(this.beats, this.bpm);
    const ramp = (p: AudioParam, v: number, tc = 0.02) => p.setTargetAtTime(v, now, tc);
    const replaces = this.type === 'flanger' || this.type === 'filter';
    // Echo/pogłos dodają się do sygnału (ogon wybrzmiewa po wyłączeniu), flanger/filtr go zastępują.
    ramp(this.send.gain, this.on ? 1 : 0, 0.01);
    if (replaces) {
      ramp(this.wet.gain, this.on ? this.level : 0);
      ramp(this.dry.gain, this.on ? 1 - this.level * 0.8 : 1);
    } else {
      ramp(this.wet.gain, this.level * (this.type === 'reverb' ? 1.4 : 1));
      ramp(this.dry.gain, 1);
    }
    ramp(this.delay.delayTime, Math.min(8, sec), 0.05);
    ramp(this.fb.gain, 0.25 + this.level * 0.45);
    const lfoHz = 1 / Math.max(0.05, this.type === 'flanger' ? sec * 4 : sec);
    ramp(this.lfo.frequency, 1 / Math.max(0.05, sec * 4), 0.05);
    ramp(this.sweepLfo.frequency, lfoHz, 0.05);
    if (this.type === 'reverb') {
      const want = Math.min(6, Math.max(0.6, sec * 2));
      if (Math.abs(want - this.irSeconds) > 0.05) {
        this.irSeconds = want;
        this.conv.buffer = makeImpulse(this.ctx, want);
      }
    }
  }
}
