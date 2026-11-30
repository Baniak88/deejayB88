import { t, type I18nKey } from '../i18n';

type Child = Node | string | number | null | undefined | false;
type Attrs = Record<string, unknown> & {
  class?: string;
  style?: string | Partial<CSSStyleDeclaration>;
  i18n?: I18nKey;
  i18nTitle?: I18nKey;
};

/** Lekki odpowiednik JSX: h('button', { class: 'x', onclick }, 'tekst'). */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs | null = null,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = String(v);
      else if (k === 'style') {
        if (typeof v === 'string') el.setAttribute('style', v);
        else Object.assign(el.style, v);
      } else if (k === 'i18n') {
        el.dataset.i18n = String(v);
        el.textContent = t(v as I18nKey);
      } else if (k === 'i18nTitle') {
        el.dataset.i18nTitle = String(v);
        el.title = t(v as I18nKey);
        el.setAttribute('aria-label', el.title);
      } else if (k.startsWith('on') && typeof v === 'function') {
        el.addEventListener(k.slice(2), v as EventListener);
      } else if (k === 'dataset') {
        Object.assign(el.dataset, v);
      } else if (k in el && typeof v !== 'string') {
        (el as unknown as Record<string, unknown>)[k] = v;
      } else {
        el.setAttribute(k, v === true ? '' : String(v));
      }
    }
  }
  append(el, children);
  return el;
}

export function append(el: Element, children: Child[]): void {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export function clear(el: Element): void {
  while (el.firstChild) el.firstChild.remove();
}

/** Odświeża wszystkie elementy oznaczone data-i18n po zmianie języka. */
export function applyI18n(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n as I18nKey);
  });
  root.querySelectorAll<HTMLElement>('[data-i18n-title]').forEach((el) => {
    el.title = t(el.dataset.i18nTitle as I18nKey);
    el.setAttribute('aria-label', el.title);
  });
  root.querySelectorAll<HTMLInputElement>('[data-i18n-placeholder]').forEach((el) => {
    el.placeholder = t(el.dataset.i18nPlaceholder as I18nKey);
  });
}

export function formatTime(sec: number, showTenths = false): string {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const base = `${m}:${s.toString().padStart(2, '0')}`;
  return showTenths ? `${base}.${Math.floor((sec * 10) % 10)}` : base;
}

export function formatDuration(sec: number): string {
  const hTot = Math.floor(sec / 3600);
  if (hTot > 0) {
    const m = Math.floor((sec % 3600) / 60);
    return `${hTot}:${m.toString().padStart(2, '0')}:${Math.floor(sec % 60).toString().padStart(2, '0')}`;
  }
  return formatTime(sec);
}

let toastHost: HTMLElement | null = null;
export function toast(msg: string, kind: 'info' | 'error' | 'ok' = 'info', ms = 3200): void {
  if (!toastHost) {
    toastHost = h('div', { class: 'toast-host', role: 'status', 'aria-live': 'polite' });
    document.body.append(toastHost);
  }
  const el = h('div', { class: `toast toast-${kind}` }, msg);
  toastHost.append(el);
  while (toastHost.children.length > 3) toastHost.firstElementChild!.remove();
  setTimeout(() => el.classList.add('out'), ms);
  setTimeout(() => el.remove(), ms + 400);
}
