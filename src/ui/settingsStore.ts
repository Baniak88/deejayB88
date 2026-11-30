/** Proste ustawienia aplikacji trzymane w localStorage (synchronicznie dostępne przy starcie). */
export interface AppSettings {
  spotifyClientId: string;
  cueSinkId: string;
  waveformColours: 'rgb' | 'blue';
  crossfaderCurve: 'smooth' | 'linear' | 'sharp';
  tempoRange: 8 | 16 | 50;
  quantize: boolean;
  midiMapping: Record<string, string> | null;
}

const KEY = 'djb88.settings';
const defaults: AppSettings = {
  spotifyClientId: '',
  cueSinkId: '',
  waveformColours: 'rgb',
  crossfaderCurve: 'smooth',
  tempoRange: 8,
  quantize: true,
  midiMapping: null,
};

let cache: AppSettings | null = null;
const listeners = new Set<(s: AppSettings) => void>();

export function getSettings(): AppSettings {
  if (cache) return cache;
  let stored: Partial<AppSettings> = {};
  try {
    stored = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<AppSettings>;
  } catch {
    stored = {};
  }
  cache = { ...defaults, ...stored };
  return cache;
}

export function updateSettings(patch: Partial<AppSettings>): AppSettings {
  cache = { ...getSettings(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    /* ignoruj */
  }
  listeners.forEach((fn) => fn(cache!));
  return cache;
}

export function onSettingsChange(fn: (s: AppSettings) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
