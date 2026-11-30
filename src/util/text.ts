/** Normalizacja tekstu do wyszukiwania i dopasowań: małe litery, bez diakrytyków (też ł → l). */
export function normalise(s: string): string {
  return s
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
