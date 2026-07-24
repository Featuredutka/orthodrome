import type { OrthodromeEvents } from '../types';

type Listener<T> = (payload: T) => void;

/**
 * Minimal, dependency-free typed event emitter.
 *
 * Kept intentionally tiny so the core has zero runtime dependencies and is
 * trivially testable. Listeners are isolated: a throwing listener never breaks
 * emission for the others.
 */
export class TypedEmitter<Events> {
  private readonly listeners: {
    [K in keyof Events]?: Set<Listener<Events[K]>>;
  } = {};

  on<K extends keyof Events>(
    event: K,
    listener: Listener<Events[K]>
  ): () => void {
    let set = this.listeners[event];
    if (!set) {
      set = new Set();
      this.listeners[event] = set;
    }
    set.add(listener);
    return () => this.off(event, listener);
  }

  once<K extends keyof Events>(
    event: K,
    listener: Listener<Events[K]>
  ): () => void {
    const off = this.on(event, (payload) => {
      off();
      listener(payload);
    });
    return off;
  }

  off<K extends keyof Events>(event: K, listener: Listener<Events[K]>): void {
    this.listeners[event]?.delete(listener);
  }

  emit<K extends keyof Events>(event: K, payload: Events[K]): void {
    const set = this.listeners[event];
    if (!set) {
      return;
    }
    for (const listener of Array.from(set)) {
      try {
        listener(payload);
      } catch {
        // A misbehaving listener must not break the pipeline.
      }
    }
  }

  removeAllListeners(): void {
    for (const key of Object.keys(this.listeners) as (keyof Events)[]) {
      delete this.listeners[key];
    }
  }
}

/** Concrete emitter bound to the library's event map. */
export class OrthodromeEmitter extends TypedEmitter<OrthodromeEvents> {}
