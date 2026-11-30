import { h, clear } from './dom';
import { t } from '../i18n';

/** Prosty modal (bottom sheet na telefonie). Zwraca funkcję zamykającą. */
export function openModal(title: string, body: Node, opts: { wide?: boolean; onClose?: () => void } = {}): () => void {
  const close = () => {
    overlay.remove();
    document.removeEventListener('keydown', onKey);
    opts.onClose?.();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };
  const overlay = h(
    'div',
    {
      class: 'modal-overlay',
      onclick: (e: Event) => {
        if (e.target === overlay) close();
      },
    },
    h(
      'div',
      { class: `modal ${opts.wide ? 'modal-wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('div', { class: 'modal-head' }, h('h2', null, title), h('button', { class: 'btn icon', onclick: close, 'aria-label': t('common.close') }, '✕')),
      h('div', { class: 'modal-body' }, body),
    ),
  );
  document.body.append(overlay);
  document.addEventListener('keydown', onKey);
  return close;
}

/** Zastępuje window.prompt (działa też w WebView Capacitora). */
export function promptText(title: string, initial = '', placeholder = ''): Promise<string | null> {
  return new Promise((resolve) => {
    let done = false;
    const input = h('input', { class: 'input', type: 'text', value: initial, placeholder });
    const finish = (v: string | null) => {
      if (done) return;
      done = true;
      closeFn();
      resolve(v);
    };
    const form = h(
      'form',
      {
        class: 'stack',
        onsubmit: (e: Event) => {
          e.preventDefault();
          finish(input.value.trim());
        },
      },
      input,
      h(
        'div',
        { class: 'row end' },
        h('button', { type: 'button', class: 'btn', onclick: () => finish(null) }, t('common.cancel')),
        h('button', { type: 'submit', class: 'btn primary' }, t('common.ok')),
      ),
    );
    const closeFn = openModal(title, form, { onClose: () => finish(null) });
    setTimeout(() => input.focus(), 50);
  });
}

export function confirmDialog(message: string): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v: boolean) => {
      if (done) return;
      done = true;
      closeFn();
      resolve(v);
    };
    const body = h(
      'div',
      { class: 'stack' },
      h('p', null, message),
      h(
        'div',
        { class: 'row end' },
        h('button', { class: 'btn', onclick: () => finish(false) }, t('common.cancel')),
        h('button', { class: 'btn danger', onclick: () => finish(true) }, t('common.ok')),
      ),
    );
    const closeFn = openModal(t('app.name'), body, { onClose: () => finish(false) });
  });
}

/** Menu wyboru z listy. */
export function chooseFrom<T>(title: string, items: { label: string; value: T }[]): Promise<T | null> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v: T | null) => {
      if (done) return;
      done = true;
      closeFn();
      resolve(v);
    };
    const list = h('div', { class: 'choice-list' });
    for (const it of items) list.append(h('button', { class: 'btn choice', onclick: () => finish(it.value) }, it.label));
    const closeFn = openModal(title, list, { onClose: () => finish(null) });
  });
}

export { clear };
