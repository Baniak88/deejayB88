/** Jedna wspólna pętla requestAnimationFrame dla wszystkich rysowanych elementów UI. */
type FrameFn = (now: number) => void;
const fns = new Set<FrameFn>();
let running = false;

function loop(now: number): void {
  for (const fn of fns) {
    try {
      fn(now);
    } catch (e) {
      console.error(e);
    }
  }
  if (fns.size) requestAnimationFrame(loop);
  else running = false;
}

export function onFrame(fn: FrameFn): () => void {
  fns.add(fn);
  if (!running) {
    running = true;
    requestAnimationFrame(loop);
  }
  return () => fns.delete(fn);
}

/** Ustawia textContent tylko przy zmianie (mniej pracy dla przeglądarki). */
export function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}
