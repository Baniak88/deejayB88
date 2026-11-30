/** Wspólne typy domenowe. */

export interface WaveformData {
  /** Liczba punktów na sekundę. */
  rate: number;
  /** Energia pasm (0–255) – niskie, średnie, wysokie – i szczyt. */
  low: Uint8Array;
  mid: Uint8Array;
  high: Uint8Array;
  peak: Uint8Array;
}

export interface AnalysisResult {
  bpm: number;
  /** Pozycja pierwszego beatu (sekundy) – siatka o stałym tempie. */
  firstBeat: number;
  /** Nazwa tonacji, np. "A minor" → "Am", "C major" → "C". */
  key: string;
  camelot: string;
  keyConfidence: number;
  duration: number;
  waveform: WaveformData;
}

export interface Track {
  id: string;
  title: string;
  artist: string;
  album?: string;
  duration: number;
  bpm?: number;
  firstBeat?: number;
  key?: string;
  camelot?: string;
  rating: number;
  tags: string[];
  hotCues: (number | null)[];
  cuePoint?: number;
  fileName: string;
  fileSize: number;
  fileType: string;
  /** Gdzie leży plik audio. */
  storage: 'handle' | 'opfs' | 'idb' | 'session';
  addedAt: number;
  analysedAt?: number;
  playCount: number;
  lastPlayedAt?: number;
  /** Identyfikator utworu w Spotify, jeśli dopasowany. */
  spotifyId?: string;
}

/** Minimalne informacje potrzebne deckowi. */
export interface DeckTrack {
  id: string;
  title: string;
  artist: string;
  bpm?: number;
  firstBeat?: number;
  key?: string;
  camelot?: string;
  hotCues: (number | null)[];
  cuePoint?: number;
}
