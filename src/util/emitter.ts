/** Minimalny, typowany emiter zdarzeń. */
export class Emitter<E extends Record<string, unknown>> {
  private listenersMap = new Map<keyof E, Set<(p: never) => void>>();

  on<K extends keyof E>(type: K, fn: (payload: E[K]) => void): () => void {
    let set = this.listenersMap.get(type);
    if (!set) this.listenersMap.set(type, (set = new Set()));
    set.add(fn as (p: never) => void);
    return () => set!.delete(fn as (p: never) => void);
  }

  emit<K extends keyof E>(type: K, payload: E[K]): void {
    this.listenersMap.get(type)?.forEach((fn) => (fn as (p: E[K]) => void)(payload));
  }
}
