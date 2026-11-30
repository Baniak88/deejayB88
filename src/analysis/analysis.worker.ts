/// <reference lib="webworker" />
import { detectBpm } from './bpm';
import { detectKey } from './key';
import { computeWaveform } from './waveform';
import type { AnalysisResult } from '../types';

export interface AnalysisRequest {
  id: number;
  mono: Float32Array;
  sampleRate: number;
}

export type AnalysisResponse = { id: number; result: AnalysisResult } | { id: number; error: string };

const ctx = self as unknown as DedicatedWorkerGlobalScope;

ctx.onmessage = (e: MessageEvent<AnalysisRequest>) => {
  const { id, mono, sampleRate } = e.data;
  try {
    const waveform = computeWaveform(mono, sampleRate);
    const bpm = detectBpm(mono, sampleRate);
    const key = detectKey(mono, sampleRate);
    const result: AnalysisResult = {
      bpm: bpm.bpm,
      firstBeat: bpm.firstBeat,
      key: key.key,
      camelot: key.camelot,
      keyConfidence: key.confidence,
      duration: mono.length / sampleRate,
      waveform,
    };
    ctx.postMessage({ id, result } satisfies AnalysisResponse, [
      waveform.low.buffer,
      waveform.mid.buffer,
      waveform.high.buffer,
      waveform.peak.buffer,
    ]);
  } catch (err) {
    ctx.postMessage({ id, error: String(err) } satisfies AnalysisResponse);
  }
};
