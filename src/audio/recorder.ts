import { encodeWav } from './wav';

/** Nagrywanie wyjścia master przez MediaRecorder (WebM/Opus, ewentualnie MP4/AAC). */
export class MixRecorder {
  private dest: MediaStreamAudioDestinationNode | null = null;
  private rec: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  startedAt = 0;

  static get supported(): boolean {
    return typeof MediaRecorder !== 'undefined';
  }

  constructor(
    private ctx: AudioContext,
    private source: AudioNode,
  ) {}

  get recording(): boolean {
    return this.rec?.state === 'recording';
  }

  get mimeType(): string {
    for (const m of ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm']) {
      if (MediaRecorder.isTypeSupported?.(m)) return m;
    }
    return '';
  }

  start(): void {
    if (this.recording) return;
    if (!this.dest) {
      this.dest = this.ctx.createMediaStreamDestination();
      this.dest.channelCount = 2;
      this.source.connect(this.dest);
    }
    const mimeType = this.mimeType;
    this.chunks = [];
    this.rec = new MediaRecorder(this.dest.stream, { mimeType: mimeType || undefined, audioBitsPerSecond: 256000 });
    this.rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    this.rec.start(1000);
    this.startedAt = performance.now();
  }

  stop(): Promise<Blob> {
    return new Promise((resolve) => {
      const r = this.rec;
      if (!r) return resolve(new Blob());
      r.onstop = () => resolve(new Blob(this.chunks, { type: r.mimeType || 'audio/webm' }));
      r.stop();
    });
  }

  get elapsed(): number {
    return this.recording ? (performance.now() - this.startedAt) / 1000 : 0;
  }

  /** Konwersja nagrania do WAV (dekodowanie + PCM 16-bit). */
  async toWav(blob: Blob): Promise<Blob> {
    const buf = await this.ctx.decodeAudioData(await blob.arrayBuffer());
    const ch = Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i));
    return new Blob([encodeWav(ch, buf.sampleRate)], { type: 'audio/wav' });
  }

  static extension(mime: string): string {
    if (mime.includes('mp4')) return 'm4a';
    if (mime.includes('ogg')) return 'ogg';
    return 'webm';
  }
}
