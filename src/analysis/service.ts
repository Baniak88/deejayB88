import AnalysisWorker from './analysis.worker.ts?worker';
import type { AnalysisResponse } from './analysis.worker';
import type { AnalysisResult } from '../types';
import { db } from '../library/db';

/** Zwiększ, gdy zmieni się algorytm – stare wyniki zostaną przeliczone. */
export const ANALYSIS_VERSION = 1;

/** Kolejka analiz w Web Workerze z cache w IndexedDB. */
export class AnalysisService {
  private worker: Worker | null = null;
  private seq = 0;
  private pending = new Map<number, { resolve: (r: AnalysisResult) => void; reject: (e: Error) => void }>();
  private chain: Promise<unknown> = Promise.resolve();
  private memory = new Map<string, AnalysisResult>();

  private getWorker(): Worker {
    if (!this.worker) {
      this.worker = new AnalysisWorker();
      this.worker.onmessage = (e: MessageEvent<AnalysisResponse>) => {
        const p = this.pending.get(e.data.id);
        if (!p) return;
        this.pending.delete(e.data.id);
        if ('error' in e.data) p.reject(new Error(e.data.error));
        else p.resolve(e.data.result);
      };
    }
    return this.worker;
  }

  async getCached(trackId: string): Promise<AnalysisResult | null> {
    const mem = this.memory.get(trackId);
    if (mem) return mem;
    try {
      const rec = await db.analysis.get(trackId);
      if (rec && rec.version === ANALYSIS_VERSION) {
        this.memory.set(trackId, rec.result);
        return rec.result;
      }
    } catch (e) {
      console.warn('analysis cache read failed', e);
    }
    return null;
  }

  /** Analizuje mono (Float32Array zostanie przekazany do workera – nie używaj go potem). */
  analyse(trackId: string, mono: Float32Array, sampleRate: number): Promise<AnalysisResult> {
    const run = async () => {
      const id = ++this.seq;
      const result = await new Promise<AnalysisResult>((resolve, reject) => {
        this.pending.set(id, { resolve, reject });
        this.getWorker().postMessage({ id, mono, sampleRate }, [mono.buffer]);
      });
      this.memory.set(trackId, result);
      if (this.memory.size > 8) this.memory.delete(this.memory.keys().next().value!);
      try {
        await db.analysis.put({ id: trackId, version: ANALYSIS_VERSION, result });
      } catch (e) {
        console.warn('analysis cache write failed', e);
      }
      return result;
    };
    const p = this.chain.then(run, run);
    this.chain = p.catch(() => undefined);
    return p;
  }

  async invalidate(trackId: string): Promise<void> {
    this.memory.delete(trackId);
    await db.analysis.delete(trackId);
  }
}

export const analysisService = new AnalysisService();

/** Dekoduje plik do mono w obniżonej częstotliwości (analiza wsadowa w bibliotece). */
export async function decodeForAnalysis(data: ArrayBuffer, sampleRate = 22050): Promise<{ mono: Float32Array; sampleRate: number; duration: number }> {
  const ctx = new OfflineAudioContext(1, 1, sampleRate);
  const buf = await ctx.decodeAudioData(data);
  const mono = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const ch = buf.getChannelData(c);
    for (let i = 0; i < ch.length; i++) mono[i] += ch[i] / buf.numberOfChannels;
  }
  return { mono, sampleRate: buf.sampleRate, duration: buf.duration };
}
