import { h } from './dom';
import { parseCamelot } from '../analysis/camelot';

/** Kolor tonacji wg koła Camelot (jak w aplikacjach DJ). */
export function camelotColour(code?: string): string {
  const p = code ? parseCamelot(code) : null;
  if (!p) return '#555';
  const hue = ((p.num - 1) * 30 + 150) % 360;
  return `hsl(${hue} ${p.letter === 'A' ? 70 : 85}% ${p.letter === 'A' ? 55 : 62}%)`;
}

export function keyBadge(code?: string): HTMLElement {
  return h('span', { class: 'key-badge', style: { color: camelotColour(code), borderColor: camelotColour(code) } }, code ?? '—');
}

/** Gwiazdki oceny (0–5); kliknięcie tej samej oceny zeruje. */
export function stars(value: number, onChange?: (v: number) => void): HTMLElement {
  const el = h('span', { class: 'stars', role: onChange ? 'radiogroup' : undefined });
  for (let i = 1; i <= 5; i++) {
    const s = h(
      onChange ? 'button' : 'span',
      {
        class: `star ${i <= value ? 'on' : ''}`,
        'aria-label': `${i}`,
        onclick: onChange
          ? (e: Event) => {
              e.stopPropagation();
              onChange(i === value ? 0 : i);
            }
          : undefined,
      },
      '★',
    );
    el.append(s);
  }
  return el;
}
