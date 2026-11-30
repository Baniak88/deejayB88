import { en, type I18nKey } from './en';
import { pl } from './pl';

export type { I18nKey };
export type Lang = 'pl' | 'en';
export type LangPref = Lang | 'auto';

const dicts: Record<Lang, Record<I18nKey, string>> = { en, pl };
const STORAGE_KEY = 'djb88.lang';
let current: Lang = 'en';
const listeners = new Set<(l: Lang) => void>();

/** Wybiera język na podstawie listy języków urządzenia: polski → pl, wszystko inne → en-GB. */
export function detectLang(languages: readonly string[] = navigator.languages ?? [navigator.language]): Lang {
  for (const l of languages) {
    const code = l.toLowerCase();
    if (code.startsWith('pl')) return 'pl';
    if (code.startsWith('en')) return 'en';
  }
  return 'en';
}

export function getLangPref(): LangPref {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v === 'pl' || v === 'en') return v;
  } catch {
    /* brak localStorage */
  }
  return 'auto';
}

export function initI18n(): Lang {
  const pref = getLangPref();
  current = pref === 'auto' ? detectLang() : pref;
  document.documentElement.lang = current === 'pl' ? 'pl' : 'en-GB';
  return current;
}

export function setLangPref(pref: LangPref): void {
  try {
    if (pref === 'auto') localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, pref);
  } catch {
    /* ignoruj */
  }
  const next = pref === 'auto' ? detectLang() : pref;
  if (next !== current) {
    current = next;
    document.documentElement.lang = current === 'pl' ? 'pl' : 'en-GB';
    listeners.forEach((fn) => fn(current));
  }
}

export function getLang(): Lang {
  return current;
}

export function onLangChange(fn: (l: Lang) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Tłumaczy klucz; parametry w postaci {nazwa}. */
export function t(key: I18nKey, params?: Record<string, string | number>): string {
  let s = dicts[current][key] ?? en[key] ?? key;
  if (params) for (const [k, v] of Object.entries(params)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}

/** Pomocnicze: dostęp do słowników (testy). */
export const dictionaries = dicts;
