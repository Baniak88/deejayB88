/** Dziennik błędów zapisywany na urządzeniu – do wglądu i skopiowania w Ustawieniach. */
const KEY = 'djb88.errors';
const MAX = 30;

export interface LogEntry {
  time: string;
  text: string;
}

export function readLog(): LogEntry[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as LogEntry[];
  } catch {
    return [];
  }
}

export function logError(text: string): void {
  try {
    const log = readLog();
    log.push({ time: new Date().toISOString(), text: text.slice(0, 4000) });
    localStorage.setItem(KEY, JSON.stringify(log.slice(-MAX)));
  } catch {
    /* brak miejsca */
  }
}

export function clearLog(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignoruj */
  }
}

export function logText(): string {
  return readLog()
    .map((e) => `[${e.time}] ${e.text}`)
    .join('\n\n');
}

/** Przechwytuje nieobsłużone błędy JS i odrzucone obietnice. */
export function installErrorLogging(): void {
  window.addEventListener('error', (e) => logError(`${e.message} @ ${e.filename}:${e.lineno}:${e.colno}\n${(e.error as Error | undefined)?.stack ?? ''}`));
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason as Error | undefined;
    logError(`Unhandled rejection: ${r?.message ?? String(e.reason)}\n${r?.stack ?? ''}`);
  });
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}
