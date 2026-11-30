import type { AudioEngine } from './audio/engine';
import type { DecksScreen } from './ui/decksScreen';
import { analysisService } from './analysis/service';
import type { AnalysisResult, DeckTrack } from './types';
import { Emitter } from './util/emitter';

export interface PlayerEvents extends Record<string, unknown> {
  analysed: { trackId: string; result: AnalysisResult };
}

/** Łączy silnik audio, analizę i widoki: ładowanie utworów na decki. */
export class Player extends Emitter<PlayerEvents> {
  constructor(
    readonly engine: AudioEngine,
    readonly screen: DecksScreen,
  ) {
    super();
  }

  private apply(deckIdx: number, track: DeckTrack, r: AnalysisResult): void {
    const deck = this.engine.decks[deckIdx];
    if (deck.track?.id !== track.id) return;
    deck.updateTrack({ bpm: r.bpm || undefined, firstBeat: r.firstBeat, key: r.key, camelot: r.camelot });
    this.screen.setWaveform(deckIdx, r.waveform);
  }

  async loadToDeck(deckIdx: number, data: ArrayBuffer, track: DeckTrack): Promise<void> {
    const deck = this.engine.decks[deckIdx];
    this.screen.setWaveform(deckIdx, null);
    if (deck.sync) this.engine.setSync(deckIdx, false);
    const cached = await analysisService.getCached(track.id);
    if (cached) {
      track.bpm = cached.bpm || undefined;
      track.firstBeat = cached.firstBeat;
      track.key = cached.key;
      track.camelot = cached.camelot;
    }
    const { mono, sampleRate } = await deck.load(data, track);
    if (cached) {
      this.apply(deckIdx, track, cached);
      return;
    }
    this.screen.setAnalysing(deckIdx, true);
    try {
      const r = await analysisService.analyse(track.id, mono, sampleRate);
      this.apply(deckIdx, track, r);
      this.emit('analysed', { trackId: track.id, result: r });
    } finally {
      this.screen.setAnalysing(deckIdx, false);
    }
  }
}
