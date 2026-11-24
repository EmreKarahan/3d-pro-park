/**
 * Minimal typed event bus used for engine/gameplay decoupling.
 *
 * - `on()` returns an unsubscribe function (no manual `off` bookkeeping).
 * - One throwing listener never blocks the others.
 * - `clear()` drops every listener (called from `GameEngine.dispose()`).
 */

/** Event map: event name -> payload type. `undefined` payload = no argument. */
export type EventMap = Record<string, unknown>;

type Handler<Payload> = (payload: Payload) => void;

/**
 * Emit argument list: events whose payload includes `undefined` may be
 * emitted without a second argument.
 */
type EmitArgs<Events extends EventMap, K extends keyof Events> = undefined extends Events[K]
  ? [payload?: Events[K]]
  : [payload: Events[K]];

export class EventBus<Events extends EventMap = EventMap> {
  private readonly handlers = new Map<keyof Events, Set<Handler<never>>>();

  /** Subscribes to `event`; returns an unsubscribe function. */
  on<K extends keyof Events>(event: K, handler: Handler<Events[K]>): () => void {
    let set = this.handlers.get(event);
    if (!set) {
      set = new Set();
      this.handlers.set(event, set);
    }
    set.add(handler as Handler<never>);
    return () => this.off(event, handler);
  }

  /** Subscribes for exactly one emission. */
  once<K extends keyof Events>(event: K, handler: Handler<Events[K]>): () => void {
    const unsubscribe = this.on(event, (payload) => {
      unsubscribe();
      handler(payload);
    });
    return unsubscribe;
  }

  /** Removes a specific handler. */
  off<K extends keyof Events>(event: K, handler: Handler<Events[K]>): void {
    const set = this.handlers.get(event);
    if (!set) return;
    set.delete(handler as Handler<never>);
    if (set.size === 0) this.handlers.delete(event);
  }

  /** Emits `event` synchronously to a snapshot of the current listeners. */
  emit<K extends keyof Events>(event: K, ...args: EmitArgs<Events, K>): void {
    const set = this.handlers.get(event);
    if (!set || set.size === 0) return;
    const payload = args[0] as Events[K];
    // Snapshot so handlers may subscribe/unsubscribe during emission.
    for (const handler of [...set]) {
      try {
        (handler as Handler<Events[K]>)(payload);
      } catch (error) {
        console.warn(`[events] listener for "${String(event)}" failed`, error);
      }
    }
  }

  /** Number of handlers registered for `event`. */
  listenerCount<K extends keyof Events>(event: K): number {
    return this.handlers.get(event)?.size ?? 0;
  }

  /** Total number of registered handlers across all events. */
  get size(): number {
    let total = 0;
    for (const set of this.handlers.values()) total += set.size;
    return total;
  }

  /** Removes every listener for every event. */
  clear(): void {
    this.handlers.clear();
  }
}
